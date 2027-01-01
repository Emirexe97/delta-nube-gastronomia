import { test, expect } from "@playwright/test";

test("Cajero: buscar, elegir mesa y preparar una tanda sin comandos intermedios", async ({ page }, info) => {
  const { cashierHtml } = await import("../../apps/orders-service/src/cashier-page.ts");
  await page.setViewportSize({ width: 390, height: 844 });
  const base = {
    type: "TAKEAWAY", createdAt: new Date().toISOString(),
    totalMinor: 120000, items: [], operationalStatus: "PENDING",
    intake: { channel: "PHONE", state: "EDITING", mine: true, revision: 1 },
  };
  const orders = [
    { ...base, id: "draft", number: 14, lifecycleStatus: "DRAFT",
      customerNameSnapshot: "María López", customerPhoneSnapshot: "1112345678", balanceMinor: 0 },
    { ...base, id: "confirmed", number: 15, lifecycleStatus: "CONFIRMED",
      customerNameSnapshot: "José Núñez", customerPhoneSnapshot: "1198765432", balanceMinor: 120000 },
  ];
  const room = {
    canPrint: true,
    waiters: [{ id: "w1", name: "Ana" }],
    tables: [{ id: "t-1", number: 1, name: "Mesa 1", available: true,
      orderId: "table-order", chargeOrderId: "table-order", waiterUserId: "w1",
      version: 3, totalMinor: 120000 },
      { id: "t-2", number: 2, name: "Patio", available: true, orderId: null, version: null, totalMinor: 0 },
      { id: "t-3", number: 3, available: false, paid: true }],
  };
  const product = {
    priceMinor: 120000, deliveryPriceMinor: 120000, salonPriceMinor: 120000,
    categoryName: "Carta", code: "P",
  };
  const products = [
    { ...product, id: "simple", name: "Milanesa" },
    { ...product, id: "combo", name: "Combo", comboDefinition: { slots: [
      { id: "main", name: "Principal", quantity: 1, productIds: ["simple"] },
    ] } },
    { ...product, id: "pizza", name: "Pizza", halfGroup: "pizza" },
    { ...product, id: "pizza2", name: "Pizza otra", halfGroup: "pizza" },
  ];
  const calls: { method: string; params: Record<string, unknown> }[] = [];
  const results = new Map<string, unknown>();
  await page.route("http://127.0.0.1:43211/**", async (route) => {
    const req = route.request(), path = new URL(req.url()).pathname;
    const json = (data: unknown) => route.fulfill({ json: data });
    if (path === "/cashier")
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: cashierHtml });
    if (path === "/v1/waiter/session") return json({ ok: true });
    if (path === "/v1/waiter/rpc") {
      const { requestId, method, params } = req.postDataJSON();
      calls.push({ method, params });
      let result: unknown;
      if (method === "cashier.getState")
        result = { cashSessionId: "shift", cashier: { id: "c1", name: "Caja" },
          canCollect: true, diningRoom: true, orders, nextOffset: null };
      else if (method === "cashier.getTables") result = room;
      else if (method === "cashier.getMenu") result = { products, modifiers: [], nextOffset: null };
      else if (method === "cashier.getCheckout")
        result = { type: "TAKEAWAY", number: 15, items: [], totalMinor: 120000,
          paidMinor: 0, balanceMinor: 120000, methods: [{ code: "CASH", name: "Efectivo" }] };
      else if (method === "cashier.command") result = { orderId: "table-order" };
      else throw new Error("RPC inesperado: " + method);
      results.set(requestId, result);
      return json({ requestId });
    }
    if (path.startsWith("/v1/waiter/requests/"))
      return json({ status: "completed", result: results.get(path.split("/").pop()!) });
    throw new Error("Ruta inesperada: " + path);
  });
  await page.goto("http://127.0.0.1:43211/cashier");
  await expect(page.locator("#orders")).toContainText("María López");
  await page.screenshot({ path: info.outputPath("bandeja.png") });
  for (const query of ["maria lopez", "1112345678"]) {
    await page.locator("#orderSearch").fill(query);
    await expect(page.locator("#orders")).toContainText("María López");
    await expect(page.locator("#orders")).not.toContainText("José Núñez");
  }
  await page.locator("#orderSearch").fill("#15");
  await expect(page.locator("#orders")).toContainText("José Núñez");
  await page.locator("#orderSearch").fill("");
  await page.locator('[data-filter="collect"]').click();
  await expect(page.locator("#orders")).not.toContainText("María López");
  await page.locator("#orders").getByRole("button", { name: /Cobrar/ }).click();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  expect(calls.find(c => c.method === "cashier.getCheckout")?.params.orderId).toBe("confirmed");
  await page.locator("#cancelPayment").click();
  await page.locator('[data-filter="all"]').click();
  await expect(page.locator("#orders")).toContainText("María López");
  await page.locator("#tabTables").click();
  await expect(page.locator("#tableTiles")).toBeVisible();
  await page.screenshot({ path: info.outputPath("mesas.png") });
  await page.locator("#tableSearch").fill("Ana");
  await expect(page.locator("[data-table-id]")).toHaveCount(1);
  await page.locator('[data-table-id="t-1"]').click();
  await expect(page.locator("#chargeTable")).toBeVisible();
  await expect(page.locator("#printKitchen")).toBeHidden();
  await expect(page.locator("#printBill")).toBeHidden();
  for (const name of ["Combo", "Pizza"]) {
    await page.locator("#search").fill(name);
    await expect(page.locator("[data-quick-add]")).toHaveCount(0);
    await page.locator("[data-product]").first().click();
    await expect(page.locator("#itemDialog")).toBeVisible();
    await page.locator("#cancelItem").click();
  }
  await page.locator("#search").fill("Milanesa");
  await page.locator("[data-quick-add]").click();
  await page.locator("#search").press("Enter");
  await expect(page.locator("#draft .line")).toHaveCount(1);
  await expect(page.locator("#draft")).toContainText("2 × Milanesa");
  await page.locator('#draft [data-step="-1"]').click();
  await page.locator('#draft [data-step="1"]').click();
  await expect(page.locator("#draft")).toContainText("2 × Milanesa");
  await expect(page.locator("#total")).toContainText("2.400");
  await page.locator('#draft [data-step="-1"]').click();
  await expect(page.locator("#draft")).toContainText("1 × Milanesa");
  await page.locator('#draft [data-step="1"]').click();
  await expect(page.locator("#total")).toContainText("2.400");
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("tanda.png") });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(page.locator("#goMenu")).toBeHidden();
  const positions = await page.evaluate(() => ["menuPanel", "ticketPanel"].map(id => document.getElementById(id)!.getBoundingClientRect().left));
  expect(positions[1]).toBeGreaterThan(positions[0]!);
  await page.screenshot({ path: info.outputPath("tanda-pc.png") });
  await page.locator("#confirmOnly").click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "TABLE_BATCH", tableId: "t-1", waiterUserId: "w1",
    expectedOrderId: "table-order", print: false, lines: [{ productId: "simple", quantity: 2 }],
  });
});
