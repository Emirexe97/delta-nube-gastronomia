import { describe, expect, it } from "vitest";
import { getKitchenAdditions } from "@gastronomy/domain";
import { createDemoApi, DEMO_STORAGE_KEY, type DemoStorage } from "./demo-api";

class MemoryStorage implements DemoStorage {
  values = new Map<string, string>();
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

async function setup() {
  const storage = new MemoryStorage();
  const api = createDemoApi(storage);
  const order = await api.createOrder({
    type: "TAKEAWAY",
    customerName: "Cocina",
    customerPhone: "111",
  });
  const updated = await api.addOrderItem({
    orderId: order.id,
    productId: "prod-muzza",
    quantity: 2,
  });
  const itemId = updated.items[0]!.id;
  await api.confirmOrder({ orderId: order.id });
  await api.printOrder({ orderId: order.id, kind: "KITCHEN_ORDER" });
  return { storage, api, orderId: order.id, itemId };
}

describe("demo kitchen print snapshots", () => {
  it("excluye las bebidas de cocina y mantiene los nombres comerciales en la cuenta", async () => {
    const storage = new MemoryStorage();
    const api = createDemoApi(storage);
    const categoryId = (await api.bootstrap()).categories.find(c => c.active)!.id;
    const prices = [
      { priceListCode: "SALON" as const, amountMinor: 10000 },
      { priceListCode: "TAKEAWAY" as const, amountMinor: 10000 },
    ];
    const drink = await api.createProduct({ categoryId, name: "Agua", prices, printInKitchen: false });
    const pizza = await api.createProduct({ categoryId, name: "La Especial", prices, kitchenName: "  Nº 8  " });
    const { id: orderId } = await api.createOrder({ type: "TAKEAWAY", customerName: "Demo", customerPhone: "111" });
    await api.addOrderItem({ orderId, productId: drink.id });
    await api.confirmOrder({ orderId });
    await expect(api.printOrder({ orderId, kind: "KITCHEN_ORDER" })).rejects.toThrow(/no tiene productos/);
    await api.addOrderItem({ orderId, productId: pizza.id });
    const reopened = createDemoApi(storage);
    const kitchen = await reopened.printOrder({ orderId, kind: "KITCHEN_ORDER" });
    const bill = await reopened.printOrder({ orderId, kind: "CUSTOMER_BILL" });
    const snapshots = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).printSnapshots;
    expect(snapshots[kitchen.jobId].ticket.items).toMatchObject([{ productNameSnapshot: "Nº 8" }]);
    expect(snapshots[bill.jobId].ticket.items).toMatchObject([
      { productNameSnapshot: "Agua" }, { productNameSnapshot: "La Especial" },
    ]);
    expect(snapshots[bill.jobId].ticket.totalMinor).toBe(20000);
    const updated = await reopened.addOrderItem({ orderId, productId: drink.id });
    expect(getKitchenAdditions(updated)).toEqual([]);
    expect(updated.kitchenChanges?.lines).toEqual([]);
  });

  it("conserva cambios de cocina independientes de la cuenta y continúa la revisión al recargar", async () => {
    const { api, orderId, itemId, storage } = await setup();
    const print = { orderId, kind: "KITCHEN_ORDER", kitchenScope: "CHANGES" } as const;
    await expect(api.printOrder(print)).rejects.toThrow(/No hay modificaciones/);
    await api.updateOrderItemQuantity({ orderId, itemId, quantity: 1 });
    await api.updateOrderItemNotes({ orderId, itemId, notes: "Sin ajo" });
    await api.printOrder({ orderId, kind: "CUSTOMER_BILL" });
    await expect(api.printOrder({ ...print, kitchenScope: "ADDED" })).rejects.toThrow(
      /modificaciones/,
    );
    const job = await api.printOrder(print);
    const { ticket } = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!).printSnapshots[job.jobId];
    expect(ticket.kitchenChanges).toMatchObject({
      revision: 1,
      lines: [
        { action: "REMOVE", item: { quantity: 1, notes: null } },
        { action: "CHANGE", previous: { notes: null }, item: { quantity: 1, notes: "Sin ajo" } },
      ],
    });
    const reopened = createDemoApi(storage);
    await expect(reopened.printOrder(print)).rejects.toThrow(/No hay modificaciones/);
    await reopened.updateOrderItemNotes({ orderId, itemId, notes: null });
    expect((await reopened.getOrder({ orderId })).kitchenChanges).toMatchObject({
      revision: 2,
      lines: [{ action: "CHANGE", previous: { notes: "Sin ajo" }, item: { notes: null } }],
    });
  });

