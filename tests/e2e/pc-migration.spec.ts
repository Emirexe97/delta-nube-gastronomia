import { expect, test, type Page } from "@playwright/test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { business, checkProfile, launch, prefix, selectCopy, stop, type Pos } from "./pos-resilience-fixture";

async function localTrial(source: string, target: string) {
  const { createLicenseServer } = await import("../../apps/licensing-service/dist/server.js");
  const { hashPanelPassword } = await import("../../apps/licensing-service/dist/panel-auth.js");
  const keys = generateKeyPairSync("ed25519");
  const reserve = createServer();
  await new Promise<void>(resolve => reserve.listen(0, "127.0.0.1", resolve));
  const port = (reserve.address() as { port: number }).port;
  await new Promise<void>(resolve => reserve.close(() => resolve()));
  const origin = "http://127.0.0.1:" + port;
  const ownerPassword = randomBytes(24).toString("hex");
  const email = "traslado@example.test";
  const password = randomBytes(24).toString("hex");
  let mail = "";
  const authority = createLicenseServer({
    dbPath: join(source, "qa-authority.sqlite"), adminToken: randomBytes(32).toString("hex"),
    privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    publicRegistration: { origin, sendMail: async ({ text }: { text: string }) => { mail = text; } },
    panelAuth: { username: "owner", passwordHash: await hashPanelPassword(ownerPassword), origin },
  });
  const connect = () => new Promise<void>((ok, reject) => {
    authority.server.once("error", reject);
    authority.server.listen(port, "127.0.0.1", ok);
  });
  const disconnect = () => new Promise<void>(ok => {
    authority.server.close(() => ok());
    authority.server.closeAllConnections();
  });
  try {
    await connect();
    const signup = (step: string, input: unknown) => fetch(origin + "/public/api/registration/" + step, {
      method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(input),
    });
    expect((await signup("start", { email })).status).toBe(202);
    await expect.poll(() => Boolean(mail)).toBe(true);
    const token = new URL(mail.match(/http:\/\/\S+/)![0]).hash.slice(7);
    expect((await signup("complete", { token, password, businessName: business })).status).toBe(200);
    for (const profile of [source, target]) {
      checkProfile(profile);
      await writeFile(join(profile, "local-license-config.json"), JSON.stringify({
        serverUrl: origin, publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
      }));
    }
    return { origin, ownerPassword, connect, disconnect, close: () => authority.close(),
      async login(page: Page) {
        await page.getByLabel("Correo de la cuenta").fill(email);
        await page.getByLabel("Contraseña de la cuenta").fill(password);
        await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
      },
    };
  } catch (error) { authority.close(); throw error; }
}

async function setPin(page: Page, pin: string) {
  await page.getByLabel("PIN actual", { exact: true }).fill("1234");
  await page.getByLabel("PIN nuevo", { exact: true }).fill(pin);
  await page.getByLabel("Repetí el PIN nuevo").fill(pin);
  await page.getByRole("button", { name: "Guardar PIN y continuar" }).click();
  await expect(page.getByTestId("first-run-restore-choice")).toBeVisible();
  await expect(page.getByTestId("user-tutorial")).toHaveCount(0);
}

async function backupTab(page: Page) {
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await page.getByRole("tab", { name: "Copias de seguridad", exact: true }).click();
}

