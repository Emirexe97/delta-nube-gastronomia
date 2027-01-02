import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
test.setTimeout(20_000);

// No relay, POS, credentials or external services: all requests are fulfilled locally.
async function cashierLab(page: Page, takeaway = false, paid = false, printAllowed = takeaway, withDraft = false) {
  const { cashierHtml } = await import("../../apps/orders-service/src/cashier-page.ts");
  const calls: { method: string; params: Record<string, any> }[] = [];
  const orders = [1, 2].map(n => ({
    id: "order-" + n, number: n === 1 ? 12 : 2, customerNameSnapshot: "Cliente " + n,
    lifecycleStatus: "CONFIRMED", operationalStatus: "READY", balanceMinor: paid && n === 2 ? 0 : 100000,
    type: takeaway ? (n === 1 ? "TAKEAWAY" : "DELIVERY") : undefined, version: 1,
    createdAt: new Date().toISOString(), intake: { state: "CONFIRMED", mine: false, revision: 1 },
  }));
  const draft = {
    id: "draft-1", number: 31, type: "DELIVERY", customerNameSnapshot: "Lucía López",
    customerPhoneSnapshot: "1122334455", deliveryAddressSnapshot: "Mitre 25", deliveryFeeMinor: 1500,
    customerId: null, notes: "Sin sal", totalMinor: 101500, balanceMinor: 0,
    lifecycleStatus: "DRAFT", operationalStatus: "PENDING", createdAt: new Date().toISOString(),
    items: [{ id: "line-1", productNameSnapshot: "Pizza", quantity: 1, lineTotalMinor: 100000 }],
    intake: { channel: "PHONE", state: "EDITING", owner: "MOBILE", mine: true, revision: 1 },
  };
  const allOrders: any[] = withDraft ? [...orders, draft] : orders;
  const balances = new Map<string, { balanceMinor: number; version: number }>();
  const receipts = new Map<string, unknown>();
  const deferredPrints = new Set<string>();
  let releasePrint = () => {};
  const printGate = new Promise<void>(resolve => { releasePrint = resolve; });
  let releaseCollect = () => {};
  const collectGate = new Promise<void>(resolve => { releaseCollect = resolve; });
  const deferredCollects = new Set<string>();
  const payments = new Map<string, unknown>();
  const controls = { rejectPrint: false, deferPrint: false, releasePrint, deferCollect: false, releaseCollect, loseCollectReceipt: false };
  await page.route("http://cashier.test/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/cashier") return route.fulfill({ contentType: "text/html", body: cashierHtml });
    if (path.endsWith("/session")) return route.fulfill({ json: {} });
    if (path.endsWith("/rpc")) {
      const { requestId, method, params } = req.postDataJSON();
      calls.push({ method, params });
      let result: unknown;
      if (method === "cashier.getState") {
        result = { cashSessionId: "shift", cashier: { id: "cashier", name: "Ana" },
          canCollect: true, canPrintBill: printAllowed, diningRoom: true, orders: structuredClone(allOrders), nextOffset: null };
      } else if (method === "cashier.getCheckout") {
        const balance = balances.get(params.orderId) ?? { balanceMinor: 100000, version: 1 };
        result = { ...balance, orderId: params.orderId, number: params.orderId === "order-1" ? 1 : 2,
          type: takeaway ? (params.orderId === "order-1" ? "TAKEAWAY" : "DELIVERY") : "DINE_IN",
          canPrintBill: printAllowed, tableNumber: 4, tableId: "table-4", totalMinor: balance.balanceMinor,
          paidMinor: 0, items: [{ quantity: 1, name: "Pizza", amountMinor: balance.balanceMinor }],
          methods: [{ code: "CASH", name: "Efectivo" }, { code: "CARD", name: "Tarjeta" }],
          qrMode: null };
      } else if (method === "cashier.getTables") {
        result = { canPrintBill: true, canPrint: true, waiters: [{ id: "waiter-1", name: "Luis" }], tables: [
          { id: "table-4", number: 4, name: "Mesa 4", printOrderId: "order-1",
            chargeOrderId: "order-1", version: 1 },
          { id: "table-5", number: 5, name: "Mesa 5", printOrderId: "order-2",
            chargeOrderId: "order-2", orderId: "order-2", waiterUserId: "waiter-1", available: true, version: 3 },
        ] };
      } else if (method === "cashier.getMenu") {
        result = { products: [{ id: "pizza", name: "Pizza", code: "P1", categoryName: "Pizzas",
          salonPriceMinor: 100000, priceMinor: 100000, deliveryPriceMinor: 100000 }], nextOffset: null };
      } else if (method === "cashier.command") {
        if (controls.deferPrint && ["ORDER_PRINT", "TABLE_PRINT"].includes(params.action))
          deferredPrints.add(requestId);
        if (controls.deferCollect && params.action === "COLLECT") deferredCollects.add(requestId);
        const edited = allOrders.find(o => o.id === params.orderId);
        if (withDraft && ["EDIT", "DETAILS"].includes(params.action) && edited) {
          if (params.action === "EDIT") edited.intake.state = params.state;
          else Object.assign(edited, {
            customerNameSnapshot: params.customerName, customerPhoneSnapshot: params.customerPhone,
            deliveryAddressSnapshot: params.deliveryAddress, deliveryFeeMinor: params.deliveryFeeMinor, notes: params.notes,
          });
          edited.intake.revision++;
          result = { orderId: edited.id, order: structuredClone(edited) };
        } else if (params.action === "COLLECT") {
          if (edited) edited.balanceMinor = 0;
          if (!payments.has(params.requestId))
            payments.set(params.requestId, { orderId: params.orderId, payment: { number: 12, amountMinor: 100000, method: "Efectivo" } });
          result = payments.get(params.requestId);
        } else result = controls.rejectPrint && ["ORDER_PRINT", "TABLE_PRINT"].includes(params.action)
          ? { rejected: true } : { orderId: params.orderId, printJobId: "print-1" };
      } else {
        return route.fulfill({ status: 500, json: { error: { message: "Unexpected RPC " + method } } });
      }
      receipts.set(requestId, result);
      return route.fulfill({ json: { requestId } });
    }
    if (path.includes("/requests/")) {
      const receiptId = path.split("/").pop()!;
      if (deferredPrints.has(receiptId)) await printGate;
      if (deferredCollects.has(receiptId)) await collectGate;
      const result = receipts.get(receiptId) as any;
      if (controls.loseCollectReceipt && result?.payment) {
        controls.loseCollectReceipt = false;
        return route.abort("connectionreset");
      }
      return route.fulfill({ json: result?.rejected
        ? { status: "rejected", error: { code: "rejected", message: "Impresora no disponible." } }
        : { status: "completed", result } });
    }
    return route.fulfill({ status: 404, json: {} });
  });
  await page.goto("http://cashier.test/cashier");
  await expect(page.locator('[data-order="order-1"][data-action="COLLECT"]')).toBeVisible();
  return { calls, balances, controls, draft, payments };
}

