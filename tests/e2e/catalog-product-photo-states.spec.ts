import { launchConfiguredPos } from "./pos-fixture";
import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

test("ficha de producto mantiene la misma ficha al fallar y reintentar la foto", async () => {
  test.setTimeout(120_000);
  const profile = await mkdtemp(
    join(tmpdir(), "gastronomy-product-photo-states-"),
  );
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  try {
    const page = await app.firstWindow();
    const product = await page.evaluate(async () => {
      const data = await window.gastronomy.bootstrap();
      const category = data.categories.find((item) => item.active)!;
      const canvas = document.createElement("canvas");
      canvas.width = 320;
      canvas.height = 128;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#c45a28";
      context.fillRect(0, 0, 16, 16);
      return window.gastronomy.createProduct({
        categoryId: category.id,
        name: "Foto estados QA",
        code: "PHOTO-STATES-QA",
        imageDataUrl: canvas.toDataURL("image/webp"),
        prices: [
          { priceListCode: "SALON", amountMinor: 12000 },
          { priceListCode: "TAKEAWAY", amountMinor: 12000 },
          { priceListCode: "DELIVERY", amountMinor: 12000 },
        ],
      });
    });
    const url = await page.evaluate(
      (id) => window.gastronomy.getProductImage({ productId: id }),
      product.id,
    );
    expect(url).toMatch(/^data:image\/webp;base64,/);
    const readRecord = () =>
      page.evaluate(
        async (id) =>
          (await window.gastronomy.bootstrap()).products.find(
            (p) => p.id === id,
          ),
        product.id,
      );
    const original = await readRecord();
    await app.evaluate(
      ({ ipcMain }, fixture) => {
        const state = {
          ids: [] as string[],
          reject: null as (() => void) | null,
        };
        Object.assign(globalThis, { photoQa: state });
        ipcMain.removeHandler("gastronomy:getProductImage");
        ipcMain.handle(
          "gastronomy:getProductImage",
          (_event, input: { productId: string }) => {
            state.ids.push(input.productId);
            if (input.productId !== fixture.id)
              throw new Error("Se solicitó otra ficha");
            if (state.ids.length === 1)
              return new Promise((_resolve, reject) => {
                state.reject = () => reject(new Error("foto offline QA"));
              });
            return fixture.url;
          },
        );
      },
      { id: product.id, url },
    );
    await page.reload();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Editar Foto estados QA", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Editar Foto estados QA", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Abrir ficha · Foto estados QA",
      exact: true,
    });
    await expect(dialog.getByRole("status")).toContainText(
      "Cargando la ficha del producto",
    );
    await expect
      .poll(() =>
        app.evaluate(() => Boolean((globalThis as any).photoQa.reject)),
      )
      .toBe(true);
    await app.evaluate(() => (globalThis as any).photoQa.reject());
    await expect(dialog.getByRole("alert")).toContainText("foto offline QA");
    await expect(
      dialog.getByRole("button", { name: "Reintentar", exact: true }),
    ).toBeVisible();
    await dialog
      .getByRole("button", { name: "Reintentar", exact: true })
      .click();
    const form = page.getByRole("dialog", {
      name: "Editar · Foto estados QA",
      exact: true,
    });
    await expect(form.getByLabel("Nombre", { exact: true })).toHaveValue(
      "Foto estados QA",
    );
    await expect(dialog).toHaveCount(0);
    expect(await app.evaluate(() => (globalThis as any).photoQa.ids)).toEqual([
      product.id,
      product.id,
    ]);
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Editar Foto estados QA", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Foto estados QA", { exact: true }),
    ).toBeVisible();
    expect(await readRecord()).toEqual(original);
    expect(
      resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
    ).toBe(resolve(profile));
  } finally {
    await app.close();
    await rm(profile, {
      recursive: true,
      force: true,
      maxRetries: 4,
      retryDelay: 150,
    });
  }
});
