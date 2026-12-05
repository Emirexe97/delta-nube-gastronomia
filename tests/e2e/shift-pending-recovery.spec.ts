import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-shift-pending-e2e-"));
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
      !basename(profile).startsWith("gastronomy-shift-pending-e2e-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});

test("el cierre estricto rechaza pedidos no terminales por API y UI hasta resolverlos", async () => {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    await api.openCashSession({ openingAmountMinor: 50000 });
    const data = await api.bootstrap();
    await api.saveSettings({ ...data.settings, allowCloseWithPendingOrders: true });
    const table = await api.ensureTable({ number: 31 });

    const draft = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Borrador pendiente",
      customerPhone: "1155550031",
    });
    await api.addOrderItem({
      orderId: draft.id,
      productId: data.products[0]!.id,
    });

    const tableOrder = await api.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: "user-admin",
    });
    const tableWithItem = await api.addOrderItem({
      orderId: tableOrder.id,
      productId: data.products[0]!.id,
    });
    await api.confirmOrder({ orderId: tableOrder.id });
    await api.payOrder({
      orderId: tableOrder.id,
      payments: [{ methodCode: "CASH", amountMinor: tableWithItem.totalMinor }],
    });

    const takeaway = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Pendiente A",
      customerPhone: "1155550032",
    });
    await api.addOrderItem({
      orderId: takeaway.id,
      productId: data.products[0]!.id,
    });
    await api.confirmOrder({ orderId: takeaway.id });
    const delivery = await api.createOrder({
      type: "DELIVERY",
      customerName: "Reparto A",
      customerPhone: "1155550033",
      deliveryAddress: "Calle A 31",
    });
    await api.addOrderItem({
      orderId: delivery.id,
      productId: data.products[0]!.id,
    });
    await api.confirmOrder({ orderId: delivery.id });
    const current = (await api.bootstrap()).cashSession!;

    let rejected = false;
    let message = "";
    try {
      await api.closeCashSession({
        countedAmountMinor: current.expectedAmountMinor,
        force: true,
        reason: "Intento con PIN y motivo",
        authorizerPin: "748259",
      });
    } catch (error) {
      rejected = true;
      message = error instanceof Error ? error.message : String(error);
    }
    return {
      draftId: draft.id,
      tableOrderId: tableOrder.id,
      takeawayId: takeaway.id,
      deliveryId: delivery.id,
      rejected,
      message,
    };
  });

  expect(fixture.rejected).toBe(true);
  expect(fixture.message).toMatch(/pedido|mesa|pendiente/i);
  const blockedBootstrap = await page.evaluate(() =>
    window.gastronomy.bootstrap(),
  );
  expect(blockedBootstrap.cashSession).not.toBeNull();
  expect(blockedBootstrap.orders.map(({ id }) => id)).toEqual(
    expect.arrayContaining([
      fixture.draftId,
      fixture.tableOrderId,
      fixture.takeawayId,
      fixture.deliveryId,
    ]),
  );

  await page.reload();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: /Conciliar y cerrar caja/ }).click();
  const dialog = page.getByRole("dialog", { name: "Conciliar y cerrar caja" });
  const expectedAmountMinor = await page.evaluate(
    async () =>
      (await window.gastronomy.bootstrap()).cashSession!.expectedAmountMinor,
  );
  await dialog
    .getByLabel("Total contado en caja")
    .fill((expectedAmountMinor / 100).toFixed(2).replace(".", ","));
  await dialog.getByLabel("Cambio final para la próxima caja").fill("0,00");
  await expect(
    dialog.getByText(/No se puede cerrar la caja: hay 4 pedido/),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Revisar cierre" }),
  ).toBeDisabled();
  await expect(
    dialog.getByRole("checkbox", {
      name: /Forzar cierre con rendiciones pendientes/,
    }),
  ).toHaveCount(0);

  const closed = await page.evaluate(
    async ({ draftId, tableOrderId, takeawayId, deliveryId }) => {
      const api = window.gastronomy;
      await api.discardDraftOrder({ orderId: draftId });
      await api.completeOrder({
        orderId: tableOrderId,
        finalStatus: "DELIVERED",
        payments: [],
      });
      await api.cancelOrder({
        orderId: takeawayId,
        reason: "Descartado para cerrar turno",
        authorizerPin: "748259",
      });
      await api.cancelOrder({
        orderId: deliveryId,
        reason: "Descartado para cerrar turno",
        authorizerPin: "748259",
      });
      const remaining = await api.bootstrap();
      const session = remaining.cashSession!;
      const closeResult = await api.closeCashSession({
        countedAmountMinor: session.expectedAmountMinor,
      });
      return { closeResult, after: await api.bootstrap() };
    },
    fixture,
  );
  expect(closed.closeResult.status).toBe("CLOSED");
  expect(closed.after.cashSession).toBeNull();
  expect(closed.after.orders).toEqual([]);
});

