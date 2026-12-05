import { createDemoApi } from "./demo-api";

export async function resolvePendingOrdersForTest(api: ReturnType<typeof createDemoApi>) {
  const { orders } = await api.bootstrap();
  for (const order of orders) {
    if (!["DELIVERED", "CANCELLED"].includes(order.operationalStatus)) {
      if (order.lifecycleStatus === "DRAFT") {
        await api.discardDraftOrder({ orderId: order.id });
      } else if (order.paymentStatus === "PAID") {
        await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
      } else {
        await api.cancelOrder({ orderId: order.id, reason: "Pedido seed resuelto para fixture de caja", authorizerPin: "1234" });
      }
    }
  }
}
