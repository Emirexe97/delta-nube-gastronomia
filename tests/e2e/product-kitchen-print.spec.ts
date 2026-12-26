import { launchConfiguredPos } from "./pos-fixture";
import { test, expect, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-kitchen-product-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.destroy();
    });
    await app.close();
  }
  if (profile) await rm(profile, { recursive: true, force: true });
});

async function openPreview(orderId: string, kind: "KITCHEN_ORDER" | "CUSTOMER_BILL") {
  await page.evaluate(({ orderId, kind }) => {
    (window as any).__kitchenProductPrint = null;
    void window.gastronomy.printOrder({ orderId, kind }).then(
      (result) => { (window as any).__kitchenProductPrint = result; },
      (error: Error) => { (window as any).__kitchenProductPrint = { error: error.message }; },
    );
  }, { orderId, kind });
  await expect.poll(() => app.windows().filter(w => w.url().includes("print-preview-controls")).length,
    { timeout: 30_000 }).toBe(1);
  return app.windows().find(w => w.url().includes("print-preview-controls"))!;
}

async function cancelPreview(preview: Page) {
  try {
    await preview.getByRole("button", { name: "Cancelar" }).click();
  } catch (error) {
    if (!/target page, context or browser has been closed|target closed/i.test(String(error))) throw error;
    await expect.poll(() => preview.isClosed()).toBe(true);
  }
  await expect.poll(() => page.evaluate(() => (window as any).__kitchenProductPrint))
    .toMatchObject({ status: "SKIPPED" });
}

test("la ficha controla el nombre y la inclusión en comanda sin alterar la cuenta", async () => {
  const products = await page.evaluate(async () => {
    const api = window.gastronomy;
    const categoryId = (await api.bootstrap()).categories.find(c => c.active)!.id;
    const prices = [
      { priceListCode: "SALON" as const, amountMinor: 10000 },
      { priceListCode: "TAKEAWAY" as const, amountMinor: 10000 },
      { priceListCode: "DELIVERY" as const, amountMinor: 10000 },
    ];
    const aliased = await api.createProduct({ categoryId, name: "Plato cliente QA", prices });
    const fallback = await api.createProduct({ categoryId, name: "Plato original QA", prices });
    const excluded = await api.createProduct({
      categoryId, name: "Bebida cliente QA", prices,
      kitchenName: "Bebida cocina QA",
    });
    return { aliased, fallback, excluded };
  });
  expect(products.aliased.printInKitchen).toBe(true);

  await page.reload();
  await page.getByRole("link", { name: "Productos", exact: true }).click();
  for (const product of [products.aliased, products.excluded]) {
    await page.getByRole("button", { name: `Editar ${product.name}`, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: `Editar · ${product.name}`, exact: true });
    const print = sheet.getByRole("checkbox", { name: "Imprimir en cocina" });
    await expect(print).toBeChecked();
    if (product.id === products.excluded.id) await print.uncheck();
    else await sheet.getByLabel("Nombre para cocina").fill("Pase cocina QA");
    await sheet.getByLabel("Motivo del cambio").fill("Configuración de comanda QA");
    await sheet.getByLabel("PIN de autorización").fill("748259");
    await sheet.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await expect(sheet).not.toBeVisible();
  }

  // Verify the persisted configuration before creating the order.
  const saved = await page.evaluate(async (ids) => {
    const data = await window.gastronomy.bootstrap();
    return ids.map(id => data.products.find(p => p.id === id)!);
  }, [products.aliased.id, products.fallback.id, products.excluded.id]);
  expect(saved[0]).toMatchObject({ name: "Plato cliente QA", kitchenName: "Pase cocina QA", printInKitchen: true });
  expect(saved[1]!.kitchenName ?? null).toBeNull();
  expect(saved[1]!.printInKitchen).toBe(true);
  expect(saved[2]!.printInKitchen).toBe(false);

  const orderId = await page.evaluate(async (ids) => {
    const api = window.gastronomy;
    const data = await api.bootstrap();
    if (!data.cashSession) await api.openCashSession({ openingAmountMinor: 0 });
    const table = await api.ensureTable({ number: 67 });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    for (const productId of ids) {
      await api.addOrderItem({ orderId: order.id, productId, quantity: 1 });
    }
    await api.confirmOrder({ orderId: order.id });
    await api.saveSettings({
      ...data.settings,
      printing: {
        ...data.settings.printing,
        kitchen: { ...data.settings.printing.kitchen, mode: "SYSTEM_DIALOG" },
        bill: { ...data.settings.printing.bill, mode: "SYSTEM_DIALOG" },
      },
    });
    return order.id;
  }, [products.aliased.id, products.fallback.id, products.excluded.id]);

  const kitchen = await openPreview(orderId, "KITCHEN_ORDER");
  await expect(kitchen.locator(".product")).toHaveCount(2);
  await expect(kitchen.locator(".product")).toContainText(["Pase cocina QA", "Plato original QA"]);
  await expect(kitchen.getByText("Plato cliente QA", { exact: true })).toHaveCount(0);
  await expect(kitchen.getByText(/Bebida cliente QA|Bebida cocina QA/)).toHaveCount(0);
  await cancelPreview(kitchen);

  const bill = await openPreview(orderId, "CUSTOMER_BILL");
  await expect(bill.locator(".product")).toHaveCount(3);
  await expect(bill.locator(".product")).toContainText([
    "Plato cliente QA", "Plato original QA", "Bebida cliente QA",
  ]);
  await expect(bill.getByText(/Pase cocina QA|Bebida cocina QA/)).toHaveCount(0);
  await cancelPreview(bill);

  const order = await page.evaluate(async (id) =>
    (await window.gastronomy.bootstrap()).orders.find(o => o.id === id), orderId);
  expect(order?.items).toHaveLength(3);
  expect(order?.totalMinor).toBe(30000);
});
