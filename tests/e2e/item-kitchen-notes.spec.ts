import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let app: ElectronApplication;
let page: Page;
let userData: string;

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-item-notes-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: /Abrir caja/ }).click();
  await page.getByLabel("Cambio / fondo inicial").fill("0");
  await page
    .getByRole("dialog", { name: "Abrir caja" })
    .getByRole("button", { name: "Abrir caja", exact: true })
    .click();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  await rm(userData, { recursive: true, force: true });
});

async function openTableOne() {
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("button", { name: "Abrir mesa 1", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Abrir mesa 1" })
    .getByRole("button", { name: "Abrir mesa", exact: true })
    .click();

  const editor = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
  await expect(editor).toBeVisible();
  return editor;
}

test("F6 agrega las dos mitades como una sola línea del pedido", async () => {
  const editor = await openTableOne();
  await editor.getByRole("textbox", { name: /Buscar productos/ }).press("F6");
  const picker = page.getByRole("dialog", { name: "Armar mitad y mitad" });
  await picker.getByRole("combobox", { name: "Primera mitad" }).fill("Muzzarella grande");
  await picker.getByRole("option", { name: /Muzzarella grande/i }).click();
  await picker.getByRole("combobox", { name: "Segunda mitad" }).fill("Napolitana grande");
  await picker.getByRole("option", { name: /Napolitana grande/i }).click();
  await expect(picker).toBeHidden();
  await expect(editor.getByRole("article")).toHaveCount(1);
  const items = await page.evaluate(async () => (await window.gastronomy.bootstrap())
    .orders.find(order => order.tableNumber === 1)?.items);
  expect(items).toHaveLength(1);
  expect(items![0]!.quantity).toBe(1);
  expect(items![0]!.halves).toEqual([
    expect.objectContaining({ position: "FIRST", nameSnapshot: "Muzzarella grande" }),
    expect.objectContaining({ position: "SECOND", nameSnapshot: "Napolitana grande" }),
  ]);
});

test("agrega, persiste y quita observación de comanda por producto", async () => {
  const editor = await openTableOne();
  const catalog = editor.getByRole("region", { name: "Catálogo del pedido" });
  const search = catalog.getByRole("textbox", { name: /Buscar productos/ });
  await search.fill("sin-coincidencias-qa");
  await expect(catalog.getByRole("status")).toContainText("No hay productos");
  await catalog.getByRole("button", { name: "Mostrar todos los productos" }).click();
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await search.fill("MUZG");
  await expect(catalog.locator("#order-editor-product-0")).toContainText("Muzzarella grande");
  await search.press("Enter");
  await expect(page.getByRole("dialog", { name: "Agregar · Muzzarella grande" })).toHaveCount(0);
  await expect(
    editor.getByRole("article").getByText("Muzzarella grande", { exact: true }),
  ).toBeVisible();

  await editor
    .getByRole("button", { name: "Agregar observación para Muzzarella grande" })
    .click();
  const notesDialog = page.getByRole("dialog", { name: "Agregar observación" });
  await notesDialog
    .getByLabel("Observación para comanda")
    .fill("SIN CEBOLLA · ALERGIA AL MANÍ");
  await notesDialog
    .getByRole("button", { name: "Guardar", exact: true })
    .click();

  await expect(
    editor.getByText("SIN CEBOLLA · ALERGIA AL MANÍ", { exact: true }),
  ).toBeVisible();
  const persisted = await page.evaluate(async () => {
    const data = await window.gastronomy.bootstrap();
    const order = data.orders.find((candidate) => candidate.tableNumber === 1);
    return order?.items.find(
      (item) => item.productNameSnapshot === "Muzzarella grande",
    )?.notes;
  });
  expect(persisted).toBe("SIN CEBOLLA · ALERGIA AL MANÍ");

  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Salón" }).click();
  await page
    .getByRole("button", { name: "Abrir pedido de mesa 1", exact: true })
    .click();
  const reopenedEditor = page.getByRole("dialog", {
    name: /Pedido #\d+ · Salón/,
  });
  await reopenedEditor
    .getByRole("button", { name: "Editar observación para Muzzarella grande" })
    .click();
  const editNotesDialog = page.getByRole("dialog", {
    name: "Editar observación",
  });
  await editNotesDialog
    .getByRole("button", { name: "Quitar / limpiar", exact: true })
    .click();

  await expect(
    reopenedEditor.getByText("SIN CEBOLLA · ALERGIA AL MANÍ", { exact: true }),
  ).toHaveCount(0);
  const removed = await page.evaluate(async () => {
    const data = await window.gastronomy.bootstrap();
    const order = data.orders.find((candidate) => candidate.tableNumber === 1);
    return order?.items.find(
      (item) => item.productNameSnapshot === "Muzzarella grande",
    )?.notes;
  });
  expect(removed ?? null).toBeNull();
});
