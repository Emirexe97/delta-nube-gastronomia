import { test, expect, type Page } from "@playwright/test";
import { createServer } from "node:http";

test.use({ hasTouch: true });

type Rpc = { method: string; params?: Record<string, any>; requestId?: string };

/** Real waiter page with an in-process RPC endpoint; no Electron, network, or printer. */
async function openWaiter(page: Page, options: { printerReady?: boolean; emptyTable?: boolean } = {}) {
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  const calls: Rpc[] = [];
  const tables = [
    { id: "table-12", number: 12, name: "Mesa 12", openOrderId: "order-12", servedByMe: true },
    { id: "table-13", number: 13, name: "Mesa 13", openOrderId: options.emptyTable ? null : "order-13", servedByMe: false },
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
    "table-13": { tableId: "table-13", orderId: tables[1].openOrderId, items: [], canPrint: options.printerReady ?? false, canReprint: false },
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
        requestId: call.requestId, orderId: call.params?.tableId === "table-13" ? "order-13" : "order-12", status: call.params?.printMode === "NONE" ? "RECORDED" : "PRINTED",
        acceptedLineIds: (call.params?.lines ?? []).map((line: any) => line.lineId),
      };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ status: "completed", result }));
      return;
    }
    res.statusCode = 404; res.end("Not found");
  });
  const listen = async () => {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    return server.address();
  };
  let address = await listen();
  // Windows can assign this browser-blocked port to the local test server.
  while (address && typeof address !== "string" && address.port === 10080) {
    await closeServer(server);
    address = await listen();
  }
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
  return { server, calls, tables, tableDetails };
}

async function closeServer(server: ReturnType<typeof createServer>) {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
}

async function selectTable(page: Page, number = "12") {
  await page.locator("#tableNumber").fill(number);
  await page.locator("#tableNumber").press("Enter");
  await expect(page.locator("#menuCard")).toBeVisible();
}

const addEmpanada = (page: Page) => page.getByRole("button", { name: "Agregar Empanada", exact: true });
const noteEmpanada = (page: Page) => page.getByRole("button", { name: "Observaciones: Empanada", exact: true });

async function review(page: Page) {
  await page.locator("#reviewOrder").tap();
  await expect(page.locator("#draftCard")).toBeVisible();
}

test("mesas ordenadas, filtros, búsqueda y acceso directo a la carta", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    const tiles = page.locator("#otherTables .table-tile");
    await expect(tiles).toHaveCount(2);
    await expect(tiles.nth(0)).toHaveAttribute("aria-label", "Mesa 12");
    await expect(tiles.nth(1)).toHaveAttribute("aria-label", "Mesa 13");
    await expect(tiles.nth(0)).toHaveClass(/is-mine/);
    const filters = page.locator("#tableFilters");
    await filters.getByRole("button", { name: "Mis mesas", exact: true }).tap();
    await expect(tiles).toHaveCount(1);
    await filters.getByRole("button", { name: "Todas", exact: true }).tap();
    await page.locator("#tableNumber").fill("13");
    await expect(tiles).toHaveCount(1);
    await expect(tiles).toHaveAttribute("aria-label", "Mesa 13");
    await page.locator("#tableNumber").fill("");
    await page.getByRole("button", { name: "Mesa 12", exact: true }).tap();
    await expect(page.locator("#menuCard")).toBeVisible();
    await expect(page.locator("#catalogTitle")).toHaveText("¿Qué te pidieron?");
    await page.locator("#catalogHistory summary").tap();
    await expect(page.locator("#tableSummary")).toContainText("Empanada previa");
    expect(calls.some(c => c.method === "waiter.getTable" && c.params?.tableId === "table-12")).toBe(true);
    expect(calls.some(c => c.method === "waiter.submitBatch")).toBe(false);
  } finally { await closeServer(server); }
});

