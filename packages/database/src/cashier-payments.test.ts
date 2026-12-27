import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { rmSync } from "node:fs";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";
import { configuredTestRepository } from "./configured-test-repository";

function setup() {
  const repo = configuredTestRepository(":memory:", { seedStarterCatalog: true });
  const previous = repo.openCashSession({ openingAmountMinor: 0 });
  repo.closeCashSession({ countedAmountMinor: 0 });
  const shift = repo.openCashSession({ openingAmountMinor: 10_000 });
  const user = (fullName: string, pin: string) =>
    repo.createUser({ fullName, roleCode: "CASHIER", pin, authorizerPin: "2468" });
  const pc1 = user("Caja PC1", "1357");
  const pc2 = user("Caja PC2", "1358");
  const pair = (id: string, pin: string, collect: boolean) =>
    repo.pairWaiterSession({
      challengeId: repo.createWaiterChallenge(id, "CASHIER", false, collect).challengeId, pin,
    }).sessionToken;
  const token1 = pair(pc1.id, "1357", true);
  const token2 = pair(pc2.id, "1358", true);
  const unprivileged = pair(pc1.id, "1357", false);
  const draft = () => repo.createOrder({ type: "TAKEAWAY", customerName: "Prueba", customerPhone: "1122334455" });
  const confirmed = () => {
    const order = draft();
    repo.addOrderItem({ orderId: order.id, productId: "starter-gaseosa", quantity: 2 });
    return repo.confirmOrder({ orderId: order.id });
  };
  const command = (token: string, orderId: string, methodCode = "CASH") => {
    const checkout = repo.getCashierCheckout(token, orderId);
    return { action: "COLLECT", requestId: randomUUID(), orderId, expectedVersion: checkout.version,
      expectedBalanceMinor: checkout.balanceMinor, methodCode };
  };
  const effects = () => Object.fromEntries(["orders", "payments", "cash_movements"].map(table =>
    [table, repo.db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
  return { repo, previous, shift, pc1, pc2, token1, token2, unprivileged, draft, confirmed, command, effects };
}

test("comparte saldo con escritorio y registra efectivo, vuelto y actor una sola vez", () => {
  const f = setup();
  try {
    const { repo, shift, token1, pc1, confirmed, command, effects } = f;
    assert.equal(repo.getCashierState(token1).canCollect, true);
    const order = confirmed();
    const desktop = confirmed();
    repo.payOrder({ orderId: desktop.id, payments: [{ methodCode: "CASH", amountMinor: desktop.totalMinor }] });
    const checkout = repo.getCashierCheckout(token1, order.id);
    assert.equal(checkout.balanceMinor, order.totalMinor);
    assert.ok(checkout.methods.some(method => method.code === "CASH"));
    const request = { ...command(token1, order.id), receivedMinor: checkout.balanceMinor + 1000 };
    const result = repo.submitCashierCommand(token1, request);
    assert.equal(result.orderId, order.id);
    assert.equal(result.created, true);
    const payment = repo.db.prepare(`SELECT cash_session_id,created_by_user_id,amount_minor,received_minor
      FROM payments WHERE order_id=? AND created_by_user_id=?`).get(order.id, pc1.id) as {
        cash_session_id: string; created_by_user_id: string; amount_minor: number; received_minor: number;
      };
    assert.equal(payment.cash_session_id, shift.id);
    assert.equal(payment.amount_minor, checkout.balanceMinor + 1000);
    assert.equal(payment.received_minor, checkout.balanceMinor + 1000);
    const movements = repo.db.prepare(`SELECT type,amount_minor,cash_session_id,user_id FROM cash_movements
      WHERE order_id=? AND user_id=? ORDER BY type`).all(order.id, pc1.id) as {
        type: string; amount_minor: number; cash_session_id: string; user_id: string;
      }[];
    assert.deepEqual(movements.map(m => [m.type, m.amount_minor]), [["REFUND", 1000], ["SALE", checkout.balanceMinor + 1000]]);
    assert.ok(movements.every(m => m.cash_session_id === shift.id));
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 10_000 + order.totalMinor + desktop.totalMinor);
    assert.equal(repo.getOrder(order.id).paidMinor, order.totalMinor);
    assert.equal(result.payment?.changeMinor, 1000);
    const before = effects();
    assert.equal(repo.submitCashierCommand(token1, request).created, false);
    assert.throws(() => repo.submitCashierCommand(token1, { ...request, receivedMinor: request.receivedMinor + 1 }));
    assert.deepEqual(effects(), before);
  } finally { f.repo.close(); }
});

test("la transferencia queda en el mismo turno sin aumentar el efectivo y el cierre revoca ambos puestos", () => {
  const f = setup();
  try {
    const { repo, token1, token2, shift, confirmed, command } = f;
    const order = confirmed();
    const payment = command(token1, order.id, "TRANSFER");
    repo.db.prepare("UPDATE payment_methods SET active=0 WHERE code='TRANSFER'").run();
    assert.throws(() => repo.submitCashierCommand(token1, payment), /medio de pago/);
    repo.db.prepare("UPDATE payment_methods SET active=1 WHERE code='TRANSFER'").run();
    repo.submitCashierCommand(token1, payment);
    const paid = repo.getOrder(order.id);
    assert.equal(paid.paymentStatus, "PAID");
    assert.equal(paid.cashSessionPaidId, shift.id);
    assert.equal(repo.getCashierState(token2).orders.find(o => o.id === order.id)?.balanceMinor, 0);
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 10_000);
    repo.completeOrder({ orderId: order.id, payments: [], finalStatus: "DELIVERED" });
    assert.equal(repo.closeCashSession({ countedAmountMinor: 10_000 }).status, "CLOSED");
    repo.openCashSession({ openingAmountMinor: 0 });
    assert.throws(() => repo.submitCashierCommand(token1, payment));
    assert.throws(() => repo.getCashierState(token2));
  } finally { f.repo.close(); }
});

test("dos puestos no cobran dos veces ni aceptan versiones atrasadas", () => {
  const f = setup();
  try {
    const { repo, token1, token2, confirmed, command, effects } = f;
    const order = confirmed();
    const first = command(token1, order.id);
    const second = command(token2, order.id);
    assert.notEqual(first.requestId, second.requestId);
    repo.payOrder({ orderId: order.id, payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
    const afterDesktop = effects();
    assert.throws(() => repo.submitCashierCommand(token1, first));
    assert.deepEqual(effects(), afterDesktop);
    const another = confirmed();
    const stale = command(token1, another.id);
    repo.addOrderItem({ orderId: another.id, productId: "starter-gaseosa", quantity: 1 });
    const fresh1 = command(token1, another.id);
    const fresh2 = command(token2, another.id);
    assert.throws(() => repo.submitCashierCommand(token1, { ...stale, expectedBalanceMinor: fresh1.expectedBalanceMinor }));
    repo.submitCashierCommand(token1, fresh1);
    const paid = effects();
    assert.throws(() => repo.submitCashierCommand(token2, fresh2));
    assert.throws(() => repo.payOrder({ orderId: another.id, payments: [{ methodCode: "CASH", amountMinor: fresh1.expectedBalanceMinor }] }));
    assert.deepEqual(effects(), paid);
  } finally { f.repo.close(); }
});

test("rechaza permisos, métodos, campos y pedidos fuera del alcance sin efectos parciales", () => {
  const f = setup();
  try {
    const { repo, previous, token1, token2, unprivileged, draft, confirmed, command, effects } = f;
    const order = confirmed();
    const request = command(token1, order.id);
    const unfinished = draft();
    const foreign = confirmed();
    repo.db.prepare("UPDATE orders SET cash_session_created_id=? WHERE id=?").run(previous.id, foreign.id);
    assert.equal(repo.getCashierState(unprivileged).canCollect, false);
    const before = effects();
    assert.throws(() => repo.getCashierCheckout(unprivileged, order.id));
    assert.throws(() => repo.submitCashierCommand(unprivileged, request));
    assert.throws(() => repo.getCashierCheckout(token1, unfinished.id));
    assert.throws(() => repo.getCashierCheckout(token1, foreign.id));
    for (const invalid of [
      { ...request, orderId: unfinished.id },
      { ...request, orderId: foreign.id },
      { ...request, methodCode: "ACCOUNT" },
      { ...request, methodCode: "MP_QR" },
      { ...request, methodCode: "TRANSFER", receivedMinor: 99999 },
      { ...request, expectedBalanceMinor: request.expectedBalanceMinor + 1 },
      { ...request, amountMinor: 1 },
      { ...request, payments: [{ methodCode: "CASH", amountMinor: 1 }] },
      { ...request, userId: f.pc2.id },
      { ...request, receivedMinor: -1 },
    ]) {
      assert.throws(() => repo.submitCashierCommand(token1, invalid));
      assert.deepEqual(effects(), before);
    }
    repo.revokeWaiterSession(token2);
    assert.throws(() => repo.getCashierCheckout(token2, order.id));
    assert.throws(() => repo.submitCashierCommand(token2, request));
    assert.deepEqual(effects(), before);
    const cfg = { enabled: true, test: false, cipher: "fake", posId: "LOCAL1", sellerId: "123" };
    repo.qrPayments.configure(cfg);
    repo.qrPayments.reserve({ orderId: order.id, version: order.version!, amountMinor: order.totalMinor, test: false }, cfg);
    assert.throws(() => repo.submitCashierCommand(token1, request), /QR pendiente/);
    repo.db.prepare("DELETE FROM role_permissions WHERE role_id=(SELECT role_id FROM users WHERE id=?) AND permission_code='payments.collect'").run(f.pc1.id);
    assert.equal(repo.getCashierState(token1).canCollect, false);
    assert.throws(() => repo.submitCashierCommand(token1, request), /autorizado/);
    assert.throws(() => repo.createWaiterChallenge(f.pc1.id, "CASHIER", false, true));
  } finally { f.repo.close(); }
});

test("migración 74 conserva vínculos sin cobros e invalida invitaciones pendientes al reiniciar", () => {
  const path = join(tmpdir(), "cashier-grant-" + randomUUID() + ".sqlite");
  let repo = configuredTestRepository(path, {});
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    const id = repo.currentUser().id;
    const invite = () => repo.createWaiterChallenge(id, "CASHIER").challengeId;
    const paired = repo.pairWaiterSession({ challengeId: invite(), pin: "2468" });
    const challengeId = invite();
    rewindPurchaseTestSchema(repo.db, 73);
    repo.close();
    repo = configuredTestRepository(path, {});
    assert.equal(repo.getCashierState(paired.sessionToken).canCollect, false);
    assert.throws(() => repo.pairWaiterSession({ challengeId, pin: "2468" }), /QR venció/);
  } finally {
    repo.close();
    for (const ext of ["", "-shm", "-wal"]) rmSync(path + ext, { force: true });
  }
});

test("migración 75 conserva cobros y evita ofrecer al cajero un vuelto histórico sin atribución", () => {
  const path = join(tmpdir(), "cashier-net-" + randomUUID() + ".sqlite");
  let repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    const shift = repo.openCashSession({ openingAmountMinor: 0 });
    const { sessionToken } = repo.pairWaiterSession({
      challengeId: repo.createWaiterChallenge(repo.currentUser().id, "CASHIER", false, true).challengeId,
      pin: "2468",
    });
    const sale = (change: number) => {
      const order = repo.createOrder({ type: "TAKEAWAY", customerName: "Legado", customerPhone: "1122334455" });
      repo.addOrderItem({ orderId: order.id, productId: "starter-gaseosa" });
      const confirmed = repo.confirmOrder({ orderId: order.id });
      return repo.payOrder({
        orderId: order.id, payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor + change }],
        ...(change ? { change: { methodCode: "CASH", amountMinor: change } } : {}),
      });
    };
    const exact = sale(0), gross = sale(500);
    rewindPurchaseTestSchema(repo.db, 74);
    repo.close();
    repo = configuredTestRepository(path, {});
    const { payments } = repo.getCashierRefunds(sessionToken);
    assert.deepEqual(payments.map(p => p.orderId), [exact.id]);
    assert.equal(repo.getOrder(gross.id).paidMinor, gross.totalMinor);
    assert.equal(repo.bootstrap().cashSession?.id, shift.id);
    assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, exact.totalMinor + gross.totalMinor);
  } finally {
    repo.close();
    for (const ext of ["", "-shm", "-wal"]) rmSync(path + ext, { force: true });
  }
});

