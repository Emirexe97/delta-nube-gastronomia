import type Database from "better-sqlite3-multiple-ciphers";
import { createHash, randomUUID } from "node:crypto";
import type {
  PayOrderInput,
  QrIntent,
  QrSettings,
  QrReleaseSummary,
  QrState,
  QrTarget,
  UserDto,
} from "@gastronomy/contracts";
import { assertPermission } from "@gastronomy/domain";
import { readReleases, releaseCredit } from "./qr-releases";

export type QrSecret = QrSettings & { cipher: string };
export type QrRow = Omit<QrIntent, "test" | "qrImage"> & {
  sandbox: number;
  sellerId: string;
  posId: string;
  version: number;
  sessionId: string;
  actorId: string;
  qrData: string | null;
};
export type QrResult =
  | {
      remoteId: string;
      state: "PENDING" | "CANCELED" | "EXPIRED";
      qrData?: string;
    }
  | {
      remoteId: string;
      state: "PAID";
      transactionId: string;
      paymentRef: string | null;
    };
const select = `SELECT q.id, q.order_id orderId, COALESCE(o.shift_number,o.number) number,
  q.amount_minor amountMinor,q.test sandbox,q.state,q.created_at createdAt,q.remote_id remoteId,
  q.payment_ref paymentRef,q.released_at releasedAt,q.net_minor netMinor,q.qr_data qrData,
  q.seller_id sellerId,q.pos_id posId,q.order_version version,q.cash_session_id sessionId,q.actor_id actorId
  FROM mp_qr_intents q JOIN orders o ON o.id=q.order_id`;
const active = "q.state IN ('CREATING','PENDING')";
function qrDto(r: QrRow): QrIntent {
  const {
    id,
    orderId,
    number,
    amountMinor,
    state,
    createdAt,
    remoteId,
    paymentRef,
    releasedAt,
    netMinor,
  } = r;
  return {
    id,
    orderId,
    number,
    amountMinor,
    state,
    createdAt,
    remoteId,
    paymentRef,
    releasedAt,
    netMinor,
    test: !!r.sandbox,
  };
}

