import { describe, expect, it } from "vitest";
import {
  demandPeakHour,
  goalProgress,
  parseSalesGoals,
  peakHour,
} from "./owner-sales";

describe("owner sales helpers", () => {
  it("parses valid goals and ignores invalid fields safely", () => {
    expect(
      parseSalesGoals(
        JSON.stringify({
          day: { amountMinor: 15000, orders: 12, extra: 2 },
          week: { amountMinor: -1 },
          bad: { orders: 3 },
        }),
      ),
    ).toEqual({ day: { amountMinor: 15000, orders: 12 } });
    expect(parseSalesGoals("broken json")).toEqual({});
    expect(parseSalesGoals("[]")).toEqual({});
    expect(parseSalesGoals(null)).toEqual({});
  });
  it("clamps goal progress and treats missing goals as unavailable", () => {
    expect(goalProgress(50, 100)).toBe(50);
    expect(goalProgress(120, 100)).toBe(100);
    expect(goalProgress(-1, 100)).toBe(0);
    expect(goalProgress(10)).toBeNull();
  });
  it("returns the busiest-by-sales hour with activity", () => {
    expect(
      peakHour([
        { hour: 9, orderCount: 0, amountMinor: 0 },
        { hour: 18, orderCount: 3, amountMinor: 5000 },
        { hour: 19, orderCount: 2, amountMinor: 9000 },
      ]),
    ).toMatchObject({ hour: 19 });
    expect(peakHour([])).toBeNull();
  });
  it("picks the highest order-count hour independently for staffing context", () => {
    expect(
      demandPeakHour([
        { hour: 18, orderCount: 4, amountMinor: 8000 },
        { hour: 19, orderCount: 6, amountMinor: 5000 },
      ]),
    ).toMatchObject({ hour: 19 });
    expect(demandPeakHour([])).toBeNull();
  });
  it("does not display 100% progress before reaching the goal", () => {
    expect(goalProgress(999, 1000)).toBe(99);
    expect(goalProgress(1000, 1000)).toBe(100);
  });
});
