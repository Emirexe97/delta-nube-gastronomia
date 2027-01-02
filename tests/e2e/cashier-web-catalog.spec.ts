import { test as base, expect } from "@playwright/test";
import { createServer } from "node:http";

const products = [
  { id: "pizza", name: "Pizza", code: "PIZ", categoryName: "Pizzas", priceMinor: 10000, deliveryPriceMinor: 11000, halfGroup: null },
  { id: "burger", name: "Hamburguesa", code: "HAM", categoryName: "Burgers", priceMinor: 8000, deliveryPriceMinor: 9000, halfGroup: null },
  { id: "empanada", name: "Empanada", code: "EMP", categoryName: "Empanadas", priceMinor: 3000, deliveryPriceMinor: 3500, halfGroup: null },
];

const test = base.extend<{
  workspace: { frequentIds: string[]; calls: Array<{ method: string; params: any }>; open: () => Promise<void> };
}>({
  workspace: async ({ page }, use) => {
    const { cashierHtml } = await import("../../apps/orders-service/src/cashier-page.ts");
    const server = createServer((req, res) => {
      if (req.url === "/cashier") {
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(cashierHtml);
      } else { res.writeHead(404); res.end(); }
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing local address");
    const calls: Array<{ method: string; params: any }> = [];
    const responses = new Map<string, unknown>();
    const fixture = {
      frequentIds: ["empanada", "pizza"],
      calls,
      open: async () => {
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.goto("http://127.0.0.1:" + address.port + "/cashier");
        await expect(page.locator("#app")).toBeVisible();
        await page.locator("#tabNew").click();
        await expect(page.locator("#products .product")).toHaveCount(3);
      },
    };
    let order: any = null;
    let seq = 0;
    await page.route("**/v1/waiter/**", async route => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (path.endsWith("/session")) return route.fulfill({ json: { ok: true } });
      if (path.endsWith("/rpc")) {
        const { method, params } = req.postDataJSON();
        calls.push({ method, params });
        let result: any;
        if (method === "cashier.getState") result = {
          cashSessionId: "shift", cashier: { id: "cashier", name: "Caja" },
          orders: order ? [structuredClone(order)] : [], nextOffset: null,
        };
        else if (method === "cashier.getMenu") result = {
          products, modifiers: [], frequentProductIds: fixture.frequentIds, nextOffset: null,
        };
        else if (method === "cashier.getCustomers") result = { customers: [] };
        else if (method === "cashier.command") {
          const p = params;
          if (p.action === "CREATE") order = {
            id: "draft", number: 1, type: p.type, customerId: null,
            customerNameSnapshot: "", customerPhoneSnapshot: "", deliveryAddressSnapshot: "",
            deliveryFeeMinor: 0, notes: "", totalMinor: 0, items: [],
            createdAt: new Date().toISOString(), lifecycleStatus: "DRAFT", operationalStatus: "PENDING",
            intake: { channel: p.channel, state: "EDITING", owner: "MOBILE", mine: true, revision: 0,
              updatedAt: new Date().toISOString() },
          };
          if (!order) throw new Error("Command without draft: " + p.action);
          if (p.action === "DETAILS") Object.assign(order, {
            type: p.type, customerId: p.customerId, customerNameSnapshot: p.customerName,
            customerPhoneSnapshot: p.customerPhone, deliveryAddressSnapshot: p.deliveryAddress,
            deliveryFeeMinor: p.deliveryFeeMinor, notes: p.notes,
          });
          if (p.action === "ADD") {
            const product = products.find(x => x.id === p.productId)!;
            const amount = product.priceMinor * p.quantity;
            order.items.push({ id: "line" + order.items.length, productNameSnapshot: product.name,
              quantity: p.quantity, lineTotalMinor: amount, notes: p.notes });
            order.totalMinor += amount;
          }
          if (p.action === "CONFIRM") {
            order.lifecycleStatus = "CONFIRMED";
            order.intake.mine = false;
          }
          order.intake.revision++;
          result = { orderId: order.id, order: structuredClone(order), printJobId: p.print ? "print" : undefined };
        } else throw new Error("Unexpected RPC " + method);
        const id = "rpc-" + ++seq;
        responses.set(id, result);
        return route.fulfill({ status: 202, json: { requestId: id } });
      }
      if (path.includes("/requests/"))
        return route.fulfill({ json: { status: "completed", result: responses.get(path.split("/").pop()!) } });
      throw new Error("Unexpected route " + path);
    });
    try { await use(fixture); }
    finally {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  },
});

test("Frecuentes respeta el ranking, búsqueda y regreso a Todos", async ({ page, workspace }) => {
  await workspace.open();
  await page.locator("#frequentProducts").click();
  await expect(page.locator("#products .product-detail")).toHaveText([/Empanada/, /Pizza/]);
  await expect(page.locator("#frequentProducts")).toHaveAttribute("aria-pressed", "true");
  await page.locator("#search").fill("pizza");
  await expect(page.locator("#products .product-detail")).toHaveCount(1);
  await expect(page.locator("#products .product-detail")).toContainText("Pizza");
  await page.locator("#search").fill("hamburguesa");
  await expect(page.locator("#products")).toContainText("Sin coincidencias");
  await page.locator("#allProducts").click();
  await expect(page.locator("#products .product-detail")).toContainText("Hamburguesa");
  await page.locator("#search").fill("");
  await expect(page.locator("#products .product-detail")).toHaveText([/Pizza/, /Hamburguesa/, /Empanada/]);
  await expect(page.locator("#allProducts")).toHaveAttribute("aria-pressed", "true");
});

test("Frecuentes sin ventas muestra un estado vacío y permite volver a Todos", async ({ page, workspace }) => {
  workspace.frequentIds = [];
  await workspace.open();
  await page.locator("#frequentProducts").click();
  await expect(page.locator("#products .product")).toHaveCount(0);
  await expect(page.locator("#products")).toContainText("más vendidos");
  await page.locator("#allProducts").click();
  await expect(page.locator("#products .product")).toHaveCount(3);
});

test("Ticket permanece visible al editar cliente y F7 valida antes de imprimir una sola vez", async ({ page, workspace }) => {
  await workspace.open();
  await page.locator('[data-quick-add="0"]').click();
  await expect(page.locator("#draft")).toContainText("Pizza");
  await page.keyboard.press("F7");
  await expect(page.locator("#customerPanel")).toBeVisible();
  await expect(page.locator("#customerHint")).toBeVisible();
  expect(workspace.calls.filter(c => c.params.action === "CONFIRM")).toHaveLength(0);
  await expect(page.locator("#ticketPanel")).toBeInViewport({ ratio: 0.9 });
  await expect(page.locator("#draft")).toContainText("Pizza");
  await page.locator("#customerName").fill("Rita");
  await page.locator("#customerPhone").fill("1122334455");
  await expect(page.locator("#ticketPanel")).toBeInViewport({ ratio: 0.9 });
  await page.locator("#session").click();
  await expect(page.locator("#sessionDialog")).toBeVisible();
  await page.keyboard.press("F7");
  expect(workspace.calls.filter(c => c.params.action === "CONFIRM")).toHaveLength(0);
  await page.locator("#closeDialog").click();
  await page.keyboard.press("F7");
  await page.keyboard.press("F7");
  await expect.poll(() => workspace.calls.filter(c => c.params.action === "CONFIRM").length).toBe(1);
  expect(workspace.calls.find(c => c.params.action === "CONFIRM")?.params.print).toBe(true);
  await expect(page.locator("#composer")).toBeHidden();
});
