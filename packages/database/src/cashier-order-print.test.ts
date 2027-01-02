import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { configuredTestRepository } from "./configured-test-repository";

test("cuenta de retiro/envío: autorización, versión, idempotencia y pagos independientes", () => {
  const repo = configuredTestRepository(":memory:", { seedStarterCatalog: true });
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    const cashier = repo.createUser({ fullName: "Caja", roleCode: "CASHIER", pin: "1357", authorizerPin: "2468" });
    const token = repo.pairWaiterSession({
      challengeId: repo.createWaiterChallenge(cashier.id, "CASHIER").challengeId, pin: "1357",
    }).sessionToken;
    const draft = repo.createOrder({ type: "TAKEAWAY", customerName: "Prueba", customerPhone: "1122334455" });
    repo.addOrderItem({ orderId: draft.id, productId: "starter-gaseosa", quantity: 1 });
    const order = repo.confirmOrder({ orderId: draft.id });
    const command = { action: "ORDER_PRINT", requestId: randomUUID(), orderId: order.id,
      expectedVersion: order.version, kind: "CUSTOMER_BILL" };
    const settings = repo.getSettings();
    assert.equal(repo.getCashierState(token).canPrintBill, false);
    assert.throws(() => repo.submitCashierCommand(token, command), /impresora directa/);
    settings.printing.bill.mode = "SYSTEM_DIRECT";
    settings.printing.bill.deviceName = "Cuenta de prueba";
    repo.saveSettings(settings);
    assert.equal(repo.getCashierState(token).canPrintBill, true);
    assert.equal(repo.getCashierState(token).orders.find(o => o.id === order.id)?.version, order.version);
    const payments = () => repo.db.prepare("SELECT * FROM payments ORDER BY id").all();
    const before = payments();
    for (const patch of [{ expectedVersion: Number(order.version) - 1 }, { kind: "KITCHEN_ORDER" },
      { orderId: "missing" }, { paymentId: "injected" }])
      assert.throws(() => repo.submitCashierCommand(token, { ...command, ...patch }));
    const receipt = repo.submitCashierCommand(token, command);
    assert.equal(receipt.printKind, "CUSTOMER_BILL");
    assert.ok(receipt.printJobId);
    assert.equal(repo.submitCashierCommand(token, command).created, false);
    assert.throws(() => repo.submitCashierCommand(token, { ...command, kind: "KITCHEN_ORDER" }));
    assert.deepEqual(payments(), before);
    repo.markPrintJob(receipt.printJobId, "PRINTED");
    repo.payOrder({ orderId: order.id, payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
    const paid = repo.getOrder(order.id);
    const paidPayments = payments();
    assert.ok(repo.submitCashierCommand(token, { ...command, requestId: randomUUID(), expectedVersion: paid.version }).printJobId);
    assert.deepEqual(payments(), paidPayments);
    repo.db.prepare("DELETE FROM role_permissions WHERE role_id=(SELECT role_id FROM users WHERE id=?) AND permission_code IN ('*','orders.reprint')").run(cashier.id);
    assert.equal(repo.getCashierState(token).canPrintBill, false);
    assert.throws(() => repo.submitCashierCommand(token, { ...command, requestId: randomUUID(), expectedVersion: paid.version }), /permiso/);
  } finally { repo.close(); }
});
