import type { KitchenChangesDto } from "@gastronomy/contracts";
import { kitchenChangeLabels } from "@gastronomy/domain";

function escaped(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\n", "<br>");
}

export function kitchenChangesTicketHtml(changes?: KitchenChangesDto | null) {
  if (!changes || (!changes.lines.length && !changes.notes))
    throw new Error("La comanda no tiene modificaciones para imprimir.");
  const rows = kitchenChangeLabels(changes).map(
    ({ action, before, text }) =>
      `<section class="kitchen-change"${action === "NOTA GENERAL" ? "" : " data-product"}><b class="action">${action}</b>
       ${before ? `<div class="previous"><b>ANTES:</b> ${escaped(before)}</div>` : ""}
       <div class="current">${before ? "<b>AHORA:</b> " : ""}${escaped(text)}</div>
     </section>`,
  );
  return `<div class="center kitchen-heading"><strong class="title">MODIFICACIÓN N.º ${changes.revision}</strong>
    <br><strong>NO REPETIR EL PEDIDO</strong></div>${rows.join("")}`;
}
