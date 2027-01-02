import { test, expect, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

let app: ElectronApplication | undefined;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-pause-return-"));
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
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {});
    await app.close().catch(() => {});
    app = undefined;
  }
  if (profile) {
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-pause-return-"))
      throw new Error("Perfil temporal inseguro");
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
    profile = "";
  }
});

async function seed() {
  const table = await page.evaluate(async () => {
    const api = window.gastronomy;
    await api.openCashSession({ openingAmountMinor: 1000000 });
    const { products } = await api.bootstrap();
    const table = await api.ensureTable({ number: 7 });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id, waiterUserId: "user-admin" });
    await api.addOrderItem({ orderId: order.id, productId: products.find(p => p.code === "MUZG")!.id, quantity: 1 });
    const confirmed = await api.confirmOrder({ orderId: order.id });
    await api.createCustomer({ name: "Martina Ríos", phone: "11 5550-0142", addresses: [
      { label: "Casa", address: "Las Acacias 128", deliveryFeeMinor: 150000 },
    ] });
    return confirmed;
  });
  expect(table.totalMinor).toBe(1500000);
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  await page.keyboard.press("F4");
  const initial = page.getByRole("dialog", { name: "Nuevo envío", exact: true });
  await expect(initial).toBeVisible();
  for (const name of ["Muzzarella grande", "Gaseosa 1,5 L"]) {
    await page.locator('[id^="order-editor-product-"]').filter({ hasText: name }).first().click();
    await expect(page.getByLabel("Cantidad de " + name)).toHaveValue("1");
  }
  await page.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  const details = page.getByRole("region", { name: "Datos del cliente y envío" });
  await details.getByRole("button", { name: "Teléfono", exact: true }).click();
  await details.getByRole("combobox", { name: /Buscar cliente/ }).fill("Mart");
  await details.getByRole("option", { name: /Martina Ríos/ }).click();
  await details.getByRole("button", { name: "Guardar datos", exact: true }).click();
  await expect(details).toBeHidden();
  await expect(page.getByRole("button", { name: "Pausar pedido", exact: true })).toBeEnabled();
  await expect(page.getByLabel("Buscar productos por código, nombre o categoría")).toBeFocused();
  await expect(page.getByLabel("Cantidad de Muzzarella grande")).toHaveValue("1");
  const draft = await page.evaluate(async () => (await window.gastronomy.bootstrap()).orders.find(
    o => o.lifecycleStatus === "DRAFT" && o.customerNameSnapshot === "Martina Ríos"
  ));
  expect(draft).toBeTruthy();
  expect(draft!.totalMinor).toBe(2100000);
  await expect.poll(async () => (await orderById(draft!.id)).intake?.state).toBe("EDITING");
  return { table, draft: draft! };
}

async function orderById(id: string) {
  return page.evaluate(async id => (await window.gastronomy.bootstrap()).orders.find(o => o.id === id)!, id);
}

function draftContents(order: Awaited<ReturnType<typeof orderById>>) {
  return {
    id: order.id, type: order.type, status: order.lifecycleStatus,
    name: order.customerNameSnapshot, phone: order.customerPhoneSnapshot,
    address: order.deliveryAddressSnapshot, fee: order.deliveryFeeMinor, total: order.totalMinor,
    items: order.items.map(item => ({ id: item.id, quantity: item.quantity })),
    paid: order.paidMinor, payments: order.payments.length,
  };
}

async function openTablePayment() {
  await page.keyboard.press("Control+k");
  const finder = page.getByRole("dialog", { name: "Buscar operaciones", exact: true });
  const search = finder.getByTestId("quick-operations-search");
  await search.fill("m7");
  await expect(finder.locator('[aria-selected="true"]')).toContainText("Mesa 7");
  await search.press("F8");
  const payment = page.getByRole("dialog", { name: "Cobrar pedido", exact: true });
  await expect(payment).toContainText("Mesa 7");
  return payment;
}

