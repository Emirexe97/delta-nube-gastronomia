import { _electron, test, expect, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";
import type { DesktopApi } from "../../packages/contracts/src";

const prefix = "gastronomy-operator-session-";
let profile: string;
let electron: ElectronApplication | undefined;
let page: Page;

async function launch(restart = false) {
  const env = Object.fromEntries(Object.entries(process.env)
    .filter((item): item is [string, string] => !/^GASTRONOMY_/i.test(item[0]) && typeof item[1] === "string"));
  const options = {
    args: ["apps/desktop-shell", "--disable-background-networking", "--user-data-dir=" + profile],
    cwd: process.cwd(),
    env: { ...env, GASTRONOMY_E2E_BACKGROUND: "1",
      GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1", GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1" },
  };
  electron = restart ? await _electron.launch(options) : await launchConfiguredPos(options);
  page = await electron.firstWindow();
  await electron.evaluate(({ app }, dir) => {
    if (app.isPackaged || app.getPath("userData") !== dir) throw Error("Wrong disposable test profile");
  }, profile);
}

async function setupOperators() {
  return page.evaluate(async () => {
    const api: DesktopApi = window.gastronomy;
    const admin = (await api.bootstrap()).currentUser;
    const cashier = await api.createUser({ fullName: "QA Cajero", roleCode: "CASHIER", pin: "583194", authorizerPin: "748259" });
    const waiter = await api.createUser({ fullName: "QA Mozo", roleCode: "WAITER", pin: "274815", authorizerPin: "748259" });
    const manager = await api.createUser({ fullName: "QA Encargado", roleCode: "MANAGER", pin: "916372", authorizerPin: "748259" });
    return { admin, cashier, waiter, manager };
  });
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

test.setTimeout(120_000);

async function change(id: string, pin: string) {
  const start = performance.now();
  await page.evaluate(input => window.gastronomy.switchOperator!(input), { userId: id, pin });
  console.log("Verificación de operador (IPC):", Math.round(performance.now() - start), "ms");
  await page.reload();
  await expect(page.getByRole("button", { name: "Cambiar operador", exact: true })).toBeVisible();
  expect(await page.evaluate(async () => {
    const data = await window.gastronomy.bootstrap();
    return [data.currentUser.id, data.operatorIdentified];
  })).toEqual([id, true]);
}

test("mozo, encargado y cajero operan el mismo pedido con un PIN por cambio", async ({}, info) => {
  const users = await setupOperators();
  const cash = await page.evaluate(() => window.gastronomy.openCashSession({ openingAmountMinor: 100000 }));
  await page.evaluate(() => window.gastronomy.ensureTable({ number: 71 }));
  await page.reload();
  await page.getByRole("button", { name: "Cambiar operador", exact: true }).click();
  const changeDialog = page.getByRole("dialog", { name: "Cambiar operador" });
  await changeDialog.getByLabel("Empleado", { exact: true }).selectOption(users.waiter.id);
  await page.screenshot({ path: info.outputPath("cambio-operador.png") });
  await changeDialog.getByLabel("PIN personal", { exact: true }).fill("274815");
  await changeDialog.getByRole("button", { name: "Cambiar operador", exact: true }).click();
  await expect(page.getByRole("button", { name: "Cambiar operador", exact: true })).toContainText("QA Mozo");
  const id = await page.evaluate(async () => {
    const api = window.gastronomy;
    const data = await api.bootstrap();
    const order = await api.createOrder({ type: "DINE_IN", tableId: data.tables.find(t => t.number === 71)!.id, diningGuests: 2 });
    await api.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande", quantity: 1 });
    await api.confirmOrder({ orderId: order.id });
    return order.id;
  });
  await page.reload();
  await expect(page.getByRole("link", { name: "Salón", exact: true })).toBeVisible();
  for (const path of ["/configuracion", "/usuarios", "/caja", "/finanzas", "/auditoria", "/INFORMES/"]) {
    await page.evaluate(route => { location.hash = route; }, path);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/salon");
  }
  await page.keyboard.press("Control+p");
  await expect(page.getByRole("link", { name: "Usuarios", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Configuración", exact: true })).toHaveCount(0);
  await expect(page.evaluate(() => window.gastronomy.getAuditLog({ limit: 10, offset: 0 }))).rejects.toThrow(/permiso/i);
  await expect(page.evaluate(async () => window.gastronomy.saveSettings((await window.gastronomy.bootstrap()).settings))).rejects.toThrow(/permiso/i);
  await expect(page.evaluate(async orderId => window.gastronomy.completeOrder({ orderId, finalStatus: "DELIVERED",
    payments: [{ methodCode: "CASH", amountMinor: (await window.gastronomy.getOrder({ orderId })).totalMinor }] }), id)).rejects.toThrow(/permiso/i);
  await page.getByRole("button", { name: "Abrir pedido de mesa 71", exact: true }).click();
  const orderDialog = page.getByRole("dialog", { name: /Pedido #/ });
  await expect(orderDialog).toBeVisible();
  await page.keyboard.press("F8");
  await expect(orderDialog.getByRole("button", { name: /Cobrar/ })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("mozo.png") });
  await page.keyboard.press("Escape");

  await change(users.manager.id, "916372");
  await expect(page.evaluate(() => window.gastronomy.createUser({ fullName: "No permitido", roleCode: "WAITER", pin: "123789", authorizerPin: "748259" }))).rejects.toThrow(/permiso/i);
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("button", { name: "Abrir pedido de mesa 71", exact: true }).click();
  await orderDialog.getByRole("button", { name: "Aplicar descuento" }).click();
  const discount = page.getByRole("dialog", { name: "Aplicar descuento" });
  await expect(discount.locator('input[type="password"]')).toHaveCount(0);
  await discount.getByRole("textbox", { name: "Porcentaje" }).fill("10");
  await discount.getByLabel("Motivo").fill("Promoción QA");
  await expect(discount.getByRole("button", { name: "Aplicar", exact: true })).toBeEnabled();
  await page.screenshot({ path: info.outputPath("descuento.png"), animations: "disabled" });
  await discount.getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(discount).toBeHidden();
  await page.keyboard.press("Escape");
  await change(users.cashier.id, "583194");
  const result = await page.evaluate(async orderId => {
    const api = window.gastronomy;
    const order = await api.getOrder({ orderId });
    const paid = await api.completeOrder({ orderId, finalStatus: "DELIVERED", payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
    const closed = await api.closeCashSession({ countedAmountMinor: 100000 + order.totalMinor, closingFloatAmountMinor: 100000 });
    return { total: order.totalMinor, paymentCount: paid.payments.length, cash: closed.id, difference: closed.differenceMinor, by: closed.closedByName };
  }, id);
  expect(result).toEqual({ total: 1350000, paymentCount: 1, cash: cash.id, difference: 0, by: "QA Cajero" });
  await change(users.admin.id, "748259");
  await expect(page.getByRole("link", { name: "Usuarios", exact: true })).toBeVisible();
});

test("bloqueo y reinicio conservan el puesto cerrado hasta ingresar con el PIN correcto", async ({}, info) => {
  const users = await setupOperators();
  await page.getByRole("button", { name: "Cambiar operador", exact: true }).click();
  await page.getByRole("button", { name: "Bloquear puesto" }).click();
  await expect(page.getByRole("heading", { name: "Puesto bloqueado" })).toBeVisible();
  await expect(page.evaluate(() => window.gastronomy.bootstrap())).rejects.toThrow(/bloqueado/i);
  await electron!.close();
  electron = undefined;
  await launch(true);
  await expect(page.getByRole("heading", { name: "Puesto bloqueado" })).toBeVisible();
  await page.getByLabel("Empleado", { exact: true }).selectOption(users.cashier.id);
  await page.screenshot({ path: info.outputPath("puesto-bloqueado.png") });
  const pin = page.getByLabel("PIN personal", { exact: true });
  await pin.fill("000000");
  await pin.press("Enter");
  await expect(page.getByRole("alert")).toContainText("PIN incorrecto");
  await expect(page.evaluate(() => window.gastronomy.bootstrap())).rejects.toThrow(/bloqueado/i);
  await pin.fill("583194");
  await pin.press("Enter");
  await expect(page.getByRole("button", { name: "Cambiar operador", exact: true })).toContainText("QA Cajero");
});
