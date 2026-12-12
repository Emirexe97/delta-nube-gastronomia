import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PriceBookDto, ProductDto } from "@gastronomy/contracts";
import { PriceBookEditorLayout } from "./price-book-editor-layout";
import { PriceBookProductsEditor } from "./price-book-products-editor";

const derived: PriceBookDto = {
  id: "delivery",
  name: "Delivery",
  isBase: false,
  adjustmentBps: 1200,
  roundingIncrementMinor: 1000,
};
const noop = () => {};
function product(id: string): ProductDto {
  return {
    id,
    name: id,
    code: id,
    categoryId: "cat",
    categoryName: "Temporada",
    parentProductId: null,
    stockMinor: null,
    stockTargetMinor: null,
    stockMinMinor: null,
    stockCriticalMinor: null,
    active: true,
    imageDataUrl: null,
    sortOrder: 0,
    prices: [],
    priceBook: { baseMinor: 1234500, overrides: {} },
  };
}
function table(
  props: Partial<ComponentProps<typeof PriceBookProductsEditor>> = {},
) {
  return createElement(PriceBookProductsEditor, {
    products: [product("Muzzarella")],
    book: derived,
    adjustmentBps: 1200,
    roundingIncrementMinor: 1000,
    overrides: {},
    onOverridesChange: noop,
    editable: true,
    ...props,
  });
}
function layout(
  props: Partial<ComponentProps<typeof PriceBookEditorLayout>> = {},
) {
  return renderToStaticMarkup(
    createElement(PriceBookEditorLayout, {
      mode: "edit",
      isBase: false,
      name: "Delivery",
      percent: "+12",
      rounding: 1000,
      percentError: null,
      reason: "",
      pin: "",
      busy: false,
      canSave: false,
      error: null,
      onName: noop,
      onPercent: noop,
      onRounding: noop,
      onReason: noop,
      onPin: noop,
      onBack: noop,
      onDiscard: noop,
      onSave: noop,
      children: table(),
      ...props,
    }),
  );
}
describe("Editor interno de listas de precios", () => {
  it("distingue consulta de Principal, sin comparar la lista consigo misma ni mostrar autorización", () => {
    const base: PriceBookDto = {
      id: "principal",
      name: "Principal",
      isBase: true,
      adjustmentBps: 0,
      roundingIncrementMinor: 1,
    };
    const html = layout({
      mode: "view",
      isBase: true,
      name: base.name,
      children: table({
        book: base,
        adjustmentBps: 0,
        roundingIncrementMinor: 1,
        editable: false,
      }),
    });
    expect(html).toContain("Precio de referencia");
    expect(html).toContain("12.345");
    expect(html.match(/<th scope="col"[^>]*><button[^>]*>Principal</g)).toHaveLength(1);
    expect(html).not.toMatch(
      /<form|>Origen<|Fijar precio|Sólo precios propios/,
    );
  });
  it("muestra la regla en consulta sin exponer campos editables ni acciones de guardado", () => {
    const html = layout({ mode: "view", children: table({ editable: false }) });
    expect(html).toContain("+12%");
    expect(html).toContain("A las decenas");
    expect(html).toContain("13.830");
    expect(html).not.toMatch(/<form|Fijar precio|type="password"|>Acción</);
  });
  it("cuenta todo el conjunto y avisa si hay un importe inválido fuera de la página visible", () => {
    const products = Array.from({ length: 9 }, (_, i) =>
      product("Producto " + i),
    );
    const html = renderToStaticMarkup(
      table({ products, overrides: { "Producto 8": "inválido" } }),
    );
    expect(html).toMatch(/9 resultados/);
    expect(html.match(/<tr aria-label=/g)).toHaveLength(8);
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('aria-label="Producto 8"');
    expect(html).toContain("Siguiente");
  });
  it("mantiene un precio propio de cero y no lo reemplaza por el importe calculado", () => {
    const html = renderToStaticMarkup(
      table({ overrides: { Muzzarella: "0" }, busy: true }),
    );
    expect(html).toContain('value="0"');
    expect(html).toContain("Precio propio");
    expect(html).toMatch(
      /<input[^>]+disabled[^>]+aria-label="Precio fijo Muzzarella"|<input[^>]+aria-label="Precio fijo Muzzarella"[^>]+disabled/,
    );
    expect(html).not.toContain("13.830");
  });
});
