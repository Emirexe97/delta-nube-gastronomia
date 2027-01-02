import { expect, it } from "vitest";
import { createDemoApi, type DemoStorage } from "./demo-api";

class MemoryStorage implements DemoStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

it("rechaza el cobro y cierre con versión vieja sin efectos y acepta la versión actual", async () => {
  const api = createDemoApi(new MemoryStorage());
  const product = (await api.bootstrap()).products.find(p => p.active)!;
  const draft = await api.createOrder({ type: "TAKEAWAY", customerName: "Ana", customerPhone: "1122334455" });
  const old = await api.addOrderItem({ orderId: draft.id, productId: product.id });
  const confirmed = await api.confirmOrder({ orderId: draft.id });
  const before = await api.bootstrap();
  const payment = { orderId: draft.id, expectedOrderVersion: old.version!,
    payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }] };
  await expect(api.payOrder(payment)).rejects.toThrow(/pedido cambió/);
  await expect(api.completeOrder({ ...payment, finalStatus: "DELIVERED" })).rejects.toThrow(/pedido cambió/);
  expect(await api.bootstrap()).toEqual(before);
  const result = await api.completeOrder({ ...payment, expectedOrderVersion: confirmed.version!, finalStatus: "DELIVERED" });
  expect(result.paymentStatus).toBe("PAID");
  expect(result.operationalStatus).toBe("DELIVERED");
});
