import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import type { BootstrapDto } from "@gastronomy/contracts";
import { FirstSaleGuide } from "./first-sale-guide";

function bootstrap(overrides: Record<string, unknown> = {}) {
  return {
    settings: {
      modules: { diningRoom: true, takeaway: true, delivery: false },
    },
    categories: [{ id: "cat", active: true }],
    products: [{ id: "prod", categoryId: "cat", active: true, prices: [{ priceListCode: "TAKEAWAY", amountMinor: 1000 }] }],
    cashSession: { id: "cash" },
    orders: [],
    ...overrides,
  } as unknown as BootstrapDto;
}

function markup(data: BootstrapDto, businessName?: string | null) {
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(FirstSaleGuide, { data, businessName })));
}

describe("FirstSaleGuide", () => {
  it("points to channel setup when every sales channel is disabled", () => {
    const html = markup(bootstrap({ settings: { modules: { diningRoom: false, takeaway: false, delivery: false } } }));
    expect(html).toContain("Habilitar un canal de venta");
    expect(html).toContain("href=\"/configuracion#settings-general\"");
  });

  it("requires an active priced product in an active category and enabled channel", () => {
    const html = markup(bootstrap({ products: [{ id: "prod", categoryId: "cat", active: true, prices: [] }] }));
    expect(html).toContain("Cargar mi carta");
    expect(html).toContain("href=\"/catalogo\"");
  });

  it("directs to open cash before taking an order", () => {
    const html = markup(bootstrap({ cashSession: null }));
    expect(html).toContain("Abrir caja");
    expect(html).toContain("href=\"/caja\"");
  });

  it("chooses salon when only the salon channel has a sellable price", () => {
    const html = markup(bootstrap({
      settings: { modules: { diningRoom: true, takeaway: true, delivery: false } },
      products: [{ id: "prod", categoryId: "cat", active: true, prices: [{ priceListCode: "SALON", amountMinor: 1000 }] }],
    }));
    expect(html).toContain("href=\"/salon\"");
    expect(html).toContain("Tomar el primer pedido");
  });

  it("takes an existing confirmed unpaid order as priority instead of creating another", () => {
    const html = markup(bootstrap({ orders: [{ number: 42, type: "DELIVERY", lifecycleStatus: "CONFIRMED", operationalStatus: "PENDING", paymentStatus: "UNPAID", totalMinor: 1000, paidMinor: 0 }] }));
    expect(html).toContain("Cobrar el pedido #42");
    expect(html).toContain("no hace falta crear otro");
    expect(html).toContain("/pedidos");
    expect(html.match(/Cobrar el pedido #42/g)).toHaveLength(1);
  });

  it("does not treat cancelled, draft, or no-balance orders as pending", () => {
    const orders = [
      { number: 1, type: "DELIVERY", lifecycleStatus: "CONFIRMED", operationalStatus: "CANCELLED", paymentStatus: "UNPAID", totalMinor: 1000, paidMinor: 0 },
      { number: 2, type: "DELIVERY", lifecycleStatus: "DRAFT", operationalStatus: "PENDING", paymentStatus: "UNPAID", totalMinor: 1000, paidMinor: 0 },
      { number: 3, type: "DELIVERY", lifecycleStatus: "CONFIRMED", operationalStatus: "PENDING", paymentStatus: "UNPAID", totalMinor: 1000, paidMinor: 1000 },
    ];
    const html = markup(bootstrap({ orders }));
    expect(html).toContain("Tomar el primer pedido");
    expect(html).not.toContain("Cobrar el pedido");
  });

  it("keeps the exact accessible region name, optional setup links, and visible business name", () => {
    const html = markup(bootstrap(), "La Esquina");
    expect(html).toContain("aria-labelledby=\"first-sale-guide-title\"");
    expect(html).toContain("Preparar mi local");
    expect(html).toContain("La Esquina");
    expect(html).toContain("settings-printing");
    expect(html).toContain("Confirmar nombre y modalidades");
  });

  it("prefers the configured POS business name over a different supplied name", () => {
    const html = markup(bootstrap({ settings: { businessName: "Nombre del POS", modules: { diningRoom: true, takeaway: true, delivery: false } } }), "Nombre de licencia");
    expect(html).toContain("Nombre del POS");
    expect(html).not.toContain("Nombre de licencia");
  });
  it("uses the licensed business name for a new local that still has the factory label", () => {
    const data = bootstrap();
    data.settings.businessName = "Delta Nube Gastronomía";
    expect(markup(data, "Café Aurora")).toContain("Café Aurora");
  });
});
