import { expect, test, type ElectronApplication, type Page, type TestInfo } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { CreateOrderInput, PayOrderInput } from "../../packages/contracts/src";
import { launchConfiguredPos } from "./pos-fixture";

const business = "Café Jacarandá · QA";
const prefix = "gastronomy-two-days-";

// Independent counts in pesos, never copied from the POS expected balance.
// 1: 10,000 + 6,000 + 5,000 - 1,500 + 12,000 remitted - 5,000 withdrawn.
// 2: 12,000 + 14,500 + 4,500 - 4,500 - 1,800 driver fee - 2,200 supplies.
const days = [
  {
    date: "2026-12-10",
    opening: 10_000,
    counted: 26_500,
    float: 12_000,
    sales: 41_500,
    refund: 1_500,
    fee: 1_500,
    cancelled: 3_200,
    methods: { CASH: 23_000, DEBIT: 10_000, CREDIT: 8_500 },
    channels: { DINE_IN: 24_500, DELIVERY: 13_500, TAKEAWAY: 3_500 },
  },
  {
    date: "2026-12-11",
    opening: 12_000,
    counted: 22_500,
    float: 10_000,
    sales: 58_200,
    refund: 4_500,
    fee: 1_800,
    cancelled: 3_900,
    methods: { CASH: 14_500, TRANSFER: 26_500, CREDIT: 10_000, DEBIT: 7_200 },
    channels: { DINE_IN: 32_700, DELIVERY: 18_300, TAKEAWAY: 7_200 },
  },
] as const;
type Day = (typeof days)[number];

async function setLocalTime(app: ElectronApplication, page: Page, iso: string) {
  // The repository opens shifts using new Date() in Electron's main process.
  // Move that process and its renderer only, keeping native timers running.
  const instant = Date.parse(iso);
  await app.evaluate((_, instant) => {
    const offset = instant - Date.now();
    globalThis.Date = new Proxy(Date, {
      construct: (target, args) => Reflect.construct(target, args.length ? args : [target.now() + offset]),
      get: (target, key) => (key === "now" ? () => target.now() + offset : Reflect.get(target, key)),
    });
  }, instant);
  await page.clock.setFixedTime(instant);
}

async function openDrawer(page: Page, day: Day) {
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: /Abrir caja/ }).click();
  const dialog = page.getByRole("dialog", { name: "Abrir caja" });
  await dialog.getByLabel("Cambio / fondo inicial").fill(String(day.opening));
  await dialog.getByRole("button", { name: "Abrir caja", exact: true }).click();
  await expect(dialog).toBeHidden();
  const session = await page.evaluate(async () => (await window.gastronomy.bootstrap()).cashSession);
  expect(session).toMatchObject({
    businessDate: day.date,
    openingAmountMinor: day.opening * 100,
    expectedAmountMinor: day.opening * 100,
    salesTotalMinor: 0,
  });
  return session!.id;
}