async function openCharge(page: Page, order: string) {
  await page.locator(`[data-order="${order}"][data-action="COLLECT"]`).click();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
}

async function fillMixed(page: Page) {
  await page.locator("#paymentMode").selectOption("MIXED");
  const rows = page.locator("#mixedParts .line");
  await rows.nth(0).locator("select").selectOption("CASH");
  await rows.nth(0).locator("input").fill("400");
  await rows.nth(1).locator("select").selectOption("CARD");
  await rows.nth(1).locator("input").fill("600");
  await page.locator("#cashReceived").fill("500");
  await expect(page.locator("#submitPayment")).toBeEnabled();
}

async function openDraft(page: Page) {
  await page.locator('[data-order="draft-1"][data-action="OPEN"]').click();
  await expect(page.locator("#composer")).toBeVisible();
  await expect(page.locator("#draft")).toContainText("Pizza");
}

async function chargeFromSearch(page: Page) {
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("Cliente 1");
  await page.locator('[data-search-action="COLLECT"][data-search-id="order-1"]').click();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
}

test("cashier web: customer search does not steal focus from fast manual entry", async ({ page }) => {
  await cashierLab(page);
  await page.locator("#tabNew").click();
  await expect(page.locator("#assignCustomer")).toBeVisible();
  await page.evaluate(async () => {
    document.getElementById("assignCustomer")!.click();
    document.getElementById("customerName")!.focus();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  });
  await expect(page.locator("#customerName")).toBeFocused();
  await page.keyboard.type("Martina");
  await expect(page.locator("#customerName")).toHaveValue("Martina");
});

