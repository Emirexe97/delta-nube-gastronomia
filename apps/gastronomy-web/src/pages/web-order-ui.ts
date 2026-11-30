import type {
  BootstrapDto,
  ProductDto,
  WebInboxEntry,
  WebOrderDraft,
} from "@gastronomy/contracts";

export function resolveWebOrderProduct(
  data: BootstrapDto,
  productRef: string,
): ProductDto | undefined {
  return data.products.find((product) => product.id === productRef);
}

export function currentPosUnitPrice(
  product: ProductDto | undefined,
  type: WebOrderDraft["type"],
): number {
  return (
    product?.prices.find((price) => price.priceListCode === type)
      ?.amountMinor ?? 0
  );
}

export function hasCurrentPosPrice(
  product: ProductDto | undefined,
  type: WebOrderDraft["type"],
): boolean {
  return product?.prices.some((price) => price.priceListCode === type) ?? false;
}

export function webDraftTotal(
  data: BootstrapDto,
  draft: WebOrderDraft,
): number {
  return (
    draft.items.reduce(
      (total, item) =>
        total +
        currentPosUnitPrice(
          resolveWebOrderProduct(data, item.productRef),
          draft.type,
        ) *
          item.quantity,
      0,
    ) + (draft.type === "DELIVERY" ? draft.deliveryFeeMinor : 0)
  );
}

/** Total that is safe to present as a POS-price review, or null when any
 * draft line cannot be resolved and priced without guessing. */
export function reviewableWebTotal(
  data: BootstrapDto,
  draft: WebOrderDraft,
): number | null {
  if (!draft.items.length) return null;
  if (
    draft.type === "DELIVERY" &&
    (!Number.isSafeInteger(draft.deliveryFeeMinor) ||
      draft.deliveryFeeMinor < 0)
  ) {
    return null;
  }

  for (const item of draft.items) {
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) return null;
    const product = resolveWebOrderProduct(data, item.productRef);
    if (!product?.active || product.comboDefinition) return null;
    const price = product.prices.find(
      (candidate) => candidate.priceListCode === draft.type,
    )?.amountMinor;
    if (price === undefined || !Number.isSafeInteger(price) || price < 0)
      return null;
  }

  const total = webDraftTotal(data, draft);
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

/** Maps draft rows back to original rows only when the relationship is clear. */
export function originalRowIndices(entry: WebInboxEntry): (number | null)[] {
  const originalItems = entry.original.submission.items;
  const draftItems = entry.draft.items;

  // A freshly imported draft preserves row order, even if product refs repeat.
  if (entry.revision === 1) {
    return draftItems.map((_, index) =>
      index < originalItems.length ? index : null,
    );
  }

  return draftItems.map((item) => {
    const originalMatches = originalItems
      .map((candidate, index) => ({ candidate, index }))
      .filter(({ candidate }) => candidate.productRef === item.productRef);
    const draftMatches = draftItems.filter(
      (candidate) => candidate.productRef === item.productRef,
    );
    return originalMatches.length === 1 && draftMatches.length === 1
      ? originalMatches[0]!.index
      : null;
  });
}
