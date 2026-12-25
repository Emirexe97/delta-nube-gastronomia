import { test, expect } from "@playwright/test";
import { createServer } from "node:http";

type Rpc = { method: string; params?: Record<string, unknown> };

async function openWaiter(page: import("@playwright/test").Page, workflow = true) {
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  const calls: Rpc[] = [];
  const table = {
    tableId: "table-12",
    orderId: "order-12",
    items: [{ name: "Empanada previa", quantity: 2, note: "sin picante" }],
    canPrint: true,
    canReprint: true,
  };
  const state = {
    serverNow: new Date().toISOString(), cashSessionId: "test-cash", validUntil: "CASH_CLOSE",
    waiter: { id: "waiter-1", name: "Ana" },
    tables: [{ id: "table-12", number: 12, name: "Mesa 12", openOrderId: "order-12" }],
    menu: { categories: [{ id: "food", name: "Comidas" }], products: [{ id: "dish", name: "Milanesa" }] },
    ...(workflow ? { waiterTableWorkflow: true } : {}),
  };
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    res.setHeader("content-type", "text/html; charset=utf-8");
    if (url.pathname === "/waiter") { res.end(waiterHtml); return; }
    if (url.pathname === "/v1/waiter/rpc" && req.method === "POST") {
      let raw = "";
      req.on("data", (chunk) => raw += chunk);
      req.on("end", () => {
        const call = JSON.parse(raw) as Rpc;
        calls.push(call);
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ requestId: `request-${calls.length}` }));
      });
      return;
    }
    if (url.pathname.startsWith("/v1/waiter/requests/")) {
      const call = calls[Number(url.pathname.split("-").at(-1)) - 1];
      res.setHeader("content-type", "application/json");
      const result = call?.method === "waiter.getState" ? state
        : call?.method === "waiter.getTable" ? table
        : call?.method === "waiter.submitBatch" ? {requestId: call.params?.requestId, orderId: table.orderId,
          status: call.params?.printMode === "NONE" ? "RECORDED" : "PRINTED",
          acceptedLineIds: (call.params?.lines as Array<{lineId:string}>).map(line => line.lineId)}
        : { ok: true };
      res.end(JSON.stringify({ status: "completed", result }));
      return;
    }
    res.statusCode = 404; res.end("Not found");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server");
  await page.addInitScript(() => {
    sessionStorage.setItem("waiter:tenant:v1", "test-tenant");
    sessionStorage.setItem("waiter:terminal:v1", "test-terminal");
    sessionStorage.setItem("waiter:session:v1", "test-token");
  });
  await page.route("**/v1/waiter/**", (route) => route.continue());
  await page.goto(`http://127.0.0.1:${address.port}/waiter`);
  await page.locator(workflow ? "#tableNumber" : "#table").waitFor();
  return { server, calls };
}

