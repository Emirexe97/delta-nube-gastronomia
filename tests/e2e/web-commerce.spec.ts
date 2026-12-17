import { launchConfiguredPos } from "./pos-fixture";
import { test, expect, type ElectronApplication } from "@playwright/test";
import { randomBytes, createHash, randomUUID } from "node:crypto";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { createServer, type Server, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const token = () => randomBytes(32).toString("base64url");
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
async function listen(server: Server, port = 0) {
  await new Promise<void>((ok, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", () => {
      server.off("error", fail);
      ok();
    });
  });
  return (server.address() as AddressInfo).port;
}

test("la bandeja sin tienda o con error de lectura local no muestra un cero", async () => {
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-inbox-off-"));
  let app: ElectronApplication | undefined;
  try {
    app = await launchConfiguredPos({
      args: ["apps/desktop-shell", "--user-data-dir=" + profile],
      env: {
        ...process.env,
        GASTRONOMY_WEB_ORDERS_URL: "",
        GASTRONOMY_WEB_ORDERS_STORE_ID: "",
        GASTRONOMY_WEB_ORDERS_TOKEN: "",
      },
    });
    const pos = await app.firstWindow();
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    const tab = pos.getByRole("tab", { name: /Pedidos web/ });
    await expect(tab).toContainText("Sin configurar");
    await expect(tab.locator(".dispatch-inbox-count")).toHaveCount(0);
    await tab.click();
    await expect(pos.getByText("Esta caja no tiene una tienda web vinculada.")).toBeVisible();
    // Fail the local read in this disposable process, independently of HTTP.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler("gastronomy:getWebInboxSnapshot");
      ipcMain.handle("gastronomy:getWebInboxSnapshot", () => {
        throw new Error("Fallo de lectura simulado");
      });
    });
    await pos.getByRole("button", { name: "Actualizar solicitudes" }).click();
    await expect(tab).toContainText("Sin actualizar");
    await expect(tab.locator(".dispatch-inbox-count")).toHaveCount(0);
    await expect(pos.getByText("No se pudo leer la bandeja de esta caja.")).toBeVisible();
    await expect(pos.getByText("No hay solicitudes web.")).toHaveCount(0);
  } finally {
    await app?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
});

