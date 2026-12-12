import type Database from "better-sqlite3-multiple-ciphers";
import {
  ownerPaceHasCoverage,
  ownerPaceWindow,
  priorOwnerPaceDates,
  summarizeOwnerPace,
  type OwnerPaceDto,
  type OwnerPaceInput,
  type OwnerPaceInterval,
} from "@gastronomy/contracts";

type Db = InstanceType<typeof Database>;
type Row = Record<string, unknown>;

/** Count confirmed order creation (including partial payments), never payment events. */
export function readOwnerPace(db: Db, input: OwnerPaceInput): OwnerPaceDto {
  const nowMs = Date.parse(input.now);
  if (!Number.isFinite(nowMs))
    throw new Error("La fecha de consulta no es válida.");
  const current = db
    .prepare(
      `SELECT id,business_date,opened_at FROM cash_sessions WHERE status='OPEN' ORDER BY opened_at DESC LIMIT 1`,
    )
    .get() as Row | undefined;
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
  const businessDate = String(current.business_date);
  const activeSession = current;
  const anchorOpenedAt = String(activeSession.opened_at);
  let currentOrders = 0;
  const activeStart = Date.parse(anchorOpenedAt);
  const activeEnd = Math.min(
    nowMs,
    activeSession.closed_at
      ? Date.parse(String(activeSession.closed_at))
      : nowMs,
  );
  if (activeEnd > activeStart)
    currentOrders = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) count FROM orders WHERE cash_session_created_id=? AND lifecycle_status='CONFIRMED' AND operational_status<>'CANCELLED' AND created_at>=? AND created_at<=?`,
          )
          .get(
            activeSession.id,
            new Date(activeStart).toISOString(),
            new Date(activeEnd).toISOString(),
          ) as Row
      ).count,
    );
  const samples: Array<{ date: string; orders: number }> = [];
  for (const date of priorOwnerPaceDates(businessDate)) {
    const window = ownerPaceWindow(
      anchorOpenedAt,
      input.now,
      date,
      businessDate,
    );
    if (!window) continue;
    const sessions = db
      .prepare(
        `SELECT id,opened_at,closed_at FROM cash_sessions WHERE business_date=? ORDER BY opened_at`,
      )
      .all(date) as Row[];
    if (!sessions.length) continue;
    const intervals = sessions.map((session) => ({
      start: Date.parse(String(session.opened_at)),
      end: session.closed_at ? Date.parse(String(session.closed_at)) : nowMs,
    }));
    if (!ownerPaceHasCoverage(intervals, window)) continue;
    let orders = 0;
    for (let index = 0; index < sessions.length; index++) {
      const session = sessions[index]!;
      const interval: OwnerPaceInterval = intervals[index]!;
      const start = Math.max(window.start, interval.start);
      const end = Math.min(window.end, interval.end);
      if (end <= start) continue;
      orders += Number(
        (
          db
            .prepare(
              `SELECT COUNT(*) count FROM orders WHERE cash_session_created_id=? AND lifecycle_status='CONFIRMED' AND operational_status<>'CANCELLED' AND created_at>=? AND created_at<=?`,
            )
            .get(
              session.id,
              new Date(start).toISOString(),
              new Date(end).toISOString(),
            ) as Row
        ).count,
      );
    }
    samples.push({ date, orders });
  }
  return summarizeOwnerPace({
    businessDate,
    now: input.now,
    currentOrders,
    samples,
  });
}
