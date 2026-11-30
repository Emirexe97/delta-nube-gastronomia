import { describe, expect, it } from "vitest";
import type {
  BootstrapDto,
  ProductDto,
  WebInboxEntry,
  WebOrderDraft,
} from "@gastronomy/contracts";
import {
  currentPosUnitPrice,
  hasCurrentPosPrice,
  originalRowIndices,
  reviewableWebTotal,
  resolveWebOrderProduct,
  webDraftTotal,
} from "./web-order-ui";

const product = {
  id: "prod-1",
  code: "P1",
  name: "Empanada",
  categoryId: "cat",
  categoryName: "Comida",
  sortOrder: 1,
  active: true,
  stockMinor: null,
  stockTargetMinor: null,
  stockMinMinor: null,
  stockCriticalMinor: null,
  imageDataUrl: null,
  prices: [
    { priceListId: "p1", priceListCode: "TAKEAWAY", amountMinor: 1500 },
    { priceListId: "p2", priceListCode: "DELIVERY", amountMinor: 1700 },
  ],
} as ProductDto;
const data = { products: [product] } as BootstrapDto;
const draft = (type: WebOrderDraft["type"]): WebOrderDraft => ({
  customerName: "Ana",
  customerPhone: "12345678",
  type,
  deliveryAddress: "Calle 1",
  deliveryFeeMinor: 500,
  notes: "",
  items: [{ productRef: "prod-1", quantity: 2, notes: "" }],
});

describe("web order POS pricing", () => {
  it("uses strict product IDs (not a code/name fallback)", () => {
    expect(resolveWebOrderProduct(data, "prod-1")).toBe(product);
    expect(resolveWebOrderProduct(data, "P1")).toBeUndefined();
    expect(resolveWebOrderProduct(data, "Empanada")).toBeUndefined();
  });

  it("uses the current POS price list by fulfillment, and only delivery has a fee", () => {
    expect(currentPosUnitPrice(product, "TAKEAWAY")).toBe(1500);
    expect(currentPosUnitPrice(product, "DELIVERY")).toBe(1700);
    expect(webDraftTotal(data, draft("TAKEAWAY"))).toBe(3000);
    expect(webDraftTotal(data, draft("DELIVERY"))).toBe(3900);
  });

  it("marks a missing fulfillment price as incompatible rather than guessing", () => {
    const takeaway = product.prices.find(
      (price) => price.priceListCode === "TAKEAWAY",
    )!;
    const noDelivery = { ...product, prices: [takeaway] };
    expect(currentPosUnitPrice(noDelivery, "DELIVERY")).toBe(0);
    expect(hasCurrentPosPrice(noDelivery, "DELIVERY")).toBe(false);
  });

  it("supports positive, negative, and zero deltas and delivery fees only", () => {
    expect(reviewableWebTotal(data, draft("TAKEAWAY"))! - 1500).toBe(1500);
    expect(
      reviewableWebTotal(data, {
        ...draft("TAKEAWAY"),
        items: [{ productRef: "prod-1", quantity: 1, notes: "" }],
      })! - 1500,
    ).toBe(0);
    expect(
      reviewableWebTotal(data, {
        ...draft("TAKEAWAY"),
        items: [{ productRef: "prod-1", quantity: 3, notes: "" }],
      })! - 6000,
    ).toBe(-1500);
    expect(reviewableWebTotal(data, draft("DELIVERY"))).toBe(3900);
    expect(
      reviewableWebTotal(data, {
        ...draft("TAKEAWAY"),
        deliveryFeeMinor: Number.NaN,
      }),
    ).toBe(3000);
    const freeProduct = {
      ...product,
      prices: product.prices.map((price) => ({ ...price, amountMinor: 0 })),
    };
    expect(
      reviewableWebTotal(
        { products: [freeProduct] } as BootstrapDto,
        draft("TAKEAWAY"),
      ),
    ).toBe(0);
  });

  it("returns null for incomplete or invalid drafts and products", () => {
    const withProduct = (next: ProductDto | undefined) =>
      ({ products: next ? [next] : [] }) as BootstrapDto;
    expect(
      reviewableWebTotal(data, { ...draft("TAKEAWAY"), items: [] }),
    ).toBeNull();
    expect(
      reviewableWebTotal(data, {
        ...draft("TAKEAWAY"),
        items: [{ productRef: "prod-1", quantity: 0, notes: "" }],
      }),
    ).toBeNull();
    expect(
      reviewableWebTotal(withProduct(undefined), draft("TAKEAWAY")),
    ).toBeNull();
    expect(
      reviewableWebTotal(
        withProduct({ ...product, active: false }),
        draft("TAKEAWAY"),
      ),
    ).toBeNull();
    expect(
      reviewableWebTotal(
        withProduct({
          ...product,
          comboDefinition: {} as ProductDto["comboDefinition"],
        }),
        draft("TAKEAWAY"),
      ),
    ).toBeNull();
    expect(
      reviewableWebTotal(
        withProduct({
          ...product,
          prices: [{ ...product.prices[0]!, amountMinor: -1 }],
        }),
        draft("TAKEAWAY"),
      ),
    ).toBeNull();
    expect(
      reviewableWebTotal(data, { ...draft("DELIVERY"), deliveryFeeMinor: -1 }),
    ).toBeNull();
  });
});

const inboxEntry = (
  revision: number,
  originalRefs: string[],
  draftRefs: string[],
): WebInboxEntry =>
  ({
    revision,
    original: {
      submission: {
        items: originalRefs.map((productRef) => ({ productRef })),
      },
    },
    draft: {
      items: draftRefs.map((productRef) => ({
        productRef,
        quantity: 1,
        notes: "",
      })),
    },
  }) as WebInboxEntry;

describe("original web row matching", () => {
  it("uses import indices, then only maps unique products after edits", () => {
    expect(originalRowIndices(inboxEntry(1, ["a", "a"], ["a", "a"]))).toEqual([
      0, 1,
    ]);
    expect(
      originalRowIndices(inboxEntry(2, ["a", "b", "c"], ["a", "c", "new"])),
    ).toEqual([0, 2, null]);
    expect(originalRowIndices(inboxEntry(3, ["a", "a"], ["a"]))).toEqual([
      null,
    ]);
    expect(originalRowIndices(inboxEntry(3, ["a"], ["a", "a"]))).toEqual([
      null,
      null,
    ]);
  });
});
