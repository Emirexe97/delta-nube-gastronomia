/** Shared by the POS and the orders service. No Node-only client imports here. */
export type WebTimeRange = { open: string; close: string };
export type WebWeeklyRange = WebTimeRange & { day: number };
export type WebDateException = { date: string; hours: WebTimeRange[] };
export interface WebSchedule {
  weeklyHours: WebWeeklyRange[];
  /** Replaces the entire local date, including any carry from the previous night. */
  dateExceptions?: WebDateException[];
}

export const MAX_DAILY_RANGES = 6;
export const MAX_DATE_EXCEPTIONS = 100;
const dayNames = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const dayMs = 86_400_000;

function validDate(date: string): boolean {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith("0000"))
    return false;
  const time = Date.parse(date + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}

function rangeError(hours: WebTimeRange[], label: string): string | null {
  if (hours.length > MAX_DAILY_RANGES)
    return label + ": el máximo es de " + MAX_DAILY_RANGES + " franjas.";
  let end = "";
  for (const h of hours) {
    if (
      !h ||
      typeof h.open !== "string" ||
      typeof h.close !== "string" ||
      !clock.test(h.open) ||
      !clock.test(h.close)
    )
      return label + ": completá apertura y cierre en formato de 24 horas.";
    if (h.open === h.close) return label + ": la apertura y el cierre deben ser diferentes.";
  }
  for (const h of [...hours].sort((a, b) => a.open.localeCompare(b.open))) {
    if (h.open < end) return label + ": las franjas se superponen.";
    end = h.close < h.open ? "24:00" : h.close;
  }
  return null;
}

export function validateWebSchedule(policy: WebSchedule): string | null {
  if (!Array.isArray(policy.weeklyHours) || policy.weeklyHours.length > 7 * MAX_DAILY_RANGES)
    return "Revisá la cantidad de franjas semanales.";
  const week = dayNames.map((): WebTimeRange[] => []);
  for (const h of policy.weeklyHours) {
    if (!h || !Number.isInteger(h.day) || h.day < 0 || h.day > 6)
      return "El día de la semana no es válido.";
    week[h.day]!.push(h);
  }
  for (const [day, hours] of week.entries()) {
    const error = rangeError(hours, dayNames[day]!);
    if (error) return error;
  }
  for (const [day, hours] of week.entries()) {
    const tomorrow = (day + 1) % 7;
    const following = week[tomorrow]!;
    // Legacy schedules allowed one overlapping range on adjacent days.
    // Adding a shift elsewhere in the week must not invalidate that pair.
    if (hours.length <= 1 && following.length <= 1) continue;
    const overnight = hours.find((h) => h.close < h.open);
    if (overnight && following.some((h) => h.open < overnight.close))
      return (
        "Se superponen el cierre del " +
        dayNames[day] +
        " y la apertura del " +
        dayNames[tomorrow] +
        "."
      );
  }
  if (policy.dateExceptions === undefined) return null;
  if (!Array.isArray(policy.dateExceptions) || policy.dateExceptions.length > MAX_DATE_EXCEPTIONS)
    return "Podés configurar hasta " + MAX_DATE_EXCEPTIONS + " excepciones.";
  const dates = new Set<string>();
  for (const entry of policy.dateExceptions) {
    if (!entry || !validDate(entry.date) || !Array.isArray(entry.hours))
      return "Completá una fecha válida para cada excepción.";
    if (dates.has(entry.date))
      return "Ya hay una excepción para el " + displayDate(entry.date) + ".";
    dates.add(entry.date);
    const error = rangeError(entry.hours, displayDate(entry.date));
    if (error) return error;
  }
  return null;
}

function displayDate(iso: string): string {
  return iso.split("-").reverse().join("/");
}

const argentina = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** UTC is used only for arithmetic on civil calendar dates, not for the clock. */
export function webScheduleStatus(
  policy: WebSchedule,
  now: number,
): { open: boolean; next?: string } {
  if (!policy.weeklyHours.length && !policy.dateExceptions?.length) return { open: true };
  const parts = Object.fromEntries(argentina.formatToParts(now).map((p) => [p.type, p.value]));
  const today = parts.year + "-" + parts.month + "-" + parts.day;
  const time = parts.hour + ":" + parts.minute;
  const midnight = Date.parse(today + "T00:00:00Z");
  const exceptions = new Map(policy.dateExceptions?.map((e) => [e.date, e.hours]));
  const dateAt = (offset: number) => new Date(midnight + offset * dayMs).toISOString().slice(0, 10);
  const weekday = new Date(midnight).getUTCDay();
  const hoursAt = (offset: number): WebTimeRange[] => {
    const special = exceptions.get(dateAt(offset));
    if (special) return special;
    if (!policy.weeklyHours.length) return [{ open: "00:00", close: "24:00" }];
    return policy.weeklyHours.filter((h) => h.day === (weekday + offset + 7) % 7);
  };
  const startsToday = hoursAt(0);
  if (startsToday.some((h) => time >= h.open && (h.close < h.open || time < h.close)))
    return { open: true };
  if (!exceptions.has(today) && hoursAt(-1).some((h) => h.close < h.open && time < h.close))
    return { open: true };

  // Each closed exception can suppress at most one occurrence of a weekly opening.
  for (let offset = 0; offset <= 7 * (exceptions.size + 1); offset++) {
    const next = hoursAt(offset)
      .map((h) => h.open)
      .filter((open) => offset > 0 || open > time)
      .sort()[0];
    if (!next) continue;
    const when =
      offset === 0 ? "hoy" : offset === 1 ? "mañana" : "el " + displayDate(dateAt(offset));
    return { open: false, next: when + " a las " + next };
  }
  return { open: false };
}
