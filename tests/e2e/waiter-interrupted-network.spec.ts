import { test, expect, type Page } from "@playwright/test";
import { waiterBrowserRelayLab } from "./waiter-browser-relay-lab";

test.use({ serviceWorkers: "block" });

async function online(page: Page, timeout = 18000) {
  await expect(page.locator("#connection")).toHaveText("En línea", { timeout });
  await expect(page.locator("#welcome")).toHaveText("Ana");
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#pin")).toBeHidden();
}

async function blockDb(page: Page) {
  await page.addInitScript(() => {
    const db = window.indexedDB;
    let blocked = true;
    Object.defineProperty(window, "indexedDB", { configurable: true, get() {
      if (blocked) throw new DOMException("temporary", "SecurityError");
      return db;
    } });
    (window as Window & { releaseDb?: () => void }).releaseDb = () => { blocked = false; };
  });
}

async function releaseDb(page: Page) {
  await page.evaluate(() => (window as Window & { releaseDb?: () => void }).releaseDb!());
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
}

async function pair(page: Page, lab: Awaited<ReturnType<typeof waiterBrowserRelayLab>>) {
  const invite = await lab.invite();
  await page.goto(invite.url);
  await page.locator("#pin").fill("1234");
  await page.locator("#pairSubmit").click();
  await online(page);
  await expect(page.locator("#recoveryStatus")).toContainText("configurada");
}

test.describe("Dos pestañas durante recuperación", () => {
  test.setTimeout(90000);
  for (const scenario of ["cookie-first", "marker-first", "late-session", "retry-overlap"] as const) {
    test(scenario, async ({ context }) => {
      const lab = await waiterBrowserRelayLab();
      let release = () => {};
      try {
        const first = await context.newPage();
        await pair(first, lab);
        const second = await context.newPage();
        await blockDb(second);
        const gate = new Promise<void>(r => { release = r; });
        let seen!: () => void;
        const reached = new Promise<void>(r => { seen = r; });
        let intercepted = 0;
        if (scenario === "late-session" || scenario === "retry-overlap") {
          await second.route("**/v1/waiter/rpc", async route => {
            if (route.request().postDataJSON().method !== "waiter.getState" || ++intercepted !== 1) return route.continue();
            const response = await route.fetch();
            seen();
            await gate;
            await route.fulfill({ response }).catch(() => {});
          });
        }
        await first.evaluate(() => localStorage.removeItem("waiter:device:v1"));
        if (scenario === "marker-first") {
          await first.locator("#reconnect").click();
          await expect.poll(() => first.evaluate(() => !!localStorage.getItem("waiter:device:v1"))).toBe(true);
          await context.clearCookies();
        }
        await second.goto(lab.origin + "/waiter");
        if (scenario === "late-session" || scenario === "retry-overlap") {
          await expect.poll(() => intercepted, { timeout: 8000 }).toBeGreaterThan(0);
          await reached;
          await context.clearCookies();
          await first.locator("#reconnect").click();
          if (scenario === "retry-overlap") {
            await second.evaluate(() => window.dispatchEvent(new Event("online")));
          }
          release();
        } else if (scenario === "cookie-first") {
          await expect.poll(() => second.evaluate(() => !!localStorage.getItem("waiter:device:v1"))).toBe(true);
          await context.clearCookies();
          await first.locator("#reconnect").click();
        }
        await releaseDb(second);
        await Promise.all([online(first), online(second)]);
        for (const page of [first, second]) {
          await expect(page.locator("#pairMessage")).not.toContainText("Cambió el acceso");
        }
        expect(lab.stats().pairs).toBe(1);
      } finally { release(); await lab.close(); }
    });
  }

  test("cookie-first con 401 missing real atrasado", async ({ context }) => {
    const lab = await waiterBrowserRelayLab();
    let release = () => {};
    try {
      const first = await context.newPage();
      await pair(first, lab);
      await context.clearCookies();
      const second = await context.newPage();
      await blockDb(second);
      const gate = new Promise<void>(r => { release = r; });
      let seen!: () => void;
      const reached = new Promise<void>(r => { seen = r; });
      let count = 0, status = 0, kind = "";
      await second.route("**/v1/waiter/rpc", async route => {
        if (route.request().postDataJSON().method !== "waiter.getState" || ++count !== 1) return route.continue();
        const response = await route.fetch();
        status = response.status();
        kind = (await response.json()).sessionStatus ?? "";
        seen();
        await gate;
        await route.fulfill({ response }).catch(() => {});
      });
      await second.goto(lab.origin + "/waiter");
      await expect.poll(() => status, { timeout: 8000 }).toBe(401);
      await reached;
      expect(kind).toBe("missing");
      await first.evaluate(() => { localStorage.removeItem("waiter:device:v1"); sessionStorage.clear(); });
      await first.reload();
      await online(first);
      await expect.poll(async () => (await context.cookies()).some(c => c.name === "waiter_session")).toBe(true);
      release();
      await releaseDb(second);
      await Promise.all([online(first), online(second)]);
      await expect(second.locator("#pairMessage")).not.toContainText("Cambió el acceso");
      expect(lab.stats().pairs).toBe(1);
    } finally { release(); await lab.close(); }
  });
});

