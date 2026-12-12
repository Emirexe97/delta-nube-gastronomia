import { test, expect, _electron, type ElectronApplication } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, randomBytes } from "node:crypto";


test("un pedido confirmado antes del vencimiento conserva el cierre del turno; la suspensión y el pago manual son independientes", async ({}, testInfo) => {
  test.setTimeout(120_000);
  const { createLicenseServer } = await import("../../apps/licensing-service/dist/server.js");
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-local-pilot-expired-open-shift-"));
  const keys = generateKeyPairSync("ed25519");
  const admin = randomBytes(32).toString("base64url");
  const email = "cafe.plaza@example.test";
  const password = randomBytes(8).toString("base64url");
  const { hashPanelPassword } = await import("../../apps/licensing-service/dist/panel-auth.js");
  const ownerPassword = randomBytes(32).toString("hex");
  const panelOrigin = "https://panel.example.test";
  const authority = createLicenseServer({
    panelAuth: { username: "owner-local", passwordHash: await hashPanelPassword(ownerPassword), origin: panelOrigin, secureCookies: true },
    dbPath: join(profile, "authority.sqlite"), adminToken: admin,
    privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  });
  let app: ElectronApplication | undefined;
  try {
    await new Promise<void>((resolve) => authority.server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(authority.server.address() as { port: number }).port}`;
    const login = await fetch(origin + "/manage/api/login", { method: "POST",
      headers: { "content-type": "application/json", origin: panelOrigin },
      body: JSON.stringify({ username: "owner-local", password: ownerPassword }),
    });
    expect(login.status).toBe(200);
    const headers = { "content-type": "application/json", origin: panelOrigin,
      "x-panel-csrf": (await login.json()).csrfToken, cookie: login.headers.get("set-cookie")!.split(";")[0]!,
    };
    const panel = async (path: string, payload?: unknown) => {
      const response = await fetch(origin + "/manage/api/" + path, {
        method: payload ? "POST" : "GET", headers, body: payload ? JSON.stringify(payload) : undefined,
      });
      expect(response.status, path).toBe(200);
      return response.json();
    };
    const post = async (path: string, body: unknown) => {
      const response = await fetch(origin + path, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${admin}` },
        body: JSON.stringify(body),
      });
      expect(response.ok, `${path}: ${response.status}`).toBeTruthy();
      return response.json();
    };
    const created = await post("/admin/licenses", {
      businessName: "Café de la Plaza · Prueba", paidThrough: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
    const licenseId = created.license.id as string;
    const merchantPath = "merchants/" + licenseId;
    const revision = async () => (await panel(merchantPath)).merchant.revision;
    const setStatus = async (status: "SUSPENDED" | "ACTIVE") => panel("licenses/" + licenseId + "/status", {
      expectedRevision: await revision(), status, reason: "Ensayo de cambio manual de estado",
    });
    await post("/admin/accounts", { licenseId, email, password });
    await writeFile(join(profile, "local-license-config.json"), JSON.stringify({
      serverUrl: origin, publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    }));
    const env = { ...process.env };
    for (const key of Object.keys(env)) if (key.startsWith("GASTRONOMY_") && key !== "GASTRONOMY_E2E_BACKGROUND") delete env[key];
    Object.assign(env, { GASTRONOMY_LOCAL_PILOT: "1", GASTRONOMY_WEB_PROVISION_URL: origin });
    app = await _electron.launch({ args: ["apps/desktop-shell", `--user-data-dir=${profile}`], cwd: process.cwd(), env });
    const pos = await app.firstWindow();
    await pos.waitForFunction(() => typeof window.gastronomy?.getLicenseStatus === "function");
    await pos.getByLabel("Correo de la cuenta", { exact: true }).fill(email);
    await pos.getByLabel("Contraseña de la cuenta", { exact: true }).fill(password);
    await pos.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
    await expect.poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
      .toMatchObject({ state: "ACTIVE", canOperate: true, businessSession: "SIGNED_IN", account: { email } });
    await pos.getByLabel("PIN actual", { exact: true }).fill("1234");
    await pos.getByLabel("PIN nuevo", { exact: true }).fill("748259");
    await pos.getByLabel("Repetí el PIN nuevo", { exact: true }).fill("748259");
    await pos.getByRole("button", { name: "Guardar PIN y continuar", exact: true }).click();
    await pos.getByRole("button", { name: "Omitir por ahora" }).click();

    // One open shift and a real confirmed-but-unpaid order, both timestamped before cutoff.
    const fixture = await pos.evaluate(async () => {
      const api = window.gastronomy;
      const session = await api.openCashSession({ openingAmountMinor: 10_000 });
      const order = await api.createOrder({ type: "TAKEAWAY", customerName: "Pedido pre-vencimiento", customerPhone: "1111111111" });
      const data = await api.bootstrap();
      const product = data.products.find((item) => item.active && !item.comboDefinition && item.prices.some((p) => p.priceListCode === "TAKEAWAY"));
      if (!product) throw new Error("No hay producto TAKEAWAY en la fixture local");
      await api.addOrderItem({ orderId: order.id, productId: product.id, quantity: 1 });
      const confirmed = await api.confirmOrder({ orderId: order.id });
      return { orderId: order.id, productId: product.id, totalMinor: confirmed.totalMinor, openedAt: session.openedAt, createdAt: confirmed.createdAt };
    });
    // Notify the renderer after seeding through IPC so it reads the real current shift.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.send("gastronomy:waiterOrderChanged"));
    const account = pos.getByRole("link", { name: "Mi cuenta", exact: true });
    await account.click();
    const update = pos.getByRole("button", { name: "Actualizar estado", exact: true });
    await expect(pos.getByTestId("subscription-state")).toHaveText("Activa");

    // Move the fixture into the end of the ordinary three-day grace, then let time cross it naturally.
    const cutoff = new Date(Date.now() - 3 * 86_400_000 + 4_000).toISOString();
    const naturalCutoff = Date.parse(cutoff) + 3 * 86_400_000;
    expect(Date.parse(fixture.openedAt)).toBeLessThan(naturalCutoff);
    expect(Date.parse(fixture.createdAt)).toBeLessThan(naturalCutoff);
    const db = new DatabaseSync(join(profile, "authority.sqlite"));
    try {
      db.prepare("UPDATE licenses SET paid_through=?, revision=revision+1 WHERE id=?").run(cutoff, licenseId);
    } finally { db.close(); }
    await update.click();
    await expect(pos.getByTestId("subscription-notice-grace")).toBeVisible();
    await expect.poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()), { timeout: 12_000 })
      .toMatchObject({ state: "EXPIRED", canOperate: false, businessSession: "SIGNED_IN", account: { email } });
    await expect(pos.getByTestId("subscription-state")).toHaveText("Vencida");
    await expect(pos.getByTestId("subscription-notice-expired")).toContainText("cerrar la caja");
    await pos.screenshot({ path: testInfo.outputPath("mi-cuenta-vencida.png") });
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    await expect(pos.getByRole("button", { name: "F3 Para retirar" })).toBeDisabled();
    await expect(pos.evaluate(() => window.gastronomy.createOrder({ type: "TAKEAWAY", customerName: "No permitido", customerPhone: "1111111111" }))).rejects.toThrow(/suscripci/i);
    await expect(pos.evaluate(({orderId, productId}) => window.gastronomy.addOrderItem({ orderId, productId, quantity: 1 }), fixture)).rejects.toThrow(/suscripci/i);
    await account.click();

    // Use the same owner API as the private panel, not an edit of local POS data.
    await setStatus("SUSPENDED");
    await update.click();
    await expect(pos.getByTestId("subscription-state")).toHaveText("Suspendida");
    await expect(pos.evaluate(({ orderId, totalMinor }) => window.gastronomy.payOrder({ orderId, payments: [{ methodCode: "CASH", amountMinor: totalMinor }] }), fixture)).rejects.toThrow(/suspendida/i);
    await setStatus("ACTIVE");
    await update.click();
    await expect(pos.getByTestId("subscription-state")).toHaveText("Vencida");
    await expect.poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({ state: "EXPIRED", canOperate: false, businessSession: "SIGNED_IN" });

    // Even a forced close must reject pending orders, using the normal repository guard.
    await expect(pos.evaluate(() => window.gastronomy.closeCashSession({
      countedAmountMinor: 10_000, force: true, reason: "Prueba aislada de pendientes", authorizerPin: "748259",
    }))).rejects.toThrow(/pedido.*pendiente/i);
    // Finish and cash only the pre-existing confirmed order, then reconcile exactly with zero difference.
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    await pos.getByRole("row").filter({ hasText: "Pedido pre-vencimiento" }).click({ timeout: 8_000 });
    const editor = pos.getByRole("dialog", { name: /Pedido #\d+/ });
    await expect(editor.getByPlaceholder(/Código, nombre, categoría/)).toBeDisabled();
    await editor.getByRole("button", { name: /Cobrar/ }).click({ timeout: 8_000 });
    const payment = pos.getByRole("dialog", { name: "Cobrar pedido" });
    await payment.getByLabel("Efectivo", { exact: true }).fill(String(fixture.totalMinor / 100));
    await payment.getByRole("button", { name: "Confirmar cobro", exact: true }).click();
    await expect(payment).toBeHidden();
    await editor.getByRole("button", { name: "Entregar", exact: true }).click({ timeout: 8_000 });
    const readOrder = () => pos.evaluate((orderId) => window.gastronomy.getOrder({ orderId }), fixture.orderId);
    await expect.poll(readOrder).toMatchObject({ operationalStatus: "DELIVERED" });
    await pos.keyboard.press("Escape");
    const paid = await readOrder();
    expect(paid).toMatchObject({ id: fixture.orderId, paymentStatus: "PAID", operationalStatus: "DELIVERED" });
    const open = await pos.evaluate(() => window.gastronomy.bootstrap());
    expect(open.cashSession?.status).toBe("OPEN");
    await pos.getByRole("link", { name: "Caja", exact: true }).click();
    await expect(pos.getByRole("button", { name: "Registrar movimiento" })).toBeDisabled();
    await pos.getByRole("button", { name: "Cerrar caja" }).click();
    const close = pos.getByRole("dialog", { name: "Conciliar y cerrar caja" });
    const expected = (10_000 + fixture.totalMinor) / 100;
    await close.getByLabel("Total contado en caja").fill(String(expected));
    await close.getByLabel(/Cambio final/).fill("0");
    await close.getByRole("button", { name: "Revisar cierre" }).click();
    const review = pos.getByRole("dialog", { name: "Confirmar cierre definitivo" });
    await expect(review).toContainText(/Diferencia de arqueo[\s\S]*?0/);
    await review.getByRole("button", { name: "Confirmar cierre definitivo" }).click();
    await expect(review).toBeHidden();
    const report = await pos.evaluate((cashSessionId) => window.gastronomy.getCashSessionReport({ cashSessionId }), open.cashSession!.id);
    expect(report.session).toMatchObject({ status: "CLOSED", differenceMinor: 0, countedAmountMinor: 10_000 + fixture.totalMinor });

    await expect(pos.getByRole("dialog")).toBeVisible();
    await pos.screenshot({ path: testInfo.outputPath("cierre-caja-vencida.png") });
    await pos.keyboard.press("Escape");
    await expect(pos.getByRole("dialog")).toHaveCount(0);
    await expect(pos.getByTestId("subscription-notice-expired")).not.toContainText("cerrar la caja");
    await expect(pos.getByRole("button", { name: "Abrir caja", exact: true })).toBeDisabled();
    await expect(pos.evaluate(() => window.gastronomy.openCashSession({ openingAmountMinor: 0 }))).rejects.toThrow(/suscripci/i);

    await account.click();
    await panel(merchantPath + "/payment", {
      idempotencyKey: "e2e-" + randomBytes(12).toString("hex"), expectedRevision: await revision(),
      amountArs: "50.00", paidThrough: new Date(Date.now() + 3 * 86_400_000).toISOString(), reason: "Primera renovación local",
    });
    await update.click();
    await expect(pos.getByTestId("subscription-state")).toHaveText("Activa");
    await expect(pos.getByTestId("subscription-notice-3")).toBeVisible();
    await setStatus("SUSPENDED");
    await update.click();
    await expect(pos.getByTestId("subscription-state")).toHaveText("Suspendida");
    const paidThrough = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await panel(merchantPath + "/payment", {
      idempotencyKey: "e2e-" + randomBytes(12).toString("hex"), expectedRevision: await revision(),
      amountArs: "50.00", paidThrough, reason: "Pago manual ficticio E2E",
    });
    await update.click();
    await expect.poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({ state: "SUSPENDED", canOperate: false, paidThrough });
    await setStatus("ACTIVE");
    await update.click();
    await expect(pos.getByTestId("subscription-state")).toHaveText("Activa");
    await expect(pos.getByTestId("subscription-notice-7")).toBeVisible();
    await pos.screenshot({ path: testInfo.outputPath("mi-cuenta-renovada.png") });
    await expect.poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({ state: "ACTIVE", canOperate: true, businessSession: "SIGNED_IN", account: { email } });
    await expect(pos.getByRole("heading", { name: "Iniciar sesión", exact: true })).toHaveCount(0);
    await pos.getByRole("link", { name: "Caja", exact: true }).click();
    await expect(pos.getByRole("button", { name: "Abrir caja", exact: true })).toBeEnabled();
  } finally {
    if (app) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((win) => win.destroy())).catch(() => {});
      await app.close().catch(() => {});
    }
    authority.close();
    await rm(profile, { recursive: true, force: true });
  }
});
