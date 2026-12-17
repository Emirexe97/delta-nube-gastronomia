import type {
  OrderDto,
  PriceChannel,
  ProductDto,
  WebOrderDraft,
} from "@gastronomy/contracts";

type Draft =
  Pick<OrderDto, "items" | "type"> | Pick<WebOrderDraft, "items" | "type">;
type Option = { product: ProductDto; unitPriceMinor: number };
export type StockShortage = {
  product: ProductDto;
  index: number;
  options: Option[];
};

function price(product: ProductDto, channel: PriceChannel) {
  const amount = product.prices.find(
    (row) => row.priceListCode === channel,
  )?.amountMinor;
  return amount != null && Number.isSafeInteger(amount) && amount >= 0
    ? amount
    : null;
}

/** Advice only. A draft never reserves inventory. SQLite rechecks on confirmation.
 * Only suggest swaps for simple lines, but account for the rest of the basket. */
export function stockShortages(
  draft: Draft,
  products: readonly ProductDto[],
  pausedOnWeb: readonly string[] = [],
): StockShortage[] {
  if (!draft.items.length) return [];
  const channel = draft.type === "DINE_IN" ? "SALON" : draft.type;
  const catalog = new Map(products.map((product) => [product.id, product]));
  const demand = new Map<string, number>();
  const consume = (id: string, amount: number) =>
    demand.set(id, (demand.get(id) ?? 0) + amount);
  const simple = new Map<string, number>();

  draft.items.forEach((line, index) => {
    const amount = line.quantity * 1000;
    if ("productRef" in line) {
      if (line.secondHalfRef) {
        consume(line.productRef, amount / 2);
        consume(line.secondHalfRef, amount / 2);
        return;
      }
      if (line.selections) {
        const slots = catalog.get(line.productRef)?.comboDefinition?.slots;
        for (const choice of line.selections) {
          const slot = slots?.find((row) => row.id === choice.slotId);
          if (slot) consume(choice.productId, amount * slot.quantity);
        }
        return;
      }
    } else {
      if (line.halves.length) {
        for (const half of line.halves) consume(half.productId, amount / 2);
        return;
      }
      if (line.comboComponents?.length) {
        for (const part of line.comboComponents)
          consume(part.productId, amount * part.quantity);
        return;
      }
    }
    const id = "productRef" in line ? line.productRef : line.productId;
    if (!id) return;
    consume(id, amount);
    if (!simple.has(id)) simple.set(id, index);
  });

  const gaps: StockShortage[] = [];
  const paused = new Set(pausedOnWeb);
  for (const [id, index] of simple) {
    const product = catalog.get(id);
    const line = draft.items[index]!;
    if (
      !product ||
      product.comboDefinition ||
      product.stockMinor == null ||
      product.stockMinor >= demand.get(id)!
    )
      continue;
    const original = price(product, channel);
    const options: Option[] = [];
    for (const candidate of products) {
      if (
        candidate.id === id ||
        candidate.categoryId !== product.categoryId ||
        !candidate.active ||
        candidate.comboDefinition ||
        candidate.stockMinor == null ||
        candidate.stockMinor <
          line.quantity * 1000 + (demand.get(candidate.id) ?? 0)
      )
        continue;
      if (
        "productRef" in line &&
        (!candidate.webPublished ||
          paused.has(candidate.id) ||
          price(candidate, "TAKEAWAY") == null ||
          price(candidate, "DELIVERY") == null)
      )
        continue;
      const unitPriceMinor = price(candidate, channel);
      if (unitPriceMinor != null)
        options.push({ product: candidate, unitPriceMinor });
    }
    const distance = (option: Option) =>
      Math.abs(option.unitPriceMinor - (original ?? 0));
    options.sort(
      (a, b) =>
        distance(a) - distance(b) ||
        a.unitPriceMinor - b.unitPriceMinor ||
        a.product.sortOrder - b.product.sortOrder ||
        a.product.id.localeCompare(b.product.id),
    );
    gaps.push({ product, index, options: options.slice(0, 2) });
  }
  return gaps;
}
