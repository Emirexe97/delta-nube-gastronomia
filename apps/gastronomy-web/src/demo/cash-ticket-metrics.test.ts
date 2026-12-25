import { describe, expect, it } from "vitest";
import { createDemoApi, DEMO_STORAGE_KEY, type DemoStorage } from "./demo-api";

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

async function fixture() {
  const storage = new MemoryStorage();
  const api = createDemoApi(storage);
  const product = (await api.bootstrap()).products.find((item) => item.active)!;
  const draft = await api.createOrder({
    type: "TAKEAWAY",
    customerName: "Métricas",
    customerPhone: "11 5555 0000",
  });
  await api.addOrderItem({ orderId: draft.id, productId: product.id });
  const order = await api.confirmOrder({ orderId: draft.id });
  const state = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
  state.data.settings.stockEnabled = true;
  const stock = state.data.products.find(
    (item: { id: string }) => item.id === product.id,
  );
  stock.stockMinor = 0;
  stock.stockMinMinor = 2000;
  stock.stockCriticalMinor = 1000;
  const category = state.data.categories.find(
    (item: { id: string }) => item.id === stock.categoryId,
  );
  category.active = true;
  category.stockControlEnabled = true;
  const session = {
    ...state.data.cashSession,
    id: "metric-shift",
    businessDate: "2026-12-21",
    openedAt: "2026-12-21T12:00:00.000Z",
    closedAt: "2026-12-21T22:00:00.000Z",
    status: "CLOSED",
    salesByOrder: [{ orderId: order.id, amountMinor: 5000, methodNames: [] }],
    salesTotalMinor: 5000,
  };
  state.historicalSessions.unshift(
    session,
    {
      ...session,
      id: "week-1",
      businessDate: "2026-12-14",
      openedAt: "2026-12-14T12:00:00.000Z",
      closedAt: "2026-12-14T22:00:00.000Z",
      salesByOrder: [{ orderId: order.id, amountMinor: 3000, methodNames: [] }],
      salesTotalMinor: 3000,
    },
    {
      ...session,
      id: "week-2",
      businessDate: "2026-12-07",
      openedAt: "2026-12-07T12:00:00.000Z",
      closedAt: "2026-12-07T22:00:00.000Z",
      salesByOrder: [{ orderId: order.id, amountMinor: 7000, methodNames: [] }],
      salesTotalMinor: 7000,
    },
  );
  state.data.orders.push(
    { ...order, id: "cancel-in", operationalStatus: "CANCELLED" },
    { ...order, id: "cancel-out", operationalStatus: "CANCELLED" },
    {
      ...order,
      id: "cancel-draft",
      lifecycleStatus: "DRAFT",
      operationalStatus: "CANCELLED",
    },
  );
  state.orderEvents = [
    {
      entityId: "cancel-in",
      action: "PEDIDO_CANCELADO",
      cashSessionId: session.id,
      timestamp: "2026-12-21T15:00:00.000Z",
    },
    {
      entityId: "cancel-out",
      action: "PEDIDO_CANCELADO",
      cashSessionId: session.id,
      timestamp: "2026-12-21T23:00:00.000Z",
    },
    {
      entityId: "cancel-draft",
      action: "PEDIDO_CANCELADO",
      cashSessionId: session.id,
      timestamp: "2026-12-21T16:00:00.000Z",
    },
  ];
  storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  return { api: createDemoApi(storage), product, order };
}

describe("métricas opcionales del ticket de caja demo", () => {
  it("usa stock vendido, ventas netas de semanas comparables y anulaciones del turno", async () => {
    const { api, product, order } = await fixture();
    const report = await api.getCashSessionReport({
      cashSessionId: "metric-shift",
    });
    expect(report.restockAlerts).toEqual([
      expect.objectContaining({
        productId: product.id,
        level: "OUT",
        stockMinor: 0,
      }),
    ]);
    expect(report.weeklyComparison).toEqual({
      sampleSize: 2,
      averageSalesMinor: 5000,
    });
    expect(report.cancellations).toEqual({
      count: 1,
      amountMinor: order.totalMinor,
    });
    expect(report.totals.salesMinor).toBe(5000);
    expect(report.byProduct[0]?.amountMinor).toBe(5000);
  });

  it("respeta filtros y no atribuye anulaciones a medios de pago", async () => {
    const { api } = await fixture();
    const filtered = await api.getCashSessionReport({
      cashSessionId: "metric-shift",
      waiterUserId: "no-waiter",
    });
    expect(filtered.weeklyComparison).toBeUndefined();
    expect(filtered.restockAlerts).toEqual([]);
    expect(filtered.cancellations).toEqual({ count: 0, amountMinor: 0 });
    const byMethod = await api.getCashSessionReport({
      cashSessionId: "metric-shift",
      paymentMethodCode: "CASH",
    });
    expect(byMethod.cancellations).toBeUndefined();
  });

  it("omite métricas cuando solo queda el resumen histórico", async () => {
    const { api } = await fixture();
    const report = await api.getCashSessionReport({
      cashSessionId: "cash-demo-old",
    });
    expect(report.detailAvailable).toBe(false);
    expect(report.restockAlerts).toBeUndefined();
    expect(report.weeklyComparison).toBeUndefined();
    expect(report.cancellations).toBeUndefined();
  });
});
