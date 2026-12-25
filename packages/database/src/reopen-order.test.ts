import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { configuredTestRepository } from "./configured-test-repository";
import type { ReopenOrderInput } from "@gastronomy/contracts";
import type { SqliteGastronomyRepository } from "./sqlite-repository";

function fixture(run: (repo: SqliteGastronomyRepository) => void) {
  const dir = mkdtempSync(join(tmpdir(), "gastronomy-reopen-order-"));
  const path = join(dir, "test.sqlite");
  const repo = configuredTestRepository(path, { adminPin: "2468", seedStarterCatalog: true });
  try {
    run(repo);
  } finally {
    repo.close();
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()));
    assert.ok(basename(dir).startsWith("gastronomy-reopen-order-"));
    rmSync(dir, { recursive: true, force: true });
  }
}

function deliveredTakeaway(repo: SqliteGastronomyRepository, payments: { methodCode: "CASH" | "TRANSFER" | "ACCOUNT"; amountMinor: number; receivedMinor?: number }[]) {
  const order = repo.createOrder({ type: "TAKEAWAY", customerName: "Prueba", customerPhone: "11 4000-1234" });
  const populated = repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
  const confirmed = repo.confirmOrder({ orderId: order.id });
  const withAmounts = payments.map((payment) => ({ ...payment, amountMinor: payment.receivedMinor === 0 ? populated.totalMinor + 100_000 : payment.amountMinor || populated.totalMinor,
    ...(payment.receivedMinor === 0 ? { receivedMinor: populated.totalMinor + 100_000 } : {}) }));
  const cashWithChange = withAmounts.find((payment) => payment.receivedMinor != null);
  const settled = repo.payOrder({ orderId: order.id, payments: withAmounts,
    ...(cashWithChange ? { change: { methodCode: "CASH", amountMinor: cashWithChange.receivedMinor! - populated.totalMinor } } : {}),
    ...(payments.some((p) => p.methodCode === "ACCOUNT") ? { customerId: repo.createCustomer({ name: "Prueba", phone: "11 4000-1234" }).id } : {}) });
  repo.updateOrderStatus(order.id, "DELIVERED");
  return { order: repo.getOrder(order.id), total: populated.totalMinor, confirmed, settled };
}

function versionOf(repo: SqliteGastronomyRepository, orderId: string): number {
  const version = repo.getOrder(orderId).version;
  assert.ok(version !== undefined);
  return version;
}

function countQuery(repo: SqliteGastronomyRepository, sql: string, ...params: string[]): number {
  const row = repo.db.prepare(sql).get(...params) as { count: number };
  return row.count;
}

function reopen(repo: SqliteGastronomyRepository, orderId: string, expectedVersion: number, overrides: Partial<ReopenOrderInput> = {}) {
  return repo.reopenOrder({ orderId, expectedVersion, undoPayment: true, reason: "Corrección operativa", authorizerPin: "2468", ...overrides });
}

