import { test, expect, _electron, type ElectronApplication } from "@playwright/test";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPairSync, randomBytes } from "node:crypto";

test("registro → descarga de prueba → activación → primera venta en caja → subdominio y reinicio offline", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const { createLicenseServer } =
    await import("../../apps/licensing-service/dist/server.js");
  const { createOrdersServer } =
    await import("../../apps/orders-service/dist/server.js");
  const profile = await mkdtemp(
    join(tmpdir(), "gastronomy-local-pilot-e2e-trial-"),
  );
  const keys = generateKeyPairSync("ed25519"),
    secret = randomBytes(32).toString("hex");
  const email = "trial-real@example.test",
    password = "Una contraseña real de ensayo 2026!";
  const mail: Array<{ to: string; subject: string; text: string }> = [];
  const reserve = createServer();
  await new Promise<void>((resolve) => reserve.listen(0, "127.0.0.1", resolve));
  const port = (reserve.address() as { port: number }).port;
  await new Promise<void>((resolve) => reserve.close(() => resolve()));
  const origin = `http://127.0.0.1:${port}`;
  const authority = createLicenseServer({
    dbPath: join(profile, "authority.sqlite"),
    adminToken: randomBytes(32).toString("hex"),
    privateKey: keys.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString(),
    webSiteProvisionSecret: secret,
    publicRegistration: {
      origin,
      sendMail: async (message: (typeof mail)[number]) => {
        mail.push(message);
      },
    },
  });
  const orders = createOrdersServer({
    dbPath: join(profile, "orders.sqlite"),
    stores: [],
    provisioning: { secret, baseDomain: "trial.example.test" },
  });
  let app: ElectronApplication | undefined,
    authorityClosed = false;
  try {
    await new Promise<void>((resolve) =>
      authority.server.listen(port, "127.0.0.1", resolve),
    );
    await new Promise<void>((resolve) =>
      orders.server.listen(0, "127.0.0.1", resolve),
    );
    const ordersOrigin = `http://127.0.0.1:${(orders.server.address() as { port: number }).port}`;
    await page.goto(`${origin}/registro/`);
    await expect(
      page.getByRole("heading", { name: "Probá gratis 30 días" }),
    ).toBeVisible();
    await expect(page.locator('input[autocomplete="cc-number"]')).toHaveCount(
      0,
    );
    await page.screenshot({
      path: testInfo.outputPath("registro.png"),
      fullPage: true,
    });
    await page.getByLabel("Correo electrónico").fill(email);
    await page
      .getByRole("button", { name: "Enviar enlace", exact: true })
      .click();
    await expect.poll(() => mail.length).toBe(1);
    const db = new DatabaseSync(join(profile, "authority.sqlite"));
    try {
      expect(db.prepare("SELECT count(*) n FROM accounts").get()?.n).toBe(0);
      const link = mail[0]!.text.match(/http:\/\/\S+/)![0];
      await page.goto(link);
      await expect(page).toHaveURL(`${origin}/registro/`);
      await page.getByLabel("Nombre del negocio").fill("Café Trial");
      await page.getByLabel("Contraseña", { exact: true }).fill(password);
      await page
        .getByRole("button", { name: "Crear cuenta", exact: true })
        .click();
      await expect(
        page.getByRole("heading", { name: "¡Tu cuenta está lista!" }),
      ).toBeVisible();
      expect(
        db.prepare("SELECT started_at FROM license_trials").get()?.started_at,
      ).toBeNull();
      await page.route(`${origin}/public/api/config`, (route) => route.fulfill({
        json: { registrationEnabled: true, downloads: { windows: { url: `${origin}/fixture-installer`, label: "Windows · 64 bits" } } },
      }));
      await page.route(`${origin}/fixture-installer`, (route) => route.fulfill({
        status: 200,
        contentType: "application/octet-stream",
        headers: { "Content-Disposition": 'attachment; filename="pos-fixture.txt"' },
        body: "inert local download fixture; not an installer",
      }));
      await page.locator("#completion-next").getByRole("link", { name: "Descargar el programa" }).click();
      await expect(page).toHaveURL(`${origin}/descargas/`);
      const downloadLink = page.getByRole("link", { name: "Windows · 64 bits", exact: true });
      await expect(downloadLink).toHaveAttribute("href", `${origin}/fixture-installer`);
      const downloadPromise = page.waitForEvent("download");
      await downloadLink.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe("pos-fixture.txt");
      await writeFile(
        join(profile, "local-license-config.json"),
        JSON.stringify({
          serverUrl: origin,
          publicKey: keys.publicKey
            .export({ type: "spki", format: "pem" })
            .toString(),
        }),
      );
      const env = { ...process.env };
      for (const key of Object.keys(env))
        if (
          key.startsWith("GASTRONOMY_") &&
          key !== "GASTRONOMY_E2E_BACKGROUND"
        )
          delete env[key];
      Object.assign(env, {
        GASTRONOMY_LOCAL_PILOT: "1",
        GASTRONOMY_DEV_EMPTY_CATALOG: "1",
        GASTRONOMY_WEB_PROVISION_URL: ordersOrigin,
      });
      const launch = async () => {
        app = await _electron.launch({
          args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
          cwd: process.cwd(),
          env,
        });
        const window = await app.firstWindow();
        await window.waitForFunction(() => typeof window.gastronomy?.isInitialAdminPinSetupRequired === "function");
        expect(await app.evaluate(({ app }) => app.getPath("userData"))).toBe(profile);
        return window;
      };
      let pos = await launch();
      expect(
        await pos.evaluate(() => window.gastronomy.getLicenseStatus()),
      ).toMatchObject({ state: "UNACTIVATED", canOperate: false });
      await expect(pos.getByRole("heading", { name: "Configurá el PIN del administrador" })).toBeVisible();
      await expect(pos.getByTestId("user-tutorial")).toHaveCount(0);
      await pos.getByLabel("PIN actual", { exact: true }).fill("1234");
      await pos.getByLabel("PIN nuevo", { exact: true }).fill("748259");
      await pos.getByLabel("Repetí el PIN nuevo").fill("748259");
      await pos.getByRole("button", { name: "Guardar PIN y continuar" }).click();
      await expect(pos.getByTestId("user-tutorial")).toHaveCount(0);
      await pos
        .getByRole("link", { name: "Configuración", exact: true })
        .click();
      await pos.getByRole("tab", { name: "Licencia", exact: true }).click();
      await pos.getByLabel("Correo de la cuenta", { exact: true }).fill(email);
      await pos
        .getByLabel("Contraseña de la cuenta", { exact: true })
        .fill(password);
      await pos
        .getByRole("button", { name: "Ingresar y activar este equipo" })
        .click();
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
        .toMatchObject({
          state: "ACTIVE",
          canOperate: true,
          account: { email },
        });
      await expect(pos.getByTestId("user-tutorial")).toBeVisible();
      await expect(pos.getByRole("heading", { name: "Tu primera venta, paso a paso" })).toBeVisible();
      await pos.getByRole("button", { name: "Omitir por ahora" }).click();
      await expect(pos.getByTestId("user-tutorial")).toHaveCount(0);
      await expect.poll(() => pos.evaluate(() => window.gastronomy.getTutorialProgress())).toMatchObject({ version: 1, status: "SKIPPED" });
      await pos.getByRole("link", { name: "Configuración", exact: true }).click();
      await pos.getByRole("tab", { name: "Licencia", exact: true }).click();
      await expect(pos.getByText(/Prueba gratuita · 30 días restantes/)).toBeVisible();
      await pos.getByRole("link", { name: "Preparar mi local", exact: true }).click();
      await expect(pos).toHaveURL(/#\/resumen$/);
      const guide = pos.getByRole("region", { name: "Preparar mi local" });
      await expect(guide).toBeVisible();
      await guide.getByRole("link", {name: "Confirmar nombre y modalidades"}).click();
      await pos.getByRole("button", {name: "Usar el nombre de mi cuenta: Café Trial"}).click();
      await pos.getByRole("button", {name: "Guardar configuración", exact: true}).click();
      await expect.poll(() => pos.evaluate(async () => (await window.gastronomy.bootstrap()).settings.businessName)).toBe("Café Trial");
      await pos.getByRole("link", {name: "Resumen", exact: true}).click();
      await expect(guide).toContainText("Café Trial");
      await expect(guide.getByRole("link", { name: "Cargar mi carta", exact: true })).toHaveAttribute("href", /catalogo/);
      await guide.getByRole("link", { name: "Cargar mi carta", exact: true }).click();
      await expect(pos).toHaveURL(/#\/catalogo$/);
      const hasActiveCategory = await pos.evaluate(async () => (await window.gastronomy.bootstrap()).categories.some((category) => category.active));
      if (!hasActiveCategory) {
        await pos.getByRole("tab", { name: "Categorías", exact: true }).click();
        await pos.getByRole("button", { name: "Nueva categoría", exact: true }).click();
        const categoryDialog = pos.getByRole("dialog", { name: "Nueva categoría", exact: true });
        await categoryDialog.getByLabel("Nombre de la categoría", { exact: true }).fill("Carta inicial");
        await categoryDialog.getByRole("button", { name: "Crear categoría", exact: true }).click();
        await expect(categoryDialog).toBeHidden();
        await pos.getByRole("tab", { name: "Productos", exact: true }).click();
      }
      await pos.getByRole("button", { name: "Nuevo producto", exact: true }).click();
      const productName = `Producto propio ${Date.now()}`;
      const productDialog = pos.getByRole("dialog", { name: "Nuevo producto", exact: true });
      await productDialog.getByLabel("Nombre", { exact: true }).fill(productName);
      await productDialog.getByLabel("Precio Principal", { exact: true }).fill("1250");
      await productDialog.getByRole("button", { name: "Guardar producto", exact: true }).click();
      await expect(productDialog).toBeHidden();
      const createdProduct = await pos.evaluate(async (name) => (await window.gastronomy.bootstrap()).products.find((item) => item.name === name), productName);
      expect(createdProduct).toMatchObject({ name: productName, prices: expect.arrayContaining([expect.objectContaining({ priceListCode: "SALON", amountMinor: 125000 })]) });
      await pos.getByRole("link", { name: "Resumen", exact: true }).click();
      const postProductGuide = pos.getByRole("region", { name: "Preparar mi local" });
      await expect(postProductGuide).toBeVisible();
      await expect(postProductGuide.getByRole("link", { name: "Abrir caja", exact: true })).toHaveAttribute("href", /caja/);
      await postProductGuide.getByRole("link", { name: "Abrir caja", exact: true }).click();
      await expect(pos).toHaveURL(/#\/caja$/);
      await expect(pos.getByRole("heading", { name: /Caja/ })).toBeVisible();
      await pos.getByRole("button", { name: /Abrir caja/ }).click();
      const openCash = pos.getByRole("dialog", { name: "Abrir caja" });
      await openCash.getByLabel("Cambio / fondo inicial").fill("0");
      await openCash.getByRole("button", { name: "Abrir caja", exact: true }).click();
      await expect(openCash).toBeHidden();
      await pos.getByRole("link", { name: "Resumen", exact: true }).click();
      await expect(pos.getByRole("heading", { name: "Escritorio / Resumen", exact: true })).toBeVisible();
      const beforeOrderGuide = pos.getByRole("region", { name: "Preparar mi local" });
      await expect(beforeOrderGuide).toBeVisible();
      await expect(beforeOrderGuide.getByRole("link", { name: "Tomar el primer pedido", exact: true })).toHaveAttribute("href", /pedidos/);
      await beforeOrderGuide.getByRole("link", { name: "Tomar el primer pedido", exact: true }).click();
      await expect(pos).toHaveURL(/#\/pedidos$/);
      await pos.getByRole("button", { name: /F3 Para retirar/ }).click();
      await expect(pos.getByLabel("Hora de entrega")).toBeVisible();
      await pos.getByRole("button", { name: "Crear cliente" }).click();
      const customerDialog = pos.getByRole("dialog", { name: "Crear cliente sin salir del pedido" });
      await customerDialog.getByLabel("Nombre", { exact: true }).fill("Primera venta piloto");
      await customerDialog.getByLabel("Teléfono", { exact: true }).fill("11 5555-0101");
      await customerDialog.getByRole("button", { name: "Guardar y seleccionar" }).click();
      await expect(pos.getByRole("button", { name: "Crear pedido", exact: true })).toBeEnabled();
      await pos.getByRole("button", { name: "Crear pedido", exact: true }).click();
      const orderEditor = pos.getByRole("dialog", { name: /Pedido #\d+/ });
      await expect(orderEditor.getByPlaceholder(/Código, nombre, categoría/)).toBeVisible();
      await orderEditor.getByPlaceholder(/Código, nombre, categoría/).fill(productName);
      await orderEditor.locator('[id^="order-editor-product-"]').filter({ hasText: productName }).click();
      await expect(orderEditor.getByRole("article").filter({ hasText: productName })).toBeVisible();
      await orderEditor.getByRole("button", { name: "Confirmar pedido", exact: true }).click();
      await expect(orderEditor).toContainText(/Pedido #\d+/);
      const orderBeforePayment = await pos.evaluate(async (name) => (await window.gastronomy.bootstrap()).orders.find((item) => item.customerNameSnapshot === name), "Primera venta piloto");
      expect(orderBeforePayment).toBeTruthy();
      await orderEditor.getByRole("button", { name: /Cobrar/ }).click();
      const payment = pos.getByRole("dialog", { name: "Cobrar pedido" });
      await expect(payment).toBeVisible();
      await payment.getByLabel("Efectivo", { exact: true }).fill("1250");
      await payment.getByRole("button", { name: "Confirmar cobro", exact: true }).click();
      await expect(payment).toBeHidden();
      const paid = await pos.evaluate(async (orderId) => (await window.gastronomy.bootstrap()).orders.find((item) => item.id === orderId), orderBeforePayment!.id);
      expect(paid).toMatchObject({ paymentStatus: "PAID", totalMinor: 125000, payments: [expect.objectContaining({ methodCode: "CASH", amountMinor: 125000 })] });
      await pos.keyboard.press("Escape");
      await pos.getByRole("link", { name: "Resumen", exact: true }).click();
      await expect(pos.getByRole("heading", { name: "Escritorio / Resumen", exact: true })).toBeVisible();
      await expect(pos.getByRole("region", { name: "Preparar mi local" })).toHaveCount(0);
      const afterSale = await pos.evaluate(() => window.gastronomy.bootstrap());
      expect(afterSale.hasRecordedSale).toBe(true);
      expect(afterSale.orders.find((item) => item.id === orderBeforePayment!.id)?.paymentStatus).toBe("PAID");
      const status = await pos.evaluate(() =>
        window.gastronomy.getLicenseStatus(),
      );
      expect(status.trial).toBeTruthy();
      expect(
        Date.parse(status.trial!.endsAt) - Date.parse(status.trial!.startedAt),
      ).toBe(30 * 86_400_000);
      const site = await pos.evaluate(() =>
        window.gastronomy.registerWebSite({
          slug: "cafe-trial",
          whatsappNumber: "5491112345678",
        }),
      );
      expect(site.state).toBe("ACTIVE");
      const siteDb = new DatabaseSync(join(profile, "orders.sqlite"));
      try {
        expect(
          siteDb.prepare("SELECT access_until FROM tenant_sites").get()
            ?.access_until,
        ).toBe(status.trial!.endsAt);
      } finally {
        siteDb.close();
      }
      await app!.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((win) => win.destroy()),
      );
      await app!.close();
      app = undefined;
      authority.close();
      authorityClosed = true;
      pos = await launch();
      const offline = await pos.evaluate(() =>
        window.gastronomy.refreshLicense(),
      );
      expect(offline).toMatchObject({
        state: "ACTIVE",
        canOperate: true,
        trial: status.trial,
        account: { email },
      });
      await expect(pos.getByRole("heading", { name: "Escritorio / Resumen", exact: true })).toBeVisible();
      await expect(pos.getByRole("region", { name: "Preparar mi local" })).toHaveCount(0);
      const afterRestart = await pos.evaluate(async () => window.gastronomy.bootstrap());
      const persistedOrder = afterRestart.orders.find((item) => item.id === orderBeforePayment!.id);
      expect(persistedOrder).toMatchObject({ paymentStatus: "PAID", totalMinor: 125000, payments: [expect.objectContaining({ methodCode: "CASH", amountMinor: 125000 })] });
      expect(afterRestart.hasRecordedSale).toBe(true);
      for (const file of ["license-state.json", "device-identity.json"])
        expect(await readFile(join(profile, file), "utf8")).not.toContain(
          password,
        );
    } finally {
      db.close();
    }
  } finally {
    if (app) {
      await app
        .evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().forEach((win) => win.destroy()),
        )
        .catch(() => {});
      await app.close().catch(() => {});
    }
    if (!authorityClosed) authority.close();
    await orders.close();
    await rm(profile, { recursive: true, force: true });
  }
});
