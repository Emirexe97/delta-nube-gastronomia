import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";
import { once } from "node:events";
import { DAY_MS as DAY } from "@gastronomy/licensing";
import { createLicenseServer } from "../dist/server.js";
import { createMerchantLedger } from "../dist/merchant-ledger.js";
import { createSubscriptionEmails, readSubscriptionEmailHistory } from "../dist/subscription-emails.js";

const iso = ms => new Date(ms).toISOString();
const noon = Date.parse("2026-12-11T15:00:00Z");
const minute = 60_000;
const privateKey = generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();

function fixture(t, { disabled = false, automatic = false, send } = {}) {
  const db = new DatabaseSync(":memory:");
  const inbox = [];
  let clock = noon;
  const options = {
    now: () => clock, automatic,
    sendMail: async mail => { await send?.(mail); inbox.push(mail); },
  };
  const authority = createLicenseServer({
    adminToken: "x".repeat(32), privateKey, dbPath: resolve("unused.sqlite"),
    subscriptionEmails: disabled ? undefined : options,
  }, db);
  t.after(() => authority.close());
  const worker = authority.subscriptionEmails;
  const ledger = createMerchantLedger(db, { now: () => iso(clock), onManualPayment: worker?.queuePayment });
  function add(id, end, { email = id + "@example.test", suspended = false, trial = false } = {}) {
    db.prepare(`INSERT INTO licenses(id,business_name,paid_through,revision,status,activation_hash,created_at)
      VALUES(?,?,?,1,?,?,?)`).run(id, "Café de prueba", iso(end), suspended ? "SUSPENDED" : "ACTIVE", id, iso(clock));
    if (email) db.prepare("INSERT INTO accounts VALUES(?,?,?,'ACTIVE',?,?)")
      .run(email, "private-hash", id, iso(clock), iso(clock));
    if (trial) db.prepare("INSERT INTO license_trials VALUES(?,?,?,20)")
      .run(id, end ? end - 20 * DAY : null, end || null);
  }
  return { authority, db, worker, ledger, add, inbox, set: ms => { clock = ms; },
    newWorker: () => createSubscriptionEmails(db, options, () => false),
    jobs: () => db.prepare("SELECT * FROM subscription_email_outbox ORDER BY rowid").all(),
  };
}
function payment(idempotencyKey, days = 31) {
  return { idempotencyKey, amountCents: 1490050, paidThrough: iso(noon + days * DAY),
    expectedRevision: 1, reason: "internal-only-note" };
}

test("authority startup scans without POS and gracefully finishes a delivery on shutdown", async t => {
  let release;
  const smtp = new Promise(ok => { release = ok; });
  const { authority, db, worker, add, inbox, jobs } = fixture(t, { automatic: true, send: () => smtp });
  add("notice_001", noon + DAY);
  authority.server.listen(0, "127.0.0.1");
  await once(authority.server, "listening");
  assert.equal(jobs()[0].status, "SENDING");
  const pending = worker.runOnce();
  authority.close();
  assert.equal(jobs()[0].status, "SENDING");
  release();
  await pending;
  assert.equal(inbox.length, 1);
  assert.match(inbox[0].subject, /1 día/);
  assert.throws(() => db.prepare("SELECT 1"), /closed|not open/i);
});