test("el flujo de mesa QR separa consumos previos, borrador e impresión por alcance", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  try {
    await page.locator("#tableNumber").fill("12");
    await page.locator("#tableNumber").press("Enter");
    await expect.poll(() => calls.some((call) => call.method === "waiter.getTable" && call.params?.tableId === "table-12")).toBe(true);
    await page.locator("#catalogHistory summary").click();
    await expect(page.locator("#tableSummary")).toContainText("Empanada previa");
    await expect(page.locator("#draft")).not.toContainText("Empanada previa");

    await expect(page.locator("#menuCard")).toBeVisible();
    const add = page.locator(".product-name").filter({ hasText: "Milanesa" });
    await expect(add).toBeVisible();
    await add.click();
    await page.locator("#reviewOrder").click();
    await expect(page.locator("#draftCard")).toBeVisible();
    await expect(page.locator("#send")).toBeEnabled();
    await expect(page.locator("#confirmOnly")).toHaveText("Confirmar sin imprimir");
    await page.locator("#changePrint").click();
    await expect(page.locator("#scopeFull")).toBeVisible();
    await expect(page.locator("#scopeAdded")).toBeVisible();
    await page.locator("#scopeAdded").click();
    await expect(page.locator("#printDialog")).toBeHidden();
    await page.locator("#send").click();
    await expect.poll(() => calls.filter((call) => call.method === "waiter.submitBatch").at(-1)?.params?.printMode).toBe("ADDED");

    await expect(page.locator("#printCard")).toBeVisible();
    await page.locator("#keepTable").click();
    await expect(page.locator("#menuCard")).toBeVisible();
    await page.locator(".product-name").filter({ hasText: "Milanesa" }).click();
    await page.locator("#reviewOrder").click();
    await page.locator("#changePrint").click();
    await expect(page.locator("#scopeFull")).toBeVisible();
    await page.locator("#scopeFull").click();
    await expect(page.locator("#printDialog")).toBeHidden();
    await page.locator("#send").click();
    await expect.poll(() => calls.filter((call) => call.method === "waiter.submitBatch").at(-1)?.params?.printMode).toBe("FULL");

    await expect(page.locator("#printCard")).toBeVisible();
    await page.locator("#keepTable").click();
    await page.locator("#catalogHistory summary").click();
    await page.locator("#reprint").click();
    await expect(page.locator("#scopeFull")).toBeVisible();
    await page.locator("#scopeAdded").click();
    await page.locator("#scopeSubmit").click();
    await expect.poll(() => calls.filter((call) => call.method === "waiter.reprintTable").at(-1)?.params?.scope).toBe("ADDED");
  } finally {
    await page.close(); server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("caja ocupada: recupera mesa y comprueba la tanda sin repetirla ni pedir PIN", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  let reads = 0, writes = 0, checks = 0;
  let saved: Rpc | undefined;
  try {
    await page.route("**/v1/waiter/rpc", async route => {
      const call = route.request().postDataJSON() as Rpc;
      const busy = () => route.fulfill({status:429, json:{error:"queue_full"}});
      if (call.method === "waiter.getTable" && ++reads === 1) return busy();
      if (call.method === "waiter.submitBatch") {
        writes++;
        saved = call;
        return route.abort("connectionreset");
      }
      if (call.method === "waiter.getBatch") {
        if (++checks === 1) return busy();
        expect(call.params?.requestId).toBe(saved?.params?.requestId);
        return route.fulfill({status:202,json:{requestId:"confirmed-by-pos"}});
      }
      return route.continue();
    });
    await page.route("**/v1/waiter/requests/confirmed-by-pos", route => route.fulfill({
      json: {status:"completed", result:{requestId:saved?.params?.requestId,orderId:"order-12",status:"PRINTED"}},
    }));
    await page.locator("#tableNumber").fill("12");
    await page.locator("#tableNumber").press("Enter");
    await expect(page.locator("#tableLoadStatus")).toContainText("Caja está ocupada");
    await expect(page.locator("#menuCard")).toBeVisible();
    await page.locator(".product-name").filter({ hasText: "Milanesa" }).click();
    await page.locator("#reviewOrder").click();
    await page.locator("#send").click();
    await expect(page.locator("#pendingTitle")).toHaveText("Caja está ocupada");
    await expect(page.locator("#retryPending")).toBeHidden();
    await expect(page.locator("#printStatus")).toHaveText("Comanda enviada a la impresora",{timeout:8000});
    await expect(page.locator("#printCard")).toBeVisible();
    await expect(page.locator("#pin")).toBeHidden();
    expect(writes).toBe(1);
    expect(checks).toBe(2);
    expect(calls.filter(c=>c.method==="waiter.getState")).toHaveLength(1);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(()=>resolve()));
  }
});

async function selectWithoutPrint(page: import("@playwright/test").Page) {
  await page.locator("#changePrint").click();
  await page.locator("#scopeNone").click();
}

async function reviewDish(page: import("@playwright/test").Page) {
  await page.locator("#tableNumber").fill("12");
  await page.locator("#tableNumber").press("Enter");
  await expect(page.locator("#menuCard")).toBeVisible();
  await page.locator(".product-name").filter({ hasText: "Milanesa" }).click();
  await page.locator("#reviewOrder").click();
  await selectWithoutPrint(page);
}