test("cuatro toques en mesa sin pedido: nombre, revisión e impresión de lo nuevo", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true, emptyTable: true });
  try {
    await page.getByRole("button", { name: "Mesa 13", exact: true }).tap();
    await page.locator(".product-name").filter({ hasText: "Empanada" }).tap();
    await page.locator("#reviewOrder").tap();
    await expect(page.locator("#stageTable")).toHaveText("Mesa 13");
    await expect(page.locator("#printChoice")).toHaveText("Solo lo nuevo");
    await expect(page.locator("#printDialog")).toBeHidden();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
    // Stay outside the deliberate same-position double-tap guard.
    await page.waitForTimeout(900);
    await page.locator("#send").tap();
    await expect(page.locator("#receiptTitle")).toHaveText("Pedido confirmado · Mesa 13");
    const sends = calls.filter(c => c.method === "waiter.submitBatch");
    expect(sends).toHaveLength(1);
    expect(sends[0].params).toMatchObject({
      tableId: "table-13", printMode: "ADDED", lines: [{ productId: "emp", quantity: 1 }],
    });
    await page.locator("#backToTables").tap();
    await expect(page.locator("#tableChooser")).toBeVisible();
    await expect(page.locator("#otherTables .has-draft")).toHaveCount(0);
  } finally { await closeServer(server); }
});

test("corregir en carta, personalizar unidades y retomar conserva el borrador", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await page.setViewportSize({ width: 320, height: 568 });
    await selectTable(page);
    await expect(page.locator("#productSearch")).not.toBeFocused();
    await addEmpanada(page).tap();
    await addEmpanada(page).tap();
    await expect(page.locator("#products .product").filter({ hasText: "Empanada" }).locator(".product-count")).toHaveText(/2/);
    await page.getByRole("button", { name: "Restar una unidad de Empanada" }).tap();
    await noteEmpanada(page).tap();
    await page.locator("#itemNote").fill("Sin sal");
    await page.locator("#saveItem").tap();
    await addEmpanada(page).tap();
    await expect(page.locator("#products .product").filter({ hasText: "Empanada" }).locator(".remove-unit")).toBeHidden();
    await review(page);
    await expect(page.locator("#draftUnits")).toHaveText("2 unidades");
    await expect(page.locator("#draft .line")).toHaveCount(2);
    await expect(page.locator("#draft")).toContainText("Sin sal");
    await page.locator("#parkDraft").tap();
    await expect(page.locator("#otherTables .has-draft")).toHaveAccessibleName("Mesa 12");
    await page.reload();
    await page.locator("#otherTables .has-draft").tap();
    await expect(page.locator("#menuCard")).toBeVisible();
    await review(page);
    await expect(page.locator("#draftUnits")).toHaveText("2 unidades");
    await expect(page.locator("#draft")).toContainText("Sin sal");
    expect(calls.some(c => ["waiter.submitBatch", "waiter.reprintTable"].includes(c.method))).toBe(false);
  } finally { await closeServer(server); }
});

test("editar una unidad desde revisión y confirmar sin impresora conserva notas exactas", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  try {
    await selectTable(page);
    await addEmpanada(page).tap();
    await addEmpanada(page).tap();
    await review(page);
    await page.getByRole("button", { name: "Editar nota de Empanada", exact: true }).tap();
    await page.getByLabel("Observaciones", { exact: true }).fill("Sin sal");
    await page.locator("#saveItem").tap();
    await expect(page.locator("#draft .line")).toHaveCount(2);
    await expect(page.locator("#draftUnits")).toHaveText("2 unidades");
    await expect(page.locator("#send")).toBeHidden();
    await page.locator("#confirmOnly").click();
    await expect(page.locator("#printStatus")).toContainText(/confirmado|registrado/i);
    const sent = calls.filter(c => c.method === "waiter.submitBatch");
    expect(sent).toHaveLength(1);
    expect(sent[0].params?.printMode).toBe("NONE");
    expect(sent[0].params?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "emp", quantity: 1, note: "" }),
      expect.objectContaining({ productId: "emp", quantity: 1, note: "Sin sal" }),
    ]));
    await expect(page.locator("#printCard")).toBeVisible();
  } finally { await closeServer(server); }
});

