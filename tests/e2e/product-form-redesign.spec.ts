import { launchConfiguredPos } from "./pos-fixture";
import { resolveDiscardConfirmation } from "./discard-confirmation";
import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const prices = [
  { priceListCode: "SALON" as const, amountMinor: 125000 },
  { priceListCode: "TAKEAWAY" as const, amountMinor: 137500 },
  { priceListCode: "DELIVERY" as const, amountMinor: 150000 },
];

test("la ficha distingue inventario sin control de cero, guarda y luego abre otra ficha limpia", async () => {
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-product-form-redesign-"));
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    expect(resolve(await app.evaluate(({ app }) => app.getPath("userData")))).toBe(resolve(profile));
    const fixture = await page.evaluate(async (prices) => {
      const api = window.gastronomy;
      const categoryId = (await api.bootstrap()).categories.find((c) => c.active)!.id;
      const suffix = Date.now();
      const untracked = await api.createProduct({ categoryId, name: `Ficha libre ${suffix}`, stockMinor: null, prices });
      const zero = await api.createProduct({ categoryId, name: `Ficha cero ${suffix}`, stockMinor: 0, prices });
      return { untracked, zero };
    }, prices);
    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();

    const edit = async (name: string) => {
      await page.getByRole("button", { name: `Editar ${name}`, exact: true }).click();
      return page.getByRole("dialog", { name: `Editar · ${name}`, exact: true });
    };
    let sheet = await edit(fixture.zero.name);
    await expect(sheet.getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true");
    await sheet.getByRole("tab", { name: "Inventario", exact: true }).click();
    await expect(sheet.getByRole("checkbox", { name: "Controlar stock de este producto" })).toBeChecked();
    await expect(sheet.getByLabel("Stock actual", { exact: true })).toHaveValue("0");
    await sheet.getByLabel("Stock actual", { exact: true }).fill("7");
    await sheet.getByLabel("Motivo del cambio").fill("Guardar inventario QA");
    await sheet.getByLabel("PIN de autorización").fill("748259");
    await sheet.getByRole("button", { name: "Guardar cambios", exact: true }).click();
    await expect(sheet).not.toBeVisible();
    expect(await page.evaluate(async (id) => (await window.gastronomy.bootstrap()).products.find((p) => p.id === id)?.stockMinor, fixture.zero.id)).toBe(7000);

    // Opening a different product must mount a clean draft and start at General.
    sheet = await edit(fixture.untracked.name);
    await expect(sheet.getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true");
    await sheet.getByRole("tab", { name: "Inventario", exact: true }).click();
    await expect(sheet.getByRole("checkbox", { name: "Controlar stock de este producto" })).not.toBeChecked();
    await expect(sheet.getByRole("tabpanel", { name: "Inventario" }).getByText("Sin control de stock", { exact: true })).toBeVisible();
    await expect(sheet.getByLabel("Stock actual", { exact: true })).toHaveCount(0);
    expect(await page.evaluate(async (id) => (await window.gastronomy.bootstrap()).products.find((p) => p.id === id)?.stockMinor, fixture.untracked.id)).toBeNull();
    await sheet.getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(sheet).not.toBeVisible();
    expect(await page.evaluate(async (id) => (await window.gastronomy.bootstrap()).products.find((p) => p.id === id)?.stockMinor, fixture.untracked.id)).toBeNull();
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((win) => win.destroy()));
    await app.close();
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-product-form-redesign-")) throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});

test("la ficha cancela cambios también con Escape sin perder el borrador", async () => {
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-product-form-escape-"));
  const app = await launchConfiguredPos({ args: ["apps/desktop-shell", `--user-data-dir=${profile}`], cwd: process.cwd() });
  try {
    const page = await app.firstWindow();
    const product = await page.evaluate(async (prices) => {
      const api = window.gastronomy;
      const categoryId = (await api.bootstrap()).categories.find((c) => c.active)!.id;
      return api.createProduct({ categoryId, name: `Ficha Escape ${Date.now()}`, stockMinor: null, prices });
    }, prices);
    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await page.getByRole("tab", { name: "Productos", exact: true }).click();
    await page.getByRole("button", { name: `Editar ${product.name}`, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: `Editar · ${product.name}`, exact: true });
    await sheet.getByLabel("Nombre", { exact: true }).fill(`${product.name} borrador`);
    await sheet.press("Escape");
    await resolveDiscardConfirmation(page, "keep-editing");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Nombre", { exact: true })).toHaveValue(`${product.name} borrador`);
    await sheet.getByRole("button", { name: "Cancelar", exact: true }).click();
    await resolveDiscardConfirmation(page, "discard");
    await expect(sheet).not.toBeVisible();
    expect((await page.evaluate(async (id) => (await window.gastronomy.bootstrap()).products.find((p) => p.id === id), product.id))?.name).toBe(product.name);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((win) => win.destroy()));
    await app.close();
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-product-form-escape-")) throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});

test("costo manual/receta queda visible y persistente sin alterar los precios de venta", async () => {
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-product-cost-redesign-"));
  const app = await launchConfiguredPos({ args: ["apps/desktop-shell", `--user-data-dir=${profile}`], cwd: process.cwd() });
  try {
    const page = await app.firstWindow();
    const product = await page.evaluate(async (prices) => {
      const api = window.gastronomy;
      const categoryId = (await api.bootstrap()).categories.find((c) => c.active)!.id;
      return api.createProduct({ categoryId, name: `Ficha costo ${Date.now()}`, stockMinor: null, prices });
    }, prices);
    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await page.getByRole("tab", { name: "Ingredientes", exact: true }).click();
    await page.getByRole("button", { name: "Nuevo ingrediente", exact: true }).click();
    const ingredientDialog = page.getByRole("dialog", { name: "Nuevo ingrediente", exact: true });
    await ingredientDialog.getByLabel("Nombre del ingrediente", { exact: true }).fill(`Ingrediente ficha ${Date.now()}`);
    await ingredientDialog.getByLabel("Presentación del ingrediente", { exact: true }).fill("Unidad QA");
    await ingredientDialog.getByLabel("Unidad del ingrediente", { exact: true }).selectOption("KG");
    await ingredientDialog.getByLabel("Contenido de la presentación", { exact: true }).fill("1");
    await ingredientDialog.getByLabel("Costo de la presentación", { exact: true }).fill("500");
    await ingredientDialog.getByRole("button", { name: "Guardar ingrediente", exact: true }).click();
    await expect(ingredientDialog).not.toBeVisible();
    await page.getByRole("tab", { name: "Productos", exact: true }).click();
    await page.getByRole("button", { name: `Editar ${product.name}`, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: `Editar · ${product.name}`, exact: true });

    const reopen = async () => {
      await page.getByRole("button", { name: `Editar ${product.name}`, exact: true }).click();
      await expect(sheet.getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true");
    };
    // The cost operation closes the product form; reopen it to verify persisted values.
    await expect(sheet.getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true");
    await sheet.getByRole("tab", { name: "Precios", exact: true }).click();
    await expect(sheet.getByRole("button", { name: /Gestionar costo|Costo ·/i })).toBeVisible();
    const saleBefore = await page.evaluate(async (id) => (await window.gastronomy.bootstrap()).products.find((p) => p.id === id)!.prices, product.id);
    expect(saleBefore).toEqual(product.prices);
    expect(saleBefore).toContainEqual(expect.objectContaining({ priceListCode: "SALON", amountMinor: 125000 }));
    await sheet.getByRole("button", { name: /Gestionar costo|Costo ·/i }).click();
    let cost = page.getByRole("dialog", { name: `Costo · ${product.name}`, exact: true });
    await expect(cost.getByLabel("Costo manual por unidad", { exact: true })).toBeVisible();
    await cost.getByLabel("Costo manual por unidad", { exact: true }).fill("125");
    await cost.getByRole("button", { name: "Guardar costo", exact: true }).click();
    await expect(cost).not.toBeVisible();
    let config = await page.evaluate((productId) => window.gastronomy.getProductCostConfiguration({ productId }), product.id);
    expect(config).toMatchObject({ recipeEnabled: false, manualUnitCostMinor: 12500 });
    await reopen();
    const generalCost = sheet.locator(".pf-metrics .op-metric").filter({ hasText: "Costo unitario" });
    await expect(generalCost).toContainText(/\$\s*125(?:,00)?/);
    await sheet.getByRole("tab", { name: "Precios", exact: true }).click();
    await expect(sheet.locator(".pf-cost-quick strong")).toHaveText(/^\$\s*125(?:,00)?$/);

    // Round trip through recipe mode and back to manual must preserve both sources.
    await sheet.getByRole("button", { name: /Gestionar costo|Costo ·/i }).click();
    cost = page.getByRole("dialog", { name: `Costo · ${product.name}`, exact: true });
    await cost.getByRole("checkbox", { name: "Calcular costo por ingredientes", exact: true }).check();
    const ingredient = await page.evaluate(async () => (await window.gastronomy.listIngredients())[0]!);
    await cost.getByLabel("Ingrediente 1", { exact: true }).selectOption(ingredient.id);
    await cost.getByLabel("Cantidad 1", { exact: true }).fill("1");
    await cost.getByRole("button", { name: "Guardar costo", exact: true }).click();
    await expect(cost).not.toBeVisible();
    config = await page.evaluate((productId) => window.gastronomy.getProductCostConfiguration({ productId }), product.id);
    expect(config.recipeEnabled).toBe(true);
    expect(config.recipeItems.length).toBeGreaterThan(0);
    await reopen();
    await expect(generalCost).toContainText("Según ingredientes");
    await sheet.getByRole("tab", { name: "Precios", exact: true }).click();
    await sheet.getByRole("button", { name: /Gestionar costo|Costo ·/i }).click();
    cost = page.getByRole("dialog", { name: `Costo · ${product.name}`, exact: true });
    await expect(cost.getByRole("checkbox", { name: "Calcular costo por ingredientes", exact: true })).toBeChecked();
    await cost.getByRole("checkbox", { name: "Calcular costo por ingredientes", exact: true }).uncheck();
    await expect(cost.getByLabel("Costo manual por unidad", { exact: true })).toHaveValue(/^125(?:,00)?$/);
    await cost.getByRole("button", { name: "Guardar costo", exact: true }).click();
    await expect(cost).not.toBeVisible();
    config = await page.evaluate((productId) => window.gastronomy.getProductCostConfiguration({ productId }), product.id);
    expect(config).toMatchObject({ recipeEnabled: false, manualUnitCostMinor: 12500 });
    expect(config.recipeItems.length).toBeGreaterThan(0);
    const saleAfter = await page.evaluate(async (id) => (await window.gastronomy.bootstrap()).products.find((p) => p.id === id)!.prices, product.id);
    expect(saleAfter).toEqual(saleBefore);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((win) => win.destroy()));
    await app.close();
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-product-cost-redesign-")) throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});
