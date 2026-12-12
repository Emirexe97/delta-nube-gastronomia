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
  reviewableWebItemUnitPrice,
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

  it("prices half-and-half items by their compatible category group", () => {
    const second = {
      ...product,
      id: "prod-2",
      name: "Muzzarella",
      prices: product.prices.map((price) => ({
        ...price,
        amountMinor: price.amountMinor + 500,
      })),
      halfAndHalf: { mode: "INHERIT" as const },
    };
    const first = { ...product, halfAndHalf: { mode: "INHERIT" as const } };
    const category = {
      id: "cat",
      name: "Pizzas",
      sortOrder: 0,
      active: true,
      stockControlEnabled: false,
      halfAndHalfGroups: [{ id: "pizza", name: "Pizza" }],
      defaultHalfAndHalfGroupId: "pizza",
    };
    const catalog = {
      products: [first, second],
      categories: [category],
      settings: { halfAndHalfPricingMode: "HALF_PLUS_HALF" },
    } as unknown as BootstrapDto;
    const mixed = {
      ...draft("TAKEAWAY"),
      items: [
        {
          productRef: first.id,
          secondHalfRef: second.id,
          quantity: 2,
          notes: "",
        },
      ],
    };
    expect(reviewableWebTotal(catalog, mixed)).toBe(3_500);
    expect(
      reviewableWebItemUnitPrice(catalog, mixed.items[0]!, "TAKEAWAY"),
    ).toBe(1_750);
    expect(
      reviewableWebTotal(
        {
          ...catalog,
          settings: {
            ...catalog.settings,
            halfAndHalfPricingMode: "MOST_EXPENSIVE",
          },
        },
        {
          ...mixed,
        },
      ),
    ).toBe(4_000);
    const incompatible = {
      ...second,
      halfAndHalf: { mode: "DISABLED" as const },
    };
    expect(
      reviewableWebTotal(
        { ...catalog, products: [first, incompatible] },
        mixed,
      ),
    ).toBeNull();
    expect(
      reviewableWebTotal(
        { ...catalog, products: [first, { ...second, active: false }] },
        mixed,
      ),
    ).toBeNull();
  });

  it("prices combo lines at the listed parent price without adding component prices", () => {
    const parent = {
      ...product,
      id: "combo-1",
      name: "Combo almuerzo",
      prices: product.prices.map((price) => ({ ...price, amountMinor: 4_000 })),
      comboDefinition: {
        slots: [
          { id: "drink", name: "Bebida", quantity: 2, productIds: ["prod-1"] },
        ],
      },
    } as ProductDto;
    const catalog = { products: [product, parent] } as BootstrapDto;
    const combo = {
      ...draft("DELIVERY"),
      items: [
        {
          productRef: parent.id,
          quantity: 2,
          notes: "",
          selections: [{ slotId: "drink", productId: product.id }],
        },
      ],
    };
    expect(
      reviewableWebItemUnitPrice(catalog, combo.items[0]!, "DELIVERY"),
    ).toBe(4_000);
    expect(reviewableWebTotal(catalog, combo)).toBe(8_500);
    expect(
      reviewableWebTotal(catalog, {
        ...combo,
        items: [{ ...combo.items[0]!, selections: [] }],
      }),
    ).toBeNull();
    expect(
      reviewableWebTotal(catalog, {
        ...combo,
        items: [
          {
            ...combo.items[0]!,
            selections: [{ slotId: "drink", productId: "other" }],
          },
        ],
      }),
    ).toBeNull();
    expect(
      reviewableWebTotal(catalog, {
        ...combo,
        items: [{ ...combo.items[0]!, quantity: 100 }],
      }),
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

  it("matches duplicate combo rows by their customer selections after revisions", () => {
    const row = (productId: string) => ({
      productRef: "combo",
      quantity: 1,
      notes: "",
      selections: [{ slotId: "drink", productId }],
    });
    const entry = {
      revision: 2,
      original: { submission: { items: [row("tea"), row("soda")] } },
      draft: { items: [row("soda"), row("tea")] },
    } as unknown as WebInboxEntry;
    expect(originalRowIndices(entry)).toEqual([1, 0]);
  });
});
