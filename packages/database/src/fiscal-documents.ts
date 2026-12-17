import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3-multiple-ciphers";
import type {
  FiscalCopyData,
  FiscalCreditInput,
  FiscalDocument,
  FiscalHistoryInput,
  FiscalProfile,
  FiscalReview,
  OrderDto,
} from "@gastronomy/contracts";

type Db = InstanceType<typeof Database>;

// Save only printable values, never a full order, identity or payment record.
export function storeFiscalSnapshot(
  db: Db,
  id: string,
  profile: FiscalProfile,
  order: OrderDto,
  review: FiscalReview,
) {
  const snapshot: FiscalCopyData["snapshot"] = {
    issuer: profile.taxpayerName,
    deposit: review.deposit,
    lineDiscountMinor: order.items.reduce(
      (sum, i) => sum + i.discountMinorSnapshot,
      0,
    ),
    ...(review.vat?.status === "CALCULATED"
      ? {
          rates: review.vat.rates,
          exemptMinor: review.vat.exemptMinor,
          nonTaxedMinor: review.vat.nonTaxedMinor,
        }
      : {}),
    items: order.items.map((item) => ({
      name: item.productNameSnapshot,
      quantity: item.quantity,
      totalMinor: item.lineTotalMinor,
    })),
    discountMinor: order.discountMinor,
    deliveryMinor: order.deliveryFeeMinor,
    vatMinor: review.vat?.status === "CALCULATED" ? review.vat.vatMinor : null,
  };
  db.prepare(
    "INSERT INTO fiscal_sim_snapshots(attempt_id,snapshot_json) VALUES (?,?)",
  ).run(id, JSON.stringify(snapshot));
}

const documents = `
  SELECT a.id,'INVOICE' kind,a.state,a.order_number orderNumber,a.class invoiceClass,
    a.point,a.serial,a.amount_minor amountMinor,a.created_at createdAt,
    NULL reason,NULL originalId,NULL originalSerial,a.stage,
    (SELECT serial FROM fiscal_sim_attempts WHERE id=a.deposit_origin) depositSerial
  FROM fiscal_sim_attempts a
  UNION ALL
  SELECT n.id,'CREDIT','AUTHORIZED',a.order_number,n.class,n.point,n.serial,n.amount_minor,
    n.created_at,n.reason,n.invoice_id,a.serial,a.stage,NULL
  FROM fiscal_sim_credits n JOIN fiscal_sim_attempts a ON a.id=n.invoice_id`;

// Calculate balances and copies only for the selected page.
function read(
  db: Db,
  where: string,
  args: (string | number)[],
  limit: number,
  offset: number,
) {
  return db
    .prepare(
      `SELECT d.*,
    COALESCE((SELECT SUM(amount_minor) FROM fiscal_sim_credits WHERE invoice_id=d.id),0) creditedMinor,
    (SELECT COUNT(*) FROM fiscal_sim_copies WHERE document_id=d.id AND status='PRINTED') copies
    FROM (SELECT * FROM (${documents}) WHERE ${where}
      ORDER BY createdAt DESC,id DESC LIMIT ? OFFSET ?) d
    ORDER BY d.createdAt DESC,d.id DESC`,
    )
    .all(...args, limit, offset) as FiscalDocument[];
}

function one(db: Db, id: string) {
  if (typeof id !== "string" || !id) throw Error("Elegí un comprobante.");
  const doc = read(db, "id=?", [id], 1, 0)[0];
  if (!doc) throw Error("No se encontró el comprobante.");
  return doc;
}

function localDay(day: string, next = false) {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day))
    throw Error("Revisá las fechas.");
  const date = new Date(day + "T00:00:00");
  if (
    !Number.isFinite(date.valueOf()) ||
    date.getDate() !== Number(day.slice(-2))
  )
    throw Error("Revisá las fechas.");
  if (next) date.setDate(date.getDate() + 1);
  return date.toISOString();
}

const filters = {
  ALL: "1",
  APPROVED: "state='AUTHORIZED' AND kind='INVOICE'",
  CREDIT: "kind='CREDIT'",
  PENDING: "state IN ('PENDING','MISMATCH')",
  REJECTED: "state IN ('REJECTED','NOT_FOUND')",
};
export function fiscalHistory(
  db: Db,
  { query = "", filter = "ALL", from, to, offset = 0 }: FiscalHistoryInput,
) {
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    typeof filter !== "string" ||
    !Object.hasOwn(filters, filter) ||
    typeof query !== "string" ||
    query.length > 50
  )
    throw Error("Revisá los filtros.");
  const where = [filters[filter]],
    args: (number | string)[] = [];
  if (from) {
    where.push("createdAt>=?");
    args.push(localDay(from));
  }
  if (to) {
    where.push("createdAt<?");
    args.push(localDay(to, true));
  }
  if (from && to && from > to)
    throw Error("La fecha inicial es posterior a la final.");
  const q = query.trim().replace(/^SIM-/i, "");
  if (q) {
    const pair = /^(\d{1,5})\s*-\s*(\d{1,8})$/.exec(q);
    if (pair) {
      where.push("point=? AND serial=?");
      args.push(Number(pair[1]), Number(pair[2]));
    } else if (/^#?\d{1,14}$/.test(q)) {
      const n = Number(q.replace("#", ""));
      if (q.startsWith("#")) {
        where.push("orderNumber=?");
        args.push(n);
      } else {
        where.push("(orderNumber=? OR serial=?)");
        args.push(n, n);
      }
    } else return { rows: [], more: false };
  }
  const rows = read(db, where.join(" AND "), args, 21, offset);
  return { rows: rows.slice(0, 20), more: rows.length > 20 };
}

