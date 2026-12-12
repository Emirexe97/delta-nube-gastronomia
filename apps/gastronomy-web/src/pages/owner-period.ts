import type { ReportFilters } from "@gastronomy/contracts";
import { localDateValue } from "../lib";

export type OwnerPeriod = "day" | "week" | "month";
export function shiftDay(day: string, n: number) {
  const date = new Date(day + "T12:00:00");
  date.setDate(date.getDate() + n);
  return localDateValue(date);
}
export function rangeFor(day: string, period: OwnerPeriod): ReportFilters {
  return {
    dateFrom:
      period === "day"
        ? day
        : period === "week"
          ? shiftDay(day, -6)
          : day.slice(0, 8) + "01",
    dateTo: day,
  };
}

// Do not compare an unfinished shift with a full day or infer collection time
// from the hour a ticket was opened. Use only complete commercial dates.
export function comparisonRanges(
  day: string,
  period: OwnerPeriod,
): [ReportFilters, ReportFilters] {
  if (period === "day")
    return [
      rangeFor(shiftDay(day, -1), "day"),
      rangeFor(shiftDay(day, -8), "day"),
    ];
  if (period === "week")
    return [
      rangeFor(shiftDay(day, -1), "week"),
      rangeFor(shiftDay(day, -8), "week"),
    ];
  const end = shiftDay(day, -1);
  const start = rangeFor(end, "month").dateFrom;
  const previousEnd = shiftDay(start, -1);
  const previousStart = rangeFor(previousEnd, "month").dateFrom;
  const days = Math.min(Number(end.slice(-2)), Number(previousEnd.slice(-2)));
  return [
    { dateFrom: start, dateTo: shiftDay(start, days - 1) },
    { dateFrom: previousStart, dateTo: shiftDay(previousStart, days - 1) },
  ];
}
export function deltaPercent(current: number, previous: number) {
  if (previous <= 0) return "Sin base anterior";
  const change = (current - previous) / previous;
  return new Intl.NumberFormat("es-AR", {
    style: "percent",
    signDisplay: "exceptZero",
    maximumFractionDigits: 1,
  }).format(change);
}
export function rangeLabel({ dateFrom, dateTo }: ReportFilters) {
  const label = (date: string) => date.split("-").reverse().join("/");
  return dateFrom === dateTo
    ? label(dateTo)
    : label(dateFrom) + " – " + label(dateTo);
}
export const reportsLink = (range: ReportFilters) =>
  "/informes?desde=" + range.dateFrom + "&hasta=" + range.dateTo;
