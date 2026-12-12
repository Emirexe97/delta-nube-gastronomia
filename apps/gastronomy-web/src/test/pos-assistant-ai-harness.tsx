import { createElement } from "react";
import { createRoot } from "react-dom/client";
import type {
  BootstrapDto,
  DetailedReportDto,
  PosAssistantAiInput,
  PosAssistantAiResult,
  ReportFilters,
} from "@gastronomy/contracts";
import { PosAssistantMenu } from "../components/pos-assistant-menu";

const permissions = new URLSearchParams(location.search).get("permissions");
const data = {
  currentUser: {
    id: "harness-cashier",
    roleCode: "CASHIER",
    permissions:
      permissions === "limited"
        ? []
        : permissions === "finance"
          ? ["reports.view", "finance.view"]
          : ["reports.view"],
  },
  cashSession: {
    id: "harness-session",
    status: "OPEN",
    businessDate: "2026-11-07",
  },
  orders: [],
  settings: { modules: { diningRoom: true } },
} as unknown as BootstrapDto;

const localReport = {
  salesTotalMinor: 12_345_600,
  orderCount: 3,
  averageTicketMinor: 4_115_200,
  byPaymentMethod: [],
  byProduct: [],
  cash: { sessions: [] },
} as unknown as DetailedReportDto;

type Harness = {
  aiCalls: PosAssistantAiInput[];
  reportCalls: ReportFilters[];
  financeReportCalls: Array<{ from: string; to: string }>;
  ownerPaceCalls: Array<{ now: string }>;
  diningPerformanceCalls: Array<{ from: string; to: string }>;
  ownerExceptionsCalls: Array<{ dateFrom: string; dateTo: string }>;
  queue: PosAssistantAiResult[];
  enqueue(...responses: PosAssistantAiResult[]): void;
};
const harness: Harness = {
  aiCalls: [],
  reportCalls: [],
  financeReportCalls: [],
  ownerPaceCalls: [],
  diningPerformanceCalls: [],
  ownerExceptionsCalls: [],
  queue: [],
  enqueue(...responses) {
    this.queue.push(...responses);
  },
};
Object.defineProperty(window, "__posAssistantHarness", {
  configurable: false,
  value: harness,
});

window.gastronomy = {
  askPosAssistantAi: async (input: PosAssistantAiInput) => {
    harness.aiCalls.push(input);
    return harness.queue.shift() ?? { ok: false, code: "unavailable" };
  },
  getDetailedReport: async (filters: ReportFilters) => {
    harness.reportCalls.push(filters);
    return localReport;
  },
  getCashSessionReport: async () => {
    throw new Error("Unexpected cash report call in this harness");
  },
  getFinanceReport: async (filters: {
    from: string;
    to: string;
    readOnly?: true;
  }) => {
    harness.financeReportCalls.push(filters);
    return {
      from: filters.from,
      to: filters.to,
      grossProfitMinor: 42_000,
      salesMinor: 100_000,
      channelMargins: [
        {
          channel: "DINE_IN",
          salesMinor: 60_000,
          grossMarginMinor: 30_000,
          orderCount: 2,
        },
        {
          channel: "TAKEAWAY",
          salesMinor: 40_000,
          grossMarginMinor: 12_000,
          orderCount: 1,
        },
      ],
      unknownCostItems: 0,
      unknownCostSalesMinor: 0,
    };
  },
  getOwnerPace: async (input: { now: string }) => {
    harness.ownerPaceCalls.push(input);
    return {
      status: "ready",
      currentOrders: 12,
      comparisonOrders: 8,
      percent: 50,
      sampleSize: 4,
      sampleDates: [],
      explanation: "turnos comparables",
    };
  },
  getDiningPerformance: async (input: { from: string; to: string }) => {
    harness.diningPerformanceCalls.push(input);
    return {
      from: input.from,
      to: input.to,
      registeredGuests: 9,
      completedServices: 1,
      spendPerGuestMinor: 2_000,
      medianDurationMinutes: 45,
      coverage: { totalCompleted: 1, withKnownGuests: 1, withEligibleSpend: 1 },
    };
  },
  getOwnerExceptions: async (input: { dateFrom: string; dateTo: string }) => {
    harness.ownerExceptionsCalls.push(input);
    const group = { count: 1, amountMinor: 1_000, items: [] };
    return {
      dateFrom: input.dateFrom,
      dateTo: input.dateTo,
      discounts: group,
      refunds: group,
      voids: group,
    };
  },
} as unknown as typeof window.gastronomy;

createRoot(document.getElementById("root")!).render(
  createElement(PosAssistantMenu, { data }),
);
