import { test, expect, type Page } from "@playwright/test";
import { createServer } from "node:http";

test.use({ hasTouch: true });

type Rpc = { method: string; params?: Record<string, any>; requestId?: string };

/** Real waiter page with an in-process RPC endpoint; no Electron, network, or printer. */
async function openWaiter(page: Page, options: { printerReady?: boolean } = {}) {
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  const calls: Rpc[] = [];
  const tables = [
    { id: "table-12", number: 12, name: "Mesa 12", openOrderId: "order-12" },
    { id: "table-13", number: 13, name: "Mesa 13", openOrderId: null },
  ];
  const state = {
    serverNow: new Date().toISOString(), cashSessionId: "cash-test", validUntil: "CASH_CLOSE",
    waiter: { id: "waiter-1", name: "Ana" }, tables,
    printerReady: options.printerReady ?? false,
    menu: { halfAndHalfEnabled: true, categories: [{ id: "food", name: "Comidas" }], products: [
      { id: "emp", name: "Empanada", categoryId: "food", priceMinor: 900 },
      { id: "muzza", name: "Pizza Muzzarella", categoryId: "food", priceMinor: 1200, halfAndHalfGroupId: "pizza", halfAndHalfPricingMode: "HALF_PLUS_HALF" },
      { id: "napo", name: "Pizza Napolitana", categoryId: "food", priceMinor: 1400, halfAndHalfGroupId: "pizza", halfAndHalfPricingMode: "HALF_PLUS_HALF" },
      { id: "fuga", name: "Pizza Fugazza", categoryId: "food", priceMinor: 1300, halfAndHalfGroupId: "pizza", halfAndHalfPricingMode: "HALF_PLUS_HALF" },
    ] },
    waiterTableWorkflow: true,
  };
  const tableDetails: Record<string, unknown> = {
    "table-12": { tableId: "table-12", orderId: "order-12", items: [{ id: "old-1", name: "Empanada previa", quantity: 2, note: "sin picante" }], canPrint: options.printerReady ?? false, canReprint: options.printerReady ?? false },
    "table-13": { tableId: "table-13", orderId: null, items: [], canPrint: false, canReprint: false },
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    res.setHeader("content-type", "text/html; charset=utf-8");
    if (url.pathname === "/waiter") { res.end(waiterHtml); return; }
    if (url.pathname === "/v1/waiter/rpc" && req.method === "POST") {
      let raw = "";
      req.on("data", chunk => raw += chunk);
      req.on("end", () => {
        const call = JSON.parse(raw) as Rpc;
        calls.push(call);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ requestId: call.requestId ?? `req-${calls.length}` }));
      });
      return;
    }
    if (url.pathname.startsWith("/v1/waiter/requests/")) {
      const id = url.pathname.split("/").pop()!;
      const call = calls.find(c => c.requestId === id) ?? calls[Number(id.replace("req-", "")) - 1];
      let result: any = { ok: true };
      if (call?.method === "waiter.getState") result = state;
      if (call?.method === "waiter.getTable") result = tableDetails[String(call.params?.tableId)];
      if (call?.method === "waiter.submitBatch") result = {
        requestId: call.requestId, orderId: "order-12", status: call.params?.printMode === "NONE" ? "RECORDED" : "PRINTED",
        acceptedLineIds: (call.params?.lines ?? []).map((line: any) => line.lineId),
      };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ status: "completed", result }));
      return;
    }
    res.statusCode = 404; res.end("Not found");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server address");
  await page.addInitScript(() => {
    sessionStorage.setItem("waiter:tenant:v1", "test-tenant");
    sessionStorage.setItem("waiter:terminal:v1", "test-terminal");
    sessionStorage.setItem("waiter:session:v1", "test-token");
  });
  await page.route("**/v1/waiter/**", route => route.continue());
  await page.goto(`http://127.0.0.1:${address.port}/waiter`);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator("#tableNumber")).toBeVisible();
  return { server, calls, tables };
}

async function closeServer(server: ReturnType<typeof createServer>) {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
}

async function selectTable(page: Page, number = "12") {
  await page.locator("#tableNumber").fill(number);
  await page.locator("#openTableNumber").click();
  await expect(page.locator("#openMenu")).toBeVisible();
}

