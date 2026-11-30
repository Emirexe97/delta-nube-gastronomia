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

async function requestDelete(tableNumber: number) {
  await page
    .getByRole("button", { name: "Administrar mesas", exact: true })
    .click();
  const manager = page.getByRole("dialog", { name: /Administrar mesas/i });
  await expect(manager).toBeVisible();
  await manager.getByRole("textbox", { name: "Buscar mesa" }).fill(String(tableNumber));
  await manager.getByRole("button", {name: `Eliminar mesa ${tableNumber}`, exact: true}).click();
  await expect(page.getByRole("dialog", { name: `Eliminar mesa ${tableNumber}` })).toBeVisible();
}

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-table-removal-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: /Abrir caja/ }).click();
  await page.getByLabel("Cambio / fondo inicial").fill("0");
  await page
    .getByRole("dialog", { name: "Abrir caja" })
    .getByRole("button", { name: "Abrir caja", exact: true })
    .click();
  await page.getByRole("link", { name: "Salón" }).click();
  await page.evaluate(async () => {
    for (const number of [51, 52, 53, 54, 55])
      await window.gastronomy.ensureTable({ number });
  });
  await page.reload();
  await page.getByRole("link", { name: "Salón" }).click();
  await expect(page.getByLabel("Mesas del salón")).toBeVisible();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  await rm(userData, { recursive: true, force: true });
});

test("abre una mesa y muestra el editor del pedido", async () => {
  await page.getByRole("button", { name: "Abrir mesa 51" }).click();
  await page
    .getByRole("dialog", { name: "Abrir mesa 51" })
    .getByRole("button", { name: "Abrir mesa" })
    .click();

  await expect(
    page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ }),
  ).toBeVisible();
  await expect(
    page.getByPlaceholder(/Código, nombre, categoría/),
  ).toBeVisible();
});

test("cancelar modal no elimina mesa y confirmar elimina sólo la mesa elegida", async () => {
  await requestDelete(51);
  await page
    .getByRole("button", { name: "Cancelar", exact: true })
    .last()
    .click();
  await expect(page.getByRole("button", { name: "Abrir mesa 51", exact: true })).toBeVisible();
  await requestDelete(51);
  await page.getByLabel("Confirmación número de mesa").fill("51");
  await page
    .getByRole("button", { name: "Eliminar mesa", exact: true })
    .click();
  await expect(page.getByRole("button", { name: /mesa 51/i })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Abrir mesa 52", exact: true })).toBeVisible();
});

test("impide eliminar mesa ocupada con consumo", async () => {
  await page.evaluate(async () => {
    const b = await window.gastronomy.bootstrap();
    const table = b.tables.find((t) => t.number === 53)!;
    const order = await window.gastronomy.createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    await window.gastronomy.addOrderItem({
      orderId: order.id,
      productId: b.products.find((p) => p.code === "MUZG")!.id,
    });
  });
  await page.reload();
  await page.getByRole("link", { name: "Salón" }).click();
  await requestDelete(53);
  await page.getByLabel("Confirmación número de mesa").fill("53");
  await page
    .getByRole("button", { name: "Eliminar mesa", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText(
    /consumo|pagos|impresiones/,
  );
  await expect(page.getByRole("button", { name: "Abrir pedido de mesa 53", exact: true })).toBeVisible();
});

test("elimina pedido vacío y desactiva mesa", async () => {
  await page.evaluate(async () => {
    const b = await window.gastronomy.bootstrap();
    const table = b.tables.find((t) => t.number === 52)!;
    await window.gastronomy.createOrder({ type: "DINE_IN", tableId: table.id });
  });
  await page.reload();
  await page.getByRole("link", { name: "Salón" }).click();
  await requestDelete(52);
  await page.getByLabel("Confirmación número de mesa").fill("52");
  await page
    .getByRole("button", { name: "Eliminar mesa", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Abrir pedido de mesa 52", exact: true }),
  ).toHaveCount(0);
});

test("confirmación exige escribir número explícito", async () => {
  await requestDelete(52);
  await expect(
    page.getByRole("button", { name: "Eliminar mesa", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Abrir mesa 52", exact: true })).toBeVisible();
});

test("elimina mesa usada por QuickEntry y permite recrearla sin estado latente", async () => {
  const tableInput = page.getByLabel(/^Número de mesa/);
  const previousOrderIds: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    await tableInput.fill("55");
    await tableInput.press("Enter");
    const waiter = page.getByLabel(/^Número de mozo/);
    await expect(waiter).toBeFocused();
    await waiter.fill("1");
    await waiter.press("Enter");
    const name = page.getByLabel(/^Nombre de mozo/);
    await expect(name).toBeFocused();
    await name.press("Enter");
    const editor = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
    await expect(editor).toBeVisible();
    await expect(editor).toContainText("Mesa 55");
    await expect(editor.getByPlaceholder(/Código, nombre, categoría/)).toBeFocused();
    const opened = await page.evaluate(async () => {
      const data = await window.gastronomy.bootstrap();
      const table = data.tables.find((candidate) => candidate.number === 55)!;
      return { table, order: data.orders.find((candidate) => candidate.id === table.currentOrderId)! };
    });
    expect(opened.table.active).toBe(true);
    expect(opened.order.items).toHaveLength(0);
    expect(opened.order.payments).toHaveLength(0);
    expect(previousOrderIds).not.toContain(opened.order.id);
    previousOrderIds.push(opened.order.id);
    await editor.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(editor).toBeHidden();
    await requestDelete(55);
    await page.getByLabel("Confirmación número de mesa").fill("55");
    await page
      .getByRole("button", { name: "Eliminar mesa", exact: true })
      .click();
    await expect(
      page.getByRole("dialog", { name: /Eliminar mesa 55/ }),
    ).toBeHidden();
    await expect(tableInput).toHaveValue("");
    await expect(page.getByRole("button", { name: /mesa 55/i })).toHaveCount(0);
    const removed = await page.evaluate(async (orderId) => {
      const data = await window.gastronomy.bootstrap();
      return {
        table: data.tables.find((candidate) => candidate.number === 55)!,
        order: data.orders.find((candidate) => candidate.id === orderId)!,
      };
    }, opened.order.id);
    expect(removed.table.active).toBe(false);
    expect(removed.table.currentOrderId).toBeNull();
    expect(removed.order.operationalStatus).toBe("CANCELLED");
    expect(removed.order.items).toHaveLength(0);
    expect(removed.order.payments).toHaveLength(0);
  }
});
