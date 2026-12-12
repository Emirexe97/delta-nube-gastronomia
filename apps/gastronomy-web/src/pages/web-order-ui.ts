import type {
  BootstrapDto,
  ProductDto,
  WebInboxEntry,
  WebOrderDraft,
} from "@gastronomy/contracts";
import {
  calculateHalfAndHalfBase,
  canCombineHalves,
  resolveHalfAndHalfGroup,
} from "@gastronomy/domain";

export type WebOrderSelection = { slotId: string; productId: string };
export type ComplexWebOrderItem = WebOrderDraft["items"][number] & {
  secondHalfRef?: string;
  selections?: WebOrderSelection[];
};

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

function validPrice(
  product: ProductDto | undefined,
  type: WebOrderDraft["type"],
): number | null {
  const price = product?.prices.find(
    (candidate) => candidate.priceListCode === type,
  )?.amountMinor;
  return Number.isSafeInteger(price) && (price ?? -1) >= 0 ? price! : null;
}

/** Calculates a line only when every customer selection can be verified in the current POS catalog. */
export function reviewableWebItemUnitPrice(
  data: BootstrapDto,
  item: ComplexWebOrderItem,
  type: WebOrderDraft["type"],
): number | null {
  if (
    !Number.isSafeInteger(item.quantity) ||
    item.quantity < 1 ||
    item.quantity > 99
  )
    return null;
  const product = resolveWebOrderProduct(data, item.productRef);
  if (!product?.active) return null;

  if (item.selections !== undefined) {
    if (
      item.secondHalfRef ||
      !product.comboDefinition ||
      !item.selections.length
    )
      return null;
    if (validPrice(product, type) === null) return null;
    const slots = product.comboDefinition.slots;
    if (item.selections.length !== slots.length) return null;
    const chosenSlots = new Set<string>();
    for (const selection of item.selections) {
      const slot = slots.find((candidate) => candidate.id === selection.slotId);
      const selected = resolveWebOrderProduct(data, selection.productId);
      if (
        !slot ||
        chosenSlots.has(slot.id) ||
        !slot.productIds.includes(selection.productId) ||
        !selected?.active ||
        selected.comboDefinition
      )
        return null;
      chosenSlots.add(slot.id);
    }
    return validPrice(product, type);
  }

  if (product.comboDefinition) return null;
  if (item.secondHalfRef) {
    const second = resolveWebOrderProduct(data, item.secondHalfRef);
    if (!second?.active || second.comboDefinition) return null;
    const firstCategory = data.categories.find(
      (category) => category.id === product.categoryId,
    );
    const secondCategory = data.categories.find(
      (category) => category.id === second.categoryId,
    );
    const firstGroup = resolveHalfAndHalfGroup(firstCategory, product);
    const secondGroup = resolveHalfAndHalfGroup(secondCategory, second);
    if (
      !canCombineHalves(
        {
          id: product.id,
          categoryId: product.categoryId,
          halfAndHalfGroupId: firstGroup?.id,
        },
        {
          id: second.id,
          categoryId: second.categoryId,
          halfAndHalfGroupId: secondGroup?.id,
        },
      )
    )
      return null;
    const firstPrice = validPrice(product, type);
    const secondPrice = validPrice(second, type);
    if (firstPrice === null || secondPrice === null) return null;
    const mode =
      firstGroup?.pricingMode ?? data.settings.halfAndHalfPricingMode;
    return calculateHalfAndHalfBase(firstPrice, secondPrice, mode);
  }

  return validPrice(product, type);
}

export function webDraftTotal(
  data: BootstrapDto,
  draft: WebOrderDraft,
): number {
  const subtotal = draft.items.reduce((total, item) => {
    const unit = reviewableWebItemUnitPrice(
      data,
      item as ComplexWebOrderItem,
      draft.type,
    );
    return total + (unit ?? 0) * item.quantity;
  }, 0);
  return subtotal + (draft.type === "DELIVERY" ? draft.deliveryFeeMinor : 0);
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
  )
    return null;
  for (const item of draft.items) {
    if (
      reviewableWebItemUnitPrice(
        data,
        item as ComplexWebOrderItem,
        draft.type,
      ) === null
    )
      return null;
  }
  const total = webDraftTotal(data, draft);
  return Number.isSafeInteger(total) && total >= 0 ? total : null;
}

function itemSignature(item: ComplexWebOrderItem): string {
  return JSON.stringify({
    productRef: item.productRef,
    secondHalfRef: item.secondHalfRef ?? null,
    selections: item.selections
      ? [...item.selections].sort((a, b) => a.slotId.localeCompare(b.slotId))
      : null,
  });
}

/** Maps draft rows back to original rows only when the relationship is clear. */
export function originalRowIndices(entry: WebInboxEntry): (number | null)[] {
  const originalItems = entry.original.submission.items;
  const draftItems = entry.draft.items;
  if (entry.revision === 1)
    return draftItems.map((_, index) =>
      index < originalItems.length ? index : null,
    );
  return draftItems.map((item) => {
    const signature = itemSignature(item as ComplexWebOrderItem);
    const originalMatches = originalItems
      .map((candidate, index) => ({ candidate, index }))
      .filter(
        ({ candidate }) =>
          itemSignature(candidate as ComplexWebOrderItem) === signature,
      );
    const draftMatches = draftItems.filter(
      (candidate) =>
        itemSignature(candidate as ComplexWebOrderItem) === signature,
    );
    return originalMatches.length === 1 && draftMatches.length === 1
      ? originalMatches[0]!.index
      : null;
  });
}