async function resumeDraft(id: string) {
  const editor = page.getByRole("dialog", { name: new RegExp(`Pedido #${(await orderById(id)).number} · Envío`) });
  const resume = editor.getByRole("button", { name: "Retomar pedido", exact: true });
  if (await resume.isVisible()) {
    await resume.click();
  } else {
    const bar = page.locator("[data-operation-bar]");
    const operation = bar.getByRole("button", { name: /Martina Ríos/ });
    if (await operation.isVisible()) {
      await operation.click();
    } else {
      await page.getByRole("link", { name: "Pedidos", exact: true }).click();
      await page.getByRole("tab", { name: /Martina Ríos/ }).click();
    }
  }
  await expect(editor).toBeVisible();
  await expect.poll(async () => (await orderById(id)).intake?.state).toBe("EDITING");
  await expect(editor.getByLabel("Cantidad de Muzzarella grande")).toHaveValue("1");
  await expect(editor.getByLabel("Cantidad de Gaseosa 1,5 L")).toHaveValue("1");
}

for (const returnAfterPayment of [true, false]) {
  test(`F8 pausa el envío y ${returnAfterPayment ? "vuelve al confirmar" : "permite retomar con un clic"}`, async () => {
    const { table, draft } = await seed();
    const contents = draftContents(await orderById(draft.id));
    const payment = await openTablePayment();
    await expect.poll(async () => (await orderById(draft.id)).intake?.state).toBe("WAITING");
    expect(draftContents(await orderById(draft.id))).toEqual(contents);
    expect((await orderById(table.id)).paidMinor).toBe(0);
    const back = payment.getByRole("checkbox", { name: "Volver al pedido después de cobrar", exact: true });
    await expect(back).toBeChecked();
    if (!returnAfterPayment) await back.uncheck();
    await payment.getByRole("button", { name: "Usar Efectivo", exact: true }).click();
    await payment.getByLabel("Efectivo", { exact: true }).fill("20000");
    await expect(payment).toContainText("5.000");
    // Selecting a payment or toggling return must not resume or charge anything.
    expect((await orderById(draft.id)).intake?.state).toBe("WAITING");
    expect((await orderById(table.id)).payments).toHaveLength(0);
    await payment.getByRole("button", { name: "Confirmar cobro", exact: true }).click();
    await expect(payment).toBeHidden();
    await expect.poll(async () => (await orderById(table.id)).paidMinor).toBe(1500000);
    const paid = await orderById(table.id);
    expect(paid.payments).toHaveLength(1);
    expect(paid.changeAmountMinor).toBe(500000);
    expect(draftContents(await orderById(draft.id))).toEqual(contents);
    if (returnAfterPayment) {
      await expect.poll(async () => (await orderById(draft.id)).intake?.state).toBe("EDITING");
      await expect(page.getByLabel("Cantidad de Muzzarella grande")).toHaveValue("1");
      await expect(page.getByLabel("Cantidad de Gaseosa 1,5 L")).toHaveValue("1");
    } else {
      expect((await orderById(draft.id)).intake?.state).toBe("WAITING");
      await resumeDraft(draft.id);
      expect(draftContents(await orderById(draft.id))).toEqual(contents);
    }
  });
}

test("pausa manual desde cabecera y retoma sin cobrar", async () => {
  const { table, draft } = await seed();
  const contents = draftContents(await orderById(draft.id));
  await page.getByRole("button", { name: "Pausar pedido", exact: true }).click();
  await expect.poll(async () => (await orderById(draft.id)).intake?.state).toBe("WAITING");
  await resumeDraft(draft.id);
  expect(draftContents(await orderById(draft.id))).toEqual(contents);
  expect((await orderById(table.id)).payments).toHaveLength(0);
});

test("cancelar el cobro no registra dinero ni retoma automáticamente", async () => {
  const { table, draft } = await seed();
  const contents = draftContents(await orderById(draft.id));
  const payment = await openTablePayment();
  await expect.poll(async () => (await orderById(draft.id)).intake?.state).toBe("WAITING");
  await payment.getByRole("checkbox", { name: "Volver al pedido después de cobrar", exact: true }).check();
  await payment.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(payment).toBeHidden();
  expect((await orderById(table.id)).payments).toHaveLength(0);
  expect((await orderById(draft.id)).intake?.state).toBe("WAITING");
  expect(draftContents(await orderById(draft.id))).toEqual(contents);
  await resumeDraft(draft.id);
});
