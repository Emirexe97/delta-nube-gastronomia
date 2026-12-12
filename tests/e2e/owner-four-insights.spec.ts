import { launchConfiguredPos } from "./pos-fixture";
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { formatMoney } from "../../packages/domain/src/money";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-owner-four-insights-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(
    resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
  ).toBe(resolve(profile));
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)).toLowerCase() !==
        resolve(tmpdir()).toLowerCase() ||
      !basename(profile).startsWith("gastronomy-owner-four-insights-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("las cuatro tarjetas informativas usan el turno real y navegar no modifica ventas", async () => {
  test.setTimeout(150_000);
  const seed = await page.evaluate(async () => {
    const api = window.gastronomy;
    const session = await api.openCashSession({
      openingAmountMinor: 1_000_000,
    });
    let state = await api.bootstrap();
    const product =
      state.products.find((item) => item.code === "MUZG") ??
      state.products.find((item) => item.active);
    if (!product) throw new Error("No hay producto activo para la prueba");
    await api.setProductCostConfiguration({
      productId: product.id,
      manualUnitCostMinor: 500_000,
      recipeEnabled: false,
      recipeItems: [],
    });
    const table =
      state.tables.find((item) => item.active && !item.currentOrderId) ??
      (await api.ensureTable({ number: 18 }));
    const canceledDraft = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Pedido cancelado de prueba",
      customerPhone: "1155550123",
    });
    await api.addOrderItem({
      orderId: canceledDraft.id,
      productId: product.id,
    });
    await api.confirmOrder({ orderId: canceledDraft.id });
    const canceled = await api.cancelOrder({
      orderId: canceledDraft.id,
      reason: "Prueba de Control",
      authorizerPin: "748259",
    });
    const discountedDraft = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Pedido con descuento de prueba",
      customerPhone: "1155550124",
    });
    await api.addOrderItem({
      orderId: discountedDraft.id,
      productId: product.id,
    });
    const discounted = await api.applyOrderDiscount({
      orderId: discountedDraft.id,
      mode: "FIXED",
      value: 1_000,
      reason: "Prueba de Control",
      authorizerPin: "748259",
    });
    const discountedConfirmed = await api.confirmOrder({
      orderId: discounted.id,
    });
    const discountedPaid = await api.completeOrder({
      orderId: discountedConfirmed.id,
      finalStatus: "DELIVERED",
      payments: [
        { methodCode: "TRANSFER", amountMinor: discountedConfirmed.totalMinor },
      ],
      idempotencyKey: crypto.randomUUID(),
    });
    const expense = await api.createFinanceExpense({
      authorizerPin: "748259",
      title: "Servicio de prueba",
      category: "Servicios",
      kind: "GENERAL",
      amountMinor: 25_000,
      incurredOn: session.businessDate,
      dueOn: session.businessDate,
      idempotencyKey: crypto.randomUUID(),
    });
    return {
      date: session.businessDate,
      tableId: table.id,
      tableNumber: table.number,
      productId: product.id,
      canceledOrderId: canceled.id,
      canceledOrderNumber: canceled.number,
      discountedOrderId: discountedPaid.id,
      discountedOrderNumber: discountedPaid.number,
      expenseId: expense.id,
    };
  });

  // Exercise the actual opening flow, not a direct createOrder shortcut.
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page
    .getByRole("button", {
      name: `Abrir mesa ${seed.tableNumber}`,
      exact: true,
    })
    .click();
  const opening = page.getByRole("dialog", {
    name: `Abrir mesa ${seed.tableNumber}`,
  });
  await opening
    .getByRole("spinbutton", { name: "Comensales (opcional)" })
    .fill("4");
  await opening
    .getByRole("button", { name: "Abrir mesa", exact: true })
    .click();
  const editor = page
    .getByRole("dialog")
    .filter({
      has: page.getByRole("region", { name: "Comensales del pedido" }),
    });
  await expect(
    editor.getByRole("region", { name: "Comensales del pedido" }),
  ).toBeVisible();
  await editor
    .getByRole("region", { name: "Comensales del pedido" })
    .getByRole("spinbutton", { name: "Comensales (opcional)" })
    .fill("5");
  await editor
    .getByRole("region", { name: "Comensales del pedido" })
    .getByRole("button", { name: "Guardar", exact: true })
    .click();
  await expect(
    editor.getByText("Cantidad de comensales guardada.", { exact: true }),
  ).toBeVisible();
  const tableOrder = await page.evaluate(
    async ({ tableId, productId }) => {
      const state = await window.gastronomy.bootstrap();
      const order = state.orders.find(
        (candidate) =>
          candidate.tableId === tableId &&
          candidate.operationalStatus !== "CANCELLED",
      );
      if (!order) throw new Error("No se creó el pedido de la mesa");
      const api = window.gastronomy;
      const added = await api.addOrderItem({ orderId: order.id, productId });
      const confirmed = await api.confirmOrder({ orderId: added.id });
      const closed = await api.completeOrder({
        orderId: confirmed.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }],
        idempotencyKey: crypto.randomUUID(),
      });
      return {
        id: closed.id,
        guests: closed.diningGuests,
        totalMinor: closed.totalMinor,
      };
    },
    { tableId: seed.tableId, productId: seed.productId },
  );
  expect(tableOrder.guests).toBe(5);
  await page.keyboard.press("Escape");

  // Capture authoritative report values before navigation; subsequent owner
  // tabs are read-only and must leave these exact sales and orders unchanged.
  const baseline = await page.evaluate(
    async ({ date }) => {
      const api = window.gastronomy;
      const [report, finance, exceptions, dining, pace, state] =
        await Promise.all([
          api.getDetailedReport({ dateFrom: date, dateTo: date }),
          api.getFinanceReport({ from: date.slice(0, 7) + "-01", to: date }),
          api.getOwnerExceptions({ dateFrom: date, dateTo: date }),
          api.getDiningPerformance({ from: date, to: date }),
          api.getOwnerPace({ now: new Date().toISOString() }),
          api.bootstrap(),
        ]);
      return {
        sales: report.salesTotalMinor,
        count: report.orderCount,
        financeSales: finance.salesMinor,
        unknownItems: finance.unknownCostItems,
        unknownSales: finance.unknownCostSalesMinor,
        expenses: finance.netExpensesMinor ?? finance.expensesMinor,
        channels: finance.channelMargins,
        discounts: exceptions.discounts.count,
        voids: exceptions.voids.count,
        guests: dining.eligibleGuests,
        spendPerGuest: dining.spendPerGuestMinor,
        paceStatus: pace.status,
        orders: state.orders,
        cash: state.cashSession,
      };
    },
    { date: seed.date },
  );
  expect(baseline.unknownItems).toBe(0);
  expect(baseline.unknownSales).toBe(0);
  expect(baseline.expenses).toBeGreaterThanOrEqual(25_000);
  expect(baseline.discounts).toBe(1);
  expect(baseline.voids).toBe(1);
  expect(baseline.guests).toBe(5);
  expect(baseline.spendPerGuest).toBe(tableOrder.totalMinor / 5);
  expect(baseline.paceStatus).not.toBe("ready");

  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  const tabs = page.getByRole("tablist", { name: "Secciones de Resumen" });
  const tab = (name: string) => tabs.getByRole("tab", { name, exact: true });
  const panel = page.getByRole("tabpanel");
  await tab("Turno").click();
  const salonPerformance = panel.getByRole("region", {
    name: "Rendimiento del salón",
  });
  await expect(salonPerformance).toBeVisible();
  await expect(salonPerformance).toContainText("Comensales registrados");
  await expect(salonPerformance).toContainText("5");
  await expect(salonPerformance).toContainText(
    formatMoney(tableOrder.totalMinor / 5),
  );
  await tab("Vista general").click();
  await expect(
    panel.getByRole("region", { name: "Para revisar" }),
  ).toContainText("Todavía no hay tres jornadas con caja comparable");

  await tab("Control").click();
  await expect(
    panel.getByRole("region", { name: "Descuentos aplicados" }),
  ).toContainText(`Pedido #${seed.discountedOrderNumber}`);
  await expect(
    panel.getByRole("region", { name: "Pedidos cancelados" }),
  ).toContainText(`Pedido #${seed.canceledOrderNumber}`);

  await tab("Dinero").click();
  const channelPanel = panel.getByRole("region", {
    name: "Qué canal deja más",
  });
  await expect(channelPanel).toContainText("Salón");
  await expect(channelPanel).toContainText("Envío");
  const salonMargin = baseline.channels.find(
    (channel) => channel.channel === "DINE_IN",
  );
  expect(salonMargin).toBeTruthy();
  const salonLine = channelPanel
    .locator(".owner-line")
    .filter({ hasText: "Salón" });
  await expect(salonLine).toContainText(`${salonMargin!.orderCount} pedidos`);
  await expect(salonLine).toContainText(
    `${formatMoney(salonMargin!.salesMinor)} ventas`,
  );
  await expect(salonLine).toContainText(
    `${formatMoney(salonMargin!.grossMarginMinor)} (${Math.round((100 * salonMargin!.grossMarginMinor) / salonMargin!.salesMinor)}%)`,
  );
  await expect(salonLine).toContainText(
    `${formatMoney(Math.round(salonMargin!.grossMarginMinor / salonMargin!.orderCount))}/pedido`,
  );
  await expect(panel).toContainText(formatMoney(baseline.financeSales));
  await expect(panel).toContainText("Cobertura de costos de venta");
  await expect(panel).toContainText("Costos y gastos registrados / ventas");

  const afterNavigation = await page.evaluate(
    async ({ date }) => {
      const [report, finance, state] = await Promise.all([
        window.gastronomy.getDetailedReport({ dateFrom: date, dateTo: date }),
        window.gastronomy.getFinanceReport({
          from: date.slice(0, 7) + "-01",
          to: date,
        }),
        window.gastronomy.bootstrap(),
      ]);
      return {
        sales: report.salesTotalMinor,
        count: report.orderCount,
        financeSales: finance.salesMinor,
        orders: state.orders,
        cash: state.cashSession,
      };
    },
    { date: seed.date },
  );
  expect(afterNavigation).toEqual({
    sales: baseline.sales,
    count: baseline.count,
    financeSales: baseline.financeSales,
    orders: baseline.orders,
    cash: baseline.cash,
  });
  expect(afterNavigation.sales).toBeGreaterThan(0);
});