test("reabre TAKEAWAY mixto CASH+TRANSFER como void de cobro, con idempotencia y neto único", () => fixture((repo) => {
  repo.openCashSession({ openingAmountMinor: 0 });
  const draft = repo.createOrder({ type: "TAKEAWAY", customerName: "Prueba", customerPhone: "11 4000-1234" });
  const item = repo.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
  const confirmed = repo.confirmOrder({ orderId: draft.id });
  const cash = Math.floor(item.totalMinor / 2);
  const paid = repo.payOrder({ orderId: draft.id, payments: [
    { methodCode: "CASH", amountMinor: cash },
    { methodCode: "TRANSFER", amountMinor: item.totalMinor - cash },
  ] });
  repo.updateOrderStatus(draft.id, "DELIVERED");
  const input: ReopenOrderInput = { orderId: draft.id, expectedVersion: versionOf(repo, draft.id), undoPayment: true, reason: "Cobro incorrecto", authorizerPin: "2468", idempotencyKey: "reopen-mixed-takeaway" };
  const reopened = repo.reopenOrder(input);
  assert.equal(reopened.operationalStatus, "IN_PREPARATION");
  assert.equal(reopened.paymentStatus, "UNPAID");
  assert.equal(reopened.paidMinor, 0);
  assert.equal(repo.reopenOrder(input).version, reopened.version);
  const voids = repo.db.prepare("SELECT amount_minor, affects_cash, reference_id FROM cash_movements WHERE order_id=? AND type='SALE_VOID'").all(draft.id) as { amount_minor: number; affects_cash: number; reference_id: string }[];
  assert.equal(voids.length, 2);
  assert.equal(voids.reduce((sum, row) => sum + row.amount_minor, 0), confirmed.totalMinor);
  assert.equal(countQuery(repo, "SELECT COUNT(*) count FROM cash_movements WHERE order_id=? AND type='REFUND'", draft.id), 0);
  assert.equal(repo.bootstrap().cashSession?.salesTotalMinor, 0);
  assert.equal((repo.db.prepare("SELECT COUNT(*) count FROM audit_log WHERE entity_id=? AND action='ORDER_REOPENED'").get(draft.id) as { count: number }).count, 1);
  assert.throws(() => repo.refundPayment({ orderId: draft.id, paymentId: paid.payments[0]!.id, reason: "No debe reembolsar", authorizerPin: "2468" }), /anulado|vigente|no se puede|no existe/i);
}));

test("PIN inválido, versión stale, caja de otro turno y mesa ocupada no mutan parcialmente", () => fixture((repo) => {
  const session = repo.openCashSession({ openingAmountMinor: 0 });
  const table = repo.ensureTable(72);
  const draft = repo.createOrder({ type: "DINE_IN", tableId: table.id });
  repo.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
  const confirmed = repo.confirmOrder({ orderId: draft.id });
  const paid = repo.payOrder({ orderId: draft.id, payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }] });
  repo.updateOrderStatus(draft.id, "DELIVERED");
  const before = repo.getOrder(draft.id);
  const version = versionOf(repo, draft.id);
  const movements = countQuery(repo, "SELECT COUNT(*) count FROM cash_movements WHERE order_id=?", draft.id);
  assert.throws(() => reopen(repo, draft.id, version, { authorizerPin: "0000" }), /PIN|autoriz/i);
  assert.throws(() => reopen(repo, draft.id, version - 1), /cambió|versión/i);
  assert.equal(repo.getOrder(draft.id).version, before.version);
  assert.equal(countQuery(repo, "SELECT COUNT(*) count FROM cash_movements WHERE order_id=?", draft.id), movements);
  const second = repo.createOrder({ type: "DINE_IN", tableId: table.id });
  repo.addOrderItem({ orderId: second.id, productId: "starter-muzza-grande" });
  repo.confirmOrder({ orderId: second.id });
  assert.throws(() => reopen(repo, draft.id, version), /mesa.*pedido abierto/i);
  assert.equal(repo.getOrder(draft.id).version, before.version);
  repo.cancelOrder({ orderId: second.id, reason: "Liberar mesa de prueba", authorizerPin: "2468" });
  repo.closeCashSession({ countedAmountMinor: 0, closingFloatAmountMinor: 0, force: true, reason: "Cambio de turno", authorizerPin: "2468" });
  repo.openCashSession({ openingAmountMinor: 0 });
  assert.throws(() => reopen(repo, draft.id, version), /turno original/i);
  assert.equal(repo.getOrder(draft.id).version, before.version);
  assert.equal(paid.payments.length, 1);
  assert.equal(String(session.id), before.cashSessionCreatedId);
}));

test("no deshace cobros con vuelto y conserva el pedido cerrado", () => fixture((repo) => {
  repo.openCashSession({ openingAmountMinor: 10_000_000 });
  const order = deliveredTakeaway(repo, [{ methodCode: "CASH", amountMinor: 0, receivedMinor: 0 }]);
  assert.ok(order.total > 0);
  assert.throws(() => reopen(repo, order.order.id, versionOf(repo, order.order.id)), /vuelto/i);
  assert.equal(repo.getOrder(order.order.id).operationalStatus, "DELIVERED");
  assert.equal(repo.getOrder(order.order.id).paidMinor, order.order.paidMinor);
}));

