import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import type Database from "better-sqlite3-multiple-ciphers";
import { storeFiscalSnapshot } from "./fiscal-documents";
import { readVatSnapshots } from "./fiscal-vat";
import type {
  FiscalProfile,
  FiscalReview,
  FiscalReviewInput,
  FiscalSimulation,
  FiscalSimulationRequest,
  FiscalSimulationState,
  OrderDto,
} from "@gastronomy/contracts";
import {
  fiscalReceiverIdentity,
  type FiscalVatSnapshots,
} from "@gastronomy/domain";

type Db = InstanceType<typeof Database>;
type Prepare = (input: FiscalReviewInput) => {
  profile: FiscalProfile;
  order: OrderDto;
  review: FiscalReview;
  priorDeposit?: { id: string; serial: number };
  snapshots: FiscalVatSnapshots;
};
type Attempt = FiscalSimulation & {
  issuerKey: string;
  requestTag: string;
  orderVersion: number;
  retryOf: string | null;
  depositMinor: number;
  depositOrigin: string | null;
  depositTag: string | null;
};

// A preview is valid only in this process. The approval echo is an opaque tag:
// recovery compares the persisted copies, without recovering the buyer's data.
const sessionSecret = randomBytes(32);
export function bindFiscalPreview(
  profile: FiscalProfile,
  order: OrderDto,
  input: FiscalReviewInput,
  review: FiscalReview,
  userId: string,
): FiscalReview {
  if (
    review.amountMinor === null ||
    !review.vat ||
    review.vat.status === "INCOMPLETE"
  )
    return review;
  const previewKey = createHmac("sha256", sessionSecret)
    .update(
      JSON.stringify([
        "SIMULATION",
        userId,
        order.id,
        order.version,
        profile,
        review,
        fiscalReceiverIdentity(input, order.totalMinor + order.depositMinor),
        order.depositMinor,
        order.items.map((i) => [
          i.id,
          i.productId,
          i.productNameSnapshot,
          i.quantity,
          i.unitPriceMinorSnapshot,
          i.discountMinorSnapshot,
          i.modifiers,
          i.halves,
          i.comboComponents,
        ]),
        order.discountMinor,
        order.deliveryFeeMinor,
      ]),
    )
    .digest("hex");
  return { ...review, previewKey };
}

const select = `SELECT id,order_id AS orderId,order_number AS orderNumber,order_version AS orderVersion,
    issuer_key AS issuerKey,point AS pointOfSaleNumber,class AS invoiceClass,serial,amount_minor AS amountMinor,
    stage,deposit_minor AS depositMinor,deposit_origin AS depositOrigin,deposit_tag AS depositTag,
    request_tag AS requestTag,scenario,state,retry_of AS retryOf,created_at AS createdAt,updated_at AS updatedAt
    FROM fiscal_sim_attempts`;
function dto(a: Attempt): FiscalSimulation {
  return {
    id: a.id,
    stage: a.stage,
    orderId: a.orderId,
    orderNumber: a.orderNumber,
    invoiceClass: a.invoiceClass,
    pointOfSaleNumber: a.pointOfSaleNumber,
    serial: a.serial,
    amountMinor: a.amountMinor,
    scenario: a.scenario,
    state: a.state,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}
function byId(db: Db, id: string) {
  if (typeof id !== "string" || !id) throw Error("Elegí un ensayo fiscal.");
  const attempt = db.prepare(select + " WHERE id=?").get(id) as
    Attempt | undefined;
  if (!attempt) throw Error("El ensayo fiscal no existe.");
  return attempt;
}

// Payment changes the order version. Freeze the commercial terms separately
// so a later balance can only refer to the same buyer, issuer and composition.
function saleTag(order: OrderDto, snapshots: FiscalVatSnapshots) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "sale-v1",
        order.id,
        order.depositMinor,
        order.totalMinor,
        order.deliveryFeeMinor,
        order.discountMinor,
        snapshots.delivery,
        order.items.map((i) => [
          i.id,
          i.quantity,
          i.unitPriceMinorSnapshot,
          i.discountMinorSnapshot,
          i.lineTotalMinor,
          i.halves,
          i.comboComponents,
          snapshots.items.get(i.id),
          snapshots.parts?.get(i.id),
          i.modifiers.map((m) => [
            m.id,
            m.unitPriceMinorSnapshot,
            snapshots.modifiers.get(m.id),
          ]),
        ]),
      ]),
    )
    .digest("hex");
}

