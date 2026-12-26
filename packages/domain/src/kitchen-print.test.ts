import test from "node:test";
import assert from "node:assert/strict";
import type { OrderItemDto } from "@gastronomy/contracts";
import { getKitchenAdditions, getKitchenChanges, hasKitchenCorrections, kitchenItems, snapshotKitchenOptions } from "./kitchen-print";
import { kitchenChangeLabels } from "./kitchen-change-labels";

const item = (id: string, quantity: number): OrderItemDto => ({
  id,
  quantity,
  productId: "same-product",
  productNameSnapshot: "Pizza",
  unitPriceMinorSnapshot: 1000,
  discountMinorSnapshot: 0,
  notes: "sin ajo",
  halves: [],
  modifiers: [],
  lineTotalMinor: quantity * 1000,
});

test("el alias sólo se aplica a cocina y una mitad excluida no desplaza a la otra", () => {
  const pizza = item("pizza", 1);
  pizza.productId = null;
  pizza.halves = [
    { productId: "a", nameSnapshot: "Fugazza", priceMinorSnapshot: 500, position: "FIRST" },
    { productId: "b", nameSnapshot: "Muzzarella", priceMinorSnapshot: 500, position: "SECOND" },
  ];
  pizza.modifiers = [
    { id: "m", nameSnapshot: "Cebolla", unitPriceMinorSnapshot: 0, scope: "FIRST_HALF" },
    { id: "n", nameSnapshot: "Aceitunas", unitPriceMinorSnapshot: 0, scope: "SECOND_HALF" },
  ];
  pizza.kitchenOptions = snapshotKitchenOptions([
    { id: "a", printInKitchen: false, kitchenName: "Fuga" },
    { id: "b", kitchenName: "  MZ " },
  ]);
  const source = structuredClone(pizza);
  const projected = kitchenItems([pizza]);
  assert.deepEqual(projected[0]!.halves.map(h => h.nameSnapshot), ["Sin preparar", "MZ"]);
  assert.deepEqual(projected[0]!.modifiers.map(m => m.nameSnapshot), ["Aceitunas"]);
  assert.deepEqual(kitchenItems(projected), projected);
  assert.deepEqual(pizza, source);
  assert.deepEqual(kitchenItems([{ ...pizza, kitchenOptions: { a: false, b: false } }]), []);
  assert.equal(snapshotKitchenOptions([{ id: "a", kitchenName: "    " }]), undefined);
});

test("kitchen additions distinguish line IDs, increases, decreases and unchanged quantities", () => {
  const order = {
    items: [item("increased", 3), item("unchanged", 2), item("decreased", 1), item("new-line", 2)],
    kitchenPrintedQuantities: {
      increased: 2,
      unchanged: 2,
      decreased: 3,
      removed: 1,
    },
  };
  const before = structuredClone(order);
  assert.deepEqual(getKitchenAdditions(order), [item("increased", 1), item("new-line", 2)]);
  assert.deepEqual(order, before);
});

test("a missing legacy baseline cannot infer additions; a new unprinted order has all items pending", () => {
  const items = [item("first", 2)];
  assert.deepEqual(getKitchenAdditions({ items, kitchenPrintedQuantities: null }), []);
  assert.deepEqual(getKitchenAdditions({ items }), []);
  assert.deepEqual(getKitchenAdditions({ items, kitchenPrintedQuantities: {} }), items);
});

test("compara preparaciones por línea y distribuye solo las cantidades afectadas", () => {
  const previous = {
    items: [item("a", 3), item("b", 2), item("c", 1), item("d", 1)],
    revision: 4,
    notes: "Sin cubiertos",
  };
  const current = {
    items: [
      { ...item("a", 1), notes: null },
      { ...item("b", 3), notes: "Sin sal" },
      { ...item("d", 1), lineTotalMinor: 865, discountMinorSnapshot: 135 },
      item("new", 1),
    ],
    notes: null,
  };
  const changes = getKitchenChanges(current, previous)!;
  assert.equal(changes.revision, 5);
  assert.deepEqual(changes.notes, { before: "Sin cubiertos", after: null });
  assert.deepEqual(
    changes.lines.map(({ action, item }) => [action, item.id, item.quantity, item.notes]),
    [
      ["REMOVE", "a", 2, "sin ajo"],
      ["CHANGE", "a", 1, null],
      ["CHANGE", "b", 2, "Sin sal"],
      ["REMOVE", "c", 1, "sin ajo"],
      ["ADD", "b", 1, "Sin sal"],
      ["ADD", "new", 1, "sin ajo"],
    ],
  );
  assert.equal(previous.items[0]!.quantity, 3);
  assert.ok(hasKitchenCorrections(changes));
  assert.equal(getKitchenChanges(current, null), null);
});

test("los adicionales distinguen mitades y opciones de combo, no precios o ids generados", () => {
  const base = item("pizza", 1);
  base.modifiers = [
    { id: "m", nameSnapshot: "Aceitunas", unitPriceMinorSnapshot: 20, scope: "FIRST_HALF" },
  ];
  base.halves = [
    { productId: "a", nameSnapshot: "Fugazza", priceMinorSnapshot: 500, position: "FIRST" },
    { productId: "b", nameSnapshot: "Muzza", priceMinorSnapshot: 500, position: "SECOND" },
  ];
  const combo = item("combo", 1);
  combo.comboComponents = [
    {
      slotId: "s",
      slotName: "Bebida",
      productId: "p",
      nameSnapshot: "Agua",
      quantity: 1,
      modifiers: [],
    },
  ];
  const baseline = { items: [base, combo], notes: null, revision: 0 };
  const edited = structuredClone(baseline);
  const mod = edited.items[0]!.modifiers[0]!;
  mod.id = "new";
  mod.unitPriceMinorSnapshot = 42;
  assert.deepEqual(getKitchenChanges(edited, baseline)?.lines, []);
  mod.scope = "SECOND_HALF";
  edited.items[1]!.comboComponents![0]!.modifiers.push({
    modifierId: "i",
    nameSnapshot: "Con hielo",
    unitPriceMinorSnapshot: 1,
  });
  const labels = kitchenChangeLabels(getKitchenChanges(edited, baseline)!);
  assert.match(labels[0]!.before!, /1ª mitad/);
  assert.match(labels[0]!.text, /Fugazza.*Muzza.*2ª mitad/s);
  assert.match(labels[1]!.text, /Bebida.*Agua.*Con hielo/s);
});
