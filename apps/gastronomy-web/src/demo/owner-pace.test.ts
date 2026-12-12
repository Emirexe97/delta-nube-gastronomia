import { describe, expect, it } from "vitest";
import type {
  BootstrapDto,
  CashSessionDto,
  OrderDto,
} from "@gastronomy/contracts";
import { buildDemoOwnerPace } from "./owner-pace";

const at = (
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
  second = 0,
  millisecond = 0,
) =>
  new Date(year, month, day, hour, minute, second, millisecond).toISOString();
function session(
  id: string,
  businessDate: string,
  open: string,
  close: string | null,
): CashSessionDto {
  return {
    id,
    number: 1,
    businessDate,
    openedAt: open,
    closedAt: close,
    openedByUserId: "u",
    openedByName: "Caja",
    openingAmountMinor: 0,
    expectedAmountMinor: 0,
    countedAmountMinor: null,
    differenceMinor: null,
    status: close ? "CLOSED" : "OPEN",
  } as CashSessionDto;
}
function order(
  id: string,
  cashSessionCreatedId: string,
  createdAt: string,
  lifecycleStatus: "DRAFT" | "CONFIRMED" = "CONFIRMED",
  operationalStatus: "PENDING" | "CANCELLED" = "PENDING",
): OrderDto {
  return {
    id,
    cashSessionCreatedId,
    createdAt,
    lifecycleStatus,
    operationalStatus,
  } as OrderDto;
}
describe("demo owner pace", () => {
  it("compares Friday commercial shifts through Saturday 01:00 and combines sequential boxes", () => {
    const today = session("current", "2026-12-11", at(2026, 11, 11, 18), null);
    const historical: CashSessionDto[] = [];
    const orders: OrderDto[] = [
      order("now-1", "current", at(2026, 11, 11, 23)),
      order("now-draft", "current", at(2026, 11, 11, 23), "DRAFT"),
      order(
        "now-cancelled",
        "current",
        at(2026, 11, 12, 0),
        "CONFIRMED",
        "CANCELLED",
      ),
    ];
    const priorSameDay = session(
      "prior-same-date",
      "2026-12-11",
      at(2026, 11, 11, 12),
      at(2026, 11, 11, 14),
    );
    historical.push(priorSameDay);
    orders.push(order("lunch", priorSameDay.id, at(2026, 11, 11, 13)));
    const dates = ["2026-12-04", "2026-11-27", "2026-11-20", "2026-11-13"];
    dates.forEach((date, ix) => {
      const [y, m, d] = date.split("-").map(Number);
      const idA = `s${ix}a`,
        idB = `s${ix}b`;
      historical.push(
        session(idA, date, at(y!, m! - 1, d!, 18), at(y!, m! - 1, d!, 22)),
      );
      historical.push(
        session(idB, date, at(y!, m! - 1, d!, 22), at(y!, m! - 1, d! + 1, 1)),
      );
      orders.push(order(`hist-${ix}`, idA, at(y!, m! - 1, d!, 20)));
      orders.push(order(`hist2-${ix}`, idB, at(y!, m! - 1, d! + 1, 0)));
    });
    const result = buildDemoOwnerPace(
      {
        data: { cashSession: today, orders } as unknown as BootstrapDto,
        historicalSessions: historical,
      },
      { now: at(2026, 11, 12, 1) },
    );
    expect(result).toMatchObject({
      status: "ready",
      businessDate: "2026-12-11",
      currentOrders: 1,
      comparisonOrders: 2,
      sampleSize: 4,
      sampleDates: dates,
    });
    expect(result.explanation).toMatch(/excluye borradores y cancelados/i);
    expect(result.explanation).toMatch(/no cuenta cobros/i);
  });

  it("does not treat no-box days or brief boxes as zero/full samples", () => {
    const today = session("current", "2026-12-11", at(2026, 11, 11, 18), null);
    const refs = ["2026-12-04", "2026-11-27"].map((date, i) =>
      session(
        `short${i}`,
        date,
        at(2026, 10, 27 - i * 7, 18),
        at(2026, 10, 27 - i * 7, 21),
      ),
    );
    const result = buildDemoOwnerPace(
      {
        data: { cashSession: today, orders: [] } as unknown as BootstrapDto,
        historicalSessions: refs,
      },
      { now: at(2026, 11, 12, 1) },
    );
    expect(result).toMatchObject({
      status: "insufficient-history",
      sampleSize: 0,
      comparisonOrders: null,
    });
    expect(result.explanation).toMatch(/se requieren 3 jornadas/i);
  });

  it("rejects a reference session that opens after the current shift cutoff", () => {
    const today = session("current", "2026-12-11", at(2026, 11, 11, 18), null);
    const lateOpen = session(
      "late",
      "2026-12-04",
      at(2026, 11, 4, 23),
      at(2026, 11, 5, 1),
    );
    const result = buildDemoOwnerPace(
      {
        data: { cashSession: today, orders: [] } as unknown as BootstrapDto,
        historicalSessions: [lateOpen],
      },
      { now: at(2026, 11, 12, 1) },
    );
    expect(result.sampleSize).toBe(0);
  });

  it("maps an opening after midnight back to its commercial date with real elapsed milliseconds", () => {
    const today = session(
      "overnight-current",
      "2026-12-11",
      at(2026, 11, 12, 1, 0, 0, 456),
      null,
    );
    const dates = ["2026-12-04", "2026-11-27", "2026-11-20", "2026-11-13"];
    const refs = dates.map((date, index) => {
      const [y, m, d] = date.split("-").map(Number);
      return session(
        `night-${index}`,
        date,
        at(y!, m! - 1, d! + 1, 1, 0, 0, 456),
        at(y!, m! - 1, d! + 1, 4, 0, 0, 789),
      );
    });
    const result = buildDemoOwnerPace(
      {
        data: { cashSession: today, orders: [] } as unknown as BootstrapDto,
        historicalSessions: refs,
      },
      { now: at(2026, 11, 12, 4, 0, 0, 789) },
    );
    expect(result).toMatchObject({
      status: "ready",
      sampleSize: 4,
      sampleDates: dates,
    });
  });
});
