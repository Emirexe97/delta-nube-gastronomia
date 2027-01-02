import { test, expect, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";
import type { DesktopApi } from "../../packages/contracts/src";

type Queue = { name: string; isDefault?: boolean; status: number };
type Capture = { device: string; copies: number; html: string };
type Driver = { queues: Queue[]; behavior: "ok" | "fail" | "hold" | "unavailable"; sent: Capture[] };
type Mock = { __qaPrinter: Driver };
const kitchen = "Comandera QA";
const bill = "Caja QA";
const profiles = (kitchenStatus = 0, billStatus = 0) => [
  { name: kitchen, status: kitchenStatus },
  { name: bill, isDefault: true, status: billStatus },
];
const prefix = "gastronomy-printer-recovery-";
let profile: string;
let electron: ElectronApplication | undefined;
let page: Page;

async function launch() {
  const env = Object.fromEntries(Object.entries(process.env)
    .filter((item): item is [string, string] => !/^GASTRONOMY_/i.test(item[0]) && typeof item[1] === "string"));
  electron = await launchConfiguredPos({
    args: ["apps/desktop-shell", "--disable-background-networking", "--user-data-dir=" + profile],
    cwd: process.cwd(),
    env: { ...env, GASTRONOMY_E2E_BACKGROUND: "1",
      GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1", GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1" },
  });
  page = await electron.firstWindow();
  // Stub every current and future window before any request: no real output, even on retry.
  await electron.evaluate(({ app, BrowserWindow }, input) => {
    if (app.isPackaged || app.getPath("userData") !== input.profile) throw Error("Wrong profile");
    const driver: Driver = { queues: input.queues, behavior: "ok", sent: [] };
    (app as unknown as Mock).__qaPrinter = driver;
    const install = (win: Electron.BrowserWindow) => {
      win.webContents.getPrintersAsync = async () => {
        if (driver.behavior === "unavailable") throw Error("Cola no disponible");
        return driver.queues.map(q => ({
          ...q, isDefault: !!q.isDefault, displayName: q.name, description: "Cola simulada", options: {},
        }));
      };
      win.webContents.print = (options, finish) => {
        const url = win.webContents.getURL();
        const html = decodeURIComponent(url.slice(url.indexOf(",") + 1));
        driver.sent.push({ device: options?.deviceName ?? "", copies: options?.copies ?? 0, html });
        if (driver.behavior === "hold") return;
        if (driver.behavior === "fail") finish?.(false, "Sin respuesta de la impresora QA");
        else finish?.(true, "");
      };
    };
    app.on("browser-window-created", (_, win) => install(win));
    BrowserWindow.getAllWindows().forEach(install);
  }, { profile, queues: profiles() });
}

async function driver(behavior: Driver["behavior"], queues = profiles()) {
  await electron!.evaluate(({ app }, input) => {
    Object.assign((app as unknown as Mock).__qaPrinter, input);
  }, { behavior, queues });
}

const sent = () => electron!.evaluate(({ app }) => (app as unknown as Mock).__qaPrinter.sent);
const state = (orderId: string) => page.evaluate(orderId => window.gastronomy.getOrderPrintState({ orderId }), orderId);
const jobs = async (orderId: string) => (await state(orderId)).printJobs;

async function makeOrder() {
  return page.evaluate(async ({ kitchen, bill }) => {
    const api: DesktopApi = window.gastronomy;
    const { settings, currentUser } = await api.bootstrap();
    await api.saveSettings({ ...settings, printing: { ...settings.printing,
      kitchen: { ...settings.printing.kitchen, mode: "SYSTEM_DIRECT", deviceName: kitchen, copies: 2, autoPaper: false },
      bill: { ...settings.printing.bill, mode: "SYSTEM_DIRECT", deviceName: bill, copies: 1, autoPaper: false },
    } });
    await api.openCashSession({ openingAmountMinor: 100000 });
    const table = await api.ensureTable({ number: 61 });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id, waiterUserId: currentUser.id, diningGuests: 2 });
    await api.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande", quantity: 1 });
    await api.confirmOrder({ orderId: order.id });
    return order.id;
  }, { kitchen, bill });
}

async function editor() {
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("button", { name: "Abrir pedido de mesa 61", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /Pedido #/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), prefix));
  await launch();
});
test.afterEach(async () => {
  try {
    if (electron) {
      await electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.destroy()));
      await electron.close();
    }
  } finally {
    electron = undefined;
    if (dirname(profile) === resolve(tmpdir()) && basename(profile).startsWith(prefix))
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
});

