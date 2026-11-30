import type { OrderDto } from "@gastronomy/contracts";

export interface ShiftSummary {
  dispatch: Array<{
    order: OrderDto;
    lateMinutes: number | null;
    ready: boolean;
  }>;
  tables: Array<{ order: OrderDto; balanceMinor: number }>;
}

const isTerminal = (order: OrderDto) =>
  order.operationalStatus === "DELIVERED" ||
  order.operationalStatus === "CANCELLED";

function finiteTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Build the cashier's shift snapshot without mutating the source order list. */
export function buildShiftSummary(
  orders: readonly OrderDto[],
  now: number,
): ShiftSummary {
  const dispatch = orders
    .filter((order) => order.type !== "DINE_IN" && !isTerminal(order))
    .map((order) => {
      const promised = finiteTime(order.promisedAt);
      const created = finiteTime(order.createdAt);
      const lateMinutes =
        promised !== null && promised < now
          ? Math.max(1, Math.floor((now - promised) / 60_000))
          : null;
      return {
        order,
        lateMinutes,
        ready: order.operationalStatus === "READY",
        promised,
        created,
        priority:
          lateMinutes !== null
            ? 0
            : order.operationalStatus === "READY"
              ? 1
              : 2,
      };
    })
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        (a.promised ?? Infinity) - (b.promised ?? Infinity) ||
        (a.created ?? Infinity) - (b.created ?? Infinity) ||
        a.order.number - b.order.number,
    )
    .map(({ order, lateMinutes, ready }) => ({ order, lateMinutes, ready }));

  const tables = orders
    .filter((order) => order.type === "DINE_IN" && !isTerminal(order))
    .map((order) => ({
      order,
      balanceMinor: order.totalMinor - order.paidMinor,
    }))
    .filter(({ balanceMinor }) => balanceMinor > 0);

  return { dispatch, tables };
}
