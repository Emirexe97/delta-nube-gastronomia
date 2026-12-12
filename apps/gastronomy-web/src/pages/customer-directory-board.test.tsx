import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { useTableSort } from "../components/table-sort";
import { CustomerDirectoryBoard } from "./customer-directory-board";

type Board = ComponentProps<typeof CustomerDirectoryBoard>;
const contact: Board["rows"][number] = {
  customer: {
    id: "cliente",
    name: "Ana Prueba",
    phone: "11 5555-1000",
    notes: null,
    active: true,
    preferences: null,
    preferredPaymentMethodCode: null,
    mergedIntoCustomerId: null,
    tags: [],
    updatedAt: "2026-11-27T18:00:00Z",
    addresses: [
      {
        id: "casa",
        label: "Casa",
        address: "Calle 123",
        deliveryFeeMinor: 0,
        notes: "Timbre B",
      },
    ],
  },
  hasDebt: false,
  orders: 0,
  pending: 0,
  paidMinor: 0,
  last: null,
};
function render(overrides: Partial<Board> = {}) {
  const noop = () => {};
  const data: Omit<Board, "sort"> = {
    rows: [contact],
    total: 1,
    status: "ACTIVE",
    query: "",
    waiting: false,
    searching: false,
    loaded: true,
    error: null,
    range: { from: 1, to: 1 },
    pagesTop: null,
    pagesBottom: null,
    changeQuery: noop,
    chooseStatus: noop,
    retry: noop,
    add: noop,
    view: noop,
    edit: noop,
    addressLabel: (label) => label,
    ...overrides,
  };
  function Directory() {
    const sort = useTableSort();
    return <CustomerDirectoryBoard {...data} sort={sort} />;
  }
  return renderToStaticMarkup(<Directory />);
}

describe("Directorio de clientes", () => {
  it("no confunde un saldo ausente con uno confirmado en cero", () => {
    expect(render()).toContain("Sin informar");
    const html = render({
      rows: [
        { ...contact, customer: { ...contact.customer, outstandingMinor: 0 } },
      ],
    });
    expect(html).toContain("Sin deuda");
    expect(html).not.toContain("Sin informar");
  });
  it("permite desplegar una nota de entrega aun con una sola dirección y sin nota del cliente", () => {
    const html = render();
    expect(html).toContain(
      'aria-label="Ver direcciones y notas de Ana Prueba"',
    );
    expect(html).toContain('aria-controls="cl-extra-cliente"');
  });
  it("no presenta resultados anteriores ni un falso directorio vacío al cargar o fallar", () => {
    for (const html of [
      render({ searching: true }),
      render({ error: "Sin conexión" }),
    ]) {
      expect(html).not.toContain("Ana Prueba");
      expect(html).not.toContain("Todavía no hay clientes cargados");
      expect(html).toContain("—");
    }
    expect(render({ error: "Sin conexión" })).toContain("Reintentar");
  });
  it("distingue un archivo vacío de una búsqueda sin coincidencias", () => {
    const empty: Partial<Board> = {
      rows: [],
      total: 0,
      range: { from: 0, to: 0 },
      status: "ARCHIVED",
    };
    expect(render(empty)).toContain("No hay clientes archivados");
    const search = render({ ...empty, query: "inexistente" });
    expect(search).toContain("No encontramos ese cliente");
    expect(search).not.toContain("No hay clientes archivados");
  });
});
