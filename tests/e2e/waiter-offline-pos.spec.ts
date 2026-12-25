import { test, expect } from "@playwright/test";
import { localLab, prepare } from "./rush-lab";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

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
    await phone.waitForFunction(
      () => !!navigator.serviceWorker?.controller,
      undefined,
      { timeout: 10000 },
    );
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
