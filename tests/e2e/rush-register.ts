import { expect, type Page } from "@playwright/test";
import type { DesktopApi } from "../../packages/contracts/src";

type CounterOrder = {
  id: string;
  type: "DELIVERY" | "TAKEAWAY";
  totalMinor: number;
  cashMinor: number;
  method: string;
};

/**
 * Encola cinco ventas en la caja ya abierta (3 retiros y 2 deliveries).
 * Requiere el catálogo starter, sesión identificada como administrador y PIN QA.
 * No abre/cierra la caja ni altera pedidos preexistentes.
 */
export async function runCounter(page: Page): Promise<CounterOrder[]> {
  const result = await page.evaluate(async () => {
    const api: DesktopApi = window.gastronomy;
    const bootstrap = await api.bootstrap();
    if (!bootstrap.cashSession || bootstrap.cashSession.status !== "OPEN") {
      throw new Error("runCounter requiere una caja ya abierta");
    }
    const product = bootstrap.products.find(
      (entry) => entry.id === "starter-muzza-grande" && entry.active,
    );
    if (!product)
      throw new Error("Falta el producto starter starter-muzza-grande");
    const unitMinor = 1_500_000;
    const driver = bootstrap.users.find(
      (user) => user.active && user.roleCode === "DELIVERY_DRIVER",
    );
    if (!driver) throw new Error("Falta el repartidor de prueba");

    // Cantidades declaradas aquí, no inferidas de las órdenes persistidas.
    const cases = [
      { type: "TAKEAWAY" as const, quantity: 1, method: "CASH" },
      { type: "TAKEAWAY" as const, quantity: 2, method: "TRANSFER" },
      { type: "TAKEAWAY" as const, quantity: 3, method: "CASH" },
      { type: "DELIVERY" as const, quantity: 1, method: "TRANSFER" },
      { type: "DELIVERY" as const, quantity: 2, method: "CASH" },
    ];
    const saved: CounterOrder[] = [];
    for (const [index, item] of cases.entries()) {
      const input =
        item.type === "TAKEAWAY"
          ? {
              type: "TAKEAWAY" as const,
              customerName: `Prueba mostrador ${index + 1}`,
              customerPhone: `11990000${String(index + 1).padStart(2, "0")}`,
            }
          : {
              type: "DELIVERY" as const,
              customerName: `Prueba delivery ${index - 2}`,
              customerPhone: `11990000${String(index + 1).padStart(2, "0")}`,
              deliveryAddress: `Calle de prueba ${index + 1}`,
              driverUserId: driver.id,
              deliveryFeeMinor: 0,
            };
      const draft = await api.createOrder(input);
      const added = await api.addOrderItem({
        orderId: draft.id,
        productId: product.id,
        quantity: item.quantity,
      });
      const expectedMinor = unitMinor * item.quantity;
      const linesMinor = added.items.reduce(
        (sum, line) => sum + line.lineTotalMinor,
        0,
      );
      if (linesMinor !== expectedMinor || added.totalMinor !== expectedMinor) {
        throw new Error(
          `Importe previo a confirmación incorrecto para pedido ${draft.id}: ${added.totalMinor} != ${expectedMinor}`,
        );
      }
      const confirmed = await api.confirmOrder({ orderId: draft.id });
      if (confirmed.totalMinor !== expectedMinor) {
        throw new Error(
          `Importe confirmado incorrecto para pedido ${draft.id}`,
        );
      }
      if (item.type === "DELIVERY") {
        await api.updateOrderStatus({ orderId: draft.id, status: "READY" });
        await api.updateOrderStatus({
          orderId: draft.id,
          status: "OUT_FOR_DELIVERY",
        });
      }
      const payment = { methodCode: item.method, amountMinor: expectedMinor };
      const paid = await api.completeOrder({
        orderId: draft.id,
        finalStatus: "DELIVERED",
        collectedByDriver: false,
        payments: [payment],
      });
      saved.push({
        id: draft.id,
        type: item.type,
        totalMinor: expectedMinor,
        cashMinor: item.method === "CASH" ? expectedMinor : 0,
        method: item.method,
      });
      if (
        paid.totalMinor !== expectedMinor ||
        paid.paidMinor !== expectedMinor
      ) {
        throw new Error(`Cobro guardado incorrecto para pedido ${draft.id}`);
      }
    }
    return { expected: saved, sessionId: bootstrap.cashSession.id };
  });

  const stored = await page.evaluate(
    async (ids) => {
      const api: DesktopApi = window.gastronomy;
      const snapshot = await api.bootstrap();
      const orders = ids.map((id) =>
        snapshot.orders.find((order) => order.id === id),
      );
      return orders.map((order) => {
        if (!order)
          throw new Error("No se encontró una orden creada por runCounter");
        return {
          id: order.id,
          type: order.type,
          totalMinor: order.totalMinor,
          items: order.items.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            totalMinor: line.lineTotalMinor,
          })),
          payments: order.payments.map((payment) => ({
            method: payment.methodCode,
            amountMinor: payment.amountMinor,
          })),
          operationalStatus: order.operationalStatus,
        };
      });
    },
    result.expected.map((order) => order.id),
  );

  expect(result.expected).toHaveLength(5);
  expect(
    result.expected.filter((order) => order.type === "TAKEAWAY"),
  ).toHaveLength(3);
  expect(
    result.expected.filter((order) => order.type === "DELIVERY"),
  ).toHaveLength(2);
  expect(
    new Set(result.expected.map((order) => order.method)).size,
  ).toBeGreaterThanOrEqual(2);
  for (const [index, expected] of result.expected.entries()) {
    const actual = stored[index]!;
    expect(actual.id).toBe(expected.id);
    expect(actual.type).toBe(expected.type);
    expect(actual.totalMinor).toBe(expected.totalMinor);
    expect(
      actual.items.every((line) => line.productId === "starter-muzza-grande"),
    ).toBe(true);
    expect(actual.items.reduce((sum, line) => sum + line.quantity, 0)).toBe(
      expected.type === "TAKEAWAY" ? [1, 2, 3][index]! : [1, 2][index - 3]!,
    );
    expect(actual.items.reduce((sum, line) => sum + line.totalMinor, 0)).toBe(
      expected.totalMinor,
    );
    expect(actual.payments).toEqual([
      { method: expected.method, amountMinor: expected.totalMinor },
    ]);
    expect(actual.operationalStatus).toBe("DELIVERED");
  }
  const after = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(after.cashSession?.id).toBe(result.sessionId);
  expect(
    after.deliveryLedger.filter((row) =>
      result.expected.some(
        (order) => order.id === row.orderId && row.status === "PENDING",
      ),
    ),
  ).toHaveLength(0);
  return result.expected;
}
