import { test, expect, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-multitask-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(resolve(await app.evaluate(({ app }) => app.getPath("userData")))).toBe(resolve(profile));
});

test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy()));
    await app.close();
  }
  if (profile) {
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-multitask-"))
      throw new Error("Perfil temporal inseguro");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

async function seed() {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    await api.openCashSession({ openingAmountMinor: 1000000 });
    const data = await api.bootstrap();
    const productId = data.products.find(p => p.code === "MUZG")!.id;
    async function create(number: number) {
      const table = await api.ensureTable({ number });
      const draft = await api.createOrder({ type: "DINE_IN", tableId: table.id, waiterUserId: "user-admin" });
      await api.addOrderItem({ orderId: draft.id, productId });
      return api.confirmOrder({ orderId: draft.id });
    }
    return { first: await create(91), second: await create(92), productId };
  });
  await page.reload();
  return fixture;
}

async function openPayment(number: number) {
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("button", { name: `Abrir pedido de mesa ${number}`, exact: true }).click();
  const editor = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: /Cobrar.*F8/ }).click();
  const payment = page.getByRole("dialog", { name: "Cobrar pedido", exact: true });
  await expect(payment).toBeVisible();
  return payment;
}

for (const close of ["button", "escape"] as const) {
  test(`minimizar con ${close} conserva el pago mixto sin registrar dinero`, async () => {
    const fixture = await seed();
    const before = await page.evaluate(() => window.gastronomy.bootstrap());
    const payment = await openPayment(91);
    await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
    await payment.getByLabel("Efectivo", { exact: true }).fill("123");
    await payment.getByLabel("Transferencia", { exact: true }).fill("456");
    await page.screenshot({ path: test.info().outputPath("cobro-mixto.png") });
    if (close === "button") await payment.getByRole("button", { name: "Minimizar cobro", exact: true }).click();
    else await page.keyboard.press("Escape");
    await expect(payment).toBeHidden();
    const operations = page.locator("[data-operation-bar]");
    await expect(operations).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("barra-operaciones.png") });
    const resume = operations.getByRole("button", { name: /Mesa 91.*cobrar/i });
    await expect(resume).toBeVisible();
    await resume.click();
    await expect(payment).toBeVisible();
    await expect(payment.getByLabel("Efectivo", { exact: true })).toHaveValue("123");
    await expect(payment.getByLabel("Transferencia", { exact: true })).toHaveValue("456");
    const after = await page.evaluate(() => window.gastronomy.bootstrap());
    expect(after.orders.find(o => o.id === fixture.first.id)?.paidMinor).toBe(0);
    expect(after.cashSession).toEqual(before.cashSession);
  });
}

test("un cambio de saldo invalida el borrador de cobro minimizado", async () => {
  const fixture = await seed();
  const payment = await openPayment(91);
  await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
  await payment.getByLabel("Efectivo", { exact: true }).fill("123");
  await payment.getByLabel("Transferencia", { exact: true }).fill("456");
  await payment.getByRole("button", { name: "Minimizar cobro", exact: true }).click();
  await page.evaluate(async ({ id, productId }) => {
    await window.gastronomy.addOrderItem({ orderId: id, productId });
  }, { id: fixture.first.id, productId: fixture.productId });
  const operations = page.locator("[data-operation-bar]");
  await operations.getByRole("button", { name: /Mesa 91.*cobrar/i }).click();
  await expect(payment).toBeHidden();
  await expect(page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ })).toBeVisible();
  await expect(page.getByText("El pedido cambió o ya no se puede cobrar. Revisá el saldo antes de volver a cobrar.", { exact: true })).toBeVisible();
  const after = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(after.orders.find(o => o.id === fixture.first.id)?.paidMinor).toBe(0);
});

test("un cobro mixto retomado se confirma una sola vez en su mesa", async () => {
  const fixture = await seed();
  const payment = await openPayment(91);
  await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
  await payment.getByLabel("Efectivo", { exact: true }).fill("300");
  await payment.getByLabel("Transferencia", { exact: true }).fill(String(fixture.first.totalMinor / 100 - 300));
  await payment.getByLabel("Referencia / comprobante").fill("OP-123");
  await page.keyboard.press("Control+k");
  const finder = page.getByRole("dialog", { name: "Buscar operaciones" });
  await finder.getByTestId("quick-operations-search").fill("Mesa 92");
  await finder.getByRole("button", { name: "Cobrar", exact: true }).click();
  await expect(payment.getByText(/Mesa 92/).first()).toBeVisible();
  await payment.getByRole("button", { name: /Mesa 91.*Por cobrar/ }).click();
  await expect(payment.getByLabel("Referencia / comprobante")).toHaveValue("OP-123");
  await payment.getByRole("button", { name: "Confirmar cobro", exact: true }).click();
  await expect(payment).toBeHidden();
  const result = await page.evaluate(() => window.gastronomy.bootstrap());
  const paid = result.orders.find(o => o.id === fixture.first.id)!;
  expect(paid.paidMinor).toBe(fixture.first.totalMinor);
  expect(paid.payments).toHaveLength(2);
  expect(result.orders.find(o => o.id === fixture.second.id)?.paidMinor).toBe(0);
});


