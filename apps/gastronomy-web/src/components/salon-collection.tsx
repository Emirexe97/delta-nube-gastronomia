import type { RestaurantTableDto } from "@gastronomy/contracts";
import { Clock, Warning } from "@phosphor-icons/react";
import { formatMoney } from "../lib";

export type SalonTableState = "FREE" | "OCCUPIED" | "DUE" | "PARTIAL" | "PARTIAL_OPEN" | "PAID";

export function salonTableState(table: RestaurantTableDto): SalonTableState {
  if (!table.currentOrderId) return "FREE";
  if (table.collection?.state === "PARTIAL" && !table.collection.printedAt) return "PARTIAL_OPEN";
  return table.collection?.state ?? "OCCUPIED";
}

export const salonStateLabels: Record<SalonTableState, string> = {
  FREE: "Libre", OCCUPIED: "Ocupada", DUE: "Por cobrar",
  PARTIAL: "Pago parcial", PARTIAL_OPEN: "Pago parcial", PAID: "Cobrada sin finalizar",
};

/** Compact floor markers are typically only 54px wide. The full label and
 * amounts are also shown in the sector list and accessible description. */
export const compactStateLabels: Record<SalonTableState, string> = {
  FREE: "Libre", OCCUPIED: "En uso", DUE: "Cobrar", PARTIAL: "Parcial", PARTIAL_OPEN: "Parcial", PAID: "Cobrada",
};

export function isAwaitingCollection(table: RestaurantTableDto) {
  const state = salonTableState(table);
  return state === "DUE" || state === "PARTIAL";
}

export const availabilityLabels = {
  ALL: "Todas",
  OPEN: "Abiertas",
  OCCUPIED: "Ocupadas",
  FREE: "Libres",
  DUE: "Por cobrar",
};
export type TableAvailability = keyof typeof availabilityLabels;
export const availabilityFilters = Object.keys(availabilityLabels) as TableAvailability[];

export function matchesTableAvailability(table: RestaurantTableDto, filter: TableAvailability) {
  if (filter === "ALL") return true;
  if (!table.currentOrderId) return filter === "FREE";
  // A paid table stays open until the order is finalized.
  if (filter === "OPEN") return true;
  return filter === (isAwaitingCollection(table) ? "DUE" : "OCCUPIED");
}

export function emptyTablesMessage(filter: TableAvailability, inSector = false) {
  const label = filter === "ALL" ? "configuradas" : availabilityLabels[filter].toLowerCase();
  return `No hay mesas ${label}${inSector ? " en este sector" : ""}.`;
}

export function collectionMinutes(table: RestaurantTableDto, now: number) {
  const printedAt = table.collection?.printedAt;
  if (!printedAt) return null;
  const time = Date.parse(printedAt);
  return Number.isFinite(time) ? Math.max(0, Math.floor((now - time) / 60000)) : null;
}

export function SalonStateBadge({ table }: { table: RestaurantTableDto }) {
  const state = salonTableState(table);
  return <span className="salon-state-badge" data-state={state}><span className="salon-state-dot" aria-hidden="true" />{salonStateLabels[state]}</span>;
}

export function SalonCollectionInfo({ table, now }: { table: RestaurantTableDto; now: number }) {
  const collection = table.currentOrderId ? table.collection : undefined;
  if (!collection) return null;
  const minutes = collectionMinutes(table, now);
  return <span className="salon-collection-info">
    {collection.state !== "PAID" && <span className="salon-collection-amount">Saldo {formatMoney(collection.balanceMinor)}</span>}
    {collection.state !== "DUE" && <span>Cobrado {formatMoney(collection.paidMinor)}</span>}
    {collection.state !== "PAID" && minutes !== null && (
      <span className="salon-collection-time" data-late={minutes >= 10}>
        <Clock size={14} aria-hidden="true" />
        {minutes === 0 ? "Recién impresa" : `Impresa hace ${minutes} min`}
      </span>
    )}
    {collection.needsReprint && <span className="salon-collection-warning"><Warning size={14} aria-hidden="true" /> Actualizar cuenta</span>}
  </span>;
}

export function salonTableDescription(table: RestaurantTableDto, now: number) {
  const state = salonTableState(table);
  const collection = table.currentOrderId ? table.collection : undefined;
  const minutes = collectionMinutes(table, now);
  return [
    salonStateLabels[state],
    collection && collection.state !== "PAID" ? `Saldo ${formatMoney(collection.balanceMinor)}` : null,
    collection && collection.state !== "DUE" ? `Cobrado ${formatMoney(collection.paidMinor)}` : null,
    collection && collection.state !== "PAID" && minutes !== null ? `Desde impresión · ${minutes} min` : null,
    collection?.needsReprint ? "Actualizar cuenta" : null,
  ].filter(Boolean).join(" · ");
}
