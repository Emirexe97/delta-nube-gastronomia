import { test, expect, type BrowserContext } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { localLab } from "./rush-lab";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";

test("el navegador cerrado por completo recupera al mozo y respeta su baja", async ({ playwright, browserName }, info) => {
  test.setTimeout(125_000);
  const lab = await localLab();
  const { pos, origin } = lab;
  // Keep this short (WebKit on Windows) and independent of real user data.
  const profile = await mkdtemp(join(tmpdir(), "dn-mozo-"));
  let context: BrowserContext | undefined;
  let pairCount = 0;
  const open = async (url: string) => {
    await context?.close();
    context = await playwright[browserName].launchPersistentContext(profile, {
      headless: true, viewport: { width: 390, height: 844 }, hasTouch: true,
      ...(info.project.use.channel ? { channel: info.project.use.channel } : {}),
    });
    context.on("request", req => {
      if (req.method() === "POST" && req.url() === origin + "/v1/waiter/pair") pairCount++;
    });
    const phone = context.pages()[0] ?? await context.newPage();
    await phone.goto(url);
    return phone;
  };
  try {
    const qr = await pos.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 0 });
      const user = await api.createUser({
        fullName: "Moza de prueba", roleCode: "WAITER", pin: "5729", authorizerPin: "748259",
      });
      return api.issueWaiterQr({ waiterId: user.id });
    });
    const invite = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
    expect(invite?.startsWith(origin + "/waiter#")).toBe(true);
    let phone = await open(invite!);
    info.annotations.push({ type: "browser", description: await phone.evaluate(() => navigator.userAgent) });
    await phone.locator("#pin").fill("5729");
    await phone.locator("#pairSubmit").click();
    const check = async () => {
      await expect(phone.locator("#app")).toBeVisible({ timeout: 15000 });
      await expect(phone.locator("#connection")).toHaveText("En línea");
      await expect(phone.locator("#welcome")).toHaveText("Moza de prueba");
      await expect(phone.locator("#pin")).toBeHidden();
      await expect(phone.locator("#recoveryStatus")).toContainText("Recuperación del turno configurada");
      expect(pairCount).toBe(1);
    };
    await check();
    const clean = origin + "/waiter";
    await test.step("reiniciar el proceso en el mismo perfil", async () => {
      phone = await open(clean);
      await check();
    });
    await test.step("reiniciar sin cookie y sin el marcador de la web", async () => {
      await phone.context().clearCookies();
      await phone.evaluate(() => localStorage.removeItem("waiter:device:v1"));
      phone = await open(clean);
      await check();
    });
    await test.step("reabrir el enlace original del historial sin cookie ni marcador", async () => {
      await phone.context().clearCookies();
      await phone.evaluate(() => localStorage.removeItem("waiter:device:v1"));
      phone = await open(invite!);
      await check();
    });
    await test.step("revocar en caja con el navegador cerrado y volver a abrir", async () => {
      await phone.context().clearCookies();
      await phone.context().close();
      context = undefined;
      const sessions = await pos.evaluate(async () => (await window.gastronomy.getWaiterDeskStatus()).sessions);
      expect(sessions).toHaveLength(1);
      await pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), sessions[0]!.id);
      phone = await open(clean);
      await expect(phone.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 15000 });
      await expect(phone.locator("#app")).toBeHidden();
      expect(pairCount).toBe(1);
    });
  } finally {
    await context?.close();
    await lab.close();
    if (dirname(resolve(profile)) === resolve(tmpdir()) && basename(profile).startsWith("dn-mozo-"))
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }
});
