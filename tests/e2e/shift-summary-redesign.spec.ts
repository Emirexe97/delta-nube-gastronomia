import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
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
  profile = await mkdtemp(join(tmpdir(), "gastronomy-shift-summary-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(
    resolve(
      await app.evaluate(({ app }) => app.getPath("userData")),
    ).toLowerCase(),
  ).toBe(resolve(profile).toLowerCase());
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
      !basename(profile).startsWith("gastronomy-shift-summary-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("Resumen del turno separa prioridades, saldo de mesa y caja sin mutar datos", async ({}, testInfo) => {
  // A newly initialized profile is a closed, empty shift. This assertion also
  // guards against accidentally reading data from the operator's real profile.
  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Resumen del turno", exact: true }),
  ).toBeVisible();
  const emptyState = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(emptyState.cashSession).toBeNull();
  expect(emptyState.orders).toHaveLength(0);
  const closedCash = page.getByRole("region", { name: "Control de caja" });
  await expect(closedCash).toBeVisible();
  await expect(closedCash).toContainText("Caja cerrada");

  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    await api.openCashSession({ openingAmountMinor: 1_250_000 });
    const initial = await api.bootstrap();
    const product = initial.products.find((item) => item.code === "MUZG");
    if (!product) throw new Error("Missing MUZG fixture product");
    const amount = product.prices[0]?.amountMinor;
    if (amount !== 1_500_000)
      throw new Error(`Expected MUZG price 1500000 minor units, got ${amount}`);

    async function createOrder(input: {
      type: "DELIVERY" | "TAKEAWAY" | "DINE_IN";
      name?: string;
      tableId?: string;
      promisedAt?: string;
      ready?: boolean;
      paid?: boolean;
    }) {
      const order = await api.createOrder({
        type: input.type,
        customerName: input.name,
        customerPhone: input.name ? "11 5555-0101" : undefined,
        tableId: input.tableId,
        deliveryAddress: input.type === "DELIVERY" ? "Av. QA 101" : undefined,
        promisedAt: input.promisedAt,
      });
      await api.addOrderItem({ orderId: order.id, productId: product.id });
      const confirmed = await api.confirmOrder({ orderId: order.id });
      let saved = confirmed;
      if (input.ready)
        saved = await api.updateOrderStatus({
          orderId: order.id,
          status: "READY",
        });
      if (input.paid)
        saved = await api.completeOrder({
          orderId: order.id,
          finalStatus: "DELIVERED",
          payments: [{ methodCode: "CASH", amountMinor: 1_500_000 }],
          idempotencyKey: crypto.randomUUID(),
        });
      return {
        id: saved.id,
        number: saved.number,
        totalMinor: saved.totalMinor,
      };
    }

    const late = await createOrder({
      type: "DELIVERY",
      name: "Lucía",
      promisedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
    });
    const ready = await createOrder({
      type: "TAKEAWAY",
      name: "Lara",
      ready: true,
    });
    const table = await api.ensureTable({ number: 4 });
    const tableOrder = await createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    const finished = await createOrder({
      type: "TAKEAWAY",
      name: "Pedido cerrado QA",
      paid: true,
    });
    const baseline = await api.bootstrap();
    return {
      ids: {
        late: late.id,
        ready: ready.id,
        table: tableOrder.id,
        finished: finished.id,
      },
      totals: {
        late: late.totalMinor,
        ready: ready.totalMinor,
        table: tableOrder.totalMinor,
        finished: finished.totalMinor,
      },
      baseline: {
        orders: baseline.orders,
        cashSession: baseline.cashSession,
        dashboard: baseline.dashboard,
        tables: baseline.tables,
      },
    };
  });

  await page.reload();
  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  const heading = page.getByRole("heading", {
    name: "Resumen del turno",
    exact: true,
  });
  await expect(heading).toBeVisible();

  const urgent = page.getByRole("region", { name: "Qué atender ahora" });
  const tables = page.getByRole("region", { name: "Mesas con saldo" });
  const cash = page.getByRole("region", { name: "Control de caja" });
  const recent = page.getByRole("region", { name: "Últimos pedidos con pago" });
  for (const region of [urgent, tables, cash, recent])
    await expect(region).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ver retiros y envíos", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ver Salón", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ver movimientos de caja", exact: true }),
  ).toBeVisible();

  // The urgent queue is priority-sorted: late delivery precedes ready pickup.
  const lateRow = urgent.locator(`[data-order-id="${fixture.ids.late}"]`);
  const readyRow = urgent.locator(`[data-order-id="${fixture.ids.ready}"]`);
  await expect(lateRow).toBeVisible();
  await expect(lateRow).toContainText("Lucía");
  await expect(lateRow).toContainText("Atrasado");
  await expect(lateRow).toContainText("Envío");
  await expect(lateRow).toContainText(formatMoney(fixture.totals.late));
  await expect(readyRow).toBeVisible();
  await expect(readyRow).toContainText("Lara");
  await expect(readyRow).toContainText("Listo");
  await expect(readyRow).toContainText("Retiro");
  await expect(readyRow).toContainText(formatMoney(fixture.totals.ready));
  expect(await urgent.locator("[data-order-id]").count()).toBe(2);
  expect(
    await urgent
      .locator("[data-order-id]")
      .evaluateAll((rows) =>
        rows.map((row) => row.getAttribute("data-order-id")),
      ),
  ).toEqual([fixture.ids.late, fixture.ids.ready]);
  const tableRow = tables.locator(`[data-order-id="${fixture.ids.table}"]`);
  await expect(tableRow).toBeVisible();
  await expect(tableRow).toContainText("Mesa 04");
  await expect(tableRow).toContainText(formatMoney(fixture.totals.table));
  await expect(tables).not.toContainText("Mesa 01");

  const paymentsMetric = cash
    .getByText("Pagos registrados", { exact: true })
    .locator("..");
  const expectedCashMetric = cash
    .getByText("Efectivo esperado", { exact: true })
    .locator("..");
  await expect(paymentsMetric.locator("strong")).toHaveText(
    formatMoney(1_500_000),
  );
  await expect(expectedCashMetric.locator("strong")).toHaveText(
    formatMoney(2_750_000),
  );
  await expect(recent).toContainText("Pedido cerrado QA");
  await expect(recent).toContainText(formatMoney(1_500_000));
  await expect(recent).not.toContainText("Lucía");
  await expect(recent).not.toContainText("Lara");
  expect(await recent.locator("[data-order-id]").count()).toBe(1);
  expect(
    await recent.locator("[data-order-id]").getAttribute("data-order-id"),
  ).toBe(fixture.ids.finished);

  const after = await page.evaluate(() => window.gastronomy.bootstrap());
  expect({
    orders: after.orders,
    cashSession: after.cashSession,
    dashboard: after.dashboard,
    tables: after.tables,
  }).toEqual(fixture.baseline);

  // A partial refund leaves a real outstanding balance without bypassing the
  // checkout's full-balance guard. Cash and sales must both show the net.
  const partial = await page.evaluate(async () => {
    const api = window.gastronomy;
    const state = await api.bootstrap();
    const product = state.products.find((item) => item.code === "MUZG")!;
    const table = await api.ensureTable({ number: 5 });
    const draft = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    await api.addOrderItem({ orderId: draft.id, productId: product.id });
    const confirmed = await api.confirmOrder({ orderId: draft.id });
    const paid = await api.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }],
    });
    const refunded = await api.refundPayment({
      orderId: paid.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: 1_000_000,
      reason: "Devolución parcial de prueba",
      authorizerPin: "748259",
      idempotencyKey: crypto.randomUUID(),
    });
    return {
      id: paid.id,
      totalMinor: confirmed.totalMinor,
      paidMinor: refunded.paidMinor,
    };
  });
  expect(partial.totalMinor).toBe(1_500_000);
  expect(partial.paidMinor).toBe(500_000);
  await page.reload();
  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  const partialRow = page
    .getByRole("region", { name: "Mesas con saldo" })
    .locator(`[data-order-id="${partial.id}"]`);
  await expect(partialRow).toContainText(formatMoney(1_000_000));
  await expect(partialRow).not.toContainText(formatMoney(partial.totalMinor));
  const updatedCash = page.getByRole("region", { name: "Control de caja" });
  await expect(
    updatedCash
      .getByText("Pagos registrados", { exact: true })
      .locator("..")
      .locator("strong"),
  ).toHaveText(formatMoney(2_000_000));
  await expect(
    updatedCash
      .getByText("Efectivo esperado", { exact: true })
      .locator("..")
      .locator("strong"),
  ).toHaveText(formatMoney(3_250_000));
  await page
    .getByRole("link", { name: "Ver movimientos de caja", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Movimientos", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await testInfo.attach("shift-summary-integrity.json", {
    body: Buffer.from(
      JSON.stringify({ baselineMatchesAfterRead: true, fixture: fixture.ids }),
    ),
    contentType: "application/json",
  });
});