function depositTag(
  id: string,
  profile: FiscalProfile,
  order: OrderDto,
  input: FiscalReviewInput,
  snapshots: FiscalVatSnapshots,
) {
  const identity = createHash("sha256")
    .update(
      JSON.stringify([
        "deposit-v1",
        id,
        profile,
        input.receiver,
        fiscalReceiverIdentity(input, order.totalMinor + order.depositMinor),
      ]),
    )
    .digest("hex");
  return saleTag(order, snapshots) + "." + identity;
}

export function findPriorDeposit(
  db: Db,
  profile: FiscalProfile,
  order: OrderDto,
  input: FiscalReviewInput,
  snapshots: FiscalVatSnapshots,
) {
  if (input.depositMode === "DEPOSIT") return undefined;
  const row = db
    .prepare(
      `SELECT id,serial,state,deposit_tag tag FROM fiscal_sim_attempts
    WHERE order_id=? AND stage='DEPOSIT' AND state IN ('PENDING','MISMATCH','AUTHORIZED')`,
    )
    .get(order.id) as
    { id: string; serial: number; state: string; tag: string } | undefined;
  if (!row) return undefined;
  if (row.state !== "AUTHORIZED")
    throw Error(
      "Revisá la seña en Pedidos → Comprobantes antes de facturar el saldo.",
    );
  if (
    !order.depositMinor ||
    row.tag !== depositTag(row.id, profile, order, input, snapshots)
  )
    throw Error(
      "El pedido o el receptor no coincide con la factura de la seña.",
    );
  const valid = db
    .prepare(
      `SELECT 1 FROM fiscal_sim_attempts a JOIN fiscal_sim_responses r ON a.id=r.attempt_id
    WHERE a.id=? AND a.stage=r.stage AND a.order_id=r.order_id AND a.issuer_key=r.issuer_key AND a.deposit_minor=a.amount_minor
      AND a.point=r.point AND a.class=r.class AND a.serial=r.serial AND a.request_tag=r.request_tag
      AND a.amount_minor=r.amount_minor AND a.amount_minor=? AND r.result='AUTHORIZED'
      AND NOT EXISTS (SELECT 1 FROM fiscal_sim_credits WHERE invoice_id=a.id)`,
    )
    .get(row.id, order.depositMinor);
  if (!valid)
    throw Error("Revisá el comprobante de la seña antes de facturar el saldo.");
  return { id: row.id, serial: row.serial };
}