test("cashier web: pause and resume a draft in one action each", async ({ page }) => {
  const { calls, draft } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await expect(page.locator("#saveDraft")).toHaveText(/Pausar pedido/);
  await page.locator("#saveDraft").click();
  await expect(page.locator("#inbox")).toBeVisible();
  expect(draft.intake.state).toBe("WAITING");
  expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "EDIT").map(c => c.params.state)).toEqual(["WAITING"]);
  await expect(page.locator('[data-order="draft-1"][data-action="OPEN"]')).toHaveText(/Retomar pedido/);
  await openDraft(page);
  expect(draft.intake.state).toBe("EDITING");
  expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "EDIT").map(c => c.params.state)).toEqual(["WAITING", "EDITING"]);
  await page.locator("#assignCustomer").click();
  await expect(page.locator("#customerSummary")).toContainText("Lucía López");
  expect(draft.customerPhoneSnapshot).toBe("1122334455");
  expect(draft.deliveryAddressSnapshot).toBe("Mitre 25");
  expect(draft.notes).toBe("Sin sal");
});

test("cashier web: confirmed collection returns to the same paused draft only after receipt", async ({ page }) => {
  const { calls, controls, draft } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await page.keyboard.press("Control+k");
  await expect(page.locator("#quickSearchDialog")).toBeVisible();
  expect(draft.intake.state).toBe("EDITING");
  await page.locator("#quickSearchInput").fill("Cliente 1");
  await page.locator('[data-search-action="COLLECT"][data-search-id="order-1"]').click();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  expect(draft.intake.state).toBe("WAITING");
  await expect(page.locator("#returnToDraft")).toBeChecked();
  await expect(page.locator("#operationBar")).toContainText(/Lucía López/);
  await expect(page.locator("#operationBar")).toContainText(/Pausado|En espera/);
  await expect(page.locator("#checkoutOperations")).toContainText("Lucía López");
  await expect(page.locator("#checkoutOperations")).toContainText("En espera");
  controls.deferCollect = true;
  try {
    await page.locator("#paymentMethod").selectOption("CASH");
    await page.locator("#submitPayment").click();
    await expect.poll(() => calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT").length).toBe(1);
    expect(draft.intake.state).toBe("WAITING");
    await expect(page.locator("#composer")).toBeHidden();
    controls.releaseCollect();
    await expect(page.locator("#composer")).toBeVisible();
    await expect(page.locator("#draft")).toContainText("Pizza");
    expect(draft.intake.state).toBe("EDITING");
    expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "EDIT").map(c => [c.params.orderId, c.params.state]))
      .toEqual([["draft-1", "WAITING"], ["draft-1", "EDITING"]]);
    expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toHaveLength(1);
    await page.locator("#assignCustomer").click();
    await expect(page.locator("#customerSummary")).toContainText("Lucía López");
    expect([draft.customerPhoneSnapshot, draft.deliveryAddressSnapshot, draft.notes, draft.totalMinor])
      .toEqual(["1122334455", "Mitre 25", "Sin sal", 101500]);
  } finally { controls.releaseCollect(); }
});

test("cashier web: switching to charge saves current edits before pausing and restores them", async ({ page }) => {
  const { calls, draft } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await page.locator("#assignCustomer").click();
  await page.locator("#editCustomer").click();
  await page.locator("#customerPhone").fill("1199999999");
  await page.locator("#notes").fill("Sin sal, entregar en recepción");
  await chargeFromSearch(page);
  expect(draft.customerPhoneSnapshot).toBe("1199999999");
  expect(draft.notes).toBe("Sin sal, entregar en recepción");
  expect(draft.intake.state).toBe("WAITING");
  const mutations = calls.filter(c => c.method === "cashier.command").map(c => c.params.action);
  expect(mutations).toEqual(["DETAILS", "EDIT"]);
  await page.locator("#paymentMethod").selectOption("CASH");
  await page.locator("#submitPayment").click();
  await expect(page.locator("#composer")).toBeVisible();
  await page.locator("#assignCustomer").click();
  await page.locator("#editCustomer").click();
  await expect(page.locator("#customerPhone")).toHaveValue("1199999999");
  await expect(page.locator("#notes")).toHaveValue("Sin sal, entregar en recepción");
  expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toHaveLength(1);
});