test("centro de pendientes: el mismo turno muestra solo la mesa propia al mozo y ambas a caja", async ({}, info) => {
  const first = await makeOrder();
  const { second, waiter, cashier } = await page.evaluate(async () => {
    const api = window.gastronomy;
    const waiter = await api.createUser({ fullName: "Mozo de prueba", roleCode: "WAITER", pin: "274815", authorizerPin: "748259" });
    const cashier = await api.createUser({ fullName: "Cajera de prueba", roleCode: "CASHIER", pin: "583194", authorizerPin: "748259" });
    const table = await api.ensureTable({ number: 62 });
    const draft = await api.createOrder({ type: "DINE_IN", tableId: table.id, waiterUserId: waiter.id, diningGuests: 2 });
    await api.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande", quantity: 1 });
    await api.confirmOrder({ orderId: draft.id });
    return { second: draft.id, waiter: waiter.id, cashier: cashier.id };
  });
  await driver("fail");
  for (const orderId of [first, second]) {
    await expect(page.evaluate(orderId =>
      window.gastronomy.printOrder({ orderId, kind: "KITCHEN_ORDER" }), orderId,
    )).rejects.toThrow(/Sin respuesta de la impresora QA/i);
  }
  const center = page.getByRole("region", { name: "Centro de pendientes" });
  const openAs = async (userId: string, pin: string) => {
    await page.evaluate(input => window.gastronomy.switchOperator!(input), { userId, pin });
    await page.reload();
    await page.getByRole("link", { name: "Pedidos", exact: true }).click();
    await center.getByRole("button", { name: /Pendientes/ }).click();
  };
  await openAs(waiter, "274815");
  await expect(center.getByRole("listitem")).toHaveCount(1);
  await expect(center).toContainText("Mis mesas");
  await expect(center).toContainText("Mesa 62");
  await expect(center).not.toContainText("Mesa 61");
  await page.screenshot({ path: info.outputPath("centro-mozo.png"), animations: "disabled" });
  await openAs(cashier, "583194");
  await expect(center.getByRole("listitem")).toHaveCount(2);
  await expect(center).toContainText("Mesa 61");
  await expect(center).toContainText("Mesa 62");
  await page.screenshot({ path: info.outputPath("centro-caja.png"), animations: "disabled" });
  expect(await sent()).toHaveLength(2);
});

test("centro de pendientes: filtra y abre el ticket o borrador correcto sin emitir ni cobrar", async ({}, info) => {
  const orderId = await makeOrder();
  await driver("fail");
  await expect(page.evaluate(orderId =>
    window.gastronomy.printOrder({ orderId, kind: "KITCHEN_ORDER" }), orderId,
  )).rejects.toThrow(/Sin respuesta de la impresora QA/i);
  const draft = await page.evaluate(async () => {
    const api = window.gastronomy;
    const row = await api.createOrder({ type: "TAKEAWAY", customerName: "Prueba espera", customerPhone: "1155550000" });
    await api.updateOrderIntake({ orderId: row.id, revision: row.intake?.revision ?? 0,
      action: "EDIT", state: "WAITING", channel: "PHONE" });
    return { id: row.id, number: row.number, createdAt: row.createdAt };
  });
  // Advance only the renderer clock. The real order and cash session are not backdated.
  await page.clock.setFixedTime(Date.parse(draft.createdAt) + 11 * 60_000);
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  const center = page.getByRole("region", { name: "Centro de pendientes" });
  const toggle = center.getByRole("button", { name: /Pendientes/ });
  await expect(toggle).toContainText("Pendientes 2");
  await toggle.click();
  const rows = center.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(center).toContainText("Mesa 61");
  await expect(center).toContainText("Teléfono · En espera");
  await expect(center).toContainText("11 min");
  for (const width of [1350, 900]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => center.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: info.outputPath("centro-" + width + ".png"), animations: "disabled" });
  }
  await page.setViewportSize({ width: 1350, height: 800 });
  await center.getByRole("button", { name: "Impresiones", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await center.getByRole("button", { name: /Revisar impresión/ }).click();
  const ticket = page.getByTestId("print-pending-KITCHEN_ORDER");
  await expect(ticket).toBeVisible();
  await expect(ticket).toBeFocused();
  expect(await sent()).toHaveLength(1);
  // The operator, not the center, explicitly confirms the ticket in the existing editor.
  await ticket.getByRole("button", { name: "Ya salió" }).click();
  await page.getByRole("button", { name: "Confirmar sin reenviar" }).click();
  await expect(ticket).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(1);
  await center.getByRole("button", { name: /Retomar pedido/ }).click();
  await expect(page.getByRole("dialog", { name: new RegExp("Pedido #" + draft.number) })).toBeVisible();
  expect(await sent()).toHaveLength(1);
  expect((await state(orderId)).order.payments).toHaveLength(0);
  const resumed = await page.evaluate(orderId => window.gastronomy.getOrder({ orderId }), draft.id);
  expect(resumed).toMatchObject({ lifecycleStatus: "DRAFT", intake: { state: "EDITING" }, paidMinor: 0 });
});

