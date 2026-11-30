import { expect, test } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

test("listas de precios: volver o cambiar de pestaña sólo descarta tras confirmación", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-confirm-lista-"));
  const app = await launchConfiguredPos({ args: ["apps/desktop-shell", `--user-data-dir=${dir}`], cwd: process.cwd() });
  try {
    const page = await app.firstWindow();
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    const productsTab = page.getByRole("tab", { name: "Productos", exact: true });
    const booksTab = page.getByRole("tab", { name: "Listas de precios", exact: true });
    await booksTab.click();
    const create = page.getByRole("button", { name: "Nueva lista", exact: true });
    const editor = page.getByRole("region", { name: "Editor de lista de precios" });
    const name = editor.getByLabel("Nombre", { exact: true });
    const readBooks = () => page.evaluate(async () => (await window.gastronomy.getPriceBooks()).books);
    const original = await readBooks();
    for (const destination of ["resumen", "productos"]) {
      await create.click();
      await name.fill("Precios de prueba sin guardar");
      const go = destination === "resumen" ? editor.getByRole("button", { name: "Volver al resumen" }) : productsTab;
      const question = page.getByRole("dialog", { name: /Descartar los cambios de/ });
      await go.click();
      await question.getByRole("button", { name: "Seguir editando" }).click();
      await expect(name).toHaveValue("Precios de prueba sin guardar");
      await go.click();
      await question.getByRole("button", { name: "Descartar cambios" }).click();
      await expect(question).toHaveCount(0);
      await expect(editor).toBeHidden();
      if (destination === "productos") await expect(productsTab).toHaveAttribute("aria-selected", "true");
      expect(await readBooks()).toEqual(original);
    }
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy()));
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
});

test("el aviso de descarte enfoca la opción segura, aísla los atajos y devuelve el foco al borrador", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-confirm-focus-"));
  const app = await launchConfiguredPos({ args: ["apps/desktop-shell", `--user-data-dir=${dir}`], cwd: process.cwd() });
  try {
    const page = await app.firstWindow();
    const item = await page.evaluate(async () => (await window.gastronomy.bootstrap()).products.find(p => p.active && !p.parentProductId)!);
    await page.getByRole("link", { name: "Productos", exact: true }).click();
    await page.getByRole("button", { name: `Editar ${item.name}`, exact: true }).click();
    const sheet = page.getByRole("dialog", { name: `Editar · ${item.name}`, exact: true });
    const name = sheet.getByLabel("Nombre", { exact: true });
    await name.fill("Borrador que no debe guardarse");
    const route = page.url();
    await name.press("Escape");
    const confirm = page.getByRole("dialog", { name: "¿Descartar los cambios del producto?", exact: true });
    const keep = confirm.getByRole("button", { name: "Seguir editando", exact: true });
    await expect(keep).toBeFocused();
    await page.keyboard.press("F4");
    await expect(keep).toBeFocused();
    expect(page.url()).toBe(route);
    expect(await page.evaluate(() => document.getElementById("root")?.inert)).toBe(true);
    await page.keyboard.press("Enter");
    await expect(confirm).toHaveCount(0);
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("Borrador que no debe guardarse");
    await name.press("Escape");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(confirm).toHaveCount(0);
    await expect(name).toBeFocused();
    await name.press("Escape");
    await confirm.getByRole("button", { name: "Descartar cambios", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(confirm).toHaveCount(0);
    expect(await page.evaluate(async id => (await window.gastronomy.bootstrap()).products.find(p => p.id === id)?.name, item.id)).toBe(item.name);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy()));
    await app.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 });
  }
});
