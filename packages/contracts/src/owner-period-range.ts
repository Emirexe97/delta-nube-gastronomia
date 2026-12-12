/** Owner period selectors allow day, rolling week or month-to-date (31 days). */
export function assertOwnerPeriod(from: string, to: string) {
  const midnight = (s: string) => {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return NaN;
    const ms = Date.parse(s + "T00:00:00Z");
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s
      ? ms
      : NaN;
  };
  const days = (midnight(to) - midnight(from)) / 86_400_000;
  if (!Number.isFinite(days) || days < 0 || days >= 31)
    throw new Error("Seleccioná un período válido de hasta 31 días.");
}
