import { launchConfiguredPos } from "./pos-fixture";
import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { DesktopApi } from "../../packages/contracts/src";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-reopen-order-"));
  app = await launchConfiguredPos({ args: ["apps/desktop-shell", `--user-data-dir=${profile}`], cwd: process.cwd() });
  page = await app.firstWindow();
  page.setDefaultTimeout(8_000);
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible({ timeout: 90_000 });
  expect(resolve(await app.evaluate(({ app }) => app.getPath("userData")))).toBe(resolve(profile));
  expect(basename(profile)).toMatch(/^gastronomy-reopen-order-/);
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((window) => window.destroy()));
  await app?.close();
  if (profile) {
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-reopen-order-"))
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

type Kind = "DINE_IN" | "TAKEAWAY";
async function paidOrder(kind: Kind, method: "CASH" | "TRANSFER" = "CASH") {
  return page.evaluate(async ({ kind, method }) => {
    const api = window.gastronomy;
    const session = await api.openCashSession({ openingAmountMinor: 2_000_000 });
    const data = await api.bootstrap();
    const table = kind === "DINE_IN" ? await api.ensureTable({ number: 91 }) : null;
    const draft = await api.createOrder({
      type: kind,
      tableId: table?.id,
      waiterUserId: kind === "DINE_IN" ? data.currentUser.id : undefined,
      customerName: kind === "TAKEAWAY" ? "Retiro reapertura QA" : undefined,
      customerPhone: kind === "TAKEAWAY" ? "1155559191" : undefined,
    });
    const product = data.products.find((candidate) => candidate.code === "MUZG") ?? data.products.find((candidate) => candidate.active)!;
    await api.addOrderItem({ orderId: draft.id, productId: product.id });
    const confirmed = await api.confirmOrder({ orderId: draft.id });
    const paid = await api.completeOrder({
      orderId: confirmed.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: method, amountMinor: confirmed.totalMinor }],
    });
    return {
      order: paid,
      table,
      session,
      totalMinor: confirmed.totalMinor,
      productsAfterSale: (await api.bootstrap()).products,
      cashBefore: await api.getCashSessionReport({ cashSessionId: session.id }),
    };
  }, { kind, method });
}

async function reopen(data: Awaited<ReturnType<typeof paidOrder>>, undoPayment = false) {
  return page.evaluate(async ({ data, undoPayment }) => window.gastronomy.reopenOrder({
    orderId: data.order.id,
    expectedVersion: data.order.version!,
    undoPayment,
    reason: "Corrección QA: pedido cerrado por error",
    authorizerPin: "748259",
    idempotencyKey: `reopen-${data.order.id}-${undoPayment}`,
  }), { data, undoPayment });
}

test("reabre mesa conservando cobro, pedido e inventario, y mantiene el mismo identificador", async () => {
  const data = await paidOrder("DINE_IN");
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("button", { name: "Ver historial", exact: true }).click();
  await page.getByRole("button", { name: `Ver pedido #${data.order.number}`, exact: true }).click();
  const editor = page.getByRole("dialog", { name: `Pedido #${data.order.number} · Salón`, exact: true });
  await editor.getByRole("button", { name: "Deshacer cierre", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Deshacer cierre", exact: true });
  await dialog.getByLabel("Motivo", { exact: true }).fill("La mesa sigue atendida");
  await dialog.getByLabel("PIN de autorización", { exact: true }).fill("748259");
  await dialog.getByRole("button", { name: "Confirmar reapertura", exact: true }).click();
  await expect(dialog).toBeHidden();
  const reopened = await page.evaluate((id) => window.gastronomy.getOrder({ orderId: id }), data.order.id);
  expect(reopened.id).toBe(data.order.id);
  expect(reopened.type).toBe("DINE_IN");
  expect(reopened.tableId).toBe(data.table!.id);
  expect(reopened.paymentStatus).toBe("PAID");
  expect(reopened.totalMinor).toBe(data.totalMinor);
  expect(reopened.operationalStatus).toBe("IN_PREPARATION");
  const after = await page.evaluate(async (id) => {
    const order = await window.gastronomy.getOrder({ orderId: id });
    return { order, bootstrap: await window.gastronomy.bootstrap() };
  }, data.order.id);
  expect(after.order.id).toBe(data.order.id);
  expect(after.bootstrap.tables.find((table) => table.id === data.table!.id)?.currentOrderId).toBe(data.order.id);
  expect(after.bootstrap.products).toEqual(data.productsAfterSale);
  expect(after.bootstrap.orders.find((order) => order.id === data.order.id)?.id).toBe(data.order.id);
  await editor.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Abrir pedido de mesa 91", exact: true })).toBeVisible();
});

test("no ocupa una mesa que ya tiene otro pedido abierto", async () => {
  const closed = await paidOrder("DINE_IN");
  const competing = await page.evaluate(async ({ tableId }) => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    const order = await api.createOrder({ type: "DINE_IN", tableId, waiterUserId: bootstrap.currentUser.id });
    const product = bootstrap.products.find((candidate) => candidate.active)!;
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    return api.confirmOrder({ orderId: order.id });
  }, { tableId: closed.table!.id });
  let error = "";
  try { await reopen(closed); } catch (caught) { error = String(caught); }
  expect(error).toMatch(/mesa|ocupad|pedido/i);
  const state = await page.evaluate(async ({ oldId, currentId, tableId }) => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    return { oldOrder: await api.getOrder({ orderId: oldId }), currentOrder: await api.getOrder({ orderId: currentId }), table: bootstrap.tables.find((candidate) => candidate.id === tableId) };
  }, { oldId: closed.order.id, currentId: competing.id, tableId: closed.table!.id });
  expect(state.oldOrder.operationalStatus).toBe("DELIVERED");
  expect(state.oldOrder.paymentStatus).toBe("PAID");
  expect(state.currentOrder.operationalStatus).toBe("IN_PREPARATION");
  expect(state.table?.currentOrderId).toBe(competing.id);
});