for (const [key, title] of [["F3", "Nuevo pedido para retirar"], ["F4", "Nuevo envío"]] as const) {
  for (const trigger of ["teclado", "barra"] as const) test(`${key} desde ${trigger} permite atender otra operación sin perder el cobro`, async () => {
    const fixture = await seed();
    const payment = await openPayment(91);
    await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
    await payment.getByLabel("Efectivo", { exact: true }).fill("123");
    await payment.getByLabel("Transferencia", { exact: true }).fill("456");
    if (trigger === "teclado") await page.keyboard.press(key);
    else await payment.locator("[data-operation-bar]").getByTitle(
      key === "F3" ? "Nuevo retiro (F3)" : "Nuevo envío (F4)"
    ).click();
    const newOrder = page.getByRole("dialog", { name: title, exact: true });
    await expect(newOrder).toBeVisible();
    await expect(newOrder.getByPlaceholder(/Código, nombre, categoría/)).toBeFocused();
    await expect(payment).toBeHidden();
    await page.locator("[data-operation-bar]").getByRole("button", { name: /Mesa 91.*cobrar/i }).click();
    await expect(newOrder).toBeHidden();
    await expect(payment.getByLabel("Efectivo", { exact: true })).toHaveValue("123");
    await expect(payment.getByLabel("Transferencia", { exact: true })).toHaveValue("456");
    const data = await page.evaluate(() => window.gastronomy.bootstrap());
    expect(data.orders.find(o => o.id === fixture.first.id)?.paidMinor).toBe(0);
  });
}

for (const [key, title, type] of [
  ["F3", "Nuevo pedido para retirar", "Para retirar"],
  ["F4", "Nuevo envío", "Envío"],
] as const) {
  test(`${key}: producto primero, cliente después conserva el mismo pedido`, async () => {
    await page.evaluate(() => window.gastronomy.openCashSession({ openingAmountMinor: 1000000 }));
    await page.reload();
    await page.getByRole("link", { name: "Pedidos", exact: true }).click();
    const before = await page.evaluate(() => window.gastronomy.bootstrap());
    await page.keyboard.press(key);
    const initial = page.getByRole("dialog", { name: title, exact: true });
    const search = initial.getByPlaceholder(/Código, nombre, categoría/);
    await expect(search).toBeFocused();
    expect((await page.evaluate(() => window.gastronomy.bootstrap())).orders).toEqual(before.orders);
    await search.fill("MUZG");
    await initial.locator('[id^="order-editor-product-"]').filter({ hasText: "Muzzarella grande" }).click();
    const editor = page.getByRole("dialog", { name: new RegExp(`Pedido #\\d+ · ${type}`) });
    await expect(editor.getByLabel("Cantidad de Muzzarella grande")).toHaveValue("1");
    const draft = await page.evaluate(async () => (await window.gastronomy.bootstrap()).orders.find(
      o => o.lifecycleStatus === "DRAFT" && o.items.length === 1
    )!);
    expect(draft).toBeTruthy();
    await editor.getByRole("button", { name: "Agregar cliente", exact: true }).click();
    const details = editor.getByRole("region", { name: "Datos del cliente y envío" });
    await details.getByLabel("Nombre del cliente *", { exact: true }).fill("Cliente después del producto");
    await details.getByLabel("Teléfono *", { exact: true }).fill("1155551234");
    if (key === "F4") await details.getByLabel("Dirección *", { exact: true }).fill("Calle E2E 123");
    await details.getByRole("button", { name: "Guardar datos", exact: true }).click();
    await expect(details).toBeHidden();
    await expect(editor.getByLabel("Cantidad de Muzzarella grande")).toHaveValue("1");
    const saved = await page.evaluate(async id => (await window.gastronomy.bootstrap()).orders.find(o => o.id === id), draft.id);
    expect(saved?.items.map(item => item.id)).toEqual(draft.items.map(item => item.id));
    expect(saved?.customerNameSnapshot).toBe("Cliente después del producto");
    expect(saved?.paidMinor).toBe(0);
  });
}

