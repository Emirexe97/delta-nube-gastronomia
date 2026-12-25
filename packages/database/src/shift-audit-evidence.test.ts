import assert from "node:assert/strict";
import test from "node:test";
import type { ShiftAuditEvent } from "@gastronomy/contracts";
import { configuredTestRepository } from "./configured-test-repository";
import { readAuditEvidence } from "./shift-audit-evidence";

test("enriquece descuento y anulación sin duplicar eventos ni exponer JSON", () => {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const draft = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Privado",
      customerPhone: "1112345678",
    });
    repo.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
    const order = repo.confirmOrder({ orderId: draft.id });
    repo.applyOrderDiscount({
      orderId: order.id,
      mode: "PERCENTAGE",
      value: 10,
      reason: "Promoción",
      authorizerPin: "2468",
    });
    repo.cancelOrder({
      orderId: order.id,
      reason: "Error de carga",
      authorizerPin: "2468",
    });
    const rows = repo.db
      .prepare(
        "SELECT id,occurred_at,event_type,payload_json FROM domain_events WHERE aggregate_type='Order' AND aggregate_id=?",
      )
      .all(order.id) as Array<{
      id: string;
      occurred_at: string;
      event_type: string;
      payload_json: string;
    }>;
    const events: ShiftAuditEvent[] = rows.map((r) => ({
      id: r.id,
      occurredAt: r.occurred_at,
      cashSessionId: session.id,
      sessionNumber: session.number,
      orderId: order.id,
      orderNumber: order.number,
      label: "Pedido actualizado",
      method: null,
      amountMinor: null,
      cashEffectMinor: null,
      operator: null,
      reason: null,
    }));
    const enriched = readAuditEvidence(repo.db, order, events);
    assert.equal(enriched.length, events.length);
    const discount = enriched.find((e) => e.incident === "discount")!;
    assert.equal(discount.amountMinor, Math.round(order.totalMinor / 10));
    assert.equal(discount.detail, "10%");
    assert.equal(discount.reason, "Promoción");
    assert.ok(discount.authorizer);
    assert.equal(
      enriched.find((e) => e.incident === "cancellation")?.reason,
      "Error de carga",
    );
    assert.ok(events.every((e) => !e.incident));
    assert.ok(!JSON.stringify(enriched).includes("Privado"));
    const frozen = readAuditEvidence(
      repo.db,
      order,
      events,
      new Map([[session.id, new Map()]]),
    );
    assert.equal(
      frozen.find((e) => e.incident === "discount")?.authorizer,
      null,
    );
    assert.equal(frozen.find((e) => e.incident === "discount")?.operator, null);
  } finally {
    repo.close();
  }
});

test("repartidor: no marca primera asignación y respeta nombres congelados", () => {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const driver = (name: string, pin: string) =>
      repo.createUser({
        fullName: name,
        roleCode: "DELIVERY_DRIVER",
        pin,
        authorizerPin: "2468",
      });
    const a = driver("Uno", "3579"),
      b = driver("Dos", "4681");
    const order = repo.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "1112345678",
      deliveryAddress: "QA",
      deliveryFeeMinor: 0,
    });
    repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repo.confirmOrder({ orderId: order.id });
    repo.assignDeliveryDriver({ orderId: order.id, driverUserId: a.id });
    repo.assignDeliveryDriver({ orderId: order.id, driverUserId: null });
    repo.assignDeliveryDriver({ orderId: order.id, driverUserId: b.id });
    const rows = repo.db
      .prepare(
        "SELECT id,occurred_at FROM domain_events WHERE aggregate_type='Order' AND aggregate_id=? ORDER BY occurred_at,rowid",
      )
      .all(order.id) as Array<{ id: string; occurred_at: string }>;
    const events: ShiftAuditEvent[] = rows.map((r) => ({
      id: r.id,
      occurredAt: r.occurred_at,
      cashSessionId: session.id,
      sessionNumber: session.number,
      orderId: order.id,
      orderNumber: order.number,
      label: "Pedido actualizado",
      method: null,
      amountMinor: null,
      cashEffectMinor: null,
      operator: null,
      reason: null,
    }));
    const names = new Map([
      [a.id, "Anterior"],
      [b.id, "Nuevo"],
    ]);
    const changes = readAuditEvidence(
      repo.db,
      order,
      events,
      new Map([[session.id, names]]),
    ).filter((e) => e.incident === "driver");
    assert.deepEqual(
      changes.map((e) => e.detail),
      ["Anterior → Sin repartidor", "Sin repartidor → Nuevo"],
    );
  } finally {
    repo.close();
  }
});

test("no atribuye evidencia legacy a turnos superpuestos", () => {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const order = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Prueba",
    });
    const time = new Date().toISOString();
    repo.db
      .prepare(
        "INSERT INTO cash_sessions(id,number,business_date,opened_at,closed_at,opened_by_user_id,opening_amount_minor,status) VALUES (?,?,?,?,?,?,0,'CLOSED')",
      )
      .run(
        "overlap",
        999,
        session.businessDate,
        session.openedAt,
        time,
        session.openedByUserId,
      );
    repo.db
      .prepare(
        "INSERT INTO audit_log(id,timestamp,entity_type,entity_id,action,after_json) VALUES (?,?,?,?,?,?)",
      )
      .run(
        "ambiguous",
        time,
        "ORDER",
        order.id,
        "ORDER_DISCOUNT_APPLIED",
        JSON.stringify({ discountMinor: 100 }),
      );
    assert.deepEqual(readAuditEvidence(repo.db, order, []), []);
  } finally {
    repo.close();
  }
});

