import { launchConfiguredPos } from "./pos-fixture";
import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";

test("muestra precios calculados y exige autorización al asignar una lista por canal", async () => {
  const profile = await mkdtemp(
    join(tmpdir(), "gastronomy-price-books-overview-"),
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
      const initial = await api.getPriceBooks();
      const retiro = await api.savePriceBook({
        name: "Retiro de prueba",
        adjustmentBps: -500,
        roundingIncrementMinor: 1,
        authorizerPin: "748259",
        reason: "Fixture E2E de retiro",
      });
      const delivery = await api.savePriceBook({
        name: "Delivery de prueba",
        adjustmentBps: 1200,
        roundingIncrementMinor: 1000,
        authorizerPin: "748259",
        reason: "Fixture E2E de delivery",
      });
      const category = (await api.bootstrap()).categories.find(
        (entry) => entry.active,
      )!;
      const product = await api.createProduct({
        categoryId: category.id,
        name: "Producto precios overview E2E",
        code: "PRICE-OVERVIEW-E2E",
        priceBook: { baseMinor: 1234500, overrides: {} },
        prices: [
          { priceListCode: "SALON", amountMinor: 1234500 },
          { priceListCode: "TAKEAWAY", amountMinor: 1234500 },
          { priceListCode: "DELIVERY", amountMinor: 1234500 },
        ],
      });
      return {
        initialAssignments: initial.assignments,
        retiroId: retiro.books.find((book) => book.name === "Retiro de prueba")!
          .id,
        deliveryId: delivery.books.find(
          (book) => book.name === "Delivery de prueba",
        )!.id,
        productId: product.id,
      };
    });

    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await page
      .getByRole("tab", { name: "Listas de precios", exact: true })
      .click();
    const overview = page.getByRole("region", { name: "Listas disponibles" });
    const channels = page.getByRole("region", { name: "Listas por canal" });
    await expect(overview).toBeVisible();

    // The overview is intentionally a table: verify the real derived rules and not only labels.
    const retiroRow = overview
      .getByRole("row")
      .filter({ hasText: "Retiro de prueba" });
    const deliveryRow = overview
      .getByRole("row")
      .filter({ hasText: "Delivery de prueba" });
    await expect(
      retiroRow.getByRole("cell", { name: "−5%", exact: true }),
    ).toBeVisible();
    await expect(
      retiroRow.getByRole("cell", { name: "Sin redondeo", exact: true }),
    ).toBeVisible();
    await expect(
      deliveryRow.getByRole("cell", { name: "+12%", exact: true }),
    ).toBeVisible();
    await expect(
      deliveryRow.getByRole("cell", { name: "A decenas", exact: true }),
    ).toBeVisible();

    // Ver precios must expose the calculated amounts (12345.00 - 5%, +12%, nearest $10).
    await retiroRow
      .getByRole("button", { name: "Ver precios", exact: true })
      .click();
    const editor = page.getByRole("region", {
      name: "Editor de lista de precios",
    });
    await editor
      .getByLabel("Buscar producto en lista de precios")
      .fill("PRICE-OVERVIEW-E2E");
    const retiroProduct = editor.getByRole("row", {
      name: "Producto precios overview E2E",
      exact: true,
    });
    await expect(
      retiroProduct.getByRole("cell", { name: /^\$\s*12\.345$/ }),
    ).toBeVisible();
    await expect(retiroProduct).toContainText(/11\.727,75/);
    await editor
      .getByRole("button", { name: "Volver al resumen", exact: true })
      .click();

    await deliveryRow
      .getByRole("button", { name: "Ver precios", exact: true })
      .click();
    const deliveryEditor = page.getByRole("region", {
      name: "Editor de lista de precios",
    });
    await deliveryEditor
      .getByLabel("Buscar producto en lista de precios")
      .fill("PRICE-OVERVIEW-E2E");
    const deliveryProduct = deliveryEditor.getByRole("row", {
      name: "Producto precios overview E2E",
      exact: true,
    });
    await expect(deliveryProduct).toContainText(/13\.830/);
    await deliveryEditor
      .getByRole("button", { name: "Volver al resumen", exact: true })
      .click();

    // A channel draft is not persisted until both reason and valid PIN are supplied.
    await expect(channels.getByLabel("Retiro", { exact: true })).toHaveValue(
      fixture.initialAssignments.TAKEAWAY,
    );
    await channels
      .getByLabel("Retiro", { exact: true })
      .selectOption(fixture.retiroId);
    const saveAssignment = channels.getByRole("button", {
      name: "Guardar asignación",
      exact: true,
    });
    await expect(saveAssignment).toBeDisabled();
    const reason = channels.getByLabel("Motivo de asignación", { exact: true });
    const pin = channels.getByLabel("PIN para guardar la asignación", {
      exact: true,
    });
    await reason.fill("   ");
    await pin.fill("748259");
    await expect(saveAssignment).toBeDisabled();
    const draft = { ...fixture.initialAssignments, TAKEAWAY: fixture.retiroId };
    // The desktop service must also reject incomplete authorization, independently of the form.
    for (const [reason, authorizerPin, message] of [
      ["   ", "748259", /motivo/i],
      ["Cambio de canal", "", /PIN/i],
    ] as const) {
      await expect(
        page.evaluate((input) => window.gastronomy.assignPriceBooks(input), {
          assignments: draft,
          reason,
          authorizerPin,
        }),
      ).rejects.toThrow(message);
    }
    await channels.getByRole("button", { name: "Descartar cambios" }).click();
    await expect(pin).toHaveCount(0);
    expect(
      (await page.evaluate(() => window.gastronomy.getPriceBooks()))
        .assignments,
    ).toEqual(fixture.initialAssignments);
    await channels
      .getByLabel("Retiro", { exact: true })
      .selectOption(fixture.retiroId);
    await expect(reason).toHaveValue("");
    await expect(pin).toHaveValue("");
    await channels
      .getByLabel("Motivo de asignación", { exact: true })
      .fill("Cambiar Retiro a lista derivada");
    await expect(saveAssignment).toBeDisabled();
    await channels
      .getByLabel("PIN para guardar la asignación", { exact: true })
      .fill("000000");
    await saveAssignment.click();
    await expect(page.getByRole("alert")).toContainText(/PIN|autoriz/i);
    expect(
      (await page.evaluate(() => window.gastronomy.getPriceBooks()))
        .assignments,
    ).toEqual(fixture.initialAssignments);
    await expect(pin).toHaveValue("");

    await channels
      .getByLabel("PIN para guardar la asignación", { exact: true })
      .fill("748259");
    await saveAssignment.click();
    await expect(
      page.getByText("Asignaciones de listas guardadas.", { exact: true }),
    ).toBeVisible();
    expect(
      (await page.evaluate(() => window.gastronomy.getPriceBooks()))
        .assignments,
    ).toEqual({
      ...fixture.initialAssignments,
      TAKEAWAY: fixture.retiroId,
    });
    const persistedPrice = await page.evaluate(
      async (id) =>
        (await window.gastronomy.bootstrap()).products
          .find((p) => p.id === id)
          ?.prices.find((p) => p.priceListCode === "TAKEAWAY")?.amountMinor,
      fixture.productId,
    );
    expect(persistedPrice).toBe(1172775);

    // Reloading must preserve the selected channel while the remaining channels stay unchanged.
    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await page
      .getByRole("tab", { name: "Listas de precios", exact: true })
      .click();
    const reloadedChannels = page.getByRole("region", {
      name: "Listas por canal",
    });
    await expect(
      reloadedChannels.getByLabel("Retiro", { exact: true }),
    ).toHaveValue(fixture.retiroId);
    await expect(
      reloadedChannels.getByLabel("Salón", { exact: true }),
    ).toHaveValue(fixture.initialAssignments.SALON);
    await expect(
      reloadedChannels.getByLabel("Delivery", { exact: true }),
    ).toHaveValue(fixture.initialAssignments.DELIVERY);
  } finally {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
    );
    await app.close();
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-price-books-overview-")
    ) {
      throw new Error("Perfil de prueba no válido");
    }
    await rm(profile, { recursive: true, force: true });
  }
});