async function serve(page: Page, day: Day, first: boolean, driverId: string) {
  return page.evaluate(
    async ({ day, first, driverId }) => {
      const api = window.gastronomy;
      const authorizerPin = "748259";
      const data = await api.bootstrap();
      const productId = data.products.find((p) => p.active)!.id;
      const payment = (methodCode: string, pesos: number) => ({ methodCode, amountMinor: pesos * 100 });
      const dine = async (number: number, pesos: number) => {
        const table = await api.ensureTable({ number });
        return order(
          { type: "DINE_IN", tableId: table.id, waiterUserId: data.currentUser.id, diningGuests: 2 },
          pesos,
        );
      };
      async function order(input: CreateOrderInput, pesos: number) {
        const draft = await api.createOrder(input);
        const { items } = await api.addOrderItem({ orderId: draft.id, productId });
        if (items[0]!.unitPriceMinorSnapshot !== pesos * 100) {
          await api.updateOrderItemPrice({
            orderId: draft.id,
            itemId: items[0]!.id,
            unitPriceMinor: pesos * 100,
            authorizerPin,
          });
        }
        return api.confirmOrder({ orderId: draft.id });
      }
      const takeaway = (name: string, phone: string, pesos: number) =>
        order({ type: "TAKEAWAY", customerName: name, customerPhone: phone }, pesos);
      const complete = (orderId: string, payments: PayOrderInput["payments"]) =>
        api.completeOrder({ orderId, payments, finalStatus: "DELIVERED" });
      async function tryClose() {
        try {
          await api.closeCashSession({ countedAmountMinor: day.counted * 100 });
        } catch (error) {
          return String(error);
        }
        throw new Error("Se cerró con pendientes");
      }

      const a = await dine(1, first ? 16_000 : 14_500);
      const b = await dine(2, first ? 8_500 : 18_200);
      const blockedTables = await tryClose();
      for (const table of [a, b]) {
        await api.markOrderServed({ orderId: table.id, expectedServiceRevision: table.serviceRevision! });
      }
      await complete(
        a.id,
        first ? [payment("CASH", 6_000), payment("DEBIT", 10_000)] : [payment("CASH", 14_500)],
      );
      await complete(
        b.id,
        first ? [payment("CREDIT", 8_500)] : [payment("TRANSFER", 8_200), payment("CREDIT", 10_000)],
      );

      const cancelled = await takeaway("Retiro cancelado", "1155550101", day.cancelled);
      await api.cancelOrder({
        orderId: cancelled.id,
        reason: "El cliente desistió antes de retirar",
        authorizerPin,
      });
      const take = await takeaway("Retiro mostrador", "1155550102", first ? 5_000 : 7_200);
      const paid = await complete(take.id, first ? [payment("CASH", 5_000)] : [payment("DEBIT", 7_200)]);
      const returned = first
        ? paid
        : await complete((await takeaway("Devolución completa", "1155550103", 4_500)).id, [
            payment("CASH", 4_500),
          ]);
      await api.refundPayment({
        orderId: returned.id,
        paymentId: returned.payments[0]!.id,
        amountMinor: day.refund * 100,
        reason: first ? "Faltó una porción" : "Devolución del pedido completo",
        authorizerPin,
      });

      const delivery = await order(
        {
          type: "DELIVERY",
          customerName: "Cliente de prueba",
          customerPhone: "1155550104",
          deliveryAddress: "Calle de prueba 123",
          deliveryFeeMinor: day.fee * 100,
          driverUserId: driverId,
        },
        first ? 12_000 : 16_500,
      );
      await api.updateOrderStatus({ orderId: delivery.id, status: "READY" });
      await api.updateOrderStatus({ orderId: delivery.id, status: "OUT_FOR_DELIVERY" });
      await api.completeOrder({
        orderId: delivery.id,
        finalStatus: "DELIVERED",
        collectedByDriver: first,
        payments: first ? [payment("CASH", 13_500)] : [payment("TRANSFER", 18_300)],
      });
      const pending = (await api.bootstrap()).deliveryLedger.find((row) => row.orderId === delivery.id)!;
      const blockedDelivery = await tryClose();
      await api.settleDelivery({
        ledgerIds: [pending.id],
        paymentMethodCode: "CASH",
        authorizerPin,
        reason: first ? "Rendición descontando el envío" : "Pago del envío al repartidor",
      });
      await api.registerCashMovement({
        type: first ? "WITHDRAWAL" : "EXPENSE",
        amountMinor: first ? 500_000 : 220_000,
        authorizerPin,
        reason: first ? "Retiro de seguridad" : "Compra de servilletas",
        paymentMethodCode: "CASH",
      });
      const after = await api.bootstrap();
      return {
        blockedTables,
        blockedDelivery,
        pending,
        cancelledId: cancelled.id,
        returnedId: returned.id,
        occupied: after.tables.filter((t) => t.currentOrderId),
        remaining: after.deliveryLedger.filter((l) => l.status === "PENDING"),
        drawer: after.cashSession?.expectedAmountMinor,
        sales: after.dashboard.salesTotalMinor,
      };
    },
    { day, first, driverId },
  );
}

async function closeDrawer(page: Page, day: Day, info: TestInfo) {
  await page.reload();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: "Cerrar caja" }).click();
  const close = page.getByRole("dialog", { name: "Conciliar y cerrar caja" });
  await close.getByLabel("Total contado en caja").fill(String(day.counted));
  await close.getByLabel(/Cambio final/).fill(String(day.float));
  await close.getByRole("button", { name: "Revisar cierre" }).click();
  const review = page.getByRole("dialog", { name: "Confirmar cierre definitivo" });
  await expect(review.getByText("Diferencia de arqueo", { exact: true }).locator("..")).toHaveText(/\$\s*0$/);
  await page.screenshot({ path: info.outputPath(day.date + "-cierre.png") });
  await review.getByRole("button", { name: "Confirmar cierre definitivo" }).click();
  await expect(review).toBeHidden();
  const report = page.getByRole("dialog", { name: "Informe de caja" });
  const refunds = report.getByText("Devoluciones", { exact: true }).first();
  await expect(refunds).toBeVisible();
  await expect(refunds.locator("..").locator("strong")).toHaveText("$ " + day.refund.toLocaleString("es-AR"));
  await refunds.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath(day.date + "-informe.png") });
  await page.keyboard.press("Escape");
  await expect(report).toBeHidden();
  await expect(page.getByRole("button", { name: /Abrir caja/ })).toBeVisible();
}

