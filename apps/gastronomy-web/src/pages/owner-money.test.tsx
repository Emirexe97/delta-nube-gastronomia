import { channelMarginLeader, channelMarginRows } from "../channel-margin";
import { describe, expect, it } from "vitest";
import type { FinanceReportDto } from "@gastronomy/contracts";
import { costCoverage, dueBuckets, recordedBreakEven } from "./owner-money";

const finance = (overrides: Partial<FinanceReportDto> = {}) =>
  ({
    dueAgenda: [
      {
        id: "old",
        dueOn: "2026-12-10",
        amountMinor: 100,
        paidAt: null,
        forecast: false,
      },
      {
        id: "today",
        dueOn: "2026-12-11",
        amountMinor: 200,
        paidAt: null,
        forecast: false,
      },
      {
        id: "week",
        dueOn: "2026-12-17",
        amountMinor: 300,
        paidAt: null,
        forecast: false,
      },
      {
        id: "later",
        dueOn: "2026-12-19",
        amountMinor: 400,
        paidAt: null,
        forecast: false,
      },
      {
        id: "paid",
        dueOn: "2026-12-11",
        amountMinor: 500,
        paidAt: "2026-12-11T10:00:00Z",
        forecast: false,
      },
      {
        id: "projected",
        dueOn: "2026-12-11",
        amountMinor: 600,
        paidAt: null,
        forecast: true,
      },
      {
        id: "cancelled",
        dueOn: "2026-12-11",
        amountMinor: 700,
        paidAt: null,
        forecast: false,
        cancelledAt: "2026-12-11T10:00:00Z",
      },
      {
        id: "today",
        dueOn: "2026-12-11",
        amountMinor: 200,
        paidAt: null,
        forecast: false,
      },
    ],
    salesMinor: 1000,
    unknownCostSalesMinor: 250,
    costedItems: 3,
    unknownCostItems: 1,
    ...overrides,
  }) as FinanceReportDto;

describe("owner money helpers", () => {
  it("estimates only when existing costs, margin and expenses are usable", () => {
    const complete = finance({
      salesMinor: 12500,
      grossProfitMinor: 5000,
      unknownCostItems: 0,
      unknownCostSalesMinor: 0,
      netExpensesMinor: 4000,
    });
    expect(recordedBreakEven(complete)).toBe(10000);
    expect(recordedBreakEven({ ...complete, unknownCostItems: 1 })).toBeNull();
    expect(recordedBreakEven({ ...complete, grossProfitMinor: -1 })).toBeNull();
    expect(recordedBreakEven({ ...complete, netExpensesMinor: 0 })).toBeNull();
  });
  it("separates overdue from due in the next seven calendar days, excluding paid and forecasts", () => {
    const due = dueBuckets(finance(), "2026-12-11");
    expect(due.overdue.map((row) => row.id)).toEqual(["old"]);
    expect(due.nextSevenDays.map((row) => row.id)).toEqual(["today", "week"]);
  });
  it("reports weighted sales coverage and item coverage independently", () => {
    expect(costCoverage(finance())).toEqual({
      salesPercent: 75,
      linePercent: 75,
      incomplete: true,
    });
    expect(costCoverage(finance({ unknownCostItems: 0 })).incomplete).toBe(
      true,
    );
  });
  it("does not invent coverage percentages without a denominator", () => {
    expect(
      costCoverage(
        finance({
          salesMinor: 0,
          costedItems: 0,
          unknownCostItems: 0,
          unknownCostSalesMinor: 0,
        }),
      ),
    ).toEqual({ salesPercent: null, linePercent: null, incomplete: false });
  });
  it("shows margin per channel only with complete costs and a sales base", () => {
    const rows = channelMarginRows(
      finance({
        unknownCostItems: 0,
        unknownCostSalesMinor: 0,
        unknownCostOrders: [],
        channelMargins: [
          {
            channel: "DINE_IN",
            salesMinor: 1000,
            cogsMinor: 400,
            deliveryCostsMinor: 0,
            grossMarginMinor: 600,
            orderCount: 3,
          },
          {
            channel: "TAKEAWAY",
            salesMinor: 800,
            cogsMinor: 400,
            deliveryCostsMinor: 0,
            grossMarginMinor: 400,
            orderCount: 2,
          },
        ],
      }),
    );
    expect(
      rows.map(({ name, marginPercent, marginPerOrder, marginAvailable }) => ({
        name,
        marginPercent,
        marginPerOrder,
        marginAvailable,
      })),
    ).toEqual([
      {
        name: "Salón",
        marginPercent: 60,
        marginPerOrder: 200,
        marginAvailable: true,
      },
      {
        name: "Retiro",
        marginPercent: 50,
        marginPerOrder: 200,
        marginAvailable: true,
      },
      {
        name: "Envío",
        marginPercent: null,
        marginPerOrder: null,
        marginAvailable: false,
      },
    ]);
    expect(channelMarginLeader(rows)?.name).toBe("Salón");
    const oneChannel = channelMarginRows(
      finance({
        unknownCostItems: 0,
        unknownCostSalesMinor: 0,
        unknownCostOrders: [],
        channelMargins: [
          {
            channel: "DINE_IN",
            salesMinor: 10,
            cogsMinor: 0,
            deliveryCostsMinor: 0,
            grossMarginMinor: 10,
            orderCount: 1,
          },
        ],
      }),
    );
    expect(channelMarginLeader(oneChannel)).toBeNull();
    const tiedChannels = channelMarginRows(
      finance({
        unknownCostItems: 0,
        unknownCostSalesMinor: 0,
        unknownCostOrders: [],
        channelMargins: [
          {
            channel: "DINE_IN",
            salesMinor: 10,
            cogsMinor: 0,
            deliveryCostsMinor: 0,
            grossMarginMinor: 10,
            orderCount: 1,
          },
          {
            channel: "TAKEAWAY",
            salesMinor: 10,
            cogsMinor: 0,
            deliveryCostsMinor: 0,
            grossMarginMinor: 10,
            orderCount: 1,
          },
        ],
      }),
    );
    expect(channelMarginLeader(tiedChannels)).toBeNull();
    expect(
      channelMarginRows(
        finance({
          unknownCostOrders: [
            {
              orderId: "x",
              orderNumber: 1,
              businessDate: "2026-12-11",
              unknownCostSalesMinor: 20,
              lineIds: [],
              productNames: [],
            },
          ],
        }),
      )[0]?.marginAvailable,
    ).toBe(false);
  });
});
