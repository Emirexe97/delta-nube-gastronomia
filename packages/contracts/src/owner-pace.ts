/** Actual observation time; callers may cache one snapshot per minute. */
export interface OwnerPaceInput {
  now: string;
}

export interface OwnerPaceDto {
  status: "ready" | "insufficient-history" | "no-open-session";
  businessDate: string | null;
  currentOrders: number;
  comparisonOrders: number | null;
  difference: number | null;
  percent: number | null;
  sampleSize: number;
  sampleDates: string[];
  cutoffAt: string | null;
  explanation: string;
}

export interface OwnerPaceInterval {
  start: number;
  end: number;
}
export interface OwnerPaceSample {
  date: string;
  orders: number;
}

/** Prior four business dates with the same weekday (businessDate is venue-local). */
export function priorOwnerPaceDates(businessDate: string): string[] {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(businessDate) ||
    !Number.isFinite(Date.parse(`${businessDate}T12:00:00Z`))
  )
    return [];
  const reference = new Date(`${businessDate}T12:00:00Z`);
  const dates: string[] = [];
  for (let week = 1; week <= 4; week++)
    dates.push(
      new Date(reference.getTime() - week * 7 * 86_400_000)
        .toISOString()
        .slice(0, 10),
    );
  return dates;
}

/** Creates a matching venue-local window from a session anchor through the same elapsed cutoff. */
export function ownerPaceWindow(
  anchorOpenedAt: string,
  now: string,
  referenceBusinessDate: string,
  anchorBusinessDate: string,
): OwnerPaceInterval | null {
  const nowMs = Date.parse(now);
  const anchorMs = Date.parse(anchorOpenedAt);
  const [year, month, day] = referenceBusinessDate.split("-").map(Number);
  if (
    !Number.isFinite(nowMs) ||
    !Number.isFinite(anchorMs) ||
    !year ||
    !month ||
    !day
  )
    return null;
  const anchor = new Date(anchorMs);
  const [anchorYear, anchorMonth, anchorDay] = anchorBusinessDate
    .split("-")
    .map(Number);
  if (!anchorYear || !anchorMonth || !anchorDay) return null;
  const businessMidnight = new Date(anchorYear, anchorMonth - 1, anchorDay);
  const anchorMidnight = new Date(
    anchor.getFullYear(),
    anchor.getMonth(),
    anchor.getDate(),
  );
  const calendarOffsetDays = Math.round(
    (anchorMidnight.getTime() - businessMidnight.getTime()) / 86_400_000,
  );
  const start = new Date(
    year,
    month - 1,
    day + calendarOffsetDays,
    anchor.getHours(),
    anchor.getMinutes(),
    anchor.getSeconds(),
    anchor.getMilliseconds(),
  ).getTime();
  return nowMs <= anchorMs ? null : { start, end: start + nowMs - anchorMs };
}

/** Session intervals must continuously cover the full matching window. */
export function ownerPaceHasCoverage(
  sessions: OwnerPaceInterval[],
  window: OwnerPaceInterval,
): boolean {
  let coveredUntil = window.start;
  for (const session of [...sessions].sort((a, b) => a.start - b.start)) {
    if (session.start > coveredUntil || session.end <= coveredUntil) continue;
    coveredUntil = session.end;
    if (coveredUntil >= window.end) return true;
  }
  return coveredUntil >= window.end;
}

/** Shared final threshold/average and copy for the native reader and demo projection. */
export function summarizeOwnerPace(input: {
  businessDate: string;
  now: string;
  currentOrders: number;
  samples: OwnerPaceSample[];
}): OwnerPaceDto {
  const samples = input.samples.slice(0, 4);
  const sampleSize = samples.length;
  const comparisonOrders =
    sampleSize >= 3
      ? samples.reduce((sum, sample) => sum + sample.orders, 0) / sampleSize
      : null;
  const difference =
    comparisonOrders === null ? null : input.currentOrders - comparisonOrders;
  const percent =
    comparisonOrders === null || comparisonOrders === 0
      ? null
      : Math.round((difference! / comparisonOrders) * 100);
  const cutoffAt = new Date(Date.parse(input.now)).toISOString();
  const time = new Date(cutoffAt).toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const explanation =
    comparisonOrders === null
      ? `Muestra insuficiente: se requieren 3 jornadas con caja comparable; hay ${sampleSize}. Se cuentan pedidos confirmados creados, incluso parcialmente pagados; se excluyen borradores y cancelados.`
      : `Pedidos confirmados creados hasta ${time} vs. promedio de ${sampleSize} jornadas ${samples.map((sample) => sample.date).join(", ")}. Incluye pagos parciales; excluye borradores y cancelados. No cuenta cobros.`;
  return {
    status: comparisonOrders === null ? "insufficient-history" : "ready",
    businessDate: input.businessDate,
    currentOrders: input.currentOrders,
    comparisonOrders,
    difference,
    percent,
    sampleSize,
    sampleDates: samples.map((sample) => sample.date),
    cutoffAt,
    explanation,
  };
}
