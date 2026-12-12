import { expect, test, type ElectronApplication } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import { launchConfiguredPos } from "./pos-fixture";

const profilePrefix = "gastronomy-stability-history-";
const businessName = "Café Horizonte QA";
const historicalDays = 183;
const ordersPerDay = 30;
const orderTotalMinor = 125_000;
const businessToday = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());

async function seedHistoricalActivity(
  app: ElectronApplication,
  profile: string,
) {
  const modulePath = createRequire(
    join(process.cwd(), "packages/database/package.json"),
  ).resolve("better-sqlite3-multiple-ciphers");
  return app.evaluate(
    ({ app }, input) => {
      const path = process.getBuiltinModule("path");
      if (
        app.isPackaged ||
        path.resolve(app.getPath("userData")) !== path.resolve(input.profile)
      )
        throw new Error("Wrong disposable profile");
      const req = process
        .getBuiltinModule("module")
        .createRequire(input.modulePath);
      const Database = req(input.modulePath);
      const db = new Database(path.join(input.profile, "gastronomy.sqlite"));
      try {
        const user = db
          .prepare(
            "SELECT id FROM users WHERE active=1 ORDER BY created_at LIMIT 1",
          )
          .get() as { id: string } | undefined;
        const product = db
          .prepare(
            "SELECT id,name FROM products WHERE active=1 ORDER BY sort_order LIMIT 1",
          )
          .get() as { id: string; name: string } | undefined;
        const method = db
          .prepare(
            "SELECT id,code,affects_cash FROM payment_methods WHERE active=1 AND code='CASH'",
          )
          .get() as
          { id: string; code: string; affects_cash: number } | undefined;
        if (!user || !product || !method)
          throw new Error(
            "El perfil QA no contiene usuario, producto y medio de pago iniciales.",
          );

        const putSession = db.prepare(`INSERT INTO cash_sessions
      (id,number,business_date,opened_at,closed_at,opened_by_user_id,closed_by_user_id,opening_amount_minor,
       expected_amount_minor,counted_amount_minor,difference_minor,status,note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'CLOSED','Histórico sintético QA')`);
        const putOrder = db.prepare(`INSERT INTO orders
      (id,number,type,operational_status,payment_status,cash_session_created_id,cash_session_paid_id,
       customer_name_snapshot,customer_phone_snapshot,subtotal_minor,discount_minor,total_minor,paid_minor,
       version,created_at,updated_at,confirmed_at,shift_number)
      VALUES (?,?,'TAKEAWAY','DELIVERED','PAID',?,?,?,?,?,0,?,?,1,?,?,?,?)`);
        const putItem = db.prepare(`INSERT INTO order_items
      (id,order_id,product_id,product_name_snapshot,quantity,unit_price_minor_snapshot,discount_minor_snapshot,sort_order,created_at,updated_at)
      VALUES (?,?,?, ?,1,?,0,0,?,?)`);
        const putPayment = db.prepare(`INSERT INTO payments
      (id,order_id,cash_session_id,payment_method_id,amount_minor,received_minor,created_by_user_id,created_at)
      VALUES (?,?,?,?,?,?,?,?)`);
        const putMovement = db.prepare(`INSERT INTO cash_movements
      (id,cash_session_id,type,amount_minor,affects_cash,payment_method_id,order_id,user_id,reason,created_at)
      VALUES (?,?,'SALE',?, ?,?,?,?,'Venta histórica sintética QA',?)`);
        const transaction = db.transaction(() => {
          const today = new Date(input.businessToday + "T00:00:00Z");
          let seq = 1;
          for (let dayIndex = input.historicalDays; dayIndex >= 1; dayIndex--) {
            const date = new Date(today);
            date.setUTCDate(today.getUTCDate() - dayIndex);
            const businessDate = date.toISOString().slice(0, 10);
            const sessionId = `qa-history-session-${dayIndex}`;
            const daySales = input.ordersPerDay * input.orderTotalMinor;
            const openedAt = `${businessDate}T09:00:00.000Z`;
            const closedAt = `${businessDate}T23:00:00.000Z`;
            putSession.run(
              sessionId,
              input.historicalDays - dayIndex + 1,
              businessDate,
              openedAt,
              closedAt,
              user.id,
              user.id,
              100_000,
              100_000 + daySales,
              100_000 + daySales,
              0,
            );
            for (let i = 0; i < input.ordersPerDay; i++, seq++) {
              const orderId = `qa-history-order-${seq}`;
              const time = new Date(date);
              time.setUTCHours(10, i * 20, 0, 0);
              const timestamp = time.toISOString();
              putOrder.run(
                orderId,
                seq,
                sessionId,
                sessionId,
                `Cliente QA ${seq}`,
                `110000${String(seq).padStart(6, "0")}`,
                input.orderTotalMinor,
                input.orderTotalMinor,
                input.orderTotalMinor,
                timestamp,
                timestamp,
                timestamp,
                i + 1,
              );
              putItem.run(
                `qa-history-item-${seq}`,
                orderId,
                product.id,
                product.name,
                input.orderTotalMinor,
                timestamp,
                timestamp,
              );
              putPayment.run(
                `qa-history-payment-${seq}`,
                orderId,
                sessionId,
                method.id,
                input.orderTotalMinor,
                input.orderTotalMinor,
                user.id,
                timestamp,
              );
              putMovement.run(
                `qa-history-sale-${seq}`,
                sessionId,
                input.orderTotalMinor,
                method.affects_cash,
                method.id,
                orderId,
                user.id,
                timestamp,
              );
            }
          }
          db.prepare(
            "INSERT INTO sequences(name,value) VALUES('cash_session',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
          ).run(input.historicalDays);
          db.prepare(
            "INSERT INTO sequences(name,value) VALUES('order',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
          ).run(input.historicalDays * input.ordersPerDay);
        });
        transaction();
        if (
          db.pragma("foreign_key_check").length ||
          db.pragma("integrity_check", { simple: true }) !== "ok"
        )
          throw Error("Histórico inconsistente");
        return {
          days: input.historicalDays,
          orders: input.historicalDays * input.ordersPerDay,
          salesMinor:
            input.historicalDays * input.ordersPerDay * input.orderTotalMinor,
        };
      } finally {
        db.close();
      }
    },
    {
      profile,
      modulePath,
      historicalDays,
      ordersPerDay,
      orderTotalMinor,
      businessToday,
    },
  );
}