export class QrLedger {
  readonly toIntent = qrDto;
  private db: InstanceType<typeof Database>;
  private actor: () => Pick<UserDto, "id" | "permissions">;
  private collect: (input: PayOrderInput, actorId: string) => void;
  constructor(
    db: InstanceType<typeof Database>,
    actor: () => Pick<UserDto, "id" | "permissions">,
    collect: (input: PayOrderInput, actorId: string) => void,
  ) {
    this.db = db;
    this.actor = actor;
    this.collect = collect;
  }
  config(): QrSecret {
    const json = this.db
      .prepare("SELECT value_json FROM settings WHERE key='mp_qr'")
      .pluck()
      .get();
    return json
      ? JSON.parse(String(json))
      : { enabled: false, test: true, posId: "", sellerId: "", cipher: "" };
  }
  settings(): QrSettings {
    const { enabled, test, posId, sellerId } = this.config();
    return { enabled, test, posId, sellerId };
  }
  mode() {
    const cfg = this.config();
    return cfg.enabled
      ? cfg.test
        ? ("TEST" as const)
        : ("LIVE" as const)
      : undefined;
  }
  configure(input: QrSecret) {
    assertPermission(this.actor().permissions, "settings.manage");
    return this.db
      .transaction(() => {
        if (
          this.db
            .prepare(
              `SELECT 1 FROM mp_qr_intents q WHERE ${active} AND
        (?=0 OR test<>? OR seller_id<>? OR pos_id<>?) LIMIT 1`,
            )
            .get(+input.enabled, +input.test, input.sellerId, input.posId)
        )
          throw Error(
            "Hay un QR pendiente. Consultalo o cancelalo antes de cambiar la configuración.",
          );
        if (input.enabled && (!input.cipher || !input.sellerId || !input.posId))
          throw Error("Faltan los datos de Mercado Pago.");
        this.db
          .prepare(
            `INSERT INTO settings(key,value_json,updated_at) VALUES ('mp_qr',?,?)
        ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at`,
          )
          .run(JSON.stringify(input), new Date().toISOString());
        return this.settings();
      })
      .immediate();
  }
  panel() {
    assertPermission(this.actor().permissions, "settings.manage");
    const records = this.db
      .prepare(
        select +
          ` WHERE ${active} OR (q.state='PAID' AND q.released_at IS NULL)
      OR q.id IN (SELECT id FROM mp_qr_intents ORDER BY created_at DESC LIMIT 50)
      ORDER BY (${active}) DESC,q.created_at DESC`,
      )
      .all() as QrRow[];
    return { settings: this.settings(), intents: records.map(qrDto) };
  }
  active(orderId: string) {
    assertPermission(this.actor().permissions, "payments.collect");
    return this.db
      .prepare(select + ` WHERE ${active} AND q.order_id=?`)
      .get(orderId) as QrRow | undefined;
  }
  get(target: QrTarget): QrRow {
    assertPermission(this.actor().permissions, "payments.collect");
    const row = this.db
      .prepare(select + " WHERE q.id=? AND q.order_id=?")
      .get(target.intentId, target.orderId) as QrRow | undefined;
    if (!row) throw Error("No se encontró el cobro QR de este pedido.");
    return row;
  }
  reserve(
    input: {
      orderId: string;
      version: number;
      amountMinor: number;
      test: boolean;
    },
    cfg: QrSecret,
  ) {
    const user = this.actor();
    assertPermission(user.permissions, "payments.collect");
    return this.db
      .transaction(() => {
        const current = this.config();
        if (
          !cfg.enabled ||
          current.cipher !== cfg.cipher ||
          !current.enabled ||
          cfg.test !== input.test ||
          current.test !== cfg.test ||
          current.posId !== cfg.posId ||
          current.sellerId !== cfg.sellerId
        )
          throw Error(
            "La configuración del QR cambió. Volvé a abrir el cobro.",
          );
        if (this.active(input.orderId))
          throw Error(
            "Este pedido ya tiene un QR pendiente. Consultá su estado.",
          );
        const order = this.db
          .prepare(
            `SELECT o.version,o.total_minor-o.paid_minor balance,cs.id session
        FROM orders o JOIN cash_sessions cs ON cs.id=o.cash_session_created_id AND cs.status='OPEN'
        WHERE o.id=? AND o.lifecycle_status='CONFIRMED' AND o.operational_status NOT IN ('CANCELLED','DELIVERED')
        AND COALESCE(o.collected_by_driver,0)=0 AND o.payment_status<>'PAID'`,
          )
          .get(input.orderId) as
          { version: number; balance: number; session: string } | undefined;
        if (
          !order ||
          order.version !== input.version ||
          order.balance !== input.amountMinor ||
          !Number.isSafeInteger(order.balance) ||
          order.balance <= 0
        )
          throw Error(
            "Revisá la caja, el estado y el saldo del pedido antes de generar el QR.",
          );
        const intentId = randomUUID();
        const now = new Date().toISOString();
        this.db
          .prepare(
            `INSERT INTO mp_qr_intents(id,order_id,cash_session_id,actor_id,order_version,
        amount_minor,test,seller_id,pos_id,state,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,'CREATING',?,?)`,
          )
          .run(
            intentId,
            input.orderId,
            order.session,
            user.id,
            order.version,
            order.balance,
            +cfg.test,
            cfg.sellerId,
            cfg.posId,
            now,
            now,
          );
        return this.get({ intentId, orderId: input.orderId });
      })
      .immediate();
  }
  rejectCreation(row: QrRow) {
    this.db
      .prepare(
        "UPDATE mp_qr_intents SET state='REJECTED',updated_at=? WHERE id=? AND state='CREATING' AND remote_id IS NULL",
      )
      .run(new Date().toISOString(), row.id);
  }
  apply(target: QrTarget, result: QrResult) {
    return this.db
      .transaction(() => {
        const row = this.get(target);
        if (row.remoteId && row.remoteId !== result.remoteId)
          throw Error("La referencia del QR no coincide.");
        if (row.state !== "PENDING" && row.state !== "CREATING") return row;
        const now = new Date().toISOString();
        const paid = result.state === "PAID";
        const state: QrState =
          paid && row.sandbox ? "TEST_APPROVED" : result.state;
        // Release the mutation guard only INSIDE this transaction. A failed
        // posting rolls back the transition as well, so a GET can retry it.
        this.db
          .prepare(
            `UPDATE mp_qr_intents SET remote_id=?,state=?,transaction_id=?,payment_ref=?,qr_data=?,updated_at=? WHERE id=?`,
          )
          .run(
            result.remoteId,
            state,
            paid ? result.transactionId : null,
            paid ? result.paymentRef : null,
            result.state === "PENDING" ? (result.qrData ?? row.qrData) : null,
            now,
            row.id,
          );
        if (paid && !row.sandbox) {
          const valid = this.db
            .prepare(
              `SELECT 1 FROM orders o JOIN cash_sessions c ON c.id=o.cash_session_created_id
          WHERE o.id=? AND c.id=? AND c.status='OPEN' AND o.version=? AND o.total_minor-o.paid_minor=?`,
            )
            .get(row.orderId, row.sessionId, row.version, row.amountMinor);
          if (!valid)
            throw Error("No coincide el saldo o la caja. No vuelvas a cobrar.");
          this.db
            .prepare(
              `INSERT OR IGNORE INTO payment_methods(id,code,name,affects_cash,active,sort_order)
          VALUES('payment-mp-qr','MP_QR','Mercado Pago · QR',0,0,90)`,
            )
            .run();
          const reference = result.paymentRef ?? result.transactionId;
          this.collect({
            orderId: row.orderId,
            idempotencyKey: "mp-qr:" + row.id,
            terminalId: "mp-qr",
            payments: [
              { methodCode: "MP_QR", amountMinor: row.amountMinor, reference },
            ],
          }, row.actorId);
          const local = this.db
            .prepare(
              `SELECT p.id FROM payments p JOIN payment_methods m ON m.id=p.payment_method_id
          WHERE p.order_id=? AND p.cash_session_id=? AND m.code='MP_QR' AND p.reference=? AND p.amount_minor=?`,
            )
            .pluck()
            .get(row.orderId, row.sessionId, reference, row.amountMinor);
          if (!local)
            throw Error(
              "No se pudo vincular el pago. Volvé a consultar, no vuelvas a cobrar.",
            );
          this.db
            .prepare("UPDATE mp_qr_intents SET local_payment_id=? WHERE id=?")
            .run(local, row.id);
        }
        return this.get(target);
      })
      .immediate();
  }
  // No confirmation = read-only preview. Recalculate against the current ledger
  // under the write lock before applying the exact plan the operator reviewed.
  importReleases(csv: string, confirmFingerprint?: string): QrReleaseSummary {
    const actor = this.actor();
    assertPermission(actor.permissions, "settings.manage");
    const report = readReleases(csv);
    const run = this.db.transaction(() => {
      const summary: QrReleaseSummary = {
        matched: 0,
        duplicate: 0,
        skipped: report.skipped,
        excluded: report.excluded,
        review: 0,
        reviewOrders: [],
        grossMinor: 0,
        netMinor: 0,
        fingerprint: "",
      };
      const query = this.db.prepare(
        `SELECT q.amount_minor, q.payment_ref, q.released_at, q.release_source, q.net_minor,
                COALESCE(o.shift_number,o.number) number
         FROM mp_qr_intents q JOIN orders o ON o.id=q.order_id
         WHERE q.id=? AND q.state='PAID' AND q.test=0 AND q.local_payment_id IS NOT NULL`,
      );
      const changes = [];
      for (const [reference, lines] of report.payments) {
        const row = query.get(reference) as
          | {
              amount_minor: number;
              payment_ref: string | null;
              released_at: string | null;
              release_source: string | null;
              net_minor: number | null;
              number: number;
            }
          | undefined;
        if (!row) {
          summary.skipped += lines.length;
          continue;
        }
        let credit: ReturnType<typeof releaseCredit> = null;
        let review = false;
        for (const line of lines) {
          const next = releaseCredit(line, row.payment_ref, row.amount_minor);
          if (!next) {
            review = true;
            continue;
          }
          const prior =
            credit ??
            (row.released_at
              ? {
                  source: row.release_source,
                  date: row.released_at,
                  net: row.net_minor,
                }
              : null);
          if (prior) {
            if (
              prior.source !== next.source ||
              prior.net !== next.net ||
              Date.parse(prior.date) !== Date.parse(next.date)
            )
              throw Error(
                "Una liberación contradice un registro anterior. Revisá el reporte.",
              );
            summary.duplicate++;
          }
          credit = next;
        }
        if (review) {
          summary.review++;
          if (summary.reviewOrders.length < 10)
            summary.reviewOrders.push(row.number);
        } else if (credit && !row.released_at) {
          changes.push({ reference, ...credit });
          summary.matched++;
          summary.grossMinor += credit.gross;
          summary.netMinor += credit.net;
          if (!Number.isSafeInteger(summary.grossMinor))
            throw Error(
              "El total es demasiado grande. Usá un período más corto.",
            );
        }
      }
      summary.fingerprint = createHash("sha256")
        .update(csv)
        .update("\0")
        .update(JSON.stringify([actor.id, summary, changes]))
        .digest("hex");
      if (confirmFingerprint !== undefined) {
        if (confirmFingerprint !== summary.fingerprint)
          throw Error(
            "El reporte o la conciliación cambió. Volvé a revisar el CSV.",
          );
        const set = this.db
          .prepare(`UPDATE mp_qr_intents SET release_source=?, released_at=?,net_minor=?,reconciled_at=?,reconciled_by=?
          WHERE id=? AND released_at IS NULL`);
        const now = new Date().toISOString();
        for (const item of changes) {
          if (
            set.run(
              item.source,
              item.date,
              item.net,
              now,
              actor.id,
              item.reference,
            ).changes !== 1
          )
            throw Error("La conciliación cambió. Volvé a revisar el CSV.");
        }
      }
      return summary;
    });
    return confirmFingerprint === undefined ? run.deferred() : run.immediate();
  }
}