test("si el teléfono queda marcado sin red, una respuesta real de caja permite seguir trabajando", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  try {
    await reviewDish(page);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });
    await expect(page.locator("#confirmOnly")).toBeDisabled();
    await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 9000 });
    await expect(page.locator("#send")).toBeEnabled();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("un 401 al confirmar sólo revalida el turno y consulta la misma tanda", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  const writes: Rpc[] = [];
  try {
    await reviewDish(page);
    await page.route("**/v1/waiter/rpc", async route => {
      const call = route.request().postDataJSON() as Rpc;
      if (call.method === "waiter.submitBatch") {
        writes.push(call);
        return route.fulfill({ status: 401, json: { error: "unauthorized" } });
      }
      if (call.method === "waiter.getBatch") {
        expect(call.params?.requestId).toBe(writes[0]?.params?.requestId);
        // A pending-status poll must not keep postponing the session check.
        if (calls.filter(c => c.method === "waiter.getState").length === 1)
          return route.fulfill({ status: 401, json: { error: "unauthorized" } });
        return route.fulfill({ status: 202, json: { requestId: "read-receipt" } });
      }
      return route.continue();
    });
    await page.route("**/v1/waiter/requests/read-receipt", route => route.fulfill({
      json: { status: "completed", result: { requestId: writes[0]?.params?.requestId, orderId: "order-12", status: "RECORDED" } },
    }));
    await page.locator("#confirmOnly").click();
    await expect(page.locator("#printStatus")).toContainText("registrado");
    await expect.poll(() => calls.filter(c => c.method === "waiter.getState").length).toBe(2);
    expect(writes).toHaveLength(1);
    await expect(page.locator("#pairing")).toBeHidden();
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("si caja no puede abrir la mesa, Actualizar y volver a Mesas son acciones separadas", async ({ page }) => {
  const { server, calls } = await openWaiter(page);
  try {
    await reviewDish(page);
    await page.route("**/v1/waiter/rpc", route => route.request().postDataJSON().method === "waiter.getTable"
      ? route.fulfill({ json: { requestId: "no-table" } }) : route.continue());
    await page.route("**/v1/waiter/requests/no-table", route => route.fulfill({
      json: { status: "failed", error: { code: "rejected" } },
    }));
    await page.reload();
    await expect(page.locator("#reviewNotice")).toContainText("No se pudo abrir");
    await expect(page.locator("#send")).toBeDisabled();
    await expect(page.locator("#retryTable")).toBeVisible();
    await expect(page.locator("#draft")).toContainText("Milanesa");
    await expect(page.locator("#retryTable")).toBeVisible();
    await page.unroute("**/v1/waiter/rpc");
    await page.locator("#retryTable").click();
    await expect(page.locator("#send")).toBeEnabled();
    expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("volver durante el envío, la revisión en caja y la respuesta tardía no reenvía ni recupera líneas aceptadas", async ({ page }) => {
  const { server } = await openWaiter(page);
  const writes: Rpc[] = [];
  let finish!: () => void;
  const response = new Promise<void>(resolve => { finish = resolve; });
  let checks = 0;
  try {
    await reviewDish(page);
    await page.route("**/v1/waiter/rpc", route => {
      const call = route.request().postDataJSON() as Rpc;
      if (call.method === "waiter.submitBatch") writes.push(call);
      else if (call.method === "waiter.getBatch") {
        checks++;
        expect(call.params?.requestId).toBe(writes[0].params?.requestId);
      } else return route.continue();
      return route.fulfill({ json: { requestId: "tracked" } });
    });
    await page.route("**/v1/waiter/requests/tracked", async route => {
      await response;
      await route.fulfill({ json: { status: "completed", result: {
        requestId: writes[0].params?.requestId, orderId: "order-12",
        status: checks >= 2 ? "RECORDED" : "PENDING_REVIEW",
      } } });
    });
    await page.locator("#confirmOnly").click();
    await expect(page.locator("#pendingCard")).toBeVisible();
    await page.locator("#stageBack").click();
    await expect(page.locator("#resumePending")).toContainText("Mesa 12");
    await expect(page.locator("#sendBar")).toBeHidden();
    await expect(page.locator("#tableNumber")).toBeDisabled();
    finish();
    await page.locator("#resumePending").click();
    await expect(page.locator("#pendingTitle")).toContainText("pendiente de revisión");
    await page.goBack();
    await expect(page.locator("#resumePending")).toBeVisible();
    await page.reload();
    await expect(page.locator("#pendingTitle")).toContainText("pendiente de revisión");
    await page.locator("#stageBack").click();
    await page.locator("#reconnect").click();
    await expect(page.locator("#tableNumber")).toBeEnabled();
    await expect(page.locator("#tableChooser")).toBeVisible();
    await expect(page.locator("#draftList button, #otherTables .has-draft")).toHaveCount(0);
    await expect(page.locator("#resumePending")).toBeHidden();
    await page.reload();
    await expect(page.locator("#tableChooser")).toBeVisible();
    expect(checks).toBe(2);
    expect(writes).toHaveLength(1);
  } finally {
    finish();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

for (const outcome of ["REJECTED", "RECORDED"]) {
  test(`al resolver desde Mesas una tanda ${outcome}, sólo quedan las líneas no aceptadas`, async ({ page }) => {
    const { server, calls } = await openWaiter(page);
    try {
      await reviewDish(page);
      await page.locator("#stageBack").click();
      await page.getByRole("button", { name: "Observaciones: Milanesa", exact: true }).click();
      await page.locator("#itemNote").fill("Sin sal");
      await page.locator("#saveItem").click();
      await page.locator(".product-name").filter({ hasText: "Milanesa" }).click();
      await page.locator("#reviewOrder").click();
      await selectWithoutPrint(page);
      await expect(page.locator("#draft .line")).toHaveCount(2);
      await page.route("**/v1/waiter/requests/request-*", route => {
        const call = calls[Number(route.request().url().split("-").at(-1)) - 1];
        const submission = calls.find(c => c.method === "waiter.submitBatch");
        if (!submission || !["waiter.submitBatch", "waiter.getBatch"].includes(call.method)) return route.continue();
        return route.fulfill({ json: { status: "completed", result: {
          requestId: submission.params?.requestId,
          status: call.method === "waiter.submitBatch" ? "PENDING_REVIEW" : outcome,
          ...(call.method === "waiter.getBatch" && outcome === "RECORDED"
            ? { acceptedLineIds: [(submission.params?.lines as { lineId: string }[])[0].lineId] } : {}),
          orderId: "order-12",
        } } });
      });
      await page.locator("#confirmOnly").click();
      await expect(page.locator("#pendingTitle")).toContainText("pendiente de revisión");
      await page.locator("#stageBack").click();
      await page.locator("#reconnect").click();
      await expect(page.locator("#resumePending")).toBeHidden();
      await expect(page.locator("#tableNumber")).toBeEnabled();
      await page.reload();
      await expect(page.locator("#tableChooser")).toBeVisible();
      await page.locator("#tableFilters").getByRole("button", { name: /Sin enviar/ }).click();
      const saved = page.locator("#otherTables .has-draft");
      await expect(saved).toHaveCount(1);
      await saved.click();
      await expect(page.locator("#menuCard")).toBeVisible();
      await page.locator("#reviewOrder").click();
      await expect(page.locator("#draft")).toContainText("Milanesa");
      await expect(page.locator("#draftUnits")).toHaveText(outcome === "REJECTED" ? "2 unidades" : "1 unidad");
      if (outcome === "REJECTED") await expect(page.locator("#draft")).toContainText("Sin sal");
      else await expect(page.locator("#draft")).not.toContainText("Sin sal");
      expect(calls.filter(c => c.method === "waiter.submitBatch")).toHaveLength(1);
    } finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
}

test("un fallo de consulta no libera el envío; sólo un NOT_FOUND confirmado permite repetir la misma solicitud", async ({ page }) => {
  const { server } = await openWaiter(page);
  const writes: Rpc[] = [];
  let checks = 0;
  try {
    await reviewDish(page);
    await page.route("**/v1/waiter/rpc", route => {
      const call = route.request().postDataJSON() as Rpc;
      if (call.method === "waiter.submitBatch") writes.push(call);
      else if (call.method === "waiter.getBatch") checks++;
      else return route.continue();
      return route.fulfill({ json: { requestId: "lookup" } });
    });
    await page.route("**/v1/waiter/requests/lookup", route => route.fulfill({ json:
      checks === 1 ? { status: "failed", error: { code: "rejected" } } :
        { status: "completed", result: { requestId: writes[0].params?.requestId, orderId: "order-12",
          status: writes.length === 1 ? "NOT_FOUND" : "RECORDED" } },
    }));
    await page.locator("#confirmOnly").click();
    await page.locator("#stageBack").click();
    await page.locator("#resumePending").click();
    await page.locator("#retryPending").click();
    await expect(page.locator("#pendingTitle")).toContainText("Comprobando");
    await expect(page.locator("#retryPending")).toBeHidden();
    await expect(page.locator("#sendBar")).toBeHidden();
    expect(writes).toHaveLength(1);
    await page.locator("#checkPending").click();
    await page.locator("#retryPending").click();
    await expect(page.locator("#printStatus")).toContainText("registrado");
    expect(writes).toHaveLength(2);
    expect(writes[1]).toEqual(writes[0]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test("confirmación secundaria envía sin diálogo y el legacy conserva el envío directo", async ({ page }) => {
  const current = await openWaiter(page, true);
  try {
    await page.locator("#tableNumber").fill("12");
    await page.locator("#tableNumber").press("Enter");
    await expect(page.locator("#menuCard")).toBeVisible();
    await page.locator(".product-name").filter({ hasText: "Milanesa" }).click();
    await page.locator("#reviewOrder").click();
    await selectWithoutPrint(page);
    await page.locator("#confirmOnly").click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect.poll(() => current.calls.filter((call) => call.method === "waiter.submitBatch").at(-1)?.params?.printMode).toBe("NONE");
    expect(current.calls.some((call) => call.method === "waiter.reprintTable")).toBe(false);
  } finally {
    current.server.closeAllConnections();
    await new Promise<void>((resolve) => current.server.close(() => resolve()));
  }

  const legacyPage = await page.context().newPage();
  const { server, calls } = await openWaiter(legacyPage, false);
  try {
    await legacyPage.locator("#table").selectOption("table-12");
    await legacyPage.getByRole("button", { name: "Agregar Milanesa", exact: true }).click();
    await legacyPage.locator("#send").click();
    await expect(legacyPage.locator("dialog[open]")).toHaveCount(0);
    await expect.poll(() => calls.some((call) => call.method === "waiter.submitBatch" && call.params?.tableId === "table-12")).toBe(true);
    expect(calls.some((call) => call.method === "waiter.getTable")).toBe(false);
  } finally {
    await legacyPage.close(); server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
