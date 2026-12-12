import {
  summarizeDiningPerformance,
  type CashSessionDto,
  type DiningPerformanceInput,
  type DiningServiceFact,
  type OrderDto,
} from "@gastronomy/contracts";

// A party retains its identity when transferred. A reopen creates another
// measured interval; time with the table released is not part of its stay.
type Visit = {
  day: string;
  spans: { openedAt: string; releasedAt: string | null }[];
};
export type DemoDiningVisits = Record<string, Visit>;
export function beginDemoDining(
  visits: DemoDiningVisits,
  order: OrderDto,
  day: string,
  at: string,
) {
  if (order.type === "DINE_IN" && !visits[order.id])
    visits[order.id] = { day, spans: [{ openedAt: at, releasedAt: null }] };
}
export function trackDemoRelease(
  visits: DemoDiningVisits | undefined,
  orderId: string,
  active: boolean,
  at: string,
) {
  const spans = visits?.[orderId]?.spans;
  const last = spans?.at(-1);
  if (!spans || !last) return;
  if (active && last.releasedAt) spans.push({ openedAt: at, releasedAt: null });
  else if (!active && !last.releasedAt) last.releasedAt = at;
}
export function buildDemoDiningPerformance(
  visits: DemoDiningVisits,
  orders: OrderDto[],
  sessions: CashSessionDto[],
  input: DiningPerformanceInput,
) {
  const byId = new Map(orders.map((o) => [o.id, o]));
  const facts: DiningServiceFact[] = [];
  for (const [id, visit] of Object.entries(visits)) {
    const order = byId.get(id);
    const abandoned = !order || order.operationalStatus === "CANCELLED";
    visit.spans.forEach(({ openedAt, releasedAt }, index) => {
      facts.push({
        groupId: id,
        businessDate: visit.day,
        openedAt,
        releasedAt,
        status: abandoned ? "ABANDONED" : !releasedAt ? "OPEN" : "COMPLETED",
        guests: order?.diningGuests ?? null,
        spendMinor:
          index === visit.spans.length - 1 &&
          order?.lifecycleStatus === "CONFIRMED" &&
          order.operationalStatus === "DELIVERED"
            ? Math.max(0, order.subtotalMinor - order.discountMinor)
            : null,
      });
    });
  }
  const result = summarizeDiningPerformance(input, facts);
  const days = new Map(sessions.map((s) => [s.id, s.businessDate]));
  result.legacyUnknownServices = orders.filter((o) => {
    const day = days.get(o.cashSessionCreatedId);
    return (
      o.type === "DINE_IN" &&
      !visits[o.id] &&
      o.operationalStatus === "DELIVERED" &&
      !!day &&
      day >= input.from &&
      day <= input.to
    );
  }).length;
  return result;
}
