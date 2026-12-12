import {
  expect,
  test,
  _electron,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const business = "Café Horizonte QA";
const prefix = "gastronomy-local-pilot-offline-";
let profile = "";
let app: ElectronApplication | undefined;
let page: Page | undefined;
let authority: { server: any; close: () => void } | undefined;
let createLicenseServer: (options: any) => { server: any; close: () => void };
let port = 0;
let keys: ReturnType<typeof generateKeyPairSync>;
let adminToken = "";
const authorityDb = () => join(profile, "qa-authority.sqlite");
const startAuthority = async () => {
  authority = createLicenseServer({
    dbPath: authorityDb(),
    adminToken,
    privateKey: keys.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString(),
  });
  await new Promise<void>((resolveListen, reject) => {
    authority!.server.once("error", reject);
    authority!.server.listen(port || 0, "127.0.0.1", resolveListen);
  });
  port = (authority.server.address() as { port: number }).port;
};
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key, value]) => !/^GASTRONOMY_/i.test(key) && value !== undefined,
  ),
) as Record<string, string>;

test.setTimeout(120_000);

test("licencia local permite vender, reiniciar sin servicio y reconectar", async ({}, info) => {
  profile = await mkdtemp(join(tmpdir(), prefix));
  try {
    ({ createLicenseServer } = await import(
      pathToFileURL(
        resolve(process.cwd(), "apps/licensing-service/dist/server.js"),
      ).href
    ));
    keys = generateKeyPairSync("ed25519");
    adminToken = randomBytes(32).toString("hex");
    await startAuthority();
    const origin = `http://127.0.0.1:${port}`;
    const post = async (path: string, body: unknown) => {
      const response = await fetch(origin + path, {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      expect(response.ok).toBe(true);
      return response.json() as Promise<any>;
    };
    const { license } = await post("/admin/licenses", {
      businessName: business,
      paidThrough: new Date(Date.now() + 7 * 86_400_000).toISOString(),
    });
    const account = {
      email: "offline.qa@example.test",
      password: randomBytes(18).toString("hex"),
    };
    await post("/admin/accounts", { ...account, licenseId: license.id });
    await writeFile(
      join(profile, "local-license-config.json"),
      JSON.stringify({
        serverUrl: origin,
        publicKey: keys.publicKey
          .export({ type: "spki", format: "pem" })
          .toString(),
      }),
    );
    const launch = async () => {
      app = await _electron.launch({
        cwd: process.cwd(),
        args: [
          "apps/desktop-shell",
          "--disable-background-networking",
          `--user-data-dir=${profile}`,
        ],
        env: {
          ...env,
          GASTRONOMY_E2E_BACKGROUND: "1",
          GASTRONOMY_LOCAL_PILOT: "1",
          GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
          GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
        },
      });
      page = await app.firstWindow();
      expect(
        resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
      ).toBe(resolve(profile));
      await page.waitForFunction(
        () => typeof window.gastronomy?.getLicenseStatus === "function",
      );
    };
    await launch();
    expect(
      await page!.evaluate(
        (input) => window.gastronomy.signInLicenseAccount(input),
        account,
      ),
    ).toMatchObject({ state: "ACTIVE", canOperate: true });
    expect(
      (await page!.evaluate(() => window.gastronomy.getLicenseStatus())).account
        ?.email,
    ).toBe(account.email);
    await page!.evaluate(() =>
      window.gastronomy.setInitialAdminPin({
        currentPin: "1234",
        newPin: "748259",
      }),
    );
    const state = await page!.evaluate(async () => {
      const api = window.gastronomy;
      const { settings } = await api.bootstrap();
      await api.saveSettings({
        ...settings,
        businessName: "Café Horizonte QA",
      });
      const category = await api.createCategory({ name: "QA Offline" });
      const product = await api.createProduct({
        categoryId: category.id,
        name: "Café de prueba",
        code: "HORIZONTE-QA",
        prices: (["SALON", "TAKEAWAY", "DELIVERY"] as const).map(
          (priceListCode) => ({ priceListCode, amountMinor: 250_000 }),
        ),
      });
      const cash = await api.openCashSession({ openingAmountMinor: 500_000 });
      const order = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Cliente local QA",
        customerPhone: "1100000000",
      });
      await api.addOrderItem({ orderId: order.id, productId: product.id });
      await api.confirmOrder({ orderId: order.id });
      return { productId: product.id, orderId: order.id, cashId: cash.id };
    });
    await app!.close();
    app = undefined;
    page = undefined;
    authority!.close();
    authority = undefined;
    await launch();
    await page!.context().setOffline(true);
    expect(await page!.evaluate(() => navigator.onLine)).toBe(false);
    expect(
      await page!.evaluate(() => window.gastronomy.refreshLicense()),
    ).toMatchObject({
      state: "ACTIVE",
      canOperate: true,
      verificationFailed: true,
    });
    const result = await page!.evaluate(async (s) => {
      const api = window.gastronomy;
      await api.completeOrder({
        orderId: s.orderId,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "CASH", amountMinor: 250_000 }],
      });
      const local = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Pedido sin conexión QA",
        customerPhone: "1100000001",
      });
      await api.addOrderItem({
        orderId: local.id,
        productId: s.productId,
        quantity: 2,
      });
      await api.confirmOrder({ orderId: local.id });
      await api.completeOrder({
        orderId: local.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "CASH", amountMinor: 500_000 }],
      });
      const closed = await api.closeCashSession({
        countedAmountMinor: 1_250_000,
        closingFloatAmountMinor: 500_000,
      });
      const order = await api.getOrder({ orderId: s.orderId });
      return { closed, payments: order.payments.length, localId: local.id };
    }, state);
    expect(result.closed).toMatchObject({
      status: "CLOSED",
      salesTotalMinor: 750_000,
      expectedAmountMinor: 1_250_000,
      differenceMinor: 0,
    });
    expect(result.payments).toBe(1);
    await app!.close();
    app = undefined;
    await launch();
    await page!.context().setOffline(true);
    expect(
      await page!.evaluate(() => window.gastronomy.refreshLicense()),
    ).toMatchObject({ canOperate: true, verificationFailed: true });
    const afterRestart = await page!.evaluate(
      async (s) => {
        const api = window.gastronomy;
        const order = await api.getOrder({ orderId: s.orderId });
        const fresh = await api.getOrder({ orderId: s.localId });
        const report = await api.getCashSessionReport({
          cashSessionId: s.cashId,
        });
        return {
          order,
          fresh,
          sales: report.totals.salesMinor,
          orders: report.totals.orderCount,
          difference: report.session.differenceMinor,
        };
      },
      { ...state, localId: result.localId },
    );
    expect(afterRestart.order.payments).toHaveLength(1);
    expect(afterRestart.fresh.payments).toHaveLength(1);
    expect(afterRestart.sales).toBe(750_000);
    expect(afterRestart.orders).toBe(2);
    expect(afterRestart.difference).toBe(0);
    // Reconnect only to the disposable loopback license authority.
    await startAuthority();
    await page!.context().setOffline(false);
    expect(await page!.evaluate(() => navigator.onLine)).toBe(true);
    expect(
      await page!.evaluate(() => window.gastronomy.refreshLicense()),
    ).toMatchObject({
      state: "ACTIVE",
      canOperate: true,
      verificationFailed: false,
    });
    const reconnected = await page!.evaluate(
      (cashSessionId) =>
        window.gastronomy.getCashSessionReport({ cashSessionId }),
      state.cashId,
    );
    expect(reconnected.totals).toMatchObject({
      salesMinor: 750_000,
      orderCount: 2,
    });
    await writeFile(
      info.outputPath("offline-result.json"),
      JSON.stringify(
        {
          business,
          offline: true,
          licenseAuthorized: true,
          orders: 2,
          salesMinor: reconnected.totals.salesMinor,
          cashDifferenceMinor: reconnected.session.differenceMinor,
          newOrderWhileOffline: true,
          offlineRestarts: 2,
          reconnectNetworkRestored: true,
        },
        null,
        2,
      ),
    );
  } finally {
    if (app) await app.close().catch(() => undefined);
    authority?.close();
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith(prefix)
    )
      throw Error("Perfil inesperado");
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
