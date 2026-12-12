import type { DetailedReportDto } from "@gastronomy/contracts";

export type ProductRankingMode = "quantity" | "amount";

// Keep the assistant, its pinned answers and both summary tabs in agreement
// even when several products sold exactly the same number of units.
export function rankProductSales(
  sales: DetailedReportDto["byProduct"],
  limit = 8,
  mode: ProductRankingMode = "quantity",
) {
  return [...sales]
    .filter((item) => Number.isFinite(item.quantity) && item.quantity > 0)
    .sort(
      (a, b) =>
        (mode === "quantity"
          ? b.quantity - a.quantity
          : b.amountMinor - a.amountMinor || b.quantity - a.quantity) ||
        a.name.localeCompare(b.name, "es"),
    )
    .slice(0, limit);
}