function methods(rows: Array<{ code: string; amountMinor: number }>) {
  return Object.fromEntries(
    rows.filter((row) => row.amountMinor).map((row) => [row.code, row.amountMinor / 100]),
  );
}

async function reconcile(page: Page, day: Day, cashSessionId: string) {
  const { register, report } = await page.evaluate(
    async ({ date, cashSessionId }) => ({
      register: await window.gastronomy.getCashSessionReport({ cashSessionId }),
      report: await window.gastronomy.getDetailedReport({ dateFrom: date, dateTo: date }),
    }),
    { date: day.date, cashSessionId },
  );
  const cash = {
    id: cashSessionId,
    status: "CLOSED",
    businessDate: day.date,
    expectedAmountMinor: day.counted * 100,
    countedAmountMinor: day.counted * 100,
    differenceMinor: 0,
  };
  expect(register.session).toMatchObject({
    ...cash,
    openingAmountMinor: day.opening * 100,
    closingFloatAmountMinor: day.float * 100,
    cashRemovedAmountMinor: (day.counted - day.float) * 100,
    cashRefundMinor: day.refund * 100,
  });
  expect(register.totals).toMatchObject({
    salesMinor: day.sales * 100,
    orderCount: 4,
    refundsMinor: day.refund * 100,
  });
  expect(report.cash.sessions).toEqual([expect.objectContaining(cash)]);
  expect(report.cash.refundMinor).toBe(day.refund * 100);
  expect(report.salesTotalMinor).toBe(day.sales * 100);
  expect(report.orderCount).toBe(4);
  expect(report.delivery).toMatchObject({
    orderCount: 1,
    feesMinor: day.fee * 100,
    pendingDriverOwesMinor: 0,
    pendingBusinessOwesMinor: 0,
  });
  for (const view of [register, report]) {
    expect(methods(view.byPaymentMethod)).toEqual(day.methods);
    expect(Object.fromEntries(view.byType.map((row) => [row.type, row.amountMinor / 100]))).toEqual(
      day.channels,
    );
  }
  return register;
}