test("cashier web: disabling return leaves the draft paused after payment", async ({ page }) => {
  const { calls, draft } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await chargeFromSearch(page);
  await expect(page.locator("#returnToDraft")).toBeChecked();
  await page.locator("#returnToDraft").uncheck();
  await page.locator("#paymentMethod").selectOption("CASH");
  await page.locator("#submitPayment").click();
  const paused = page.locator('#operationBar [data-operation-id="draft:draft-1"]');
  await expect(paused).toBeVisible();
  await expect(paused).toContainText("En espera");
  expect(draft.intake.state).toBe("WAITING");
  expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toHaveLength(1);
  await paused.click();
  await expect(page.locator("#composer")).toBeVisible();
  expect(draft.intake.state).toBe("EDITING");
});

test("cashier web: cancelling collection never resumes or charges the paused draft", async ({ page }) => {
  const { calls, draft } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await chargeFromSearch(page);
  await page.locator("#cancelPayment").click();
  await expect(page.locator("#checkoutDialog")).toBeHidden();
  expect(draft.intake.state).toBe("WAITING");
  expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toHaveLength(0);
  expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "EDIT").map(c => c.params.state)).toEqual(["WAITING"]);
  await page.locator('#operationBar [data-operation-id="draft:draft-1"]').click();
  await expect(page.locator("#composer")).toBeVisible();
  expect(draft.intake.state).toBe("EDITING");
});

test("cashier web: F8 on a search result pauses the active draft before opening table checkout", async ({ page }) => {
  const { calls, draft } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("m5");
  await expect(page.locator("#quickSearchResults [data-search-active]")).toContainText("Mesa 5");
  expect(draft.intake.state).toBe("EDITING");
  await page.keyboard.press("F8");
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  expect(draft.intake.state).toBe("WAITING");
  expect(calls.find(c => c.method === "cashier.getCheckout")?.params.orderId).toBe("order-2");
  expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toHaveLength(0);
  await expect(page.locator("#returnToDraft")).toBeChecked();
});

test("cashier web: confirmed payment does not reclaim a reassigned draft", async ({ page }) => {
  const { calls, controls, draft } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await chargeFromSearch(page);
  controls.deferCollect = true;
  try {
    await page.locator("#paymentMethod").selectOption("CASH");
    await page.locator("#submitPayment").click();
    await expect.poll(() => calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT").length).toBe(1);
    draft.intake.mine = false;
    draft.intake.owner = "DESKTOP";
    draft.intake.revision++;
    controls.releaseCollect();
    await expect.poll(() => page.locator("#app").evaluate(el => (el as HTMLElement).inert)).toBe(false);
    await expect(page.locator("#composer")).toBeHidden();
    expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "EDIT").map(c => c.params.state)).toEqual(["WAITING"]);
    expect(calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toHaveLength(1);
    expect(draft.intake.mine).toBe(false);
  } finally { controls.releaseCollect(); }
});

test("cashier web: recovering a lost payment receipt resumes once without a second payment", async ({ page }) => {
  const { calls, controls, draft, payments } = await cashierLab(page, false, false, false, true);
  await openDraft(page);
  await chargeFromSearch(page);
  controls.loseCollectReceipt = true;
  await page.locator("#paymentMethod").selectOption("CASH");
  await page.locator("#submitPayment").click();
  await expect(page.locator("#recover")).toBeVisible();
  expect(draft.intake.state).toBe("WAITING");
  expect(payments.size).toBe(1);
  await page.locator("#recover").click();
  await expect(page.locator("#composer")).toBeVisible();
  expect(draft.intake.state).toBe("EDITING");
  const collect = calls.filter(c => c.method === "cashier.command" && c.params.action === "COLLECT");
  expect(collect).toHaveLength(2);
  expect(collect[1]!.params).toEqual(collect[0]!.params);
  expect(payments.size).toBe(1);
});