test("cola de cocina desconectada, cuenta independiente, reintento, cierre y ticket de caja", async ({}, info) => {
  test.skip(process.platform !== "win32", "Estado de cola de Windows");
  test.setTimeout(140000);
  const id = await makeOrder();
  await driver("ok", profiles(0x80));
  await page.reload();
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await page.getByRole("tab", { name: "Impresión", exact: true }).click();
  const inventory = page.getByRole("list", { name: "Estado de impresoras detectadas" });
  await expect(inventory).toContainText("Sin conexión", { timeout: 10000 });
  await page.screenshot({ path: info.outputPath("impresoras.png") });
  const terminal = page.getByLabel("Nombre de la terminal", { exact: true });
  const savedTerminal = await terminal.inputValue();
  await terminal.fill("Terminal temporal QA");
  await driver("ok");
  await page.getByTestId("refresh-printers").click();
  await expect(inventory).not.toContainText("Sin conexión");
  await expect(terminal).toHaveValue("Terminal temporal QA");
  await terminal.fill(savedTerminal);
  await driver("ok", profiles(0x80));
  const order = await editor();
  await page.keyboard.press("F7");
  const alert = order.getByTestId("print-pending-KITCHEN_ORDER");
  await expect(alert).toContainText("Sin conexión");
  await expect(order.getByRole("alert").filter({ hasText: "Sin conexión" })).toHaveCount(0);
  expect(await sent()).toHaveLength(0);
  const original = (await jobs(id))[0]!;
  expect(original).toMatchObject({ status: "FAILED", attempts: 1, copies: 2, printerName: kitchen });
  await page.screenshot({ path: info.outputPath("cocina-desconectada.png") });
  await order.getByRole("button", { name: "Cuenta", exact: true }).click();
  await expect(order.getByRole("button", { name: "Reimprimir cuenta" })).toBeEnabled();
  expect(await sent()).toHaveLength(1);
  expect((await sent())[0]).toMatchObject({ device: bill, copies: 1 });
  expect((await sent())[0]!.html).not.toContain("REIMPRESIÓN");
  await driver("fail");
  await alert.getByRole("button", { name: "Reintentar" }).click();
  await expect(alert).toContainText("Sin respuesta de la impresora QA");
  expect((await jobs(id)).find(j => j.id === original.id)).toMatchObject({ status: "FAILED", attempts: 2 });
  await driver("ok");
  await alert.getByRole("button", { name: "Reintentar" }).click();
  await expect(order.getByRole("button", { name: /Reimprimir comanda/ })).toBeEnabled();
  const success = await state(id);
  expect(success.printJobs).toHaveLength(2);
  expect(success.printJobs.find(j => j.id === original.id)).toMatchObject({ status: "PRINTED", attempts: 3 });
  expect(success.order).toMatchObject({ printCount: 2, printAttemptCount: 4, payments: [] });
  const outputs = await sent();
  expect(outputs).toHaveLength(3);
  expect(outputs[2]).toMatchObject({ device: kitchen, copies: 2 });
  expect(outputs[2]!.html).not.toContain("REIMPRESIÓN");
  await order.getByRole("button", { name: /Reimprimir comanda/ }).click();
  await page.getByRole("button", { name: "Reimprimir", exact: true }).click();
  await expect.poll(async () => (await jobs(id)).filter(job => job.status === "PRINTED").length).toBe(3);
  expect((await sent())[3]!.html).toContain("REIMPRESIÓN");
  const closed = await page.evaluate(async id => {
    const api = window.gastronomy;
    const order = await api.getOrder({ orderId: id });
    await api.completeOrder({ orderId: id, finalStatus: "DELIVERED", payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
    return api.closeCashSession({ countedAmountMinor: 100000 + order.totalMinor, closingFloatAmountMinor: 100000 });
  }, id);
  expect(closed.differenceMinor).toBe(0);
  await page.reload();
  // The shift was closed via IPC. Wait for the reloaded workspace to reflect
  // it before navigating, not just for the sidebar link to mount.
  await expect(page.getByText("Caja cerrada", { exact: true }).first()).toBeVisible();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Caja y día comercial" })).toBeVisible();
  await page.getByRole("button", { name: "Historial", exact: true }).click();
  await page.getByRole("button", { name: "Ver informe", exact: true }).click();
  await page.getByRole("button", { name: "Personalizar ticket" }).click();
  const report = page.getByRole("dialog", { name: "Imprimir informe de caja" });
  await driver("ok", profiles(0, 0x10));
  await report.getByRole("button", { name: "Imprimir ticket", exact: true }).click();
  await expect(report.getByRole("alert")).toContainText("Sin papel");
  await expect(report.getByRole("alert")).not.toContainText("Error:");
  await expect(report.getByRole("alert")).toBeInViewport({ ratio: 1 });
  expect(await sent()).toHaveLength(4);
  await page.screenshot({ path: info.outputPath("reintento-cierre.png") });
  await driver("ok");
  await report.getByRole("button", { name: "Reintentar impresión" }).click();
  await expect(report).toBeHidden();
  expect(await sent()).toHaveLength(5);
  expect((await sent())[4]).toMatchObject({ device: bill, copies: 1 });
  expect((await state(id)).order.payments).toHaveLength(1);
  expect(await page.evaluate(() => window.gastronomy.listCashSessionHistory())).toHaveLength(1);
});

test("interrupción después del envío: ya salió confirma sin duplicar y deja sólo el agregado", async ({}, info) => {
  const id = await makeOrder();
  await driver("hold");
  await page.evaluate(orderId => { void window.gastronomy.printOrder({ orderId, kind: "KITCHEN_ORDER" }); }, id);
  await expect.poll(async () => (await sent()).length).toBe(1);
  const queued = (await jobs(id))[0]!;
  expect(queued.status).toBe("QUEUED");
  await expect(page.evaluate(jobId => window.gastronomy.confirmPrintReceived!({ jobId }), queued.id)).rejects.toThrow(/curso/);
  const instance = electron!;
  const closed = instance.waitForEvent("close", { timeout: 15000 });
  await Promise.all([closed, expect(instance.evaluate(({ app }, dir) => {
    if (app.isPackaged || app.getPath("userData") !== dir || !process.argv.includes("--user-data-dir=" + dir))
      throw Error("Wrong test process");
    process.kill(process.pid, "SIGKILL");
  }, profile)).rejects.toThrow(/closed|destroyed|disconnected/i)]);
  electron = undefined;
  await launch();
  const order = await editor();
  const pending = order.getByTestId("print-pending-KITCHEN_ORDER");
  await expect(pending).toContainText("Verificá primero");
  await pending.getByRole("button", { name: "Ya salió" }).click();
  const confirm = page.getByRole("dialog", { name: "Confirmar salida del ticket" });
  await expect(confirm).toBeVisible();
  await page.screenshot({ path: info.outputPath("confirmar-salida.png") });
  await confirm.getByRole("button", { name: "Confirmar sin reenviar" }).click();
  await expect(pending).toHaveCount(0);
  expect(await sent()).toHaveLength(0);
  const result = await state(id);
  expect(result.order).toMatchObject({ printCount: 1, printAttemptCount: 1, payments: [] });
  expect(result.printJobs).toHaveLength(1);
  expect(result.printJobs[0]).toMatchObject({ id: queued.id, status: "PRINTED" });
  await page.evaluate(async orderId => {
    const api = window.gastronomy;
    const item = (await api.getOrder({ orderId })).items[0]!;
    await api.updateOrderItemQuantity({ orderId, itemId: item.id, quantity: 2 });
    await api.printOrder({ orderId, kind: "KITCHEN_ORDER", kitchenScope: "ADDED" });
  }, id);
  expect(await sent()).toHaveLength(1);
  expect((await sent())[0]!.html).toContain("AGREGADO");
  await expect(page.evaluate(jobId => window.gastronomy.retryPrint({ jobId }), queued.id)).rejects.toThrow();
  expect(await sent()).toHaveLength(1);
});

test("cocina sin papel y después sin conexión: el reinicio conserva el trabajo sin reenviarlo", async ({}, info) => {
  test.skip(process.platform !== "win32", "Estado de cola de Windows");
  const orderId = await makeOrder();
  await driver("ok", profiles(0x10));
  await expect(page.evaluate(orderId => window.gastronomy.printOrder({ orderId, kind: "KITCHEN_ORDER" }), orderId)).rejects.toThrow(/Sin papel/i);
  const job = (await jobs(orderId))[0]!;
  expect(job).toMatchObject({ status: "FAILED", attempts: 1 });
  await driver("ok", profiles(0x80));
  await expect(page.evaluate(jobId => window.gastronomy.retryPrint({jobId}), job.id)).rejects.toThrow(/Sin conexión/i);
  expect(await sent()).toHaveLength(0);
  await expect(page.evaluate(() => window.gastronomy.closeCashSession({ countedAmountMinor: 100000 }))).rejects.toThrow(/pendient|pedido|abiert/i);
  await electron!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy()));
  await electron!.close();
  electron = undefined;
  await launch();
  const order = await editor();
  const alert = order.getByTestId("print-pending-KITCHEN_ORDER");
  await expect(alert).toContainText("Sin conexión");
  expect(await sent()).toHaveLength(0);
  expect(await jobs(orderId)).toMatchObject([{ id: job.id, status: "FAILED", attempts: 2 }]);
  await page.screenshot({ path: info.outputPath("comanda-pendiente-al-reiniciar.png") });
  await alert.getByRole("button", { name: "Reintentar" }).click();
  await expect.poll(async () => (await jobs(orderId))[0]?.status).toBe("PRINTED");
  await expect(alert).toHaveCount(0);
  expect(await sent()).toMatchObject([{device: kitchen,copies:2}]);
  expect(await jobs(orderId)).toMatchObject([{ id: job.id, status: "PRINTED", attempts: 3 }]);
  const closed = await page.evaluate(async orderId => {
    const api = window.gastronomy;
    const paid = await api.completeOrder({ orderId, finalStatus: "DELIVERED", payments: [{methodCode:"CASH",amountMinor:1_500_000}] });
    const shift = await api.closeCashSession({countedAmountMinor:1_600_000,closingFloatAmountMinor:100000});
    return {payments:paid.payments.length,difference:shift.differenceMinor};
  },orderId);
  expect(closed).toEqual({payments:1,difference:0});
});

