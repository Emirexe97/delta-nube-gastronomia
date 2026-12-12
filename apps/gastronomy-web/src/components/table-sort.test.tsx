import { describe, expect, it } from "vitest";
import type { ShiftAuditEvent, ShiftAuditOrder } from "@gastronomy/contracts";
import {
  sortShiftMovements,
  sortShiftOrders,
  sortTableRows,
} from "@gastronomy/domain";
import { formattedSortValue } from "./table-sort";

describe("sortTableRows", () => {
  it("does not mutate input, copies unsorted rows, and keeps equal rows stable", () => {
    const rows = [
      { id: "b", name: "Same" },
      { id: "a", name: "Same" },
      { id: "c", name: "Other" },
    ];
    const original = rows.slice();
    const unsorted = sortTableRows(rows, undefined, {
      name: (row) => row.name,
    });
    const sorted = sortTableRows(
      rows,
      { column: "name", direction: "descending" },
      { name: (row) => row.name },
    );

    expect(unsorted).toEqual(original);
    expect(unsorted).not.toBe(rows);
    expect(sorted.map((row) => row.id)).toEqual(["b", "a", "c"]);
    expect(rows).toEqual(original);
  });

  it("sorts Spanish natural text and numeric values in either direction, leaving nulls last", () => {
    const rows = [
      { name: "Mesa 10", amount: 10 },
      { name: "Mesa 2", amount: 2 },
      { name: "Mesa 1", amount: null },
      { name: "Árbol", amount: 1 },
    ];
    const keys = {
      name: (row: (typeof rows)[number]) => row.name,
      amount: (row: (typeof rows)[number]) => row.amount,
    };
    expect(
      sortTableRows(rows, { column: "name", direction: "ascending" }, keys).map(
        (row) => row.name,
      ),
    ).toEqual(["Árbol", "Mesa 1", "Mesa 2", "Mesa 10"]);
    expect(
      sortTableRows(
        rows,
        { column: "amount", direction: "ascending" },
        keys,
      ).map((row) => row.amount),
    ).toEqual([1, 2, 10, null]);
    expect(
      sortTableRows(
        rows,
        { column: "amount", direction: "descending" },
        keys,
      ).map((row) => row.amount),
    ).toEqual([10, 2, 1, null]);
  });

  it("supports dynamic columns, dates and booleans; unknown columns preserve source order", () => {
    const rows = [
      { id: "later", date: new Date("2026-02-01"), active: false },
      { id: "earlier", date: new Date("2026-01-01"), active: true },
    ];
    const dynamic = (row: (typeof rows)[number], column: string) =>
      column === "id"
        ? row.id
        : column === "date"
          ? row.date
          : column === "active"
            ? row.active
            : undefined;
    expect(
      sortTableRows(
        rows,
        { column: "id", direction: "ascending" },
        dynamic,
      ).map((row) => row.id),
    ).toEqual(["earlier", "later"]);
    expect(
      sortTableRows(
        rows,
        { column: "date", direction: "ascending" },
        dynamic,
      ).map((row) => row.id),
    ).toEqual(["earlier", "later"]);
    expect(
      sortTableRows(
        rows,
        { column: "active", direction: "descending" },
        dynamic,
      ).map((row) => row.id),
    ).toEqual(["earlier", "later"]);
    expect(
      sortTableRows(
        rows,
        { column: "missing", direction: "ascending" },
        dynamic,
      ),
    ).toEqual(rows);
  });
});

describe("formattedSortValue", () => {
  it("parses Spanish amounts and date/time strings into comparable numbers", () => {
    expect(formattedSortValue("$ 1.234,50")).toBe(1234.5);
    expect(formattedSortValue("− $ 25,00")).toBe(-25);
    expect(formattedSortValue("12/01/2026, 09:30")).toBe(
      Date.UTC(2026, 0, 12, 9, 30),
    );
    expect(formattedSortValue("—")).toBeNull();
    expect(formattedSortValue("sin datos")).toBe("sin datos");
  });
});

describe("shift audit sorting", () => {
  it("sorts order columns from the shift audit DTO", () => {
    const rows = [
      {
        orderId: "2",
        number: 2,
        customerName: "Mesa 10",
        totalMinor: 200,
        reasons: ["Anulación"],
      },
      {
        orderId: "1",
        number: 1,
        customerName: "Mesa 2",
        totalMinor: 100,
        reasons: ["Cobro"],
      },
    ] as unknown as ShiftAuditOrder[];
    expect(
      sortShiftOrders(rows, {
        column: "customerName",
        direction: "ascending",
      }).map((row) => row.orderId),
    ).toEqual(["1", "2"]);
    expect(
      sortShiftOrders(rows, {
        column: "totalMinor",
        direction: "descending",
      }).map((row) => row.totalMinor),
    ).toEqual([200, 100]);
  });

  it("sorts shift movements by date and keeps missing amounts last", () => {
    const rows = [
      {
        id: "b",
        occurredAt: "2026-02-01T10:00:00Z",
        amountMinor: null,
        label: "Venta",
      },
      {
        id: "a",
        occurredAt: "2026-01-01T10:00:00Z",
        amountMinor: 500,
        label: "Ingreso",
      },
    ] as unknown as ShiftAuditEvent[];
    expect(
      sortShiftMovements(rows, {
        column: "occurredAt",
        direction: "ascending",
      }).map((row) => row.id),
    ).toEqual(["a", "b"]);
    expect(
      sortShiftMovements(rows, {
        column: "amountMinor",
        direction: "descending",
      }).map((row) => row.id),
    ).toEqual(["a", "b"]);
  });
});