function reserve(
  db: Db,
  actor: string,
  req: Extract<FiscalSimulationRequest, { action: "SUBMIT" }>,
  prepare: Prepare,
) {
  if (!["APPROVE", "REJECT", "OFFLINE", "TIMEOUT"].includes(req.scenario))
    throw Error("Elegí un escenario válido del simulador.");
  const { profile, order, review, priorDeposit, snapshots } = prepare(
    req.input,
  );
  if (!review.previewKey || review.amountMinor === null)
    throw Error("El pedido tiene datos o impuestos pendientes de revisión.");
  if (req.previewKey !== review.previewKey)
    throw Error(
      "Cambió la revisión fiscal. Volvé a verificar el pedido y el receptor.",
    );
  const stage = review.deposit?.mode === "DEPOSIT" ? "DEPOSIT" : "SALE";
  if (
    stage === "DEPOSIT" &&
    db
      .prepare(
        `SELECT 1 FROM fiscal_sim_attempts WHERE order_id=? AND stage='SALE'
    AND state IN ('PENDING','MISMATCH','AUTHORIZED')`,
      )
      .get(order.id)
  )
    throw Error("Este pedido ya tiene una factura en revisión o aprobada.");
  const last = db
    .prepare(
      select + " WHERE order_id=? AND stage=? ORDER BY rowid DESC LIMIT 1",
    )
    .get(order.id, stage) as Attempt | undefined;
  if (
    last &&
    last.requestTag === review.previewKey &&
    last.retryOf === (req.retryOf ?? null)
  ) {
    // A duplicate click/retransmission returns its result; it never drives the service.
    return { attempt: last, created: false };
  }
  if (
    last &&
    (!["NOT_FOUND", "REJECTED"].includes(last.state) || last.id !== req.retryOf)
  )
    throw Error(
      "Ya hay un ensayo para este pedido. Consultá su resultado antes de volver a intentar.",
    );
  if (!last && req.retryOf !== undefined)
    throw Error("El reintento no corresponde a este pedido.");

  const issuerKey = createHash("sha256")
    .update("SIMULATION:" + profile.taxId)
    .digest("hex");
  const series = [issuerKey, profile.pointOfSaleNumber, review.suggestedClass];
  const blocked = db
    .prepare(
      `SELECT 1 FROM fiscal_sim_attempts WHERE issuer_key=? AND point=? AND class=?
    AND state IN ('PENDING','MISMATCH')`,
    )
    .get(...series);
  if (blocked)
    throw Error(
      "Hay un resultado sin resolver en esta serie. Revisá Pedidos → Comprobantes.",
    );
  const serial = Number(
    db
      .prepare(
        `SELECT COALESCE(MAX(serial),0)+1 FROM fiscal_sim_attempts
    WHERE issuer_key=? AND point=? AND class=? AND state='AUTHORIZED'`,
      )
      .pluck()
      .get(...series),
  );
  if (!Number.isSafeInteger(serial) || serial < 1 || serial > 99999999)
    throw Error("Se agotó la serie de prueba.");
  const id = randomUUID(),
    now = new Date().toISOString();
  db.prepare(
    `INSERT INTO fiscal_sim_attempts(id,order_id,order_number,order_version,issuer_key,point,class,
     serial,amount_minor,request_tag,scenario,state,retry_of,actor_id,created_at,updated_at,stage,deposit_minor,deposit_origin,deposit_tag)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,'PENDING',?,?,?,?,?,?,?,?)`,
  ).run(
    id,
    order.id,
    order.number,
    order.version,
    ...series,
    serial,
    review.amountMinor,
    review.previewKey,
    req.scenario,
    last?.id ?? null,
    actor,
    now,
    now,
    stage,
    order.depositMinor,
    priorDeposit?.id ?? null,
    stage === "DEPOSIT"
      ? depositTag(id, profile, order, req.input, snapshots)
      : null,
  );
  storeFiscalSnapshot(db, id, profile, order, review);
  return { attempt: byId(db, id), created: true };
}

