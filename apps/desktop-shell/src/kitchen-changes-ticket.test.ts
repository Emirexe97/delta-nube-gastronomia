import { test } from "node:test";
import assert from "node:assert/strict";
import type { OrderItemDto } from "@gastronomy/contracts";
import { kitchenChangesTicketHtml } from "./kitchen-changes-ticket";

const base: OrderItemDto = {
  id: "i",
  productId: null,
  productNameSnapshot: "<Pizza>",
  quantity: 1,
  unitPriceMinorSnapshot: 999,
  discountMinorSnapshot: 0,
  notes: null,
  halves: [],
  modifiers: [],
  lineTotalMinor: 999,
};

test("ticket de modificación distingue bajas, cambios y agregados sin precios ni HTML del usuario", () => {
  const html = kitchenChangesTicketHtml({
    revision: 2,
    lines: [
      { action: "REMOVE", item: base },
      { action: "CHANGE", previous: { ...base, notes: "Sin ajo" }, item: base },
      { action: "ADD", item: { ...base, quantity: 2, notes: "Sin sal\n<img src=x>" } },
    ],
  });
  assert.match(html, /MODIFICACIÓN N.º 2/);
  assert.match(html, /NO REPETIR EL PEDIDO/);
  assert.match(html, /CANCELAR.*CAMBIAR.*ANTES:.*Sin ajo.*AHORA:.*Sin observación.*AGREGAR/s);
  assert.match(html, /2× &lt;Pizza&gt;/);
  assert.equal(html.match(/data-product/g)?.length, 3);
  assert.match(html, /Sin sal<br>&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /999|<img/);
});

test("se imprime un cambio de nota general sin ítems y se rechaza un ticket vacío", () => {
  const html = kitchenChangesTicketHtml({
    revision: 1,
    lines: [],
    notes: { before: "Sin gluten", after: null },
  });
  assert.match(html, /NOTA GENERAL.*Sin gluten.*sin nota/s);
  assert.doesNotMatch(html, /data-product/);
  assert.throws(() => kitchenChangesTicketHtml({ revision: 1, lines: [] }), /modificaciones/);
});
