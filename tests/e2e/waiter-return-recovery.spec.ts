import { expect, type Page } from "@playwright/test";
import { test, recognized } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });

async function blockIdbAtBoot(page: Page) {
  await page.addInitScript(() => {
    const db = window.indexedDB;
    let blocked = true;
    Object.defineProperty(window, "indexedDB", { get() {
      if (blocked) throw new DOMException("No disponible", "SecurityError");
      return db;
    } });
    (window as Window & { releaseIdb?: () => void }).releaseIdb = () => { blocked = false; };
  });
}

async function releaseIdb(page: Page) {
  // Wait for the actual recovery UI, not merely the first boot-time IDB probe.
  await expect(page.locator("#retrySession")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#pin")).toBeHidden();
  await page.evaluate(() => (window as Window & { releaseIdb?: () => void }).releaseIdb!());
}

function countNavigations(page: Page) {
  let navigations = 0;
  page.on("request", request => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) navigations++;
  });
  return () => navigations;
}

for (const scenario of [
  "reconstruir", "sin-marcas", "limpia-sin-marcas", "solo-respaldo",
  "dos-fallos-alta", "dos-fallos-alta-qr", "dos-fallos-alta-manual", "alta-control"
] as const) {
  test("regresa al mismo mozo sin PIN ni recarga: " + scenario, async ({ page, context, turn }) => {
    let qr = "";
    page.on("framenavigated", frame => {
      if (frame.url().startsWith(turn.origin + "/waiter#")) qr = frame.url();
    });
    const pending = scenario.includes("alta");
    if (pending) await page.route("**/v1/waiter/pair/*", route => route.abort("failed"));

    await turn.enter(page, 0);
    if (pending) {
      // The POS may have completed pairing, but the phone has no final reply.
      await expect(page.locator("#pairSubmit")).toHaveText("Consultar estado", { timeout: 20_000 });
    } else {
      await recognized(page, 0);
      await expect(page.locator("#recoveryStatus")).toContainText("configurada");
      await page.evaluate(() => localStorage.clear());
    }
    expect(qr.length).toBeGreaterThan(0);
    await expect.poll(async () => (await turn.devices()).length, { timeout: 15_000 }).toBe(1);
    const before = await turn.devices();
    await page.close();

    if (scenario === "reconstruir") {
      // A retained cookie must rebuild the marker before the cookie is lost.
      const viaCookie = await context.newPage();
      await viaCookie.goto(turn.origin + "/waiter");
      await recognized(viaCookie, 0);
      await expect.poll(() => viaCookie.evaluate(() => !!localStorage.getItem("waiter:device:v1"))).toBe(true);
      await viaCookie.close();
    }

    await context.clearCookies();
    const phone = await context.newPage();
    const blocked = scenario.includes("sin-marcas") || scenario.startsWith("dos-fallos");
    if (blocked) await blockIdbAtBoot(phone);
    const manual = scenario === "dos-fallos-alta-manual";
    const history = !manual && !["limpia-sin-marcas", "dos-fallos-alta", "alta-control"].includes(scenario);
    const navigations = countNavigations(phone);
    await phone.goto(history ? qr : turn.origin + "/waiter");
    if (blocked) await releaseIdb(phone);

    // Automatic unless specifically testing the manual retry. Neither path
    // may reload, submit another PIN, or obtain a second POS session.
    if (manual) await phone.locator("#retrySession").click();
    await recognized(phone, 0);
    await expect(phone.locator("#recoveryStatus")).toContainText("configurada");
    expect(navigations()).toBe(1);
    expect(await turn.devices()).toEqual(before);
    expect(turn.traffic.pairs).toBe(1);
    expect(turn.traffic.sends).toHaveLength(0);
    expect(await turn.slips()).toHaveLength(0);
    await phone.close();
  });
}

async function hasDefinitiveBackup(page: Page) {
  return page.evaluate(() => new Promise<boolean>((resolve, reject) => {
    const open = indexedDB.open("waiter-turn-v1", 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("device")) { db.close(); resolve(false); return; }
      const tx = db.transaction("device", "readonly");
      const read = tx.objectStore("device").get("current");
      read.onerror = () => reject(read.error);
      read.onsuccess = () => resolve(!!read.result);
      tx.oncomplete = () => db.close();
    };
  }));
}

for (const gotCookie of [true, false]) {
  test("respuesta truncada tras vencer el plazo, cookie=" + gotCookie, async ({ page, context, turn }) => {
    const realTime = process.env.GASTRONOMY_WAITER_LONG_OUTAGE === "1";
    test.setTimeout(realTime ? 220_000 : 75_000);
    if (!realTime) await page.clock.install();
    let cut = false, restored = false, resumedReads = 0;
    page.on("request", request => {
      if (restored && /\/v1\/waiter\/(session|pair\/[^/]+|recovery\/delivery)(\?|$)/.test(request.url()))
        resumedReads++;
    });
    await page.route("**/v1/waiter/pair/*", async route => {
      if (restored) return realTime ? route.continue() : route.fulfill({ json: { status: "expired" } });
      if (cut) return route.abort("connectionreset");
      const response = await route.fetch();
      if ((await response.json()).status !== "completed") return route.fulfill({ response });
      cut = true;
      // route.fetch shares the cookie jar; retain or remove the installed
      // HttpOnly cookie to distinguish the two recovery paths.
      if (gotCookie) return route.fulfill({ response, body: "{" });
      await context.clearCookies();
      return route.abort("connectionreset");
    });
    if (!realTime) await page.route("**/v1/waiter/recovery/delivery", route => restored
      ? route.fulfill({ status: 404, json: { error: { code: "not_found" } } })
      : route.abort("connectionreset"));
    const navigations = countNavigations(page);
    await turn.enter(page, 0);
    await expect(page.locator("#pairSubmit")).toHaveText("Consultar estado", { timeout: 20_000 });
    expect(cut).toBe(true);
    const before = await turn.devices();
    expect(before).toHaveLength(1);
    expect((await context.cookies()).some(c => c.name === "waiter_session")).toBe(gotCookie);
    expect(await hasDefinitiveBackup(page)).toBe(false);

    // Virtual client time keeps the normal matrix fast; pair/delivery replies
    // above model the relay's expired result. Opt in to a real 124s outage.
    if (realTime) await new Promise(resolve => setTimeout(resolve, 124_000));
    else await page.clock.fastForward(124_000);
    restored = true;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    if (gotCookie) {
      await recognized(page, 0);
    } else {
      // The transient delivery key is not a definitive backup. It must never
      // grant access after expiry without a cookie or saved recovery proof.
      await expect(page.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 20_000 });
      await expect(page.locator("#app")).toBeHidden();
      expect(await hasDefinitiveBackup(page)).toBe(false);
    }
    expect(resumedReads).toBeGreaterThan(0);
    expect(navigations()).toBe(1);
    expect(await turn.devices()).toEqual(before);
    expect(turn.traffic.pairs).toBe(1);
    expect(turn.traffic.sends).toHaveLength(0);
    expect(await turn.slips()).toHaveLength(0);
  });
}