test("cobro mixto compartido: registra cada medio, vuelto e idempotencia", () => {
  const f = setup();
  try {
    const { repo, token1, token2, confirmed, command, effects, shift } = f;
    const order = confirmed();
    const base = command(token1, order.id);
    const { methodCode: _method, ...common } = base;
    const cash = Math.floor(base.expectedBalanceMinor / 2);
    const request = { ...common, parts: [
      { methodCode: "CASH", amountMinor: cash },
      { methodCode: "TRANSFER", amountMinor: base.expectedBalanceMinor - cash },
    ], receivedMinor: cash + 500 };
    assert.equal(repo.getCashierCheckout(token2, order.id).balanceMinor, base.expectedBalanceMinor);
    assert.equal(repo.submitCashierCommand(token1, request).created, true);
    assert.equal(repo.getCashierState(token2).orders.find(o => o.id === order.id)?.balanceMinor, 0);
    assert.equal(repo.getOrder(order.id).paidMinor, base.expectedBalanceMinor);
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 10_000 + cash);
    const rows = repo.db.prepare(`SELECT p.id, pm.code, p.amount_minor, p.cash_session_id
      FROM payments p JOIN payment_methods pm ON pm.id=p.payment_method_id
      WHERE p.order_id=? ORDER BY pm.code`).all(order.id) as { id: string; code: string; amount_minor: number; cash_session_id: string }[];
    assert.deepEqual(rows.map(r => [r.code, r.amount_minor, r.cash_session_id]), [
      ["CASH", cash + 500, shift.id], ["TRANSFER", base.expectedBalanceMinor - cash, shift.id],
    ]);
    assert.equal(repo.getCashierRefunds(token2, 0).payments.find(p => p.paymentId === rows[0]!.id)?.refundableMinor, cash);
    const after = effects();
    assert.equal(repo.submitCashierCommand(token1, request).created, false);
    assert.throws(() => repo.submitCashierCommand(token1, { ...request, receivedMinor: cash + 501 }));
    assert.throws(() => repo.submitCashierCommand(token2, { ...request, requestId: randomUUID() }));
    assert.deepEqual(effects(), after);
    const entry = repo.getCashierRefunds(token2).payments.find(p => p.paymentId === rows[0]!.id)!;
    assert.throws(() => repo.refundPayment({ orderId: order.id, paymentId: entry.paymentId, amountMinor: cash + 1,
      reason: "No corresponde devolver el vuelto", authorizerPin: "2468" }));
    repo.submitCashierCommand(token2, { action: "REFUND", requestId: randomUUID(), orderId: order.id,
      expectedVersion: entry.version, paymentId: entry.paymentId, expectedRefundableMinor: cash, amountMinor: cash,
      reason: "Devolver el efectivo neto", authorizerPin: "2468" });
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 10_000);
    assert.deepEqual(repo.getCashierRefunds(token1).payments.map(p => p.paymentId), [rows[1]!.id]);
  } finally { f.repo.close(); }
});

