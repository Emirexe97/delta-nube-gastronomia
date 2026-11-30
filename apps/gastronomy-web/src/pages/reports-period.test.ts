import { describe, expect, it } from "vitest";
import { initialReportPeriod, validReportPeriod } from "./reports-period";

describe("período de informes", () => {
  it.each([
    ["2024-02-29", "2024-03-01", true],
    ["2000-02-29", "2000-03-01", true],
    ["1900-02-29", "1900-03-01", false],
    ["2026-02-29", "2026-03-01", false],
    ["2026-11-27", "2026-11-27", true],
    ["2026-11-28", "2026-11-27", false],
    ["2026-13-01", "2026-13-02", false],
    ["0000-01-01", "0000-01-02", false],
    ["2026-1-01", "2026-01-02", false],
    ["", "2026-11-27", false],
  ])("valida %s–%s como %s", (from, to, expected) => {
    expect(validReportPeriod(from, to)).toBe(expected);
  });

  it("conserva un rango solicitado válido", () => {
    expect(
      initialReportPeriod(
        "2024-02-29",
        "2024-03-06",
        new Date(2026, 6, 10, 12),
      ),
    ).toEqual({
      dateFrom: "2024-02-29",
      dateTo: "2024-03-06",
    });
  });

  it("usa los últimos siete días calendario cuando el rango es inválido o incompleto", () => {
    const now = new Date(2026, 6, 10, 12);
    expect(initialReportPeriod("2026-02-30", "2026-03-01", now)).toEqual({
      dateFrom: "2026-07-04",
      dateTo: "2026-07-10",
    });
    expect(initialReportPeriod("2026-07-01", "", now)).toEqual({
      dateFrom: "2026-07-04",
      dateTo: "2026-07-10",
    });
  });
});
