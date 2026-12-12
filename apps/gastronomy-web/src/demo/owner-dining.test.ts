import { describe, expect, it } from "vitest";
import { assertOwnerPeriod } from "@gastronomy/contracts";
import { createDemoApi, type DemoStorage } from "./demo-api";

function memoryStorage(): DemoStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe("salón en Resumen", () => {
  it("registra personas reales; pagar no libera la mesa y recargar no duplica el consumo", async () => {
    const storage = memoryStorage();
    const api = createDemoApi(storage);
    const data = await api.bootstrap();
    const cash =
      data.cashSession ??
      (await api.openCashSession({ openingAmountMinor: 0 }));
    const range = { from: cash.businessDate, to: cash.businessDate };
    const before = await api.getDiningPerformance(range);
    const table = await api.ensureTable({ number: 86 });
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      diningGuests: 4,
    });
    const active = await api.getDiningPerformance(range);
    expect(active.activeServices).toBe(before.activeServices + 1);
    expect(active.eligibleGuests).toBe(before.eligibleGuests);
    await expect(
      api.setDiningGuests({ orderId: order.id, guests: 1.5 }),
    ).rejects.toThrow();
    await api.setDiningGuests({ orderId: order.id, guests: 3 });
    await api.addOrderItem({
      orderId: order.id,
      productId: data.products.find((p) => p.active)!.id,
    });
    const confirmed = await api.confirmOrder({ orderId: order.id });
    const deposited = await api.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 100,
      notes: "Seña previa",
      authorizerPin: "1234",
    });
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: deposited.totalMinor }],
      idempotencyKey: "owner-demo-paid",
    });
    expect((await api.getDiningPerformance(range)).activeServices).toBe(
      active.activeServices,
    );
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
    const closed = await createDemoApi(storage).getDiningPerformance(range);
    expect(closed.completedServices).toBe(before.completedServices + 1);
    expect(closed.eligibleSpendMinor).toBe(
      before.eligibleSpendMinor + confirmed.totalMinor,
    );
    expect(closed.eligibleGuests).toBe(before.eligibleGuests + 3);
    expect(closed.spendPerGuestMinor).toBe(
      closed.eligibleSpendMinor / closed.eligibleGuests,
    );
    expect(closed.medianDurationMinutes).not.toBeNull();
    await expect(
      api.setDiningGuests({ orderId: order.id, guests: 2 }),
    ).rejects.toThrow();
  });
  it("acepta un mes completo y rechaza fechas inexistentes y rangos invertidos o demasiado grandes", () => {
    expect(() => assertOwnerPeriod("2026-12-01", "2026-12-31")).not.toThrow();
    for (const dates of [
      ["2026-11-31", "2026-12-01"],
      ["2026-12-02", "2026-12-01"],
      ["2026-11-30", "2026-12-31"],
    ])
      expect(() => assertOwnerPeriod(dates[0]!, dates[1]!)).toThrow();
  });
});