test("deshacer el cobro ACCOUNT al reabrir quita la deuda sin una devolución en efectivo", () => fixture((repo) => {
  repo.openCashSession({ openingAmountMinor: 100 });
  const due = deliveredTakeaway(repo, [{ methodCode: "ACCOUNT", amountMinor: 0 }]);
  const profile = () => repo.getCustomerProfile({ customerId: due.order.customerId!, page: 1, pageSize: 10 });
  const retained = reopen(repo, due.order.id, versionOf(repo, due.order.id), { undoPayment: false });
  assert.equal(profile().metrics.outstandingMinor, due.total);
  const unpaid = reopen(repo, due.order.id, retained.version!);
  assert.equal(unpaid.paidMinor, 0);
  assert.deepEqual(profile().accountCharges, []);
  assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 100);
  assert.equal(countQuery(repo, "SELECT COUNT(*) count FROM cash_movements WHERE order_id=? AND type='SALE_VOID' AND affects_cash=0", due.order.id), 1);
  assert.equal(repo.cancelOrder({ orderId: due.order.id, reason: "Duplicado", authorizerPin: "2468" }).operationalStatus, "CANCELLED");
}));

test("un recibo de cuenta corriente impide deshacer el cobro sin alterar la venta", () => fixture((repo) => {
  repo.openCashSession({ openingAmountMinor: 0 });
  const due = deliveredTakeaway(repo, [{ methodCode: "ACCOUNT", amountMinor: 0 }]);
  repo.settleCustomerAccount({ customerId: due.order.customerId!, methodCode: "CASH", amountMinor: due.total });
  assert.throws(() => reopen(repo, due.order.id, versionOf(repo, due.order.id)), /cobrad/i);
  assert.equal(repo.getOrder(due.order.id).operationalStatus, "DELIVERED");
  assert.equal(repo.getOrder(due.order.id).paidMinor, due.order.paidMinor);
  assert.equal(countQuery(repo, "SELECT COUNT(*) count FROM cash_movements WHERE order_id=? AND type='SALE_VOID'", due.order.id), 0);
}));

test("deshacer cierre y cobro mixto de mesa revierte sólo una vez la deuda y el efectivo registrado", () => fixture((repo) => {
  repo.openCashSession({ openingAmountMinor: 100 });
  const table = repo.ensureTable(73);
  const customer = repo.createCustomer({ name: "Ana", phone: "11 4000-1034" });
  const { id: orderId } = repo.createOrder({ type: "DINE_IN", tableId: table.id });
  repo.addOrderItem({ orderId, productId: "starter-muzza-grande" });
  const { totalMinor } = repo.confirmOrder({ orderId });
  const delivered = repo.completeOrder({
    orderId, customerId: customer.id, finalStatus: "DELIVERED",
    payments: [{ methodCode: "CASH", amountMinor: 300 }, { methodCode: "ACCOUNT", amountMinor: totalMinor - 300 }],
  });
  const balance = () => repo.getCustomerProfile({ customerId: customer.id, page: 1, pageSize: 10 }).metrics.outstandingMinor;
  assert.equal(balance(), totalMinor - 300);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 400);
  const undo = () => reopen(repo, orderId, delivered.version!, { idempotencyKey: "reopen-account-table" });
  assert.equal(undo().paidMinor, 0);
  assert.equal(undo().paidMinor, 0);
  assert.equal(balance(), 0);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 100);
  assert.equal(countQuery(repo, "SELECT COUNT(*) count FROM cash_movements WHERE order_id=? AND type='SALE_VOID'", orderId), 2);
  repo.cancelOrder({ orderId, authorizerPin: "2468", reason: "Anular la mesa" });
  assert.equal(repo.bootstrap().tables.find(t => t.id === table.id)?.currentOrderId, null);
}));