test("producto eliminado: sólo recupera el nombre de un snapshot real de la línea", () => {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const draft = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Prueba",
      customerPhone: "1112345678",
    });
    const products = repo.db
      .prepare(
        "SELECT id FROM products WHERE id LIKE 'starter-%' AND active=1 ORDER BY id LIMIT 3",
      )
      .all() as Array<{ id: string }>;
    assert.equal(products.length, 3);
    for (const p of products)
      repo.addOrderItem({ orderId: draft.id, productId: p.id });
    const order = repo.confirmOrder({ orderId: draft.id });
    const [normal, printed] = order.items;
    assert.ok(normal && printed);
    repo.removeOrderItem(order.id, normal.id);
    const job = repo.queuePrint(order.id, "KITCHEN_ORDER");
    repo.markPrintJob(job.jobId, "PRINTED");
    repo.removeOrderItem(order.id, printed.id);
    const timeline = repo.getShiftOrderAudit({
      cashSessionId: session.id,
      orderId: order.id,
    }).events;
    const removed = timeline.filter((e) => e.incident === "item");
    assert.equal(removed.length, 2);
    const normalEvent = removed.find((e) =>
      e.detail?.includes(normal.productNameSnapshot),
    );
    const printedEvent = removed.find((e) =>
      e.detail?.includes(printed.productNameSnapshot),
    );
    assert.equal(
      normalEvent?.detail,
      normal.quantity + " × " + normal.productNameSnapshot,
    );
    assert.equal(normalEvent?.amountMinor, normal.lineTotalMinor);
    assert.equal(
      printedEvent?.detail,
      printed.quantity + " × " + printed.productNameSnapshot,
    );
    assert.equal(printedEvent?.amountMinor, printed.lineTotalMinor);
    assert.equal(
      timeline.filter((e) => e.label === "Enviado a cocina").length,
      1,
    );
  } finally {
    repo.close();
  }
});

test("devolución única y cobro deshecho con métodos respaldados por movimientos", () => {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    const session = repo.openCashSession({ openingAmountMinor: 0 });
    const draft = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Prueba",
      customerPhone: "1112345678",
    });
    repo.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
    const order = repo.confirmOrder({ orderId: draft.id });
    const paid = repo.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: order.totalMinor }],
    });
    repo.refundPayment({
      orderId: order.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: 1,
      reason: "Prueba",
      authorizerPin: "2468",
    });
    const timeline = repo.getShiftOrderAudit({
      cashSessionId: session.id,
      orderId: order.id,
    }).events;
    assert.equal(timeline.filter((e) => e.label === "Devolución").length, 1);
    assert.equal(
      timeline.find((e) => e.label === "Devolución")?.amountMinor,
      -1,
    );
  } finally {
    repo.close();
  }
  const repo2 = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    const session = repo2.openCashSession({ openingAmountMinor: 0 });
    const draft = repo2.createOrder({
      type: "TAKEAWAY",
      customerName: "Prueba",
      customerPhone: "1112345678",
    });
    repo2.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    const order = repo2.confirmOrder({ orderId: draft.id });
    const paid = repo2.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: order.totalMinor }],
    });
    repo2.updateOrderStatus(order.id, "DELIVERED");
    const delivered = repo2.getOrder(order.id);
    repo2.reopenOrder({
      orderId: order.id,
      expectedVersion: delivered.version!,
      undoPayment: true,
      reason: "Corrección",
      authorizerPin: "2468",
    });
    repo2.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }],
    });
    const timeline = repo2.getShiftOrderAudit({
      cashSessionId: session.id,
      orderId: order.id,
    }).events;
    const voids = timeline.filter((e) => e.label === "Cobro deshecho");
    assert.equal(voids.length, 1);
    assert.equal(voids[0]?.incident, "payment");
    assert.match(voids[0]?.detail ?? "", /Transferencia.*Efectivo/i);
  } finally {
    repo2.close();
  }
});

test("rendición real es un hito normal, no una alerta de cobro", () => {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  try {
    repo.saveSettings({
      ...repo.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: false,
    });
    const driver = repo.createUser({
      fullName: "Repartidor",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const session = repo.openCashSession({ openingAmountMinor: 200000 });
    const draft = repo.createOrder({
      type: "DELIVERY",
      customerName: "Prueba",
      customerPhone: "1112345678",
      deliveryAddress: "QA",
      deliveryFeeMinor: 0,
    });
    repo.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
    repo.confirmOrder({ orderId: draft.id });
    repo.assignDeliveryDriver({
      orderId: draft.id,
      driverUserId: driver.id,
      driverRemunerationMinor: 200000,
    });
    const order = repo.getOrder(draft.id);
    repo.completeOrder({
      orderId: order.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "TRANSFER", amountMinor: order.totalMinor }],
    });
    const ledger = repo.getDeliveryShipments({ cashSessionId: session.id })
      .items[0]!;
    repo.settleDelivery({
      ledgerIds: [ledger.id],
      authorizerPin: "2468",
      reason: "Rendición",
    });
    const events = repo.getShiftOrderAudit({
      cashSessionId: session.id,
      orderId: order.id,
    }).events;
    const settled = events.find((e) => e.label === "Rendición de reparto");
    assert.ok(settled);
    assert.equal(settled.incident, undefined);
    assert.equal(settled.status, "SETTLED");
    assert.equal(settled.amountMinor, 200000);
  } finally {
    repo.close();
  }
});
