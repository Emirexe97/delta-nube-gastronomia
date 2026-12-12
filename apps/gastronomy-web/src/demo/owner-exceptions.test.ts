import { describe, expect, it } from "vitest";
import type { OrderDto } from "@gastronomy/contracts";
import { buildDemoOwnerExceptions } from "./owner-exceptions";
import { createDemoBootstrap } from "./demo-data";
import { shiftDay } from "../pages/owner-period";

describe("demo owner exceptions", () => {
  it("uses real demo-state data, effective discount once, separates refunds/change and includes canceled uncollected nominal amounts", () => {
    const bootstrap = createDemoBootstrap();
    const businessDate = bootstrap.cashSession!.businessDate;
    const base = bootstrap.orders[0]!;
    const discounted: OrderDto = {
      ...base,
      id: "discount",
      number: 17,
      discountMinor: 100,
      totalMinor: Math.max(0, base.totalMinor - 100),
      operationalStatus: "DELIVERED",
      paymentStatus: "PAID",
    };
    const canceled: OrderDto = {
      ...base,
      id: "cancelled",
      number: 18,
      discountMinor: 0,
      totalMinor: 500,
      operationalStatus: "CANCELLED",
      paymentStatus: "UNPAID",
    };
    const state = {
      data: { ...bootstrap, orders: [discounted, canceled], cashSession: null },
      historicalSessions: [{ ...bootstrap.cashSession! }],
      audit: [
        {
          id: "discount-edit-old",
          timestamp: businessDate + "T10:00:00Z",
          businessDate,
          entityType: "ORDER",
          entityId: "discount",
          action: "DESCUENTO_APLICADO",
          reason: "Promo anterior",
        },
        {
          id: "discount-edit-new",
          timestamp: businessDate + "T11:00:00Z",
          businessDate,
          entityType: "ORDER",
          entityId: "discount",
          action: "DESCUENTO_APLICADO",
          reason: "Promo final",
        },
        {
          id: "cancel-event",
          timestamp: businessDate + "T13:00:00Z",
          businessDate,
          entityType: "ORDER",
          entityId: "cancelled",
          action: "PEDIDO_CANCELADO",
          reason: "Cliente desistió",
        },
      ],
      movements: [
        {
          id: "refund",
          sessionId: bootstrap.cashSession!.id,
          type: "REFUND",
          amountMinor: 200,
          orderId: "discount",
          reason: "Producto devuelto",
          createdAt: businessDate + "T14:00:00Z",
        },
        {
          id: "change",
          sessionId: bootstrap.cashSession!.id,
          type: "REFUND",
          amountMinor: 50,
          orderId: "discount",
          reason: "Vuelto cobro pedido #17",
          createdAt: businessDate + "T14:00:00Z",
        },
        {
          id: "sale-void",
          sessionId: bootstrap.cashSession!.id,
          type: "SALE_VOID",
          amountMinor: 500,
          orderId: "cancelled",
          reason: "Reapertura",
          createdAt: businessDate + "T14:00:00Z",
        },
      ],
    } as never;
    const report = buildDemoOwnerExceptions(state, {
      dateFrom: businessDate,
      dateTo: businessDate,
    });
    expect(report.discounts).toMatchObject({ count: 1, amountMinor: 100 });
    expect(report.discounts.items[0]?.reason).toBe("Promo final");
    expect(report.refunds).toMatchObject({ count: 1, amountMinor: 200 });
    expect(report.voids).toMatchObject({ count: 1, amountMinor: 500 });
    expect(report.voids.items[0]?.detail).toContain("no fue un cobro");
    expect(report.voids.amountMinor).not.toBe(1000);
    const next = shiftDay(businessDate, 1);
    expect(
      buildDemoOwnerExceptions(state, { dateFrom: next, dateTo: next }).voids
        .count,
    ).toBe(0);
  });
});