test("carta pública de un POS → edición en Pedidos → una comanda sin cobro", async ({
  page: shopPage,
}) => {
  test.setTimeout(120_000); // Includes two disconnects and a full background polling interval.
  const { createOrdersServer } =
    await import("../../apps/orders-service/dist/server.js");
  const { createStorefrontServer } =
    await import("../../apps/orders-service/dist/storefront.js");
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-web-commerce-"));
  const receive = token(),
    submit = token(),
    installationId = randomUUID();
  const orders = createOrdersServer({
    dbPath: join(profile, "remote.sqlite"),
    stores: [
      {
        id: "bonis",
        receiveInstallationId: installationId,
        receiveTokenHash: hash(receive),
        whatsappNumber: "5491111111111",
        sites: [{ id: "bonis-web", submitTokenHash: hash(submit) }],
      },
    ],
  });
  let app: ElectronApplication | undefined;
  let shop: ReturnType<typeof createStorefrontServer> | undefined;
  try {
    const ordersPort = await listen(orders.server);
    const ordersUrl = "http://127.0.0.1:" + ordersPort;
    const disconnectOrders = () => new Promise<void>((resolve) => {
      orders.server.close(() => resolve());
      orders.server.closeAllConnections();
    });
    const socket = createServer();
    const port = await listen(socket);
    await new Promise<void>((ok) => socket.close(() => ok()));
    const origin = "http://127.0.0.1:" + port;
    shop = createStorefrontServer({
      ordersUrl,
      submitToken: submit,
      storeId: "bonis",
      siteId: "bonis-web",
      origin,
      rateLimit: 200,
    });
    await listen(shop.server, port);
    await writeFile(
      join(profile, "license-state.json"),
      JSON.stringify({
        schema: 1,
        installationId,
        token: null,
        lastTrustedTime: 0,
        maxSeenWallClock: Date.now(),
        lastVerifiedAt: null,
        revision: 0,
      }),
    );
    app = await launchConfiguredPos({
      args: ["apps/desktop-shell", "--user-data-dir=" + profile],
      env: {
        ...process.env,
        GASTRONOMY_WEB_ORDERS_URL: ordersUrl,
        GASTRONOMY_WEB_ORDERS_STORE_ID: "bonis",
        GASTRONOMY_WEB_ORDERS_TOKEN: receive,
      },
    });
    const pos = await app.firstWindow();
    // Only the physical printer driver is mocked. The real print queue and
    // renderer/main bridge remain in use and must record exactly one print.
    await app.evaluate(({ app: ea, BrowserWindow }) => {
      const install = (win: Electron.BrowserWindow) => {
        win.webContents.getPrintersAsync = async () =>
          [{ name: "Piloto", isDefault: true }] as any;
        win.webContents.print = (_options, callback) => {
          callback?.(true, "");
        };
      };
      BrowserWindow.getAllWindows().forEach(install);
      ea.on("browser-window-created", (_event, win) => install(win));
    });
    const id = await pos.evaluate(async () => {
      const api = window.gastronomy,
        data = await api.bootstrap();
      await api.saveSettings({
        ...data.settings,
        printing: {
          ...data.settings.printing,
          kitchen: {
            ...data.settings.printing.kitchen,
            mode: "SYSTEM_DIRECT",
            deviceName: "Piloto",
          },
        },
      });
      const p = await api.createProduct({
        categoryId: data.categories[0]!.id,
        name: "Pizza piloto",
        prices: [
          { priceListCode: "TAKEAWAY", amountMinor: 120000 },
          { priceListCode: "DELIVERY", amountMinor: 120000 },
          { priceListCode: "SALON", amountMinor: 90000 },
        ],
      });
      return p.id;
    });
    await pos.reload();
    await pos.getByRole("link", { name: "Productos", exact: true }).click();
    await pos
      .getByRole("button", {
        name: "Mostrar Pizza piloto en la web",
        exact: true,
      })
      .click();
    const published = async () => {
      const response = await fetch(ordersUrl + "/v1/web-catalog", {
        headers: { authorization: "Bearer " + submit },
      });
      return response.ok ? (await response.json()).snapshot.products : [];
    };
    await expect
      .poll(
        async () =>
          (await published()).find((p: any) => p.productRef === id)
            ?.takeawayPriceMinor,
        { timeout: 25000 },
      )
      .toBe(120000);
    await pos.evaluate(() => window.gastronomy.retryWebSync());
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    const webTab = pos.getByRole("tab", { name: /Pedidos web/ });
    const count = webTab.locator(".dispatch-inbox-count");
    const refresh = pos.getByRole("button", { name: /Actualizar solicitudes/i });
    await expect(count).toHaveText("0");
    await expect(webTab).toContainText(/Al día · \d\d:\d\d:\d\d/);
    await disconnectOrders();
    const checked = await pos.evaluate(async () =>
      (await window.gastronomy.getWebInboxSnapshot({ includeEntries: false }))?.reception.lastCheckedAt,
    );
    // SQLite still answers successfully. The background check alone must warn the
    // cashier on the local tab, without navigation or a manual refresh.
    await expect(webTab).toContainText("Sin actualizar desde", { timeout: 35_000 });
    await expect(webTab).toContainText(new Date(checked!).toLocaleTimeString("es-AR", {
      timeZone: "America/Argentina/Buenos_Aires", hourCycle: "h23",
    }));
    await expect(count).toHaveCount(0);
    await webTab.click();
    await expect(pos.getByText("Podría haber pedidos nuevos sin recibir.")).toBeVisible();
    await expect(pos.getByText("No hay solicitudes web.")).toHaveCount(0);
    await pos.screenshot({ path: test.info().outputPath("bandeja-sin-conexion.png") });
    await listen(orders.server, ordersPort);
    await refresh.click();
    await expect(count).toHaveText("0");
    await expect(pos.getByText("No hay solicitudes web.")).toBeVisible();
    await expect(webTab).toContainText("Al día");
    await pos.screenshot({ path: test.info().outputPath("bandeja-recuperada.png") });
    await shopPage.goto(origin);
    await shopPage
      .getByRole("button", { name: /Agregar/ })
      .first()
      .click();
    await shopPage.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await shopPage
      .getByLabel(/Nombre/i)
      .first()
      .fill("Cliente de la web");
    await shopPage.getByLabel(/Teléfono/i).fill("1123456789");
    // The browser has the old price in its cart. A POS change publishes
    // automatically, but it cannot silently re-price an already open cart.
    await pos.evaluate(
      (id) =>
        window.gastronomy.bulkUpdateProducts({
          productIds: [id],
          priceAdjustment: {
            mode: "FIXED",
            value: 30000,
            priceListCodes: ["TAKEAWAY", "DELIVERY"],
          },
          reason: "Revisar precios de la carta piloto",
          authorizerPin: "748259",
        }),
      id,
    );
    await expect
      .poll(
        async () =>
          (await published()).find((p: any) => p.productRef === id)
            ?.takeawayPriceMinor,
        { timeout: 25000 },
      )
      .toBe(150000);
    await shopPage.getByRole("button", { name: /Enviar solicitud/ }).click();
    await expect(
      shopPage.getByRole("button", { name: /Aceptar.*(cambios|precios)/i }),
    ).toBeVisible();
    await expect(
      shopPage.getByRole("button", { name: /Enviar solicitud/ }),
    ).toBeDisabled();
    await shopPage
      .getByRole("button", { name: /Aceptar.*(cambios|precios)/i })
      .click();
    await shopPage.getByRole("button", { name: /Enviar solicitud/ }).click();
    await expect(shopPage.getByText(/WEB-[a-f0-9]/i).first()).toBeVisible();
    await pos.evaluate(() => window.gastronomy.retryWebSync());
    // Change only the POS price after submission: the customer's accepted quote stays immutable.
    await pos.evaluate(
      (productId) =>
        window.gastronomy.bulkUpdateProducts({
          productIds: [productId],
          priceAdjustment: {
            mode: "FIXED",
            value: -15000,
            priceListCodes: ["TAKEAWAY"],
          },
          reason: "Verificar el precio vigente al revisar el pedido web",
          authorizerPin: "748259",
        }),
      id,
    );
    await pos.reload();
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    await expect(count).toHaveText("1", { timeout: 20000 });
    const summary = await pos.evaluate(() => window.gastronomy.getWebInboxSnapshot({ includeEntries: false }));
    expect(summary?.pendingCount).toBe(1);
    expect(summary).not.toHaveProperty("entries");
    expect(summary).not.toHaveProperty("pending");
    const center = pos.getByRole("region", { name: "Centro de pendientes" });
    await center.getByRole("button", { name: /Pendientes/ }).click();
    await expect(center.getByText("Caja cerrada · podés revisar")).toBeVisible();
    await expect(center).not.toContainText("Cliente de la web");
    await pos.screenshot({ path: test.info().outputPath("centro-web.png"), animations: "disabled" });
    await center.getByRole("button", { name: /Revisar solicitud · Solicitud WEB-/i }).click();
    await expect(pos.getByRole("button", { name: /Cliente de la web/ })).toHaveAttribute("aria-pressed", "true");
    const comparison = pos.getByRole("region", { name: "Control de importes" });
    const metric = (label: string) =>
      comparison
        .locator(".wb-metric")
        .filter({ has: pos.getByText(label, { exact: true }) })
        .locator("strong");
    await expect(metric("Original web")).toHaveText(/^[\s$]*1\.500$/);
    await expect(metric("Total con precios POS")).toHaveText(/^[\s$]*1\.350$/);
    await expect(metric("Diferencia con la web")).toHaveText(/^−\s*\$\s*150$/);
    await pos.getByLabel("Cantidad artículo 1").fill("2");
    await pos.getByLabel("Nota artículo 1").fill("Sin aceitunas");
    await disconnectOrders();
    await refresh.click();
    await expect(webTab).toContainText("Sin actualizar desde");
    await expect(count).toHaveText("1");
    await expect(pos.getByText("1 solicitud en esta caja · 1 pendiente")).toBeVisible();
    await expect(pos.getByLabel("Nota artículo 1")).toHaveValue("Sin aceitunas");
    await listen(orders.server, ordersPort);
    await refresh.click();
    await expect(webTab).toContainText("Al día");
    await expect(pos.getByLabel("Cantidad artículo 1")).toHaveValue("2");
    // Con la caja cerrada el pedido se puede editar y guardar, pero no
    // confirmar ni crear una comanda.
    const confirmButton = pos.getByRole("button", {
      name: "Confirmar y crear pedido POS",
      exact: true,
    });
    await expect(confirmButton).toBeDisabled();
    await pos.getByRole("button", { name: /Guardar borrador/ }).click();
    await expect
      .poll(() =>
        pos.evaluate(
          async () =>
            (await window.gastronomy.listWebOrders())[0]?.draft.items[0]
              ?.quantity,
        ),
      )
      .toBe(2);
    // Even a direct request through the real desktop bridge must fail when cash is closed.
    await expect(
      pos.evaluate(async () => {
        const [entry] = await window.gastronomy.listWebOrders();
        return window.gastronomy.confirmWebOrder({
          id: entry!.original.id,
          revision: entry!.revision,
          expectedTotalMinor: 270000,
        });
      }),
    ).rejects.toThrow(/caja/i);
    expect(
      await pos.evaluate(
        async () => (await window.gastronomy.bootstrap()).orders.length,
      ),
    ).toBe(0);
    await pos.reload();
    await pos.getByRole("tab", { name: /Pedidos web/ }).click();
    await pos.getByRole("button", { name: /Cliente de la web/ }).click();
    await expect(pos.getByLabel("Cantidad artículo 1")).toHaveValue("2");
    await expect(pos.getByLabel("Nota artículo 1")).toHaveValue(
      "Sin aceitunas",
    );
    const original = pos.locator("details.wb-original");
    await original.getByText("Ver original", { exact: true }).click();
    await expect(original).toContainText(/1 × Pizza piloto/);
    await expect(original).toContainText(/Total cotizado:\s*\$\s*1\.500/);
    await original.getByText("Ver original", { exact: true }).click();
    await expect(metric("Original web")).toHaveText(/^[\s$]*1\.500$/);
    await expect(metric("Total con precios POS")).toHaveText(/^[\s$]*2\.700$/);
    await expect(metric("Diferencia con la web")).toHaveText(
      /^\+\s*\$\s*1\.200$/,
    );
    await pos.evaluate(() =>
      window.gastronomy.openCashSession({ openingAmountMinor: 0 }),
    );
    await pos.reload();
    await pos.getByRole("tab", { name: /Pedidos web/ }).click();
    await pos.getByRole("button", { name: /Cliente de la web/ }).click();
    await expect(confirmButton).toBeEnabled();
    await confirmButton.click();
    await expect
      .poll(
        () =>
          pos.evaluate(
            async () =>
              (await window.gastronomy.bootstrap()).orders[0]?.printCount,
          ),
        { timeout: 20000 },
      )
      .toBe(1);
    const result = await pos.evaluate(async () => {
      const api = window.gastronomy,
        [entry] = await api.listWebOrders();
      const again = await api.confirmWebOrder({
        id: entry!.original.id,
        revision: 1,
        expectedTotalMinor: 270000,
      });
      return {
        entry,
        again: again.created,
        orders: (await api.bootstrap()).orders,
      };
    });
    expect(result.entry?.original.submission.items[0]?.quantity).toBe(1);
    expect(result.entry?.status).toBe("CONFIRMED");
    await expect(count).toHaveText("0");
    await pos.getByRole("tab", { name: "Pedidos del local" }).click();
    await expect(center).toContainText("Sin pendientes");
    expect(result.again).toBe(false);
    expect(result.orders).toHaveLength(1);
    expect(result.orders[0]).toMatchObject({
      totalMinor: 270000,
      paymentStatus: "UNPAID",
      payments: [],
      items: [
        expect.objectContaining({
          productId: id,
          quantity: 2,
          notes: "Sin aceitunas",
        }),
      ],
    });
    await pos.getByRole("link", { name: "Productos", exact: true }).click();
    await pos
      .getByRole("button", {
        name: "Ocultar Pizza piloto en la web",
        exact: true,
      })
      .click();
    await expect
      .poll(async () => (await published()).length, { timeout: 25000 })
      .toBe(0);
    await shopPage.reload();
    await expect(
      shopPage.getByRole("button", { name: "Agregar Pizza piloto" }),
    ).toHaveCount(0);
    expect(
      await pos.evaluate(
        async (id) =>
          (await window.gastronomy.bootstrap()).products.find(
            (p) => p.id === id,
          )?.active,
        id,
      ),
    ).toBe(true);
  } finally {
    await app?.close();
    await shop?.close();
    await orders.close();
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 150,
    });
  }
});