test("Resumen usa pestañas horizontales con teclado y sin recortes en ventanas angostas", async () => {
  const bar = page.getByRole("tablist", { name: "Secciones de Resumen" });
  const tabs = bar.getByRole("tab");
  await page.setViewportSize({ width: 1350, height: 760 });
  await expect(bar).toHaveAttribute("aria-orientation", "horizontal");
  await expect(tabs).toHaveCount(7);
  const rows = () =>
    tabs.evaluateAll(
      (items) =>
        new Set(items.map((item) => item.getBoundingClientRect().top)).size,
    );
  expect(await rows()).toBe(1);
  const barBox = await bar.boundingBox();
  const panelBox = await page.getByRole("tabpanel").boundingBox();
  expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(panelBox!.y);
  expect(barBox!.width).toBeCloseTo(panelBox!.width, 0);

  await tabs.first().focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.last()).toBeFocused();
  await expect(tabs.last()).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowRight");
  await expect(tabs.first()).toBeFocused();
  await page.keyboard.press("End");
  await expect(tabs.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(tabs.first()).toBeFocused();

  await page.setViewportSize({ width: 500, height: 850 });
  expect(await rows()).toBeGreaterThan(1);
  expect(
    await bar.evaluate(
      (el) =>
        el.scrollWidth <= el.clientWidth &&
        el.getBoundingClientRect().right <= window.innerWidth,
    ),
  ).toBe(true);
  await tabs.last().click();
  await expect(page.getByRole("tabpanel", { name: "Control" })).toBeVisible();
});

