import { test, expect } from "@playwright/test";
import { createServer } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("real waiter route precaches only public shell and reopens offline", async ({ browser }) => {
  const { createOrdersServer } = await import("../../apps/orders-service/dist/server.js");
  const probe = createServer();
  await new Promise<void>(resolve => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("No port");
  const port = address.port;
  await new Promise<void>((resolve, reject) => probe.close(e => e ? reject(e) : resolve()));
  const dir = await mkdtemp(join(tmpdir(), "waiter-pwa-e2e-"));
  const base = `http://127.0.0.1:${port}`;
  const service = createOrdersServer({
    dbPath: join(dir, "orders.sqlite"), stores: [],
    waiterProvisionSecret: "x".repeat(32), waiterPublicBaseUrl: base + "/",
  });
  await new Promise<void>(resolve => service.server.listen(port, "127.0.0.1", resolve));
  let outage = false;
  service.server.on("connection", socket => { if (outage) socket.destroy(); });
  const context = await browser.newContext({ serviceWorkers: "allow" });
  try {
    const page = await context.newPage();
    await page.goto(base + "/waiter");
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const manifest = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(manifest).toBe("/waiter/manifest.webmanifest");
    // Private requests and invitation-like URLs must never enter Cache Storage.
    await page.evaluate(async () => {
      await fetch("/v1/waiter/session").catch(() => {});
      await fetch("/waiter?challenge=not-a-real-invitation").catch(() => {});
      await fetch("/cashier").catch(() => {});
    });
    const cached = await page.evaluate(async () => {
      const names = await caches.keys();
      const entries = await Promise.all(names.filter(n => n.startsWith("dn-waiter-shell-"))
        .map(async n => (await (await caches.open(n)).keys()).map(r => r.url)));
      return entries.flat();
    });
    expect(cached.sort()).toEqual([
      "/waiter", "/waiter/manifest.webmanifest", "/waiter/icon-192.png",
      "/waiter/icon-512.png", "/waiter/icon-180.png", "/waiter/icon-maskable-512.png",
    ].map(path => base + path).sort());
    // Drop the HTTP connection itself. WebKit's emulated offline mode on
    // Windows fails navigation before dispatching the service worker event.
    outage = true;
    service.server.closeAllConnections();
    await expect(fetch(base + "/waiter")).rejects.toThrow();
    const reopened = await context.newPage();
    const response = await reopened.goto(base + "/waiter");
    expect(response?.status()).toBe(200);
    expect(await reopened.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect(reopened).toHaveTitle("Comandas");
    const slash = await reopened.goto(base + "/waiter/");
    expect(slash?.status()).toBe(200);
    await expect(reopened.locator('meta[name="waiter-pwa"]')).toHaveAttribute("content", "shell-v1");
    const privateFailed = await reopened.evaluate(async () => {
      try { await fetch("/v1/waiter/session"); return false; } catch { return true; }
    });
    expect(privateFailed).toBe(true);
  } finally {
    await context.close();
    await service.close();
    await rm(dir, { recursive: true, force: true });
  }
});