async function configurePrinter(fail = false, delay = 0) {
  await app.evaluate(({ app, BrowserWindow }, { fail, delay }) => {
    const install = (window: any) => {
      window.webContents.getPrintersAsync = async () => [{ name: "QA multitarea", isDefault: true }];
      window.webContents.print = (_options: unknown, callback: (ok: boolean) => void) => {
        (app as any).__multitaskPrints = ((app as any).__multitaskPrints ?? 0) + 1;
        if (delay) setTimeout(() => callback(!fail), delay);
        else callback(!fail);
      };
    };
    app.on("browser-window-created", (_event, window) => install(window));
    BrowserWindow.getAllWindows().forEach(install);
  }, { fail, delay });
  await page.evaluate(async () => {
    const api = window.gastronomy;
    const { settings } = await api.bootstrap();
    settings.printing.bill = { ...settings.printing.bill, mode: "SYSTEM_DIRECT", deviceName: "QA multitarea" };
    await api.saveSettings(settings);
  });
}

test("Ctrl+K imprime otra mesa sin registrar ni perder el cobro en curso", async () => {
  const fixture = await seed();
  await configurePrinter();
  const payment = await openPayment(91);
  await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
  await payment.getByLabel("Efectivo", { exact: true }).fill("123");
  await payment.getByLabel("Transferencia", { exact: true }).fill("456");
  await payment.getByLabel("Transferencia", { exact: true }).focus();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Buscar operaciones", exact: true });
  await expect(search).toBeVisible();
  await search.getByTestId("quick-operations-search").fill("Mesa 92");
  const row = search.getByTestId(`quick-operation-${fixture.second.id}`);
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Imprimir cuenta", exact: true }).click();
  await expect.poll(() => page.evaluate(async id => (await window.gastronomy.bootstrap()).printJobs.some(
    j => j.orderId === id && j.kind === "CUSTOMER_BILL" && j.status === "PRINTED"
  ), fixture.second.id)).toBe(true);
  expect(await app.evaluate(({ app }) => (app as any).__multitaskPrints)).toBe(1);
  await expect(search).toBeHidden();
  await expect(payment).toBeVisible();
  await expect(payment.getByLabel("Efectivo", { exact: true })).toHaveValue("123");
  await expect(payment.getByLabel("Transferencia", { exact: true })).toHaveValue("456");
  await expect(payment.getByLabel("Transferencia", { exact: true })).toBeFocused();
  const data = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(data.orders.find(o => o.id === fixture.first.id)?.paidMinor).toBe(0);
  expect(data.orders.find(o => o.id === fixture.second.id)?.paidMinor).toBe(0);
});

test("si falla la impresión Ctrl+K queda abierto y conserva el cobro", async () => {
  const fixture = await seed();
  await configurePrinter(true);
  const payment = await openPayment(91);
  await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
  await payment.getByLabel("Efectivo", { exact: true }).fill("123");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Buscar operaciones", exact: true });
  await search.getByTestId("quick-operations-search").fill("Mesa 92");
  await search.getByTestId(`quick-operation-${fixture.second.id}`)
    .getByRole("button", { name: "Imprimir cuenta", exact: true }).click();
  await expect(search.getByRole("alert")).toBeVisible();
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(payment.getByLabel("Efectivo", { exact: true })).toHaveValue("123");
  const data = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(data.orders.find(o => o.id === fixture.first.id)?.paidMinor).toBe(0);
  expect(data.orders.find(o => o.id === fixture.second.id)?.paidMinor).toBe(0);
});

test("una impresión tardía no cierra la búsqueda si cambió la consulta", async () => {
  const fixture = await seed();
  await configurePrinter(false, 3000);
  const payment = await openPayment(91);
  await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
  await payment.getByLabel("Efectivo", { exact: true }).fill("123");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog", { name: "Buscar operaciones", exact: true });
  const input = search.getByTestId("quick-operations-search");
  await input.fill("Mesa 92");
  await search.getByTestId(`quick-operation-${fixture.second.id}`)
    .getByRole("button", { name: "Imprimir cuenta", exact: true }).click();
  await input.fill("Mesa 91");
  await expect.poll(() => page.evaluate(async id => (await window.gastronomy.bootstrap()).printJobs.some(
    j => j.orderId === id && j.kind === "CUSTOMER_BILL" && j.status === "PRINTED"
  ), fixture.second.id), { timeout: 15000 }).toBe(true);
  await expect(search).toBeVisible();
  await expect(input).toHaveValue("Mesa 91");
  await page.keyboard.press("Escape");
  await expect(payment.getByLabel("Efectivo", { exact: true })).toHaveValue("123");
});