test("seis meses de historial: arranque, informe y venta actual del Café Horizonte QA", async ({}, info) => {
  test.setTimeout(240_000);
  const profile = await mkdtemp(join(tmpdir(), profilePrefix));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key, value]) => !/^GASTRONOMY_/i.test(key) && value !== undefined,
    ),
  ) as Record<string, string>;
  const launch = () =>
    launchConfiguredPos({
      args: [
        "apps/desktop-shell",
        "--user-data-dir=" + profile,
        "--disable-background-networking",
      ],
      env: {
        ...env,
        GASTRONOMY_E2E_BACKGROUND: "1",
        GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
        GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
      },
    });
  let app: ElectronApplication | undefined;
  const stop = async () => {
    if (!app) return;
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
    );
    await app.close();
    app = undefined;
  };
  try {
    app = await launch();
    const initial = await app.firstWindow();
    await initial.evaluate(async (name) => {
      const api = window.gastronomy;
      await api.saveSettings({
        ...(await api.bootstrap()).settings,
        businessName: name,
      });
    }, businessName);
    const seeded = await seedHistoricalActivity(app, profile);
    await stop();
    // Measure a fresh Electron process on an already populated profile.
    const started = performance.now();
    app = await launch();
    const page = await app.firstWindow();
    await expect(
      page.getByRole("link", { name: "Caja", exact: true }),
    ).toBeVisible();
    const startupMs = Math.round(performance.now() - started);
    const daysAgo = (n: number) =>
      new Date(Date.parse(businessToday + "T00:00:00Z") - n * 86_400_000)
        .toISOString()
        .slice(0, 10);
    const report = (dateFrom: string, dateTo: string) =>
      page.evaluate((filters) => window.gastronomy.getDetailedReport(filters), {
        dateFrom,
        dateTo,
      });
    const reportStart = performance.now();
    const history = await report(daysAgo(historicalDays), daysAgo(1));
    const reportMs = Math.round(performance.now() - reportStart);
    expect(history.orderCount).toBe(seeded.orders);
    expect(history.salesTotalMinor).toBe(seeded.salesMinor);
    expect(history.cash.sessions).toHaveLength(historicalDays);
    expect(history.cash.differencesMinor).toBe(0);
    const result = await page.evaluate(async () => {
      const api = window.gastronomy;
      const { settings } = await api.bootstrap();
      const opening = 100_000;
      const cash = await api.openCashSession({ openingAmountMinor: opening });
      const start = performance.now();
      const order = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Cliente de hoy QA",
        customerPhone: "1100000000",
      });
      await api.addOrderItem({
        orderId: order.id,
        productId: "starter-muzza-grande",
        quantity: 1,
      });
      await api.confirmOrder({ orderId: order.id });
      const paymentStart = performance.now();
      const paid = await api.completeOrder({
        orderId: order.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "CASH", amountMinor: 1500000 }],
      });
      const end = performance.now();
      const closed = await api.closeCashSession({
        countedAmountMinor: opening + 1500000,
        closingFloatAmountMinor: opening,
      });
      return {
        businessName: settings.businessName,
        operationMs: Math.round(end - start),
        paymentMs: Math.round(end - paymentStart),
        sale: paid.totalMinor,
        difference: closed.differenceMinor,
        orderNumber: order.number,
        shiftNumber: cash.number,
        date: cash.businessDate,
      };
    });
    expect(result).toMatchObject({
      businessName,
      sale: 1500000,
      difference: 0,
      // The customer-facing number restarts for each cash session.
      orderNumber: 1,
      shiftNumber: historicalDays + 1,
    });
    const today = await report(result.date, result.date);
    expect(today.orderCount).toBe(1);
    expect(today.salesTotalMinor).toBe(result.sale);
    const total = await report(daysAgo(historicalDays), result.date);
    expect(total.orderCount).toBe(seeded.orders + 1);
    expect(total.salesTotalMinor).toBe(seeded.salesMinor + result.sale);
    expect(total.cash.differencesMinor).toBe(0);
    await writeFile(
      info.outputPath("stability-history.json"),
      JSON.stringify(
        {
          businessName,
          currency: "ARS",
          syntheticHistory: seeded,
          measuredMs: {
            startup: startupMs,
            report: reportMs,
            todayOperation: result.operationMs,
            payment: result.paymentMs,
          },
          reconciliation: {
            historicalSalesMinor: history.salesTotalMinor,
            historicalOrders: history.orderCount,
            historicalCashSessions: history.cash.sessions.length,
            historicalCashDifferencesMinor: history.cash.differencesMinor,
            todaySalesMinor: today.salesTotalMinor,
            todayOrders: today.orderCount,
            allTimeThroughTodayMinor: total.salesTotalMinor,
            todayCloseDifferenceMinor: result.difference,
          },
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    await stop();
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith(profilePrefix)
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
