import { describe, expect, it } from "vitest";
import type { OrderDto } from "@gastronomy/contracts";
import { buildShiftSummary } from "./shift-summary";

const order = (
  number: number,
  overrides: Partial<OrderDto> = {},
): OrderDto => ({
  id: `order-${number}`,
  number,
  type: "TAKEAWAY",
  operationalStatus: "PENDING",
  paymentStatus: "UNPAID",
  lifecycleStatus: "CONFIRMED",
  cashSessionCreatedId: "s",
  cashSessionPaidId: null,
  tableId: null,
  tableNumber: null,
  customerId: null,
  customerNameSnapshot: null,
  customerPhoneSnapshot: null,
  deliveryAddressSnapshot: null,
  deliveryAddressNotesSnapshot: null,
  deliveryFeeMinor: 0,
  promisedAt: null,
  scheduled: false,
  waiterUserId: null,
  waiterName: null,
  driverUserId: null,
  driverName: null,
  collectedByDriver: false,
  notes: null,
  subtotalMinor: 1000,
  discountMinor: 0,
  depositMinor: 0,
  totalMinor: 1000,
  paidMinor: 0,
  printedAt: null,
  printCount: 0,
  createdAt: "2026-01-01T10:00:00Z",
  updatedAt: "2026-01-01T10:00:00Z",
  items: [],
  payments: [],
  ...overrides,
});

describe("buildShiftSummary", () => {
  it("prioritizes overdue then ready then remaining; only READY is ready", () => {
    const overdueReady = order(1, {
      operationalStatus: "READY",
      promisedAt: "2026-01-01T09:59:00Z",
    });
    const overdue = order(2, { promisedAt: "2026-01-01T09:59:00Z" });
    const ready = order(3, { operationalStatus: "READY" });
    const inDelivery = order(4, { operationalStatus: "OUT_FOR_DELIVERY" });
    const result = buildShiftSummary(
      [ready, inDelivery, overdueReady, overdue],
      Date.parse("2026-01-01T10:00:00Z"),
    );
    expect(result.dispatch.map((entry) => entry.order.number)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(result.dispatch[0]).toMatchObject({ lateMinutes: 1, ready: true });
    expect(result.dispatch[1]).toMatchObject({ lateMinutes: 1, ready: false });
    expect(result.dispatch[3]?.ready).toBe(false);
  });

  it("treats no schedule as last, future deadlines as not late, and excludes terminal orders", () => {
    const noTime = order(1);
    const future = order(2, { promisedAt: "2026-01-01T10:05:00Z" });
    const delivered = order(3, {
      operationalStatus: "DELIVERED",
      promisedAt: "2026-01-01T09:00:00Z",
    });
    const cancelled = order(4, { operationalStatus: "CANCELLED" });
    const result = buildShiftSummary(
      [noTime, delivered, future, cancelled],
      Date.parse("2026-01-01T10:00:00Z"),
    );
    expect(result.dispatch.map(({ order: o }) => o.number)).toEqual([2, 1]);
    expect(result.dispatch.map(({ lateMinutes }) => lateMinutes)).toEqual([
      null,
      null,
    ]);
  });

  it("sorts ties by oldest creation, then order number, and preserves exact ties stably", () => {
    const tied = order(7, { id: "first" });
    const same = order(7, { id: "second" });
    const recent = order(1, { createdAt: "2026-01-01T10:01:00Z" });
    const olderHigherNumber = order(9);
    const result = buildShiftSummary(
      [recent, same, olderHigherNumber, tied],
      Date.parse("2026-01-01T10:00:00Z"),
    );
    expect(result.dispatch.map(({ order: o }) => o.id)).toEqual([
      "second",
      "first",
      "order-9",
      "order-1",
    ]);
  });

  it("returns live tables with actual positive balances only", () => {
    const partial = order(1, {
      type: "DINE_IN",
      tableNumber: 1,
      totalMinor: 2500,
      paidMinor: 1000,
    });
    const zero = order(2, {
      type: "DINE_IN",
      totalMinor: 1000,
      paidMinor: 1000,
    });
    const cancelled = order(3, {
      type: "DINE_IN",
      operationalStatus: "CANCELLED",
      totalMinor: 5000,
    });
    const emptyDraft = order(4, {
      type: "DINE_IN",
      lifecycleStatus: "DRAFT",
      totalMinor: 0,
      paidMinor: 0,
    });
    const dispatchOrder = order(5);
    const input = [partial, zero, cancelled, emptyDraft, dispatchOrder];
    const result = buildShiftSummary(input, Date.now());
    expect(result.tables).toEqual([{ order: partial, balanceMinor: 1500 }]);
    expect(result.dispatch.map(({ order: o }) => o.number)).toEqual([5]);
    expect(input).toEqual([
      partial,
      zero,
      cancelled,
      emptyDraft,
      dispatchOrder,
    ]);
  });

  it("uses the supplied clock deterministically", () => {
    const item = order(1, { promisedAt: "2026-01-01T10:00:00Z" });
    expect(
      buildShiftSummary([item], Date.parse("2026-01-01T10:00:00Z")).dispatch[0]
        ?.lateMinutes,
    ).toBeNull();
    expect(
      buildShiftSummary([item], Date.parse("2026-01-01T10:00:30Z")).dispatch[0]
        ?.lateMinutes,
    ).toBe(1);
  });
});
