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
  profile = await mkdtemp(join(tmpdir(), "gastronomy-cash-redesign-"));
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
      !basename(profile).startsWith("gastronomy-cash-redesign-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("cash redesign reconciles mixed tender sales and one authorized expense", async ({}, testInfo) => {
  // Seed actual persisted sales/payments through the Electron IPC bridge; all
  // cash operations, inspection and reconciliation below are performed in UI.
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const session = await api.openCashSession({
      openingAmountMinor: 1_250_000,
    });
    const initial = await api.bootstrap();
    const product = initial.products.find((item) => item.code === "MUZG");
    if (!product) throw new Error("Missing MUZG fixture product");
    const price = product.prices.find((item) => item.amountMinor === 1_500_000);
    if (!price) throw new Error("Missing $15,000 MUZG price");
    const transfer = initial.paymentMethods.find(
      (item) => item.code === "TRANSFER" && item.active,
    );
    if (!transfer) throw new Error("Missing active transfer method");

    const ids: string[] = [];
    for (const methodCode of ["CASH", transfer.code]) {
      const draft = await api.createOrder({
        type: "TAKEAWAY",
        customerName: `Cliente E2E ${methodCode}`,
        customerPhone: "11 5555-0101",
      });
      await api.addOrderItem({ orderId: draft.id, productId: product.id });
      const confirmed = await api.confirmOrder({ orderId: draft.id });
      if (confirmed.totalMinor !== 1_500_000)
        throw new Error(`Expected $15,000 order, got ${confirmed.totalMinor}`);
      const paid = await api.completeOrder({
        orderId: confirmed.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode, amountMinor: 1_500_000 }],
        idempotencyKey: crypto.randomUUID(),
      });
      ids.push(paid.id);
    }
    return { sessionId: session.id, orderIds: ids };
  });

  await page.reload();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Caja del turno", exact: true }),
  ).toBeVisible();
  const control = page.getByRole("region", { name: "Control de caja" });
  const methods = page.getByRole("region", { name: "Medios de cobro" });
  const closeRegion = page.getByRole("region", {
    name: "Conciliación y cierre",
  });
  await expect(control).toBeVisible();
  await expect(methods).toBeVisible();
  await expect(closeRegion).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Registrar movimiento", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Auditar turno", exact: true }),
  ).toBeVisible();
  await expect(
    closeRegion.getByRole("button", {
      name: "Conciliar y cerrar caja",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("Abierta", { exact: true })).toBeVisible();

  const cashExpected = control
    .getByText("Efectivo esperado en caja")
    .locator("..");
  const netExpected = control.getByText("Esperado sin cambio").locator("..");
  await expect(cashExpected).toContainText(formatMoney(2_750_000));
  await expect(netExpected).toContainText(formatMoney(1_500_000));
  await expect(methods).toContainText(formatMoney(3_000_000));
  await expect(methods).toContainText("Efectivo");
  await expect(methods).toContainText("Transferencia");
  const cashRow = methods.getByRole("row").filter({ hasText: "Efectivo" });
  const transferRow = methods
    .getByRole("row")
    .filter({ hasText: "Transferencia" });
  await expect(cashRow.getByRole("cell").nth(1)).toHaveText(
    formatMoney(1_500_000),
  );
  await expect(cashRow.getByRole("cell").nth(3)).toHaveText(
    formatMoney(1_500_000),
  );
  await expect(transferRow.getByRole("cell").nth(1)).toHaveText(
    formatMoney(1_500_000),
  );
  await expect(transferRow.getByRole("cell").nth(3)).toHaveText(
    formatMoney(1_500_000),
  );
  const ordersBefore = await page.evaluate(
    (ids) =>
      Promise.all(
        ids.map((orderId) => window.gastronomy.getOrder({ orderId })),
      ),
    fixture.orderIds,
  );
  await page
    .getByRole("button", { name: "Registrar movimiento", exact: true })
    .click();
  const movement = page.getByRole("dialog", { name: "Movimiento de caja" });
  await movement.getByLabel("Tipo").selectOption("EXPENSE");
  await movement.getByRole("combobox", { name: /^Medio/ }).selectOption("CASH");
  await movement.getByLabel("Importe").fill("2500");
  await movement.getByLabel("Motivo").fill("Insumos de cocina");
  await movement.getByLabel("PIN de autorización").fill("748259");
  await movement
    .getByRole("button", { name: "Registrar", exact: true })
    .click();
  await expect(movement).toBeHidden();
  await expect(cashExpected).toContainText(formatMoney(2_500_000));
  await expect(netExpected).toContainText(formatMoney(1_250_000));
  await expect(methods).toContainText(formatMoney(3_000_000));
  const cashRowAfter = methods.getByRole("row").filter({ hasText: "Efectivo" });
  const transferRowAfter = methods
    .getByRole("row")
    .filter({ hasText: "Transferencia" });
  await expect(cashRowAfter.getByRole("cell").nth(1)).toHaveText(
    formatMoney(1_500_000),
  );
  await expect(cashRowAfter.getByRole("cell").nth(2)).toHaveText(
    /[-−].*2\.500/,
  );
  await expect(cashRowAfter.getByRole("cell").nth(3)).toHaveText(
    formatMoney(1_250_000),
  );
  await expect(transferRowAfter.getByRole("cell").nth(1)).toHaveText(
    formatMoney(1_500_000),
  );
  await expect(transferRowAfter.getByRole("cell").nth(3)).toHaveText(
    formatMoney(1_500_000),
  );

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await page.waitForTimeout(300);
  const screenshot = testInfo.outputPath("caja-implementada.png");
  await page.screenshot({ path: screenshot, fullPage: true });
  await testInfo.attach("caja-implementada.png", {
    path: screenshot,
    contentType: "image/png",
  });

  const afterMovement = await page.evaluate(async (ids) => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    const report = await api.getCashSessionReport({
      cashSessionId: bootstrap.cashSession!.id,
    });
    return {
      orders: await Promise.all(
        ids.map((orderId) => api.getOrder({ orderId })),
      ),
      report,
      movementRows: bootstrap.cashSession!.movements!.filter(
        (row) => row.reason === "Insumos de cocina",
      ),
    };
  }, fixture.orderIds);
  expect(afterMovement.orders).toEqual(ordersBefore);
  expect(afterMovement.movementRows).toHaveLength(1);
  expect(afterMovement.movementRows[0]).toMatchObject({
    type: "EXPENSE",
    amountMinor: 250_000,
    paymentMethodCode: "CASH",
    affectsCash: true,
  });
  expect(afterMovement.report.session.expectedAmountMinor).toBe(2_500_000);
  expect(afterMovement.report.session.salesTotalMinor).toBe(3_000_000);

  await closeRegion
    .getByRole("button", { name: "Conciliar y cerrar caja", exact: true })
    .click();
  const close = page.getByRole("dialog", { name: "Conciliar y cerrar caja" });
  await expect(close).toContainText(formatMoney(1_250_000));
  await close.getByLabel("Total contado en caja").fill("25000");
  await close.getByLabel("Cambio final para la próxima caja").fill("12500");
  await close.getByRole("button", { name: "Revisar cierre" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Confirmar cierre definitivo",
  });
  await expect(confirmation).toContainText(formatMoney(1_250_000));
  await confirmation
    .getByRole("button", { name: "Confirmar cierre definitivo" })
    .click();

  await expect(
    page.getByRole("dialog", { name: "Informe de caja" }),
  ).toBeVisible();
  const finalState = await page.evaluate(
    async ({ ids, sessionId }) => {
      const api = window.gastronomy;
      const bootstrap = await api.bootstrap();
      const closed = await api.getCashSessionReport({
        cashSessionId: sessionId,
      });
      return {
        bootstrap,
        closed,
        orders: await Promise.all(
          ids.map((orderId) => api.getOrder({ orderId })),
        ),
      };
    },
    { ids: fixture.orderIds, sessionId: fixture.sessionId },
  );
  // Bootstrap drops the active session on close; its history/report remain authoritative.
  expect(finalState.bootstrap.cashSession).toBeNull();
  expect(finalState.orders).toEqual(ordersBefore);
  expect(finalState.closed.session.status).toBe("CLOSED");
  expect(finalState.closed.session.expectedAmountMinor).toBe(2_500_000);
  expect(finalState.closed.session.countedAmountMinor).toBe(2_500_000);
  expect(finalState.closed.session.differenceMinor).toBe(0);
  expect(finalState.closed.session.cashRemovedAmountMinor).toBe(1_250_000);
  expect(finalState.closed.session.salesTotalMinor).toBe(3_000_000);
  expect(
    finalState.closed.session.movements?.filter(
      (row) => row.reason === "Insumos de cocina",
    ),
  ).toHaveLength(1);
  expect(finalState.closed.totals.salesMinor).toBe(3_000_000);
});

