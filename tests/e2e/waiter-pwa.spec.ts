import { test, expect } from "@playwright/test";
import { createServer } from "node:net";
import { createServer as createHttpServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waiterBrowserRelayLab } from "./waiter-browser-relay-lab";
import { request } from "node:http";

test("reopens all waiter entry variants offline without caching invitations or pairing twice", async ({ browser }) => {
  const lab = await waiterBrowserRelayLab();
  let down = false;
  let base = "";
  const proxy = createHttpServer((req, res) => {
    if (down) { req.socket.destroy(); return; }
    const target = new URL(lab.origin);
    const headers = { ...req.headers, host: target.host };
    if (headers.origin) headers.origin = lab.origin;
    if (headers.referer) headers.referer = headers.referer.replace(base, lab.origin);
    const upstream = request({ hostname: target.hostname, port: target.port, path: req.url,
      method: req.method, headers }, reply => {
      res.writeHead(reply.statusCode!, reply.headers);
      reply.pipe(res);
    });
    upstream.on("error", () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  const address = proxy.address();
  if (!address || typeof address === "string") throw new Error("No port");
  base = "http://127.0.0.1:" + address.port;
  const context = await browser.newContext({ serviceWorkers: "allow" });
  try {
    const page = await context.newPage();
    const invite = new URL((await lab.invite()).url);
    // Do not log the invitation or include it in assertion messages.
    await page.goto(base + "/waiter" + invite.hash);
    await page.locator("#pin").fill("1234");
    await page.locator("#pairSubmit").click();
    const online = async (p: typeof page) => {
      await expect(p.locator("#connection")).toHaveText("En línea", { timeout: 30000 });
      await expect(p.locator("#welcome")).toHaveText("Ana");
      await expect(p.locator("#app")).toBeVisible();
      await expect(p.locator("#pin")).toBeHidden();
    };
    await online(page);
    await expect(page.locator("#recoveryStatus")).toContainText("configurada");
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.close();
    down = true;
    proxy.closeAllConnections();
    await expect(fetch(base + "/waiter")).rejects.toThrow();
    const variants = ["/waiter", "/waiter/", "/waiter#section", "/waiter" + invite.hash,
      "/waiter?utm_source=qa", "/waiter?v=1", "/waiter/?v=1"];
    let qrPage: typeof page | undefined;
    for (const [index, suffix] of variants.entries()) {
      const p = await context.newPage();
      // Do not use the URL in assertion messages.
      const response = await p.goto(base + suffix);
      expect(response?.status(), "variant " + index).toBe(200);
      await expect(p.locator('meta[name="waiter-pwa"]')).toHaveAttribute("content", "shell-v1");
      await expect(p).toHaveTitle("Comandas");
      expect(await p.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
      if (index === 3) qrPage = p;
      else await p.close();
    }
    const cached = await qrPage!.evaluate(async () => {
      const keys = await caches.keys();
      return (await Promise.all(keys.map(async key =>
        (await (await caches.open(key)).keys()).map(req => req.url)))).flat();
    });
    expect(cached.sort()).toEqual([
      "/waiter", "/waiter/manifest.webmanifest", "/waiter/icon-192.png",
      "/waiter/icon-512.png", "/waiter/icon-180.png", "/waiter/icon-maskable-512.png",
    ].map(path => base + path).sort());
    down = false;
    // A restored signal must recover the existing waiter without a new PIN.
    await qrPage!.evaluate(() => window.dispatchEvent(new Event("online")));
    await online(qrPage!);
    // WebKit used to leave this tab at about:blank after the failed QR
    // navigation. Reload the very same document, not just a fresh URL.
    expect((await qrPage!.reload())?.status()).toBe(200);
    await online(qrPage!);
    await qrPage!.goto(base + "/waiter");
    await online(qrPage!);
    expect(lab.stats().pairs).toBe(1);
  } finally {
    await context.close();
    proxy.closeAllConnections();
    await new Promise<void>(resolve => proxy.close(() => resolve()));
    await lab.close();
  }
});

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
  let interruptInstall = true, attempts = 0;
  service.server.prependListener("request", req => {
    if (req.url === "/waiter/sw.js" && interruptInstall) {
      attempts++;
      req.socket.destroy();
    }
  });
  service.server.on("connection", socket => { if (outage) socket.destroy(); });
  const context = await browser.newContext({ serviceWorkers: "allow" });
  try {
    const page = await context.newPage();
    await page.goto(base + "/waiter");
    await expect.poll(() => attempts).toBeGreaterThan(0);
    await expect(page.locator("#offlineShell")).toContainText("No se pudo", { timeout: 18000 });
    interruptInstall = false;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 12000 });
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

test("controlled navigation falls back for unavailable or incomplete documents, not access denials", async ({ browser }) => {
  const { handleWaiterPwa } = await import("../../apps/orders-service/dist/waiter-pwa.js");
  const { waiterHtml } = await import("../../apps/orders-service/dist/waiter-page.js");
  let base = "", mode = "healthy";
  const csp = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'";
  const server = createHttpServer((req, res) => {
    const url = new URL(req.url!, base);
    if (handleWaiterPwa(req, res, url, base, waiterHtml)) return;
    if (url.pathname !== "/waiter" && url.pathname !== "/waiter/") {
      res.writeHead(404); res.end(); return;
    }
    const headers = { "content-type": "text/html; charset=utf-8", "content-security-policy": csp, "cache-control": "no-store" };
    if (mode === "429" || mode === "503" || mode === "403" || mode === "401") {
      res.writeHead(Number(mode), headers); res.end("<html><title>Unavailable</title></html>"); return;
    }
    if (mode === "cut" || mode === "hang" || mode === "short") {
      // Include the marker so checking only the head cannot pass this test.
      const partial = waiterHtml.slice(0, waiterHtml.indexOf('name="waiter-pwa"') + 100);
      if (mode === "short") { res.writeHead(200, headers); res.end(partial); return; }
      res.writeHead(200, { ...headers, "content-length": Buffer.byteLength(waiterHtml) });
      res.write(partial);
      if (mode === "cut") setTimeout(() => res.destroy(), 100);
      return;
    }
    res.writeHead(200, headers); res.end(waiterHtml);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No port");
  base = `http://127.0.0.1:${address.port}`;
  const context = await browser.newContext({ serviceWorkers: "allow" });
  try {
    const page = await context.newPage();
    await page.goto(base + "/waiter");
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    for (const failure of ["429", "503", "cut", "short", "hang"]) {
      mode = failure;
      const response = await page.goto(base + "/waiter/", { timeout: 15000 });
      expect(response?.status(), failure).toBe(200);
      expect(await response?.headerValue("content-security-policy"), failure).toBe(csp);
      await expect(page.locator('meta[name="waiter-pwa"]')).toHaveAttribute("content", "shell-v1");
      await expect(page).toHaveTitle("Comandas");
    }
    for (const denial of ["401", "403"]) {
      mode = denial;
      const response = await page.goto(base + "/waiter");
      expect(response?.status(), denial).toBe(Number(denial));
      await expect(page.locator('meta[name="waiter-pwa"]')).toHaveCount(0);
    }
  } finally {
    await context.close();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