test("opciones de impresión no envían; confirmar imprime el alcance elegido", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await selectTable(page);
    await addEmpanada(page).tap();
    await review(page);
    await page.locator("#changePrint").tap();
    await expect(page.locator("#printDialog")).toBeVisible();
    await page.locator("#scopeFull").tap();
    await expect(page.locator("#printDialog")).toBeHidden();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
    await page.locator("#send").tap();
    await expect(page.locator("#printCard")).toBeVisible();
    const sent = calls.filter(c => c.method === "waiter.submitBatch");
    expect(sent).toHaveLength(1);
    expect(sent[0].params).toMatchObject({ tableId: "table-12", printMode: "FULL" });
    await expect(page.locator("#backToTables")).toBeVisible();
    await expect(page.locator("#keepTable")).toBeVisible();
    await page.locator("#backToTables").tap();
    await expect(page.locator("#tableChooser")).toBeVisible();
  } finally { await closeServer(server); }
});

test("corregir una mesa equivocada, volver y recuperar sin mezclar borradores", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  try {
    // Una mesa ajena también se abre directamente; no se transfiere el pedido.
    await page.getByRole("button", { name: "Mesa 13", exact: true }).tap();
    await expect(page.locator("#menuCard")).toBeVisible();
    for (let i = 0; i < 4; i++) await addEmpanada(page).tap();
    await expect(page.locator("#products .product").filter({ hasText: "Empanada" }).locator(".product-count")).toHaveText(/4/);
    await page.locator("#stageBack").tap();
    await expect(page.locator("#tableChooser")).toBeVisible();
    await page.locator("#tableFilters").getByRole("button", { name: "Sin enviar", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Mesa 13", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mesa 13", exact: true })).toHaveClass(/has-draft/);
    await selectTable(page, "12");
    await expect(page.locator("#reviewOrder")).toBeDisabled();
    await addEmpanada(page).tap();
    await review(page);
    await page.locator("#parkDraft").tap();
    await page.getByRole("button", { name: "Mesa 13", exact: true }).tap();
    await expect(page.locator("#menuCard")).toBeVisible();
    await review(page);
    await expect(page.locator("#draftUnits")).toHaveText("4 unidades");
    await expect(page.locator("#draft .line")).toHaveCount(1);
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
    expect(calls.filter(c => c.method === "waiter.getTable").map(c => c.params?.tableId))
      .toEqual(expect.arrayContaining(["table-12", "table-13"]));
  } finally { await closeServer(server); }
});

test("atrás del navegador cierra diálogos y vuelve de revisión a carta y mesas", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await selectTable(page);
    await addEmpanada(page).tap();
    await noteEmpanada(page).tap();
    await page.goBack();
    await expect(page.locator("#itemDialog")).toBeHidden();
    await review(page);
    await page.locator("#changePrint").tap();
    await page.goBack();
    await expect(page.locator("#printDialog")).toBeHidden();
    await expect(page.locator("#app")).toHaveAttribute("data-stage", "review");
    await page.goBack();
    await expect(page.locator("#menuCard")).toBeVisible();
    await page.goBack();
    await expect(page.locator("#tableChooser")).toBeVisible();
    await page.locator("#otherTables .has-draft").tap();
    await review(page);
    await expect(page.locator("#draftUnits")).toHaveText("1 unidad");
    expect(calls.some(c => ["waiter.submitBatch", "waiter.reprintTable"].includes(c.method))).toBe(false);
  } finally { await closeServer(server); }
});

