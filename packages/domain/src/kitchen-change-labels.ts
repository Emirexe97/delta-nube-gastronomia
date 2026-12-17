import type { KitchenChangesDto, OrderItemDto } from "@gastronomy/contracts";

const scopeLabel = {
  FULL_PIZZA: "completo",
  FIRST_HALF: "1ª mitad",
  SECOND_HALF: "2ª mitad",
};

function describeItem(item: OrderItemDto, previous?: OrderItemDto): string {
  const name = item.halfAndHalfGroupNameSnapshot
    ? item.halfAndHalfGroupNameSnapshot + " mitad y mitad"
    : item.productNameSnapshot;
  const lines = [item.quantity + "× " + name];
  if (item.halves.length) lines.push(item.halves.map((h) => "½ " + h.nameSnapshot).join(" · "));
  for (const part of item.comboComponents ?? []) {
    lines.push(part.slotName + ": " + part.quantity + "× " + part.nameSnapshot);
    for (const extra of part.modifiers) lines.push("  + " + extra.nameSnapshot);
  }
  for (const extra of item.modifiers) {
    lines.push("+ " + extra.nameSnapshot + " (" + scopeLabel[extra.scope] + ")");
  }
  if (!item.modifiers.length && previous?.modifiers.length) lines.push("Sin adicionales");
  if (item.notes || previous?.notes)
    lines.push(item.notes ? "OBS: " + item.notes : "Sin observación");
  return lines.join("\n");
}

interface KitchenChangeLabel {
  action: "CANCELAR" | "CAMBIAR" | "AGREGAR" | "NOTA GENERAL";
  before?: string;
  text: string;
}

/** The cashier preview and the printed ticket must give the same instructions. */
export function kitchenChangeLabels(changes: KitchenChangesDto): KitchenChangeLabel[] {
  const labels = changes.lines.map((line): KitchenChangeLabel =>
    line.action === "CHANGE"
      ? {
          action: "CAMBIAR",
          before: describeItem(line.previous),
          text: describeItem(line.item, line.previous),
        }
      : { action: line.action === "ADD" ? "AGREGAR" : "CANCELAR", text: describeItem(line.item) },
  );
  if (changes.notes) {
    labels.push({
      action: "NOTA GENERAL",
      before: changes.notes.before || "(sin nota)",
      text: changes.notes.after || "(sin nota)",
    });
  }
  return labels;
}
