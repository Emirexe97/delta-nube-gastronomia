import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { fixture, sampleState } from "./waiter-session-fixture";

async function pair(page: Page, origin: string) {
  await page.goto(origin + "/waiter#tenant=test-tenant&terminal=test-terminal&challenge=network-handoff");
  await page.locator("#pin").fill("1234");
  await page.locator("#pairSubmit").click();
  await expect(page.locator("#welcome")).toHaveText("Ana");
}

async function recovered(page: Page, name: string) {
  await expect(page.locator("#welcome")).toHaveText(name, { timeout: 12000 });
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#connection")).toHaveText("En línea");
  await expect(page.locator("#pairing")).toBeHidden();
  await expect(page.locator("#pin")).toBeHidden();
}

async function cleanup(context: BrowserContext, mock: Awaited<ReturnType<typeof fixture>>) {
  await context.close();
  mock.release();
  mock.server.closeAllConnections();
  await new Promise<void>(resolve => mock.server.close(() => resolve()));
}

test("ráfagas alternadas de red no pierden el turno ni repiten la vinculación", async ({ browser }) => {
  const state = sampleState(), mock = await fixture(state);
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    await pair(page, mock.origin);
    for (let round = 0; round < 3; round++) {
      mock.authModes.push("offline-once");
      await page.evaluate(() => {
        window.dispatchEvent(new Event("offline"));
        window.dispatchEvent(new Event("online"));
        window.dispatchEvent(new Event("offline"));
      });
      mock.authModes.push("normal");
      state.waiter.name = "Ana red " + round;
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await recovered(page, state.waiter.name);
    }
    expect(mock.pairSubmits).toHaveLength(1);
    expect(mock.calls.filter(c => c.method === "waiter.getState").length).toBeGreaterThan(3);
  } finally { await cleanup(context, mock); }
});

test("una lectura anterior al corte que responde tarde no pisa el estado recuperado", async ({ browser }) => {
  const state = sampleState(), mock = await fixture(state);
  const context = await browser.newContext({ serviceWorkers: "block" });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let captured = false, finished = false;
  try {
    const page = await context.newPage();
    await pair(page, mock.origin);
    await page.route("**/v1/waiter/requests/*", async route => {
      if (captured) return route.continue();
      const response = await route.fetch();
      captured = true;
      await gate;
      try { await route.fulfill({ response }); } catch { /* aborted by handoff */ }
      finally { finished = true; }
    });
    await page.locator("#reconnect").click();
    await expect.poll(() => captured).toBe(true);
    state.waiter.name = "Ana conexión nueva";
    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });
    await recovered(page, state.waiter.name);
    release();
    await expect.poll(() => finished).toBe(true);
    await recovered(page, state.waiter.name);
    expect(mock.pairSubmits).toHaveLength(1);
  } finally { release(); await cleanup(context, mock); }
});

test("volver del segundo plano recupera aun si navigator sigue indicando offline", async ({ browser }) => {
  const state = sampleState(), mock = await fixture(state);
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    await pair(page, mock.origin);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("offline"));
    });
    state.waiter.name = "Ana al volver";
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await recovered(page, state.waiter.name);
    expect(await page.evaluate(() => navigator.onLine)).toBe(false);
    expect(mock.pairSubmits).toHaveLength(1);
  } finally { await cleanup(context, mock); }
});

test("perder el envío de desvinculación no inventa una baja ni obliga a repetir PIN", async ({ browser }) => {
  const state = sampleState(), mock = await fixture(state);
  const context = await browser.newContext({ serviceWorkers: "block" });
  let lost = 0;
  try {
    const page = await context.newPage();
    await pair(page, mock.origin);
    await page.route("**/v1/waiter/rpc", route => {
      if (route.request().postDataJSON().method !== "waiter.revoke") return route.continue();
      lost++;
      return route.abort("internetdisconnected");
    });
    page.on("dialog", dialog => void dialog.accept());
    await page.locator("#sessionMenuTrigger").click();
    await page.locator("#logout").click();
    await expect(page.locator("#appMessage")).toContainText(/No se confirmó/i);
    state.waiter.name = "Ana turno vigente";
    await page.evaluate(() => {
      window.dispatchEvent(new Event("offline"));
      window.dispatchEvent(new Event("online"));
    });
    await recovered(page, state.waiter.name);
    expect(lost).toBe(1);
    expect(mock.pairSubmits).toHaveLength(1);
  } finally { await cleanup(context, mock); }
});
