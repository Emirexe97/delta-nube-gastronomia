import { launchConfiguredPos } from "./pos-fixture";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-cash-split-shift-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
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
      !basename(profile).startsWith("gastronomy-cash-split-shift-")
    ) {
      throw new Error("Unsafe disposable profile cleanup");
    }
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("separa reintegro y recobro entre turnos en informes y Ventas de Caja", async () => {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const sessionA = await api.openCashSession({ openingAmountMinor: 500_000 });
    const product = (await api.bootstrap()).products.find((row) => row.active)!;
    let order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Recobro entre turnos",
      customerPhone: "1155554500",
    });
    order = await api.addOrderItem({ orderId: order.id, productId: product.id });
    const item = order.items[0]!;
    if (item.unitPriceMinorSnapshot !== 450_000) {
      order = await api.updateOrderItemPrice({
        orderId: order.id,
        itemId: item.id,
        unitPriceMinor: 450_000,
        authorizerPin: "748259",
      });
    }
    order = await api.confirmOrder({ orderId: order.id });
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: 450_000 }],
    });
    // A handed-over order can receive a later refund without becoming an
    // operationally open order or preventing drawer close.
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
    const paid = await api.getOrder({ orderId: order.id });
    await api.refundPayment({
      orderId: order.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: 225_000,
      reason: "Reintegro parcial antes del cierre",
      authorizerPin: "748259",
    });
    await api.closeCashSession({
      countedAmountMinor: (await api.bootstrap()).cashSession!.expectedAmountMinor,
    });
    const sessionB = await api.openCashSession({ openingAmountMinor: 0 });
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: 225_000 }],
    });
    const reportA = await api.getCashSessionReport({ cashSessionId: sessionA.id });
    const reportB = await api.getCashSessionReport({ cashSessionId: sessionB.id });
    return {
      orderId: order.id,
      orderNumber: order.number,
      sessionAId: sessionA.id,
      sessionANumber: sessionA.number,
      sessionBId: sessionB.id,
      sessionBNumber: sessionB.number,
      reportA,
      reportB,
    };
  });

  // Cash-session sales totals are net of refunds attributed to that session.
  expect(fixture.reportA.session.id).toBe(fixture.sessionAId);
  expect(fixture.reportA.totals.salesMinor).toBe(225_000);
  expect(fixture.reportA.totals.refundsMinor).toBe(225_000);
  expect(fixture.reportA.orders.map(({ id, paidMinor }) => [id, paidMinor])).toEqual([[fixture.orderId, 225_000]]);
  expect(fixture.reportA.byPaymentMethod.map(({code, amountMinor}) => [code, amountMinor])).toEqual([["CASH", 225_000]]);
  expect(fixture.reportB.session.id).toBe(fixture.sessionBId);
  expect(fixture.reportB.totals.salesMinor).toBe(225_000);
  expect(fixture.reportB.totals.refundsMinor).toBe(0);
  expect(fixture.reportB.orders.map(({ id, paidMinor }) => [id, paidMinor])).toEqual([[fixture.orderId, 225_000]]);
  expect(fixture.reportB.byPaymentMethod.map(({code, amountMinor}) => [code, amountMinor])).toEqual([["TRANSFER", 225_000]]);

  await page.reload();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: "Ventas", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ventas cobradas del turno" })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: `#${fixture.orderNumber}` });
  await expect(row).toHaveCount(1);
  await expect(row.getByRole("cell").last()).toHaveText(/^\$\s*2\.250$/);
  await expect(row.getByRole("cell").nth(3)).toHaveText("Transferencia");
  await expect(page.getByText(/^Total cobrado: \$\s*2\.250$/)).toBeVisible();
  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  const summaryRow = page.getByRole("table", { name: "Últimos pedidos con pago" }).getByRole("row").filter({ hasText: "Recobro entre turnos" });
  await expect(summaryRow.getByRole("cell").last()).toHaveText(/^\$\s*2\.250$/);
  await expect(summaryRow.getByRole("cell").nth(3)).toHaveText("Transferencia");
});
