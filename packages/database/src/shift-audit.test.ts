import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { configuredTestRepository } from "./configured-test-repository";

test("auditoría de turno conserva snapshot al cierre y no mezcla el turno siguiente", () => {
  const path = join(tmpdir(), `shift-audit-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const draft = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Auditable",
      customerPhone: "1112345678",
      deliveryAddress: "QA 1",
    });
    repo.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
    const confirmed = repo.confirmOrder({ orderId: draft.id });
    repo.payOrder({
      orderId: confirmed.id,
      payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }],
    });
    repo.updateOrderStatus(confirmed.id, "DELIVERED");
    const beforeClose = repo.getOrder(confirmed.id);
    repo.closeCashSession({
      countedAmountMinor: beforeClose.totalMinor,
      force: true,
      reason: "QA",
      authorizerPin: "2468",
    });
    const next = repo.openCashSession({ openingAmountMinor: 1 });
    const paid = repo.getOrder(confirmed.id).payments[0]!;
    repo.refundPayment({
      orderId: confirmed.id,
      paymentId: paid.id,
      amountMinor: 1,
      reason: "QA segundo turno",
      authorizerPin: "2468",
    });
    const afterClose = repo.getOrder(confirmed.id);
    const original = repo.getShiftOrderAudit({
      cashSessionId: session.id,
      orderId: confirmed.id,
    });
    assert.equal(original.collectedMinor, beforeClose.totalMinor);
    assert.equal(
      original.events.filter((e) => e.incident === "refund").length,
      1,
    );
    assert.equal(
      repo.getShiftOrderAudit({ cashSessionId: next.id, orderId: confirmed.id })
        .collectedMinor,
      -1,
    );
    assert.equal(
      repo.getShiftOrderAudit({
        cashSessionId: session.id,
        orderId: confirmed.id,
      }).orderAtClose?.totalMinor,
      beforeClose.totalMinor,
    );
    assert.equal(
      repo.getShiftAudit({ cashSessionId: session.id, section: "orders" })
        .session.salesTotalMinor,
      beforeClose.totalMinor,
    );
    assert.equal(
      repo
        .listCashSessionHistoryPage()
        .items.find((item) => item.id === session.id)?.salesTotalMinor,
      beforeClose.totalMinor,
    );
    const firstTurnEvents = repo.getShiftOrderAudit({
      cashSessionId: session.id,
      orderId: confirmed.id,
    }).events;
    assert.ok(firstTurnEvents.length >= 1);
    const refund = firstTurnEvents.find(
      (event) => event.label === "Devolución",
    );
    assert.equal(refund?.cashSessionId, next.id);
    assert.equal(refund?.cashEffectMinor, -1);
    assert.ok(refund?.authorizer);
    assert.equal(
      repo.getShiftAudit({ cashSessionId: next.id, section: "orders" })
        .orders[0]?.collectedMinor,
      -1,
    );
    assert.ok(
      !repo
        .getShiftAudit({ cashSessionId: session.id, section: "movements" })
        .movements.some((e) => e.id === refund.id),
    );
    assert.equal(
      repo.getShiftAudit({ cashSessionId: session.id, section: "orders" })
        .totalCount,
      1,
    );
    assert.equal(afterClose.id, beforeClose.id);
    // Previously installed versions recorded sales and returns but did not save the order at closing.
    repo.db
      .prepare("DELETE FROM shift_order_closures WHERE cash_session_id=?")
      .run(session.id);
    const legacy = repo.getShiftOrderAudit({
      cashSessionId: session.id,
      orderId: confirmed.id,
    });
    assert.equal(legacy.orderAtClose, null);
    assert.equal(legacy.order.items.length, 1);
    assert.equal(
      legacy.events.find((e) => e.label === "Cobro")?.cashSessionId,
      session.id,
    );
    assert.equal(
      legacy.events.find((e) => e.label === "Devolución")?.cashSessionId,
      next.id,
    );
  } finally {
    repo.close();
    rmSync(path, { force: true });
    rmSync(`${path}-wal`, { force: true });
    rmSync(`${path}-shm`, { force: true });
  }
});

test("envío gratuito conserva remuneración nula o positiva sin inventar fee", () => {
  const path = join(tmpdir(), `shift-audit-free-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    const a = repo.openCashSession({ openingAmountMinor: 0 });
    repo.saveSettings({
      ...repo.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: false,
    });
    const driver = repo.createUser({
      fullName: "Driver QA",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const order = repo.createOrder({
      type: "DELIVERY",
      customerName: "Gratis",
      customerPhone: "1112345678",
      deliveryAddress: "QA",
      deliveryFeeMinor: 0,
    });
    repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repo.confirmOrder({ orderId: order.id });
    repo.assignDeliveryDriver({
      orderId: order.id,
      driverUserId: driver.id,
      driverRemunerationMinor: 200_000,
    });
    const shipments = repo.getDeliveryShipments({
      cashSessionId: repo.bootstrap().cashSession!.id,
    });
    assert.equal(shipments.items[0]?.deliveryFeeMinor, 0);
    assert.equal(shipments.items[0]?.driverRemunerationMinor, 200_000);
    const confirmed = repo.getOrder(order.id);
    repo.completeOrder({
      orderId: order.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "TRANSFER", amountMinor: confirmed.totalMinor }],
    });
    const due = repo.getDeliveryShipments({ cashSessionId: a.id }).items[0]!;
    assert.equal(due.status, "PENDING");
    assert.equal(due.amountDueMinor, 200_000);
    repo.closeCashSession({
      countedAmountMinor: 0,
      force: true,
      reason: "Rendir en el siguiente turno",
      authorizerPin: "2468",
    });
    const b = repo.openCashSession({ openingAmountMinor: 200_000 });
    repo.settleDelivery({
      ledgerIds: [due.id],
      authorizerPin: "2468",
      reason: "Pago al chofer en B",
    });
    repo.db
      .prepare("UPDATE users SET full_name='Nombre posterior' WHERE id=?")
      .run(driver.id);
    const closed = repo.getShiftOrderAudit({
      cashSessionId: a.id,
      orderId: order.id,
    });
    assert.equal(closed.orderAtClose?.driverName, "Driver QA");
    assert.equal(closed.context?.settlement?.status, "PENDING");
    assert.equal(closed.context?.settlement?.direction, "BUSINESS_OWES_DRIVER");
    assert.equal(closed.context?.settlement?.amountDueMinor, 200_000);
    assert.equal(closed.context?.settlement?.settledAmountMinor, 0);
    assert.equal(closed.context?.settlement?.settledAt, null);
    const later = repo.getShiftOrderAudit({
      cashSessionId: b.id,
      orderId: order.id,
    });
    assert.equal(later.context?.settlement?.status, "SETTLED");
    assert.equal(later.collectedMinor, 0);
    assert.equal(
      later.events.find((e) => e.status === "DELIVERED")?.cashSessionId,
      a.id,
    );
    const after = repo.getShiftAudit({
      cashSessionId: a.id,
      section: "deliveries",
    });
    assert.equal(after.orders[0]?.settlementLabel, "Pendiente");
    assert.deepEqual(after.options?.drivers, ["Driver QA"]);
    assert.deepEqual(after.options?.methods, ["Transferencia"]);
    assert.deepEqual(
      repo.getShiftAudit({
        cashSessionId: a.id,
        section: "orders",
        search: "11 1234-5678",
        filters: {
          type: "DELIVERY",
          status: "DELIVERED",
          driverName: "Driver QA",
          method: "Transferencia",
        },
      }).orderIds,
      [order.id],
    );
    assert.equal(after.orders[0]?.deliveryFeeMinor, 0);
    assert.equal(after.orders[0]?.driverPayMinor, 200_000);
    const inB = repo
      .getShiftAudit({ cashSessionId: b.id, section: "movements" })
      .movements.filter((m) => m.orderId === order.id);
    assert.deepEqual(
      inB.map((m) => m.cashEffectMinor),
      [-200_000],
    );
    assert.equal(
      repo.getShiftAudit({ cashSessionId: b.id, section: "orders" }).orders[0]
        ?.collectedMinor,
      0,
    );
    repo.closeCashSession({
      countedAmountMinor: 0,
      closingFloatAmountMinor: 0,
    });
    assert.equal(
      repo.getShiftOrderAudit({ cashSessionId: b.id, orderId: order.id })
        .orderAtClose?.id,
      order.id,
    );
  } finally {
    repo.close();
    rmSync(path, { force: true });
    rmSync(`${path}-wal`, { force: true });
    rmSync(`${path}-shm`, { force: true });
  }
});

