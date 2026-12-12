import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import type { BootstrapDto } from "@gastronomy/contracts";
import { FirstSaleGuide } from "./first-sale-guide";
import { firstSalePlan } from "./first-sale-plan";

function bootstrap(overrides: Record<string, unknown> = {}) {
  return {
    settings: {
      businessName: "La Esquina",
      modules: { diningRoom: true, takeaway: true, delivery: false },
    },
    categories: [{ id: "cat", active: true }],
    products: [{ id: "prod", categoryId: "cat", active: true, prices: [{ priceListCode: "TAKEAWAY", amountMinor: 1000 }] }],
    currentUser: { permissions: ["*"] },
    tables: [{ id: "table", active: true }],
    paymentMethods: [{ name: "Efectivo", active: true }, { name: "Crédito", active: false }],
    cashSession: { id: "cash", status: "OPEN" },
    orders: [],
    ...overrides,
  } as unknown as BootstrapDto;
}

function markup(data: BootstrapDto, businessName?: string | null) {
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(FirstSaleGuide, { data, businessName, scope: "qa" })));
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
    const html = markup(bootstrap({ orders: [{ id: "order/42", number: 42, type: "DELIVERY", lifecycleStatus: "CONFIRMED", operationalStatus: "PENDING", paymentStatus: "UNPAID", totalMinor: 1000, paidMinor: 0 }] }));
    expect(html).toContain("Cobrar el pedido #42");
    expect(html).toContain("no hace falta crear otro");
    expect(html).toContain("/pedidos?ver=order%2F42");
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
    expect(html).toContain("Nombre y modalidades");
  });

  it("prefers the configured POS business name over a different supplied name", () => {
    const html = markup(bootstrap({ settings: { businessName: "Nombre del POS", modules: { diningRoom: true, takeaway: true, delivery: false } } }), "Nombre de licencia");
    expect(html).toContain("Nombre del POS");
    expect(html).not.toContain("Nombre de licencia");
  });
  it("separates the suggested name from saved settings and allows keeping defaults without faking sales", () => {
    const data = bootstrap({ cashSession: null, products: [] });
    data.settings.businessName = "Delta Nube Gastronomía";
    const html = markup(data, "Café Aurora");
    expect(html).toContain("Confirmar nombre y modalidades");
    expect(html).toContain("Usar valores actuales");
    expect(html).toContain('aria-valuenow="0"');
    const accepted = firstSalePlan(data, true);
    expect(accepted.action.title).toBe("Cargar mi carta");
    expect(accepted.milestones.filter(step => step.done).map(step => step.id)).toEqual(["local"]);
    expect(data.settings.businessName).toBe("Delta Nube Gastronomía");
    data.settings.modules.diningRoom = data.settings.modules.takeaway = false;
    expect(firstSalePlan(data, true).action.title).toBe("Habilitar un canal de venta");
  });

  it("reflects live data, not clicks: an empty catalog, disabled category or closed shift regresses the right step", () => {
    const data = bootstrap();
    expect(markup(data)).toContain('aria-valuenow="3"');
    data.categories[0]!.active = false;
    expect(firstSalePlan(data, false).action.title).toBe("Cargar mi carta");
    expect(markup(data)).toContain('aria-valuenow="2"');
    data.categories[0]!.active = true;
    data.cashSession!.status = "CLOSED";
    expect(firstSalePlan(data, false).action.title).toBe("Abrir caja");
  });

  it("resumes a stored draft instead of prompting for a duplicate and prefers a confirmed open balance", () => {
    const draft = { id: "draft-1", number: 27, lifecycleStatus: "DRAFT", operationalStatus: "PENDING" };
    const payment = { id: "mesa-4", number: 28, lifecycleStatus: "CONFIRMED", type: "DINE_IN",
      operationalStatus: "PENDING", paymentStatus: "UNPAID", totalMinor: 2500, paidMinor: 0 };
    expect(firstSalePlan(bootstrap({ orders: [draft] }), false).action)
      .toMatchObject({ title: "Retomar el pedido #27", href: "/pedidos?ver=draft-1" });
    expect(firstSalePlan(bootstrap({ orders: [draft, payment] }), false).action)
      .toMatchObject({ title: "Cobrar el pedido #28", href: "/pedidos?ver=mesa-4" });
    expect(firstSalePlan(bootstrap({ orders: [payment], cashSession: null }), false).action.title).toBe("Abrir caja");
  });

  it("offers only applicable optional sections and already active methods without adding an editor", () => {
    const data = bootstrap();
    data.currentUser.permissions = ["settings.manage", "tables.manage"];
    const html = markup(data);
    expect(html).toContain("Mesas y sectores");
    expect(html).toContain("Modo Mozo");
    expect(html).not.toContain("Usuarios y permisos");
    expect(html).toContain("Efectivo");
    expect(html).not.toContain("Crédito");
    data.settings.modules.diningRoom = false;
    expect(markup(data)).not.toMatch(/Mesas y sectores|Modo Mozo/);
    data.currentUser.permissions = ["orders.create"];
    expect(markup(data)).toBe("");
  });

  it("avoids promising payment without any active method", () => {
    const data = bootstrap({ paymentMethods: [] });
    expect(markup(data)).toContain("No hay medios de pago activos");
    expect(firstSalePlan(data, false).action.href).toBeUndefined();
  });

  it("goes to the only priced counter mode or lets the user choose when both are ready", () => {
    const data = bootstrap();
    expect(firstSalePlan(data, false).action.href).toBe("/pedidos?nuevo=TAKEAWAY");
    data.settings.modules.delivery = true;
    const price = data.products[0]!.prices[0]!;
    price.priceListCode = "DELIVERY";
    expect(firstSalePlan(data, false).action.href).toBe("/pedidos?nuevo=DELIVERY");
    data.products[0]!.prices.push({ ...price, priceListCode: "TAKEAWAY" });
    expect(firstSalePlan(data, false).action.href).toBe("/pedidos");
  });

  it("uses the licensed business name for a new local that still has the factory label", () => {
    const data = bootstrap();
    data.settings.businessName = "Delta Nube Gastronomía";
    expect(markup(data, "Café Aurora")).toContain("Café Aurora");
  });
});