test("a 320 px: editar una unidad desde revisión, cancelar impresión y recargar conserva el pedido", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await page.setViewportSize({ width: 320, height: 660 });
    await selectTable(page);
    await page.locator("#openMenu").click();
    const add = page.getByRole("button", { name: "Agregar Empanada", exact: true });
    await add.click();
    await add.click();
    await page.locator("#reviewOrder").click();
    await page.getByRole("button", { name: "Editar nota de Empanada", exact: true }).click();
    await page.getByLabel("Observaciones", { exact: true }).fill("Sin sal");
    await page.getByRole("button", { name: "Guardar nota", exact: true }).click();
    await expect(page.locator("#draft .line")).toHaveCount(2);
    await expect(page.locator("#draftUnits")).toHaveText("2 unidades");
    await page.locator("#send").click();
    await page.locator("#scopeFull").click();
    await expect(page.locator("#scopeFull")).toHaveAttribute("aria-pressed", "true");
    await page.locator("#scopeCancel").click();
    await page.locator("#send").click();
    await page.context().setOffline(true);
    await expect(page.locator("#printDialog")).toBeHidden();
    await expect(page.locator("#confirmOnly")).toBeDisabled();
    await expect(page.locator("#draftUnits")).toHaveText("2 unidades");
    await page.context().setOffline(false);
    await expect(page.locator("#confirmOnly")).toBeEnabled();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
    await page.reload();
    await expect(page.locator("#draftCard")).toBeVisible();
    await expect(page.locator("#stageTable")).toHaveText("Mesa 12");
    await expect(page.locator("#draftUnits")).toHaveText("2 unidades");
    await expect(page.getByRole("button", { name: "Editar nota de Empanada: Sin sal" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.locator("#confirmOnly").click();
    await expect(page.locator("#printStatus")).toHaveText(/registrado.*sin impresión/i);
    const submissions = calls.filter(c => c.method === "waiter.submitBatch");
    expect(submissions).toHaveLength(1);
    expect(submissions[0].params?.printMode).toBe("NONE");
    expect(submissions[0].params?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "emp", quantity: 1, note: "" }),
      expect.objectContaining({ productId: "emp", quantity: 1, note: "Sin sal" }),
    ]));
  } finally { await closeServer(server); }
});

test("modern waiter keeps prior consumption read-only, preserves the draft through review, and blocks a table switch", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  try {
    await selectTable(page);
    await expect(page.locator("#tableSummary")).toBeVisible();
    await expect(page.locator("#tableSummary")).toContainText("Empanada previa");
    await page.locator("#openMenu").click();

    // Same product with an annotation must stay a separate unit, never quantity × 2.
    await page.getByRole("button", { name: "Agregar Empanada", exact: true }).click();
    await page.getByRole("button", { name: "Observaciones: Empanada", exact: true }).click();
    const dialog = page.locator("#itemDialog");
    await dialog.getByLabel("Observaciones").fill("Sin cebolla");
    await dialog.getByRole("button", { name: "Guardar nota", exact: true }).click();
    await page.getByRole("button", { name: "Agregar Empanada", exact: true }).click();
    await expect(page.locator("#draftCard")).toContainText("Empanada");
    await expect(page.locator("#draftCard")).toContainText("Sin cebolla");
    await expect(page.locator("#draftCard")).toContainText("× 1");
    await expect(page.locator("#draftCard")).not.toContainText("× 2");

    // Compatible half-and-half pizza; note remains attached to that single line.
    await page.getByRole("button", { name: "Mitad y mitad: Pizza Muzzarella", exact: true }).click();
    await dialog.getByLabel("Otra mitad", { exact: true }).selectOption("napo");
    await dialog.getByRole("button", { name: "Agregar al pedido", exact: true }).click();
    await page.getByRole("button", { name: "Observaciones: Pizza Muzzarella", exact: true }).click();
    await dialog.getByLabel("Observaciones").fill("Bien cocida");
    await dialog.getByRole("button", { name: "Guardar nota", exact: true }).click();

    await page.locator("#reviewOrder").click();
    await expect(page.locator("#draftCard")).toBeVisible();
    await expect(page.locator("#reviewHistory")).toBeVisible();
    await expect(page.locator("#reviewHistory")).toContainText("Empanada previa");
    await expect(page.locator("#reviewHistory")).not.toContainText("Sin cebolla");
    await expect(page.locator("#reviewHistory").locator("button, input, textarea, select")).toHaveCount(0);
    await expect(page.locator("button.edit-line-note").filter({ hasText: "Sin cebolla" })).toBeVisible();
    await page.locator("#stageBack").click();
    await expect(page.locator("#products")).toBeVisible();
    await expect(page.locator("#draftCard")).toContainText("Sin cebolla");
    await expect(page.locator("#draftCard")).toContainText("Pizza Napolitana");

    // Do not fill the disabled/hidden lookup control: the pending draft itself locks table switching.
    await expect.poll(async () => {
      const input = page.locator("#tableNumber"), submit = page.locator("#openTableNumber");
      return (await input.isDisabled() || !await input.isVisible()) && (await submit.isDisabled() || !await submit.isVisible());
    }).toBe(true);
    expect(calls.filter(c => c.method === "waiter.getTable").map(c => c.params?.tableId)).toContain("table-12");
    expect(calls.some(c => c.method === "waiter.getTable" && c.params?.tableId === "table-13")).toBe(false);
    expect(calls.some(c => c.method === "waiter.reprintTable")).toBe(false);
  } finally { await closeServer(server); }
});

