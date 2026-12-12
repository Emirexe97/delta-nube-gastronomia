import assert from "node:assert/strict";
import test from "node:test";
import { configuredTestRepository } from "./configured-test-repository";
import { readOwnerExceptions } from "./owner-exceptions";

test("owner exceptions use final discount, commercial refund and cancellation without counting unpaid cancellation as a payment loss", () => {
  const repo = configuredTestRepository(":memory:", {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const discounted = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "QA",
      customerPhone: "1100000000",
    });
    repo.addOrderItem({
      orderId: discounted.id,
      productId: "starter-muzza-grande",
    });
    repo.applyOrderDiscount({
      orderId: discounted.id,
      mode: "FIXED",
      value: 3000,
      reason: "Promo anterior",
      authorizerPin: "2468",
    });
    repo.applyOrderDiscount({
      orderId: discounted.id,
      mode: "FIXED",
      value: 1000,
      reason: "Promo final",
      authorizerPin: "2468",
    });
    const confirmed = repo.confirmOrder({ orderId: discounted.id });
    const paid = repo.payOrder({
      orderId: discounted.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: confirmed.totalMinor }],
    });
    repo.refundPayment({
      orderId: discounted.id,
      paymentId: paid.payments[0]!.id,
      reason: "Devolución comercial",
      authorizerPin: "2468",
    });
    const canceled = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "QA",
      customerPhone: "1100000000",
    });
    repo.addOrderItem({ orderId: canceled.id, productId: "starter-gaseosa" });
    repo.confirmOrder({ orderId: canceled.id });
    const canceledOrder = repo.getOrder(canceled.id);
    repo.cancelOrder({
      orderId: canceled.id,
      reason: "Cliente desistió",
      authorizerPin: "2468",
    });
    const reopenedCancel = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "QA",
      customerPhone: "1100000001",
    });
    const beforeReopen = repo.addOrderItem({
      orderId: reopenedCancel.id,
      productId: "starter-gaseosa",
    });
    repo.confirmOrder({ orderId: reopenedCancel.id });
    repo.payOrder({
      orderId: reopenedCancel.id,
      payments: [
        { methodCode: "TRANSFER", amountMinor: beforeReopen.totalMinor },
      ],
    });
    repo.updateOrderStatus(reopenedCancel.id, "DELIVERED");
    const delivered = repo.getOrder(reopenedCancel.id);
    const reopened = repo.reopenOrder({
      orderId: reopenedCancel.id,
      expectedVersion: delivered.version!,
      undoPayment: true,
      reason: "QA reapertura",
      authorizerPin: "2468",
    });
    repo.cancelOrder({
      orderId: reopened.id,
      reason: "Cancelar luego de reabrir",
      authorizerPin: "2468",
    });
    const report = readOwnerExceptions(repo.db, {
      dateFrom: session.businessDate,
      dateTo: session.businessDate,
    });
    assert.equal(report.discounts.count, 1);
    assert.equal(report.discounts.amountMinor, 1000);
    assert.equal(report.discounts.items[0]!.reason, "Promo final");
    assert.equal(report.refunds.count, 1);
    assert.ok(report.refunds.amountMinor > 0);
    assert.equal(report.voids.count, 2);
    assert.equal(
      report.voids.amountMinor,
      canceledOrder.totalMinor + beforeReopen.totalMinor,
    );
    assert.equal(
      report.voids.items.filter((item) => item.orderId === reopenedCancel.id)
        .length,
      1,
    );
    assert.match(report.voids.items[0]!.detail, /no fue un cobro/);
    repo.db.exec("DROP TABLE audit_log");
    const withoutAudit = readOwnerExceptions(repo.db, {
      dateFrom: session.businessDate,
      dateTo: session.businessDate,
    });
    assert.equal(withoutAudit.discounts.count, 1);
    assert.equal(withoutAudit.refunds.count, 1);
    assert.equal(withoutAudit.voids.count, 2);
    assert.throws(
      () =>
        readOwnerExceptions(repo.db, {
          dateFrom: "2026-12-12",
          dateTo: "2026-12-01",
        }),
      /Período inválido/,
    );
  } finally {
    repo.close();
  }
});