test("confirmación en otra pestaña invalida la revisión anterior", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  const other = await page.context().newPage();
  try {
    await selectTable(page);
    await addEmpanada(page).tap();
    await review(page);
    await other.goto(page.url());
    await expect(other.locator("#draftCard")).toBeVisible();
    await other.locator("#confirmOnly").tap();
    await expect(other.locator("#printCard")).toBeVisible();
    await page.bringToFront();
    await expect(page.locator("#menuCard")).toBeVisible();
    await expect(page.locator("#reviewOrder")).toBeDisabled();
    await page.locator("#stageBack").tap();
    await expect(page.locator("#tableChooser")).toBeVisible();
    await expect(page.locator("#draftList button")).toHaveCount(0);
    await page.reload();
    await expect(page.locator("#tableChooser")).toBeVisible();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(1);
  } finally { await other.close(); await closeServer(server); }
});

test("pedido cambiado o mesa ausente bloquean confirmar sin perder el borrador", async ({ page }) => {
  const { server, calls, tables, tableDetails } = await openWaiter(page);
  try {
    await selectTable(page);
    await addEmpanada(page).tap();
    await review(page);
    Object.assign(tableDetails["table-12"] as object, { orderId: "new-order" });
    await page.reload();
    await expect(page.locator("#draftCard")).toBeVisible();
    await expect(page.locator("#reviewNotice")).toContainText("cambió");
    await expect(page.locator("#confirmOnly")).toBeDisabled();
    tables.shift();
    await page.reload();
    await expect(page.locator("#reviewNotice")).toContainText("no está disponible");
    await expect(page.locator("#confirmOnly")).toBeDisabled();
    await page.locator("#stageBack").tap();
    await expect(page.locator("#draftList button")).toContainText("Mesa 12");
    await selectTable(page, "13");
    await expect(page.locator("#reviewOrder")).toBeDisabled();
    await page.locator("#stageBack").tap();
    await page.locator("#draftList button").tap();
    await expect(page.locator("#draftUnits")).toHaveText("1 unidad");
    await expect(page.locator("#confirmOnly")).toBeDisabled();
    expect(calls.some(c => c.method === "waiter.submitBatch")).toBe(false);
  } finally { await closeServer(server); }
});

test("mitad y mitad y notas se envían como una sola línea con alcance ADDED", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await selectTable(page);
    await addEmpanada(page).tap();
    await page.getByRole("button", { name: "Mitad y mitad: Pizza Muzzarella", exact: true }).tap();
    const dialog = page.locator("#itemDialog");
    await dialog.getByLabel("Otra mitad", { exact: true }).selectOption("napo");
    await dialog.locator("#saveItem").tap();
    await page.getByRole("button", { name: "Observaciones: Pizza Muzzarella", exact: true }).tap();
    await dialog.getByLabel("Observaciones").fill("Bien cocida");
    await dialog.locator("#saveItem").tap();
    await review(page);
    await expect(page.locator("#draft")).toContainText("Bien cocida");
    await page.locator("#changePrint").tap();
    await page.locator("#scopeAdded").tap();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
    await page.locator("#send").tap();
    await expect(page.locator("#printCard")).toBeVisible();
    const sent = calls.find(c => c.method === "waiter.submitBatch")!;
    expect(sent.params?.printMode).toBe("ADDED");
    expect(sent.params?.lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ productId: "emp", quantity: 1, lineId: expect.any(String) }),
      expect.objectContaining({ productId: "muzza", secondProductId: "napo", quantity: 1, note: "Bien cocida" }),
    ]));
  } finally { await closeServer(server); }
});

test("reimpresión requiere confirmar el alcance y no agrega productos", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await selectTable(page);
    await page.locator("#catalogHistory summary").tap();
    await page.locator("#reprint").tap();
    await expect(page.locator("#scopeSubmit")).toBeVisible();
    await page.locator("#scopeFull").tap();
    expect(calls.some(c => c.method === "waiter.reprintTable")).toBe(false);
    await page.locator("#scopeSubmit").tap();
    await expect.poll(() => calls.filter(c => c.method === "waiter.reprintTable").length).toBe(1);
    expect(calls.find(c => c.method === "waiter.reprintTable")?.params)
      .toMatchObject({ tableId: "table-12", orderId: "order-12", scope: "FULL" });
    expect(calls.some(c => c.method === "waiter.submitBatch")).toBe(false);
  } finally { await closeServer(server); }
});

