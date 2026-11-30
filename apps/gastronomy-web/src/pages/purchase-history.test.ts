import type { PurchaseDto } from "@gastronomy/contracts";
import { describe, expect, it } from "vitest";
import {
  filterPurchases,
  purchaseState,
  summarizePurchases,
} from "./purchase-history";

function purchase(
  id: string,
  totalMinor: number,
  overrides: Partial<PurchaseDto> = {},
): PurchaseDto {
  return {
    id,
    totalMinor,
    supplierName: id,
    invoiceNumber: null,
    notes: null,
    createdByUserId: "fixture",
    createdByUserName: "Prueba",
    createdAt: "2026-11-28T12:00:00Z",
    items: [],
    ...overrides,
  };
}

describe("historial de compras", () => {
  const history = [
    purchase("Obrador San Martín", 11_120_000, {
      invoiceNumber: "FC 0003-001284",
    }),
    purchase("Empanadas del Parque", 2_952_000),
    purchase("Distribuidora del Sur", 5_040_000, {
      revision: 1,
      effectiveTotalMinor: 4_920_000,
      invoiceNumber: "FC 0004-008217",
    }),
    purchase("Horno del Barrio", 5_520_000),
    purchase("Central de Bebidas", 2_700_000, {
      revision: 2,
      cancelledAt: "2026-11-28T14:00:00Z",
    }),
  ];
  it("suma los costos vigentes sobre todo el historial y excluye las anuladas", () => {
    expect(summarizePurchases(history)).toEqual({
      historicCost: 24_512_000,
      cancelled: 1,
    });
    expect(purchaseState(history[4]!)).toBe("Anulada");
  });
  it("respeta el costo corregido en cero y la anulación posterior a una corrección", () => {
    const zero = purchase("Sin cargo", 125_000, {
      effectiveTotalMinor: 0,
      revision: 1,
    });
    const voided = purchase("Anulada", 100_000, {
      effectiveTotalMinor: 95_000,
      revision: 2,
      cancelledAt: zero.createdAt,
    });
    expect(summarizePurchases([zero, voided])).toEqual({
      historicCost: 0,
      cancelled: 1,
    });
    expect(purchaseState(zero)).toBe("Corregida");
  });
  it("combina estado y búsqueda por proveedor o comprobante ignorando tildes y mayúsculas", () => {
    expect(filterPurchases(history, "  san MARTIN ", "Registrada")).toEqual([
      history[0],
    ]);
    expect(filterPurchases(history, "008217", "Corregida")).toEqual([
      history[2],
    ]);
    expect(filterPurchases(history, "008217", "Anulada")).toEqual([]);
    expect(filterPurchases(history, "sin comprobante", "Anulada")).toEqual([
      history[4],
    ]);
  });
  it("encuentra compras fuera de la primera página sin limitar el costo histórico", () => {
    const many = [
      ...Array.from({ length: 50 }, (_, i) => purchase("Local " + i, 100)),
      ...history,
    ];
    expect(filterPurchases(many, "008217", "")).toEqual([history[2]]);
    expect(summarizePurchases(many).historicCost).toBe(24_517_000);
  });
});
