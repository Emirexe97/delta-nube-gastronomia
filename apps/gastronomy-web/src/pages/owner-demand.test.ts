import { describe, expect, it } from "vitest";
import type { DetailedReportDto } from "@gastronomy/contracts";
import { priorComparableDays, summarizeDemand } from "./owner-demand";

const dayReport = (overrides: Partial<DetailedReportDto> = {}) =>
  ({
    filters: { dateFrom: "2026-12-01", dateTo: "2026-12-01" },
    salesTotalMinor: 10000,
    orderCount: 4,
    byType: [{ type: "DINE_IN", amountMinor: 10000, orderCount: 4 }],
    byPaymentMethod: [],
    byProduct: [{ name: "Empanadas", quantity: 5.5, amountMinor: 5000 }],
    byCategory: [],
    byHour: [{ hour: 19, orderCount: 3, amountMinor: 8000 }],
    byWaiter: [],
    cash: {
      openingMinor: 0,
      incomeMinor: 0,
      expenseMinor: 0,
      withdrawalMinor: 0,
      refundMinor: 0,
      differencesMinor: 0,
      sessions: [{ status: "CLOSED" }],
    },
    delivery: {
      orderCount: 0,
      feesMinor: 0,
      pendingDriverOwesMinor: 0,
      pendingBusinessOwesMinor: 0,
    },
    ...overrides,
  }) as DetailedReportDto;

describe("owner demand history", () => {
  it("returns exactly the four prior same weekdays", () => {
    expect(priorComparableDays("2026-12-11")).toEqual([
      "2026-12-04",
      "2026-11-27",
      "2026-11-20",
      "2026-11-13",
    ]);
    expect(priorComparableDays("bad-date")).toEqual([]);
  });
  it("requires three comparable recorded days and averages product quantity as-is", () => {
    expect(
      summarizeDemand([dayReport(), dayReport(), dayReport()]),
    ).toMatchObject({
      days: 3,
      avgSalesMinor: 10000,
      avgOrders: 4,
      products: [{ name: "Empanadas", averageQuantity: 5.5 }],
      topHour: { hour: 19, orders: 9 },
    });
    expect(summarizeDemand([dayReport(), dayReport()])).toBeNull();
    const blank = dayReport();
    blank.cash.sessions = [];
    expect(summarizeDemand([blank, blank, blank, blank])).toBeNull();
  });
  it("excludes reports without valid order/cash data", () => {
    expect(
      summarizeDemand([
        dayReport(),
        dayReport(),
        dayReport({ cash: undefined as never }),
      ]),
    ).toBeNull();
  });
});