test("modern confirmation without printer sends NONE with exact annotated lines and no reprint", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: false });
  try {
    await selectTable(page);
    await page.locator("#openMenu").click();
    await page.getByRole("button", { name: "Agregar Empanada", exact: true }).click();
    await page.getByRole("button", { name: "Observaciones: Empanada", exact: true }).click();
    const dialog = page.locator("#itemDialog");
    await dialog.getByLabel("Observaciones").fill("Para llevar");
    await dialog.getByRole("button", { name: "Guardar nota", exact: true }).click();
    await page.getByRole("button", { name: "Agregar Empanada", exact: true }).click();
    await page.locator("#reviewOrder").click();
    await expect(page.locator("button.edit-line-note").filter({ hasText: "Para llevar" })).toBeVisible();
    await expect(page.locator("#confirmOnly")).toHaveText("Confirmar sin imprimir");
    await expect(page.locator("#send")).toBeHidden();
    await page.locator("#confirmOnly").click();
    await expect.poll(() => calls.filter(c => c.method === "waiter.submitBatch").length).toBe(1);
    const submission = calls.find(c => c.method === "waiter.submitBatch")!;
    expect(submission.params?.printMode).toBe("NONE");
    expect(submission.params?.tableId).toBe("table-12");
    expect(submission.params?.lines).toHaveLength(2);
    expect(submission.params?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "emp", quantity: 1, note: "Para llevar", lineId: expect.any(String) }),
      expect.objectContaining({ productId: "emp", quantity: 1, lineId: expect.any(String) }),
    ]));
    expect(new Set(submission.params?.lines.map((line: any) => line.lineId)).size).toBe(2);
    expect(calls.some(c => c.method === "waiter.reprintTable")).toBe(false);
    await expect(page.locator("#printStatus")).toBeVisible();
    await expect(page.locator("#printStatus")).toContainText(/confirmado|registrado/i);
  } finally { await closeServer(server); }
});

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 660 }]) {
  for (const printerReady of [false, true]) {
    test(`same-position double tap (${viewport.width}x${viewport.height}, printer ${printerReady ? "ready" : "off"}) never confirms; intentional tap sends`, async ({ page }) => {
      const { server, calls } = await openWaiter(page, { printerReady });
      try {
        await page.setViewportSize(viewport);
        await selectTable(page);
        await page.locator("#openMenu").click();
        await page.getByRole("button", { name: "Agregar Empanada", exact: true }).click();
        const review = page.locator("#reviewOrder");
        const box = await review.boundingBox();
        expect(box).not.toBeNull();

        // Reproduce two taps at the same physical point, like a finger that lands on
        // the confirmation control after the view changes under it.
        await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await expect(page.locator("#confirmOnly")).toBeVisible();
        await page.waitForTimeout(130);
        await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await page.waitForTimeout(260);
        expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);

        // A fresh intentional touch after the tap interval submits immediately.
        const confirmBox = await page.locator("#confirmOnly").boundingBox();
        expect(confirmBox).not.toBeNull();
        await page.touchscreen.tap(confirmBox!.x + confirmBox!.width / 2, confirmBox!.y + confirmBox!.height / 2);
        await expect.poll(() => calls.filter(c => c.method === "waiter.submitBatch").length).toBe(1);
        expect(calls.find(c => c.method === "waiter.submitBatch")?.params?.printMode).toBe("NONE");
      } finally {
        await closeServer(server);
      }
    });
  }
}

test("with printer, choosing print scope alone does not submit; final scope submit sends FULL and IDs", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await selectTable(page);
    await page.locator("#openMenu").click();
    await page.getByRole("button", { name: "Agregar Empanada", exact: true }).click();
    const dialog = page.locator("#itemDialog");
    await page.getByRole("button", { name: "Mitad y mitad: Pizza Muzzarella", exact: true }).click();
    await dialog.getByLabel("Otra mitad", { exact: true }).selectOption("napo");
    await dialog.getByRole("button", { name: "Agregar al pedido", exact: true }).click();
    await page.getByRole("button", { name: "Observaciones: Pizza Muzzarella", exact: true }).click();
    await dialog.getByLabel("Observaciones").fill("Bien cocida");
    await dialog.getByRole("button", { name: "Guardar nota", exact: true }).click();
    await page.locator("#reviewOrder").click();
    await expect(page.locator("button.edit-line-note").filter({ hasText: "Bien cocida" })).toBeVisible();
    await expect(page.locator("#send")).toHaveText("Elegir qué imprimir");
    await page.locator("#send").click();
    await expect(page.locator("#scopeFull")).toBeVisible();
    await expect(page.locator("#scopeAdded")).toBeVisible();
    await page.locator("#scopeFull").click();
    await expect(page.locator("#scopeSubmit")).toBeVisible();
    expect(calls.some(c => c.method === "waiter.submitBatch")).toBe(false);
    await page.locator("#scopeSubmit").click();
    await expect.poll(() => calls.filter(c => c.method === "waiter.submitBatch").length).toBe(1);
    const submission = calls.find(c => c.method === "waiter.submitBatch")!;
    expect(submission.params?.printMode).toBe("FULL");
    expect(submission.params?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "emp", quantity: 1, lineId: expect.any(String) }),
      expect.objectContaining({ productId: "muzza", secondProductId: "napo", quantity: 1, note: "Bien cocida", lineId: expect.any(String) }),
    ]));
    expect(calls.some(c => c.method === "waiter.reprintTable")).toBe(false);
  } finally { await closeServer(server); }
});