test("dos jornadas: salón, delivery, devoluciones y arqueos después de reiniciar el mismo POS", async ({}, info) => {
  test.setTimeout(180_000);
  const profile = await mkdtemp(join(tmpdir(), prefix));
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key, value]) => !/^GASTRONOMY_/i.test(key) && value !== undefined),
  ) as Record<string, string>;
  let driverId = "";
  let previous: Awaited<ReturnType<typeof reconcile>> | undefined;
  const receipts = [];
  try {
    for (const day of days) {
      const first = day === days[0];
      const app = await launchConfiguredPos({
        args: ["apps/desktop-shell", "--user-data-dir=" + profile, "--disable-background-networking"],
        cwd: process.cwd(),
        env: {
          ...env,
          GASTRONOMY_E2E_BACKGROUND: "1",
          GASTRONOMY_LOCAL_PILOT: "0",
          GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
        },
      });
      try {
        const page = await app.firstWindow();
        await setLocalTime(app, page, day.date + "T10:00:00-03:00");
        const initial = await page.evaluate(() => window.gastronomy.bootstrap());
        expect(initial.cashSession).toBeNull();
        expect(initial.orders).toEqual([]);
        if (first) {
          driverId = await page.evaluate(async (name) => {
            const api = window.gastronomy;
            const { settings } = await api.bootstrap();
            await api.saveSettings({
              ...settings,
              businessName: name,
              deliverySettlementEnabled: true,
              deliveryFeeBelongsToDriver: true,
              deliveryDriverPaymentMode: "ACCUMULATED",
            });
            return (await api.createDriver({ fullName: "Repartidor QA", authorizerPin: "748259" })).id;
          }, business);
        } else {
          expect(initial.settings.businessName).toBe(business);
          expect(initial.hasRecordedSale).toBe(true);
          expect(previous!.session.closingFloatAmountMinor).toBe(day.opening * 100);
          const persisted = await reconcile(page, days[0], previous!.session.id);
          expect(persisted.totals).toEqual(previous!.totals);
        }
        await page.reload();
        const id = await openDrawer(page, day);
        await setLocalTime(app, page, day.date + "T13:00:00-03:00");
        const result = await serve(page, day, first, driverId);
        expect(result.blockedTables).toMatch(/pedidos abiertos/i);
        expect(result.blockedDelivery).toMatch(/rendición.*pendiente/i);
        expect(result.pending).toMatchObject({
          status: "PENDING",
          driverUserId: driverId,
          cashSessionId: id,
          direction: first ? "DRIVER_OWES_BUSINESS" : "BUSINESS_OWES_DRIVER",
          amountDueMinor: first ? 1_200_000 : 180_000,
        });
        expect(result.occupied).toEqual([]);
        expect(result.remaining).toEqual([]);
        expect(result.drawer).toBe(day.counted * 100);
        expect(result.sales).toBe(day.sales * 100);
        await setLocalTime(app, page, day.date + "T20:00:00-03:00");
        await closeDrawer(page, day, info);
        const register = await reconcile(page, day, id);
        expect(register.session).toMatchObject({
          cashIncomeMinor: first ? 1_200_000 : 0,
          cashWithdrawalMinor: first ? 500_000 : 0,
          cashExpenseMinor: first ? 0 : 400_000,
        });
        expect(register.orders.map((o) => o.number).sort()).toEqual(
          first ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6],
        );
        expect(register.orders.find((o) => o.id === result.cancelledId)).toMatchObject({
          operationalStatus: "CANCELLED",
          paidMinor: 0,
        });
        expect(register.orders.find((o) => o.id === result.returnedId)?.payments[0]?.refundedMinor).toBe(
          day.refund * 100,
        );
        expect(register.orders.filter((o) => o.servedAt)).toHaveLength(2);
        receipts.push({
          date: day.date,
          session: register.session.number,
          opening: register.session.openingAmountMinor / 100,
          sales: register.totals.salesMinor / 100,
          refunds: register.totals.refundsMinor / 100,
          methods: methods(register.byPaymentMethod),
          deliverySettlement: result.pending.direction,
          deliveryAmount: result.pending.amountDueMinor / 100,
          expected: register.session.expectedAmountMinor / 100,
          counted: register.session.countedAmountMinor! / 100,
          difference: register.session.differenceMinor! / 100,
          cashIncome: register.session.cashIncomeMinor! / 100,
          cashExpense: register.session.cashExpenseMinor! / 100,
          cashWithdrawal: register.session.cashWithdrawalMinor! / 100,
          closingFloat: register.session.closingFloatAmountMinor! / 100,
          removedAtClose: register.session.cashRemovedAmountMinor! / 100,
          orders: register.orders.map((o) => ({
            number: o.number,
            channel: o.type,
            status: o.operationalStatus,
            gross: o.totalMinor / 100,
            paid: o.paidMinor / 100,
          })),
        });
        if (previous) {
          expect(register.session.number).toBe(previous.session.number + 1);
          const dayOne = await reconcile(page, days[0], previous.session.id);
          expect(dayOne.totals).toEqual(previous.totals);
          const combined = await page.evaluate((filters) => window.gastronomy.getDetailedReport(filters), {
            dateFrom: days[0].date,
            dateTo: days[1].date,
          });
          expect(combined.cash.sessions.map((s) => s.id)).toEqual([id, previous.session.id]);
          expect(combined).toMatchObject({
            salesTotalMinor: 9_970_000,
            orderCount: 8,
            cash: { differencesMinor: 0, refundMinor: 600_000 },
          });
          expect(methods(combined.byPaymentMethod)).toEqual({
            CASH: 37_500,
            DEBIT: 17_200,
            CREDIT: 18_500,
            TRANSFER: 26_500,
          });
          await page.getByRole("button", { name: "Historial", exact: true }).click();
          await expect(page.getByRole("button", { name: "Ver informe", exact: true })).toHaveCount(2);
          for (const { date, sales } of days) {
            await expect(page.getByRole("row").filter({ hasText: date })).toContainText(
              "$ " + sales.toLocaleString("es-AR"),
            );
          }
          await page.screenshot({ path: info.outputPath("historial.png") });
        }
        previous = register;
        await writeFile(
          info.outputPath("arqueos.json"),
          JSON.stringify({ business, currency: "ARS", receipts }, null, 2),
        );
      } finally {
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()));
        await app.close();
      }
    }
  } finally {
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith(prefix)) {
      throw new Error("Unsafe disposable profile cleanup");
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