test("cashier web: switching charges preserves mixed tender without recording payment", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.locator("#minimizeCheckout").click();
  await expect(page.locator("#checkoutDialog")).not.toBeVisible();
  await openCharge(page, "order-2");
  await page.locator("#minimizeCheckout").click();
  await page.locator('#operationBar [data-operation-id="checkout:order-1"]').click();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await expect(page.locator("#paymentMode")).toHaveValue("MIXED");
  await expect(page.locator("[data-part-amount]").nth(0)).toHaveValue("400");
  await expect(page.locator("[data-part-amount]").nth(1)).toHaveValue("600");
  await expect(page.locator("#cashReceived")).toHaveValue("500");
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(0);
  expect(calls.filter(c => c.method === "cashier.getCheckout" && c.params.orderId === "order-1")).toHaveLength(2);
});

test("cashier web: resuming a changed balance cannot submit stale mixed payment", async ({ page }) => {
  const { calls, balances } = await cashierLab(page);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.locator("#minimizeCheckout").click();
  balances.set("order-1", { balanceMinor: 80000, version: 2 });
  await page.locator('#operationBar [data-operation-id="checkout:order-1"]').click();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await expect(page.locator("#submitPayment")).toBeDisabled();
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(0);
});

test("cashier web: global search opens with Ctrl+K and finds a customer", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await page.keyboard.press("Control+k");
  await expect(page.locator("#quickSearchDialog")).toBeVisible();
  await page.locator("#quickSearchInput").fill("Cliente 2");
  await expect(page.locator("#quickSearchResults")).toContainText("Cliente 2");
  await expect(page.locator("#quickSearchResults")).not.toContainText("Cliente 1");
  await page.keyboard.press("Escape");
  await expect(page.locator("#quickSearchDialog")).not.toBeVisible();
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(0);
});

test("cashier web: printing a table bill from checkout does not collect it", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await openCharge(page, "order-1");
  await page.locator("#checkoutPrintBill").click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "TABLE_PRINT", tableId: "table-4", expectedOrderId: "order-1", kind: "CUSTOMER_BILL",
  });
  expect(calls.some(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toBe(false);
});

test("cashier web: F8 opens the focused charge and Escape minimizes without collecting", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await page.locator('[data-order="order-1"][data-action="COLLECT"]').focus();
  await page.keyboard.press("F8");
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#checkoutDialog")).not.toBeVisible();
  await expect(page.locator('#operationBar [data-operation-id="checkout:order-1"]')).toBeVisible();
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(0);
});

test("cashier web: only explicit confirmation records restored mixed tender", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.locator("#minimizeCheckout").click();
  await page.locator('#operationBar [data-operation-id="checkout:order-1"]').click();
  await expect(page.locator("#submitPayment")).toBeEnabled();
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(0);
  await page.locator("#submitPayment").click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "COLLECT", orderId: "order-1", expectedVersion: 1, expectedBalanceMinor: 100000,
    parts: [{ methodCode: "CASH", amountMinor: 40000 }, { methodCode: "CARD", amountMinor: 60000 }],
    receivedMinor: 50000,
  });
});

test("cashier web: printing a takeaway bill preserves mixed tender without collecting", async ({ page }) => {
  const { calls } = await cashierLab(page, true);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.locator("#checkoutPrintBill").click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "ORDER_PRINT", orderId: "order-1", expectedVersion: 1, kind: "CUSTOMER_BILL",
  });
  await expect(page.locator("#paymentMode")).toHaveValue("MIXED");
  await expect(page.locator("[data-part-amount]").nth(0)).toHaveValue("400");
  await expect(page.locator("#cashReceived")).toHaveValue("500");
  expect(calls.some(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toBe(false);
});

