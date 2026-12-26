import { test, expect, type Page } from "@playwright/test";
import { fixture, sampleState } from "./waiter-session-fixture";

const deviceKey = "waiter:device:v1";
const invitation = (origin: string, challenge: string) =>
  origin + "/waiter#tenant=test-tenant&terminal=test-terminal&challenge=" + challenge;

async function pair(page: Page, origin: string, challenge: string) {
  await page.goto(invitation(origin, challenge));
  await page.locator("#pin").fill("1234");
  await page.locator("#pairSubmit").click();
  await expect(page.locator("#app")).toBeVisible();
}

async function sleepTab(page: Page) {
  await page.evaluate(() => {
    // Model a suspended tab that misses storage events while asleep.
    window.addEventListener("storage", event => event.stopImmediatePropagation(), true);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function wakeTab(page: Page) {
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
}

test("cambio de persona durante suspensión no adopta la identidad nueva con una marca ausente", async ({ browser }) => {
  const state = sampleState(), mock = await fixture(state);
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const old = await context.newPage(), next = await context.newPage();
    await pair(old, mock.origin, "ana");
    await expect(old.locator("#welcome")).toHaveText("Ana");
    await sleepTab(old);
    state.waiter = { id: "waiter-2", name: "Bruno" };
    await pair(next, mock.origin, "bruno");
    await expect(next.locator("#welcome")).toHaveText("Bruno");
    // Browser storage eviction is not a logout. The old tab must nevertheless
    // never adopt the new person's cookie as if it were its own old session.
    await next.evaluate(key => localStorage.removeItem(key), deviceKey);
    mock.authModes.push("stale-bearer");
    await wakeTab(old);
    await expect(old.locator("#app")).toBeHidden({ timeout: 8000 });
    await expect(old.locator("#welcome")).not.toHaveText("Bruno");
  } finally {
    await context.close();
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("desvinculación confirmada en otra pestaña invalida la pantalla activa", async ({ browser }) => {
  const mock = await fixture(sampleState());
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const first = await context.newPage(), second = await context.newPage();
    await pair(first, mock.origin, "ana");
    await second.goto(mock.origin + "/waiter");
    await expect(second.locator("#welcome")).toHaveText("Ana");
    let revoked = false;
    await second.route("**/v1/waiter/rpc", route => {
      if (route.request().postDataJSON().method !== "waiter.revoke") return route.continue();
      revoked = true;
      return route.fulfill({ status: 202, json: { requestId: "confirmed-revoke" } });
    });
    await second.route("**/v1/waiter/requests/confirmed-revoke", route => {
      mock.authModes.push("revoked");
      return route.fulfill({ json: { status: "completed", result: {} } });
    });
    second.on("dialog", dialog => void dialog.accept());
    await second.locator("#sessionMenuTrigger").click();
    await second.locator("#logout").click();
    await expect(second.locator("#app")).toBeHidden();
    expect(revoked).toBe(true);
    expect(await first.evaluate(key => localStorage.getItem(key), deviceKey)).toBeNull();
    // The POS has confirmed revocation, not merely lost a local marker.
    await expect(first.locator("#app")).toBeHidden({ timeout: 8000 });
    await expect(first.locator("#pairMessage")).toContainText(/QR nuevo|desvinculado|revocado/i);
  } finally {
    await context.close();
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("recargas concurrentes sin marcador conservan el mismo mozo en ambas pestañas", async ({ browser }) => {
  const mock = await fixture(sampleState());
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const first = await context.newPage(), second = await context.newPage();
    await pair(first, mock.origin, "ana");
    await second.goto(mock.origin + "/waiter");
    await expect(second.locator("#welcome")).toHaveText("Ana");
    await first.evaluate(key => localStorage.removeItem(key), deviceKey);
    await Promise.all([first.reload(), second.reload()]);
    for (const page of [first, second]) {
      await expect(page.locator("#welcome")).toHaveText("Ana", { timeout: 12000 });
      await expect(page.locator("#app")).toBeVisible();
      await expect(page.locator("#pairing")).toBeHidden();
    }
    expect(mock.pairSubmits).toHaveLength(1);
  } finally {
    await context.close();
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("perder sólo el marcador no equivale a una baja", async ({ browser }) => {
  const mock = await fixture(sampleState());
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const first = await context.newPage(), second = await context.newPage();
    await pair(first, mock.origin, "ana");
    await second.goto(mock.origin + "/waiter");
    await expect(second.locator("#welcome")).toHaveText("Ana");
    await second.evaluate(key => localStorage.removeItem(key), deviceKey);
    await first.locator("#reconnect").click();
    for (const page of [first, second]) {
      await expect(page.locator("#welcome")).toHaveText("Ana");
      await expect(page.locator("#app")).toBeVisible();
    }
    expect(mock.pairSubmits).toHaveLength(1);
  } finally {
    await context.close();
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("un 401 ended confirmado al despertar cierra la sesión aunque la cookie siga presente", async ({ browser }) => {
  const mock = await fixture(sampleState());
  const context = await browser.newContext({ serviceWorkers: "block" });
  try {
    const first = await context.newPage(), second = await context.newPage();
    await pair(first, mock.origin, "ana");
    await second.goto(mock.origin + "/waiter");
    await expect(second.locator("#welcome")).toHaveText("Ana");
    await sleepTab(first);
    let ended = 0;
    await context.route("**/v1/waiter/rpc", route => {
      if (route.request().postDataJSON().method !== "waiter.getState") return route.continue();
      ended++;
      return route.fulfill({ status: 401, json: { error: "unauthorized", sessionStatus: "ended", reason: "logout" } });
    });
    await wakeTab(first);
    await expect(first.locator("#app")).toBeHidden();
    await expect(first.locator("#pairMessage")).toContainText(/desvinculado|QR nuevo/i);
    expect(ended).toBeGreaterThan(0);
    await expect(second.locator("#app")).toBeHidden();
  } finally {
    await context.close();
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});