  it("prints differences, keeps bills separate and persists the baseline", async () => {
    const { storage, api, orderId, itemId } = await setup();
    await api.updateOrderItemQuantity({ orderId, itemId, quantity: 3 });
    const updated = await api.addOrderItem({
      orderId,
      productId: "prod-muzza",
      quantity: 1,
      notes: "sin ajo",
    });
    const pending = getKitchenAdditions(updated);
    expect(pending.map((item) => item.quantity)).toEqual([1, 1]);
    await api.printOrder({ orderId, kind: "CUSTOMER_BILL" });
    expect(getKitchenAdditions(await api.getOrder({ orderId }))).toEqual(
      pending,
    );

    const job = await api.printOrder({
      orderId,
      kind: "KITCHEN_ORDER",
      kitchenScope: "ADDED",
    });
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    expect(saved.printSnapshots[job.jobId].ticket.items).toEqual(pending);
    expect(saved.printSnapshots[job.jobId].ticket.kitchenPrintScope).toBe(
      "ADDED",
    );
    const reopened = createDemoApi(storage);
    expect(getKitchenAdditions(await reopened.getOrder({ orderId }))).toEqual(
      [],
    );
    await expect(
      reopened.printOrder({
        orderId,
        kind: "KITCHEN_ORDER",
        kitchenScope: "ADDED",
      }),
    ).rejects.toThrow(/No hay productos/);
    await expect(
      reopened.printOrder({
        orderId,
        kind: "CUSTOMER_BILL",
        kitchenScope: "ADDED",
      }),
    ).rejects.toThrow(/sólo/);
  });

  it("keeps failed quantities pending and reuses the original snapshot on retry", async () => {
    const { storage, api, orderId, itemId } = await setup();
    await api.updateOrderItemQuantity({ orderId, itemId, quantity: 3 });
    const job = await api.printOrder({
      orderId,
      kind: "KITCHEN_ORDER",
      kitchenScope: "ADDED",
    });
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    saved.data.printJobs.find(
      (candidate: { id: string }) => candidate.id === job.jobId,
    ).status = "FAILED";
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    const reopened = createDemoApi(storage);
    expect(
      getKitchenAdditions(await reopened.getOrder({ orderId }))[0]!.quantity,
    ).toBe(1);
    await reopened.updateOrderItemQuantity({ orderId, itemId, quantity: 4 });
    await reopened.retryPrint({ jobId: job.jobId });
    expect(
      getKitchenAdditions(await reopened.getOrder({ orderId }))[0]!.quantity,
    ).toBe(1);
  });

  it("requires a complete print to establish a baseline for legacy kitchen prints", async () => {
    const { storage, orderId } = await setup();
    const saved = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    delete saved.printSnapshots;
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(saved));
    const api = createDemoApi(storage);
    expect(
      (await api.getOrder({ orderId })).kitchenPrintedQuantities,
    ).toBeNull();
    await expect(
      api.printOrder({ orderId, kind: "KITCHEN_ORDER", kitchenScope: "ADDED" }),
    ).rejects.toThrow(/completa/);
    await api.printOrder({ orderId, kind: "KITCHEN_ORDER" });
    expect(getKitchenAdditions(await api.getOrder({ orderId }))).toEqual([]);
  });
});