test("cashier web: search prints a delivery bill and restores a parked mixed checkout", async ({ page }) => {
  const { calls } = await cashierLab(page, true);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("Cliente 2");
  await page.locator('[data-search-action="ORDER_PRINT"][data-search-id="order-2"]').click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "ORDER_PRINT", orderId: "order-2", expectedVersion: 1, kind: "CUSTOMER_BILL",
  });
  await expect(page.locator("#quickSearchDialog")).not.toBeVisible();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await page.locator("#minimizeCheckout").click();
  await page.locator('#operationBar [data-operation-id="checkout:order-1"]').click();
  await expect(page.locator("#paymentMode")).toHaveValue("MIXED");
  await expect(page.locator("[data-part-amount]").nth(1)).toHaveValue("600");
  expect(calls.some(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toBe(false);
});

test("cashier web: search overlays checkout; Escape returns to unchanged mixed tender", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.keyboard.press("Control+k");
  await expect(page.locator("#quickSearchDialog")).toBeVisible();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#quickSearchDialog")).not.toBeVisible();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await expect(page.locator("#paymentMode")).toHaveValue("MIXED");
  await expect(page.locator("#cashReceived")).toHaveValue("500");
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
});

test("cashier web: print another table from search without leaving mixed checkout", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.getByRole("button", { name: "Buscar mesa o pedido", exact: true }).click();
  await page.locator("#quickSearchInput").fill("Mesa 5");
  await page.locator('[data-search-action="TABLE_PRINT"][data-search-id="table-5"]').click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "TABLE_PRINT", tableId: "table-5", expectedOrderId: "order-2", expectedVersion: 3, kind: "CUSTOMER_BILL",
  });
  await expect(page.locator("#quickSearchDialog")).not.toBeVisible();
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await expect(page.locator("#checkoutNotice")).toContainText(/Solicitud/);
  await expect(page.locator("#cashReceived")).toBeFocused();
  await expect(page.locator("[data-part-amount]").nth(1)).toHaveValue("600");
  expect(calls.some(c => c.method === "cashier.command" && c.params.action === "COLLECT")).toBe(false);
});

test("cashier web: repeated order printing requires confirmation", async ({ page }) => {
  const { calls } = await cashierLab(page, true);
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("Cliente 2");
  const print = page.locator('[data-search-action="ORDER_PRINT"][data-search-id="order-2"]');
  await print.click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  page.once("dialog", dialog => dialog.dismiss());
  await print.click();
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(1);
});

test("cashier web: function keys minimize checkout and retain its mixed tender", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.keyboard.press("F4");
  await expect(page.locator("#checkoutDialog")).not.toBeVisible();
  await expect(page.locator("#composer")).toBeVisible();
  await expect(page.locator('[data-order-type="DELIVERY"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#type")).toHaveValue("DELIVERY");
  await page.locator('#operationBar [data-operation-id="checkout:order-1"]').click();
  await expect(page.locator("#paymentMode")).toHaveValue("MIXED");
  await expect(page.locator("#cashReceived")).toHaveValue("500");
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
});

test("cashier web: F2 and F3 preserve a table round and the parked checkout", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await openCharge(page, "order-1");
  await fillMixed(page);
  await page.keyboard.press("F2");
  await page.locator('[data-table-id="table-5"]').click();
  await page.locator('[data-quick-add="0"]').click();
  await expect(page.locator("#draft")).toContainText("Pizza");
  await page.keyboard.press("F3");
  await expect(page.locator('[data-order-type="TAKEAWAY"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#type")).toHaveValue("TAKEAWAY");
  await page.locator('[data-operation-id^="dining:"]').click();
  await expect(page.locator("#draft")).toContainText("Pizza");
  await page.locator('[data-operation-id="checkout:order-1"]').click();
  await expect(page.locator("#paymentMode")).toHaveValue("MIXED");
  await expect(page.locator("#cashReceived")).toHaveValue("500");
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
});

test("cashier web: source files are valid UTF-8 without replacement characters", () => {
  for (const path of ["apps/orders-service/src/cashier-client.ts", "apps/orders-service/src/cashier-page.ts"]) {
    const source = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path));
    expect(source.includes(String.fromCharCode(0xfffd))).toBe(false);
    expect(source).not.toMatch(/Ã|Â|â€|\x00/);
  }
});