// This is the entire provider: no fetch, credentials, endpoint or real sequence.
// It commits independently of the POS acknowledgment so TIMEOUT survives a restart.
function mockReply(db: Db, id: string) {
  const a = byId(db, id);
  if (a.state !== "PENDING" || a.scenario === "OFFLINE") return;
  db.prepare(
    `INSERT INTO fiscal_sim_responses(attempt_id,issuer_key,point,class,serial,order_id,amount_minor,request_tag,result,stage)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    a.id,
    a.issuerKey,
    a.pointOfSaleNumber,
    a.invoiceClass,
    a.serial,
    a.orderId,
    a.amountMinor,
    a.requestTag,
    a.scenario === "REJECT" ? "REJECTED" : "AUTHORIZED",
    a.stage,
  );
}

function consult(
  db: Db,
  id: string,
  actor: string,
  readOrder: (id: string) => OrderDto,
) {
  const a = byId(db, id);
  if (a.state !== "PENDING") return dto(a);
  // Only a successful, empty lookup in this synchronous simulator proves
  // absence. A failed lookup rolls back and must never authorize a retry.
  const responses = db
    .prepare(
      `SELECT * FROM fiscal_sim_responses WHERE attempt_id=? OR
      (result='AUTHORIZED' AND ((order_id=? AND stage=?) OR (issuer_key=? AND point=? AND class=? AND serial=?)))`,
    )
    .all(
      a.id,
      a.orderId,
      a.stage,
      a.issuerKey,
      a.pointOfSaleNumber,
      a.invoiceClass,
      a.serial,
    ) as Record<string, unknown>[];
  const response = responses[0];
  let state: FiscalSimulationState = "NOT_FOUND";
  if (response) {
    // Collecting the balance while the deposit response is in flight changes
    // the version. Only accept it if all original commercial terms still match.
    const order =
      a.stage === "DEPOSIT"
        ? (() => {
            const current = readOrder(a.orderId);
            return (
              current.lifecycleStatus === "CONFIRMED" &&
              current.operationalStatus !== "CANCELLED" &&
              current.payments.every(
                (p) =>
                  p.status === "ACTIVE" &&
                  p.refundedMinor === 0 &&
                  p.methodCode !== "ACCOUNT",
              ) &&
              current.depositMinor === a.depositMinor &&
              a.depositMinor === a.amountMinor &&
              a.depositTag?.split(".")[0] ===
                saleTag(current, readVatSnapshots(db, a.orderId))
            );
          })()
        : db
            .prepare(
              `SELECT 1 FROM orders WHERE id=? AND version=? AND deposit_minor=?
       AND lifecycle_status='CONFIRMED' AND operational_status!='CANCELLED'
       AND payment_status='PAID' AND paid_minor=total_minor AND total_minor+?=?
       AND NOT EXISTS (SELECT 1 FROM fiscal_sim_credits WHERE invoice_id=?)`,
            )
            .get(
              a.orderId,
              a.orderVersion,
              a.depositMinor,
              a.depositOrigin ? 0 : a.depositMinor,
              a.amountMinor,
              a.depositOrigin,
            );
    const matches =
      order &&
      responses.length === 1 &&
      response.attempt_id === a.id &&
      response.stage === a.stage &&
      response.order_id === a.orderId &&
      response.issuer_key === a.issuerKey &&
      response.point === a.pointOfSaleNumber &&
      response.class === a.invoiceClass &&
      response.serial === a.serial &&
      response.amount_minor === a.amountMinor &&
      response.request_tag === a.requestTag;
    state = !matches
      ? "MISMATCH"
      : response.result === "AUTHORIZED"
        ? "AUTHORIZED"
        : "REJECTED";
  }
  db.prepare(
    `UPDATE fiscal_sim_attempts SET state=?,updated_at=?,resolved_by=? WHERE id=? AND state='PENDING'`,
  ).run(state, new Date().toISOString(), actor, id);
  return dto(byId(db, id));
}

export function simulateFiscal(
  db: Db,
  actor: string,
  req: FiscalSimulationRequest,
  prepare: Prepare,
  readOrder: (id: string) => OrderDto,
): FiscalSimulation[] {
  if (req?.action === "LIST") {
    if (req.orderId !== undefined) {
      if (typeof req.orderId !== "string" || !req.orderId)
        throw Error("Elegí un pedido.");
      const last = (
        req.stage === undefined
          ? db
              .prepare(select + " WHERE order_id=? ORDER BY rowid DESC LIMIT 1")
              .get(req.orderId)
          : db
              .prepare(
                select +
                  " WHERE order_id=? AND stage=? ORDER BY rowid DESC LIMIT 1",
              )
              .get(req.orderId, req.stage)
      ) as Attempt | undefined;
      return last ? [dto(last)] : [];
    }
    const all = db
      .prepare(
        select +
          ` WHERE state IN ('PENDING','MISMATCH') OR rowid IN
      (SELECT rowid FROM fiscal_sim_attempts ORDER BY rowid DESC LIMIT 50)
      ORDER BY state IN ('PENDING','MISMATCH') DESC,rowid DESC`,
      )
      .all() as Attempt[];
    return all.map(dto);
  }
  if (req?.action === "CONSULT")
    return [
      db.transaction(() => consult(db, req.id, actor, readOrder)).immediate(),
    ];
  if (req?.action !== "SUBMIT") throw Error("Acción de simulación no válida.");
  // The intent must be durable before crossing the simulated network boundary.
  if (db.inTransaction)
    throw Error("No se puede simular dentro de otra operación.");
  const { attempt, created } = db
    .transaction(() => reserve(db, actor, req, prepare))
    .immediate();
  if (!created || attempt.scenario === "OFFLINE") return [dto(attempt)];
  try {
    db.transaction(() => mockReply(db, attempt.id)).immediate();
    if (attempt.scenario === "TIMEOUT") return [dto(attempt)];
    return [
      db
        .transaction(() => consult(db, attempt.id, actor, readOrder))
        .immediate(),
    ];
  } catch {
    // No implicit resend if committing or acknowledging the response failed.
    return [dto(byId(db, attempt.id))];
  }
}