test("traslado de PC: respaldo al cierre, autorización, desconexión y recuperación en el primer inicio", async ({ page: panel }, info) => {
  test.setTimeout(180_000);
  const source = await mkdtemp(join(tmpdir(), prefix));
  const target = await mkdtemp(join(tmpdir(), prefix));
  const media = await mkdtemp(join(tmpdir(), prefix + "media-"));
  const local = await localTrial(source, target);
  let pos: Pos | undefined;
  try {
    pos = await launch(source, local.origin, false, true);
    const page = pos.page;
    await local.login(page);
    await setPin(page, "748259");
    await page.getByTestId("first-run-new-business").click();
    await page.getByRole("button", { name: "Omitir por ahora" }).click();
    const initial = await page.evaluate(() => window.gastronomy.getLicenseStatus());
    expect(initial.trial).toBeTruthy();
    await backupTab(page);
    await expect(page.getByTestId("auto-backup-daily")).toBeChecked();
    await expect(page.getByTestId("auto-backup-on-close")).toBeChecked();
    await expect(page.getByTestId("auto-backup-retention")).toHaveValue("10");
    await page.getByTestId("auto-backup-retention").fill("2");
    await page.getByTestId("auto-backup-save").click();
    await expect(page.getByTestId("auto-backup-save")).toBeDisabled();
    // A third disposable root represents removable media, outside either POS profile.
    const drive = join(media, "qa-usb");
    await mkdir(drive);
    await selectCopy(pos, drive, false, media);
    await page.getByTestId("auto-backup-choose-directory").click();
    await expect(page.getByTestId("auto-backup-directory")).toHaveValue(drive);
    await expect(page.getByTestId("auto-backup-last-status")).toContainText("Sin copias registradas");
    const sale = await page.evaluate(async () => {
      const api = window.gastronomy;
      const category = await api.createCategory({ name: "Tostados QA" });
      const product = await api.createProduct({ categoryId: category.id, name: "Tostado del día", code: "TOST", prices: [], priceBook: { baseMinor: 400000, overrides: {} } });
      const session = await api.openCashSession({ openingAmountMinor: 1000000 });
      const daily = await api.getAutomaticBackups!();
      const order = await api.createOrder({ type: "TAKEAWAY", customerName: "Cliente QA", customerPhone: "1155550424" });
      await api.addOrderItem({ orderId: order.id, productId: product.id });
      await api.confirmOrder({ orderId: order.id });
      await api.completeOrder({ orderId: order.id, finalStatus: "DELIVERED", payments: [{ methodCode: "CASH", amountMinor: 400000 }] });
      const closed = await api.closeCashSession({ countedAmountMinor: 1400000, closingFloatAmountMinor: 1000000 });
      return { session, daily, closed, productId: product.id, snapshot: await api.getAutomaticBackups!(), history: await api.listCashSessionHistory() };
    });
    expect(sale.daily).toMatchObject({ lastTrigger: "daily", lastError: null, directory: drive, keep: 2 });
    expect(sale.closed).toMatchObject({ expectedAmountMinor: 1400000, differenceMinor: 0, salesTotalMinor: 400000 });
    expect(sale.snapshot).toMatchObject({ lastTrigger: "close", lastError: null });
    expect((await readdir(drive)).length).toBe(2);
    await page.reload();
    await backupTab(page);
    const check = page.getByRole("button", { name: "Verificar sin restaurar" });
    const preview = page.getByTestId("backup-inspection");
    await selectCopy(pos, sale.daily.lastFile!, false, media);
    await check.click();
    await expect(preview).toContainText("Abierta");
    await expect(preview).toContainText("Revisá los pedidos y cobros");
    await selectCopy(pos, sale.snapshot.lastFile!, false, media);
    await check.click();
    await expect(preview).toContainText("Sin turno abierto");
    await expect(preview).not.toContainText("Sin registros");
    await page.getByText("Cómo volver a operar en otra PC").click();
    await page.screenshot({ path: info.outputPath("guia-recuperacion.png") });
    await page.getByText("Cómo volver a operar en otra PC").click();
    await expect(page.getByTestId("auto-backup-last-status")).toContainText("cierre de caja");
    await page.getByTestId("auto-backup-last-status").scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("copias.png") });
    // The folder disappears during a second shift. A failed backup must not undo the close.
    await rename(drive, drive + "-out");
    const failure = await page.evaluate(async () => {
      const api = window.gastronomy;
      await api.openCashSession({ openingAmountMinor: 1000000 });
      const closed = await api.closeCashSession({ countedAmountMinor: 1000000, closingFloatAmountMinor: 1000000 });
      return { closed, backup: await api.getAutomaticBackups!(), history: await api.listCashSessionHistory() };
    });
    expect(failure.closed.differenceMinor).toBe(0);
    expect(failure.history).toHaveLength(2);
    expect(failure.backup.lastError).toBeTruthy();
    expect(failure.backup.lastFile).toBe(sale.snapshot.lastFile);
    await expect(page.getByTestId("automatic-backup-warning")).toBeVisible();
    await page.getByTestId("auto-backup-run").click();
    await expect(page.getByRole("alert").filter({ hasText: "La carpeta no está disponible" })).toBeVisible();
    await expect(page.getByText("Copia creada correctamente.")).toHaveCount(0);
    await rename(drive + "-out", drive);
    await page.getByTestId("auto-backup-run").click();
    await expect(page.getByText("Copia creada correctamente.")).toBeVisible();
    await expect(page.getByTestId("automatic-backup-warning")).toHaveCount(0);
    expect(await readdir(drive)).toHaveLength(2);
    const latest = await page.evaluate(() => window.gastronomy.getAutomaticBackups!());
    expect(latest).toMatchObject({ lastTrigger: "manual", lastError: null, directory: drive });
    const original = await readFile(latest.lastFile!);
    const backedUpAt = Date.parse(latest.lastSuccessAt!);
    await stop(pos);
    const startedAt = Date.now();
    pos = await launch(target, local.origin, false, true);
    await local.login(pos.page);
    await expect(pos.page.getByRole("alert")).toContainText("pendiente de aprobación");
    const supportCode = (await pos.page.getByRole("alert").innerText()).match(/[A-F0-9]{4}-[A-F0-9]{4}/)?.[0];
    expect(supportCode).toBeTruthy();
    const destination = await pos.page.evaluate(async () => (await window.gastronomy.getLicenseStatus()).installationId);
    expect(destination).not.toBe(initial.installationId);
    await stop(pos);

    await panel.goto(local.origin + "/manage/");
    await panel.getByLabel("Usuario", { exact: true }).fill("owner");
    await panel.getByLabel("Contraseña", { exact: true }).fill(local.ownerPassword);
    await panel.getByRole("button", { name: /Ingresar/ }).click();
    await panel.locator(".device-transfer-row").getByRole("button", { name: "Revisar cambio" }).click();
    const dialog = panel.getByRole("dialog");
    await expect(dialog).toContainText(initial.installationId);
    await expect(dialog).toContainText(destination);
    await expect(dialog).toContainText(supportCode!);
    await expect(dialog).toContainText(initial.deviceSupportCode!);
    await dialog.getByRole("checkbox").check();
    await dialog.getByLabel("Motivo").fill("Ambos equipos verificados con el negocio ficticio");
    await panel.screenshot({ path: info.outputPath("superadmin.png") });
    await dialog.getByRole("button", { name: "Aprobar cambio de PC" }).click();
    await expect(dialog).toBeHidden();
    await expect(panel.locator(".device-transfer-row")).toHaveCount(0);
    await local.disconnect();
    pos = await launch(source, local.origin, true, true);
    await local.connect();
    await pos.page.context().setOffline(false);
    const disabled = await pos.page.evaluate(() => window.gastronomy.refreshLicense());
    expect(disabled).toMatchObject({ state: "SUSPENDED", canOperate: false });
    expect(disabled.message).toContain("otra PC");
    await pos.page.reload();
    await expect(pos.page.getByTestId("subscription-notice-transferred")).toBeVisible();
    await expect(pos.page.evaluate(() => window.gastronomy.openCashSession({ openingAmountMinor: 1000000 }))).rejects.toThrow();
    await stop(pos);
    pos = await launch(target, local.origin, false, true);
    const restored = pos.page;
    await local.login(restored);
    await setPin(restored, "695841");
    await restored.screenshot({ path: info.outputPath("recuperar.png") });
    await selectCopy(pos, latest.lastFile!, false, media);
    await restored.getByRole("button", { name: "Verificar sin restaurar" }).click();
    await expect(restored.getByTestId("backup-inspection")).toContainText("Sin turno abierto");
    await expect(restored.getByTestId("first-run-restore-pin")).toBeInViewport({ ratio: 1 });
    expect(await restored.evaluate(() => window.gastronomy.listCashSessionHistory())).toEqual([]);
    await restored.screenshot({ path: info.outputPath("verificacion.png") });
    await restored.getByTestId("first-run-restore-pin").fill("749328");
    await restored.getByTestId("first-run-restore-submit").click();
    await expect(restored.getByTestId("first-run-restore-error")).toContainText(/PIN/);
    await restored.getByTestId("first-run-restore-pin").fill("695841");
    const restoreAt = Date.now();
    await restored.getByTestId("first-run-restore-submit").click();
    await expect(restored.getByTestId("first-run-restore-status")).toContainText("Copia restaurada");
    await expect(restored.getByRole("link", { name: "Caja", exact: true })).toBeVisible();
    expect(await restored.evaluate(() => window.gastronomy.listCashSessionHistory())).toEqual(failure.history);
    expect(await restored.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({
      installationId: destination, paidThrough: initial.paidThrough, trial: initial.trial, canOperate: true,
    });
    await stop(pos);
    pos = await launch(target, local.origin, false, true);
    await expect(pos.page.getByRole("link", { name: "Caja", exact: true })).toBeVisible();
    await expect(pos.page.getByTestId("first-run-restore-choice")).toHaveCount(0);
    const next = await pos.page.evaluate(async (productId) => {
      const api = window.gastronomy;
      const session = await api.openCashSession({ openingAmountMinor: 1000000 });
      const order = await api.createOrder({ type: "TAKEAWAY", customerName: "Vuelta a operar QA", customerPhone: "1155550425" });
      await api.addOrderItem({ orderId: order.id, productId });
      await api.confirmOrder({ orderId: order.id });
      const receipt = await api.completeOrder({ orderId: order.id, finalStatus: "DELIVERED", payments: [{ methodCode: "CASH", amountMinor: 400000 }] });
      const soldAt = Date.now();
      const closed = await api.closeCashSession({ countedAmountMinor: 1400000, closingFloatAmountMinor: 1000000 });
      return { session, closed, soldAt, payments: receipt.payments.length, backup: await api.getAutomaticBackups!() };
    }, sale.productId);
    expect(next.session.number).toBe(failure.closed.number + 1);
    expect(next.closed).toMatchObject({ salesTotalMinor: 400000, differenceMinor: 0 });
    expect(next.payments).toBe(1);
    expect((await readFile(latest.lastFile!)).equals(original)).toBe(true);
    expect(next.backup).toMatchObject({ directory: join(target, "automatic-backups"), keep: 10, lastTrigger: "close", lastError: null });
    expect(restoreAt - backedUpAt).toBeGreaterThanOrEqual(0);
    expect(next.soldAt).toBeGreaterThan(restoreAt);
    await writeFile(info.outputPath("vuelta-a-operar.json"), JSON.stringify({
      scenario: "Dos perfiles en una PC, unidad simulada y cambio de licencia autorizado en servidor local. Sin instalación física ni tiempos humanos.",
      backupAgeAtRestoreMs: restoreAt - backedUpAt,
      destinationStartToFirstSaleMs: next.soldAt - startedAt,
      restoreToFirstSaleMs: next.soldAt - restoreAt,
      restoredShifts: failure.history.length,
      backupUnchanged: true,
      firstSaleARS: next.closed.salesTotalMinor! / 100,
      payments: next.payments,
      cashDifferenceARS: next.closed.differenceMinor! / 100,
    }, null, 2));
  } finally {
    try { if (pos) await stop(pos); }
    finally {
      local.close();
      for (const dir of [source, target, media]) {
        checkProfile(dir);
        await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
      }
    }
  }
});