test("cashier web: paid delivery can be printed from search but not collected", async ({ page }) => {
  const { calls } = await cashierLab(page, true, true);
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("2");
  // The paid exact match must not be skipped in favor of unpaid order #12.
  await expect(page.locator('#quickSearchResults [data-search-active]')).toContainText("Pedido #2");
  await page.keyboard.press("Enter");
  await page.keyboard.press("F8");
  await expect(page.locator("#quickSearchDialog")).toBeVisible();
  expect(calls.some(c => c.method === "cashier.command" || c.method === "cashier.getCheckout")).toBe(false);
  await page.locator("#quickSearchInput").fill("Cliente 2");
  const results = page.locator("#quickSearchResults");
  await expect(results.locator('[data-search-action="COLLECT"]')).toHaveCount(0);
  await results.locator('[data-search-action="ORDER_PRINT"]').click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "ORDER_PRINT", orderId: "order-2", expectedVersion: 1, kind: "CUSTOMER_BILL",
  });
});

test("cashier web: no bill printing controls without permission", async ({ page }) => {
  const { calls } = await cashierLab(page, true, false, false);
  await openCharge(page, "order-1");
  await expect(page.locator("#checkoutPrintBill")).toBeHidden();
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("Cliente 2");
  await expect(page.locator('[data-search-action="ORDER_PRINT"]')).toHaveCount(0);
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
});

test("cashier web: print directly from inbox without opening checkout or duplicating", async ({ page }) => {
  const { calls } = await cashierLab(page, true, true);
  const print = page.locator('[data-action="ORDER_PRINT"][data-order="order-2"]');
  await expect(print).toBeVisible();
  await print.click();
  await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
  await expect(page.locator("#checkoutDialog")).not.toBeVisible();
  expect(calls.find(c => c.method === "cashier.command")?.params).toMatchObject({
    action: "ORDER_PRINT", orderId: "order-2", expectedVersion: 1, kind: "CUSTOMER_BILL",
  });
  await expect(print).toBeEnabled();
  page.once("dialog", dialog => dialog.dismiss());
  await print.click();
  expect(calls.filter(c => c.method === "cashier.command")).toHaveLength(1);
});

test("cashier web: rejected search print keeps search and parked checkout intact", async ({ page }) => {
  const { calls, controls } = await cashierLab(page, true);
  await openCharge(page, "order-1");
  await fillMixed(page);
  controls.rejectPrint = true;
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("Cliente 2");
  await page.locator('[data-search-action="ORDER_PRINT"][data-search-id="order-2"]').click();
  await expect(page.locator("#quickSearchHint")).toContainText(/No se pudo imprimir/);
  await expect(page.locator("#quickSearchDialog")).toBeVisible();
  await expect(page.locator("#quickSearchInput")).toHaveValue("Cliente 2");
  await page.keyboard.press("Escape");
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await expect(page.locator("[data-part-amount]").nth(1)).toHaveValue("600");
  await expect(page.locator("#cashReceived")).toHaveValue("500");
  expect(calls.filter(c => c.method === "cashier.command").map(c => c.params.action)).toEqual(["ORDER_PRINT"]);
});

test("cashier web: late print success does not close a changed search or lose mixed tender", async ({ page }) => {
  const { calls, controls } = await cashierLab(page, true);
  await openCharge(page, "order-1");
  await fillMixed(page);
  controls.deferPrint = true;
  try {
    await page.keyboard.press("Control+k");
    await page.locator("#quickSearchInput").fill("Cliente 2");
    await page.locator('[data-search-action="ORDER_PRINT"][data-search-id="order-2"]').click();
    await expect.poll(() => calls.filter(c => c.method === "cashier.command").length).toBe(1);
    await page.locator("#quickSearchInput").fill("Cliente 1");
    controls.releasePrint();
    // run() clears the app's inert flag after processing the receipt.
    await expect.poll(() => page.locator("#app").evaluate(el => (el as HTMLElement).inert)).toBe(false);
    await expect(page.locator("#quickSearchDialog")).toBeVisible();
    await expect(page.locator("#quickSearchInput")).toHaveValue("Cliente 1");
    await page.keyboard.press("Escape");
    await expect(page.locator("#checkoutDialog")).toBeVisible();
    await expect(page.locator("#paymentMode")).toHaveValue("MIXED");
    await expect(page.locator("[data-part-amount]").nth(0)).toHaveValue("400");
    await expect(page.locator("[data-part-amount]").nth(1)).toHaveValue("600");
    await expect(page.locator("#cashReceived")).toHaveValue("500");
    expect(calls.filter(c => c.method === "cashier.command").map(c => c.params.action)).toEqual(["ORDER_PRINT"]);
  } finally { controls.releasePrint(); }
});

