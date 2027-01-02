import assert from "node:assert/strict";
import test from "node:test";
import { configuredTestRepository } from "./configured-test-repository";

test("rechaza cobros y cierres con versión vieja antes de modificar el pedido", () => {
  const repo = configuredTestRepository(":memory:", { seedStarterCatalog: true });
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    const draft = repo.createOrder({ type: "TAKEAWAY", customerName: "Ana", customerPhone: "1122334455" });
    const old = repo.addOrderItem({ orderId: draft.id, productId: "starter-gaseosa" });
    const confirmed = repo.confirmOrder({ orderId: draft.id });
    const effects = () => Object.fromEntries(["orders", "payments", "cash_movements", "command_receipts"].map(table =>
      [table, repo.db.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()]));
    const before = effects();
    const payment = { orderId: draft.id, expectedOrderVersion: old.version!,
      payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }] };
    assert.throws(() => repo.payOrder(payment), /pedido cambió/);
    assert.deepEqual(effects(), before);
    assert.throws(() => repo.completeOrder({ ...payment, finalStatus: "DELIVERED" }), /pedido cambió/);
    assert.deepEqual(effects(), before);
    const command = { ...payment, expectedOrderVersion: confirmed.version!, idempotencyKey: "guarded-pay" };
    const paid = repo.payOrder(command);
    assert.equal(paid.paymentStatus, "PAID");
    const after = effects();
    assert.equal(repo.payOrder(command).id, paid.id);
    assert.deepEqual(effects(), after);
    const completion = { orderId: draft.id, expectedOrderVersion: paid.version!, payments: [],
      finalStatus: "DELIVERED" as const, idempotencyKey: "guarded-complete" };
    assert.equal(repo.completeOrder(completion).operationalStatus, "DELIVERED");
    const delivered = effects();
    assert.equal(repo.completeOrder(completion).operationalStatus, "DELIVERED");
    assert.deepEqual(effects(), delivered);
  } finally { repo.close(); }
});

test("completa un borrador con versión vigente sin revalidar la versión interna", () => {
  const repo = configuredTestRepository(":memory:", { seedStarterCatalog: true });
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    const draft = repo.createOrder({ type: "TAKEAWAY", customerName: "Ana", customerPhone: "1122334455" });
    const populated = repo.addOrderItem({ orderId: draft.id, productId: "starter-gaseosa" });
    const result = repo.completeOrder({ orderId: draft.id, expectedOrderVersion: populated.version!,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }], finalStatus: "DELIVERED" });
    assert.equal(result.operationalStatus, "DELIVERED");
    assert.equal(result.paymentStatus, "PAID");
  } finally { repo.close(); }
});
