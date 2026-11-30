import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BootstrapDto, DelayedWaiterBatch } from "@gastronomy/contracts";
import {
  canReviewDelayedWaiters,
  DelayedWaiterInbox,
  DelayedWaiterReview,
  delayedWaiterKey,
  waiterReceiptNotice,
} from "./delayed-waiter-inbox";

const data = {
  currentUser: {
    id: "cashier",
    roleCode: "CASHIER",
    permissions: ["orders.create"],
  },
  cashSession: { id: "shift-1", status: "OPEN" },
} as BootstrapDto;
const entry: DelayedWaiterBatch = {
  requestId: "batch-delayed-example",
  tableId: "table-1",
  tableNumber: 1,
  waiterName: "Ana",
  receivedAt: "2026-11-05T14:02:00.000Z",
  submittedAt: "2026-11-05T14:00:00.000Z",
  status: "PENDING_REVIEW",
  lines: [
    { productId: "pizza", name: "Pizza", quantity: 2, note: "Sin aceitunas" },
    {
      productId: "pizza",
      name: "Pizza",
      quantity: 1,
      note: "Con extra de queso",
    },
    { productId: "agua", name: "Agua", quantity: 1 },
  ],
};
function detail(cashOpen: boolean, busy = false, batch = entry) {
  return renderToStaticMarkup(
    createElement(DelayedWaiterReview, {
      entry: batch,
      cashOpen,
      busy,
      onResolve: () => {},
    }),
  );
}
function render(entries: DelayedWaiterBatch[]) {
  const client = new QueryClient();
  client.setQueryData([...delayedWaiterKey, data.currentUser.id], entries);
  return renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(DelayedWaiterInbox, { data, active: false }),
    ),
  );
}
describe("cashier review of delayed waiter batches", () => {
  it("does not grant waiter access just because the waiter can create orders", () => {
    expect(canReviewDelayedWaiters(data)).toBe(true);
    expect(
      canReviewDelayedWaiters({
        ...data,
        currentUser: { ...data.currentUser, roleCode: "WAITER" },
      }),
    ).toBe(false);
    expect(
      canReviewDelayedWaiters({
        ...data,
        currentUser: { ...data.currentUser, permissions: [] },
      }),
    ).toBe(false);
  });
  it("shows pending orders and warns before duplicate manual entry", () => {
    const html = render([entry]);
    expect(html).toContain("Mesa 1");
    expect(html).toContain("Ana");
    expect(html).toContain("4 unidades");
    expect(html).toContain(
      "todavía no se agregó a la mesa ni se mandó a cocina",
    );
    expect(html).toContain("ya lo cargó manualmente para no duplicarlo");
    expect(html).not.toContain("Aprobar pedido");
  });
  it("keeps the quantities and different notes attached to each original line", () => {
    const html = detail(true);
    expect(html).toContain("4 unidades");
    const rows = html
      .split("<tbody>")[1]!
      .split("</tbody>")[0]!
      .match(/<tr>.*?<\/tr>/g)!;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/>2<.*>Pizza<.*>Sin aceitunas</);
    expect(rows[1]).toMatch(/>1<.*>Pizza<.*>Con extra de queso</);
    expect(rows[2]).toMatch(/>1<.*>Agua<.*>Sin nota</);
    expect(html).toContain("consultá con el mozo");
    expect(html).toContain("ya lo cargó manualmente para no duplicarlo");
    expect(html).toContain(entry.receivedAt);
    expect(detail(true, false, { ...entry, submittedAt: null })).toContain(
      "Hora no verificable",
    );
  });
  it("lets cashiers discard with cash closed but only approve with cash open", () => {
    function disabled(html: string, action: string) {
      const tag = html.match(
        new RegExp('<button[^>]+class="control ' + action + '"[^>]*>'),
      );
      expect(tag).not.toBeNull();
      return tag![0].includes("disabled");
    }
    const closed = detail(false),
      open = detail(true);
    expect(closed).toContain("Abrí caja para aprobar pedidos.");
    expect(open).not.toContain("Abrí caja para aprobar pedidos.");
    expect(disabled(closed, "approve")).toBe(true);
    expect(disabled(closed, "reject")).toBe(false);
    expect(disabled(open, "approve")).toBe(false);
    expect(disabled(detail(true, true), "approve")).toBe(true);
    expect(disabled(detail(true, true), "reject")).toBe(true);
  });
  it("renders an explicit empty state", () => {
    expect(render([])).toContain("No hay pedidos pendientes de revisión");
    expect(render([])).toContain(
      "Los pedidos ya aceptados aparecen dentro de su mesa",
    );
    expect(render([])).not.toContain("Antes de confirmar");
  });
  it("uses the receipt status for approval confirmation", () => {
    expect(waiterReceiptNotice("RECORDED")).toBe(
      "Pedido registrado en la mesa, sin impresión.",
    );
    expect(waiterReceiptNotice("QUEUED")).toBe(
      "Pedido incorporado a la mesa. Comanda en preparación.",
    );
    expect(waiterReceiptNotice("QUEUED")).not.toContain("salió la comanda");
    expect(detail(true)).toContain("Aprobar pedido");
    expect(detail(true)).not.toContain("Aprobar y enviar a cocina");
  });
  it("places the permission-gated waiter tab in Salon, not Orders", () => {
    const root = resolve(process.cwd(), "src/pages");
    const salon = readFileSync(resolve(root, "tables-page.tsx"), "utf8");
    const orders = readFileSync(resolve(root, "orders-page.tsx"), "utf8");
    expect(salon).toContain('canReviewWaiters && <button id="salon-tab-mozos"');
    expect(salon).toContain(
      "<DelayedWaiterInbox data={data} active={workspaceActive} />",
    );
    expect(orders).not.toContain("DelayedWaiterInbox");
    expect(orders).not.toContain("DelayedWaiterCount");
    expect(orders).not.toContain("Mozos demorados");
    const desktop = readFileSync(
      resolve(process.cwd(), "../desktop-shell/src/main.ts"),
      "utf8",
    );
    expect(desktop).toContain("Salón → Mozos");
    expect(desktop).not.toContain("Pedidos → Mozos demorados");
  });
});
