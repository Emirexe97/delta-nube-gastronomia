import { test, expect, type ElectronApplication } from "@playwright/test";
import { launchConfiguredPos } from "./pos-fixture";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Pilot tests are opt-in and never use the developer's normal Electron profile.
test.use({ trace: "off" });

type PilotConfig = {
  origin: string;
  marker: string;
  storeId: string;
  installationId: string;
  receiveToken: string;
  buyerToken: string;
};

function validConfig(value: unknown): value is PilotConfig {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  if (
    !["origin", "marker", "storeId", "installationId", "receiveToken", "buyerToken"].every(
      (key) => typeof row[key] === "string" && (row[key] as string).length > 0,
    )
  )
    return false;
  const origin = row.origin as string;
  try {
    const url = new URL(origin);
    const hosted =
      url.protocol === "https:" &&
      /^[a-z0-9-]+\.hostingersite\.com$/i.test(url.hostname) &&
      url.port === "" &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash;
    const local =
      url.protocol === "http:" &&
      url.hostname === "127.0.0.1" &&
      Boolean(url.port) &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash;
    return (hosted || local) && url.origin === origin;
  } catch {
    return false;
  }
}

test("piloto temporal: compra delivery desde comercio aislado y confirma en POS", async ({
  page: shopPage,
}) => {
  test.skip(
    !process.env.DNG_STORE_PILOT_FILE,
    "Definir DNG_STORE_PILOT_FILE para habilitar el piloto explícitamente.",
  );

  test.setTimeout(165_000);
  const configPath = process.env.DNG_STORE_PILOT_FILE!;
  const parsed: unknown = JSON.parse(await readFile(configPath, "utf8"));
  if (!validConfig(parsed)) {
    throw new Error(
      "El archivo DNG_STORE_PILOT_FILE debe contener credenciales válidas y un origin permitido (sin imprimir sus valores).",
    );
  }
  const { origin, storeId, installationId, receiveToken, buyerToken } = parsed;
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-store-pilot-"));
  let app: ElectronApplication | undefined;
  try {
    const health = await shopPage.request.get(origin + "/health", { maxRedirects: 0 });
    expect(health.status()).toBe(200);
    expect((await health.json()).marker).toBe(parsed.marker);
    expect((await shopPage.request.get(origin + "/api/catalog")).status()).toBe(403);
    const access = await shopPage.request.post(`${origin}/pilot-access`, {
      maxRedirects: 0,
      data: { token: buyerToken },
      headers: { "content-type": "application/json" },
    });
    expect(access.status()).toBe(204);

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
        GASTRONOMY_LOCAL_PILOT: "0",
        GASTRONOMY_WEB_PROVISION_URL: origin,
        GASTRONOMY_WAITER_PROVISION_URL: origin,
        GASTRONOMY_WEB_ORDERS_URL: origin,
        GASTRONOMY_WEB_ORDERS_STORE_ID: storeId,
        GASTRONOMY_WEB_ORDERS_TOKEN: receiveToken,
      },
    });
    const pos = await app.firstWindow();
    // Keep the real queue/bridge; simulate only the physical printer driver.
    await app.evaluate(({ app: electronApp, BrowserWindow }) => {
      const install = (win: Electron.BrowserWindow) => {
        win.webContents.getPrintersAsync = async () => [{ name: "Piloto", isDefault: true }] as any;
        win.webContents.print = (_options, callback) => callback?.(true, "");
      };
      BrowserWindow.getAllWindows().forEach(install);
      electronApp.on("browser-window-created", (_event, win) => install(win));
    });

    const ids = await pos.evaluate(async () => {
      const api = window.gastronomy;
      const { settings } = await api.bootstrap();
      await api.saveSettings({
        ...settings,
        stockEnabled: true,
        printing: {
          ...settings.printing,
          kitchen: {
            ...settings.printing.kitchen,
            mode: "SYSTEM_DIRECT",
            deviceName: "Piloto",
          },
        },
      });
      const mealCategory = await api.createCategory({ name: "Piloto — Pizzas", stockControlEnabled: true });
      const drinkCategory = await api.createCategory({
        name: "Piloto — Bebidas",
        stockControlEnabled: false,
      });
      const pizza = await api.createProduct({
        categoryId: mealCategory.id,
        name: "Pizza piloto",
        stockMinor: 2000,
        prices: [
          { priceListCode: "TAKEAWAY", amountMinor: 150000 },
          { priceListCode: "DELIVERY", amountMinor: 150000 },
          { priceListCode: "SALON", amountMinor: 150000 },
        ],
      });
      const drink = await api.createProduct({
        categoryId: drinkCategory.id,
        name: "Bebida piloto",
        prices: [
          { priceListCode: "TAKEAWAY", amountMinor: 50000 },
          { priceListCode: "DELIVERY", amountMinor: 50000 },
          { priceListCode: "SALON", amountMinor: 50000 },
        ],
      });
      await api.saveWebStorePolicy({
        paused: false,
        pauseOffline: false,
        weeklyHours: [],
        upsells: [{ category: mealCategory.name, productRefs: [drink.id] }],
        delivery: {
          latitude: -34.6037,
          longitude: -58.3816,
          radiusMeters: 5000,
          includedMeters: 1000,
          baseFeeMinor: 150000,
          perKmMinor: 50000,
          minimumMinor: 0,
          freeFromMinor: null,
        },
      });
      return { pizzaId: pizza.id, drinkId: drink.id };
    });

    await pos.reload();
    await pos.getByRole("link", { name: "Productos", exact: true }).click();
    for (const name of ["Pizza piloto", "Bebida piloto"]) {
      const publish = pos.getByRole("button", { name: `Mostrar ${name} en la web`, exact: true });
      await expect(publish).toHaveCount(1);
      await publish.click();
    }

    const availability = async () => {
      const response = await shopPage.request.get(origin + "/api/catalog");
      expect(response.status()).toBe(200);
      const { snapshot } = await response.json();
      const byId = (id: string) => snapshot.products.find((p: { productRef: string }) => p.productRef === id);
      const pizza = byId(ids.pizzaId);
      return [pizza ? pizza.availableQuantity : null, Boolean(byId(ids.drinkId))];
    };
    const wait = { timeout: 32000, intervals: [500, 1000, 2000] };
    await expect.poll(availability, wait).toEqual([2, true]);
    const adjust = (quantity: number) =>
      pos.evaluate(
        async ({ productId, quantity }) => {
          await window.gastronomy.adjustStock({
            productId,
            newStockMinor: quantity * 1000,
            reason: "Ajuste de inventario piloto",
            authorizerPin: "748259",
          });
        },
        { productId: ids.pizzaId, quantity },
      );
    await adjust(0);
    await expect.poll(availability, wait).toEqual([null, true]);
    await adjust(2);
    await expect.poll(availability, wait).toEqual([2, true]);
    await shopPage.context().grantPermissions(["geolocation"], { origin });
    await shopPage.context().setGeolocation({ latitude: -34.615, longitude: -58.3816 });

    await shopPage.setViewportSize({ width: 390, height: 844 });
    await shopPage.goto(origin);
    await expect(shopPage.getByRole("button", { name: "Agregar Pizza piloto" })).toBeVisible();
    await shopPage.getByLabel("¿Cómo lo recibís?").selectOption("DELIVERY");
    await shopPage.getByRole("button", { name: "Agregar Pizza piloto" }).click();
    await shopPage
      .locator("#suggestions")
      .getByRole("button", { name: /Bebida piloto/ })
      .click();
    await expect(shopPage.locator(".cart-title")).toHaveCount(2);
    await shopPage.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await shopPage.locator("#customerName").fill("Cliente Piloto");
    await shopPage.locator("#customerPhone").fill("1100000000");
    await shopPage.getByLabel("Dirección de entrega").fill("Domicilio de prueba 123");
    await shopPage.getByText("Ingresar coordenadas").click();
    const coords = shopPage.getByLabel("Latitud y longitud del punto de entrega");
    await coords.fill("0, 0");
    const send = shopPage.locator("#submit");
    await expect(shopPage.getByText(/Fuera del radio de/)).toBeVisible();
    await expect(send).toBeDisabled();
    await coords.fill("-34.6037, -58.3816");
    await expect(shopPage.locator("#checkoutTotal")).toContainText("3.500");
    await shopPage.getByRole("button", { name: "Usar mi ubicación" }).click();
    await expect(shopPage.locator("#checkoutTotal")).toContainText("4.000");
    await expect(send).toBeEnabled();
    await send.click();
    await expect(shopPage.locator("#success")).toContainText("No se realizó ningún cobro", {
      timeout: 15000,
    });
    await pos.evaluate(() => window.gastronomy.retryWebSync());

    await pos.reload();
    await pos.getByRole("link", { name: "Pedidos", exact: true }).click();
    await expect(pos.getByRole("tab", { name: /Pedidos web/ })).toContainText("1", { timeout: 25000 });
    await pos.getByRole("tab", { name: /Pedidos web/ }).click();
    await pos.getByRole("button", { name: /Cliente Piloto/ }).click();
    await pos.evaluate(() => window.gastronomy.openCashSession({ openingAmountMinor: 0 }));
    await pos.reload();
    await pos.getByRole("tab", { name: /Pedidos web/ }).click();
    await pos.getByRole("button", { name: /Cliente Piloto/ }).click();
    await pos.getByRole("button", { name: "Confirmar y crear pedido POS", exact: true }).click();
    await expect
      .poll(() => pos.evaluate(async () => (await window.gastronomy.bootstrap()).orders[0]?.printCount), wait)
      .toBe(1);
    const result = await pos.evaluate(async () => {
      const state = await window.gastronomy.bootstrap();
      return {
        count: state.orders.length,
        order: state.orders[0],
        entry: (await window.gastronomy.listWebOrders())[0],
      };
    });
    expect(result.entry?.status).toBe("CONFIRMED");
    expect(result.count).toBe(1);
    expect(result.entry?.original.submission.deliveryFeeMinor).toBe(200000);
    expect(result.order).toMatchObject({ totalMinor: 400000, paymentStatus: "UNPAID", payments: [] });
    expect(result.order?.items.map((item) => item.productId).sort()).toEqual(
      [ids.pizzaId, ids.drinkId].sort(),
    );
    await expect(shopPage.locator("#success")).toContainText("Pedido confirmado por el local", {
      timeout: 35000,
    });
    await expect(shopPage.locator("#success")).toContainText("4.000");
    await expect.poll(availability, wait).toEqual([1, true]);

    const catalog = await shopPage.request.get(origin + "/api/catalog");
    const tag = catalog.headers().etag;
    expect(tag).toBeTruthy();
    const revalidated = await shopPage.request.get(origin + "/api/catalog", {
      headers: { "if-none-match": tag! },
    });
    expect(revalidated.status()).toBe(304);
    expect(await revalidated.body()).toHaveLength(0);
  } finally {
    try {
      await app?.close();
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
    }
  }
});
