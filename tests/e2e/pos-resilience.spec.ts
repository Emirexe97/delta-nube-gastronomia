import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CompleteOrderInput } from "../../packages/contracts/src";
import {
  activate,
  business,
  checkProfile,
  checkRecovery,
  cutPower,
  interruptCharge,
  launch,
  pilot,
  prefix,
  selectCopy,
  stop,
  type Pos,
} from "./pos-resilience-fixture";

async function startShift(page: Page) {
  return page.evaluate(async (business) => {
    const api = window.gastronomy;
    const { settings, currentUser } = await api.bootstrap();
    await api.saveSettings({
      ...settings,
      businessName: business,
      stockEnabled: true,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: true,
      deliveryDriverPaymentMode: "ACCUMULATED",
    });
    const category = await api.createCategory({ name: "Especiales QA", stockControlEnabled: true });
    // Use the current price books: legacy prices combine delivery and pickup.
    const approval = { reason: "Listas de prueba", authorizerPin: "748259" };
    await api.savePriceBook({ ...approval, name: "Retiro QA", adjustmentBps: 0 });
    const catalog = await api.savePriceBook({ ...approval, name: "Delivery QA", adjustmentBps: 0 });
    const pickup = catalog.books.find((b) => b.name === "Retiro QA")!.id;
    const courier = catalog.books.find((b) => b.name === "Delivery QA")!.id;
    await api.assignPriceBooks({
      ...approval,
      assignments: { SALON: catalog.assignments.SALON, TAKEAWAY: pickup, DELIVERY: courier },
    });
    const product = await api.createProduct({
      categoryId: category.id,
      name: "Tostado Jacarandá",
      code: "JAC-QA",
      stockMinor: 20_000,
      prices: [],
      priceBook: { baseMinor: 450_000, overrides: { [pickup]: 400_000, [courier]: 500_000 } },
    });
    const customer = await api.createCustomer({
      name: "Cliente Jacarandá",
      phone: "1155550421",
      address: "Calle Prueba 123",
      notes: "Sin sal",
    });
    const driver = await api.createDriver({ fullName: "Repartidor Jacarandá", authorizerPin: "748259" });
    const cash = await api.openCashSession({ openingAmountMinor: 1_000_000 });
    const table = await api.ensureTable({ number: 7 });
    const meal = await api.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: currentUser.id,
      diningGuests: 2,
    });
    const delivery = await api.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: "Calle Prueba 123",
      deliveryFeeMinor: 120_000,
      driverUserId: driver.id,
    });
    for (const orderId of [meal.id, delivery.id]) {
      await api.addOrderItem({ orderId, productId: product.id, quantity: 2 });
      await api.confirmOrder({ orderId });
    }
    await api.updateOrderStatus({ orderId: delivery.id, status: "READY" });
    await api.updateOrderStatus({ orderId: delivery.id, status: "OUT_FOR_DELIVERY" });
    return {
      cashSessionId: cash.id,
      mealId: meal.id,
      deliveryId: delivery.id,
      productId: product.id,
      customerId: customer.id,
      driverId: driver.id,
    };
  }, business);
}
type Shift = Awaited<ReturnType<typeof startShift>>;

async function checkOpen(page: Page, shift: Shift, paid: boolean) {
  const data = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(data.cashSession).toMatchObject({
    id: shift.cashSessionId,
    status: "OPEN",
    expectedAmountMinor: paid ? 1_900_000 : 1_000_000,
    salesTotalMinor: paid ? 900_000 : 0,
  });
  expect(data.products.find((p) => p.id === shift.productId)?.stockMinor).toBe(16_000);
  const product = data.products.find((p) => p.id === shift.productId)!;
  expect(Object.fromEntries(product.prices.map((p) => [p.priceListCode, p.amountMinor]))).toMatchObject({
    SALON: 450_000,
    TAKEAWAY: 400_000,
    DELIVERY: 500_000,
  });
  expect(data.orders.find((o) => o.id === shift.deliveryId)).toMatchObject({
    deliveryFeeMinor: 120_000,
    items: [{ unitPriceMinorSnapshot: 500_000, quantity: 2 }],
  });
  expect(data.tables.find((t) => t.number === 7)?.currentOrderId).toBe(paid ? null : shift.mealId);
  const table = data.orders.find((o) => o.id === shift.mealId)!;
  expect(table).toMatchObject({
    totalMinor: 900_000,
    paymentStatus: paid ? "PAID" : "UNPAID",
    operationalStatus: paid ? "DELIVERED" : "IN_PREPARATION",
  });
  expect(table.payments).toHaveLength(paid ? 1 : 0);
  expect(
    data.cashSession!.movements!.filter((m) => m.type === "SALE" && m.orderId === shift.mealId),
  ).toHaveLength(paid ? 1 : 0);
  expect(data.orders.find((o) => o.id === shift.deliveryId)).toMatchObject({
    operationalStatus: "OUT_FOR_DELIVERY",
    driverUserId: shift.driverId,
    customerId: shift.customerId,
    totalMinor: 1_120_000,
    paymentStatus: "UNPAID",
  });
  return table.payments[0]?.id;
}