test("si desaparece la impresora no se deriva a otra y cancelar el reintento mantiene el mismo trabajo", async () => {
  const orderId = await makeOrder();
  await driver("ok", [{ name: bill, isDefault: true, status: 0 }]);
  await expect(page.evaluate(orderId => window.gastronomy.printOrder({ orderId, kind: "KITCHEN_ORDER" }), orderId)).rejects.toThrow(/No se encontró/);
  const before = (await jobs(orderId))[0]!;
  await driver("unavailable");
  await expect(page.evaluate(jobId => window.gastronomy.retryPrint({ jobId }), before.id)).rejects.toThrow(/consultar la lista/);
  await driver("ok");
  await page.evaluate(async () => {
    const api = window.gastronomy;
    const { settings } = await api.bootstrap();
    await api.saveSettings({ ...settings, printing: { ...settings.printing,
      kitchen: { ...settings.printing.kitchen, mode: "SYSTEM_DIALOG", deviceName: "", autoPaper: false } } });
  });
  const preview = electron!.waitForEvent("window");
  const retry = page.evaluate(jobId => window.gastronomy.retryPrint({ jobId }), before.id);
  const win = await preview;
  await win.getByRole("button", { name: "Cancelar" }).click().catch(error => {
    if (!/target .*closed/i.test(String(error))) throw error;
  });
  expect(await retry).toMatchObject({ status: "SKIPPED" });
  expect((await jobs(orderId))[0]).toMatchObject({ id: before.id, status: "FAILED", attempts: 2 });
  expect(await sent()).toHaveLength(0);
});