test("only 7/3/1 and expiry, once per term across scans and worker restarts; no stale backlog", async t => {
  const { add, worker, newWorker, set, inbox, jobs } = fixture(t);
  const end = noon + 7 * DAY;
  add("trial_0001", end, { trial: true });
  add("paid_00001", end);
  add("pending_01", 0, { trial: true });
  add("expired_01", noon - 2 * DAY);
  add("infinite_1", Date.parse("9999-01-01T00:00:00Z"));
  add("paused_001", end, { suspended: true });
  add("no_mail_01", end, { email: null });
  add("invalid_01", end, { email: "cafe@example.test,second@example.test" });
  add("invalid_02", end, { email: "x@example.test\r\nBcc: third@example.test" });
  for (const left of [8, 7, 6, 5, 4, 3, 2, 1, 0, -1]) {
    set(end - left * DAY);
    await Promise.all([worker.runOnce(), worker.runOnce(), newWorker().runOnce()]);
    await newWorker().runOnce();
  }
  assert.deepEqual(inbox.filter(x => x.to === "trial_0001@example.test").map(x => x.subject.split(" —")[0]), [
    "Tu prueba gratuita vence en 7 días", "Tu prueba gratuita vence en 3 días",
    "Tu prueba gratuita vence en 1 día", "Terminó tu prueba gratuita",
  ]);
  assert.equal(inbox.filter(x => x.to === "paid_00001@example.test").length, 4);
  assert.equal(inbox.length, 8);
  assert.equal(new Set(inbox.map(x => x.messageKey)).size, 8);
  assert.equal(jobs().length, 8);
  assert.ok(jobs().every(row => row.status === "SENT" && row.attempts === 1));
  assert.doesNotMatch(JSON.stringify(jobs()), /@example|Café|<html|private-hash/);
});

test("09:00–20:00 Buenos Aires only for notices, no delay for manual payments, no courtesy or replay", async t => {
  const { add, ledger, worker, set, inbox, jobs } = fixture(t);
  add("notice_001", noon + 7 * DAY);
  add("payment_01", noon, { suspended: true });
  add("courtesy_1", noon);
  add("no_mail_01", noon, { email: null });
  set(noon - 3 * 60 * minute - 1);
  const input = payment("payment_01");
  assert.equal(ledger.recordManualPayment("payment_01", input, "operator").idempotent, false);
  assert.equal(ledger.recordManualPayment("payment_01", input, "operator").idempotent, true);
  ledger.recordCourtesy("courtesy_1", payment("courtesy_1"), "operator");
  ledger.recordManualPayment("no_mail_01", payment("no_mail_01"), "operator");
  await worker.runOnce();
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].to, "payment_01@example.test");
  assert.match(inbox[0].text, /14\.900,50/);
  assert.match(inbox[0].text, /sigue suspendida/);
  assert.doesNotMatch(JSON.stringify(inbox), /internal-only-note|operator|private-hash/);
  set(noon - 3 * 60 * minute);
  await worker.runOnce();
  assert.equal(inbox.length, 1); // More than seven days left.
  set(noon + 8 * 60 * minute);
  await worker.runOnce();
  assert.equal(inbox.length, 1); // At 20:00 local.
  set(noon + DAY - 3 * 60 * minute);
  await worker.runOnce();
  assert.equal(inbox.length, 2);
  assert.match(inbox[1].subject, /7 días/);
  assert.equal(jobs().length, 2);
});

test("failed trial reminder is suppressed after payment; retry survives worker restart and uses original receipt", async t => {
  const attempted = [];
  const { db, add, ledger, worker, newWorker, set, inbox, jobs } = fixture(t, {
    send: mail => { attempted.push(mail.messageKey); if (attempted.length <= 2) throw new Error("SMTP offline"); },
  });
  add("plaza_0001", noon + DAY, { trial: true });
  await worker.runOnce();
  ledger.recordManualPayment("plaza_0001", payment("paid_00001"), "operator");
  await worker.runOnce();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM merchant_payments").get().n, 1);
  assert.equal(inbox.length, 0);
  set(noon + minute - 1);
  await worker.runOnce();
  assert.equal(attempted.length, 2);
  set(noon + minute);
  await newWorker().runOnce();
  assert.equal(attempted[1], attempted[2]);
  assert.deepEqual(jobs().map(j => j.status), ["SKIPPED", "SENT"]);
  assert.equal(inbox.length, 1);
  assert.match(inbox[0].text, /Registramos tu pago/);
  set(noon + 30 * DAY);
  await worker.runOnce();
  assert.match(inbox[1].subject, /Tu suscripción vence en 1 día/);
  assert.match(inbox[1].text, /gracia/);
});

