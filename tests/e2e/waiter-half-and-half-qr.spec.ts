import { devices, expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createWaiterRelay } from "../../apps/desktop-shell/src/waiter-relay";
// The decoder is also used to verify the POS's exported QR image.
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

const requirePos = createRequire(resolve("apps/desktop-shell/package.json"));
const qr: { toDataURL(url: string, options: object): Promise<string> } = requirePos("qrcode");
const production = process.env.WAITER_HALF_PUBLIC === "1";
const origin = production ? "https://pedidos.deltanubeweb.com" : "http://localhost";
const cases = [
  { group: "pizzas", first: "Pizza Muzzarella", second: "Pizza Jamón", search: "jamon" },
  { group: "arepas", first: "Arepa de carne", second: "Arepa de queso", search: "queso" },
] as const;
type Line = { lineId: string; productId: string; secondProductId?: string; quantity: number; note: string };

for (const example of cases) {
  test(`QR y confirmación táctil de mitades: ${example.group}`, async ({ browser, browserName }) => {
    const snapshot = production ? null : process.env.WAITER_HALF_HTML_PATH
      ? await readFile(process.env.WAITER_HALF_HTML_PATH, "utf8")
      : (await import("../../apps/orders-service/dist/waiter-page.js")).waiterHtml;
    const challengeId = "synthetic-half-qr";
    const relay = createWaiterRelay({
      config: () => ({ origin, storeId: "test-store", installation: "test-pos", token: "fixture" }),
      fetch: async () => Response.json({ challengeId, expiresAt: new Date(Date.now() + 120_000).toISOString() }),
      process: async () => { throw new Error("No real terminal"); },
    });
    const { url } = await relay.invite(challengeId);
    const data = await qr.toDataURL(url, { errorCorrectionLevel: "M", margin: 4, width: 320 });
    const scanned = decodeWebSiteQr(Buffer.from(data.split(",")[1]!, "base64"));
    expect(scanned).toBe(url);

    const calls = new Map<string, unknown>();
    let submitted: Line[] = [], pairCount = 0;
    const state = {
      serverNow: new Date().toISOString(), cashSessionId: "turno-prueba", validUntil: "CASH_CLOSE",
      waiter: { id: "mozo-prueba", name: "Ana" }, waiterTableWorkflow: true,
      tables: [{ id: "table-2", number: 2, name: "Mesa 2", openOrderId: null as string | null }],
      menu: { halfAndHalfEnabled: true, categories: [{ id: "food", name: "Comidas" }], products: [
        { id: "first", name: example.first, categoryId: "food", halfAndHalfGroupId: example.group, priceMinor: 1200 },
        { id: "other", name: example.second, categoryId: "food", halfAndHalfGroupId: example.group, priceMinor: 1400 },
        { id: "incompatible", name: "Otra variedad", categoryId: "food", halfAndHalfGroupId: "otro-grupo", priceMinor: 900 },
      ] },
    };
    const context = await browser.newContext({
      ...devices[browserName === "webkit" ? "iPhone 13" : "Pixel 7"], serviceWorkers: "block",
    });
    const page = await context.newPage();
    const unexpected: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // Only the document GET is ever allowed to hit production; all business routes are mocked.
    await context.route("**/*", async (route) => {
      const req = route.request(), target = new URL(req.url()), method = req.method(), path = target.pathname;
      const json = (value: unknown) => route.fulfill({ json: value });
      if (target.origin === origin) {
        if (method === "GET" && path === "/waiter" && !target.search && req.isNavigationRequest()) {
          return production ? route.continue() : route.fulfill({ contentType: "text/html", body: snapshot! });
        }
        // Chromium and Firefox request different public icons on navigation.
        if (method === "GET" && !target.search && ["/favicon.ico", "/waiter/icon-180.png"].includes(path))
          return route.fulfill({ status: 204 });
        if (method === "GET" && path === "/waiter/manifest.webmanifest" && !target.search)
          return route.fulfill({ contentType: "application/manifest+json", body: JSON.stringify({ name: "Comandas", start_url: "/waiter" }) });
        // A fresh phone checks for a previous pairing before showing the PIN.
        if (method === "GET" && path === "/v1/waiter/session" && !pairCount) {
          expect(req.headers()["x-waiter-invitation"]).toBe(createHash("sha256").update(challengeId).digest("hex"));
          return route.fulfill({ status: 401, json: { error: "unauthorized", sessionStatus: "missing" } });
        }
        if (method === "POST" && path === "/v1/waiter/pair") {
          expect(req.postDataJSON()).toEqual({ tenantId: "test-store", terminalId: "test-pos", challengeId, pin: "1234" });
          pairCount++;
          return json({ requestId: "pair-fixture" });
        }
        if (method === "GET" && path === "/v1/waiter/pair/pair-fixture") {
          // A normal pairing includes a backup. Omitting it would exercise
          // the repair endpoint instead of the intended table workflow.
          return json({ status: "completed", result: { sessionToken: "paired-fixture" },
            recovery: { id: "a".repeat(64), ticket: "b".repeat(144), secret: Buffer.alloc(32, 1).toString("base64") } });
        }
        if (method === "POST" && path === "/v1/waiter/rpc") {
          const call = req.postDataJSON();
          if (call.method === "waiter.getState") calls.set(call.requestId, JSON.parse(JSON.stringify(state)));
          else if (call.method === "waiter.getTable") calls.set(call.requestId, {
            tableId: "table-2", orderId: state.tables[0]!.openOrderId, items: [], canPrint: false,
          });
          else if (call.method === "waiter.submitBatch") {
            expect(submitted).toHaveLength(0);
            expect(call.params.printMode).toBe("NONE");
            submitted = call.params.lines;
            state.tables[0]!.openOrderId = "order-fixture";
            calls.set(call.requestId, { requestId: call.requestId, orderId: "order-fixture", status: "RECORDED",
              acceptedLineIds: submitted.map((line) => line.lineId) });
          } else {
            unexpected.push(call.method);
            return route.abort();
          }
          return json({ requestId: call.requestId });
        }
        const requestId = /^\/v1\/waiter\/requests\/(.+)$/.exec(path)?.[1];
        if (method === "GET" && requestId && calls.has(requestId)) {
          return json({ status: "completed", result: calls.get(requestId) });
        }
      }
      unexpected.push(`${method} ${path}`);
      return route.abort();
    });

    try {
      const response = await page.goto(scanned!);
      expect(response?.status()).toBe(200);
      if (production) {
        const expectedHash = process.env.WAITER_HALF_PUBLIC_SHA256 ?? "";
        expect(expectedHash).toMatch(/^[0-9a-f]{64}$/);
        expect(createHash("sha256").update(await response!.body()).digest("hex")).toBe(expectedHash);
      }
      await page.locator("#pin").fill("1234");
      await page.locator("#pairSubmit").tap();
      await page.locator("#tableNumber").fill("2");
      await page.locator("#tableNumber").press("Enter");
      await expect(page.locator("#menuCard")).toBeVisible();
      const half = page.getByRole("button", { name: `Mitad y mitad: ${example.first}`, exact: true });
      await half.tap();
      const dialog = page.locator("#itemDialog");
      const add = dialog.getByRole("button", { name: "Agregar al pedido", exact: true });
      const search = dialog.getByLabel("Buscar otra mitad");
      const second = dialog.getByLabel("Otra mitad", { exact: true });
      await expect(add).toBeVisible();
      await expect(add).toBeDisabled();
      await expect(second.locator("option")).toHaveCount(2); // Only the placeholder and compatible second product.
      await second.selectOption("other");
      await expect(add).toBeEnabled();
      await expect(dialog).toBeVisible(); // Choosing from the list does not add on its own.
      await search.fill("inexistente");
      await expect(add).toBeDisabled();
      await search.fill(example.search);
      await expect(second).toHaveValue("other");
      await expect(add).toBeEnabled(); // Unique search match — no synthetic change or Enter required.
      await expect(page.locator("#draft strong")).toHaveCount(0);
      await add.tap();
      await expect(dialog).toBeHidden();
      await page.locator("#reviewOrder").tap();
      await expect(page.locator("#draft strong")).toHaveText(`Mitad ${example.first} / mitad ${example.second}`);
      // A second tap at the same point within 800 ms is a protected double tap,
      // not an intentional confirmation. waiter-redesign covers that gesture.
      await page.waitForTimeout(900);
      await page.locator("#confirmOnly").tap();
      await expect.poll(() => submitted).toEqual([
        { lineId: expect.any(String), productId: "first", secondProductId: "other", quantity: 1, note: "" },
      ]);
      await expect(page.locator("#printStatus")).not.toBeEmpty();

      // A settings change must hide the action after refreshing the state.
      state.menu.halfAndHalfEnabled = false;
      await page.locator("#sessionMenuTrigger").tap();
      await page.locator("#sessionRefresh").tap();
      await expect(page.locator("#printCard")).toBeVisible();
      await page.locator("#keepTable").tap();
      await expect(page.locator(".product-name").filter({ hasText: example.first })).toBeVisible();
      await expect(half).toHaveCount(0);
      expect(pairCount).toBe(1);
      expect(unexpected).toEqual([]);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