test("rechaza mixtos inválidos sin movimientos ni cambios de pedido", () => {
  const f = setup();
  try {
    const { repo, token1, unprivileged, confirmed, command, effects } = f;
    const order = confirmed();
    const base = command(token1, order.id);
    const { methodCode: _method, ...common } = base;
    const cash = Math.floor(base.expectedBalanceMinor / 2);
    const part = { methodCode: "CASH", amountMinor: cash };
    const transfer = { methodCode: "TRANSFER", amountMinor: base.expectedBalanceMinor - cash };
    const before = effects();
    for (const invalid of [
      { parts: [] }, { parts: [part] }, { parts: [part, part] },
      { parts: [part, { ...transfer, amountMinor: 0 }] },
      { parts: [part, { ...transfer, amountMinor: -1 }] },
      { parts: [part, { ...transfer, amountMinor: 1.5 }] },
      { parts: [part, { ...transfer, amountMinor: Number.MAX_SAFE_INTEGER + 1 }] },
      { parts: [part, { ...transfer, amountMinor: transfer.amountMinor + 1 }] },
      ...["UNKNOWN", "ACCOUNT", "MP_QR"].map(methodCode => ({ parts: [part, { ...transfer, methodCode }] })),
      { parts: [part, transfer], methodCode: "CASH" },
      { parts: [part, transfer], receivedMinor: cash - 1 },
      { parts: [part, transfer], receivedMinor: cash + 0.5 },
      { parts: [part, transfer], expectedBalanceMinor: base.expectedBalanceMinor + 1 },
    ]) {
      assert.throws(() => repo.submitCashierCommand(token1, { ...common, ...invalid }));
      assert.deepEqual(effects(), before);
    }
    const valid = { ...common, parts: [part, transfer] };
    assert.throws(() => repo.submitCashierCommand(unprivileged, valid));
    repo.addOrderItem({ orderId: order.id, productId: "starter-gaseosa", quantity: 1 });
    const changed = effects();
    const fresh = repo.getCashierCheckout(token1, order.id);
    assert.throws(() => repo.submitCashierCommand(token1, { ...valid, expectedBalanceMinor: fresh.balanceMinor,
      parts: [part, { ...transfer, amountMinor: fresh.balanceMinor - cash }] }));
    assert.deepEqual(effects(), changed);
  } finally { f.repo.close(); }
});

