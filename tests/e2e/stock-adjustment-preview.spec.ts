import { expect, test, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

let app: ElectronApplication;
let page: Page;
let userData = "";

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-stock-preview-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  expect(resolve(await app.evaluate(({ app }) => app.getPath("userData")))).toBe(resolve(userData));
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
});

test.afterAll(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  if (dirname(resolve(userData)) !== resolve(tmpdir()) || !basename(userData).startsWith("gastronomy-stock-preview-")) {
    throw new Error("Unsafe stock preview profile cleanup");
  }
  await rm(userData, { recursive: true, force: true });
});

test("calcula la diferencia del recuento, conserva precisión y permite cancelar también stock sin control", async () => {
  const suffix = String(Date.now());
  const seeded = await page.evaluate(async (id) => {
    const api = window.gastronomy;
    const trackedCategory = await api.createCategory({ name: `Recuento ${id}`, stockControlEnabled: true });
    const untrackedCategory = await api.createCategory({ name: `Sin recuento ${id}`, stockControlEnabled: false });
    const prices = ["SALON", "TAKEAWAY", "DELIVERY"].map((priceListCode) => ({
      priceListCode: priceListCode as "SALON" | "TAKEAWAY" | "DELIVERY",
      amountMinor: 10000,
    }));
    const tracked = await api.createProduct({ categoryId: trackedCategory.id, name: `Stock prueba ${id}`, code: `STK${id}`, stockMinor: 24000, prices });
    const untracked = await api.createProduct({ categoryId: untrackedCategory.id, name: `Sin stock prueba ${id}`, code: `NSK${id}`, stockMinor: null, prices });
    return { tracked, untracked };
  }, suffix);

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.reload();
  await page.getByRole("link", { name: "Productos", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Catálogo, modificadores y stock" })).toBeVisible();
  const search = page.getByRole("textbox", { name: "Buscar productos" });
  await search.fill(seeded.tracked.code!);
  const trackedRow = page.locator(`tr[data-product-id="${seeded.tracked.id}"]`);
  await expect(trackedRow).toBeVisible();
  await trackedRow.getByRole("button", { name: /Stock actual/ }).click();

  const dialog = page.getByRole("dialog", { name: `Ajustar stock · ${seeded.tracked.name}` });
  await expect(dialog).toBeVisible();
  const current = dialog.locator(".op-metric").filter({ hasText: "Existencia actual" }).locator("strong");
  const difference = dialog.locator(".op-metric").filter({ hasText: "Diferencia" }).locator("strong");
  await expect(current).toHaveText("24");
  await expect(difference).toHaveText("—");

  const quantity = dialog.getByRole("textbox", { name: "Nueva existencia" });
  await quantity.fill("18,5");
  await expect(quantity).toHaveValue("18,5");
  await expect(difference).toHaveText("−5,5");
  await quantity.fill("24.125");
  await expect(difference).toHaveText("+0,125");
  await quantity.fill("");
  await expect(difference).toHaveText("—");
  await quantity.fill("18,5");
  await dialog.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const afterCancel = (await page.evaluate(async (productId) =>
    (await window.gastronomy.bootstrap()).products.find((product) => product.id === productId)?.stockMinor,
  seeded.tracked.id));
  expect(afterCancel).toBe(24000);

  await search.fill(seeded.untracked.code!);
  const untrackedRow = page.locator(`tr[data-product-id="${seeded.untracked.id}"]`);
  await expect(untrackedRow).toBeVisible();
  await untrackedRow.getByRole("button", { name: /Stock actual/ }).click();
  const untrackedDialog = page.getByRole("dialog", { name: `Ajustar stock · ${seeded.untracked.name}` });
  await expect(untrackedDialog.getByText("Stock sin control")).toBeVisible();
  await expect(untrackedDialog.locator(".op-metric").filter({ hasText: "Existencia actual" }).locator("strong")).toHaveText("Sin control");
  await expect(untrackedDialog.locator(".op-metric").filter({ hasText: "Diferencia" }).locator("strong")).toHaveText("—");
  await untrackedDialog.getByRole("button", { name: "Volver", exact: true }).click();
  await expect(untrackedDialog).toHaveCount(0);
  const untrackedAfterCancel = await page.evaluate(async (productId) =>
    (await window.gastronomy.bootstrap()).products.find((product) => product.id === productId)?.stockMinor,
  seeded.untracked.id);
  expect(untrackedAfterCancel).toBeNull();
});
