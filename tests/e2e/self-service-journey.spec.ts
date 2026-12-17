import {
  test,
  expect,
  _electron,
  type ElectronApplication,
} from "@playwright/test";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { createHash, generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";

test("registro → descarga de prueba → inicio en pantalla nueva → primera venta y sesión tras reinicio", async ({
  page,
}, testInfo) => {
  // Includes an extra restart, the unsaved-changes guard and re-opening the confirmed order.
  test.setTimeout(250_000);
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
      page.getByRole("heading", { name: "Probá gratis 20 días" }),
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
      await page.route(`${origin}/public/api/config`, (route) =>
        route.fulfill({
          json: {
            registrationEnabled: true,
            downloads: {
              windows: {
                url: `${origin}/fixture-installer`,
                label: "Windows · 64 bits",
              },
            },
          },
        }),
      );
      const installerBytes = Buffer.from(
        "inert local download fixture; not an installer",
      );
      const installerName = "pos-fixture.txt";
      const installerSha256 = createHash("sha256")
        .update(installerBytes)
        .digest("hex");
      await page.route(`${origin}/fixture-installer`, (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/octet-stream",
          headers: {
            "Content-Disposition": `attachment; filename="${installerName}"`,
          },
          body: installerBytes,
        }),
      );
      await page
        .locator("#completion-next")
        .getByRole("link", { name: "Descargar el programa" })
        .click();
      await expect(page).toHaveURL(`${origin}/descargas/`);
      const downloadLink = page.getByRole("link", {
        name: "Windows · 64 bits",
        exact: true,
      });
      await expect(downloadLink).toHaveAttribute(
        "href",
        `${origin}/fixture-installer`,
      );
      const downloadPromise = page.waitForEvent("download");
      await downloadLink.click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe(installerName);
      const downloadedPath = testInfo.outputPath(installerName);
      await download.saveAs(downloadedPath);
      const downloadedSha256 = createHash("sha256")
        .update(await readFile(downloadedPath))
        .digest("hex");
      expect(downloadedSha256).toBe(installerSha256);
      await testInfo.attach("evidencia-descarga-windows.json", {
        body: JSON.stringify(
          {
            kind: "fixture-inerte-no-ejecutable",
            fileName: installerName,
            sha256: downloadedSha256,
          },
          null,
          2,
        ),
        contentType: "application/json",
      });
      await writeFile(
        join(profile, "local-license-config.json"),
        JSON.stringify({
          serverUrl: origin,
          publicKey: keys.publicKey
            .export({ type: "spki", format: "pem" })
            .toString(),
        }),
      );
      const env = Object.fromEntries(
        Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
      );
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
        GASTRONOMY_WAITER_PROVISION_URL: ordersOrigin,
      });
      const launch = async () => {
        app = await _electron.launch({
          args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
          cwd: process.cwd(),
          env,
        });
        const firstWindow = await app.firstWindow();
        await firstWindow.waitForFunction(
          () =>
            typeof window.gastronomy?.isInitialAdminPinSetupRequired ===
            "function",
        );
        expect(await app.evaluate(({ app }) => app.getPath("userData"))).toBe(
          profile,
        );
        return firstWindow;
      };
      let pos = await launch();
      expect(
        await pos.evaluate(() => window.gastronomy.getLicenseStatus()),
      ).toMatchObject({ state: "UNACTIVATED", canOperate: false });
      await expect(
        pos.getByRole("heading", { name: "Iniciar sesión", exact: true }),
      ).toBeVisible();
      await expect(
        pos.getByLabel("Correo de la cuenta", { exact: true }),
      ).toBeVisible();
      await expect(
        pos.getByLabel("Contraseña de la cuenta", { exact: true }),
      ).toBeVisible();
      await expect(pos.getByRole("link", { name: "Crear cuenta" })).toBeVisible();
      await expect(
        pos.getByRole("link", { name: "Recuperar contraseña" }),
      ).toBeVisible();
      await expect(
        pos.getByRole("link", { name: "Contratar suscripción", exact: true }),
      ).toHaveCount(0);
      const signInScreenshot = testInfo.outputPath(
        "pantalla-inicial-iniciar-sesion.png",
      );
      await pos.screenshot({ path: signInScreenshot });
      await testInfo.attach("pantalla-inicial-iniciar-sesion.png", {
        path: signInScreenshot,
        contentType: "image/png",
      });
      await pos.getByLabel("Correo de la cuenta", { exact: true }).fill(email);
      await pos
        .getByLabel("Contraseña de la cuenta", { exact: true })
        .fill("clave incorrecta para el ensayo");
      await pos.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
      await expect(pos.getByRole("alert")).toBeVisible();
      await expect(
        pos.getByLabel("Contraseña de la cuenta", { exact: true }),
      ).toBeVisible();
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
        .toMatchObject({ state: "UNACTIVATED", canOperate: false });
      await pos
        .getByLabel("Contraseña de la cuenta", { exact: true })
        .fill(password);
      await pos.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
        .toMatchObject({
          state: "ACTIVE",
          canOperate: true,
          account: { email },
        });
      await expect(
        pos.getByRole("heading", {
          name: "Configurá el PIN del administrador",
        }),
      ).toBeVisible();
      await expect(pos.getByTestId("user-tutorial")).toHaveCount(0);
      await pos.getByLabel("PIN actual", { exact: true }).fill("1234");
      await pos.getByLabel("PIN nuevo", { exact: true }).fill("748259");
      await pos.getByLabel("Repetí el PIN nuevo").fill("748259");
      await pos
        .getByRole("button", { name: "Guardar PIN y continuar" })
        .click();
      await expect(pos.getByTestId("first-run-restore-choice")).toBeVisible();
      await expect(pos.getByTestId("user-tutorial")).toHaveCount(0);
      await pos.getByTestId("first-run-new-business").click();
      await expect(pos.getByTestId("user-tutorial")).toBeVisible();
      await expect(
        pos.getByRole("heading", { name: "Tu primera venta, paso a paso" }),
      ).toBeVisible();
      await pos.getByRole("button", { name: "Omitir por ahora" }).click();
      await expect(pos.getByTestId("user-tutorial")).toHaveCount(0);
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getTutorialProgress()))
        .toMatchObject({ version: 1, status: "SKIPPED" });
      await pos
        .getByRole("link", { name: "Configuración", exact: true })
        .click();
      await expect(pos.getByRole("tab", { name: "Licencia", exact: true })).toHaveCount(0);
      await pos.getByRole("link", { name: "Mi cuenta", exact: true }).click();
      await expect(pos.getByTestId("mi-cuenta-page")).toContainText("Prueba gratuita");
      await expect(pos.getByText("20 días restantes", { exact: true })).toBeVisible();
      await pos
        .getByRole("link", { name: "Resumen", exact: true })
        .click();
      await expect(pos).toHaveURL(/#\/resumen$/);
      const guide = pos.getByRole("region", { name: "Preparar mi local" });
      await expect(guide).toBeVisible();
      const progress = guide.getByRole("progressbar");
      const returnToGuide = pos.getByRole("link", { name: "Volver a la guía", exact: true });
      await expect(progress).toHaveAttribute("aria-valuenow", "0");
      await expect(guide).toContainText("Medios de pago activos");
      await expect(guide).toContainText("Efectivo");
      await expect(pos.getByRole("heading", { name: "Resumen del turno", exact: true })).toBeVisible();
      await guide.screenshot({ path: testInfo.outputPath("preparar-local-inicio.png") });
      await guide.getByRole("button", { name: "Seguir más tarde" }).click();
      await pos.reload();
      await expect(guide.getByRole("button", { name: "Continuar configuración" })).toBeVisible();
      await expect(pos.getByTestId("user-tutorial")).toHaveCount(0);
      await guide.getByRole("button", { name: "Continuar configuración" }).click();
      await guide.locator("summary").click();
      await expect(guide.getByRole("link", { name: /Usuarios y permisos/ })).toHaveAttribute("href", /usuarios/);
      await expect(guide.getByRole("link", { name: /Mesas y sectores/ })).toHaveAttribute("href", /salon/);
      await expect(guide.getByRole("link", { name: /Página web/ })).toHaveAttribute("href", /settings-website/);
      await app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setSize(1100, 760));
      await expect.poll(() => guide.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await guide.screenshot({ path: testInfo.outputPath("preparar-local-ajustes.png") });
      await guide.getByRole("link", { name: /Configurar o probar impresora/ }).click();
      await expect(pos.getByRole("tab", { name: "Impresión", exact: true })).toHaveAttribute("aria-selected", "true");
      await returnToGuide.click();
      await expect(progress).toHaveAttribute("aria-valuenow", "0");
      await expect(guide.getByRole("link", { name: "Confirmar nombre y modalidades" })).toBeVisible();
      await guide.getByRole("button", { name: "Usar valores actuales" }).click();
      await expect(progress).toHaveAttribute("aria-valuenow", "1");
      await expect(guide.getByRole("link", { name: "Cargar mi carta" })).toBeVisible();
      await guide.locator("summary").click();
      await guide.getByRole("link", { name: /^Nombre y modalidades/ }).click();
      await pos
        .getByRole("button", {
          name: "Usar el nombre de mi cuenta: Café Trial",
        })
        .click();
      await returnToGuide.click();
      await expect(pos.getByRole("dialog", { name: "Descartar cambios sin guardar" })).toBeVisible();
      await pos.getByRole("button", { name: "Seguir editando", exact: true }).click();
      await expect(pos.getByLabel("Nombre visible", { exact: true })).toHaveValue("Café Trial");
      await pos
        .getByRole("button", { name: "Guardar configuración", exact: true })
        .click();
      await expect
        .poll(() =>
          pos.evaluate(
            async () =>
              (await window.gastronomy.bootstrap()).settings.businessName,
          ),
        )
        .toBe("Café Trial");
      await returnToGuide.click();
      await expect(progress).toHaveAttribute("aria-valuenow", "1");
      await expect(guide).toContainText("Café Trial");
      await expect(
        guide.getByRole("link", { name: "Cargar mi carta", exact: true }),
      ).toHaveAttribute("href", /catalogo/);
      await guide
        .getByRole("link", { name: "Cargar mi carta", exact: true })
        .click();
      await expect(pos).toHaveURL(/#\/catalogo$/);
      const hasActiveCategory = await pos.evaluate(async () =>
        (await window.gastronomy.bootstrap()).categories.some(
          (category) => category.active,
        ),
      );
      if (!hasActiveCategory) {
        await pos.getByRole("tab", { name: "Categorías", exact: true }).click();
        await pos
          .getByRole("button", { name: "Nueva categoría", exact: true })
          .click();
        const categoryDialog = pos.getByRole("dialog", {
          name: "Nueva categoría",
          exact: true,
        });
        await categoryDialog
          .getByLabel("Nombre de la categoría", { exact: true })
          .fill("Carta inicial");
        await categoryDialog
          .getByRole("button", { name: "Crear categoría", exact: true })
          .click();
        await expect(categoryDialog).toBeHidden();
      }
      await pos.getByRole("tab", { name: "Productos", exact: true }).click();
      await pos
        .getByRole("button", { name: "Nuevo producto", exact: true })
        .click();
      const productName = `Producto propio ${Date.now()}`;
      const productDialog = pos.getByRole("dialog", {
        name: "Nuevo producto",
        exact: true,
      });
      await productDialog
        .getByLabel("Nombre", { exact: true })
        .fill(productName);
      await productDialog
        .getByLabel("Precio Principal", { exact: true })
        .fill("3000");
      await productDialog
        .getByRole("button", { name: "Guardar producto", exact: true })
        .click();
      await expect(productDialog).toBeHidden();
      const createdProduct = await pos.evaluate(
        async (name) =>
          (await window.gastronomy.bootstrap()).products.find(
            (item) => item.name === name,
          ),
        productName,
      );
      expect(createdProduct).toMatchObject({
        name: productName,
        prices: expect.arrayContaining([
          expect.objectContaining({
            priceListCode: "SALON",
            amountMinor: 300000,
          }),
        ]),
      });
      await returnToGuide.click();
      await expect(progress).toHaveAttribute("aria-valuenow", "2");
      const postProductGuide = pos.getByRole("region", {
        name: "Preparar mi local",
      });
      await expect(postProductGuide).toBeVisible();
      await expect(
        postProductGuide.getByRole("link", { name: "Abrir caja", exact: true }),
      ).toHaveAttribute("href", /caja/);
      await postProductGuide
        .getByRole("link", { name: "Abrir caja", exact: true })
        .click();
      await expect(pos).toHaveURL(/#\/caja$/);
      await expect(pos.getByRole("heading", { name: /Caja/ })).toBeVisible();
      await pos.getByRole("button", { name: /Abrir caja/ }).click();
      const openCash = pos.getByRole("dialog", { name: "Abrir caja" });
      await openCash.getByLabel("Cambio / fondo inicial").fill("10000");
      await openCash
        .getByRole("button", { name: "Abrir caja", exact: true })
        .click();
      await expect(openCash).toBeHidden();
      await returnToGuide.click();
      await expect(progress).toHaveAttribute("aria-valuenow", "3");
      await guide.screenshot({ path: testInfo.outputPath("preparar-local-pedido.png") });
      await expect(
        pos.getByRole("heading", { name: "Escritorio / Resumen", exact: true }),
      ).toBeVisible();
      const beforeOrderGuide = pos.getByRole("region", {
        name: "Preparar mi local",
      });
      await expect(beforeOrderGuide).toBeVisible();
      await expect(
        beforeOrderGuide.getByRole("link", {
          name: "Tomar el primer pedido",
          exact: true,
        }),
      ).toHaveAttribute("href", /pedidos/);
      await beforeOrderGuide
        .getByRole("link", { name: "Tomar el primer pedido", exact: true })
        .click();
      await expect(pos).toHaveURL(/#\/pedidos$/);
      await pos.getByRole("button", { name: /F3 Para retirar/ }).click();
      await expect(pos.getByLabel("Hora de entrega")).toBeVisible();
      await pos.getByRole("button", { name: "Crear cliente" }).click();
      const customerDialog = pos.getByRole("dialog", {
        name: "Crear cliente sin salir del pedido",
      });
      await customerDialog
        .getByLabel("Nombre", { exact: true })
        .fill("Primera venta piloto");
      await customerDialog
        .getByLabel("Teléfono", { exact: true })
        .fill("11 5555-0101");
      await customerDialog
        .getByRole("button", { name: "Guardar y seleccionar" })
        .click();
      await expect(
        pos.getByRole("button", { name: "Crear pedido", exact: true }),
      ).toBeEnabled();
      await pos
        .getByRole("button", { name: "Crear pedido", exact: true })
        .click();
      const orderEditor = pos.getByRole("dialog", { name: /Pedido #\d+/ });
      await expect(
        orderEditor.getByPlaceholder(/Código, nombre, categoría/),
      ).toBeVisible();
      await orderEditor
        .getByPlaceholder(/Código, nombre, categoría/)
        .fill(productName);
      await orderEditor
        .locator('[id^="order-editor-product-"]')
        .filter({ hasText: productName })
        .click();
      await expect(
        orderEditor.getByRole("article").filter({ hasText: productName }),
      ).toBeVisible();
      await orderEditor
        .getByRole("button", { name: "Confirmar pedido", exact: true })
        .click();
      await expect(orderEditor).toContainText(/Pedido #\d+/);
      const orderBeforePayment = await pos.evaluate(
        async (name) =>
          (await window.gastronomy.bootstrap()).orders.find(
            (item) => item.customerNameSnapshot === name,
          ),
        "Primera venta piloto",
      );
      expect(orderBeforePayment).toBeTruthy();
      await expect.poll(() => pos.evaluate(async id => (await window.gastronomy.bootstrap())
        .orders.find(order => order.id === id)?.lifecycleStatus, orderBeforePayment!.id)).toBe("CONFIRMED");
      await pos.keyboard.press("Escape");
      await expect(orderEditor).toBeHidden();
      await pos.getByRole("link", { name: "Resumen", exact: true }).click();
      await expect(progress).toHaveAttribute("aria-valuenow", "4");
      await guide.screenshot({ path: testInfo.outputPath("preparar-local-cobro.png") });
      const continueOrder = guide.getByRole("link", { name: /Cobrar el pedido #/ });
      await expect(continueOrder).toHaveAttribute("href", "#/pedidos?ver=" + encodeURIComponent(orderBeforePayment!.id));
      await continueOrder.click();
      await expect(orderEditor).toBeVisible();
      expect(await pos.evaluate(async () => (await window.gastronomy.bootstrap()).orders.length)).toBe(1);
      await orderEditor.getByRole("button", { name: /Cobrar/ }).click();
      const payment = pos.getByRole("dialog", { name: "Cobrar pedido" });
      await expect(payment).toBeVisible();
      await payment.getByLabel("Efectivo", { exact: true }).fill("3000");
      await payment
        .getByRole("button", { name: "Confirmar cobro", exact: true })
        .click();
      await expect(payment).toBeHidden();
      const paid = await pos.evaluate(
        async (orderId) =>
          (await window.gastronomy.bootstrap()).orders.find(
            (item) => item.id === orderId,
          ),
        orderBeforePayment!.id,
      );
      expect(paid).toMatchObject({
        paymentStatus: "PAID",
        totalMinor: 300000,
        payments: [
          expect.objectContaining({ methodCode: "CASH", amountMinor: 300000 }),
        ],
      });
      await orderEditor
        .getByRole("button", { name: "Entregar", exact: true })
        .click();
      await expect
        .poll(() =>
          pos.evaluate(
            async (id) =>
              (await window.gastronomy.bootstrap()).orders.find(
                (item) => item.id === id,
              )?.operationalStatus,
            orderBeforePayment!.id,
          ),
        )
        .toBe("DELIVERED");
      await pos.keyboard.press("Escape");
      await pos.getByRole("link", { name: "Resumen", exact: true }).click();
      await expect(
        pos.getByRole("heading", { name: "Escritorio / Resumen", exact: true }),
      ).toBeVisible();
      await expect(
        pos.getByRole("region", { name: "Preparar mi local" }),
      ).toHaveCount(0);
      const afterSale = await pos.evaluate(() => window.gastronomy.bootstrap());
      expect(afterSale.hasRecordedSale).toBe(true);
      expect(
        afterSale.orders.find((item) => item.id === orderBeforePayment!.id)
          ?.paymentStatus,
      ).toBe("PAID");
      await pos.getByRole("link", { name: "Caja", exact: true }).click();
      await expect(pos).toHaveURL(/#\/caja$/);
      const openCashSession = afterSale.cashSession!;
      await pos.getByRole("button", { name: "Cerrar caja" }).click();
      const closeDialog = pos.getByRole("dialog", {
        name: "Conciliar y cerrar caja",
      });
      await closeDialog.getByLabel("Total contado en caja").fill("13000");
      await closeDialog.getByLabel(/Cambio final/).fill("0");
      await expect(
        closeDialog.getByText("Diferencia de arqueo").last(),
      ).toBeVisible();
      await closeDialog.getByRole("button", { name: "Revisar cierre" }).click();
      const reviewDialog = pos.getByRole("dialog", {
        name: "Confirmar cierre definitivo",
      });
      await expect(reviewDialog).toContainText(/13\.000/);
      await expect(reviewDialog).toContainText(/Diferencia de arqueo[\s\S]*?0/);
      await pos.screenshot({
        path: testInfo.outputPath("cierre-caja.png"),
        fullPage: true,
      });
      const cashReceipt = {
        apertura: 10000,
        ventaEfectivo: 3000,
        esperado: 13000,
        contado: 13000,
        diferencia: 0,
      };
      await writeFile(
        testInfo.outputPath("recibo-cierre-caja.json"),
        JSON.stringify(cashReceipt, null, 2),
      );
      await testInfo.attach("recibo-cierre-caja.json", {
        body: JSON.stringify(cashReceipt, null, 2),
        contentType: "application/json",
      });
      await reviewDialog
        .getByRole("button", { name: "Confirmar cierre definitivo" })
        .click();
      await expect(reviewDialog).toBeHidden();
      const closedCash = await pos.evaluate(
        async (cashSessionId) =>
          window.gastronomy.getCashSessionReport({ cashSessionId }),
        openCashSession.id,
      );
      expect(closedCash.session).toMatchObject({
        status: "CLOSED",
        closedAt: expect.any(String),
        openingAmountMinor: 1_000_000,
        expectedAmountMinor: 1_300_000,
        countedAmountMinor: 1_300_000,
        differenceMinor: 0,
      });
      const status = await pos.evaluate(() =>
        window.gastronomy.getLicenseStatus(),
      );
      expect(status.trial).toBeTruthy();
      expect(
        Date.parse(status.trial!.endsAt) - Date.parse(status.trial!.startedAt),
      ).toBe(20 * 86_400_000);
      const closingReport = pos.getByRole("dialog");
      await closingReport.getByRole("button", { name: "Cerrar", exact: true }).click();
      await expect(closingReport).toBeHidden();
      await pos.getByRole("link", { name: "Configuración" }).click();
      await pos.getByRole("tab", { name: "Página web", exact: true }).click();
      const website = pos.locator("#settings-website");
      await website.getByLabel("Subdominio", { exact: true }).fill("cafe-trial");
      await website.getByPlaceholder("+54 9 11 1234-5678").fill("5491112345678");
      await website.getByRole("button", { name: "Solicitar página web" }).click();
      await expect(website.getByText("Activa", { exact: true })).toBeVisible();
      const site = await pos.evaluate(() => window.gastronomy.getWebSiteStatus());
      const shop = "cafe-trial.trial.example.test";
      expect(site).toMatchObject({ state: "ACTIVE", slug: "cafe-trial", url: "https://" + shop });
      const pause = website.getByRole("checkbox", { name: /Pausar pedidos de la página/ });
      await pause.check();
      await website.getByRole("button", { name: "Guardar operación" }).click();
      await expect.poll(() => pos.evaluate(async () => (await window.gastronomy.getWebStorePolicy()).paused)).toBe(true);
      const siteDb = new DatabaseSync(join(profile, "orders.sqlite"));
      try {
        expect(
          siteDb.prepare("SELECT access_until FROM tenant_sites").get()
            ?.access_until,
        ).toBe(status.trial!.endsAt);
      } finally {
        siteDb.close();
      }
      // The real registration ticket is the only connection between the two
      // temporary services. No manual store ID, token or preloaded catalog.
      const productRef = await pos.evaluate(async () => {
        const api = window.gastronomy;
        const category = await api.createCategory({ name: "Carta web", stockControlEnabled: false });
        const product = await api.createProduct({
          name: "Café web",
          categoryId: category.id,
          prices: [
            { priceListCode: "TAKEAWAY", amountMinor: 150000 },
            { priceListCode: "DELIVERY", amountMinor: 150000 },
            { priceListCode: "SALON", amountMinor: 150000 },
          ],
        });
        await api.setWebPublication({ productId: product.id, enabled: true });
        return product.id;
      });
      // Only the Host identifies the shop. Network traffic stays on loopback.
      const catalog = async () => {
        const response = await page.request.get(ordersOrigin + "/api/catalog", {
          headers: { host: shop }, maxRedirects: 0,
        });
        expect(response.status()).toBe(200);
        return response.json();
      };
      const checkout = (key: string) => page.request.post(ordersOrigin + "/api/checkout", {
        headers: { host: shop, origin: "https://" + shop, "idempotency-key": key },
        maxRedirects: 0,
        data: {
          schemaVersion: 1, currency: "ARS", paymentMethod: "OTHER",
          customer: { name: "Cliente de prueba", phone: "1100000000" },
          fulfillment: { type: "TAKEAWAY" }, deliveryFeeMinor: 0,
          items: [{ productRef, name: "Café web", quantity: 1, unitPriceMinor: 150000 }],
        },
      });
      const syncWait = { timeout: 32_000, intervals: [300, 700, 1500] };
      await expect.poll(catalog, syncWait).toMatchObject({
        published: true, accepting: false,
        snapshot: { products: [{ productRef }], policy: { paused: true } },
      });
      const date = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "America/Argentina/Buenos_Aires",
      }).format(new Date());
      const day = new Date(date + "T00:00:00Z").getUTCDay();
      const policy = {
        paused: false, pauseOffline: false, upsells: [], delivery: null,
        weeklyHours: [
          { day, open: "12:00", close: "15:00" },
          { day, open: "19:00", close: "23:00" },
        ],
        dateExceptions: [{ date, hours: [] }],
      };
      await pos.evaluate((p) => window.gastronomy.saveWebStorePolicy(p), policy);
      await expect.poll(catalog, syncWait).toMatchObject({ accepting: false, snapshot: { policy } });
      expect((await checkout(randomUUID())).status()).toBe(409);
      const special = {
        ...policy,
        dateExceptions: [{ date, hours: [
          { open: "00:00", close: "12:00" },
          { open: "12:00", close: "00:00" },
        ] }],
      };
      await pos.evaluate((p) => window.gastronomy.saveWebStorePolicy(p), special);
      await expect.poll(catalog, syncWait).toMatchObject({
        accepting: true, snapshot: { policy: special },
      });
      await app!.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((win) => win.destroy()),
      );
      await app!.close();
      app = undefined;
      // Offline acceptance is intentional here. Retry the same order while the
      // box is down, then require a single receipt when the session resumes.
      const orderKey = randomUUID();
      const sent = await checkout(orderKey);
      expect(sent.status()).toBe(201);
      const webOrderId = (await sent.json()).order.id;
      expect(webOrderId).toBeTruthy();
      const retried = await checkout(orderKey);
      expect(retried.status()).toBe(200);
      expect((await retried.json()).order.id).toBe(webOrderId);
      pos = await launch();
      const restartedLicense = await pos.evaluate(() =>
        window.gastronomy.refreshLicense(),
      );
      expect(restartedLicense).toMatchObject({
        state: "ACTIVE",
        canOperate: true,
        trial: status.trial,
        account: { email },
      });
      expect(await pos.evaluate(() => window.gastronomy.getWebStorePolicy())).toEqual(special);
      await expect.poll(() => pos.evaluate(async () =>
        (await window.gastronomy.listWebOrders()).map(o => [o.original.id, o.status])
      ), syncWait).toEqual([[webOrderId, "PENDING"]]);
      const receipts = new DatabaseSync(join(profile, "orders.sqlite"), { readOnly: true });
      try {
        await expect.poll(() => receipts.prepare(
          "SELECT id, received_at IS NOT NULL AS received FROM orders",
        ).all(), syncWait).toEqual([{ id: webOrderId, received: 1 }]);
      } finally {
        receipts.close();
      }
      await expect(
        pos.getByRole("heading", { name: "Iniciar sesión", exact: true }),
      ).toHaveCount(0);
      await expect(
        pos.getByRole("heading", { name: "Escritorio / Resumen", exact: true }),
      ).toBeVisible();
      await expect(
        pos.getByRole("region", { name: "Preparar mi local" }),
      ).toHaveCount(0);
      const afterRestart = await pos.evaluate(async () =>
        window.gastronomy.bootstrap(),
      );
      const persistedOrder = await pos.evaluate(
        async (orderId) => window.gastronomy.getOrder({ orderId }),
        orderBeforePayment!.id,
      );
      expect(persistedOrder).toMatchObject({
        paymentStatus: "PAID",
        totalMinor: 300000,
        payments: [
          expect.objectContaining({ methodCode: "CASH", amountMinor: 300000 }),
        ],
      });
      expect(afterRestart.hasRecordedSale).toBe(true);
      const persistedClose = await pos.evaluate(
        async (cashSessionId) =>
          window.gastronomy.getCashSessionReport({ cashSessionId }),
        openCashSession.id,
      );
      expect(persistedClose.session).toMatchObject({
        status: "CLOSED",
        closedAt: expect.any(String),
        openingAmountMinor: 1_000_000,
        expectedAmountMinor: 1_300_000,
        countedAmountMinor: 1_300_000,
        differenceMinor: 0,
      });
      await pos
        .getByRole("link", { name: "Configuración", exact: true })
        .click();
      await expect(pos.getByRole("tab", { name: "Licencia", exact: true })).toHaveCount(0);
      await pos.getByRole("link", { name: "Mi cuenta", exact: true }).click();
      await expect(pos.getByText(email, { exact: true })).toBeVisible();
      await expect(
        pos.getByLabel("Correo de la cuenta", { exact: true }),
      ).toHaveCount(0);
      await expect(
        pos.getByLabel("Contraseña de la cuenta", { exact: true }),
      ).toHaveCount(0);
      await pos.getByRole("link", { name: "Resumen", exact: true }).click();
      await expect(
        pos.getByRole("button", { name: "Cerrar sesión", exact: true }),
      ).toBeVisible();
      await pos.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
      const logoutDialog = pos.getByRole("dialog", {
        name: "Cerrar sesión del negocio",
        exact: true,
      });
      await expect(logoutDialog).toBeVisible();
      await logoutDialog
        .getByRole("button", { name: "Cerrar sesión", exact: true })
        .click();
      await expect(
        pos.getByRole("heading", { name: "Iniciar sesión", exact: true }),
      ).toBeVisible();
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
        .toMatchObject({
          state: "ACTIVE",
          canOperate: true,
          businessSession: "SIGNED_OUT",
          account: null,
        });
      await expect(
        pos.evaluate(() => window.gastronomy.bootstrap()),
      ).rejects.toThrow();
      await app!.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().forEach((win) => win.destroy()),
      );
      await app!.close();
      app = undefined;
      pos = await launch();
      await expect(
        pos.getByRole("heading", { name: "Iniciar sesión", exact: true }),
      ).toBeVisible();
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
        .toMatchObject({
          state: "ACTIVE",
          canOperate: true,
          businessSession: "SIGNED_OUT",
          account: null,
        });
      await pos.getByLabel("Correo de la cuenta", { exact: true }).fill(email);
      await pos
        .getByLabel("Contraseña de la cuenta", { exact: true })
        .fill(password);
      await pos.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
        .toMatchObject({
          state: "ACTIVE",
          canOperate: true,
          trial: status.trial,
          account: { email },
        });
      await expect(
        pos.getByRole("heading", { name: "Escritorio / Resumen", exact: true }),
      ).toBeVisible();
      // Expire only the local fixture after the sale and restart checks. Keep
      // the signed trial internally consistent and never open the real CTA URL.
      const expiredEndsAt = Date.now() - 60_000;
      const expiredStartedAt = expiredEndsAt - 20 * 86_400_000;
      const expiredIso = new Date(expiredEndsAt).toISOString();
      const authorityDb = new DatabaseSync(join(profile, "authority.sqlite"));
      try {
        const licenseId = authorityDb
          .prepare("SELECT license_id FROM accounts WHERE email = ?")
          .get(email)?.license_id;
        if (typeof licenseId !== "string" || !licenseId) throw new Error("No se encontró la licencia de prueba.");
        authorityDb
          .prepare("UPDATE licenses SET paid_through = ?, revision = revision + 1 WHERE id = ?")
          .run(expiredIso, licenseId);
        authorityDb
          .prepare("UPDATE license_trials SET started_at = ?, ends_at = ? WHERE license_id = ?")
          .run(expiredStartedAt, expiredEndsAt, licenseId);
      } finally {
        authorityDb.close();
      }
      await pos.evaluate(() => window.gastronomy.refreshLicense());
      await pos.reload();
      await expect
        .poll(() => pos.evaluate(() => window.gastronomy.getLicenseStatus()))
        .toMatchObject({ state: "EXPIRED", canOperate: false });
      await expect(
        pos.getByText("Terminó tu prueba gratuita.", { exact: true }),
      ).toBeVisible();
      await expect(
        pos.getByRole("link", { name: "Contratar suscripción", exact: true }),
      ).toHaveAttribute("href", "https://deltanubeweb.com/gastronomia/#contacto");
      await expect(
        pos.evaluate(() =>
          window.gastronomy.ensureTable({ number: 89 }),
        ),
      ).rejects.toThrow();
      await pos.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
      await pos.getByRole("dialog", { name: "Cerrar sesión del negocio" })
        .getByRole("button", { name: "Cerrar sesión", exact: true }).click();
      await pos.getByLabel("Correo de la cuenta", { exact: true }).fill(email);
      await pos.getByLabel("Contraseña de la cuenta", { exact: true }).fill(password);
      await pos.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
      await expect(pos.getByRole("link", { name: "Contratar suscripción" })).toBeVisible();
      expect(await pos.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({
        businessSession: "SIGNED_IN", state: "EXPIRED", canOperate: false,
        trial: { endsAt: expiredIso },
      });
      expect(await pos.evaluate((cashSessionId) => window.gastronomy.getCashSessionReport({ cashSessionId }), openCashSession.id))
        .toMatchObject({ session: { status: "CLOSED", differenceMinor: 0 } });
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