test("Completar resto asigna sólo el medio elegido y requiere confirmar a mano", async () => {
  const fixture = await seed();
  const payment = await openPayment(91);
  await payment.getByRole("button", { name: "Pago mixto", exact: true }).click();
  const cash = payment.getByLabel("Efectivo", { exact: true });
  const transfer = payment.getByLabel("Transferencia", { exact: true });
  await expect(cash).toBeFocused();
  await cash.fill("300");
  await expect(transfer).toHaveValue("");
  await payment.getByTestId("mixed-method-TRANSFER").getByRole("button", { name: "Completar resto", exact: true }).click();
  await expect(cash).toHaveValue("300");
  await expect(transfer).toHaveValue(String(fixture.first.totalMinor / 100 - 300));
  await expect(payment).toBeVisible();
  const before = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(before.orders.find(o => o.id === fixture.first.id)?.paidMinor).toBe(0);
  await payment.getByRole("button", { name: "Confirmar cobro", exact: true }).click();
  await expect(payment).toBeHidden();
  const after = await page.evaluate(() => window.gastronomy.bootstrap());
  const paid = after.orders.find(o => o.id === fixture.first.id)!;
  expect(paid.paidMinor).toBe(fixture.first.totalMinor);
  expect(paid.payments).toHaveLength(2);
});

for (const surface of ["Salón", "Pedidos"] as const) {
  test(`acciones directas de imprimir y cobrar desde el panel de ${surface}`, async () => {
    const fixture = await seed();
    await configurePrinter();
    const order = surface === "Salón" ? fixture.first : await page.evaluate(async productId => {
      const api = window.gastronomy;
      const draft = await api.createOrder({ type: "TAKEAWAY", customerName: "Panel directo", customerPhone: "1155551234" });
      await api.addOrderItem({ orderId: draft.id, productId });
      return api.confirmOrder({ orderId: draft.id });
    }, fixture.productId);
    await page.reload();
    await page.getByRole("link", { name: surface, exact: true }).click();
    if (surface === "Salón") {
      await page.getByRole("tab", { name: "Vista clásica", exact: true }).click();
      await page.getByRole("button", { name: "Abrir pedido de mesa 91", exact: true }).hover();
    } else {
      await page.locator(`tr[data-order-id="${order.id}"]`).hover();
    }
    const panel = page.getByRole("region", { name: surface === "Salón" ? "Mesa en foco" : "Pedido en foco" });
    await expect(panel).toContainText(`#${order.number}`);
    await panel.getByRole("button", { name: "Imprimir cuenta", exact: true }).click();
    await expect.poll(() => page.evaluate(async id => (await window.gastronomy.bootstrap()).printJobs.some(
      job => job.orderId === id && job.kind === "CUSTOMER_BILL" && job.status === "PRINTED"
    ), order.id)).toBe(true);
    await expect(page.getByRole("dialog", { name: /Pedido #\d+/ })).toBeHidden();
    await panel.getByRole("button", { name: "Cobrar", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Cobrar pedido", exact: true })).toBeVisible();
    const data = await page.evaluate(() => window.gastronomy.bootstrap());
    expect(data.orders.find(o => o.id === order.id)?.paidMinor).toBe(0);
  });
}

for (const action of ["Enter", "F8"] as const) {
  test(`Ctrl+K permite elegir con flechas y ${action} sin registrar pago`, async () => {
    const fixture = await seed();
    await page.getByRole("link", { name: "Salón", exact: true }).click();
    await expect(page.getByRole("region", { name: "Mesa en foco" })).toBeVisible();
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog", { name: "Buscar operaciones", exact: true });
    const input = search.getByTestId("quick-operations-search");
    await input.fill(action === "Enter" ? "m9" : "Mesa 9");
    const active = search.locator('[aria-selected="true"]');
    await expect(active).toHaveCount(1);
    await expect(active).toContainText("Mesa 92");
    await input.press("ArrowDown");
    await expect(active).toContainText("Mesa 91");
    await input.press(action);
    await expect(search).toBeHidden();
    if (action === "Enter") {
      await expect(page.getByRole("dialog", { name: new RegExp(`Pedido #${fixture.first.number} · Salón`) })).toBeVisible();
      await expect(page.getByRole("dialog", { name: "Cobrar pedido" })).toBeHidden();
    } else {
      const payment = page.getByRole("dialog", { name: "Cobrar pedido", exact: true });
      await expect(payment).toBeVisible();
      await expect(payment).toContainText("Mesa 91");
    }
    const data = await page.evaluate(() => window.gastronomy.bootstrap());
    expect(data.orders.find(o => o.id === fixture.first.id)?.paidMinor).toBe(0);
    expect(data.orders.find(o => o.id === fixture.second.id)?.paidMinor).toBe(0);
  });
}
