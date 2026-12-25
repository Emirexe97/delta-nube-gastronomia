import { test, expect, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-table-split-"));
  app = await launchConfiguredPos({ args: ["apps/desktop-shell", `--user-data-dir=${profile}`], cwd: process.cwd() });
  page = await app.firstWindow();
  page.setDefaultTimeout(8500);
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(resolve(await app.evaluate(({ app }) => app.getPath("userData")))).toBe(resolve(profile));
  await app.evaluate(({ app, BrowserWindow }) => {
    (app as any).__splitPrints = [];
    const install = (window: any) => {
      window.webContents.getPrintersAsync = async () => [{ name: "QA split", isDefault: true }];
      window.webContents.print = (_options: unknown, callback: (ok: boolean) => void) => {
        (app as any).__splitPrints.push(decodeURIComponent(window.webContents.getURL()));
        callback(true);
      };
    };
    app.on("browser-window-created", (_event, window) => install(window));
    BrowserWindow.getAllWindows().forEach(install);
  });
});

test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy()));
    await app.close();
  }
  if (profile) {
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-table-split-"))
      throw new Error("Perfil temporal inseguro");
    await rm(profile, { recursive: true, force: true });
  }
});

test("Salón: cobrar cuartos, dividir saldo, sumar ronda, anular y cerrar", async () => {
  test.setTimeout(120_000);
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const boot = await api.bootstrap();
    boot.settings.printing.bill = { ...boot.settings.printing.bill, mode: "SYSTEM_DIRECT", deviceName: "QA split" };
    await api.saveSettings(boot.settings);
    await api.openCashSession({ openingAmountMinor: 100000 });
    const table = await api.ensureTable({ number: 91 });
    const draft = await api.createOrder({ type: "DINE_IN", tableId: table.id, waiterUserId: "user-admin" });
    const first = boot.products.find(p => p.code === "MUZG")!;
    const second = boot.products.find(p => p.code === "EMPC")!;
    const round = boot.products.find(p => p.code === "GAS15")!;
    await api.addOrderItem({ orderId: draft.id, productId: first.id });
    await api.addOrderItem({ orderId: draft.id, productId: second.id });
    const order = await api.confirmOrder({ orderId: draft.id });
    return { orderId: order.id, tableId: table.id, roundName: round.name, roundCode: round.code,
      firstName: order.items[0]!.productNameSnapshot, secondName: order.items[1]!.productNameSnapshot };
  });
  const order = () => page.evaluate(orderId => window.gastronomy.getOrder({ orderId }), fixture.orderId);
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("button", { name: "Abrir pedido de mesa 91", exact: true }).click();
  const editor = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: "Dividir cuenta", exact: true }).click();
  const split = page.getByRole("dialog", { name: "Dividir cuenta" });
  await expect(split).toBeVisible();
  const original = await order();
  await split.getByRole("combobox", { name: `Cantidad a cobrar de ${fixture.firstName}` }).selectOption("1");
  await split.getByRole("button", { name: "Registrar pago" }).click();
  await expect.poll(async () => (await order()).payments.length).toBe(1);
  const firstPaid = await order();
  expect(firstPaid.payments[0]!.split?.items?.[0]).toMatchObject({ quarters: 1 });
  expect(firstPaid.paidMinor).toBeGreaterThan(0);
  expect(firstPaid.paidMinor).toBeLessThan(original.totalMinor);
  await split.locator("form").getByRole("button", { name: "Cerrar", exact: true }).click();
  const history = editor.getByRole("region", { name: "Historial de pagos" });
  await expect(history).toContainText("1/4 unidades");
  await history.getByRole("button", { name: "Imprimir ticket" }).first().click();
  await expect(history).toContainText("Ticket enviado");
  await expect.poll(() => app.evaluate(({ app }) => (app as any).__splitPrints.length)).toBe(1);
  const printed = await app.evaluate(({ app }) => (app as any).__splitPrints[0] as string);
  expect(printed).toContain("COMPROBANTE INDIVIDUAL");
  expect(printed).toContain(fixture.firstName);
  expect(printed).not.toContain(fixture.secondName);
  // An individual payment ticket must not be mistaken for the general bill.
  const afterTicket = await page.evaluate(async id => (await window.gastronomy.bootstrap()).tables.find(t => t.id === id), fixture.tableId);
  expect(afterTicket?.collection).toMatchObject({ state: "PARTIAL", printedAt: null, paidMinor: firstPaid.paidMinor });

  await page.evaluate(id => window.gastronomy.printOrder({ orderId: id, kind: "CUSTOMER_BILL" }), fixture.orderId);
  const bill = await app.evaluate(({ app }) => (app as any).__splitPrints[1] as string);
  expect(bill).toContain(fixture.secondName);
  expect(bill).toContain("Ya abonado");
  expect(bill).toContain("SALDO PENDIENTE");
  expect(bill).not.toContain("COMPROBANTE INDIVIDUAL");
  const search = editor.getByPlaceholder(/Código, nombre, categoría/);
  await search.fill(fixture.roundCode);
  await editor.locator('[id^="order-editor-product-"]').filter({ hasText: fixture.roundName }).click();
  await expect.poll(async () => (await order()).totalMinor).toBeGreaterThan(original.totalMinor);
  const withRound = await order();
  expect(withRound.paidMinor).toBe(firstPaid.paidMinor);
  const afterRound = await page.evaluate(async id => (await window.gastronomy.bootstrap()).tables.find(t => t.id === id), fixture.tableId);
  expect(afterRound?.collection).toMatchObject({ state: "PARTIAL", needsReprint: true });
  await editor.getByRole("button", { name: "Dividir cuenta", exact: true }).click();
  await split.getByRole("button", { name: "Partes iguales" }).click();
  await split.getByLabel("Cantidad de partes").fill("3");
  await split.getByRole("button", { name: "Registrar pago" }).click();
  await expect.poll(async () => (await order()).payments.length).toBe(2);
  expect((await order()).payments[1]).toMatchObject({
    amountMinor: Math.ceil((withRound.totalMinor - firstPaid.paidMinor) / 3), split: { mode: "EQUAL", parts: 3 },
  });
  await split.getByRole("button", { name: "Importe libre" }).click();
  await split.getByLabel("Importe", { exact: true }).fill("10,00");
  await split.getByRole("button", { name: "Registrar pago" }).click();
  await expect.poll(async () => (await order()).payments.length).toBe(3);
  expect((await order()).payments[2]).toMatchObject({ amountMinor: 1000, split: { mode: "AMOUNT" } });
  await split.locator("form").getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(history.getByRole("button", { name: "Anular pago" })).toHaveCount(3);
  await history.getByRole("button", { name: "Anular pago" }).first().click();
  const voidDialog = page.getByRole("dialog", { name: "Anular pago" });
  await voidDialog.getByLabel("Motivo").fill("Cobro duplicado de prueba");
  await expect(voidDialog.getByRole("button", { name: "Confirmar anulación" })).toBeDisabled();
  await voidDialog.getByLabel("PIN de autorización").fill("748259");
  await voidDialog.getByRole("button", { name: "Confirmar anulación" }).click();
  await expect.poll(async () => (await order()).payments[0]!.status).toBe("REFUNDED");
  await expect(history).toContainText("Anulado");
  const remaining = await order();
  await editor.getByRole("button", { name: "Dividir cuenta", exact: true }).click();
  await split.getByRole("button", { name: "Importe libre" }).click();
  await split.getByLabel("Importe", { exact: true }).fill(
    String((remaining.totalMinor - remaining.paidMinor) / 100).replace(".", ","));
  await split.getByRole("button", { name: "Registrar pago" }).click();
  await expect.poll(async () => (await order()).paymentStatus).toBe("PAID");
  await expect(split).toContainText("Cuenta cobrada sin finalizar");
  await split.locator("form").getByRole("button", { name: "Cerrar", exact: true }).click();
  await editor.getByRole("button", { name: "Cerrar mesa", exact: true }).click();
  await expect.poll(async () => (await order()).operationalStatus).toBe("DELIVERED");
  const table = await page.evaluate(async id => (await window.gastronomy.bootstrap()).tables.find(t => t.id === id), fixture.tableId);
  expect(table?.currentOrderId).toBeNull();
});