test("devolución parcial autorizada: saldo, versión e idempotencia sin repetir el PIN", () => {
  const f = setup();
  try {
    const { repo, token1, token2, confirmed, command, effects, shift } = f;
    const order = confirmed();
    repo.submitCashierCommand(token1, command(token1, order.id));
    const entry = repo.getCashierRefunds(token1, 0).payments.find(p => p.orderId === order.id);
    assert.ok(entry);
    assert.equal(entry.refundableMinor, order.totalMinor);
    const request = { action: "REFUND", requestId: randomUUID(), orderId: order.id,
      expectedVersion: entry.version, paymentId: entry.paymentId, expectedRefundableMinor: entry.refundableMinor,
      amountMinor: 100, reason: "Corrección parcial", authorizerPin: "2468" };
    const result = repo.submitCashierCommand(token1, request);
    assert.equal(result.created, true);
    assert.equal(result.refund?.amountMinor, 100);
    assert.equal(result.orderId, order.id);
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 10_000 + order.totalMinor - 100);
    const movement = repo.db.prepare(`SELECT cash_session_id, amount_minor, user_id FROM cash_movements
      WHERE order_id=? AND type='REFUND'`).get(order.id) as { cash_session_id: string; amount_minor: number; user_id: string };
    assert.deepEqual(movement, { cash_session_id: shift.id, amount_minor: 100, user_id: f.pc1.id });
    const refund = repo.db.prepare(`SELECT created_by_user_id, authorized_by_user_id FROM payment_refunds
      WHERE order_id=? AND payment_id=?`).get(order.id, entry.paymentId) as { created_by_user_id: string; authorized_by_user_id: string };
    assert.equal(refund.created_by_user_id, f.pc1.id);
    assert.notEqual(refund.authorized_by_user_id, refund.created_by_user_id);
    const after = effects();
    const { authorizerPin: _pin, ...retry } = request;
    const receipt = repo.submitCashierCommand(token1, retry);
    assert.equal(receipt.created, false);
    assert.deepEqual(receipt.refund, result.refund);
    assert.throws(() => repo.submitCashierCommand(token1, { ...retry, amountMinor: 101 }));
    assert.throws(() => repo.submitCashierCommand(token1, { ...retry, requestId: randomUUID() }));
    assert.deepEqual(effects(), after);
    const fresh = repo.getCashierRefunds(token2, 0).payments.find(p => p.paymentId === entry.paymentId);
    assert.ok(fresh);
    assert.equal(fresh.refundableMinor, entry.refundableMinor - 100);
    assert.notEqual(fresh.version, entry.version);
    assert.throws(() => repo.submitCashierCommand(token2, { ...request, requestId: randomUUID() }));
    assert.throws(() => repo.submitCashierCommand(token2, { ...request, requestId: randomUUID(), expectedVersion: fresh.version }));
    assert.deepEqual(effects(), after);
    repo.submitCashierCommand(token2, { ...request, requestId: randomUUID(), expectedVersion: fresh.version,
      expectedRefundableMinor: fresh.refundableMinor, amountMinor: fresh.refundableMinor });
    assert.equal(repo.getCashierRefunds(token1, 0).payments.some(p => p.paymentId === entry.paymentId), false);
  } finally { f.repo.close(); }
});

