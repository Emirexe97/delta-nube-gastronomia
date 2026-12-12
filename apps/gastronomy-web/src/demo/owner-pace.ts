import type {
  BootstrapDto,
  CashSessionDto,
  OwnerPaceDto,
  OwnerPaceInput,
  OrderDto,
} from "@gastronomy/contracts";
import {
  ownerPaceHasCoverage,
  ownerPaceWindow,
  priorOwnerPaceDates,
  summarizeOwnerPace,
} from "@gastronomy/contracts";

export interface DemoOwnerPaceState {
  data: BootstrapDto;
  historicalSessions: CashSessionDto[];
}

/** Demo counterpart over its complete persisted state, not a payment report. */
export function buildDemoOwnerPace(
  state: DemoOwnerPaceState,
  input: OwnerPaceInput,
): OwnerPaceDto {
  const now = Date.parse(input.now);
  if (!Number.isFinite(now))
    throw new Error("La fecha de consulta no es válida.");
  const sessions = [
    ...state.historicalSessions,
    ...(state.data.cashSession ? [state.data.cashSession] : []),
  ];
  const current = state.data.cashSession;
  if (!current)
    return {
      status: "no-open-session",
      businessDate: null,
      currentOrders: 0,
      comparisonOrders: null,
      difference: null,
      percent: null,
      sampleSize: 0,
      sampleDates: [],
      cutoffAt: null,
      explanation: "Abrí una caja para comparar el ritmo de este turno.",
    };
  const activeSession = current;
  const anchor = activeSession.openedAt;
  const orderIsCounted = (order: OrderDto) =>
    order.lifecycleStatus === "CONFIRMED" &&
    order.operationalStatus !== "CANCELLED";
  const bySession = new Map<string, OrderDto[]>();
  for (const order of state.data.orders) {
    const rows = bySession.get(order.cashSessionCreatedId) ?? [];
    rows.push(order);
    bySession.set(order.cashSessionCreatedId, rows);
  }
  const count = (session: CashSessionDto, start: number, end: number) =>
    (bySession.get(session.id) ?? []).filter((order) => {
      const created = Date.parse(order.createdAt);
      return orderIsCounted(order) && created >= start && created <= end;
    }).length;
  const activeStart = Date.parse(activeSession.openedAt);
  const activeEnd = Math.min(
    now,
    activeSession.closedAt ? Date.parse(activeSession.closedAt) : now,
  );
  const currentOrders =
    activeEnd <= activeStart ? 0 : count(activeSession, activeStart, activeEnd);
  const samples = [] as Array<{ date: string; orders: number }>;
  for (const date of priorOwnerPaceDates(current.businessDate)) {
    const window = ownerPaceWindow(
      anchor,
      input.now,
      date,
      current.businessDate,
    );
    if (!window) continue;
    const daySessions = sessions
      .filter((session) => session.businessDate === date)
      .sort((a, b) => a.openedAt.localeCompare(b.openedAt));
    if (!daySessions.length) continue;
    const intervals = daySessions.map((session) => ({
      start: Date.parse(session.openedAt),
      end: session.closedAt ? Date.parse(session.closedAt) : now,
    }));
    if (!ownerPaceHasCoverage(intervals, window)) continue;
    let orders = 0;
    for (let index = 0; index < daySessions.length; index++) {
      const session = daySessions[index]!;
      const interval = intervals[index]!;
      orders += count(
        session,
        Math.max(window.start, interval.start),
        Math.min(window.end, interval.end),
      );
    }
    samples.push({ date, orders });
  }
  return summarizeOwnerPace({
    businessDate: current.businessDate,
    now: input.now,
    currentOrders,
    samples,
  });
}
