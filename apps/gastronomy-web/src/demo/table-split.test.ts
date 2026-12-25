import { describe, expect, it } from "vitest";
import { quoteTableSplit } from "@gastronomy/domain";
import { createDemoApi, DEMO_STORAGE_KEY, type DemoStorage } from "./demo-api";

class MemoryStorage implements DemoStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

async function tableOrder() {
  const storage = new MemoryStorage();
  const api = createDemoApi(storage);
  const data = await api.bootstrap();
  const table = data.tables.find(t => t.active && !t.currentOrderId)!;
  const product = data.products.find(p => p.active && !p.comboDefinition &&
    p.prices.some(price => price.priceListCode === "SALON" && price.amountMinor > 0))!;
  const draft = await api.createOrder({ type: "DINE_IN", tableId: table.id });
  await api.addOrderItem({ orderId: draft.id, productId: product.id, quantity: 2 });
  const order = await api.confirmOrder({ orderId: draft.id });
  return { api, storage, order, product, table };
}

describe("cobro por partes en demo", () => {
  it("registra una parte idempotente, bloquea edición y separa nuevas rondas", async () => {
    const { api, order, product, table } = await tableOrder();
    const split = { mode: "ITEMS" as const, expectedVersion: order.version ?? 0,
      items: [{ itemId: order.items[0]!.id, quarters: 4 }] };
    const amountMinor = quoteTableSplit(order, split).amountMinor;
    const input = { orderId: order.id, split, idempotencyKey: "split-one",
      payments: [{ methodCode: "CASH", amountMinor }] };
    const paid = await api.payOrder(input);
    expect(paid.paymentStatus).toBe("PARTIALLY_PAID");
    expect(paid.payments.at(-1)?.split?.balanceAfterMinor).toBe(order.totalMinor - amountMinor);
    expect(paid.payments.at(-1)?.operatorName).toBeTruthy();
    expect(paid.version).toBeGreaterThan(order.version ?? 0);
    expect((await api.payOrder(input)).payments).toHaveLength(1);
    await expect(api.payOrder({ ...input, payments: [{ methodCode: "CASH", amountMinor: amountMinor + 1 }] })).rejects.toThrow();
    await expect(api.updateOrderItemQuantity({ orderId: order.id, itemId: order.items[0]!.id, quantity: 1 })).rejects.toThrow();
    await expect(api.payOrder({ ...input, idempotencyKey: "stale" })).rejects.toThrow();
    const extended = await api.addOrderItem({ orderId: order.id, productId: product.id });
    expect(extended.items).toHaveLength(2);
    expect(extended.items[0]!.quantity).toBe(2);
    expect((await api.bootstrap()).tables.find(t => t.id === table.id)?.collection?.state).toBe("PARTIAL");
  });

  it("imprime el recibo individual sin cambiar la cuenta y exige anulación completa con PIN", async () => {
    const { api, storage, order } = await tableOrder();
    const split = { mode: "EQUAL" as const, parts: 2, expectedVersion: order.version ?? 0 };
    const amountMinor = quoteTableSplit(order, split).amountMinor;
    const input = { orderId: order.id, split, idempotencyKey: "split-two", payments: [{ methodCode: "CASH", amountMinor }] };
    await expect(api.completeOrder({ ...input, finalStatus: "DELIVERED" })).rejects.toThrow();
    await expect(api.payOrder({ ...input, payments: [{ methodCode: "ACCOUNT", amountMinor }] })).rejects.toThrow();
    const paid = await api.payOrder(input);
    const paymentId = paid.payments.at(-1)!.id;
    await api.printOrder({ orderId: order.id, kind: "CUSTOMER_BILL", paymentId });
    const state = JSON.parse(storage.getItem(DEMO_STORAGE_KEY)!);
    const job = state.data.printJobs.find((p: { paymentId?: string }) => p.paymentId === paymentId);
    expect(state.printSnapshots[job.id].ticket.receiptPaymentId).toBe(paymentId);
    expect((await api.bootstrap()).orders.find(o => o.id === order.id)?.printCount).toBe(order.printCount);
    const refund = { orderId: order.id, paymentId, reason: "Error", authorizerPin: "1234", idempotencyKey: "refund" };
    await expect(api.refundPayment({ ...refund, amountMinor: 1 })).rejects.toThrow();
    await expect(api.refundPayment({ ...refund, authorizerPin: "wrong" })).rejects.toThrow();
    expect((await api.refundPayment(refund)).paidMinor).toBe(0);
    await expect(api.printOrder({ orderId: order.id, kind: "CUSTOMER_BILL", paymentId })).rejects.toThrow();
  });
});
