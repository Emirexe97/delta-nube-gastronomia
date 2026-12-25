import assert from "node:assert/strict";
import test from "node:test";
import { configuredTestRepository } from "./configured-test-repository";

function fixture() {
  return configuredTestRepository(":memory:", { seedStarterCatalog: true });
}

function confirmedSale(
  repo: ReturnType<typeof fixture>,
  productId = "starter-gaseosa",
) {
  const order = repo.createOrder({
    type: "TAKEAWAY",
    customerName: "QA",
    customerPhone: "1100000000",
  });
  repo.addOrderItem({ orderId: order.id, productId });
  return repo.confirmOrder({ orderId: order.id });
}

test("restock alerts use only sold active tracked products and respect filters and stock setting", () => {
  const repo = fixture();
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const sale = confirmedSale(repo);
    repo.payOrder({
      orderId: sale.id,
      payments: [{ methodCode: "CASH", amountMinor: sale.totalMinor }],
    });
    const read = (productId?: string) =>
      repo.getCashSessionReport({ cashSessionId: session.id, productId });
    assert.equal(read().restockAlerts, undefined);
    repo.saveSettings({ ...repo.getSettings(), stockEnabled: true });
    repo.db
      .prepare(
        `UPDATE categories SET active=1,stock_control_enabled=1
      WHERE id=(SELECT category_id FROM products WHERE id=?)`,
      )
      .run("starter-gaseosa");
    repo.db
      .prepare(
        `UPDATE products SET active=1,stock_minor=1000,stock_min_minor=2000,stock_critical_minor=500
      WHERE id=?`,
      )
      .run("starter-gaseosa");
    assert.deepEqual(
      read().restockAlerts?.map((a) => [a.productId, a.level]),
      [["starter-gaseosa", "LOW"]],
    );
    repo.db
      .prepare("UPDATE products SET stock_minor=500 WHERE id=?")
      .run("starter-gaseosa");
    assert.equal(read().restockAlerts?.[0]?.level, "CRITICAL");
    repo.db
      .prepare("UPDATE products SET stock_minor=0 WHERE id=?")
      .run("starter-gaseosa");
    assert.equal(read().restockAlerts?.[0]?.level, "OUT");
    assert.deepEqual(read("starter-muzza-grande").restockAlerts, []);
    repo.db
      .prepare("UPDATE products SET active=0 WHERE id=?")
      .run("starter-gaseosa");
    assert.deepEqual(read().restockAlerts, []);
  } finally {
    repo.close();
  }
});

test("cancellations use cancellation time, confirmed orders and nominal amounts, not payment filters", () => {
  const repo = fixture();
  try {
    const previous = repo.openCashSession({ openingAmountMinor: 0 });
    repo.closeCashSession({ countedAmountMinor: 0 });
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const order = confirmedSale(repo);
    repo.cancelOrder({
      orderId: order.id,
      reason: "QA",
      authorizerPin: "2468",
    });
    const draft = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "QA",
      customerPhone: "1100000000",
    });
    repo.db
      .prepare(
        "UPDATE orders SET operational_status='CANCELLED',cancelled_at=? WHERE id=?",
      )
      .run(new Date().toISOString(), draft.id);
    // Creation in a different shift must not exclude a cancellation in this shift.
    repo.db
      .prepare(
        "UPDATE orders SET created_at=?, cash_session_created_id=? WHERE id=?",
      )
      .run(previous.openedAt, previous.id, order.id);
    const read = (extra = {}) =>
      repo.getCashSessionReport({ cashSessionId: session.id, ...extra });
    assert.deepEqual(read().cancellations, {
      count: 1,
      amountMinor: order.totalMinor,
    });
    assert.ok(!read().orders.some((item) => item.id === order.id));
    assert.deepEqual(read({ productId: "starter-gaseosa" }).cancellations, {
      count: 1,
      amountMinor: order.totalMinor,
    });
    assert.deepEqual(
      read({ productId: "starter-muzza-grande" }).cancellations,
      { count: 0, amountMinor: 0 },
    );
    assert.equal(read({ paymentMethodCode: "CASH" }).cancellations, undefined);
    repo.db
      .prepare(
        "UPDATE orders SET cancelled_at='2000-01-01T00:00:00.000Z' WHERE id=?",
      )
      .run(order.id);
    assert.deepEqual(read().cancellations, { count: 0, amountMinor: 0 });
  } finally {
    repo.close();
  }
});

test("weekly comparison is unavailable for open or filtered sessions and uses closed net sales", () => {
  const repo = fixture();
  try {
    const previous = repo.openCashSession({ openingAmountMinor: 0 });
    const sale = confirmedSale(repo);
    const paid = repo.payOrder({
      orderId: sale.id,
      payments: [{ methodCode: "CASH", amountMinor: sale.totalMinor }],
    });
    repo.updateOrderStatus(sale.id, "DELIVERED");
    repo.refundPayment({
      orderId: sale.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: 100,
      reason: "QA",
      authorizerPin: "2468",
    });
    repo.closeCashSession({
      countedAmountMinor: repo.bootstrap().cashSession!.expectedAmountMinor,
    });
    const current = repo.openCashSession({ openingAmountMinor: 0 });
    assert.equal(
      repo.getCashSessionReport({ cashSessionId: current.id }).weeklyComparison,
      undefined,
    );
    repo.closeCashSession({ countedAmountMinor: 0 });
    const setWindow = repo.db.prepare(
      "UPDATE cash_sessions SET business_date=?,opened_at=?,closed_at=? WHERE id=?",
    );
    setWindow.run(
      "2026-12-14",
      "2026-12-14T10:00:00.000Z",
      "2026-12-14T18:00:00.000Z",
      previous.id,
    );
    setWindow.run(
      "2026-12-21",
      "2026-12-21T10:00:00.000Z",
      "2026-12-21T18:00:00.000Z",
      current.id,
    );
    const report = repo.getCashSessionReport({ cashSessionId: current.id });
    assert.deepEqual(report.weeklyComparison, {
      sampleSize: 1,
      averageSalesMinor: sale.totalMinor - 100,
    });
    assert.equal(
      repo.getCashSessionReport({
        cashSessionId: current.id,
        paymentMethodCode: "CASH",
      }).weeklyComparison,
      undefined,
    );
  } finally {
    repo.close();
  }
});
