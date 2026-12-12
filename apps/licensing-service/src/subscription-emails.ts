import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { DAY_MS } from "@gastronomy/licensing";
import { renderSubscriptionEmail, type SubscriptionEmailEvent } from "./subscription-email-template.js";
import type { SubscriptionMail } from "./registration-mail.js";

export type SubscriptionEmailOptions = {
  sendMail: (message: SubscriptionMail) => Promise<void>;
  now?: () => number;
  automatic?: boolean;
};

type Stage = "D7" | "D3" | "D1" | "EXPIRED";
type JobStatus = "READY" | "SENDING" | "SENT" | "SKIPPED" | "FAILED";
type Job = {
  event_key: string;
  license_id: string;
  recipient_hash: string;
  kind: Stage | "PAYMENT";
  paid_through: string;
  payment_key: string | null;
  status: JobStatus;
  attempts: number;
  created_at: number;
  updated_at: number;
  manual_retry_at?: number | null; // Absent in old databases when the worker is disabled.
};
type Recipient = { license_id: string; email: string; paid_through: string };

const MINUTE = 60_000;
const retries = [1, 5, 30, 120];
const localHour = new Intl.DateTimeFormat("en-GB", {
  timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", hourCycle: "h23",
});
function daytime(now: number) {
  const hour = Number(localHour.format(now));
  return hour >= 9 && hour < 20;
}
function stage(end: number, now: number): Stage | null {
  // Match Mi cuenta's rolling 24-hour windows. Never backfill missed reminders.
  const days = Math.ceil((end - now) / DAY_MS);
  if (days === 7 || days === 3 || days === 1) return `D${days}`;
  return days === 0 ? "EXPIRED" : null;
}
function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
function singleMailbox(email: string) {
  // Older assisted accounts were not necessarily validated as a single SMTP address.
  return email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(email);
}

type SubscriptionEmails = ReturnType<typeof createSubscriptionEmails>;

export function readSubscriptionEmailHistory(db: DatabaseSync, licenseId: string, worker?: SubscriptionEmails) {
  // Do not activate/schedule anything merely because the owner opened the panel.
  const exists = worker || db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='subscription_email_outbox'").get();
  const limit = 50;
  const rows = exists ? db.prepare(`
    SELECT * FROM subscription_email_outbox WHERE license_id=?
    ORDER BY created_at DESC,rowid DESC LIMIT ?
  `).all(licenseId, limit + 1) as Job[] : [];
  return {
    enabled: !!worker,
    truncated: rows.length > limit,
    items: rows.slice(0, limit).map(row => ({
      id: row.event_key, kind: row.kind, status: row.status, attempts: row.attempts,
      createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
      canRetry: worker?.canRetry(row) ?? false,
    })),
  };
}

export type RetryEmailError = "email_event_not_found" | "email_retry_not_failed" |
  "email_retry_limit" | "email_retry_ineligible";

