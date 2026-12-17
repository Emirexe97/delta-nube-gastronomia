import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { canFinishExpiredShift } from "./expired-shift.ts";

const end = "2026-12-11T15:00:00.000Z";
const before = "2026-12-11T14:59:59.999Z";
const expired = { businessSession: "SIGNED_IN", state: "EXPIRED", graceUntil: end } as const;
function store() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE cash_sessions (id TEXT PRIMARY KEY, opened_at TEXT, status TEXT);
    CREATE TABLE orders (id TEXT PRIMARY KEY, created_at TEXT, operational_status TEXT,
      cash_session_paid_id TEXT, cash_session_created_id TEXT);
    CREATE TABLE delivery_ledger (id TEXT PRIMARY KEY, order_id TEXT);
    CREATE TABLE print_jobs (id TEXT PRIMARY KEY, order_id TEXT, kind TEXT, status TEXT);
    INSERT INTO cash_sessions VALUES ('turno', '${before}', 'OPEN');
    INSERT INTO orders VALUES
      ('previo', '${before}', 'READY', NULL, 'anterior'),
      ('limite', '${end}', 'PENDING', NULL, 'turno'),
      ('entregado', '${before}', 'DELIVERED', 'turno', 'anterior'),
      ('cancelado', '${before}', 'CANCELLED', NULL, 'turno');
    INSERT INTO delivery_ledger VALUES ('este', 'entregado'), ('otro', 'previo'), ('nuevo', 'limite');
    INSERT INTO print_jobs VALUES
      ('queued-kitchen', 'previo', 'KITCHEN_ORDER', 'QUEUED'),
      ('failed-bill', 'entregado', 'CUSTOMER_BILL', 'FAILED'),
      ('printed', 'previo', 'KITCHEN_ORDER', 'PRINTED'),
      ('new-order', 'limite', 'KITCHEN_ORDER', 'QUEUED'),
      ('invalid-kind', 'previo', 'OTHER', 'QUEUED');
  `);
  return db;
}

test("el vencimiento sólo permite terminar el pedido preexistente y cerrar la caja, incluso si viene de otro turno", (t) => {
  const db = store(); t.after(() => db.close());
  const order = { orderId: "previo" };
  for (const method of ["payOrder", "cancelOrder", "markOrderServed", "confirmOrder", "discardDraftOrder", "activeQr", "checkQr", "cancelQr"]) {
    assert.equal(canFinishExpiredShift(db, expired, method, order), true, method);
    for (const orderId of ["limite", "entregado", "cancelado", "inexistente"])
      assert.equal(canFinishExpiredShift(db, expired, method, { orderId, createdAt: before }), false);
  }
  assert.equal(canFinishExpiredShift(db, expired, "completeOrder", { ...order, finalStatus: "DELIVERED" }), true);
  assert.equal(canFinishExpiredShift(db, expired, "completeOrder", { ...order, finalStatus: "CANCELLED" }), false);
  assert.equal(canFinishExpiredShift(db, expired, "updateOrderStatus", { ...order, status: "PENDING" }), false);
  assert.equal(canFinishExpiredShift(db, expired, "updateOrderStatus", { ...order, status: "READY" }), true);
  assert.equal(canFinishExpiredShift(db, expired, "printOrder", { orderId: "entregado", kind: "CUSTOMER_BILL" }), true);
  assert.equal(canFinishExpiredShift(db, expired, "closeCashSession", { cashSessionId: "turno" }), true);
  assert.equal(canFinishExpiredShift(db, expired, "closeCashSession", { cashSessionId: "anterior" }), false);
  for (const method of ["createOrder", "openCashSession", "repeatOrder", "addOrderItem", "removeOrderItem", "startQr", "configureQr", "importQrReleases",
    "registerCashMovement", "reopenOrder", "refundPayment", "confirmDelayedWaiterBatch", "updateSettings"]) {
    assert.equal(canFinishExpiredShift(db, expired, method, order), false, method);
  }
});

test("el fin de prueba no tiene gracia; suspensión, sesión cerrada y reloj inválido no habilitan excepciones", (t) => {
  const db = store(); t.after(() => db.close());
  const trial = { startedAt: "2026-11-21T15:00:00.000Z", endsAt: end };
  assert.equal(canFinishExpiredShift(db, { ...expired, trial }, "closeCashSession", {}), true);
  assert.equal(canFinishExpiredShift(db, { ...expired, trial: { ...trial, endsAt: before } }, "closeCashSession", {}), false);
  for (const state of ["SUSPENDED", "INVALID", "CLOCK_ROLLBACK", "UNACTIVATED", "NOT_CONFIGURED"] as const) {
    assert.equal(canFinishExpiredShift(db, { ...expired, state }, "closeCashSession", {}), false);
    assert.equal(canFinishExpiredShift(db, { ...expired, state }, "payOrder", { orderId: "previo" }), false);
  }
  assert.equal(canFinishExpiredShift(db, { ...expired, businessSession: "SIGNED_OUT" }, "closeCashSession", {}), false);
  assert.equal(canFinishExpiredShift(db, { ...expired, graceUntil: null }, "closeCashSession", {}), false);
  assert.equal(canFinishExpiredShift(db, { ...expired, businessSession: "LEGACY" }, "closeCashSession", {}), true);
  db.exec("UPDATE cash_sessions SET status='CLOSED'");
  assert.equal(canFinishExpiredShift(db, expired, "closeCashSession", {}), false);
  db.prepare("INSERT INTO cash_sessions VALUES ('posterior', ?, 'OPEN')").run(end);
  assert.equal(canFinishExpiredShift(db, expired, "payOrder", { orderId: "previo" }), false);
});

test("rendición de delivery: todas las deudas deben pertenecer a pedidos previos del turno actual", (t) => {
  const db = store(); t.after(() => db.close());
  const allowed = (ledgerIds: string[]) => canFinishExpiredShift(db, expired, "settleDelivery", { ledgerIds });
  assert.equal(allowed(["este"]), true);
  for (const invalid of [[], ["este", "otro"], ["nuevo"], ["este", "desconocido"]])
    assert.equal(allowed(invalid), false);
});

test("reintento y confirmación de impresión validan job pendiente y autorizan desde sus datos locales", (t) => {
  const db = store(); t.after(() => db.close());
  for (const method of ["retryPrint", "confirmPrintReceived"]) {
    assert.equal(canFinishExpiredShift(db, expired, method, { jobId: "queued-kitchen" }), true, method);
    assert.equal(canFinishExpiredShift(db, expired, method, { jobId: "failed-bill" }), true, method);
    for (const jobId of ["printed", "new-order", "invalid-kind", "missing"])
      assert.equal(canFinishExpiredShift(db, expired, method, { jobId }), false, `${method}: ${jobId}`);
    // Renderer cannot substitute a different, eligible order or print kind.
    assert.equal(canFinishExpiredShift(db, expired, method, {
      jobId: "new-order", orderId: "previo", kind: "KITCHEN_ORDER", status: "QUEUED",
    }), false, `${method}: forged payload`);
  }
  assert.equal(canFinishExpiredShift(db, { ...expired, state: "SUSPENDED" }, "retryPrint", { jobId: "queued-kitchen" }), false);
  assert.equal(canFinishExpiredShift(db, { ...expired, businessSession: "SIGNED_OUT" }, "confirmPrintReceived", { jobId: "queued-kitchen" }), false);
});
