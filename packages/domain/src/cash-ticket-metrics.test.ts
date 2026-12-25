import test from "node:test";
import assert from "node:assert/strict";
import type { CashSessionDto } from "@gastronomy/contracts";
import { cashRestockAlerts, cashWeeklyComparison } from "./cash-ticket-metrics";

test("prioriza faltantes y críticos antes de mínimos, omitiendo stock no controlado", () => {
  const products = [2000, 1000, null, 500, 0, 3000, -1000].map(
    (stockMinor, i) => ({
      id: String(i),
      name: String(i),
      stockMinor,
      stockMinMinor: 2000,
      stockCriticalMinor: 1000,
    }),
  );
  const alerts = cashRestockAlerts(products);
  assert.deepEqual(
    alerts.map((a) => [a.productId, a.level]),
    [
      ["6", "OUT"],
      ["4", "OUT"],
      ["3", "CRITICAL"],
      ["1", "CRITICAL"],
      ["0", "LOW"],
    ],
  );
});

const session = {
  id: "hoy",
  status: "CLOSED",
  businessDate: "2027-01-04",
  openedAt: "2027-01-04T21:00:00-03:00",
  closedAt: "2027-01-05T01:00:00-03:00",
} as CashSessionDto;
const filters = { cashSessionId: session.id };

test("compara por día comercial y turno, sin mezclar días, duplicar semanas ni perder la madrugada", () => {
  const candidate = (id: string, day: number, hour = "21:00", duration = 4) => {
    const businessDate = "2026-12-" + String(day).padStart(2, "0");
    const openedAt = businessDate + "T" + hour + ":00-03:00";
    const closedAt = new Date(
      Date.parse(openedAt) + duration * 3_600_000,
    ).toISOString();
    return { id, businessDate, openedAt, closedAt };
  };
  const history = [
    candidate("mediodía", 28, "12:00"),
    candidate("otro horario", 28, "21:20"),
    candidate("a", 28),
    candidate("b", 21, "20:45"),
    candidate("c", 14, "21:00", 4.5),
    candidate("d", 7),
    candidate("otro día", 29),
    candidate("recortado", 21, "22:00", 2),
    { ...candidate("sin cerrar", 7), closedAt: null },
  ];
  const reads: string[] = [];
  const result = cashWeeklyComparison(session, filters, history, (id) => {
    reads.push(id);
    return new Map([
      ["a", 10_000],
      ["b", 0],
      ["c", 30_000],
      ["d", 20_000],
    ]).get(id);
  });
  assert.deepEqual(reads, ["a", "b", "c", "d"]);
  assert.deepEqual(result, { sampleSize: 4, averageSalesMinor: 15_000 });
});

test("no usa ventas globales para un filtro, una caja abierta o un historial no comparable", () => {
  const previous = {
    id: "otro",
    businessDate: "2026-12-28",
    openedAt: "2026-12-28T21:00:00-03:00",
    closedAt: "2026-12-29T01:00:00-03:00",
  };
  const unexpected = () => assert.fail("No se debe consultar ese turno");
  assert.equal(
    cashWeeklyComparison(
      session,
      { ...filters, orderType: "DELIVERY" },
      [previous],
      unexpected,
    ),
    undefined,
  );
  assert.equal(
    cashWeeklyComparison(
      { ...session, status: "OPEN", closedAt: null },
      filters,
      [previous],
      unexpected,
    ),
    undefined,
  );
  assert.equal(
    cashWeeklyComparison(
      session,
      filters,
      [
        {
          ...previous,
          openedAt: "2026-12-28T22:00:00-03:00",
          closedAt: "2026-12-29T00:00:00-03:00",
        },
      ],
      unexpected,
    ),
    undefined,
  );
  assert.equal(
    cashWeeklyComparison(session, filters, [previous], () => undefined),
    undefined,
  );
  assert.deepEqual(
    cashWeeklyComparison(session, filters, [previous], () => 0),
    { sampleSize: 1, averageSalesMinor: 0 },
  );
});
