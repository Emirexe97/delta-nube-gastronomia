import { describe, expect, it } from "vitest";
import { comparisonRanges, deltaPercent, rangeFor } from "./owner-period";
import { visibleSections } from "./owner-workspace";
import { readPins } from "../owner-pins";
import { readActiveCustomers } from "./owner-review";
import { menuMix } from "./owner-products";
import { costIncreases } from "./owner-costs";
import type {
  CustomerDto,
  FinanceProductMarginDto,
  PurchaseDto,
} from "@gastronomy/contracts";

describe("Resumen del dueño", () => {
  it("compares actual purchase receipts after corrections and cancellations", () => {
    const purchase = (day: string, cost: number, correction?: number) =>
      ({
        createdAt: day,
        items: [
          {
            productId: "x",
            productName: "Té",
            unitCostMinor: cost,
            quantityMinor: 1000,
            effectiveUnitCostMinor: correction,
          },
        ],
      }) as PurchaseDto;
    const first = purchase("2026-01-01", 1500, 800);
    const last = purchase("2026-01-02", 1000);
    const cancelled = {
      ...purchase("2026-01-03", 3000),
      cancelledAt: "2026-01-04",
    };
    expect(costIncreases([last, cancelled, first])).toEqual([
      { id: "x", name: "Té", last: 1000, prior: 800 },
    ]);
  });
  it("keeps the shift as first tab and never exposes restricted sections by navigation", () => {
    const tabs = (permissions: string[]) =>
      visibleSections(permissions).map(([id]) => id);
    expect(tabs([])).toEqual(["turno", "general"]);
    expect(tabs(["finance.view"])).toEqual(["turno", "general", "dinero"]);
    expect(tabs(["reports.view"])).not.toContain("clientes");
    expect(tabs(["*"])).toEqual([
      "turno",
      "general",
      "ventas",
      "productos",
      "clientes",
      "dinero",
      "control",
    ]);
  });
  it("rechecks permissions, uniqueness and the three-pin limit on persisted IDs", () => {
    const pins = JSON.stringify([
      "sales-products",
      "guide-refund",
      "sales-products",
      "ops-pending",
      "invented",
      "sales-today",
      "cash-status",
    ]);
    expect(readPins(pins, [])).toEqual(["ops-pending", "cash-status"]);
    expect(readPins(pins, ["*"])).toEqual([
      "sales-products",
      "ops-pending",
      "sales-today",
    ]);
    expect(readPins("wrong", ["*"])).toEqual([]);
  });
  it("handles commercial-year boundaries, leap days and comparisons without today", () => {
    expect(rangeFor("2026-01-02", "week")).toEqual({
      dateFrom: "2025-12-27",
      dateTo: "2026-01-02",
    });
    expect(comparisonRanges("2026-01-02", "day").map((r) => r.dateTo)).toEqual([
      "2026-01-01",
      "2025-12-25",
    ]);
    expect(comparisonRanges("2024-03-31", "month")).toEqual([
      { dateFrom: "2024-03-01", dateTo: "2024-03-29" },
      { dateFrom: "2024-02-01", dateTo: "2024-02-29" },
    ]);
    expect(comparisonRanges("2026-01-01", "week")[0].dateTo).toBe("2025-12-31");
    expect(deltaPercent(10, 0)).toBe("Sin base anterior");
  });
  it("reconciles the full directory and discards contact details and inconsistent pages", async () => {
    const load = async (page: number) => ({
      total: 2,
      page,
      pageCount: 2,
      pageSize: 1,
      items: [
        { id: String(page), name: "Ejemplo", phone: "private" } as CustomerDto,
      ],
    });
    const signal = new AbortController().signal;
    const clients = await readActiveCustomers(load, signal);
    expect(clients.map((c) => c.id)).toEqual(["1", "2"]);
    expect(clients[0]).not.toHaveProperty("phone");
    await expect(readActiveCustomers(() => load(1), signal)).rejects.toThrow();
  });
  it("never classifies products without full cost coverage", () => {
    const item = (
      productId: string,
      quantity: number,
      grossMarginMinor: number,
      unknownCostSalesMinor = 0,
    ): FinanceProductMarginDto => ({
      productId,
      quantity,
      grossMarginMinor,
      salesMinor: 100,
      unknownCostSalesMinor,
      productName: productId,
      cogsMinor: 100 - grossMarginMinor,
      lineCount: 1,
    });
    expect(
      menuMix([
        item("a", 8, 70),
        item("b", 9, 10),
        item("c", 2, 65),
        item("d", 1, 5),
        item("e", 12, 100, 90),
      ]).map((m) => m.segment),
    ).toEqual(["Estrella", "Popular", "Con potencial", "Para revisar"]);
  });
});
