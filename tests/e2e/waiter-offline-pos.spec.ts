import { test, expect } from "@playwright/test";
import { localLab, prepare } from "./rush-lab";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

test("navegador: cinco cortes y reaperturas, una sola vinculación hasta cerrar caja", async ({ browser }) => {
  const longOutage = process.env.GASTRONOMY_WAITER_LONG_OUTAGE === "1";
  test.setTimeout(longOutage ? 250_000 : 150_000);
  const lab = await localLab();
  const { pos, origin } = lab;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  let pairs = 0;
  context.on("request", request => {
    if (request.method() === "POST" && request.url() === origin + "/v1/waiter/pair") pairs++;
  });
  try {
    const qr = await pos.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 0 });
      const user = await api.createUser({
        fullName: "Ana de salón", roleCode: "WAITER", pin: "5729", authorizerPin: "748259",
      });
      return api.issueWaiterQr({ waiterId: user.id });
    });
    const link = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
    expect(link?.startsWith(origin + "/waiter#")).toBe(true);
    let phone = await context.newPage();
    await phone.goto(link!);
    await phone.locator("#pin").fill("5729");
    await phone.locator("#pairSubmit").click();
    await expect(phone.locator("#welcome")).toHaveText("Ana de salón", { timeout: 15000 });
    await expect(phone.locator("#offlineReady")).toContainText("Carta disponible");
    await phone.waitForFunction(() => !!navigator.serviceWorker.controller);
    const sessionIds = () => pos.evaluate(async () => (await window.gastronomy.getWaiterDeskStatus()).sessions.map(s => s.id));
    const initial = await sessionIds();
    expect(initial).toHaveLength(1);
    for (let i = 0; i < 5; i++) {
      // Interrupt the actual local service; don't dispatch an online event
      // or click anything to help the phone recover.
      lab.setRelayOutage(true);
      if (i % 2 === 0) {
        await phone.close();
        if (i === 2) await context.clearCookies();
        phone = await context.newPage();
        await phone.goto(origin + "/waiter");
      } else await phone.reload();
      await expect(phone.locator("#networkNotice")).toBeVisible({ timeout: 15000 });
      await expect(phone.locator("#pairing")).toBeHidden();
      if (longOutage && i === 2) {
        // Cross the 50s contact indicator in real time on the phone AND
        // desktop, with both the original tab and cookie already gone.
        await new Promise(resolve => setTimeout(resolve, 65_000));
        expect(await sessionIds()).toEqual(initial);
        await expect(phone.locator("#pairing")).toBeHidden();
        await expect(phone.locator("#networkNotice")).toBeVisible();
      }
      lab.setRelayOutage(false);
      await expect(phone.locator("#connection")).toHaveText("En línea", { timeout: longOutage && i === 2 ? 45000 : 20000 });
      await expect(phone.locator("#welcome")).toHaveText("Ana de salón");
      expect(pairs).toBe(1);
      expect(await sessionIds()).toEqual(initial);
    }
    await phone.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
    await phone.close();
    await context.clearCookies();
    await pos.evaluate(() => window.gastronomy.closeCashSession({ countedAmountMinor: 0, closingFloatAmountMinor: 0 }));
    phone = await context.newPage();
    await phone.goto(origin + "/waiter");
    await expect(phone.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 15000 });
    await expect(phone.locator("#app")).toBeHidden();
    expect(pairs).toBe(1);
  } finally {
    await context.close();
    await lab.close();
  }
});

