import type { OrderDto, TableCollectionDto } from "@gastronomy/contracts";

/** Compare the consumption, not order.updatedAt: a payment, kitchen print or
 * waiter change must not invalidate a bill. Include equal-price substitutions. */
export function billContent(order: OrderDto): string {
  return JSON.stringify([
    order.totalMinor, order.discountMinor, order.depositMinor,
    order.items.map(item => [
      item.productId, item.productNameSnapshot, item.quantity,
      item.unitPriceMinorSnapshot, item.discountMinorSnapshot,
      item.halves.map(h => [h.position, h.productId, h.nameSnapshot, h.priceMinorSnapshot]),
      item.modifiers.map(m => [m.scope, m.nameSnapshot, m.unitPriceMinorSnapshot]),
      item.comboComponents,
    ]),
  ]);
}

export function tableCollection(
  order: Pick<OrderDto, "totalMinor" | "paidMinor" | "paymentStatus">,
  printedAt: string | null,
  needsReprint = false,
  hasSplit = false,
): TableCollectionDto | undefined {
  // totalMinor is already net of deposits; paidMinor is net of change/refunds.
  const balanceMinor = Math.max(0, order.totalMinor - order.paidMinor);
  if (balanceMinor === 0 && order.paymentStatus === "PAID")
    return { state: "PAID", balanceMinor, paidMinor: order.paidMinor, printedAt, needsReprint: false };
  if ((!printedAt && !(hasSplit && order.paidMinor > 0)) || balanceMinor === 0) return undefined;
  return {
    state: order.paidMinor > 0 ? "PARTIAL" : "DUE",
    balanceMinor, paidMinor: order.paidMinor, printedAt, needsReprint,
  };
}
