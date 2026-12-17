import type {
  KitchenChangesDto,
  KitchenPrintScope,
  OrderDto,
  OrderItemDto,
} from "@gastronomy/contracts";

function withQuantity(item: OrderItemDto, quantity: number): OrderItemDto {
  return {
    ...item,
    quantity,
    lineTotalMinor: Math.round((item.lineTotalMinor * quantity) / item.quantity),
  };
}

/** Net additions since the last successfully printed kitchen ticket, by line ID. */
export function getKitchenAdditions(
  order: Pick<OrderDto, "items" | "kitchenPrintedQuantities">,
): OrderItemDto[] {
  const printedQuantities = order.kitchenPrintedQuantities;
  if (printedQuantities == null) return [];
  return order.items.flatMap((item) => {
    const quantity = Math.max(0, item.quantity - (printedQuantities[item.id] ?? 0));
    return quantity > 0 ? [withQuantity(item, quantity)] : [];
  });
}

/** What the kitchen has seen, not just the subset on the last ticket. */
export interface KitchenBaseline {
  revision: number;
  items: OrderItemDto[];
  notes: string | null;
}

export interface KitchenSnapshot {
  order: OrderDto;
  quantities: Record<string, number>;
  baseline?: KitchenBaseline | null;
}

export function readKitchenBaseline(snapshot: KitchenSnapshot): KitchenBaseline | null {
  if (snapshot.baseline !== undefined) return snapshot.baseline;
  // Older FULL jobs contain the entire preparation. An old partial job contains
  // only quantities for the other lines; guessing their names or notes is unsafe.
  const ticket = snapshot.order;
  if (ticket?.kitchenPrintScope !== "FULL" || !Array.isArray(ticket.items)) return null;
  return { items: ticket.items, notes: ticket.notes, revision: 0 };
}

// Ignore monetary edits and generated modifier ids. Order matters for halves.
function preparation(item: OrderItemDto) {
  return JSON.stringify([
    item.productId,
    item.productNameSnapshot,
    item.halfAndHalfGroupNameSnapshot,
    item.notes?.trim() || null,
    item.halves.map((h) => [h.position, h.productId, h.nameSnapshot]),
    item.modifiers.map((m) => [m.scope, m.nameSnapshot]).sort(),
    item.comboComponents?.map((c) => [
      c.slotId,
      c.productId,
      c.nameSnapshot,
      c.quantity,
      c.modifiers.map((m) => m.nameSnapshot).sort(),
    ]) ?? [],
  ]);
}

export function sameKitchenPreparation(a: OrderItemDto, b: OrderItemDto): boolean {
  return preparation(a) === preparation(b);
}

export function getKitchenChanges(
  current: Pick<OrderDto, "items" | "notes">,
  baseline: KitchenBaseline | null,
): KitchenChangesDto | null {
  if (!baseline) return null;
  const changes: KitchenChangesDto = { revision: baseline.revision + 1, lines: [] };
  const previous = new Map(baseline.items.map((item) => [item.id, item]));
  const latest = new Map(current.items.map((item) => [item.id, item]));
  for (const old of baseline.items) {
    const item = latest.get(old.id);
    const remaining = Math.min(old.quantity, item?.quantity ?? 0);
    if (remaining < old.quantity)
      changes.lines.push({ action: "REMOVE", item: withQuantity(old, old.quantity - remaining) });
    if (item && !sameKitchenPreparation(old, item))
      changes.lines.push({
        action: "CHANGE",
        previous: withQuantity(old, remaining),
        item: withQuantity(item, remaining),
      });
  }
  for (const item of current.items) {
    const added = item.quantity - (previous.get(item.id)?.quantity ?? 0);
    if (added > 0) changes.lines.push({ action: "ADD", item: withQuantity(item, added) });
  }
  const before = baseline.notes?.trim() || null;
  const after = current.notes?.trim() || null;
  if (before !== after) changes.notes = { before, after };
  return changes;
}

export function hasKitchenCorrections(changes?: KitchenChangesDto | null): boolean {
  return Boolean(changes?.notes || changes?.lines.some((line) => line.action !== "ADD"));
}

export function captureKitchenPrint(
  order: OrderDto,
  scope: KitchenPrintScope,
  isReprint = false,
): KitchenSnapshot {
  const changes = order.kitchenChanges;
  let items = order.items;
  if (scope === "CHANGES") {
    if (!changes)
      throw new Error("Primero imprimí una comanda completa para registrar las modificaciones.");
    if (!changes.lines.length && !changes.notes)
      throw new Error("No hay modificaciones pendientes para cocina.");
    items = changes.lines.map((line) => line.item);
  } else if (scope === "ADDED") {
    if (order.kitchenPrintedQuantities == null || changes === null)
      throw new Error("Imprimí la comanda completa una vez para habilitar la impresión parcial.");
    if (hasKitchenCorrections(changes))
      throw new Error(
        "Hay bajas o cambios de preparación. Imprimí las modificaciones o la comanda completa.",
      );
    items = getKitchenAdditions(order);
    if (!items.length)
      throw new Error("No hay productos nuevos o aumentos de cantidad para imprimir.");
  } else if (scope !== "FULL") {
    throw new Error("El alcance de impresión de cocina no es válido.");
  }
  const revision = scope === "CHANGES" ? changes!.revision : (changes?.revision ?? 1) - 1;
  return {
    order: {
      ...order,
      items,
      kitchenPrintScope: scope,
      isReprint,
      kitchenChanges: scope === "CHANGES" ? changes : undefined,
    },
    quantities: Object.fromEntries(order.items.map((item) => [item.id, item.quantity])),
    // The original complete ticket already contains the entire preparation.
    baseline:
      scope === "FULL" && revision === 0
        ? undefined
        : { items: order.items, notes: order.notes, revision },
  };
}