for (const method of ["CASH", "TRANSFER"] as const) {
  test(`reabre retiro y deshace el cobro ${method} sólo en el turno original`, async () => {
    const data = await paidOrder("TAKEAWAY", method);
    const reopened = await reopen(data, true);
    expect(reopened.id).toBe(data.order.id);
    expect(reopened.type).toBe("TAKEAWAY");
    expect(reopened.paymentStatus).not.toBe("PAID");
    expect(reopened.totalMinor).toBe(data.totalMinor);
    const after = await page.evaluate(async ({ id, sessionId }) => ({
      order: await window.gastronomy.getOrder({ orderId: id }),
      cash: await window.gastronomy.getCashSessionReport({ cashSessionId: sessionId }),
      current: (await window.gastronomy.bootstrap()).cashSession,
    }), { id: data.order.id, sessionId: data.session.id });
    expect(after.order.id).toBe(data.order.id);
    expect(after.order.paymentStatus).not.toBe("PAID");
    const cashDelta = after.cash.session.expectedAmountMinor - data.cashBefore.session.expectedAmountMinor;
    expect(cashDelta).toBe(method === "CASH" ? -data.totalMinor : 0);
    expect(after.cash.totals.refundsMinor).toBe(0);
    expect(after.current!.id).toBe(data.session.id);

    if (method === "CASH") {
      const paidAgain = await page.evaluate(async ({ orderId, totalMinor }) => window.gastronomy.payOrder({
        orderId,
        payments: [{ methodCode: "TRANSFER", amountMinor: totalMinor }],
        idempotencyKey: "reopen-repay-transfer",
      }), { orderId: data.order.id, totalMinor: data.totalMinor });
      expect(paidAgain.paymentStatus).toBe("PAID");
      const report = await page.evaluate((id) => window.gastronomy.getCashSessionReport({ cashSessionId: id }), data.session.id);
      expect(report.totals.salesMinor).toBe(data.cashBefore.totals.salesMinor);
      expect(report.totals.refundsMinor).toBe(0);
      expect(report.session.expectedAmountMinor).toBe(data.session.openingAmountMinor);
    }
  });
}

test("la API rechaza deshacer el pago tras cerrar turno, incluso al abrir otro en la misma fecha", async () => {
  const data = await paidOrder("TAKEAWAY", "CASH");
  const reopened = await reopen(data, false);
  expect(reopened.paymentStatus).toBe("PAID");
  const outcome = await page.evaluate(async ({ orderId, version, sessionId }) => {
    const api = window.gastronomy;
    await api.updateOrderStatus({ orderId, status: "DELIVERED" });
    await api.closeCashSession({ countedAmountMinor: 2_000_000, closingFloatAmountMinor: 0, force: true, reason: "Cierre QA", authorizerPin: "748259" });
    const next = await api.openCashSession({ openingAmountMinor: 2_000_000 });
    let error = "";
    try {
      await api.reopenOrder({ orderId, expectedVersion: version, undoPayment: true,
        reason: "No permitir corrección en otro turno", authorizerPin: "748259", idempotencyKey: "wrong-original-shift" });
    } catch (caught) { error = String(caught); }
    return { error, next, old: await api.getCashSessionReport({ cashSessionId: sessionId }), order: await api.getOrder({ orderId }) };
  }, { orderId: data.order.id, version: reopened.version!, sessionId: data.session.id });
  expect(outcome.next.businessDate).toBe(data.session.businessDate);
  expect(outcome.error).toMatch(/turno|caja|sesión|sesion/i);
  expect(outcome.order.paymentStatus).toBe("PAID");
  expect(outcome.old.session.expectedAmountMinor).toBe(data.cashBefore.session.expectedAmountMinor);
});