test("devoluciones rechazan PIN, importes, permisos y caja ajena sin efectos", () => {
  const f = setup();
  try {
    const { repo, token1, unprivileged, confirmed, command, effects, previous } = f;
    const order = confirmed();
    repo.submitCashierCommand(token1, command(token1, order.id));
    const entry = repo.getCashierRefunds(token1, 0).payments.find(p => p.orderId === order.id);
    assert.ok(entry);
    const request = { action: "REFUND", requestId: randomUUID(), orderId: order.id,
      expectedVersion: entry.version, paymentId: entry.paymentId, expectedRefundableMinor: entry.refundableMinor,
      amountMinor: 100, reason: "Corrección parcial", authorizerPin: "2468" };
    const before = effects();
    for (const invalid of [
      { authorizerPin: "" }, { authorizerPin: "0000" }, { authorizerPin: undefined },
      { amountMinor: 0 }, { amountMinor: -1 }, { amountMinor: 1.5 },
      { amountMinor: entry.refundableMinor + 1 }, { expectedRefundableMinor: entry.refundableMinor + 1 },
      { expectedVersion: entry.version + 1 }, { paymentId: "desconocido" }, { reason: "" },
    ]) {
      assert.throws(() => repo.submitCashierCommand(token1, { ...request, ...invalid }));
      assert.deepEqual(effects(), before);
    }
    assert.throws(() => repo.getCashierRefunds(unprivileged, 0));
    assert.throws(() => repo.submitCashierCommand(unprivileged, request));
    repo.db.prepare("UPDATE orders SET cash_session_created_id=? WHERE id=?").run(previous.id, order.id);
    const foreign = effects();
    assert.equal(repo.getCashierRefunds(token1, 0).payments.some(p => p.orderId === order.id), false);
    assert.throws(() => repo.submitCashierCommand(token1, request));
    assert.deepEqual(effects(), foreign);
  } finally { f.repo.close(); }
});
