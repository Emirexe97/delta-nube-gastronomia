import { launchConfiguredPos } from "./pos-fixture";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { basename, dirname, join, resolve } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

const profilePrefix = "gastronomy-secondary-operation-dialogs-";
const authorizerPin = "748259";
let app: ElectronApplication;
let page: Page;
let profile = "";

const moneyDigits = (amountMinor: number) =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
    .format(amountMinor / 100)
    .replace(/\D/g, "");

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), profilePrefix));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
    env: { ...process.env, GASTRONOMY_E2E_BACKGROUND: "1" },
  });
  page = await app.firstWindow();
  expect(
    resolve(await app.evaluate(({ app: electron }) => electron.getPath("userData"))).toLowerCase(),
  ).toBe(resolve(profile).toLowerCase());
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith(profilePrefix)
    ) {
      throw new Error("Unsafe disposable profile cleanup");
    }
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("separa identidad y credenciales del usuario y cancelar no crea una cuenta", async () => {
  const before = await page.evaluate(async () => (await window.gastronomy.bootstrap()).users);
  await page.getByRole("link", { name: "Usuarios", exact: true }).click();
  await page.getByRole("button", { name: "Nuevo usuario", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Nuevo usuario" });
  await expect(dialog.getByRole("heading", { name: "Identidad y acceso" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Credencial personal" })).toBeVisible();
  await expect(dialog.getByLabel("Nombre completo", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("PIN del usuario", { exact: true })).toBeVisible();
  await expect(dialog.getByLabel("PIN de autorización", { exact: true })).toBeVisible();
  expect(await dialog.locator(".op-section").count()).toBe(2);

  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(async () => (await window.gastronomy.bootstrap()).users)).toEqual(before);
});

test("muestra ambos sentidos del neto con importes reales y cancelar deja rendiciones pendientes", async () => {
  const fixture = await page.evaluate(async (pin) => {
    const api = window.gastronomy;
    const initial = await api.bootstrap();
    await api.saveSettings({
      ...initial.settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: true,
      deliveryDriverPaymentMode: "ACCUMULATED",
    });
    const cashSession = await api.openCashSession({ openingAmountMinor: 800_000 });
    const drivers = await Promise.all(
      ["QA Positivo", "QA Negativo"].map((fullName) =>
        api.createDriver({ fullName, authorizerPin: pin }),
      ),
    );
    const deliveries = await Promise.all(
      drivers.map(async (driver, index) => {
        const order = await api.createOrder({
          type: "DELIVERY",
          customerName: `Cliente QA ${index + 1}`,
          customerPhone: `115551-${8200 + index}`,
          deliveryAddress: `Dirección QA ${index + 1}`,
          deliveryFeeMinor: 200_000,
          driverUserId: driver.id,
        });
        await api.addOrderItem({ orderId: order.id, productId: initial.products[0]!.id });
        const confirmed = await api.confirmOrder({ orderId: order.id });
        await api.completeOrder({
          orderId: order.id,
          finalStatus: "DELIVERED",
          collectedByDriver: index === 0,
          payments: [{ methodCode: index === 0 ? "CASH" : "TRANSFER", amountMinor: confirmed.totalMinor }],
        });
        return order.id;
      }),
    );
    const ledger = (await api.bootstrap()).deliveryLedger.filter((row) => deliveries.includes(row.orderId));
    return { cashSessionId: cashSession.id, deliveries, ledger };
  }, authorizerPin);

  const positive = fixture.ledger.find((row) => row.direction === "DRIVER_OWES_BUSINESS");
  const negative = fixture.ledger.find((row) => row.direction === "BUSINESS_OWES_DRIVER");
  expect(positive, "fixture should include an amount owed to the business").toBeTruthy();
  expect(negative, "fixture should include an amount owed to the driver").toBeTruthy();

  await page.reload();
  await page.getByRole("link", { name: "Repartidores", exact: true }).click();
  const ledgerTable = page.locator(".rep-movements");
  const beforeReview = await page.evaluate(async (ids) => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    const report = await api.getCashSessionReport({ cashSessionId: bootstrap.cashSession!.id });
    return {
      ledger: bootstrap.deliveryLedger.filter((row) => ids.includes(row.orderId)),
      totals: report.totals,
      cashSessionId: bootstrap.cashSession!.id,
    };
  }, fixture.deliveries);
  const reviewRow = async (
    row: NonNullable<typeof positive>,
    netLabel: string,
    impact: string,
  ) => {
    for (const visibleRow of await ledgerTable.locator("tr[data-ledger-id]").all()) {
      const checkbox = visibleRow.getByRole("checkbox");
      if (await checkbox.isChecked()) await checkbox.uncheck();
    }
    await expect(ledgerTable.locator('input[type="checkbox"]:checked')).toHaveCount(0);
    const item = ledgerTable.locator(`tr[data-ledger-id="${row.id}"]`);
    const selection = item.getByRole("checkbox");
    await selection.check();
    await expect(selection).toBeChecked();
    await expect(ledgerTable.locator('input[type="checkbox"]:checked')).toHaveCount(1);
    await page.locator(".rep-settle").click();
    const review = page.getByRole("dialog", { name: "Revisar pago o rendición" });
    for (const title of [
      "Resumen de movimientos",
      "Detalle seleccionado",
      "Datos de liquidación",
      "Autorización",
    ]) {
      await expect(review.getByRole("heading", { name: title, exact: true })).toBeVisible();
    }
    const metrics = review.locator(".op-metric");
    await expect(metrics).toHaveCount(3);
    await expect(metrics.nth(0)).toContainText("Repartidor rinde al negocio");
    await expect(metrics.nth(1)).toContainText("Negocio paga al repartidor");
    await expect(metrics.nth(2)).toContainText(netLabel);
    const values = await metrics.locator("strong").allTextContents();
    expect(values[0]!.replace(/\D/g, "")).toBe(moneyDigits(row.direction === "DRIVER_OWES_BUSINESS" ? row.amountDueMinor : 0));
    expect(values[1]!.replace(/\D/g, "")).toBe(moneyDigits(row.direction === "BUSINESS_OWES_DRIVER" ? row.amountDueMinor : 0));
    expect(values[2]!.replace(/\D/g, "")).toBe(moneyDigits(row.amountDueMinor));
    await expect(review.locator(".op-note")).toContainText(impact);
    await review.getByLabel("Motivo", { exact: true }).fill("QA revisión reversible");
    await review.getByLabel("PIN de autorización", { exact: true }).fill(authorizerPin);
    const reviewButton = review.getByRole("button", { name: "Revisar liquidación" });
    await expect(reviewButton).toBeEnabled();
    await reviewButton.click();
    const confirmation = page.getByRole("dialog", { name: "Confirmar movimiento de caja" });
    await expect(confirmation.locator(".op-metric")).toHaveCount(3);
    const impactNote = confirmation.locator(".op-note").filter({ hasText: "Medio elegido:" });
    await expect(impactNote).toHaveCount(1);
    await expect(impactNote).toContainText(impact);
    await confirmation.getByRole("button", { name: "Volver a revisar" }).click();
    await review.getByRole("button", { name: "Volver", exact: true }).click();
    await expect(review).toBeHidden();
  };

  await reviewRow(positive!, "Saldo neto a favor del negocio", "ingresa");
  await reviewRow(negative!, "Saldo neto a favor del repartidor", "sale");
  const after = await page.evaluate(async ({ ids, cashSessionId }) => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    const report = await api.getCashSessionReport({ cashSessionId });
    return {
      ledger: bootstrap.deliveryLedger.filter((row) => ids.includes(row.orderId)),
      cashSession: bootstrap.cashSession,
      report: { session: report.session, totals: report.totals },
    };
  }, { ids: fixture.deliveries, cashSessionId: fixture.cashSessionId });
  expect(after.ledger.map((row) => row.status)).toEqual(["PENDING", "PENDING"]);
  expect(after.cashSession?.id).toBe(beforeReview.cashSessionId);
  expect(after.report.session.id).toBe(beforeReview.cashSessionId);
  expect(after.report.totals).toEqual(beforeReview.totals);

  await page.evaluate(async ({ ledgerIds, pin }) => {
    for (const ledgerId of ledgerIds) {
      await window.gastronomy.settleDelivery({
        ledgerIds: [ledgerId],
        reason: "Preparar regresión de dirección de reversión",
        authorizerPin: pin,
        paymentMethodCode: "TRANSFER",
      });
    }
  }, { ledgerIds: fixture.ledger.map((row) => row.id), pin: authorizerPin });
  await page.reload();
  await page.getByRole("link", { name: "Repartidores", exact: true }).click();
  for (const row of [positive!, negative!]) {
    const item = page.locator(`.rep-movements tr[data-ledger-id="${row.id}"]`);
    await item.getByRole("button", { name: `Revertir liquidación del pedido ${row.orderNumber}` }).click();
    const reversal = page.getByRole("dialog", { name: "Revertir liquidación del repartidor" });
    await expect(reversal.locator(".op-metric")).toContainText(
      row.direction === "DRIVER_OWES_BUSINESS"
        ? "El negocio debe devolver al repartidor"
        : "El repartidor debe devolver al negocio",
    );
    expect((await reversal.locator(".op-metric strong").innerText()).replace(/\D/g, ""))
      .toBe(moneyDigits(row.amountDueMinor));
    await reversal.getByRole("button", { name: "Cancelar" }).click();
    await expect(reversal).toBeHidden();
  }
  const finalLedger = await page.evaluate(async (ids) =>
    (await window.gastronomy.bootstrap()).deliveryLedger.filter((row) => ids.includes(row.orderId)),
  fixture.deliveries);
  expect(finalLedger.map((row) => row.status)).toEqual(["SETTLED", "SETTLED"]);
});
