import type { OrderDto } from "@gastronomy/contracts";

export type DispatchFilter =
  "ALL" | "TAKEAWAY" | "DELIVERY" | "PENDING" | "PAID" | "OVERDUE" | "READY";

const priority = {
  READY: 0,
  OUT_FOR_DELIVERY: 1,
  IN_PREPARATION: 2,
  PENDING: 3,
  DELIVERED: 4,
  CANCELLED: 5,
} as const;

/** Rebuild the searchable, ordered index only when the store supplies new orders. */
export function dispatchIndex(orders: OrderDto[]) {
  return orders
    .filter((order) => order.type !== "DINE_IN" && order.lifecycleStatus !== "DRAFT")
    .map((order) => ({
      order,
      terminal:
        order.operationalStatus === "DELIVERED" ||
        order.operationalStatus === "CANCELLED",
      promised: order.promisedAt ? Date.parse(order.promisedAt) : Infinity,
      created: Date.parse(order.createdAt),
      text: [
        order.number,
        order.customerNameSnapshot,
        order.customerPhoneSnapshot,
        order.deliveryAddressSnapshot,
      ]
        .join(" ")
        .toLocaleLowerCase("es-AR"),
    }))
    .sort(
      (a, b) =>
        Number(a.terminal) - Number(b.terminal) ||
        (!a.terminal && !b.terminal
          ? priority[a.order.operationalStatus] -
              priority[b.order.operationalStatus] || a.promised - b.promised
          : 0) ||
        b.created - a.created ||
        b.order.number - a.order.number,
    );
}

export function dispatchResults(
  index: ReturnType<typeof dispatchIndex>,
  filter: DispatchFilter,
  search: string,
  now: number,
) {
  const open: OrderDto[] = [],
    history: OrderDto[] = [];
  const counts = {
    open: 0,
    takeaway: 0,
    delivery: 0,
    match: 0,
    overdue: 0,
    ready: 0,
  };
  const needle = search.trim().toLocaleLowerCase("es-AR");
  for (const { order, terminal, promised, text } of index) {
    if (!terminal) {
      counts.open++;
      if (order.type === "DELIVERY") counts.delivery++;
      else counts.takeaway++;
    }
    if (!text.includes(needle)) continue;
    const late = !terminal && promised <= now;
    const ready =
      order.operationalStatus === "READY" ||
      order.operationalStatus === "OUT_FOR_DELIVERY";
    if (!terminal) counts.match++;
    if (late) counts.overdue++;
    if (ready) counts.ready++;
    const matches =
      filter === "ALL" ||
      filter === order.type ||
      (filter === "PENDING" && !terminal) ||
      (filter === "PAID" && order.paymentStatus === "PAID") ||
      (filter === "OVERDUE" && late) ||
      (filter === "READY" && ready);
    if (matches) (terminal ? history : open).push(order);
  }
  return { open, history, counts };
}