test("visibiliza y permite resolver una mesa pagada heredada de un turno cerrado", async () => {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    await api.openCashSession({ openingAmountMinor: 50000 });
    const data = await api.bootstrap();
    const table = await api.ensureTable({ number: 32 });
    const order = await api.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: "user-admin",
    });
    const withItem = await api.addOrderItem({
      orderId: order.id,
      productId: data.products[0]!.id,
    });
    await api.confirmOrder({ orderId: order.id });
    await api.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: withItem.totalMinor }],
    });
    await api.completeOrder({
      orderId: order.id,
      finalStatus: "DELIVERED",
      payments: [],
    });
    const session = (await api.bootstrap()).cashSession!;
    await api.closeCashSession({
      countedAmountMinor: session.expectedAmountMinor,
    });
    return { orderId: order.id };
  });

  const userDataPath = await app.evaluate(({ app }) => app.getPath("userData"));
  expect(resolve(userDataPath)).toBe(resolve(profile));
  expect(basename(profile)).toMatch(/^gastronomy-shift-pending-e2e-/);
  const modulePath = createRequire(
    join(process.cwd(), "packages/database/package.json"),
  ).resolve("better-sqlite3-multiple-ciphers");
  const changed = await app.evaluate(
    ({ app }, x: { profile: string; modulePath: string; orderId: string }) => {
      const path = process.getBuiltinModule("path");
      if (path.resolve(app.getPath("userData")) !== path.resolve(x.profile)) {
        throw Error("Wrong isolated profile");
      }
      const req = process
        .getBuiltinModule("module")
        .createRequire(x.modulePath);
      const db = new (req(x.modulePath))(
        path.join(x.profile, "gastronomy.sqlite"),
      );
      try {
        return db
          .prepare(
            "UPDATE orders SET operational_status = 'IN_PREPARATION' WHERE id = ? AND operational_status = 'DELIVERED'",
          )
          .run(x.orderId).changes;
      } finally {
        db.close();
      }
    },
    { profile, modulePath, orderId: fixture.orderId },
  );
  expect(changed).toBe(1);

  await page.evaluate(() =>
    window.gastronomy.openCashSession({ openingAmountMinor: 10000 }),
  );
  await page.reload();
  const inherited = await page.evaluate(async (orderId) => {
    const api = window.gastronomy;
    const data = await api.bootstrap();
    const order = await api.getOrder({ orderId });
    return { data, order };
  }, fixture.orderId);
  expect(inherited.data.orders.map(({ id }) => id)).toContain(fixture.orderId);
  expect(inherited.order.paymentStatus).toBe("PAID");
  expect(inherited.order.operationalStatus).toBe("IN_PREPARATION");

  let rejected = false;
  await page
    .evaluate(async (orderId) => {
      const api = window.gastronomy;
      const session = (await api.bootstrap()).cashSession!;
      try {
        await api.closeCashSession({
          countedAmountMinor: session.expectedAmountMinor,
          force: true,
          reason: "Cierre con pendiente legado",
          authorizerPin: "748259",
        });
      } catch {
        return true;
      }
      return false;
    }, fixture.orderId)
    .then((result) => (rejected = result));
  expect(rejected).toBe(true);

  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: /Conciliar y cerrar caja/ }).click();
  const dialog = page.getByRole("dialog", { name: "Conciliar y cerrar caja" });
  await dialog.getByLabel("Total contado en caja").fill("100,00");
  await dialog.getByLabel("Cambio final para la próxima caja").fill("0,00");
  await expect(
    dialog.getByText(/No se puede cerrar la caja: hay 1 pedido/),
  ).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", {
      name: /Forzar cierre con rendiciones pendientes/,
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("button", { name: "Revisar cierre" }),
  ).toBeDisabled();

  await dialog.getByRole("button", { name: "Ir a Salón" }).click();
  await expect(page.getByRole("button", { name: "Abrir pedido de mesa 32", exact: true })).toBeVisible();

  const result = await page.evaluate(async (orderId) => {
    const api = window.gastronomy;
    await api.updateOrderStatus({ orderId, status: "DELIVERED" });
    const current = await api.bootstrap();
    const session = current.cashSession!;
    const closed = await api.closeCashSession({
      countedAmountMinor: session.expectedAmountMinor,
    });
    return {
      closed,
      after: await api.bootstrap(),
      order: await api.getOrder({ orderId }),
    };
  }, fixture.orderId);
  expect(result.closed.status).toBe("CLOSED");
  expect(result.after.cashSession).toBeNull();
  expect(result.after.orders).toEqual([]);
  expect(result.order.paymentStatus).toBe("PAID");
  expect(result.order.operationalStatus).toBe("DELIVERED");
});
