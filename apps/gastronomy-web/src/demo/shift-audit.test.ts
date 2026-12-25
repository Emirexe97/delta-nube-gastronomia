import { describe, expect, it } from "vitest";
import { createDemoApi, DEMO_STORAGE_KEY, type DemoStorage } from "./demo-api";
import { resolvePendingOrdersForTest } from "./demo-test-helpers";

class MemoryStorage implements DemoStorage {
  private values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

describe("auditoría de turnos delivery demo", () => {
  it("conserva venta legacy del turno activo aunque haya sesiones históricas y muestra movimientos antes de vender", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    await resolvePendingOrdersForTest(api);
    const initial = (await api.bootstrap()).cashSession!;
    await api.registerCashMovement({ type: "INCOME", amountMinor: 1200, paymentMethodCode: "CASH", reason: "Ingreso antes de venta" });
    const withMovement = (await api.bootstrap()).cashSession!;
    expect(withMovement.salesByOrder).toEqual(initial.salesByOrder);
    expect(withMovement.salesTotalMinor).toBe(initial.salesTotalMinor);
    expect(withMovement.movements?.some((movement) => movement.type === "INCOME" && movement.amountMinor === 1200)).toBe(true);

    await api.closeCashSession({ countedAmountMinor: withMovement.expectedAmountMinor, force: true, reason: "Cierre para turno siguiente", authorizerPin: "1234" });
    await api.openCashSession({ openingAmountMinor: 0 });
    const emptyShift = (await api.bootstrap()).cashSession!;
    expect(emptyShift.salesByOrder).toEqual([]);
    expect(emptyShift.salesTotalMinor).toBe(0);
    let order = await api.createOrder({ type: "TAKEAWAY", customerName: "Venta legacy turno B", customerPhone: "11 5555 0000" });
    const product = (await api.bootstrap()).products.find((item) => item.active)!;
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    order = await api.confirmOrder({ orderId: order.id });
    const paid = await api.payOrder({ orderId: order.id, payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
    const persisted = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    delete persisted.paymentCashSessionById[paid.payments[0]!.id];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(persisted));
    const active = (await createDemoApi(storage).bootstrap()).cashSession!;
    expect(active.salesByOrder).toContainEqual(expect.objectContaining({ orderId: order.id, amountMinor: order.totalMinor }));
    expect(active.salesTotalMinor).toBeGreaterThanOrEqual(order.totalMinor);
  });

  it("mezcla ventas legacy y nuevas, suma vuelto por medio y conserva resumen histórico", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const makeOrder = async (name: string) => {
      let order = await api.createOrder({ type: "TAKEAWAY", customerName: name, customerPhone: "11 5555 0000" });
      const product = (await api.bootstrap()).products.find((item) => item.active)!;
      await api.addOrderItem({ orderId: order.id, productId: product.id });
      return api.confirmOrder({ orderId: order.id });
    };
    const oldOrder = await makeOrder("Venta legacy");
    const oldPaid = await api.payOrder({ orderId: oldOrder.id, payments: [{ methodCode: "CASH", amountMinor: oldOrder.totalMinor }] });
    const persisted = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    delete persisted.paymentCashSessionById[oldPaid.payments[0]!.id];
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(persisted));
    const summaryBefore = persisted.historicalSessions.find((session: { id: string }) => session.id === "cash-demo-old");
    const newerOrder = await makeOrder("Venta nueva con vuelto");
    const changeMinor = 500;
    await api.payOrder({
      orderId: newerOrder.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: newerOrder.totalMinor + changeMinor }],
      change: { methodCode: "DEBIT", amountMinor: changeMinor },
    });
    const current = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).data.cashSession;
    expect(current.salesByOrder).toEqual(expect.arrayContaining([
      expect.objectContaining({ orderId: oldOrder.id, amountMinor: oldOrder.totalMinor }),
      expect.objectContaining({ orderId: newerOrder.id, amountMinor: newerOrder.totalMinor }),
    ]));
    expect(current.salesByPaymentMethod.reduce((sum: number, row: { amountMinor: number }) => sum + row.amountMinor, 0)).toBe(current.salesTotalMinor);
    expect(current.salesByPaymentMethod).toContainEqual(expect.objectContaining({ code: "DEBIT", amountMinor: -changeMinor }));
    const summaryAfter = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).historicalSessions.find((session: { id: string }) => session.id === "cash-demo-old");
    expect(summaryAfter.salesTotalMinor).toBe(summaryBefore.salesTotalMinor);
    expect(summaryAfter.salesByType).toEqual(summaryBefore.salesByType);
  });

  it("proyecta el neto del pedido y descuenta el vuelto entregado en el turno", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const seedSales = (await api.bootstrap()).cashSession!.salesTotalMinor ?? 0;
    let order = await api.createOrder({ type: "TAKEAWAY", customerName: "Cliente Vuelto", customerPhone: "11 5555 0000" });
    const product = (await api.bootstrap()).products.find((item) => item.active)!;
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    order = await api.confirmOrder({ orderId: order.id });
    const changeMinor = 500;
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: order.totalMinor + changeMinor, receivedMinor: order.totalMinor + changeMinor }],
      change: { methodCode: "CASH", amountMinor: changeMinor },
    });
    const projection = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).data.cashSession;
    expect(projection.salesTotalMinor).toBe(seedSales + order.totalMinor);
    expect(projection.salesByOrder).toContainEqual({
      orderId: order.id,
      amountMinor: order.totalMinor,
      methodNames: ["Efectivo"],
    });
  });

  it("conserva pago inmediato de remuneración 2.000 en A y registra devolución en B", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    await api.saveSettings({
      ...(await api.bootstrap()).settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: false,
      deliveryDriverPaymentMode: "ON_ORDER_PAYMENT",
    });
    const sessionA = (await api.bootstrap()).cashSession!;
    const driver = await api.createDriver({
      fullName: "Auditor Driver",
      authorizerPin: "1234",
    });
    let order = await api.createOrder({
      type: "DELIVERY",
      customerName: "Cliente Fee Cero",
      customerPhone: "11 5555 0000",
      deliveryAddress: "Calle 1",
      deliveryFeeMinor: 0,
      driverUserId: driver.id,
    });
    const product = (await api.bootstrap()).products.find(
      (item) => item.active,
    )!;
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    order = await api.confirmOrder({ orderId: order.id });
    await api.assignDeliveryDriver({
      orderId: order.id,
      driverUserId: driver.id,
      driverRemunerationMinor: 200_000,
    });
    const paid = await api.payOrder({
      orderId: order.id,
      driverUserId: driver.id,
      payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }],
      payDriverNow: true,
    });
    const paidProjection = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).data.cashSession;
    expect(paidProjection.salesByOrder).toContainEqual({
      orderId: order.id,
      amountMinor: paid.totalMinor,
      methodNames: ["Efectivo"],
    });
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
    const auditA = await api.getShiftAudit({
      cashSessionId: sessionA.id,
      section: "movements",
      pageSize: 100,
    });
    expect(
      auditA.movements.some(
        (event) =>
          event.orderId === order.id &&
          event.label === "Egreso" &&
          event.amountMinor === -200_000,
      ),
    ).toBe(true);
    const ledgerA = (
      await api.getDeliveryShipments({
        scope: "ALL",
        query: String(order.number),
        pageSize: 20,
      })
    ).items.find((item) => item.orderId === order.id)!;
    expect(ledgerA.driverRemunerationMinor).toBe(200_000);
    await resolvePendingOrdersForTest(api);
    await api.closeCashSession({
      countedAmountMinor: (await api.bootstrap()).cashSession!
        .expectedAmountMinor,
      force: true,
      reason: "Cierre A",
      authorizerPin: "1234",
    });
    await api.openCashSession({ openingAmountMinor: paid.totalMinor });
    const sessionB = (await api.bootstrap()).cashSession!;
    await api.refundPayment({
      orderId: order.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: paid.payments[0]!.amountMinor,
      reason: "Devolución en B",
      authorizerPin: "1234",
      reverseDeliverySettlement: true,
    });
    const delivery = await api.getShiftAudit({
      cashSessionId: sessionA.id, section: "orders", search: "11-5555-0000",
      filters: { type: "DELIVERY", driverName: "Auditor Driver", method: "Efectivo", status: "DELIVERED" },
    });
    expect(delivery.orderIds).toEqual([order.id]);
    expect(delivery.options?.drivers).toContain("Auditor Driver");
    expect(delivery.orders[0]?.customerPhone).toBe("11 5555 0000");
    const closed = await api.getShiftOrderAudit({ cashSessionId: sessionA.id, orderId: order.id });
    expect(closed.collectedMinor).toBe(order.totalMinor);
    expect(closed.context?.settlement?.status).toBe("SETTLED");
    expect(closed.events.some(e => e.status === "DELIVERED" && e.cashSessionId === sessionA.id)).toBe(true);
    expect(closed.events.some(e => e.incident === "refund" && e.cashSessionId === sessionB.id)).toBe(true);
    const afterCrossShiftRefund = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    expect(afterCrossShiftRefund.historicalSessions.find((session: { id: string }) => session.id === sessionA.id).salesByOrder)
      .not.toContainEqual(expect.objectContaining({ orderId: order.id }));
    const auditBA = await api.getShiftAudit({
      cashSessionId: sessionA.id,
      section: "movements",
      pageSize: 100,
    });
    const auditB = await api.getShiftAudit({
      cashSessionId: sessionB.id,
      section: "movements",
      pageSize: 100,
    });
    expect(
      auditBA.movements.some(
        (event) => event.label === "Egreso" && event.amountMinor === -200_000,
      ),
    ).toBe(true);
    expect(
      auditB.movements.some(
        (event) =>
          event.orderId === order.id &&
          event.label === "Devolución" &&
          event.amountMinor === -paid.payments[0]!.amountMinor,
      ),
    ).toBe(true);
    expect(
      (
        await api.getShiftOrderAudit({
          cashSessionId: sessionB.id,
          orderId: order.id,
        })
      ).order.id,
    ).toBe(order.id);
  });
});
