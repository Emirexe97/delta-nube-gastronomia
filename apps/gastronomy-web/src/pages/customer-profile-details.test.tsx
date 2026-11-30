import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CustomerDto, CustomerProfileDto } from "@gastronomy/contracts";
import { CustomerProfileDetails } from "./customer-profile-details";

const customer: CustomerDto = {
  id: "c1",
  name: "Ana",
  phone: "123",
  notes: "Dejar en puerta\nNo tocar timbre",
  preferences: "Sin cebolla\nAlergia a nueces",
  tags: [],
  preferredPaymentMethodCode: "CASH",
  active: true,
  mergedIntoCustomerId: null,
  updatedAt: "2026-01-01T00:00:00Z",
  addresses: [
    {
      id: "a1",
      label: "Casa",
      address: "Av. Siempre Viva 123",
      notes: "Portón azul\nPiso 2",
      deliveryFeeMinor: 0,
    },
  ],
};
const profile: CustomerProfileDto = {
  customer,
  accountCharges: [],
  accountReceipts: [],
  metrics: {
    orderCount: 3,
    totalSpentMinor: 0,
    averageTicketMinor: 0,
    outstandingMinor: 0,
    frequencyDays: null,
    lastOrderAt: null,
    usualPaymentMethodCode: null,
    usualPaymentMethodName: null,
  },
  topProducts: [
    { productId: "p1", name: "Empanada", quantity: 2, totalMinor: 0 },
  ],
  topAddresses: [
    {
      addressId: "other-id",
      address: "AV. SIEMPRE VIVA 123",
      orderCount: 2,
      lastUsedAt: "2026-01-01T00:00:00Z",
    },
    {
      addressId: null,
      address: "Calle antigua 9",
      orderCount: 1,
      lastUsedAt: "2026-01-01T00:00:00Z",
    },
  ],
  history: { items: [], total: 0, page: 1, pageSize: 10, pageCount: 0 },
};
const render = (
  overrides: Partial<Parameters<typeof CustomerProfileDetails>[0]> = {},
) =>
  renderToStaticMarkup(
    <CustomerProfileDetails
      customer={customer}
      profile={profile}
      preferredPaymentName="Efectivo"
      addressLabel={(label) => `Principal · ${label}`}
      {...overrides}
    />,
  );

describe("CustomerProfileDetails", () => {
  it("muestra los datos de direcciones guardadas e históricas, incluyendo costo cero y notas multilínea", () => {
    const html = render();
    expect(html).toContain("Principal · Casa");
    expect(html).toMatch(/\$\s*0/);
    expect(html).toContain("2 usos");
    expect(html).toContain("Portón azul");
    expect(html).toContain("No tocar timbre");
    expect(html).toContain("Calle antigua 9 · 1 pedido");
  });
  it("distingue ausencia de perfil de una respuesta con productos vacíos y mantiene estados vacíos", () => {
    const html = render({
      profile: null,
      customer: { ...customer, addresses: [], notes: null, preferences: null },
      preferredPaymentName: undefined,
    });
    expect(html).toContain("No tiene direcciones guardadas.");
    expect(html).toContain("—");
    expect(html).toContain("Sin preferencia");
    expect(html).not.toContain("Todavía no hay productos habituales.");
    expect(render({ profile: { ...profile, topProducts: [] } })).toContain(
      "Todavía no hay productos habituales.",
    );
    expect(html).toContain("Sin preferencias registradas");
    expect(html).not.toContain("$0,00");
  });
  it("no atribuye cero usos cuando el listado de direcciones más usadas está completo", () => {
    const topAddresses = Array.from({ length: 8 }, (_, i) => ({
      addressId: `b${i}`,
      address: `Otra calle ${i}`,
      orderCount: 3,
      lastUsedAt: "2026-01-01T00:00:00Z",
    }));
    const html = render({ profile: { ...profile, topAddresses } });
    expect(html).toContain("Fuera de las más usadas");
    expect(html).not.toContain("Sin uso");
  });
});