test("a reassigned mailbox never receives a pending receipt and a suspension cancels queued reminders", async t => {
  const { db, add, ledger, worker, set, inbox, jobs } = fixture(t);
  add("payment_01", noon);
  add("notice_001", noon + DAY);
  ledger.recordManualPayment("payment_01", payment("payment_01"), "operator");
  db.exec("UPDATE accounts SET email='other@example.test' WHERE license_id='payment_01'");
  await worker.runOnce();
  assert.equal(jobs()[0].status, "SKIPPED");
  assert.equal(inbox.length, 1);
  // Simulate a process crash after claim. A second worker must wait for the lease.
  db.prepare("UPDATE subscription_email_outbox SET status='SENDING', next_attempt_at=? WHERE kind='D1'").run(noon + 5 * minute);
  db.exec("UPDATE licenses SET status='SUSPENDED' WHERE id='notice_001'");
  await worker.runOnce();
  assert.equal(jobs()[1].status, "SENDING");
  set(noon + 5 * minute);
  await worker.runOnce();
  assert.equal(jobs()[1].status, "SKIPPED");
  assert.equal(inbox.length, 1);
});

test("a payment and its outbox row commit or roll back together", t => {
  const { db, add, ledger, jobs } = fixture(t);
  add("payment_01", noon);
  db.exec(`CREATE TRIGGER rollback_test AFTER INSERT ON subscription_email_outbox
    BEGIN SELECT RAISE(ABORT,'test rollback'); END;`);
  assert.throws(() => ledger.recordManualPayment("payment_01", payment("payment_01"), "operator"), /test rollback/);
  assert.equal(jobs().length, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM merchant_payments").get().n, 0);
  assert.equal(db.prepare("SELECT revision FROM licenses").get().revision, 1);
});

test("SMTP failures have bounded retries, with no sensitive diagnostic stored", async t => {
  const { add, ledger, worker, set, jobs } = fixture(t, { send: () => { throw new Error("private-smtp-detail"); } });
  add("payment_01", noon);
  ledger.recordManualPayment("payment_01", payment("payment_01"), "operator");
  for (const n of [0, 1, 6, 36, 156, 300]) {
    set(noon + n * minute);
    await worker.runOnce();
  }
  assert.equal(jobs()[0].attempts, 5);
  assert.equal(jobs()[0].status, "FAILED");
  assert.doesNotMatch(JSON.stringify(jobs()), /private-smtp-detail/);
});

test("opt-in only; no retroactive receipts when the feature is enabled", async t => {
  const { db, add, ledger, newWorker, inbox, jobs } = fixture(t, { disabled: true });
  add("payment_01", noon);
  ledger.recordManualPayment("payment_01", payment("payment_01"), "operator");
  assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='subscription_email_outbox'").get(), undefined);
  await newWorker().runOnce();
  assert.equal(inbox.length, 0);
  assert.equal(jobs().length, 0);
});


test("history is scoped, bounded, and readable when the worker is disabled; old outbox upgrades in place", async t => {
  const { db, add, newWorker, set } = fixture(t, { disabled: true });
  const id = "notice_001";
  add(id, noon + 7 * DAY);
  add("notice_002", noon + 7 * DAY);
  assert.deepEqual(readSubscriptionEmailHistory(db, id), { enabled: false, truncated: false, items: [] });
  db.exec(`CREATE TABLE subscription_email_outbox (
    event_key TEXT PRIMARY KEY, license_id TEXT NOT NULL REFERENCES licenses(id),
    recipient_hash TEXT NOT NULL, kind TEXT NOT NULL, paid_through TEXT NOT NULL,
    payment_key TEXT, status TEXT NOT NULL, attempts INTEGER NOT NULL,
    next_attempt_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );`);
  const insert = db.prepare("INSERT INTO subscription_email_outbox VALUES(?,?,?,'D7',?,NULL,'SENT',1,0,?,?)");
  for (let i = 0; i < 55; i++) insert.run("test_" + i, id, "recipient hash", iso(noon + DAY), noon + i, noon + i);
  insert.run("other", "notice_002", "other hash", iso(noon + DAY), noon + 55, noon + 55);
  const history = readSubscriptionEmailHistory(db, id);
  assert.equal(history.enabled, false);
  assert.equal(history.truncated, true);
  assert.equal(history.items.length, 50);
  assert.deepEqual(history.items[0], {
    id: "test_54", kind: "D7", status: "SENT", attempts: 1, createdAt: iso(noon + 54),
    updatedAt: iso(noon + 54), canRetry: false,
  });
  assert.ok(history.items.every(item => !item.canRetry && item.id !== "other"));
  const worker = newWorker();
  set(noon + 2 * DAY);
  await worker.runOnce();
  assert.deepEqual(readSubscriptionEmailHistory(db, id, worker), { ...history, enabled: true });
});

test("changed recipient, renewed or suspended notice and stale receipt cannot be manually retried", async t => {
  const { db, add, ledger, worker, set, jobs } = fixture(t, { send: () => { throw new Error("no SMTP"); } });
  add("notice_001", noon + DAY);
  add("notice_002", noon + DAY);
  add("payment_01", noon);
  add("payment_02", noon);
  ledger.recordManualPayment("payment_01", payment("payment_01"), "operator");
  ledger.recordManualPayment("payment_02", payment("payment_02"), "operator");
  await worker.runOnce();
  db.exec("UPDATE subscription_email_outbox SET status='FAILED',attempts=5");
  db.prepare("UPDATE licenses SET paid_through=? WHERE id=?").run(iso(noon + 7 * DAY), "notice_001");
  db.exec("UPDATE licenses SET status='SUSPENDED' WHERE id='notice_002'");
  db.exec("UPDATE accounts SET email='nuevo@example.test' WHERE license_id='payment_01'");
  for (const j of jobs().filter(row => row.license_id !== "payment_02")) {
    assert.equal(readSubscriptionEmailHistory(db, j.license_id, worker).items[0].canRetry, false);
    assert.equal(worker.retryFailed(j.license_id, j.event_key), "email_retry_ineligible");
  }
  const receipt = jobs().find(row => row.license_id === "payment_02");
  assert.equal(readSubscriptionEmailHistory(db, receipt.license_id, worker).items[0].canRetry, true);
  set(noon + 3 * DAY);
  assert.equal(worker.retryFailed(receipt.license_id, receipt.event_key), "email_retry_ineligible");
  assert.ok(jobs().every(j => j.status === "FAILED" && j.manual_retry_at == null));
});

test("failed or interrupted manual delivery has no automatic or second manual replay", async t => {
  const { db, add, ledger, worker, newWorker, set, jobs, inbox } = fixture(t, { send: () => { throw new Error("no SMTP"); } });
  add("payment_01", noon);
  add("payment_02", noon);
  ledger.recordManualPayment("payment_01", payment("payment_01"), "operator");
  ledger.recordManualPayment("payment_02", payment("payment_02"), "operator");
  db.exec("UPDATE subscription_email_outbox SET status='FAILED',attempts=5");
  for (const j of jobs()) {
    assert.equal(worker.retryFailed(j.license_id, j.event_key), null);
    assert.equal(worker.retryFailed(j.license_id, j.event_key), "email_retry_not_failed");
  }
  // Faked process interruption after claiming the second job but before the result was saved.
  db.prepare("UPDATE subscription_email_outbox SET status='SENDING',attempts=6,next_attempt_at=? WHERE license_id='payment_02'").run(noon + 5 * minute);
  await worker.runOnce();
  assert.deepEqual(jobs().map(j => j.status), ["FAILED", "SENDING"]);
  set(noon + 6 * minute);
  await newWorker().runOnce();
  assert.ok(jobs().every(j => j.status === "FAILED" && j.attempts === 6));
  for (const j of jobs()) assert.equal(worker.retryFailed(j.license_id, j.event_key), "email_retry_limit");
  assert.equal(inbox.length, 0);
});
