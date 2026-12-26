import { test, expect, type Page } from "@playwright/test";
import { localLab } from "./rush-lab";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

test("turno compartido: corte, recuperación por QR, denegaciones transitorias, roles y revocación selectiva", async ({ browser, browserName }) => {
  test.setTimeout(120_000);
  const lab = await localLab();
  const { pos, origin } = lab;
  // Use direct routing for deliberate 401s and lost recovery responses.
  // waiter-offline-pos covers the controlled PWA with the same real relay.
  const mobile = { viewport: { width: 390, height: 844 }, hasTouch: true,
    ...(browserName === "firefox" ? {} : { isMobile: true }), serviceWorkers: "block" as const };
  const deviceA = await browser.newContext(mobile);
  const deviceB = await browser.newContext(mobile);
  let pairs = 0;
  deviceA.on("request", r => {
    if (r.url().endsWith("/v1/waiter/pair") && r.method() === "POST") pairs++;
  });
  const invite = async (name: string, pin: string, cashier = false) => {
    const qr = await pos.evaluate(async ({ name, pin, cashier }) => {
      const api = window.gastronomy;
      const user = await api.createUser({
        fullName: name, roleCode: cashier ? "CASHIER" : "WAITER", pin, authorizerPin: "748259",
      });
      return api.issueWaiterQr({ waiterId: user.id, mode: cashier ? "CASHIER" : "WAITER" });
    }, { name, pin, cashier });
    const url = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
    expect(url?.startsWith(origin + (cashier ? "/cashier#" : "/waiter#"))).toBe(true);
    return url!;
  };
  const check = async (page: Page, name: string) => {
    await expect(page.locator("#welcome")).toContainText(name, { timeout: 15000 });
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator("#connection")).toHaveText("En línea");
  };
  const enter = async (page: Page, url: string, pin: string) => {
    await page.goto(url);
    await page.locator("#pin").fill(pin);
    await page.locator("#pairSubmit").click();
  };
  try {
    await pos.evaluate(async () => { await window.gastronomy.openCashSession({ openingAmountMinor: 0 }); });
    const address = await invite("Moza piloto", "5731");
    const first = await deviceA.newPage();
    await enter(first, address, "5731");
    await check(first, "Moza piloto");
    await expect(first.locator("#recoveryStatus")).toContainText("Recuperación del turno configurada");
    const details = await first.evaluate(async () => new Promise(resolve => {
      const request = indexedDB.open("waiter-turn-v1");
      request.onsuccess = () => {
        const db = request.result;
        const data = db.transaction("device").objectStore("device").get("current");
        data.onsuccess = () => {
          const record = data.result;
          resolve({ fields: Object.keys(record).sort(), extractable: record.key.extractable, usages: record.key.usages });
          db.close();
        };
      };
    }));
    expect(details).toEqual({ fields: ["generation", "id", "key", "ticket"], extractable: false, usages: ["sign"] });
    const other = await deviceB.newPage();
    const addressB = await invite("Mozo B", "5732");
    await enter(other, addressB, "5732");
    await check(other, "Mozo B");
    await first.bringToFront();
    await deviceA.setOffline(true);
    await expect(first.locator("#connection")).toHaveText("Sin conexión");
    await deviceA.setOffline(false);
    await expect(first.locator("#connection")).toHaveText("En línea", { timeout: 15000 });
    // Losing only the device marker while the tab is still authenticated
    // must not orphan its backup when the browser later kills that tab.
    await first.evaluate(() => localStorage.removeItem("waiter:device:v1"));
    await first.reload();
    await check(first, "Moza piloto");
    await expect(first.locator("#recoveryStatus")).toContainText("Recuperación del turno configurada");
    await first.close();
    // A killed tab loses sessionStorage. Losing the cookie as well must not
    // require another trip to the POS on the same enrolled browser.
    await deviceA.clearCookies();
    const restored = await deviceA.newPage();
    // The proof itself can also be interrupted. It is safe to ask for a
    // fresh challenge, but it is never safe to repeat the PIN.
    let attempts = 0;
    await restored.route("**/v1/waiter/recovery", route =>
      ++attempts === 1 ? route.abort("connectionreset") : route.continue());
    await restored.goto(origin + "/waiter");
    await check(restored, "Moza piloto");
    expect(attempts).toBe(2);
    expect(pairs).toBe(1);
    expect((await deviceA.cookies()).some(c => c.name === "waiter_session" && c.httpOnly)).toBe(true);
    expect(await restored.evaluate(() => sessionStorage.getItem("waiter:session:v1"))).toBeNull();
    // A browser can discard both web storage and cookies, but retain its
    // IndexedDB proof. Only the relay and POS can validate that proof.
    await restored.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await deviceA.clearCookies();
    await restored.reload();
    await check(restored, "Moza piloto");
    expect(attempts).toBe(3);
    expect(pairs).toBe(1);
    await expect(restored.locator("#recoveryStatus")).toContainText("Recuperación del turno configurada");
    await restored.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await restored.close();

    const phone = await deviceA.newPage();
    // A QR reopening may first reach the relay without a cookie. The same
    // invitation is still bound to the live cookie on a subsequent read.
    let missed = 0;
    await phone.route("**/v1/waiter/session", route => {
      if (missed >= 1) return route.continue();
      missed++;
      return route.fulfill({ status: 401, json: { error: "unauthorized", sessionStatus: "missing" } });
    });
    await phone.goto(address);
    await check(phone, "Moza piloto");
    expect(missed).toBe(1);
    await expect(phone.locator("#pin")).toBeHidden();
    await expect(phone.locator("#recoveryStatus")).toContainText("Recuperación del turno configurada");
    await deviceA.clearCookies();
    await phone.reload();
    await check(phone, "Moza piloto");
    expect(pairs).toBe(1);
    await phone.evaluate(() => localStorage.removeItem("waiter:device:v1"));
    const same = await deviceA.newPage();
    await same.goto(origin + "/waiter");
    await check(same, "Moza piloto");
    await phone.bringToFront();
    await phone.locator("#reconnect").click({ timeout: 5000 });
    await check(phone, "Moza piloto");
    await same.close();
    // A recovery from the backup must still check the invitation, even with
    // no cookie or marker to tell which person is opening this QR.
    await phone.evaluate(() => localStorage.removeItem("waiter:device:v1"));
    await deviceA.clearCookies();
    const wrong = await deviceA.newPage();
    await wrong.goto(addressB);
    await expect(wrong.locator("#pin")).toBeVisible();
    await expect(wrong.locator("#app")).toBeHidden();
    await wrong.close();
    await phone.bringToFront();
    await phone.reload();
    await check(phone, "Moza piloto");
    let denied = 0;
    await phone.route("**/v1/waiter/rpc", route => {
      if (route.request().postDataJSON().method === "waiter.getState" && denied < 2) {
        denied++;
        return route.fulfill({ status: 401, json: { error: "unauthorized" } });
      }
      return route.continue();
    });
    await phone.locator("#reconnect").click();
    await expect.poll(() => denied).toBe(2);
    await expect(phone.locator("#connection")).toHaveText("Desconectado");
    await expect(phone.locator("#pairing")).toBeHidden();
    await expect(phone.locator("#connection")).toHaveText("En línea", { timeout: 15000 });
    await check(phone, "Moza piloto");

    const cashier = await deviceA.newPage();
    await cashier.goto(origin + "/cashier");
    await expect(cashier.locator("#pairMessage")).toContainText(/QR nuevo|vincular|vinculado/i, { timeout: 12000 });
    await phone.bringToFront();
    await phone.reload();
    await check(phone, "Moza piloto");
    expect(pairs).toBe(1);
    await enter(cashier, await invite("Cajera piloto", "5733", true), "5733");
    await expect(cashier.locator("#cashierName")).toContainText("Cajera piloto", { timeout: 15000 });
    await cashier.close();
    await phone.reload();
    await check(phone, "Moza piloto");
    expect(pairs).toBe(2);
    const reopened = await deviceA.newPage();
    await reopened.goto(origin + "/cashier");
    await expect(reopened.locator("#cashierName")).toContainText("Cajera piloto", { timeout: 15000 });
    await reopened.close();
    await other.bringToFront();
    await other.reload();
    await check(other, "Mozo B");
    const idB = await pos.evaluate(async () =>
      (await window.gastronomy.getWaiterDeskStatus()).sessions.find(s => s.name === "Mozo B")?.id);
    expect(idB).toBeTruthy();
    await pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), idB!);
    await other.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await deviceB.clearCookies();
    await other.reload();
    await expect(other.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 12000 });
    await expect(other.locator("#app")).toBeHidden();
    await phone.bringToFront();
    await phone.reload();
    await check(phone, "Moza piloto");
    expect(pairs).toBe(2);
  } finally {
    await deviceB.close();
    await deviceA.close();
    await lab.close();
  }
});