async function finishOffline(page: Page, shift: Shift) {
  const result = await page.evaluate(async (shift) => {
    const api = window.gastronomy;
    await api.completeOrder({
      orderId: shift.deliveryId,
      finalStatus: "DELIVERED",
      collectedByDriver: false,
      payments: [{ methodCode: "TRANSFER", amountMinor: 1_120_000 }],
    });
    const ledger = (await api.bootstrap()).deliveryLedger.find((row) => row.orderId === shift.deliveryId)!;
    await api.settleDelivery({
      ledgerIds: [ledger.id],
      paymentMethodCode: "CASH",
      authorizerPin: "748259",
      reason: "Pago del envío QA",
    });
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Retiro sin conexión",
      customerPhone: "1155550422",
    });
    await api.addOrderItem({ orderId: order.id, productId: shift.productId });
    await api.confirmOrder({ orderId: order.id });
    return { amountDue: ledger.amountDueMinor, orderId: order.id };
  }, shift);
  expect(result.amountDue).toBe(120_000);
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  await page.getByRole("row").filter({ hasText: "Retiro sin conexión" }).click();
  await page
    .getByRole("dialog", { name: /Pedido #/ })
    .getByRole("button", { name: "Entregar", exact: true })
    .click();
  const payment = page.getByRole("dialog", { name: "Cobrar y entregar", exact: true });
  // Exercise a real transition after the renderer has mounted. Reloading while
  // offline can miss the offline event. The local authority is still stopped.
  await page.context().setOffline(false);
  await expect(payment).toBeVisible();
  await page.context().setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await payment.getByRole("button", { name: "Cobrar y entregar", exact: true }).click();
  await expect(payment).toBeHidden();
  expect(
    await page.evaluate((orderId) => window.gastronomy.getOrder({ orderId }), result.orderId),
  ).toMatchObject({
    operationalStatus: "DELIVERED",
    paymentStatus: "PAID",
    paidMinor: 400_000,
  });
  // Independent count: $10,000 + $9,000 - $1,200 driver + $4,000.
  const closed = await page.evaluate(() =>
    window.gastronomy.closeCashSession({
      countedAmountMinor: 2_180_000,
      closingFloatAmountMinor: 1_000_000,
    }),
  );
  expect(closed).toMatchObject({
    status: "CLOSED",
    salesTotalMinor: 2_420_000,
    expectedAmountMinor: 2_180_000,
    differenceMinor: 0,
    cashExpenseMinor: 120_000,
  });
}

async function snapshot(page: Page, shift: Shift) {
  return page.evaluate(async (shift) => {
    const api = window.gastronomy;
    const data = await api.bootstrap();
    const report = await api.getCashSessionReport({ cashSessionId: shift.cashSessionId });
    const history = await api.listCashSessionHistory();
    const customer = await api.getCustomerProfile({ customerId: shift.customerId, page: 1, pageSize: 10 });
    const delivery = await api.getDeliveryHistory({ scope: "ALL" });
    return {
      settings: data.settings,
      products: data.products,
      categories: data.categories,
      priceBooks: await api.getPriceBooks(),
      customer,
      driver: data.users.find((u) => u.id === shift.driverId),
      tables: data.tables,
      history,
      report,
      delivery,
      open: data.cashSession,
    };
  }, shift);
}

async function backupTab(page: Page) {
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await page.getByRole("tab", { name: "Copias de seguridad", exact: true }).click();
}

test("cortes en salón y cobro, venta sin red y restauración en otra instalación", async ({}, info) => {
  test.setTimeout(240_000);
  const source = await mkdtemp(join(tmpdir(), prefix));
  const profiles = [source];
  let pos: Pos | undefined;
  let closeAuthority: (() => void) | undefined;
  try {
    const target = await mkdtemp(join(tmpdir(), prefix));
    profiles.push(target);
    const local = await pilot(source, target);
    closeAuthority = local.stop;
    pos = await launch(source, local.origin, false);
    const sourceId = await activate(pos.page, local.original);
    const shift = await startShift(pos.page);
    await checkOpen(pos.page, shift, false);
    await cutPower(pos);

    // A database backup is not a license transfer. The second installation
    // must have its own valid authorization before it can restore anything.
    pos = await launch(target, local.origin, false);
    await expect(
      pos.page.evaluate((input) => window.gastronomy.signInLicenseAccount(input), local.original),
    ).rejects.toThrow(/no puede activarse en esta instalación/i);
    const targetId = await activate(pos.page, local.replacement);
    expect(targetId).not.toBe(sourceId);
    await pos.page.evaluate(() =>
      window.gastronomy.createCustomer({ name: "Sólo en destino", phone: "1155550423" }),
    );
    await stop(pos);
    closeAuthority();
    closeAuthority = undefined;

    pos = await launch(source, local.origin, true);
    await checkOpen(pos.page, shift, false);
    await pos.page.getByRole("link", { name: "Pedidos", exact: true }).click();
    await expect(pos.page.getByRole("row").filter({ hasText: "Cliente Jacarandá" })).toBeVisible();
    await pos.page.screenshot({ path: info.outputPath("pedidos-recuperados.png"), animations: "disabled" });
    const command: CompleteOrderInput = {
      orderId: shift.mealId,
      cashSessionId: shift.cashSessionId,
      finalStatus: "DELIVERED",
      idempotencyKey: randomUUID(),
      payments: [{ methodCode: "CASH", amountMinor: 900_000 }],
    };
    await interruptCharge(pos, command, "before");
    pos = await launch(source, local.origin, true);
    await checkOpen(pos.page, shift, false);
    await interruptCharge(pos, command, "after");
    pos = await launch(source, local.origin, true);
    const paymentId = await checkOpen(pos.page, shift, true);
    const retried = await pos.page.evaluate((input) => window.gastronomy.completeOrder(input), command);
    expect(retried.payments.map((p) => p.id)).toEqual([paymentId]);
    // Even a fresh command (as from another click after restarting) must not collect twice.
    await expect(
      pos.page.evaluate((input) => window.gastronomy.completeOrder(input), {
        ...command,
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toThrow(/entregado|entregó|cerrado|entregar|cobrado/i);
    expect(await checkOpen(pos.page, shift, true)).toBe(paymentId);
    await finishOffline(pos.page, shift);
    const original = await snapshot(pos.page, shift);
    expect(original.open).toBeNull();
    expect(original.products.find((p) => p.id === shift.productId)).toMatchObject({
      code: "JAC-QA",
      stockMinor: 15_000,
    });
    expect(original.customer.customer).toMatchObject({ name: "Cliente Jacarandá", notes: "Sin sal" });
    expect(original.settings).toMatchObject({
      businessName: business,
      stockEnabled: true,
      deliverySettlementEnabled: true,
    });
    expect(original.history).toHaveLength(1);
    expect(original.report.totals).toMatchObject({ salesMinor: 2_420_000, orderCount: 3 });
    expect(original.delivery.deliveryLedger).toMatchObject([
      { status: "SETTLED", settledAmountMinor: 120_000 },
    ]);
    const backup = join(source, "comercio.sqlite");
    await selectCopy(pos, backup, true);
    await pos.page.reload();
    await backupTab(pos.page);
    await pos.page.getByRole("button", { name: "Crear copia local", exact: true }).click();
    await expect(pos.page.getByRole("status").filter({ hasText: "Copia creada" })).toContainText(
      "comercio.sqlite",
    );
    const bytes = await readFile(backup);
    await stop(pos);

    pos = await launch(target, local.origin, true);
    const copy = join(target, "copia-origen.sqlite");
    await writeFile(copy, bytes);
    expect(await pos.page.evaluate(() => window.gastronomy.listCashSessionHistory())).toEqual([]);
    const corrupt = join(target, "incompleta.sqlite");
    await writeFile(corrupt, bytes.subarray(0, 64));
    await selectCopy(pos, corrupt, false);
    await expect(pos.page.evaluate(() => window.gastronomy.restoreBackup("748259"))).rejects.toThrow(
      /malformed|database|sqlite|copia|integrity/i,
    );
    expect(await pos.page.evaluate(() => window.gastronomy.searchCustomers("Sólo en destino"))).toHaveLength(1);
    await selectCopy(pos, copy, false);
    await backupTab(pos.page);
    await pos.page.getByRole("button", { name: "Restaurar copia", exact: true }).click();
    await pos.page.getByLabel("PIN de administrador para restaurar").fill("748259");
    await Promise.all([
      pos.page.waitForEvent("load", { timeout: 15_000 }),
      pos.page.getByRole("button", { name: "Continuar", exact: true }).click(),
    ]);
    await expect(pos.page.getByRole("link", { name: "Caja", exact: true })).toBeVisible();
    expect(await snapshot(pos.page, shift)).toEqual(original);
    // The new account has no tutorial progress in the source backup.
    await pos.page.getByRole("button", { name: "Omitir por ahora", exact: true }).click();
    await expect(pos.page.getByTestId("user-tutorial")).toHaveCount(0);
    expect(await pos.page.evaluate(() => window.gastronomy.searchCustomers("Sólo en destino"))).toHaveLength(0);
    const recovery = join(target, "recovery");
    const folders = await readdir(recovery);
    expect(folders).toHaveLength(1);
    await checkRecovery(pos, join(recovery, folders[0]!, "current.sqlite"));
    await stop(pos);

    pos = await launch(target, local.origin, true);
    expect(await pos.page.evaluate(() => window.gastronomy.getLicenseStatus())).toMatchObject({
      installationId: targetId,
      account: { email: local.replacement.email },
    });
    expect(await snapshot(pos.page, shift)).toEqual(original);
    expect(await pos.page.evaluate(() => window.gastronomy.getTutorialProgress())).toMatchObject({
      status: "SKIPPED",
    });
    await pos.page.getByRole("link", { name: "Caja", exact: true }).click();
    await pos.page.getByRole("button", { name: "Historial", exact: true }).click();
    await pos.page.getByRole("button", { name: "Ver informe", exact: true }).click();
    const report = pos.page.getByRole("dialog", { name: "Informe de caja" });
    await expect(report).toContainText("$ 24.200");
    await pos.page.screenshot({ path: info.outputPath("caja-restaurada.png"), animations: "disabled" });
    await pos.page.keyboard.press("Escape");
    const next = await pos.page.evaluate(async (productId) => {
      const api = window.gastronomy;
      const session = await api.openCashSession({ openingAmountMinor: 1_000_000 });
      const order = await api.createOrder({
        type: "TAKEAWAY",
        customerName: "Prueba restaurada",
        customerPhone: "1155550424",
      });
      await api.addOrderItem({ orderId: order.id, productId });
      await api.confirmOrder({ orderId: order.id });
      await api.completeOrder({
        orderId: order.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "CASH", amountMinor: 400_000 }],
      });
      const closed = await api.closeCashSession({
        countedAmountMinor: 1_400_000,
        closingFloatAmountMinor: 1_000_000,
      });
      return {
        number: session.number,
        closed,
        stock: (await api.bootstrap()).products.find((p) => p.id === productId)?.stockMinor,
      };
    }, shift.productId);
    expect(next).toMatchObject({
      number: original.report.session.number + 1,
      stock: 14_000,
      closed: { salesTotalMinor: 400_000, expectedAmountMinor: 1_400_000, differenceMinor: 0 },
    });
    expect((await snapshot(pos.page, shift)).report.totals).toEqual(original.report.totals);
    expect((await readFile(copy)).equals(bytes)).toBe(true);
    await pos.page.reload();
    await pos.page.getByRole("link", { name: "Caja", exact: true }).click();
    await pos.page.getByRole("button", { name: "Historial", exact: true }).click();
    await expect(pos.page.getByRole("button", { name: "Ver informe", exact: true })).toHaveCount(2);
    await pos.page.screenshot({ path: info.outputPath("historial-destino.png"), animations: "disabled" });
    await writeFile(
      info.outputPath("resiliencia.json"),
      JSON.stringify(
        {
          business,
          currency: "ARS",
          offline: true,
          interruptedCharges: ["before-commit", "after-commit-before-reply"],
          paymentsForTable: retried.payments.length,
          source: {
            sales: original.report.totals.salesMinor / 100,
            orders: original.report.totals.orderCount,
            drawer: original.report.session.countedAmountMinor! / 100,
            difference: original.report.session.differenceMinor! / 100,
          },
          verifiedBackupBytes: bytes.length,
          differentInstallations: sourceId !== targetId,
          restoredDataIdentical: true,
          damagedCopyRejected: true,
          priorDataRecoverable: true,
          destination: {
            sales: next.closed.salesTotalMinor! / 100,
            drawer: next.closed.countedAmountMinor! / 100,
            difference: next.closed.differenceMinor! / 100,
            finalStock: next.stock! / 1000,
          },
        },
        null,
        2,
      ),
    );
  } finally {
    try {
      if (pos) await stop(pos);
    } finally {
      closeAuthority?.();
      await Promise.all(
        profiles.map((profile) => {
          checkProfile(profile);
          return rm(profile, { recursive: true, force: true, maxRetries: 6 });
        }),
      );
    }
  }
});