// The stored echo identifies the original buyer without ever asking for their details again.
function approvedInvoice(db: Db, id: string) {
  const invoice = db
    .prepare(
      `SELECT a.issuer_key issuer,a.point,a.class,a.amount_minor amount
    FROM fiscal_sim_attempts a JOIN fiscal_sim_responses r ON r.attempt_id=a.id
      AND a.order_id=r.order_id AND a.request_tag=r.request_tag AND a.issuer_key=r.issuer_key AND a.stage=r.stage
      AND a.point=r.point AND a.class=r.class AND a.serial=r.serial AND a.amount_minor=r.amount_minor
    WHERE a.id=? AND a.state='AUTHORIZED' AND r.result='AUTHORIZED'`,
    )
    .get(id) as
    | { issuer: string; point: number; class: string; amount: number }
    | undefined;
  if (!invoice) throw Error("No se pudo verificar la factura aprobada.");
  return invoice;
}

export function fiscalCredit(db: Db, actor: string, input: FiscalCreditInput) {
  return db
    .transaction(() => {
      const {
        invoiceId,
        expectedBalanceMinor: expected,
        amountMinor: amount,
        requestId,
        reason,
      } = input;
      if (
        typeof invoiceId !== "string" ||
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        !Number.isSafeInteger(expected) ||
        expected <= 0 ||
        !["RETURN", "PRICE", "CANCEL"].includes(reason) ||
        typeof requestId !== "string" ||
        !/^[a-zA-Z0-9_-]{8,100}$/.test(requestId)
      )
        throw Error("Revisá el importe y el motivo de la nota.");
      const previous = db
        .prepare(
          `SELECT id,invoice_id,amount_minor,reason,actor_id,expected_balance
       FROM fiscal_sim_credits WHERE request_id=?`,
        )
        .get(requestId) as Record<string, unknown> | undefined;
      if (previous) {
        if (
          previous.invoice_id !== invoiceId ||
          previous.amount_minor !== amount ||
          previous.reason !== reason ||
          previous.actor_id !== actor ||
          previous.expected_balance !== expected
        )
          throw Error("Esta confirmación ya se usó para otra nota.");
        return one(db, String(previous.id));
      }
      const invoice = approvedInvoice(db, invoiceId);
      const balance = invoice.amount - one(db, invoiceId).creditedMinor;
      if (balance !== expected)
        throw Error("El saldo cambió. Volvé a abrir la factura.");
      if (amount > balance)
        throw Error("El importe supera el saldo de la factura.");
      const series = [invoice.issuer, invoice.point, invoice.class];
      const serial = Number(
        db
          .prepare(
            `SELECT COALESCE(MAX(serial),0)+1 FROM fiscal_sim_credits
      WHERE issuer_key=? AND point=? AND class=?`,
          )
          .pluck()
          .get(...series),
      );
      if (!Number.isSafeInteger(serial) || serial > 99999999)
        throw Error("Se agotó la serie de prueba.");
      const id = randomUUID();
      db.prepare(
        `INSERT INTO fiscal_sim_credits(id,request_id,invoice_id,issuer_key,point,class,serial,expected_balance,amount_minor,reason,actor_id,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        id,
        requestId,
        invoiceId,
        ...series,
        serial,
        expected,
        amount,
        reason,
        actor,
        new Date().toISOString(),
      );
      return one(db, id);
    })
    .immediate();
}

export function beginFiscalCopy(db: Db, actor: string, id: string) {
  return db
    .transaction(() => {
      const document = one(db, id);
      const origin = document.originalId ?? document.id;
      approvedInvoice(db, origin);
      const raw = db
        .prepare(
          "SELECT snapshot_json FROM fiscal_sim_snapshots WHERE attempt_id=?",
        )
        .pluck()
        .get(origin);
      // Version 68 only stored totals. Never reconstruct a historical copy from today's menu.
      const snapshot: FiscalCopyData["snapshot"] =
        typeof raw === "string" ? JSON.parse(raw) : null;
      const copyId = randomUUID();
      db.prepare(
        "INSERT INTO fiscal_sim_copies(id,document_id,actor_id,status,created_at) VALUES (?,?,?,'PREVIEW',?)",
      ).run(copyId, id, actor, new Date().toISOString());
      return { copyId, document, snapshot };
    })
    .immediate();
}

export function finishFiscalCopy(
  db: Db,
  id: string,
  status: "PRINTED" | "CANCELED" | "FAILED",
) {
  const result = db
    .prepare(
      "UPDATE fiscal_sim_copies SET status=? WHERE id=? AND status='PREVIEW'",
    )
    .run(status, id);
  if (result.changes !== 1)
    throw Error("No se pudo registrar el resultado de la copia.");
}
