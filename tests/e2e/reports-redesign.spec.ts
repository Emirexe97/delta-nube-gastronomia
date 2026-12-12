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

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-reports-redesign-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
    env: { ...process.env, GASTRONOMY_E2E_BACKGROUND: "1" },
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-reports-redesign-")
    )
      throw new Error("Unexpected test profile");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

/** Recreates the approved real SQLite/IPC fixture created by the dated
 * capture.cjs in the temporary preview directory, including its 7 transactions. */
async function seedApprovedFixture() {
  return page.evaluate(async () => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    const ids = new Map(
      bootstrap.products.map((product) => [product.code, product.id]),
    );
    const driver = await api.createDriver({
      fullName: "Reparto de muestra",
      authorizerPin: "748259",
    });
    await api.openCashSession({ openingAmountMinor: 1_250_000 });
    const sell = async (
      type: "TAKEAWAY" | "DINE_IN" | "DELIVERY",
      parts: Record<string, number>,
      methodCode: "CASH" | "TRANSFER",
      options: { table?: number; fee?: number } = {},
    ) => {
      const table =
        type === "DINE_IN"
          ? await api.ensureTable({ number: options.table! })
          : null;
      let order = await api.createOrder({
        type,
        ...(table
          ? { tableId: table.id }
          : {
              customerName: "Ejemplo de informe",
              customerPhone: "11 5555-0100",
            }),
        ...(type === "DELIVERY"
          ? {
              deliveryAddress: "Calle de muestra 101",
              driverUserId: driver.id,
              deliveryFeeMinor: options.fee!,
            }
          : {}),
      });
      for (const [code, quantity] of Object.entries(parts)) {
        const productId = ids.get(code);
        if (!productId)
          throw new Error(`No existe el producto de fixture ${code}`);
        await api.addOrderItem({ orderId: order.id, productId, quantity });
      }
      order = await api.confirmOrder({ orderId: order.id });
      const payment = {
        orderId: order.id,
        payments: [{ methodCode, amountMinor: order.totalMinor }],
        idempotencyKey: crypto.randomUUID(),
      };
      // Like “Cobrar y cerrar mesa”, finish service as well as taking payment.
      await api.completeOrder({
        ...payment,
        finalStatus: "DELIVERED",
        ...(type === "DELIVERY" ? { collectedByDriver: false } : {}),
      });
    };

    await sell("TAKEAWAY", { MUZG: 2, GAS15: 1 }, "CASH");
    await sell("TAKEAWAY", { EMPC: 6, NAPG: 1 }, "TRANSFER");
    await sell("TAKEAWAY", { MUZG: 1, GAS15: 1 }, "CASH");
    const firstShift = (await api.bootstrap()).cashSession!;
    await api.closeCashSession({
      countedAmountMinor: firstShift.expectedAmountMinor,
      closingFloatAmountMinor: 1_250_000,
    });
    await api.openCashSession({ openingAmountMinor: 1_250_000 });
    await sell("DINE_IN", { NAPG: 2, GAS15: 2 }, "TRANSFER", { table: 2 });
    await sell("DINE_IN", { EMPC: 4, MUZG: 1 }, "CASH", { table: 4 });
    await sell("DELIVERY", { ESPG: 1 }, "TRANSFER", { fee: 180_000 });
    await sell("DELIVERY", { MUZG: 1, EMPC: 2 }, "TRANSFER", { fee: 220_000 });
    const state = await api.bootstrap();
    return state.cashSession!.businessDate;
  });
}

const moneyFormatter = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const ars = (pesos: number) => moneyFormatter.format(pesos);