test.describe("Portal de red durante recuperación", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.setTimeout(180000);
  for (const kind of ["control", "rpc-html", "rpc-json", "poll-html", "poll-json"] as const) {
    test(kind, async ({ context }) => {
      const lab = await waiterBrowserRelayLab();
      const page = await context.newPage();
      let pairs = 0, hits = 0;
      let phase: "normal" | "down" | "portal" = "normal";
      const stateIds = new Set<string>();
      page.on("request", req => {
        if (req.method() === "POST" && new URL(req.url()).pathname === "/v1/waiter/pair") pairs++;
      });
      await page.route("**/v1/waiter/**", async route => {
        const req = route.request(), url = new URL(req.url());
        const rpc = url.pathname.endsWith("/rpc"), poll = url.pathname.includes("/requests/");
        const isState = rpc && req.postDataJSON()?.method === "waiter.getState";
        if (phase === "down" && (rpc || poll)) return route.abort("internetdisconnected");
        const target = phase === "portal" && (
          (kind.startsWith("rpc-") && isState) ||
          (kind.startsWith("poll-") && poll && stateIds.has(url.pathname.split("/").at(-1)!))
        );
        if (target) {
          hits++;
          if (kind.endsWith("html")) return route.fulfill({ status: 200, contentType: "text/html", body: "<html>Sign in to Wi-Fi</html>" });
          return route.fulfill({ status: 200, json: { message: "Wi-Fi login required" } });
        }
        if (isState) {
          const response = await route.fetch();
          if (response.status() === 202) {
            const body = await response.json();
            if (body.requestId) stateIds.add(body.requestId);
          }
          return route.fulfill({ response });
        }
        return route.continue();
      });
      try {
        await pair(page, lab);
        phase = "down";
        await context.setOffline(true);
        await expect(page.locator("#connection")).toHaveText("Sin conexión");
        phase = "portal";
        await context.setOffline(false);
        if (kind !== "control") await expect.poll(() => hits, { timeout: 35000 }).toBeGreaterThan(0);
        // Start the full portal interval only after the first intercepted response.
        await page.waitForTimeout(35000);
        await expect(page.locator("#pin")).toBeHidden();
        await expect(page.locator("#welcome")).toHaveText("Ana");
        phase = "normal";
        await online(page, 65000);
        await page.getByRole("button", { name: "Mesa 4", exact: true }).click();
        await expect(page.locator("#productSearch")).toBeVisible();
        expect(pairs).toBe(1);
        expect(lab.stats().pairs).toBe(1);
      } finally { await lab.close(); }
    });
  }
});
