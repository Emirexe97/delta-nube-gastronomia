import { launchConfiguredPos } from "./pos-fixture";
import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

test("editor interno filtra, calcula heredados y persiste propios con autorización", async () => {
  const profile = await mkdtemp(
    join(tmpdir(), "gastronomy-price-books-internal-"),
  );
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    expect(
      resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
    ).toBe(resolve(profile));
    const fixture = await page.evaluate(async () => {
      const api = window.gastronomy;
      const category = await api.createCategory({
        name: "Especialidades de estación",
      });
      const products = await Promise.all(
        (
          [
            ["Lista interna heredado Alfa", "PB-INTERNAL-ALFA", 1234500],
            ["Lista interna heredado Beta", "PB-INTERNAL-BETA", 987650],
            ["Lista interna propio Gamma", "PB-INTERNAL-GAMMA", 235000],
          ] as const
        ).map(([name, code, baseMinor]) =>
          api.createProduct({
            categoryId: category.id,
            name,
            code,
            priceBook: { baseMinor, overrides: {} },
            prices: [
              { priceListCode: "SALON", amountMinor: baseMinor },
              { priceListCode: "TAKEAWAY", amountMinor: baseMinor },
              { priceListCode: "DELIVERY", amountMinor: baseMinor },
            ],
          }),
        ),
      );
      return {
        categoryName: category.name,
        productIds: products.map((product) => product.id),
      };
    });

    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await page
      .getByRole("tab", { name: "Listas de precios", exact: true })
      .click();
    const overview = page.getByRole("region", { name: "Listas disponibles" });
    const editor = page.getByRole("region", {
      name: "Editor de lista de precios",
    });
    const bookName = "Lista interna E2E derivada";
    const alpha = editor.getByRole("row", {
      name: "Lista interna heredado Alfa",
      exact: true,
    });
    const beta = editor.getByRole("row", {
      name: "Lista interna heredado Beta",
      exact: true,
    });
    const gamma = editor.getByRole("row", {
      name: "Lista interna propio Gamma",
      exact: true,
    });
    const search = editor.getByLabel("Buscar producto en lista de precios");
    const productRows = editor.locator("tbody tr[aria-label]");
    const fixedPrice = gamma.getByLabel(
      "Precio fijo Lista interna propio Gamma",
    );

    await page
      .getByRole("button", { name: "Nueva lista", exact: true })
      .click();
    await editor.getByLabel("Nombre", { exact: true }).fill(bookName);
    await editor
      .getByLabel("Porcentaje sobre Principal", { exact: true })
      .fill("12");
    await editor
      .getByLabel("Redondeo de precios calculados", { exact: true })
      .selectOption({ label: "A las decenas" });

    await search.fill("PB-INTERNAL-ALFA");
    await expect(alpha).toContainText(/13\.830/);
    await search.fill("Lista interna propio Gamma");
    await expect(gamma).toBeVisible();
    await search.fill(fixture.categoryName);
    await expect(productRows).toHaveCount(3);
    await search.fill("no existe en fixture");
    await expect(
      editor.getByText("No hay productos que coincidan.", { exact: true }),
    ).toBeVisible();
    await search.fill(fixture.categoryName);

    await gamma
      .getByRole("button", { name: "Fijar precio", exact: true })
      .click();
    await gamma
      .getByLabel("Precio fijo Lista interna propio Gamma")
      .fill("3.333,33");
    const ownFilter = editor.getByRole("checkbox", {
      name: /Sólo precios propios/i,
    });
    await ownFilter.check();
    await expect(productRows).toHaveCount(1);
    await expect(gamma).toBeVisible();
    await search.fill("PB-INTERNAL-ALFA");
    await expect(productRows).toHaveCount(0);
    await search.fill("");
    await expect(gamma).toBeVisible();
    await ownFilter.uncheck();
    await search.fill(fixture.categoryName);
    await expect(productRows).toHaveCount(3);

    const save = editor.getByRole("button", {
      name: "Guardar lista",
      exact: true,
    });
    await expect(save).toBeDisabled();
    await editor.getByLabel("Motivo de la lista").fill("   ");
    await editor.getByLabel("PIN para guardar la lista").fill("748259");
    await expect(save).toBeDisabled();
    await editor
      .getByLabel("Motivo de la lista")
      .fill("Crear lista interna E2E");
    await editor.getByLabel("PIN para guardar la lista").fill("");
    await expect(save).toBeDisabled();
    // The desktop service must reject incomplete authorization even without the form.
    for (const [reason, authorizerPin, message] of [
      ["   ", "748259", /motivo/i],
      ["Crear lista interna E2E", "", /PIN/i],
    ] as const) {
      await expect(
        page.evaluate((input) => window.gastronomy.savePriceBook(input), {
          name: bookName,
          adjustmentBps: 1200,
          roundingIncrementMinor: 1000,
          reason,
          authorizerPin,
        }),
      ).rejects.toThrow(message);
    }
    await editor.getByLabel("PIN para guardar la lista").fill("000000");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByRole("alert")).toContainText(/PIN|autoriz/i);
    await expect(
      page.getByRole("region", { name: "Editor de lista de precios" }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        async (name) =>
          (await window.gastronomy.getPriceBooks()).books.some(
            (book) => book.name === name,
          ),
        bookName,
      ),
    ).toBe(false);
    await expect(editor.getByLabel("PIN para guardar la lista")).toHaveValue(
      "",
    );

    await editor.getByLabel("PIN para guardar la lista").fill("748259");
    await save.click();
    await expect(
      page.getByText("Lista de precios guardada.", { exact: true }),
    ).toBeVisible();
    const bookId = await page.evaluate(
      async (name) =>
        (await window.gastronomy.getPriceBooks()).books.find(
          (book) => book.name === name,
        )!.id,
      bookName,
    );
    const persisted = await page.evaluate(
      async ({ ids, bookId }) => {
        const products = (await window.gastronomy.bootstrap()).products.filter(
          (product) => ids.includes(product.id),
        );
        return products.map((product) => ({
          name: product.name,
          override: product.priceBook?.overrides[bookId],
        }));
      },
      { ids: fixture.productIds, bookId },
    );
    expect(
      persisted.find((entry) => entry.name.endsWith("Gamma"))?.override,
    ).toBe(333333);
    expect(
      persisted.find((entry) => entry.name.endsWith("Alfa"))?.override,
    ).toBeUndefined();

    const bookRow = overview.getByRole("row").filter({ hasText: bookName });
    await bookRow.getByRole("button", { name: "Editar", exact: true }).click();
    await search.fill(fixture.categoryName);
    await expect(alpha).toContainText(/13\.830/);
    await expect(fixedPrice).toHaveValue("3333,33");
    await editor
      .getByLabel("Porcentaje sobre Principal", { exact: true })
      .fill("20");
    await editor
      .getByLabel("Redondeo de precios calculados", { exact: true })
      .selectOption({ label: "A las centenas" });
    await expect(alpha).toContainText(/14\.800/);
    await expect(beta).toContainText(/11\.900/);
    await expect(fixedPrice).toHaveValue("3333,33");
    await editor
      .getByLabel("Motivo de la lista")
      .fill("Actualizar regla sin tocar propios");
    await editor.getByLabel("PIN para guardar la lista").fill("748259");
    await save.click();
    await expect(
      page.getByText("Lista de precios guardada.", { exact: true }),
    ).toBeVisible();
    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await page
      .getByRole("tab", { name: "Listas de precios", exact: true })
      .click();
    await bookRow.getByRole("button", { name: "Editar", exact: true }).click();
    await search.fill(fixture.categoryName);
    await expect(alpha).toContainText(/14\.800/);
    await expect(fixedPrice).toHaveValue("3333,33");
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((win) => win.destroy()),
    );
    await app.close();
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-price-books-internal-")
    )
      throw new Error("Perfil de prueba no válido");
    await rm(profile, { recursive: true, force: true });
  }
});
