import { expect, test, type Page } from "@playwright/test";
import { fixture, sampleState } from "./waiter-session-fixture";

// Change the phone's civil clock, not the server's clock or browser timers.
async function installPhoneClock(page: Page, offset: number) {
  await page.addInitScript(initial => {
    const NativeDate = Date;
    let delta = initial;
    const PhoneDate = new Proxy(NativeDate, {
      construct(target, args, newTarget) {
        return Reflect.construct(target, args.length ? args : [NativeDate.now() + delta], newTarget);
      },
      apply() { return new NativeDate(NativeDate.now() + delta).toString(); },
      get(target, key, receiver) {
        if (key === "now") return () => NativeDate.now() + delta;
        return Reflect.get(target, key, receiver);
      },
    });
    window.Date = PhoneDate;
    (window as Window & { setPhoneOffset?: (value: number) => void }).setPhoneOffset = value => { delta = value; };
  }, offset);
}

async function setOffset(page: Page, offset: number) {
  await page.evaluate(value => {
    (window as Window & { setPhoneOffset?: (value: number) => void }).setPhoneOffset!(value);
  }, offset);
}

const hour = 60 * 60 * 1000;
for (const scenario of [
  { name: "teléfono adelantado desde la vinculación", initial: 72 * hour, after: 72 * hour, revoked: false },
  { name: "teléfono atrasado al perder WiFi", initial: 0, after: -72 * hour, revoked: false },
  { name: "salto a otro día durante el corte", initial: 0, after: 0, midnight: true, revoked: false },
  { name: "reloj retrocede durante una baja confirmada por caja", initial: 0, after: -7 * 24 * hour, revoked: true },
]) {
  test("continuidad con reloj alterado: " + scenario.name, async ({ browser }) => {
    const mock = await fixture(sampleState());
    const context = await browser.newContext({ serviceWorkers: "block" });
    try {
      const page = await context.newPage();
      await installPhoneClock(page, scenario.initial);
      await page.goto(mock.origin + "/waiter#tenant=test-tenant&terminal=test-terminal&challenge=clock-qa");
      await page.locator("#pin").fill("1234");
      await page.locator("#pairSubmit").click();
      await expect(page.locator("#app")).toBeVisible();
      await expect(page.locator("#welcome")).toHaveText("Ana");
      await expect(page.locator("#connection")).toHaveText("En línea");
      let midnightOffset = 0;
      if (scenario.midnight) {
        const beforeMidnight = await page.evaluate(() => {
          const target = new Date();
          target.setUTCHours(23, 59, 50, 0);
          return target.getTime() - Date.now();
        });
        midnightOffset = beforeMidnight;
        await setOffset(page, midnightOffset);
      }
      const priorReads = mock.calls.filter(c => c.method === "waiter.getState").length;
      await context.setOffline(true);
      await expect(page.locator("#connection")).toHaveText("Sin conexión");

      if (scenario.midnight) {
        // Move from 23:59:50 UTC to the next date without waiting overnight.
        await setOffset(page, midnightOffset + 20_000);
      } else {
        await setOffset(page, scenario.after);
      }
      if (scenario.revoked) mock.authModes.push("revoked");
      await context.setOffline(false);
      if (scenario.revoked) {
        await expect(page.locator("#app")).toBeHidden({ timeout: 15000 });
        await expect(page.locator("#pairMessage")).toContainText(/QR nuevo|desvinculado|revocado/i);
      } else {
        await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 15000 });
        await expect(page.locator("#app")).toBeVisible();
        await expect(page.locator("#welcome")).toHaveText("Ana");
        await expect(page.locator("#pin")).toBeHidden();
      }
      expect(mock.calls.filter(c => c.method === "waiter.getState").length).toBeGreaterThan(priorReads);
      expect(mock.pairSubmits).toHaveLength(1);
    } finally {
      await context.close();
      mock.server.closeAllConnections();
      await new Promise<void>(resolve => mock.server.close(() => resolve()));
    }
  });
}