test("la transferencia manual y el ajuste de efectivo se asignan al medio correcto", async () => {
  await page.evaluate(() =>
    window.gastronomy.openCashSession({ openingAmountMinor: 100_000 }),
  );
  await page.reload();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  async function saveMovement(type: string, method: string, amount: string) {
    await page
      .getByRole("button", { name: "Registrar movimiento", exact: true })
      .click();
    const dialog = page.getByRole("dialog", { name: "Movimiento de caja" });
    await expect(dialog.getByLabel("Importe")).toHaveValue("");
    await expect(dialog.getByLabel("Motivo")).toHaveValue("");
    await dialog.getByLabel("Tipo").selectOption(type);
    await dialog.getByRole("combobox", { name: /^Medio/ }).selectOption(method);
    await dialog.getByLabel("Importe").fill(amount);
    await dialog.getByLabel("Motivo").fill("Prueba de caja por medio");
    if (type === "ADJUSTMENT")
      await dialog.getByLabel("PIN de autorización").fill("748259");
    const submit = dialog.getByRole("button", { name: "Registrar", exact: true });
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(dialog).toBeHidden();
  }
  const control = page.getByRole("region", { name: "Control de caja" });
  const methods = page.getByRole("region", { name: "Medios de cobro" });
  const amount = control
    .getByText("Efectivo esperado en caja", { exact: true })
    .locator("..");
  await saveMovement("INCOME", "TRANSFER", "6000");
  await expect(amount).toContainText(formatMoney(100_000));
  await expect(
    methods
      .getByRole("row")
      .filter({ hasText: "Transferencia" })
      .getByRole("cell"),
  ).toHaveText([
    "Transferencia",
    formatMoney(0),
    formatMoney(600_000),
    formatMoney(600_000),
  ]);
  await saveMovement("ADJUSTMENT", "CASH", "-200");
  await expect(amount).toContainText(formatMoney(80_000));
  await expect(
    control.getByText("Ajustes y otros movimientos").locator(".."),
  ).toContainText(/−\s*\$\s*200/);
  await expect(
    methods.getByRole("row").filter({ hasText: "Efectivo" }).getByRole("cell"),
  ).toHaveText(["Efectivo", formatMoney(0), /−\s*\$\s*200/, /−\s*\$\s*200/]);
  await expect(
    methods.getByText("Ventas cobradas").locator(".."),
  ).toContainText(formatMoney(0));
});