test("Historial Pedidos permite deshacer el cierre, anular el cobro y corregir el consumo", async () => {
  const data = await paidOrder("TAKEAWAY", "TRANSFER");
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  await page.getByRole("button", { name: "Ver historial", exact: true }).click();
  const row = page.locator(`tr[data-order-id="${data.order.id}"]`);
  await expect(row).toBeVisible();
  await row.click();
  const editor = page.getByRole("dialog", { name: new RegExp(`Pedido #${data.order.number}`) });
  await editor.getByRole("button", { name: "Deshacer cierre", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Deshacer cierre", exact: true });
  await dialog.getByLabel("Motivo", { exact: true }).fill("Corrección del retiro");
  await dialog.getByLabel("PIN de autorización", { exact: true }).fill("748259");
  await expect(dialog.getByRole("checkbox", { name: "Deshacer también el cobro registrado", exact: true })).not.toBeChecked();
  await dialog.getByRole("button", { name: "Confirmar reapertura", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(editor.getByRole("button", { name: "Deshacer cobro", exact: true })).toBeVisible();
  expect((await page.evaluate(async (id) => window.gastronomy.getOrder({ orderId: id }), data.order.id)).paymentStatus).toBe("PAID");
  await editor.getByRole("button", { name: "Deshacer cobro", exact: true }).click();
  const paymentDialog = page.getByRole("dialog", { name: "Deshacer cobro", exact: true });
  await paymentDialog.getByLabel("Motivo", { exact: true }).fill("Cobro registrado por error en el mismo turno");
  await paymentDialog.getByLabel("PIN de autorización", { exact: true }).fill("748259");
  await paymentDialog.getByRole("button", { name: "Deshacer cobro", exact: true }).click();
  await expect(paymentDialog).toHaveCount(0);
  const unpaid = await page.evaluate(async (id) => window.gastronomy.getOrder({ orderId: id }), data.order.id);
  expect(unpaid.paymentStatus).toBe("UNPAID");
  await editor.getByRole("button", { name: `Sumar una unidad de ${unpaid.items[0]!.productNameSnapshot}`, exact: true }).click();
  await expect.poll(async () =>
    (await page.evaluate((id) => window.gastronomy.getOrder({ orderId: id }), data.order.id)).items[0]?.quantity
  ).toBe(2);
  const result = await page.evaluate(async ({ orderId, sessionId }) => {
    const api = window.gastronomy;
    const order = await api.getOrder({ orderId });
    const closed = await api.completeOrder({
      orderId, finalStatus: "DELIVERED",
      payments: [{ methodCode: "TRANSFER", amountMinor: order.totalMinor }],
    });
    return { closed, report: await api.getCashSessionReport({ cashSessionId: sessionId }) };
  }, { orderId: data.order.id, sessionId: data.session.id });
  expect(result.closed.id).toBe(data.order.id);
  expect(result.closed.operationalStatus).toBe("DELIVERED");
  expect(result.closed.totalMinor).toBe(data.totalMinor * 2);
  expect(result.report.totals.salesMinor).toBe(data.totalMinor * 2);
  expect(result.report.totals.refundsMinor).toBe(0);
});

test("un PIN inválido no cambia el pedido ni el cobro", async () => {
  const data = await paidOrder("TAKEAWAY", "CASH");
  let error = "";
  try {
    await page.evaluate(async ({ id, version }) => window.gastronomy.reopenOrder({
      orderId: id, expectedVersion: version!, undoPayment: true,
      reason: "PIN incorrecto de QA", authorizerPin: "0000", idempotencyKey: "bad-pin-reopen",
    }), { id: data.order.id, version: data.order.version });
  } catch (caught) { error = String(caught); }
  expect(error).toMatch(/PIN|autoriz/i);
  const after = await page.evaluate((id) => window.gastronomy.getOrder({ orderId: id }), data.order.id);
  expect(after.paymentStatus).toBe("PAID");
  expect(after.operationalStatus).toBe("DELIVERED");
});