test("Informes concilia ventas, cobros y turnos; respeta el período y los accesos con fecha", async ({}, testInfo) => {
  test.setTimeout(120_000);
  const date = await seedApprovedFixture();
  await page.reload(); // The operational header also reads the disposable shift through bootstrap.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("link", { name: "Informes", exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Secciones de Informes" });
  const region = (name: string) =>
    page.getByRole("region", { name, exact: true });
  const sales = region("Ventas netas del período"),
    channels = region("Ventas por canal"),
    methods = region("Medios de pago");
  const from = page.getByLabel("Día comercial desde"),
    to = page.getByLabel("Hasta", { exact: true });
  const exportButton = page.getByRole("button", {
    name: "Exportar ventas CSV",
    exact: true,
  });
  const cashTitle = "Diferencias de caja por turno";
  const cashRow = (num: number) =>
    page
      .getByRole("table", { name: cashTitle })
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", { name: "Caja #" + num, exact: true }),
      });
  const difference = region(cashTitle).locator(
    ".reports-cash__difference strong",
  );
  const types = [
    ["Para retirar", 3, 82800],
    ["Salón", 2, 67200],
    ["Envío", 2, 42600],
  ] as const;
  const payments = [
    ["Efectivo", 76200],
    ["Transferencia", 116400],
  ] as const;
  expect(
    (Date.parse(await to.inputValue()) - Date.parse(await from.inputValue())) /
      86400000,
  ).toBe(6);
  const total = sales.locator(".reports-overview__total");
  await expect(total).toHaveText(ars(192600));
  for (const [name, , amount] of types)
    await expect(
      channels
        .getByRole("listitem")
        .filter({ hasText: name })
        .locator("strong"),
    ).toHaveText(ars(amount));
  for (const [name, amount] of payments)
    await expect(
      methods.getByRole("listitem").filter({ hasText: name }).locator("strong"),
    ).toHaveText(ars(amount));
  expect(payments.reduce((sum, [, value]) => sum + value, 0)).toBe(192600);
  async function checkCash(
    num: number,
    state: string,
    expected: number,
    counted: string,
    diff: string,
  ) {
    const cols = cashRow(num).getByRole("cell");
    await expect(cols.nth(2)).toHaveText(state);
    await expect(cols.nth(3)).toHaveText(ars(expected));
    await expect(cols.nth(4)).toHaveText(counted);
    await expect(cols.nth(5)).toHaveText(diff);
  }
  await checkCash(1, "Cerrada", 66500, ars(66500), ars(0));
  await checkCash(2, "Abierta", 34700, "—", "Pendiente");
  await expect(difference).toHaveText(ars(0));
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.mouse.move(8, 12);
  const screenshot = testInfo.outputPath("informes-implementado.png");
  await page.screenshot({ path: screenshot, animations: "disabled" });
  await testInfo.attach("informes-implementado", {
    path: screenshot,
    contentType: "image/png",
  });

  await from.fill(date);
  await to.fill(date);
  await nav.getByRole("button", { name: "Canales y cobros" }).click();
  const tableRow = (table: string, label: string) =>
    page
      .getByRole("table", { name: table, exact: true })
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: label, exact: true }) });
  for (const [name, count, amount] of types)
    await expect(tableRow("Canales", name).getByRole("cell")).toHaveText([
      name,
      String(count),
      ars(amount),
    ]);
  for (const [name, amount] of payments)
    await expect(
      tableRow("Medios de pago", name).getByRole("cell").last(),
    ).toHaveText(ars(amount));
  await nav.getByRole("button", { name: "Resumen", exact: true }).click();
  await from.fill("2000-01-01");
  await to.fill("2000-01-01");
  await expect(total).toHaveText(ars(0));
  await expect(region(cashTitle)).toContainText("Sin datos para el rango");
  await expect(channels.getByRole("listitem")).toHaveCount(0);
  await expect(methods.getByRole("listitem")).toHaveCount(0);
  await expect(exportButton).toBeEnabled();
  await from.fill("");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(exportButton).toBeDisabled();
  await expect(total).toHaveCount(0);
  await from.fill("2000-01-02");
  await expect(page.getByRole("alert")).toContainText(
    "la fecha inicial no puede ser posterior",
  );
  await expect(exportButton).toBeDisabled();
  await page.evaluate((d) => {
    window.location.hash = "/informes?desde=" + d + "&hasta=" + d;
  }, date);
  await expect(from).toHaveValue(date);
  await expect(to).toHaveValue(date);
  await expect(total).toHaveText(ars(192600));

  // Record a real shortage in the isolated fixture, preserving the other shift.
  await page.evaluate(async () => {
    const api = window.gastronomy;
    const cash = (await api.bootstrap()).cashSession!;
    await api.closeCashSession({
      countedAmountMinor: cash.expectedAmountMinor - 30000,
      closingFloatAmountMinor: 1250000,
      force: true,
      reason: "Prueba de diferencia por turno",
      authorizerPin: "748259",
    });
  });
  await page.reload();
  await expect(total).toHaveText(ars(192600));
  await checkCash(2, "Cerrada", 34700, ars(34400), ars(-300));
  await checkCash(1, "Cerrada", 66500, ars(66500), ars(0));
  await expect(difference).toHaveText(ars(-300));
});