test("cashier web: Enter prepares the first exact search result without charging", async ({ page }) => {
  const { calls } = await cashierLab(page, true);
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("2");
  const choices = page.locator('#quickSearchResults [data-search-action="COLLECT"]');
  await expect(choices.first()).toHaveAttribute("data-search-id", "order-2");
  await page.keyboard.press("Enter");
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  await expect(page.locator("#checkoutTitle")).toContainText("#2");
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
});

test("cashier web: ArrowDown selects the second search result and Enter only opens it", async ({ page }) => {
  const { calls } = await cashierLab(page, true);
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("2");
  await expect(page.locator('#quickSearchResults [data-search-active="true"]')).toContainText("Pedido #2");
  await page.keyboard.press("ArrowDown");
  await expect(page.locator('#quickSearchResults [data-search-active="true"]')).toContainText("Pedido #12");
  await page.keyboard.press("Enter");
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  expect(calls.filter(c => c.method === "cashier.getCheckout").at(-1)?.params.orderId).toBe("order-1");
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
});

test("cashier web: late table results cannot shift the order selected with arrows", async ({ page }) => {
  const { calls } = await cashierLab(page, true);
  let releaseTables!: () => void;
  const tables = new Promise<void>(resolve => { releaseTables = resolve; });
  await page.route("**/rpc", async route => {
    if (route.request().postDataJSON().method === "cashier.getTables") await tables;
    await route.fallback();
  });
  try {
    await page.keyboard.press("Control+k");
    await page.locator("#quickSearchInput").press("ArrowDown");
    const active = page.locator("#quickSearchResults [data-search-active]");
    await expect(active).toContainText("Pedido #2");
    releaseTables();
    await expect(page.locator("#quickSearchResults")).toContainText("Mesa 5");
    await expect(active).toContainText("Pedido #2");
    await page.keyboard.press("Enter");
    await expect(page.locator("#checkoutDialog")).toBeVisible();
    expect(calls.find(c => c.method === "cashier.getCheckout")?.params.orderId).toBe("order-2");
    expect(calls.some(c => c.method === "cashier.command")).toBe(false);
  } finally { releaseTables(); }
});

test("cashier web: m5 and F8 prepare table 5 without submitting a payment", async ({ page }) => {
  const { calls } = await cashierLab(page);
  await page.keyboard.press("Control+k");
  await page.locator("#quickSearchInput").fill("m5");
  await expect(page.locator("#quickSearchResults [data-search-active]")).toContainText("Mesa 5");
  await page.keyboard.press("F8");
  await expect(page.locator("#checkoutDialog")).toBeVisible();
  expect(calls.find(c => c.method === "cashier.getCheckout")?.params.orderId).toBe("order-2");
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
});

test("cashier web: complete rest fills only the empty mixed amount without charging", async ({ page }) => {
  const { calls } = await cashierLab(page, true);
  await openCharge(page, "order-1");
  await page.locator("#paymentMode").selectOption("MIXED");
  const rows = page.locator("#mixedParts .line");
  await rows.nth(0).locator("select").selectOption("CASH");
  await rows.nth(0).locator("input").fill("400");
  await rows.nth(1).locator("select").selectOption("CARD");
  await rows.nth(1).locator("[data-complete-rest]").click();
  await expect(rows.nth(0).locator("input")).toHaveValue("400");
  await expect(rows.nth(1).locator("input")).toHaveValue(/^600(?:\.00)?$/);
  await expect(page.locator("#submitPayment")).toBeEnabled();
  expect(calls.some(c => c.method === "cashier.command")).toBe(false);
  await rows.nth(1).locator("input").fill("700");
  await expect(page.locator("#submitPayment")).toBeDisabled();
  await expect(rows.nth(1).locator("[data-complete-rest]")).toBeHidden();
});