test("elegir no imprimir no confirma y la desconexión bloquea el envío", async ({ page }) => {
  const { server, calls } = await openWaiter(page, { printerReady: true });
  try {
    await selectTable(page);
    await addEmpanada(page).tap();
    await review(page);
    await page.locator("#changePrint").tap();
    await page.locator("#scopeNone").tap();
    await expect(page.locator("#printDialog")).toBeHidden();
    await expect(page.locator("#confirmOnly")).toBeVisible();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
    await page.context().setOffline(true);
    await expect(page.locator("#confirmOnly")).toBeDisabled();
    await expect(page.locator("#draftUnits")).toHaveText("1 unidad");
    await page.context().setOffline(false);
    await expect(page.locator("#confirmOnly")).toBeEnabled();
    await page.reload();
    await expect(page.locator("#draftCard")).toBeVisible();
    await page.locator("#changePrint").tap();
    await page.locator("#scopeNone").tap();
    await page.locator("#confirmOnly").tap();
    await expect(page.locator("#printCard")).toBeVisible();
    const sent = calls.filter(c => c.method === "waiter.submitBatch");
    expect(sent).toHaveLength(1);
    expect(sent[0].params?.printMode).toBe("NONE");
  } finally { await page.context().setOffline(false); await closeServer(server); }
});

for (const printerReady of [false, true]) {
  test(`doble toque en revisión no confirma aunque se demore la transición (impresora ${printerReady})`, async ({ page }) => {
    const { server, calls } = await openWaiter(page, { printerReady });
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await selectTable(page);
      await addEmpanada(page).tap();
      const box = (await page.locator("#reviewOrder").boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      const submit = page.locator(printerReady ? "#send" : "#confirmOnly");
      const sends = () => calls.filter(c => c.method === "waiter.submitBatch").length;
      await page.touchscreen.tap(x, y);
      await expect(submit).toBeVisible();
      // Check that the same point really hits the new action, not empty space.
      expect(await submit.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), { x, y })).toBe(true);
      await page.waitForTimeout(335);
      await page.touchscreen.tap(x + 3, y - 2);
      await page.waitForTimeout(200);
      expect(sends()).toBe(0);
      await expect(submit).toBeEnabled();
      await submit.tap();
      await expect.poll(sends).toBe(1);
    } finally { await closeServer(server); }
  });
}

for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 660 }]) {
  for (const printerReady of [false, true]) {
    test(`doble toque en revisión no confirma (${viewport.width}, impresora ${printerReady})`, async ({ page }) => {
      const { server, calls } = await openWaiter(page, { printerReady });
      try {
        await page.setViewportSize(viewport);
        await selectTable(page);
        await addEmpanada(page).tap();
        const box = await page.locator("#reviewOrder").boundingBox();
        expect(box).not.toBeNull();
        const x = box!.x + box!.width / 2, y = box!.y + box!.height / 2;
        await page.touchscreen.tap(x, y);
        await expect(page.locator("#draftCard")).toBeVisible();
        await page.waitForTimeout(130);
        await page.touchscreen.tap(x, y);
        await page.waitForTimeout(260);
        expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
        await page.locator(printerReady ? "#send" : "#confirmOnly").tap();
        await expect.poll(() => calls.filter(c => c.method === "waiter.submitBatch").length).toBe(1);
        expect(calls.find(c => c.method === "waiter.submitBatch")?.params?.printMode).toBe(printerReady ? "ADDED" : "NONE");
      } finally { await closeServer(server); }
    });
  }
}
