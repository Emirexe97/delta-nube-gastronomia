import { test, expect } from "@playwright/test";
import { createServer } from "node:http";

type Split = {
  version: number; totalMinor: number; paidMinor: number; balanceMinor: number;
  items: Array<{ itemId: string; name: string; totalMinor: number; totalQuarters: number; paidQuarters: number }>;
  history: Array<{ paymentId: string; createdAt: string; operatorName: string; methodName: string;
    amountMinor: number; refundedMinor: number; mode: string; voidRequested?: boolean }>;
  methods: Array<{ code: string; name: string }>; canPrint: boolean;
};
type Call = { requestId: string; method: string; params?: Record<string, any> };

test("Modo Mozo: cuartos, partes iguales, monto libre y ticket individual", async ({ page }) => {
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  const split: Split = {
    version: 1, totalMinor: 30000, paidMinor: 0, balanceMinor: 30000,
    items: [
      { itemId: "i1", name: "Pizza", totalMinor: 10000, totalQuarters: 4, paidQuarters: 0 },
      { itemId: "i2", name: "Empanada", totalMinor: 20000, totalQuarters: 4, paidQuarters: 0 },
    ],
    history: [], methods: [{ code: "CASH", name: "Efectivo" }, { code: "TRANSFER", name: "Transferencia" }],
    canPrint: true,
  };
  const calls: Call[] = [];
  const results = new Map<string, unknown>();
  // Simulate a lost confirmation after the last payment was already posted.
  let ambiguous: { id: string; result: unknown } | undefined;
  const state = {
    serverNow: new Date().toISOString(), cashSessionId: "cash", validUntil: "CASH_CLOSE",
    waiter: { id: "waiter", name: "Ana" }, waiterTableWorkflow: true, collectionTracking: true,
    tables: [{ id: "table-12", number: 12, name: "Mesa 12", openOrderId: "order-12", servedByMe: true }],
    menu: { categories: [{ id: "food", name: "Comidas" }], products: [{ id: "dish", name: "Milanesa" }] },
  };
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (path === "/waiter") {
      res.setHeader("content-type", "text/html; charset=utf-8"); res.end(waiterHtml); return;
    }
    res.setHeader("content-type", "application/json");
    if (path === "/v1/waiter/rpc" && req.method === "POST") {
      let raw = "";
      req.on("data", chunk => raw += chunk);
      req.on("end", () => {
        const call = JSON.parse(raw) as Call;
        calls.push(call);
        const id = String(calls.length);
        let result: unknown = { ok: true };
        if (call.method === "waiter.getState") result = state;
        if (call.method === "waiter.getTable") result = {
          tableId: "table-12", orderId: "order-12", canPrint: true, canReprint: true,
          items: [{ name: "Pizza", quantity: 1 }, { name: "Empanada", quantity: 1 }], split,
        };
        if (call.method === "waiter.tablePayment") {
          const p = call.params!;
          if (ambiguous?.id === call.requestId) {
            results.set(id, ambiguous.result);
            res.end(JSON.stringify({ requestId: id }));
            return;
          }
          let paymentId = p.paymentId;
          if (p.action === "PAY") {
            paymentId = "payment-" + (split.history.length + 1);
            const amount = Number(p.amountMinor);
            split.paidMinor += amount; split.balanceMinor -= amount; split.version++;
            if (p.split?.mode === "ITEMS")
              for (const line of p.split.items) {
                const item = split.items.find(i => i.itemId === line.itemId);
                if (item) item.paidQuarters += line.quarters;
              }
            split.history.push({ paymentId, createdAt: new Date().toISOString(), operatorName: "Ana",
              methodName: p.methodCode, amountMinor: amount, refundedMinor: 0, mode: p.split.mode });
          }
          if (p.action === "REQUEST_VOID") {
            const payment = split.history.find(h => h.paymentId === paymentId);
            if (payment) payment.voidRequested = true;
          }
          result = { split, paymentId };
          if (p.action === "PAY" && split.balanceMinor === 0) {
            ambiguous = { id: call.requestId, result };
            result = null;
          }
        }
        results.set(id, JSON.parse(JSON.stringify(result)));
        res.end(JSON.stringify({ requestId: id }));
      });
    } else if (path.startsWith("/v1/waiter/requests/")) {
      const result = results.get(path.split("/").at(-1)!);
      res.end(JSON.stringify({ status: "completed", result }));
    } else { res.statusCode = 404; res.end("{}"); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Servidor sin puerto");
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      sessionStorage.setItem("waiter:tenant:v1", "test-tenant");
      sessionStorage.setItem("waiter:terminal:v1", "test-terminal");
      sessionStorage.setItem("waiter:session:v1", "test-token");
    });
    await page.goto(`http://127.0.0.1:${address.port}/waiter`);
    await page.locator("#otherTables .table-tile").click();
    await expect(page.locator("#openSplit")).toBeVisible();
    await page.locator("#openSplit").click();
    await expect(page.locator("#splitDialog")).toBeVisible();
    await expect.poll(() => calls.filter(c => c.method === "waiter.getTable").length).toBeGreaterThanOrEqual(2);
    const payments = () => calls.filter(c => c.method === "waiter.tablePayment" && c.params?.action === "PAY");
    await page.locator("#splitMode").selectOption("ITEMS");
    await page.locator('#splitItems select[data-item-id="i1"]').selectOption("1");
    await page.locator("#splitMethod").selectOption("CASH");
    await page.locator("#splitReview").click();
    expect(payments()).toHaveLength(0);
    await page.locator("#splitConfirm").click();
    await expect.poll(() => payments().length).toBe(1);
    expect(payments()[0]!.params).toMatchObject({
      tableId: "table-12", orderId: "order-12", action: "PAY", methodCode: "CASH", amountMinor: 2500,
      split: { mode: "ITEMS", expectedVersion: 1, items: [{ itemId: "i1", quarters: 1 }] },
    });
    await expect(page.locator("#splitHistory p").first()).toContainText(/\$\s*25\b/);
    await page.locator("#splitMode").selectOption("EQUAL");
    await page.locator("#splitParts").fill("3");
    await page.locator("#splitReview").click();
    await page.locator("#splitConfirm").click();
    await expect.poll(() => payments().length).toBe(2);
    expect(payments()[1]!.params).toMatchObject({
      amountMinor: 9167, split: { mode: "EQUAL", expectedVersion: 2, parts: 3 },
    });
    await page.locator("#splitMode").selectOption("AMOUNT");
    await page.locator("#splitAmount").fill("33,33");
    await page.locator("#splitReview").click();
    await page.locator("#splitConfirm").click();
    await expect.poll(() => payments().length).toBe(3);
    expect(payments()[2]!.params).toMatchObject({
      amountMinor: 3333, split: { mode: "AMOUNT", expectedVersion: 3, amountMinor: 3333 },
    });
    await expect(page.locator("#splitHistoryDetails")).toHaveAttribute("open", "");
    await page.locator('#splitHistory [data-split-action="PRINT"]').first().click();
    await expect(page.locator("#splitConfirm")).toHaveText("Solicitar impresión");
    await page.locator("#splitConfirm").click();
    await expect.poll(() => calls.some(c => c.method === "waiter.tablePayment" &&
      c.params?.action === "PRINT" && c.params?.paymentId === "payment-1")).toBe(true);
    await page.locator('#splitHistory [data-split-action="REQUEST_VOID"]').first().click();
    await expect(page.locator("#splitConfirm")).toHaveText("Solicitar anulación");
    await page.locator("#splitConfirm").click();
    await expect.poll(() => calls.some(c => c.method === "waiter.tablePayment" &&
      c.params?.action === "REQUEST_VOID" && c.params?.paymentId === "payment-1")).toBe(true);
    expect(payments()).toHaveLength(3);
    await expect(page.locator("#splitHistory")).toContainText("Anulación solicitada");
    await page.locator("#splitPayBalance").click();
    await page.locator("#splitReview").click();
    await page.locator("#splitConfirm").click();
    await expect.poll(() => payments().length).toBe(4);
    expect(payments()[3]!.params).toMatchObject({ amountMinor: 15000, split: { mode: "AMOUNT", expectedVersion: 4, amountMinor: 15000 } });
    await expect(page.locator("#splitRetry")).toBeVisible();
    await expect(page.locator("#splitReview")).toBeHidden();
    await page.locator("#splitRetry").click();
    await expect.poll(() => payments().length).toBe(5);
    expect(payments()[4]).toEqual(payments()[3]);
    await expect(page.locator("#splitMessage")).toContainText("Pago registrado");
    expect(split.history).toHaveLength(4);
    expect(split.balanceMinor).toBe(0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
