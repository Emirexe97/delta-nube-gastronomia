import { test, expect } from "@playwright/test";
import { createServer } from "node:http";

type Collection = {
  state: "DUE" | "PARTIAL" | "PAID";
  balanceMinor: number;
  paidMinor: number;
  printedAt: string | null;
  needsReprint: boolean;
};
type Table = {
  id: string;
  number: number;
  name: string;
  openOrderId: string | null;
  collection?: Collection;
};

test("Modo Mozo móvil filtra, resume y actualiza la cobranza sin enviar pedidos", async ({ page }) => {
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  const now = Date.now();
  const printedAt = new Date(now - 599_000).toISOString();
  const tables: Table[] = [
    { id: "t1", number: 1, name: "Mesa 1", openOrderId: null },
    { id: "t2", number: 2, name: "Mesa 2", openOrderId: "o2" },
    { id: "t3", number: 3, name: "Mesa 3", openOrderId: "o3",
      collection: { state: "DUE", balanceMinor: 120000, paidMinor: 0, printedAt, needsReprint: false } },
    { id: "t4", number: 4, name: "Mesa 4", openOrderId: "o4",
      collection: { state: "PARTIAL", balanceMinor: 50000, paidMinor: 50000, printedAt, needsReprint: true } },
    { id: "t5", number: 5, name: "Mesa 5", openOrderId: "o5",
      collection: { state: "PAID", balanceMinor: 0, paidMinor: 90000, printedAt, needsReprint: false } },
  ];
  let reads = 0;
  const writes: string[] = [];
  let serverNow = now;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/waiter") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(waiterHtml);
    } else if (path === "/v1/waiter/rpc" && req.method === "POST") {
      let raw = "";
      req.on("data", chunk => raw += chunk);
      req.on("end", () => {
        const call = JSON.parse(raw) as { method: string; params: { tablesOnly?: boolean } };
        if (call.method === "waiter.getState") {
          reads++;
          if (reads > 1 && !call.params.tablesOnly) writes.push("unexpected full refresh");
        }
        else writes.push(call.method);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ requestId: String(reads) }));
      });
    } else if (path.startsWith("/v1/waiter/requests/")) {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ status: "completed", result: {
        serverNow: new Date(serverNow).toISOString(), cashSessionId: "cash",
        validUntil: "CASH_CLOSE", waiter: { id: "waiter", name: "Ana" },
        tables, collectionTracking: true, waiterTableWorkflow: true,
        ...(reads === 1 ? { menu: { categories: [], products: [] } } : {}),
      } }));
    } else { res.statusCode = 404; res.end(); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Servidor de prueba sin puerto");
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    await page.addInitScript(() => {
      sessionStorage.setItem("waiter:tenant:v1", "test-tenant");
      sessionStorage.setItem("waiter:terminal:v1", "test-terminal");
      sessionStorage.setItem("waiter:session:v1", "test-token");
    });
    await page.goto(`http://127.0.0.1:${address.port}/waiter`);
    const tile = (state: string) => page.locator(`.table-tile[data-collection-state="${state}"]`);
    for (const [state, label] of [
      ["FREE", "Libre"], ["OCCUPIED", "Ocupada"], ["DUE", "Por cobrar"],
      ["PARTIAL", "Pago parcial"], ["PAID", "Cobrada"],
    ]) await expect(tile(state)).toContainText(label);
    await expect(tile("PARTIAL")).toContainText("Actualizar cuenta");
    await expect(tile("PAID").locator(".collection-clock")).toHaveCount(0);
    await expect(page.locator("#collectionSummary")).toContainText("Libres 1 · Ocupadas 2 · Por cobrar 2");
    for (const width of [280, 320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: test.info().outputPath("mozo-" + width + ".png"), fullPage: true });
    }
    await expect(page.locator("#collectionSummary")).toContainText(
      (170000 / 100).toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 }));
    await expect(tile("DUE").locator(".collection-clock")).not.toHaveClass(/is-late/);
    const dueFilter = page.locator('#tableFilters [data-filter="due"]');
    await dueFilter.click();
    await expect(dueFilter).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#otherTables .table-tile")).toHaveCount(2);
    await expect(tile("PAID")).toHaveCount(0);
    // Caja modifica la cuenta mientras el teléfono está en la lista.
    tables[2]!.collection = {
      state: "PARTIAL", balanceMinor: 60000, paidMinor: 60000, printedAt, needsReprint: true,
    };
    serverNow += 15000;
    await page.clock.fastForward(15000);
    await expect(tile("DUE")).toHaveCount(0);
    await expect(tile("PARTIAL")).toHaveCount(2);
    await expect(tile("PARTIAL").first()).toContainText("Actualizar cuenta");
    await expect(tile("PARTIAL").first().locator(".collection-clock")).toHaveClass(/is-late/);
    await expect(tile("PARTIAL").first().locator(".collection-clock")).toHaveCSS("color", "rgb(165, 30, 37)");
    await expect(page.locator("#collectionSummary")).toContainText(
      (110000 / 100).toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 0 }));
    expect(reads).toBeGreaterThan(1);
    expect(writes).toEqual([]);
    await page.locator('#tableFilters [data-filter="all"]').click();
    await expect(tile("PAID")).toBeVisible();
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
