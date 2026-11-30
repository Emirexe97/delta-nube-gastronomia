import { localDateValue } from "../lib";

function isBusinessDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000"))
    return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function validReportPeriod(from: string, to: string) {
  return isBusinessDate(from) && isBusinessDate(to) && from <= to;
}

export function initialReportPeriod(
  from: string,
  to: string,
  now = new Date(),
) {
  if (validReportPeriod(from, to)) return { dateFrom: from, dateTo: to };
  const first = new Date(now);
  first.setDate(first.getDate() - 6);
  return { dateFrom: localDateValue(first), dateTo: localDateValue(now) };
}
