import type { PurchaseDto } from "@gastronomy/contracts";
import { normalizeSearch } from "../lib";

export const purchaseStatuses = ["Registrada", "Corregida", "Anulada"] as const;
export type PurchaseStatusFilter = "" | (typeof purchaseStatuses)[number];

export function purchaseState(doc: PurchaseDto) {
  if (doc.cancelledAt) return "Anulada";
  return (doc.revision ?? 0) > 0 ? "Corregida" : "Registrada";
}

export function purchaseAmount(doc: PurchaseDto) {
  return doc.effectiveTotalMinor ?? doc.totalMinor;
}

/** Calculado sobre todo el historial, nunca sobre la búsqueda o la página visible. */
export function summarizePurchases(history: readonly PurchaseDto[]) {
  let historicCost = 0;
  let cancelled = 0;
  for (const doc of history) {
    if (doc.cancelledAt) cancelled++;
    else historicCost += purchaseAmount(doc);
  }
  return { historicCost, cancelled };
}

export function filterPurchases(
  history: PurchaseDto[],
  search: string,
  status: PurchaseStatusFilter,
) {
  const term = normalizeSearch(search);
  if (!term && !status) return history;
  return history.filter(
    (doc) =>
      (!status || purchaseState(doc) === status) &&
      (!term ||
        normalizeSearch(
          `${doc.supplierName} ${doc.invoiceNumber ?? "Sin comprobante"}`,
        ).includes(term)),
  );
}