test("PWA, relay y caja: reabrir sin red, recuperar dos mesas y emitir una sola comanda", async ({
  browser,
}) => {
  test.setTimeout(100_000);
  const lab = await localLab();
  const { pos, origin } = lab;
  const context = await browser.newContext({
    viewport: { width: 360, height: 760 },
    hasTouch: true,
    serviceWorkers: "allow",
  });
  try {
    const { staff } = await prepare(pos);
    const qr = await pos.evaluate(
      (waiterId) => window.gastronomy.issueWaiterQr({ waiterId }),
      staff[0]!.id,
    );
    const link = decodeWebSiteQr(
      Buffer.from(qr.image.split(",")[1]!, "base64"),
    );
    expect(link?.startsWith(origin + "/waiter#")).toBe(true);
    const methods: string[] = [];
    context.on("request", (req) => {
      if (req.url() === origin + "/v1/waiter/rpc")
        methods.push(req.postDataJSON().method);
    });
    // Exercise the installed-app flow without assuming the system camera
    // shares cookies or opens QR links in the app's browser profile.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, "standalone", { value: true });
    });
    const phone = await context.newPage();
    await phone.goto(origin + "/waiter");
    await expect(phone.locator("#startInstall")).toBeHidden();
    await phone.locator("#inviteBox summary").click();
    await phone
      .locator("#inviteLink")
      .fill(link!.replace(origin, "https://other.invalid"));
    await phone.locator("#inviteForm button").click();
    await expect(phone.locator("#pairMessage")).toContainText("no corresponde");
    await expect(phone.locator("#inviteLink")).toHaveValue("");
    await phone.locator("#inviteLink").fill(link!);
    await phone.locator("#inviteForm button").click();
    await expect(phone.locator("#pin")).toBeVisible();
    await expect(phone.locator("#pairGuide")).toBeHidden();
    await expect(phone).toHaveURL(origin + "/waiter");
    await phone.locator("#pin").fill(staff[0]!.pin);
    await phone.locator("#pairSubmit").click();
    await expect(phone.locator("#tableChooser")).toBeVisible({
      timeout: 15000,
    });
    await expect(phone.locator("#offlineReady")).toContainText(
      "Carta disponible",
    );
    // Firefox can finish installation after the invitation's hash navigation
    // without controlling that document. Verify the next, offline one below.
    await expect(phone.locator("#offlineShell")).toContainText("lista para abrir sin Internet", { timeout: 15000 });
    const contact = () =>
      pos.evaluate(
        async () =>
          (await window.gastronomy.getWaiterDeskStatus()).sessions[0]?.contact,
      );
    await expect
      .poll(async () => (await contact())?.pendingCount, { timeout: 12000 })
      .toBe(0);
    await phone.getByRole("button", { name: "Mesa 41", exact: true }).click();
    await phone.locator("#productSearch").fill("QA Ravioles");
    await phone
      .locator(".product-name")
      .filter({ hasText: "QA Ravioles" })
      .click();
    await phone.locator("#reviewOrder").click();
    await expect(phone.locator("#send")).toBeEnabled();
    await context.setOffline(true);
    await expect(phone.locator("#queueOffline")).toBeVisible();
    phone.once("dialog", (dialog) => void dialog.accept());
    await phone.locator("#queueOffline").click();
    await expect(phone.locator("#pendingTitle")).toContainText("Guardado");
    await phone.close();
    // Kill the transport instead of depending on the engine's offline emulation
    // for the new navigation; the relay keeps its original session database.
    lab.setRelayOutage(true);
    await context.setOffline(false);
    await expect(fetch(origin + "/waiter")).rejects.toThrow();
    const reopened = await context.newPage();
    await reopened.goto(origin + "/waiter");
    expect(await reopened.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await expect(reopened.locator("#pendingTitle")).toContainText("Guardado", {
      timeout: 15000,
    });
    await reopened.locator("#stageBack").click();
    await reopened
      .getByRole("button", { name: "Mesa 42", exact: true })
      .click();
    await reopened.locator("#productSearch").fill("QA Flan");
    await reopened
      .locator(".product-name")
      .filter({ hasText: "QA Flan" })
      .click();
    await reopened.locator("#reviewOrder").click();
    await expect(reopened.locator("#draft")).toContainText("QA Flan");
    expect(methods).not.toContain("waiter.submitBatch");
    expect(await lab.slips()).toHaveLength(0);
    lab.setRelayOutage(false);
    await reopened.locator("#retrySession").click();
    await expect(reopened.locator("#connection")).toHaveText("En línea", {
      timeout: 15000,
    });
    await expect
      .poll(async () => (await lab.slips()).length, { timeout: 20000 })
      .toBe(1);
    await expect(reopened.locator("#draft")).toContainText("QA Flan");
    await expect
      .poll(async () => (await contact())?.lastIssue, { timeout: 15000 })
      .toBeTruthy();
    await reopened.locator("#parkDraft").click();
    await reopened.locator("#reconnect").click();
    await expect
      .poll(async () => (await contact())?.pendingCount, { timeout: 30000 })
      .toBe(0);
    await expect(reopened.locator("#resumePending")).toBeHidden();
    await expect(reopened.locator("#otherTables .has-draft")).toHaveCount(1);
    expect(methods.filter((m) => m === "waiter.submitBatch")).toHaveLength(1);
    expect(await lab.slips()).toMatchObject([
      { table: 41, lines: [{ name: "QA Ravioles", quantity: 1 }] },
    ]);
    await pos.getByRole("link", { name: "Configuración" }).click();
    await pos.getByRole("tab", { name: "Modo Mozo", exact: true }).click();
    await expect(pos.locator("#settings-waiter")).toContainText(
      "Última interrupción",
      { timeout: 10000 },
    );
  } finally {
    await context.close();
    await lab.close();
  }
});
