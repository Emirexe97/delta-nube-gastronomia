import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";
import { _electron, test, expect, type ElectronApplication } from "@playwright/test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type AddressInfo } from "node:net";

for (const existing of [false, true]) {
  test(`Modo Mozo y Cajero sin tienda ni impresora: ${existing ? "cuenta existente en próxima validación" : "primera activación"}`, async ({ page: mobile }) => {
    const { createLicenseServer } = await import("../../apps/licensing-service/dist/server.js");
    const { createOrdersServer } = await import("../../apps/orders-service/dist/server.js");
    const profile = await mkdtemp(join(tmpdir(), "gastronomy-local-pilot-waiter-"));
    const keys = generateKeyPairSync("ed25519");
    const secret = randomBytes(32).toString("hex"), admin = randomBytes(32).toString("hex");
    const config = { dbPath: join(profile, "authority.sqlite"), adminToken: admin,
      privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      waiterProvisionSecret: existing ? undefined : secret };
    const authority = createLicenseServer(config);
    const probe = createServer();
    await new Promise<void>(resolve => probe.listen(0, "127.0.0.1", resolve));
    const port = (probe.address() as AddressInfo).port;
    await new Promise<void>(resolve => probe.close(() => resolve()));
    const waiterOrigin = "http://127.0.0.1:" + port;
    const orders = createOrdersServer({ dbPath: join(profile, "orders.sqlite"), stores: [],
      waiterProvisionSecret: secret, waiterPublicBaseUrl: waiterOrigin });
    let desktop: ElectronApplication | undefined;
    try {
      await new Promise<void>(resolve => authority.server.listen(0, "127.0.0.1", resolve));
      await new Promise<void>(resolve => orders.server.listen(port, "127.0.0.1", resolve));
      const origin = "http://127.0.0.1:" + (authority.server.address() as AddressInfo).port;
      const adminPost = async (path: string, data: unknown) => {
        const response = await fetch(origin + path, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + admin }, body: JSON.stringify(data) });
        expect(response.ok).toBe(true); return response.json();
      };
      const account = { email: "waiter@example.test", password: randomBytes(24).toString("hex") };
      const { license } = await adminPost("/admin/licenses", { businessName: "Salón QA", paidThrough: new Date(Date.now() + 86400_000).toISOString() });
      await adminPost("/admin/accounts", { ...account, licenseId: license.id });
      await writeFile(join(profile, "local-license-config.json"), JSON.stringify({ serverUrl: origin, publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString() }));
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GASTRONOMY_") || k === "GASTRONOMY_E2E_BACKGROUND"));
      // A licensed profile must sign in before it can initialize the administrator PIN.
      desktop = await _electron.launch({ args: ["apps/desktop-shell", "--user-data-dir=" + profile],
        env: { ...env, GASTRONOMY_LOCAL_PILOT: "1", GASTRONOMY_WAITER_PROVISION_URL: waiterOrigin, GASTRONOMY_WEB_PROVISION_URL: waiterOrigin } });
      const page = await desktop.firstWindow();
      await page.waitForFunction(() => typeof window.gastronomy?.signInLicenseAccount === "function");
      expect(await desktop.evaluate(({ app }) => app.getPath("userData"))).toBe(profile);
      expect((await page.evaluate(input => window.gastronomy.signInLicenseAccount(input), account)).state).toBe("ACTIVE");
      await page.evaluate(async () => {
        if (await window.gastronomy.isInitialAdminPinSetupRequired())
          await window.gastronomy.setInitialAdminPin({ currentPin: "1234", newPin: "748259" });
      });
      const status = () => page.evaluate(() => window.gastronomy.getWaiterDeskStatus());
      if (existing) {
        expect((await status()).configured).toBe(false);
        config.waiterProvisionSecret = secret; // Enable the authority feature after the original activation.
        expect((await page.evaluate(() => window.gastronomy.refreshLicense())).state).toBe("ACTIVE");
      }
      await expect.poll(status).toMatchObject({ configured: true, printerReady: false });
      await page.evaluate(async () => {
        await window.gastronomy.openCashSession({ openingAmountMinor: 0 });
        const waiter = await window.gastronomy.createUser({ fullName: "Moza QA", roleCode: "WAITER", pin: "5731", authorizerPin: "748259" });
        const qr = await window.gastronomy.issueWaiterQr({ waiterId: waiter.id });
        if (!qr.image.startsWith("data:image/")) throw new Error("No se generó QR");
      });
      expect((await page.evaluate(() => window.gastronomy.getWebSiteStatus())).state).not.toBe("ACTIVE");
      await test.step("Tomar un pedido desde el teléfono con el conector de la cuenta y revocar el acceso", async () => {
        const qr = await page.evaluate(async () => {
          const category = await window.gastronomy.createCategory({ name: "Cocina QA", stockControlEnabled: false });
          // The legacy prices array shares one off-premise price. Assign distinct
          // books to verify that the mobile order uses the correct channel.
          const auth = { authorizerPin: "748259", reason: "Precios de prueba por modalidad" };
          const { books } = await window.gastronomy.savePriceBook({ ...auth, name: "Envíos QA", adjustmentBps: 4000 });
          const base = books.find((book) => book.isBase)!.id;
          const delivery = books.find((book) => book.name === "Envíos QA")!.id;
          await window.gastronomy.assignPriceBooks({
            ...auth, assignments: { SALON: base, TAKEAWAY: base, DELIVERY: delivery },
          });
          await window.gastronomy.createProduct({
            categoryId: category.id,
            name: "Milanesa móvil QA",
            priceBook: { baseMinor: 25000, overrides: {} },
            prices: [],
          });
          const employee = await window.gastronomy.createUser({
            fullName: "Cajera QA", roleCode: "CASHIER", pin: "5193", authorizerPin: "748259",
          });
          return window.gastronomy.issueWaiterQr({ waiterId: employee.id, mode: "CASHIER" });
        });
        const url = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
        expect(url?.startsWith(waiterOrigin + "/cashier#")).toBe(true);
        await mobile.setViewportSize({ width: 390, height: 844 });
        await mobile.goto(url!);
        await mobile.locator("#pin").fill("5193");
        await mobile.locator("#pairSubmit").click();
        await expect(mobile.locator("#cashierName")).toContainText("Cajera QA", { timeout: 15000 });
        await mobile.locator("#tabNew").click();
        const customer = existing ? "Envío QA" : "Retiro QA";
        if (existing) await mobile.locator('[data-order-type="DELIVERY"]').click();
        await expect(mobile.locator("#customerPanel")).toBeHidden();
        await mobile.locator("#search").fill("Milanesa móvil QA");
        await mobile.getByRole("button", { name: "Personalizar Milanesa móvil QA" }).click({ timeout: 15000 });
        await mobile.locator("#addItem").click();
        await expect(mobile.locator("#draft .line")).toHaveCount(1, { timeout: 15000 });
        await mobile.locator("#assignCustomer").click();
        if (existing) {
          await mobile.locator('[data-channel="WHATSAPP"]').click();
          await mobile.locator("#deliveryAddress").fill("Calle de prueba 42");
          await mobile.locator("#deliveryFee").fill("50");
        }
        await mobile.locator("#customerName").fill(customer);
        await mobile.locator("#customerPhone").fill("1155550101");
        await mobile.locator("#confirmOnly").click();
        await expect(mobile.locator("#inbox")).toBeVisible({ timeout: 15000 });
        const snapshot = await page.evaluate(() => window.gastronomy.bootstrap());
        expect(snapshot.orders).toMatchObject([{
          customerNameSnapshot: customer, lifecycleStatus: "CONFIRMED", paidMinor: 0,
          ...(existing
            ? { type: "DELIVERY", deliveryAddressSnapshot: "Calle de prueba 42", deliveryFeeMinor: 5000, totalMinor: 40000 }
            : { type: "TAKEAWAY", totalMinor: 25000 }),
        }]);
        expect(snapshot.printJobs).toHaveLength(0);
        expect((await status()).sessions).toHaveLength(0);
        const desk = await page.evaluate(() => window.gastronomy.getWaiterDeskStatus({ mode: "CASHIER" }));
        expect(desk.sessions).toHaveLength(1);
        await page.evaluate((sessionId) => window.gastronomy.revokeWaiterDevice({ sessionId }), desk.sessions[0]!.id);
        await expect(mobile.locator("#pairMessage")).toContainText("Escaneá un QR nuevo", { timeout: 15000 });
        await expect(mobile.locator("#app")).toBeHidden();
      });
    } finally {
      await desktop?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {});
      await desktop?.close().catch(() => {});
      authority.close(); await orders.close();
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  });
}
