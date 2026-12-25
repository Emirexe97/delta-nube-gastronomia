import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ShiftOrderAuditDto } from "@gastronomy/contracts";
import { createDemoApi } from "../demo/demo-api";
import { formatMoney } from "../lib";
import { ShiftAuditDetail } from "./shift-audit-detail";

async function sample(): Promise<ShiftOrderAuditDto> {
  const storage = new Map<string, string>();
  const api = createDemoApi({
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  });
  const order = await api.createOrder({
    type: "DELIVERY",
    customerName: "Cliente al cierre",
    customerPhone: "1155001234",
    deliveryAddress: "Av. del Parque 120",
    deliveryFeeMinor: 150000,
  });
  return api.getShiftOrderAudit({
    cashSessionId: order.cashSessionCreatedId,
    orderId: order.id,
  });
}
const render = (data: ShiftOrderAuditDto) =>
  renderToStaticMarkup(<ShiftAuditDetail data={data} />);

describe("ficha de auditoría", () => {
  it("no lleva al cierre una entrega o devolución futura ni los datos actuales del cliente", async () => {
    const data = await sample();
    data.session.status = "CLOSED";
    data.session.closedAt = "2026-05-01T03:00:00Z";
    data.orderAtClose = {
      ...data.order,
      operationalStatus: "OUT_FOR_DELIVERY",
      driverName: "Chofer original",
      createdAt: "2026-05-01T02:45:00Z",
      deliveryAddressNotesSnapshot: "Portón azul",
    };
    data.order.customerNameSnapshot = "Cliente nuevo";
    data.order.driverName = "Otro chofer";
    data.events = [
      {
        id: "later",
        orderId: data.order.id,
        orderNumber: data.order.number,
        operator: "Ana",
        cashSessionId: "next",
        sessionNumber: 12,
        occurredAt: "2026-05-01T03:15:00Z",
        status: "DELIVERED",
        label: "Entrega posterior",
        method: null,
        amountMinor: null,
        cashEffectMinor: null,
        reason: null,
      },
      {
        id: "refund",
        orderId: data.order.id,
        orderNumber: data.order.number,
        operator: "Ana",
        cashSessionId: "next",
        sessionNumber: 12,
        occurredAt: "2026-05-01T03:16:00Z",
        incident: "refund",
        label: "Devolución",
        method: "Efectivo",
        amountMinor: -100,
        cashEffectMinor: -100,
        reason: "Cambio",
      },
    ];
    const html = render(data);
    expect(html).toContain("Cliente al cierre");
    expect(html).toContain("Chofer original");
    expect(html).toContain("Portón azul");
    expect(html).not.toMatch(
      /Cliente nuevo|Otro chofer|30 min|Incidencias y pendientes|Repartidor al entregar/,
    );
    expect(html).toContain("Actividad en otros turnos");
    expect(html).toContain("Entrega posterior");
  });

  it("informa quién debe a quién y resta lo ya rendido", async () => {
    const data = await sample();
    data.context = {
      settlement: {
        status: "PENDING",
        direction: "DRIVER_OWES_BUSINESS",
        amountDueMinor: 350000,
        settledAmountMinor: 50000,
      },
    };
    let html = render(data);
    expect(html).toContain("El repartidor debe al local");
    expect(html).toContain(formatMoney(300000));
    data.context.settlement!.direction = "BUSINESS_OWES_DRIVER";
    html = render(data);
    expect(html).toContain("El local debe al repartidor");
    expect(html).not.toContain("El repartidor debe al local");
  });

  it("un cierre antiguo sin saldo de cuenta conocido no se presenta como saldado", async () => {
    const data = await sample();
    data.session.status = "CLOSED";
    data.orderAtClose = { ...data.order, type: "TAKEAWAY" };
    data.context = {
      account: { chargedMinor: 123400, outstandingMinor: null },
    };
    const html = render(data);
    expect(html).toContain("Cuenta corriente:");
    expect(html).toContain("No registrado");
    expect(html).not.toContain("Dirección");
    expect(html).toContain("Horario pactado");
  });
});
