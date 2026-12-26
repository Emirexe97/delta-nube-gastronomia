import { test, expect, type Page } from "@playwright/test";
import { waiterBrowserRelayLab } from "./waiter-browser-relay-lab";

async function storageLab() {
  const lab = await waiterBrowserRelayLab();
  return {
    ...lab,
    stats: () => ({ pairs: lab.stats().pairs, reads: lab.stats().stateReads }),
    async enter(page: Page) {
      const qr = await lab.invite();
      await page.goto(qr.url);
      await page.locator("#pin").fill("1234");
      await page.locator("#pairSubmit").click();
      await online(page);
      await expect(page.locator("#recoveryStatus")).toContainText("configurada");
      return qr.url;
    },
  };
}

async function online(page: Page) {
  await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 25000 });
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#welcome")).toHaveText("Ana");
  await expect(page.locator("#pin")).toBeHidden();
}

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });
test.setTimeout(90000);

for (const blocked of [false, true]) {
  test("reconstruye el marcador por cookie y recupera sin cookie; IDB bloqueado: " + blocked,
    async ({ page, context }) => {
      const lab = await storageLab();
      try {
        await lab.enter(page);
        await page.evaluate(() => localStorage.removeItem("waiter:device:v1"));
        await page.close();
        const second = await context.newPage();
        if (blocked) await second.addInitScript(() => {
          Object.defineProperty(window, "indexedDB", { get() {
            throw new DOMException("Temporary storage failure", "SecurityError");
          } });
        });
        await second.goto(lab.origin + "/waiter");
        await online(second);
        await expect.poll(() => second.evaluate(() => !!localStorage.getItem("waiter:device:v1"))).toBe(true);
        await second.close();
        await context.clearCookies();
        const third = await context.newPage();
        await third.goto(lab.origin + "/waiter");
        // No manual marker deletion, reload or PIN: the original proof must work.
        await online(third);
        expect(lab.stats().pairs).toBe(1);
      } finally { await lab.close(); }
    });
}

test("QR original con único respaldo: IDB vuelve y reconecta sin PIN ni recarga", async ({ page, context }) => {
  const lab = await storageLab();
  try {
    const qr = await lab.enter(page);
    await page.evaluate(() => localStorage.removeItem("waiter:device:v1"));
    await page.close();
    await context.clearCookies();
    const reopened = await context.newPage();
    await reopened.addInitScript(() => {
      const original = window.indexedDB;
      let blocked = true;
      const control = window as Window & { idbAttempts?: number; releaseIdb?: () => void };
      control.idbAttempts = 0;
      Object.defineProperty(window, "indexedDB", { get() {
        control.idbAttempts!++;
        if (blocked) throw new DOMException("Temporary storage failure", "SecurityError");
        return original;
      } });
      control.releaseIdb = () => { blocked = false; };
    });
    await reopened.goto(qr);
    // Boot probes a pending pairing first. Keep IDB blocked until the actual
    // invitation check has failed and the app has offered a session retry.
    await expect.poll(() => reopened.evaluate(() =>
      (window as Window & { idbAttempts?: number }).idbAttempts ?? 0
    )).toBeGreaterThan(1);
    await expect(reopened.locator("#pairMessage")).toContainText("Vamos a comprobar tu acceso");
    await expect(reopened.locator("#retrySession")).toBeVisible();
    await expect(reopened.locator("#pin")).toBeHidden();
    await reopened.evaluate(() => (window as Window & { releaseIdb?: () => void }).releaseIdb!());
    await online(reopened);
    expect(lab.stats().pairs).toBe(1);
  } finally { await lab.close(); }
});
