import { test, expect, chromium, firefox, webkit, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { localLab, prepare } from "./rush-lab";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

// One shared POS and ten isolated phones. This is a single cross-browser
// run, not one independent POS per Playwright project.
test.skip(process.env.GASTRONOMY_WAITER_MIXED_SALON !== "1", "Requires all five local browsers.");

type Phone = { context: BrowserContext; page: Page; index: number };

async function recognized({ page, index }: Phone) {
  await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 40_000 });
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#welcome")).toHaveText("Mozo QA " + (index + 1));
  await expect(page.locator("#pin")).toBeHidden();
}

test("diez mozos en cinco navegadores: corte conjunto, reinicio de servicio y baja individual", async () => {
  test.setTimeout(200_000);
  const lab = await localLab();
  const browsers: Browser[] = [];
  const phones: Phone[] = [];
  let pairs = 0, sends = 0;
  const devices = () => lab.pos.evaluate(async () =>
    (await window.gastronomy.getWaiterDeskStatus()).sessions
      .map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
  try {
    const { staff } = await prepare(lab.pos, true);
    for (const [engine, options] of [
      [chromium, {}], [chromium, { channel: "chrome" }], [chromium, { channel: "msedge" }],
      [firefox, {}], [webkit, {}],
    ] as const) {
      const browser = await engine.launch({ ...options, headless: true });
      browsers.push(browser);
      for (let i = 0; i < 2; i++) {
        const context = await browser.newContext({
          viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block",
        });
        context.on("request", request => {
          if (request.method() !== "POST") return;
          if (request.url() === lab.origin + "/v1/waiter/pair") pairs++;
          if (request.url() === lab.origin + "/v1/waiter/rpc" &&
              request.postDataJSON().method === "waiter.submitBatch") sends++;
        });
        phones.push({ context, page: await context.newPage(), index: phones.length });
      }
    }
    await Promise.all(phones.map(async phone => {
      const waiter = staff[phone.index]!;
      const qr = await lab.pos.evaluate(waiterId => window.gastronomy.issueWaiterQr({ waiterId }), waiter.id);
      const url = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
      expect(url?.startsWith(lab.origin + "/waiter#")).toBe(true);
      await phone.page.goto(url!);
      await phone.page.locator("#pin").fill(waiter.pin);
      await phone.page.locator("#pairSubmit").click();
      await recognized(phone);
      await expect(phone.page.locator("#recoveryStatus")).toContainText("configurada");
    }));
    const before = await devices();
    expect(before).toHaveLength(10);
    expect(pairs).toBe(10);
    lab.setRelayOutage(true);
    await Promise.all(phones.map(async ({ context, page }) => {
      await context.setOffline(true);
      await expect(page.locator("#networkNotice")).toBeVisible({ timeout: 20_000 });
    }));
    // Cross the 10-second heartbeat deadline with every phone offline.
    await new Promise(resolve => setTimeout(resolve, 11_000));
    lab.setRelayOutage(false);
    const signal = Date.now();
    await Promise.all(phones.map(async phone => {
      await phone.context.setOffline(false);
      await recognized(phone);
    }));
    console.log("Recuperación conjunta (ms):", Date.now() - signal);
    expect(await devices()).toEqual(before);
    expect(pairs).toBe(10);

    await Promise.all(phones.map(async ({ context, page, index }) => {
      await page.close();
      if (index % 2 === 0) await context.clearCookies();
    }));
    await lab.restartRelay();
    const restart = Date.now();
    await Promise.all(phones.map(async phone => {
      phone.page = await phone.context.newPage();
      await phone.page.goto(lab.origin + "/waiter");
      await recognized(phone);
    }));
    console.log("Reapertura conjunta tras reinicio (ms):", Date.now() - restart);
    expect(await devices()).toEqual(before);
    expect(pairs).toBe(10);
    const removed = before.find(s => s.name === "Mozo QA 3")!;
    await lab.pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), removed.id);
    await Promise.all(phones.map(async phone => {
      await phone.page.reload();
      if (phone.index === 2) {
        await expect(phone.page.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 20_000 });
        await expect(phone.page.locator("#app")).toBeHidden();
      } else await recognized(phone);
    }));
    expect(await devices()).toEqual(before.filter(s => s.id !== removed.id));
    expect(pairs).toBe(10);
    expect(sends).toBe(0);
    expect(await lab.slips()).toHaveLength(0);
  } finally {
    await Promise.allSettled(browsers.map(browser => browser.close()));
    await lab.close();
  }
});