test("salón a cuenta: sector y saldo al cierre, luego sólo la imputación de cada pedido", () => {
  const path = join(tmpdir(), `shift-account-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { seedStarterCatalog: true });
  try {
    const a = repo.openCashSession({ openingAmountMinor: 0 });
    const customer = repo.createCustomer({
      name: "Carolina Pérez",
      phone: "11 5555-1234",
    });
    const table = repo.ensureTable(89);
    const orders = [1, 2].map(() => {
      const draft = repo.createOrder({
        type: "DINE_IN",
        tableId: table.id,
        waiterUserId: "user-admin",
        diningGuests: 2,
      });
      const order = repo.addOrderItem({
        orderId: draft.id,
        productId: "starter-muzza-grande",
      });
      return repo.completeOrder({
        orderId: draft.id,
        customerId: customer.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "ACCOUNT", amountMinor: order.totalMinor }],
      });
    });
    const first = orders[0]!,
      second = orders[1]!;
    repo.closeCashSession({ countedAmountMinor: 0 });
    const b = repo.openCashSession({ openingAmountMinor: 0 });
    repo.db
      .prepare(
        "UPDATE table_sectors SET name='Renombrado' WHERE id='sector-main'",
      )
      .run();
    repo.settleCustomerAccount({
      customerId: customer.id,
      amountMinor: first.totalMinor + 100,
      methodCode: "CASH",
      idempotencyKey: "audit-acct-1",
      terminalId: "QA",
    });
    const atClose = repo.getShiftOrderAudit({
      cashSessionId: a.id,
      orderId: first.id,
    });
    assert.equal(atClose.collectedMinor, 0);
    assert.equal(atClose.orderAtClose?.diningGuests, 2);
    assert.equal(atClose.context?.sectorName, "Salón");
    assert.deepEqual(atClose.context?.account, {
      chargedMinor: first.totalMinor,
      outstandingMinor: first.totalMinor,
    });
    const current = repo.getShiftOrderAudit({
      cashSessionId: b.id,
      orderId: first.id,
    });
    assert.equal(current.collectedMinor, first.totalMinor);
    assert.equal(current.context?.account?.outstandingMinor, 0);
    const next = repo.getShiftOrderAudit({
      cashSessionId: b.id,
      orderId: second.id,
    });
    assert.equal(next.collectedMinor, 100);
    assert.equal(
      next.context?.account?.outstandingMinor,
      second.totalMinor - 100,
    );
    const list = repo.getShiftAudit({
      cashSessionId: a.id,
      section: "orders",
      search: "Mesa 89",
      filters: { waiterName: first.waiterName! },
      sort: { column: "number", direction: "ascending" },
      pageSize: 1,
      page: 2,
    });
    assert.equal(list.orders[0]?.orderId, second.id);
    assert.deepEqual(list.orderIds, [first.id, second.id]);
    assert.equal(list.totalCount, 2);
    assert.equal(list.orders[0]?.collectedMinor, 0);
    const receipt = repo.getShiftAudit({
      cashSessionId: b.id,
      section: "orders",
      filters: { method: "Efectivo" },
    });
    assert.equal(receipt.totalCount, 2);
    assert.equal(
      receipt.orders.reduce((sum, o) => sum + o.collectedMinor, 0),
      first.totalMinor + 100,
    );
    repo.db
      .prepare(
        "UPDATE shift_order_closures SET order_json=json_remove(order_json,'$.auditContext','$.auditNames') WHERE order_id=?",
      )
      .run(first.id);
    const legacy = repo.getShiftOrderAudit({
      cashSessionId: a.id,
      orderId: first.id,
    });
    assert.equal(legacy.context?.account?.outstandingMinor, null);
    assert.equal(legacy.context?.sectorName, undefined);
  } finally {
    repo.close();
    for (const ext of ["", "-wal", "-shm"]) rmSync(path + ext, { force: true });
  }
});
