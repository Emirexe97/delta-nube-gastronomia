import { test, expect, _electron, type ElectronApplication } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { generateKeyPairSync, randomBytes } from "node:crypto";

test("Mi cuenta consulta la transferencia publicada y el superadmin convierte la prueba en suscripción", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const { createLicenseServer } = await import("../../apps/licensing-service/dist/server.js");
  const { hashPanelPassword } = await import("../../apps/licensing-service/dist/panel-auth.js");
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-local-pilot-transfer-"));
  const keys = generateKeyPairSync("ed25519");
  const reserve = createServer();
  await new Promise<void>(resolve => reserve.listen(0, "127.0.0.1", resolve));
  const port = (reserve.address() as { port: number }).port;
  await new Promise<void>(resolve => reserve.close(() => resolve()));
  const origin = `http://127.0.0.1:${port}`;
  const email = "plaza@example.test";
  const password = randomBytes(16).toString("hex");
  const ownerPassword = randomBytes(24).toString("hex");
  let mail = "";
  type Confirmation = { to: string; subject: string; text: string; html: string };
  const confirmations: Confirmation[] = [];
  const authority = createLicenseServer({
    dbPath: join(profile, "authority.sqlite"), adminToken: randomBytes(32).toString("hex"),
    privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    subscriptionEmails: { sendMail: async (message: Confirmation) => { confirmations.push(message); } },
    publicRegistration: { origin, sendMail: async ({text}: {text: string}) => { mail = text; } },
    panelAuth: { username: "owner", passwordHash: await hashPanelPassword(ownerPassword), origin },
  });
  let app: ElectronApplication | undefined;
  let closed = false;
  try {
    await new Promise<void>((ok, reject) => {
      authority.server.once("error", reject);
      authority.server.listen(port, "127.0.0.1", ok);
    });
    const signup = async (step: string, data: unknown) => fetch(origin + "/public/api/registration/" + step, {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(data),
    });
    expect((await signup("start", { email })).status).toBe(202);
    await expect.poll(() => Boolean(mail)).toBe(true);
    const token = new URL(mail.match(/http:\/\/\S+/)![0]).hash.slice(7);
    expect((await signup("complete", { token, password, businessName: "Café de la Plaza · Prueba" })).status).toBe(200);

    // Browser panel, not an admin backdoor or a pre-populated DB.
    await page.goto(origin + "/manage/");
    await page.getByLabel("Usuario", { exact: true }).fill("owner");
    await page.getByLabel("Contraseña", { exact: true }).fill(ownerPassword);
    await page.getByRole("button", { name: /Ingresar/ }).click();
    const summary = page.locator("#transferSettingsSummary");
    const dialog = page.getByRole("dialog");
    const configure = page.getByRole("button", { name: "Configurar datos", exact: true });
    const confirm = dialog.getByRole("checkbox", { name: /Verifiqué el precio/ });
    const accountNumber = "0000000000000000000001";
    await expect(summary).toContainText("Sin información publicada");
    await configure.click();
    await dialog.getByLabel("Precio mensual (ARS)", { exact: true }).fill("12500.50");
    await dialog.getByLabel("Titular", { exact: true }).fill("Titular de prueba");
    await dialog.getByLabel("Banco o billetera", { exact: true }).fill("Banco de prueba");
    await dialog.getByLabel("Alias", { exact: true }).fill("plaza.anterior");
    await dialog.getByLabel("CBU/CVU", { exact: true }).fill(accountNumber);
    await dialog.getByLabel("Motivo", { exact: true }).fill("Publicación de prueba");
    await confirm.check();
    await expect(dialog.getByRole("button", { name: "Publicar datos" })).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath("configurar-transferencia.png") });
    await dialog.getByRole("button", { name: "Publicar datos" }).click();
    await expect(summary).toContainText("plaza.anterior");
    await expect(summary).toContainText("12.500,50");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".transfer-settings")).toBeVisible();
    expect(await page.locator(".transfer-settings").evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1280, height: 800 });

    await writeFile(join(profile, "local-license-config.json"), JSON.stringify({
      serverUrl: origin, publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    }));
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("GASTRONOMY_") && key !== "GASTRONOMY_E2E_BACKGROUND") delete env[key];
    Object.assign(env, { GASTRONOMY_LOCAL_PILOT: "1", GASTRONOMY_WEB_PROVISION_URL: origin });
    app = await _electron.launch({ args: ["apps/desktop-shell", `--user-data-dir=${profile}`], cwd: process.cwd(), env });
    const pos = await app.firstWindow();
    await pos.getByLabel("Correo de la cuenta", { exact: true }).fill(email);
    await pos.getByLabel("Contraseña de la cuenta", { exact: true }).fill(password);
    await pos.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
    await pos.getByLabel("PIN actual", { exact: true }).fill("1234");
    await pos.getByLabel("PIN nuevo", { exact: true }).fill("748259");
    await pos.getByLabel("Repetí el PIN nuevo", { exact: true }).fill("748259");
    await pos.getByRole("button", { name: "Guardar PIN y continuar", exact: true }).click();
    await pos.getByRole("button", { name: "Omitir por ahora" }).click();
    await pos.getByRole("link", { name: "Mi cuenta", exact: true }).click();
    const account = pos.getByTestId("mi-cuenta-page");
    await expect(account).toContainText("Prueba gratuita");
    await expect(account).toContainText("12.500,50");
    await expect(account).not.toContainText("plaza.anterior");
    const view = pos.getByRole("button", { name: "Ver datos para transferir", exact: true });
    const update = pos.getByRole("button", { name: "Actualizar estado", exact: true });

    // While the POS remains open the owner changes the price and destination.
    await configure.click();
    await dialog.getByLabel("Alias", { exact: true }).fill("plaza.prueba");
    await dialog.getByLabel("Precio mensual (ARS)", { exact: true }).fill("14900.50");
    await dialog.getByLabel("Motivo", { exact: true }).fill("Cambio de tarifa y alias local");
    await confirm.check();
    await dialog.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(summary).toContainText("plaza.prueba");
    await view.click();
    await expect(account).toContainText("plaza.prueba");
    await expect(account).toContainText("14.900,50");
    await expect(account).not.toContainText("plaza.anterior");
    await expect(account).toContainText(accountNumber);
    await expect(account.getByRole("button", { name: /Registrar pago/ })).toHaveCount(0);
    await pos.screenshot({ path: testInfo.outputPath("mi-cuenta-transferencia.png") });
    // Stub only the clipboard so the test never changes the user's clipboard.
    await pos.evaluate(() => Object.defineProperty(navigator, "clipboard", { configurable: true,
      value: { writeText: async (value: string) => { document.body.dataset.copied = value; } },
    }) && true);
    await account.getByRole("button", { name: "Copiar Alias", exact: true }).click();
    await expect(pos.locator("body")).toHaveAttribute("data-copied", "plaza.prueba");
    await account.getByRole("button", { name: "Copiar CBU/CVU", exact: true }).click();
    await expect(pos.locator("body")).toHaveAttribute("data-copied", accountNumber);

    // Nothing has been charged or credited by the POS.
    await page.getByRole("button", { name: "Actualizar", exact: true }).click();
    const row = page.locator("#merchantsBody tr").filter({ hasText: "Café de la Plaza" });
    await expect(row).toContainText("Sin pagos registrados");
    await row.getByRole("button", { name: "Ver detalle", exact: true }).click();
    const detail = page.locator("#merchantDetail");
    await detail.getByRole("button", { name: "Registrar pago ARS", exact: true }).click();
    await expect(dialog.getByLabel("Importe recibido (ARS)", { exact: true })).toHaveValue("14900.50");
    await expect(dialog.getByLabel("Vigente hasta", { exact: true })).toHaveValue("");
    const until = new Date(Date.now() + 50 * 86_400_000).toISOString().slice(0, 10);
    await dialog.getByLabel("Vigente hasta", { exact: true }).fill(until);
    await dialog.getByLabel("Motivo", { exact: true }).fill("Transferencia ficticia verificada");
    await page.screenshot({ path: testInfo.outputPath("pago-manual.png") });
    await dialog.getByRole("button", { name: "Registrar pago manual", exact: true }).click();
    await expect(detail).toContainText("Pago manual registrado");
    await expect.poll(() => confirmations.length).toBe(1);
    expect(confirmations[0]!.to).toBe(email);
    expect(confirmations[0]!.subject).toContain("Registramos tu pago");
    expect(confirmations[0]!.text).toContain("14.900,50");
    expect(confirmations[0]!.html).toContain("Café de la Plaza");
    expect(confirmations[0]!.text).not.toMatch(/plaza.prueba|Transferencia ficticia verificada/);
    await expect(detail).toContainText("14.900,50");
    await update.click();
    await expect(account).toContainText("Vigencia abonada hasta");
    await expect(account).not.toContainText("Prueba gratuita");
    await expect(account).not.toContainText("plaza.prueba");
    const paid = await pos.evaluate(() => window.gastronomy.getLicenseStatus());
    expect(paid).toMatchObject({ state: "ACTIVE", canOperate: true, businessSession: "SIGNED_IN", account: {email} });
    expect(paid.trial).toBeFalsy();
    expect(Date.parse(paid.paidThrough!)).toBeGreaterThan(Date.now() + 49 * 86_400_000);

    // A withdrawn destination must not be displayed after a fresh request.
    await page.getByRole("button", { name: "Despublicar", exact: true }).click();
    await dialog.getByLabel("Motivo", { exact: true }).fill("Retiro de datos de prueba");
    await dialog.getByRole("button", { name: "Despublicar datos", exact: true }).click();
    await expect(summary).toContainText("Sin información publicada");
    await view.click();
    await expect(view).toHaveCount(0);
    await expect(account).not.toContainText("plaza.prueba");
    await expect(account).not.toContainText("14.900,50");
    await expect(account.getByRole("link", { name: "Renovar suscripción" })).toBeVisible();
    await expect.poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({
      paidThrough: paid.paidThrough, canOperate: true, businessSession: "SIGNED_IN",
    });
    // Republish just the alias, then cut the connection with an offer in the local lease.
    await configure.click();
    await dialog.getByLabel("Precio mensual (ARS)", { exact: true }).fill("14900.50");
    await dialog.getByLabel("Titular", { exact: true }).fill("Titular de prueba");
    await dialog.getByLabel("Banco o billetera", { exact: true }).fill("Banco de prueba");
    await dialog.getByLabel("Alias", { exact: true }).fill("plaza.prueba");
    await dialog.getByLabel("Motivo", { exact: true }).fill("Prueba sin conexión");
    await confirm.check();
    await dialog.getByRole("button", { name: "Publicar datos" }).click();
    await expect(summary).toContainText("plaza.prueba");
    await update.click();
    await expect(view).toBeVisible();
    expect(confirmations).toHaveLength(1);
    authority.close();
    closed = true;
    await view.click();
    await expect(account.getByRole("alert")).toContainText("último estado guardado");
    await expect(account).not.toContainText("plaza.prueba");
    await expect(account).not.toContainText("14.900,50");
    expect(await pos.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({
      state: "ACTIVE", canOperate: true, businessSession: "SIGNED_IN", verificationFailed: true,
    });
  } finally {
    if (app) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.destroy())).catch(() => {});
      await app.close().catch(() => {});
    }
    if (!closed) authority.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4 });
  }
});