/** Central authority only. No POS, browser session or external cron is required. */
export function createSubscriptionEmails(
  db: DatabaseSync,
  options: SubscriptionEmailOptions,
  transferPublished: () => boolean,
) {
  const now = options.now ?? Date.now;
  db.exec(`
    CREATE TABLE IF NOT EXISTS subscription_email_outbox (
      event_key TEXT PRIMARY KEY, license_id TEXT NOT NULL REFERENCES licenses(id),
      recipient_hash TEXT NOT NULL, kind TEXT NOT NULL, paid_through TEXT NOT NULL,
      payment_key TEXT, status TEXT NOT NULL DEFAULT 'READY',
      attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      manual_retry_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS subscription_email_due ON subscription_email_outbox(status,next_attempt_at);
    CREATE INDEX IF NOT EXISTS subscription_email_history ON subscription_email_outbox(license_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS license_expirations ON licenses(paid_through) WHERE status='ACTIVE';
  `);
  const columns = db.prepare("PRAGMA table_info(subscription_email_outbox)").all();
  if (!columns.some(row => row.name === "manual_retry_at"))
    db.exec("ALTER TABLE subscription_email_outbox ADD COLUMN manual_retry_at INTEGER");
  const insert = db.prepare(`
    INSERT INTO subscription_email_outbox
      (event_key,license_id,recipient_hash,kind,paid_through,payment_key,next_attempt_at,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(event_key) DO NOTHING`);
  function enqueue(row: Recipient, kind: Job["kind"], timestamp: number, paymentKey: string | null = null) {
    if (!singleMailbox(row.email)) return;
    const key = hash(JSON.stringify([kind, row.license_id, paymentKey ?? row.paid_through]));
    insert.run(key, row.license_id, hash(row.email), kind, row.paid_through, paymentKey, timestamp, timestamp, timestamp);
  }

  // The ledger invokes this only on a NEW payment, still inside its transaction.
  function queuePayment(licenseId: string, paymentKey: string) {
    const recipient = db.prepare(`
      SELECT a.license_id,a.email,p.paid_through FROM accounts a
      JOIN merchant_payments p ON p.license_id=a.license_id
      WHERE a.license_id=? AND a.status='ACTIVE' AND p.idempotency_key=? AND p.kind='PAYMENT'
    `).get(licenseId, paymentKey) as Recipient | undefined;
    if (recipient) enqueue(recipient, "PAYMENT", now(), paymentKey);
  }

  const candidates = db.prepare(`
    SELECT a.license_id,a.email,l.paid_through FROM licenses l JOIN accounts a ON l.id=a.license_id
    WHERE l.status='ACTIVE' AND a.status='ACTIVE' AND l.paid_through>? AND l.paid_through<=?`);
  function schedule(timestamp: number) {
    const rows = candidates.all(
      new Date(timestamp - DAY_MS).toISOString(), new Date(timestamp + 7 * DAY_MS).toISOString(),
    ) as Recipient[];
    for (const row of rows) {
      const kind = stage(Date.parse(row.paid_through), timestamp);
      if (kind) enqueue(row, kind, timestamp);
    }
  }

  // A lease lets another process recover an interrupted delivery after a restart.
  const claim = db.prepare(`
    UPDATE subscription_email_outbox SET status='SENDING', attempts=attempts+1, next_attempt_at=?, updated_at=?
    WHERE event_key=(
      SELECT event_key FROM subscription_email_outbox
      WHERE (status='READY' OR (status='SENDING' AND manual_retry_at IS NULL))
        AND next_attempt_at<=? AND (kind='PAYMENT' OR ?)
      ORDER BY kind='PAYMENT' DESC, next_attempt_at, rowid LIMIT 1
    ) RETURNING *`);
  const finish = db.prepare(`
    UPDATE subscription_email_outbox SET status=?,next_attempt_at=?,updated_at=?
    WHERE event_key=? AND status='SENDING' AND attempts=?`);
  const current = db.prepare(`
    SELECT a.email,l.business_name,l.paid_through,l.status,t.started_at,t.ends_at
    FROM licenses l JOIN accounts a ON a.license_id=l.id
    LEFT JOIN license_trials t ON t.license_id=l.id WHERE l.id=? AND a.status='ACTIVE'`);

  function deliveryFor(job: Job, timestamp: number): { event: SubscriptionEmailEvent; to: string } | null {
    // Recheck status, term and recipient on EVERY attempt. A renewal may have
    // arrived after scheduling or while SMTP was unavailable.
    const account = current.get(job.license_id) as {
      email: string; business_name: string; paid_through: string; status: string;
      started_at: number | null; ends_at: number | null;
    } | undefined;
    if (!account || hash(account.email) !== job.recipient_hash || !singleMailbox(account.email)) return null;
    const base = { businessName: account.business_name, paidThrough: job.paid_through };
    let event: SubscriptionEmailEvent;
    if (job.kind === "PAYMENT") {
      if (timestamp - job.created_at >= 3 * DAY_MS) return null;
      const payment = db.prepare(`
        SELECT amount_cents,created_at FROM merchant_payments
        WHERE idempotency_key=? AND license_id=? AND kind='PAYMENT' AND paid_through=?
      `).get(job.payment_key, job.license_id, job.paid_through) as
        { amount_cents: number; created_at: string } | undefined;
      if (!payment) return null;
      event = { ...base, kind: "PAYMENT", amountCents: payment.amount_cents,
        paidAt: payment.created_at, suspended: account.status === "SUSPENDED" };
    } else {
      const end = Date.parse(account.paid_through);
      if (account.status !== "ACTIVE" || account.paid_through !== job.paid_through ||
          stage(end, timestamp) !== job.kind) return null;
      const notice = { ...base, trial: account.started_at != null && account.ends_at === end,
        transferPublished: transferPublished() };
      event = job.kind === "EXPIRED" ? { ...notice, kind: "EXPIRED" } : {
        ...notice, kind: "REMINDER", days: job.kind === "D7" ? 7 : job.kind === "D3" ? 3 : 1,
      };
    }
    return { event, to: account.email };
  }

  function canRetry(job: Job, timestamp = now()) {
    return job.status === "FAILED" && job.manual_retry_at == null && deliveryFor(job, timestamp) !== null;
  }

  // Called within the owner's audit transaction; never writes the license or ledger.
  function retryFailed(licenseId: string, eventId: string): RetryEmailError | null {
    const job = db.prepare("SELECT * FROM subscription_email_outbox WHERE license_id=? AND event_key=?")
      .get(licenseId, eventId) as Job | undefined;
    if (!job) return "email_event_not_found";
    if (job.status !== "FAILED") return "email_retry_not_failed";
    if (job.manual_retry_at != null) return "email_retry_limit";
    const timestamp = now();
    if (!canRetry(job, timestamp)) return "email_retry_ineligible";
    const update = db.prepare(`
      UPDATE subscription_email_outbox
      SET status='READY',next_attempt_at=?,updated_at=?,manual_retry_at=?
      WHERE license_id=? AND event_key=? AND status='FAILED' AND manual_retry_at IS NULL
    `).run(timestamp, timestamp, timestamp, licenseId, eventId);
    return update.changes === 1 ? null : "email_retry_not_failed";
  }

  let stopped = false;
  let scanAfter = 0;
  async function drain(forceScan: boolean) {
    const start = now();
    if (daytime(start) && (forceScan || start >= scanAfter)) {
      schedule(start);
      scanAfter = start + 15 * MINUTE;
    }
    // An interrupted manual delivery has an unknown outcome. Don't replay it after
    // the lease lapses (SMTP might already have accepted it).
    db.prepare(`
      UPDATE subscription_email_outbox SET status='FAILED', updated_at=?
      WHERE status='SENDING' AND manual_retry_at IS NOT NULL AND next_attempt_at<=?
    `).run(start, start);
    for (let i = 0; i < 50 && !stopped; i++) {
      const timestamp = now();
      const job = claim.get(timestamp + 5 * MINUTE, timestamp, timestamp, Number(daytime(timestamp))) as Job | undefined;
      if (!job) return;
      let status = "SKIPPED";
      let delay = 0;
      try {
        const delivery = deliveryFor(job, timestamp);
        if (delivery) {
          await options.sendMail({ ...renderSubscriptionEmail(delivery.event), to: delivery.to, messageKey: job.event_key });
          status = "SENT";
        }
      } catch {
        // No addresses, SMTP responses, account data or secrets in logs.
        delay = (job.manual_retry_at == null ? retries[job.attempts - 1] ?? 0 : 0) * MINUTE;
        status = delay ? "READY" : "FAILED";
        if (!delay) console.error("subscription_email_delivery_failed");
      }
      const completed = now();
      finish.run(status, completed + delay, completed, job.event_key, job.attempts);
    }
  }

  let active: Promise<void> | undefined;
  let timer: NodeJS.Timeout | undefined;
  function runOnce(forceScan = true): Promise<void> {
    if (stopped) return Promise.resolve();
    return active ??= drain(forceScan).finally(() => { active = undefined; });
  }
  function wake() {
    if (timer && !stopped && !active)
      void runOnce(false).catch(() => console.error("subscription_email_worker_failed"));
  }
  function start() {
    if (options.automatic === false || stopped || timer) return;
    timer = setInterval(wake, MINUTE);
    timer.unref();
    wake();
  }
  function stop() {
    stopped = true;
    clearInterval(timer);
    return active;
  }
  return { queuePayment, canRetry, retryFailed, runOnce, wake, start, stop };
}
