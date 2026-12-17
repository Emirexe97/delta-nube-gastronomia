import type {
  FinanceReportDto,
  OrderComboComponentDto,
  OrderItemHalfDto,
} from "@gastronomy/contracts";

type ProductCost = Pick<FinanceReportDto["productCosts"][number], "unitCostMinor" | "source">;
type Item = {
  productId: string | null;
  comboComponents?: readonly Pick<OrderComboComponentDto, "productId" | "quantity">[];
  halves: readonly Pick<OrderItemHalfDto, "productId">[];
};

/** Cost for one newly confirmed unit. Missing component costs stay unknown, not zero. */
export function calculateOrderItemCost(
  item: Item,
  costOf: (productId: string) => ProductCost,
): ProductCost | { unitCostMinor: number | null; source: "HALVES" } {
  if (item.comboComponents?.length) {
    // Preserve the existing accounting source for a computed combo snapshot.
    let total = 0;
    for (const component of item.comboComponents) {
      const cost = costOf(component.productId).unitCostMinor;
      if (cost === null) return { unitCostMinor: null, source: "MANUAL" };
      total += cost * component.quantity;
    }
    return { unitCostMinor: total, source: "MANUAL" };
  }
  if (item.productId) return costOf(item.productId);
  const [a, b] = item.halves.map((half) => costOf(half.productId).unitCostMinor);
  return {
    unitCostMinor:
      item.halves.length === 2 && a != null && b != null ? Math.round((a + b) / 2) : null,
    source: "HALVES",
  };
}