test("el dueño recorre Resumen, fija una consulta y conserva objetivos sin modificar ventas", async ({}, testInfo) => {
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  const panel = page.getByRole("tabpanel");
  await expect(tab("Turno")).toHaveAttribute("aria-selected", "true");
  await tab("Turno").focus();
  await page.keyboard.press("ArrowRight");
  await expect(tab("Vista general")).toBeFocused();
  await expect(tab("Vista general")).toHaveAttribute("aria-selected", "true");
  await expect(panel).toContainText("No hubo ventas de productos");
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const session = await api.openCashSession({ openingAmountMinor: 100_000 });
    const products = (await api.bootstrap()).products;
    const product = products.find((p) => p.code === "MUZG")!;
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Prueba resumen",
      customerPhone: "1155550188",
    });
    await api.addOrderItem({
      orderId: order.id,
      productId: product.id,
      quantity: 3,
    });
    const confirmed = await api.confirmOrder({ orderId: order.id });
    await api.completeOrder({
      orderId: order.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }],
      idempotencyKey: crypto.randomUUID(),
    });
    return {
      name: product.name,
      amount: confirmed.totalMinor,
      date: session.businessDate,
    };
  });
  await page.reload();
  await expect(
    panel.getByRole("region", { name: "Productos más vendidos" }),
  ).toContainText(fixture.name);
  await expect(panel).toContainText(formatMoney(fixture.amount));
  await page
    .getByRole("button", { name: "Preguntale al POS", exact: true })
    .click();
  const assistant = page.getByRole("dialog", { name: "Asistente del POS" });
  await assistant
    .getByRole("searchbox")
    .fill("¿Cuál es el producto más vendido?");
  await assistant
    .getByRole("button", { name: /Cuáles fueron los productos más vendidos/ })
    .click();
  await expect(assistant).toContainText(fixture.name);
  await assistant.getByRole("button", { name: "Fijar en Resumen" }).click();
  await page.keyboard.press("Escape");
  await expect(
    panel.getByRole("region", { name: "Mis consultas" }),
  ).toContainText(fixture.name);
  await page.screenshot({ path: testInfo.outputPath("vista-general.png") });
  await tab("Ventas").click();
  await panel.getByLabel("Objetivo de venta en pesos").fill("50.000,25");
  await panel.getByLabel("Objetivo de pedidos").fill("10");
  await panel.getByLabel("Objetivo de ticket promedio").fill("15.000");
  await panel.getByRole("button", { name: "Guardar objetivos" }).click();
  await expect(
    panel.getByRole("progressbar", { name: /de Pedidos/ }),
  ).toHaveAttribute("value", "10");
  await panel.getByRole("button", { name: "Estimar demanda" }).click();
  await expect(panel).toContainText("menos de 3 días");
  await page.reload();
  await expect(panel.getByLabel("Objetivo de venta en pesos")).toHaveValue(
    "50000,25",
  );
  await expect(panel.getByLabel("Objetivo de ticket promedio")).toHaveValue(
    "15000",
  );
  await panel.getByRole("button", { name: "Mes a la fecha" }).click();
  await expect(panel.getByLabel("Objetivo de pedidos")).toHaveValue("");
  await tab("Productos").click();
  await expect(
    panel.getByRole("button", { name: "Últimos 7 días" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    panel.getByRole("region", { name: "Productos más vendidos" }),
  ).toContainText("3 u.");
  await panel.getByRole("button", { name: "Por facturación" }).click();
  await expect(
    panel.getByRole("region", { name: "Productos más vendidos" }),
  ).toContainText(formatMoney(fixture.amount));
  await expect(panel).toContainText("Margen y popularidad");
  await panel.getByRole("button", { name: "Comparar costos" }).click();
  await expect(
    panel.getByRole("button", { name: "Actualizar comparación" }),
  ).toBeVisible();
  await panel
    .getByRole("heading", { name: "Productos", exact: true })
    .scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("productos.png") });
  for (const [name, content] of [
    ["Clientes", "Saldo por cobrar"],
    ["Dinero", "Vencimientos"],
    ["Control", "Actividad reciente"],
    ["Vista general", "Mis consultas"],
  ] as const) {
    await tab(name).click();
    await expect(panel).toContainText(content);
    await expect(panel.getByRole("alert")).toHaveCount(0);
    if (name === "Dinero") {
      await panel.getByText("Objetivo de margen mensual").click();
      await panel.getByLabel("Margen bruto deseado (%)").fill("35");
      await panel.getByRole("button", { name: "Guardar margen" }).click();
      await expect(panel).toContainText("Meta: 35%");
    }
  }
  await expect(
    panel.getByRole("region", { name: "Mis consultas" }),
  ).toContainText(fixture.name);
  await panel.getByRole("button", { name: /Quitar de Resumen/ }).click();
  await expect(
    panel.getByRole("region", { name: "Mis consultas" }),
  ).not.toContainText(fixture.name);
  const after = await page.evaluate(
    (date) =>
      window.gastronomy.getDetailedReport({ dateFrom: date, dateTo: date }),
    fixture.date,
  );
  expect(after.salesTotalMinor).toBe(fixture.amount);
  expect(after.orderCount).toBe(1);
});

test("el atraso aparece sin recargar y no oculta que un retiro está listo", async () => {
  const initial = Date.now();
  await page.evaluate(async (initial) => {
    const api = window.gastronomy;
    await api.openCashSession({ openingAmountMinor: 0 });
    const product = (await api.bootstrap()).products.find(
      (item) => item.code === "MUZG",
    )!;
    const draft = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Retiro de prueba",
      customerPhone: "11 5555-0001",
      promisedAt: new Date(initial + 120_000).toISOString(),
    });
    await api.addOrderItem({ orderId: draft.id, productId: product.id });
    await api.confirmOrder({ orderId: draft.id });
    await api.updateOrderStatus({ orderId: draft.id, status: "READY" });
  }, initial);
  await page.clock.install({ time: new Date(initial) });
  await page.reload();
  const row = page
    .getByRole("region", { name: "Qué atender ahora" })
    .getByRole("listitem");
  await expect(row).toContainText("Listo para retirar");
  await expect(row).not.toContainText("Atrasado");
  await page.clock.fastForward(180_000);
  await expect(row).toContainText("Atrasado 1 min");
  await expect(row).toContainText("Listo para retirar");
});
