import test from "node:test";
import assert from "node:assert/strict";
import type {
  OrderItemDto,
  ProductDto,
  WebOrderDraft,
} from "@gastronomy/contracts";
import { stockShortages } from "./stock-alternatives";

function product(
  id: string,
  stockMinor: number | null,
  price = 5000,
): ProductDto {
  return {
    id,
    name: id,
    categoryId: "burgers",
    categoryName: "Hamburguesas",
    active: true,
    webPublished: true,
    code: null,
    sortOrder: 0,
    stockMinor,
    stockTargetMinor: null,
    stockMinMinor: null,
    stockCriticalMinor: null,
    imageDataUrl: null,
    prices: ["SALON", "TAKEAWAY", "DELIVERY"].map((code, i) => ({
      priceListCode: code,
      priceListId: code,
      amountMinor: price + i * 100,
    })),
  };
}
const item = (productId: string, quantity = 1): OrderItemDto => ({
  id: productId,
  productId,
  quantity,
  notes: null,
  productNameSnapshot: productId,
  unitPriceMinorSnapshot: 5000,
  discountMinorSnapshot: 0,
  halves: [],
  modifiers: [],
  lineTotalMinor: 5000 * quantity,
});
const line = (productRef: string, quantity = 1) => ({
  productRef,
  quantity,
  notes: "sin sal",
});
const web: Pick<WebOrderDraft, "items" | "type"> = {
  type: "TAKEAWAY",
  items: [line("A")],
};
const soldOut = product("A", 0);
const other = product("B", 2000);

test("sugiere como máximo dos opciones cercanas al precio del canal, sin tocar el borrador", () => {
  const original = structuredClone(web);
  const choices = stockShortages(web, [
    soldOut,
    product("C", 1000, 9000),
    other,
    product("D", 1000, 5100),
  ]);
  assert.deepEqual(
    choices[0]?.options.map((o) => [o.product.id, o.unitPriceMinor]),
    [
      ["B", 5100],
      ["D", 5200],
    ],
  );
  assert.deepEqual(web, original);
  assert.equal(
    stockShortages({ ...web, type: "DELIVERY" }, [soldOut, other])[0]
      ?.options[0]?.unitPriceMinor,
    5200,
  );
  assert.equal(
    stockShortages({ type: "DINE_IN", items: [item("A")] }, [soldOut, other])[0]
      ?.options[0]?.unitPriceMinor,
    5000,
  );
});

test("no ofrece productos agotados, sin control, inactivos, de otra categoría, combos ni con precio incompleto", () => {
  const options = stockShortages(
    web,
    [
      soldOut,
      product("media", 500),
      product("sin control", null),
      { ...other, id: "inactivo", active: false },
      { ...other, id: "otra", categoryId: "bebidas" },
      { ...other, id: "combo", comboDefinition: { slots: [] } },
      { ...other, id: "sin envío", prices: other.prices.slice(0, 2) },
      { ...other, id: "sin precio", prices: [] },
      { ...other, id: "oculto", webPublished: false },
      other,
    ],
    ["B"],
  );
  assert.deepEqual(options[0]?.options, []);
  assert.deepEqual(stockShortages(web, [product("A", null)]), []);
  assert.deepEqual(stockShortages(web, [product("A", 1000)]), []);
});

test("suma líneas repetidas con distintas notas y resta la demanda de la alternativa", () => {
  const draft = {
    ...web,
    items: [line("B"), line("A"), { ...line("A"), notes: "sin cebolla" }],
  };
  const gaps = stockShortages(draft, [
    product("A", 1000),
    product("B", 1000),
    product("C", 2000),
  ]);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0]?.index, 1);
  assert.deepEqual(
    gaps[0]?.options.map((o) => o.product.id),
    ["C"],
  );
  assert.deepEqual(
    stockShortages({ ...web, items: [line("A", 3)] }, [soldOut, other])[0]
      ?.options,
    [],
  );
});

test("el consumo de mitades y combos no se ofrece de nuevo ni se sustituye una composición", () => {
  const combo = {
    ...product("combo", null),
    comboDefinition: {
      slots: [{ id: "s", name: "Gusto", quantity: 2, productIds: ["B"] }],
    },
  };
  const rows = [
    line("A"),
    { ...line("combo"), selections: [{ slotId: "s", productId: "B" }] },
    { ...line("C"), secondHalfRef: "D" },
  ];
  const catalog = [
    soldOut,
    product("B", 2000),
    product("C", 1000),
    product("D", 1000),
    combo,
  ];
  assert.deepEqual(
    stockShortages({ ...web, items: rows }, catalog)[0]?.options,
    [],
  );
  assert.deepEqual(
    stockShortages({ ...web, items: rows.slice(1) }, catalog),
    [],
  );
});
