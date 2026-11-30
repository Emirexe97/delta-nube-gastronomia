import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PriceBooksDto } from "@gastronomy/contracts";
import { PriceBooksOverview } from "./price-books-overview";

const data: PriceBooksDto = {
  books: [
    { id: "base", name: "Principal", isBase: true, adjustmentBps: 0 },
    {
      id: "retiro",
      name: "Retiro",
      isBase: false,
      adjustmentBps: -525,
      roundingIncrementMinor: 1,
    },
    {
      id: "delivery",
      name: "Delivery",
      isBase: false,
      adjustmentBps: 1200,
      roundingIncrementMinor: 1000,
    },
    {
      id: "socios",
      name: "Socios",
      isBase: false,
      adjustmentBps: 0,
      roundingIncrementMinor: 10000,
    },
    {
      id: "eventos",
      name: "Eventos",
      isBase: false,
      adjustmentBps: 25,
      roundingIncrementMinor: 100000,
    },
  ],
  assignments: { SALON: "base", TAKEAWAY: "retiro", DELIVERY: "delivery" },
};
function render(
  overrides: Partial<ComponentProps<typeof PriceBooksOverview>> = {},
) {
  const noop = () => {};
  return renderToStaticMarkup(
    createElement(PriceBooksOverview, {
      data,
      assignments: data.assignments,
      dirty: false,
      busy: false,
      canEdit: true,
      onNew: noop,
      onOpen: noop,
      onAssign: noop,
      onSave: noop,
      onDiscard: noop,
      ...overrides,
    }),
  );
}
describe("Resumen de listas de precios", () => {
  it("distingue la referencia de porcentajes fraccionarios, signos y reglas de redondeo", () => {
    const rows = render()
      .split("<tbody>")[1]!
      .split("</tbody>")[0]!
      .split("</tr>");
    expect(rows[0]).toContain("Referencia");
    expect(rows[0]).not.toMatch(/Editar|pb-var/);
    for (const [index, percent, rounding] of [
      [1, "−5,25%", "Sin redondeo"],
      [2, "+12%", "A decenas"],
      [3, "0%", "A centenas"],
      [4, "+0,25%", "A miles"],
    ] as const) {
      expect(rows[index]).toContain(`>${percent}<`);
      expect(rows[index]).toContain(rounding);
    }
  });
  it("en consulta deja ver todos los precios, pero no permite editar ni reasignar", () => {
    const html = render({ canEdit: false });
    expect(html.match(/>Ver precios</g)).toHaveLength(5);
    expect(html).not.toMatch(/>Editar<|Nueva lista|<form/);
    expect(html.match(/<select[^>]*disabled/g)).toHaveLength(3);
  });
  it("reserva la autorización para una asignación pendiente editable, con PIN oculto y envío inicialmente bloqueado", () => {
    expect(render()).not.toContain("<form");
    const dirty = render({
      dirty: true,
      assignments: { ...data.assignments, SALON: "retiro" },
    });
    expect(dirty).toContain("Motivo de asignación");
    expect(dirty).toContain('type="password"');
    expect(dirty).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
    expect(dirty).toContain("Descartar cambios");
    expect(
      render({ busy: true, dirty: true }).match(/<select[^>]*disabled/g),
    ).toHaveLength(3);
  });
});
