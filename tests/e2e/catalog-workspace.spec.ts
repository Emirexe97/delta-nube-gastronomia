import { launchConfiguredPos } from "./pos-fixture";
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-catalog-workspace-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  expect(
    resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
  ).toBe(resolve(profile));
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
      !basename(profile).startsWith("gastronomy-catalog-workspace-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});

test("el espacio de productos resume el catálogo real y cancelar una edición no altera productos ni categorías", async () => {
  const seeded = await page.evaluate(async () => {
    const api = window.gastronomy;
    const stockCategory = await api.createCategory({
      name: `Catálogo stock ${Date.now()}`,
      stockControlEnabled: true,
    });
    const noStockCategory = await api.createCategory({
      name: `Catálogo libre ${Date.now()}`,
      stockControlEnabled: false,
    });
    const suffix = String(Date.now());
    const prices = ["SALON", "TAKEAWAY", "DELIVERY"].map((priceListCode) => ({
      priceListCode: priceListCode as "SALON" | "TAKEAWAY" | "DELIVERY",
      amountMinor: 12345,
    }));
    const products = await Promise.all([
      api.createProduct({
        categoryId: stockCategory.id,
        name: `Catálogo agotado ${suffix}`,
        code: `CAT0${suffix}`,
        stockMinor: 0,
        prices,
      }),
      api.createProduct({
        categoryId: stockCategory.id,
        name: `Catálogo disponible ${suffix}`,
        code: `CAT1${suffix}`,
        stockMinor: 2500,
        prices,
      }),
      api.createProduct({
        categoryId: noStockCategory.id,
        name: `Catálogo libre ${suffix}`,
        code: `CAT2${suffix}`,
        stockMinor: null,
        prices,
      }),
    ]);
    const data = await api.bootstrap();
    return {
      products,
      categories: data.categories,
      allProducts: data.products,
    };
  });
  const expected = {
    total: seeded.allProducts.length,
    tracked: seeded.allProducts.filter((product) => product.stockMinor !== null)
      .length,
    empty: seeded.allProducts.filter(
      (product) => product.stockMinor !== null && product.stockMinor <= 0,
    ).length,
    usedCategories: new Set(
      seeded.allProducts.map((product) => product.categoryId),
    ).size,
  };
  expect(expected.usedCategories).toBeLessThan(seeded.categories.length);
  expect(expected.total).not.toBe(expected.tracked);
  expect(expected.empty).toBeGreaterThan(0);

  // The catalog route keeps its bootstrap snapshot; refresh after direct API seeding.
  await page.reload();
  await page.getByRole("link", { name: "Productos", exact: true }).click();
  const overview = page.getByRole("region", {
    name: "Resumen de todo el catálogo",
  });
  const figureValue = (label: string) =>
    overview
      .locator(".catalog-figure")
      .filter({ hasText: label })
      .locator("strong");
  await expect(figureValue("Artículos en catálogo")).toHaveText(
    String(expected.total),
  );
  await expect(figureValue("Con stock controlado")).toHaveText(
    String(expected.tracked),
  );
  await expect(figureValue("Sin existencias")).toHaveText(
    String(expected.empty),
  );
  await expect(
    overview
      .locator(".catalog-figure")
      .filter({ hasText: "Artículos en catálogo" }),
  ).toContainText(
    `en ${expected.usedCategories} ${expected.usedCategories === 1 ? "categoría" : "categorías"}`,
  );

  const rows = page.locator("tbody tr[data-product-id]");
  const matches = page.locator(".catalog-result");
  const expectMatches = (n: number) =>
    expect(matches).toHaveText(`${n} coincidencia${n === 1 ? "" : "s"}`);
  await expectMatches(expected.total);
  const stock = page.getByRole("combobox", { name: "Filtrar por stock" });
  await stock.selectOption("out");
  const outCount = seeded.allProducts.filter(
    (product) => product.stockMinor !== null && product.stockMinor <= 0,
  ).length;
  await expect(rows).toHaveCount(outCount);
  await expectMatches(outCount);
  await expect(
    page.locator(
      `tr[data-product-id="${seeded.products[0]!.id}"] [data-stock]`,
    ),
  ).toHaveText("0 u. · Agotado");
  await expect(
    page.locator(`tr[data-product-id="${seeded.products[2]!.id}"]`),
  ).toHaveCount(0);
  await stock.selectOption("untracked");
  const untrackedCount = seeded.allProducts.filter(
    (product) => product.stockMinor === null,
  ).length;
  await expect(rows).toHaveCount(untrackedCount);
  await expectMatches(untrackedCount);
  await expect(
    page.locator(
      `tr[data-product-id="${seeded.products[2]!.id}"] [data-stock]`,
    ),
  ).toHaveText("Sin control");
  await expect(figureValue("Sin existencias")).toHaveText(
    String(expected.empty),
  );
  await stock.selectOption("all");

  const query = page.getByRole("textbox", { name: "Buscar productos" });
  await query.fill(seeded.products[0]!.code!);
  await expect(rows).toHaveCount(1);
  await expectMatches(1);
  await expect(figureValue("Artículos en catálogo")).toHaveText(
    String(expected.total),
  );
  await expect(figureValue("Con stock controlado")).toHaveText(
    String(expected.tracked),
  );
  await expect(rows.first()).toContainText(seeded.products[0]!.name);
  await expect(rows.first().locator("td").nth(4)).toContainText("123,45");
  await query.fill("");
  const category = page.getByRole("combobox", {
    name: "Filtrar por categoría",
  });
  await category.selectOption(seeded.products[0]!.categoryId);
  const categoryCount = seeded.allProducts.filter(
    (product) => product.categoryId === seeded.products[0]!.categoryId,
  ).length;
  await expect(rows).toHaveCount(categoryCount);
  await expectMatches(categoryCount);
  await category.selectOption("");
  const status = page.getByRole("combobox", { name: "Filtrar por estado" });
  await status.selectOption("inactive");
  const inactiveCount = seeded.allProducts.filter(
    (product) => !product.active,
  ).length;
  await expect(rows).toHaveCount(inactiveCount);
  await expectMatches(inactiveCount);
  await status.selectOption("all");

  const before = await page.evaluate(async () => {
    const data = await window.gastronomy.bootstrap();
    return { products: data.products, categories: data.categories };
  });
  const row = page.locator(`tr[data-product-id="${seeded.products[0]!.id}"]`);
  await row
    .getByRole("button", {
      name: `Editar ${seeded.products[0]!.name}`,
      exact: true,
    })
    .click();
  await page
    .getByRole("textbox", { name: "Nombre", exact: true })
    .fill("Nombre descartado");
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  const discard = page.getByRole("dialog", { name: "¿Descartar los cambios del producto?", exact: true });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Descartar cambios", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await page.evaluate(async () => {
    const data = await window.gastronomy.bootstrap();
    return { products: data.products, categories: data.categories };
  });
  expect(after).toEqual(before);
});
