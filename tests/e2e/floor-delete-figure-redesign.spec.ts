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
let userData = "";

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-floor-delete-figure-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  await page.evaluate(() =>
    window.gastronomy.openCashSession({ openingAmountMinor: 0 }),
  );
  await page.reload();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  if (userData) await rm(userData, { recursive: true, force: true });
});

test("confirma eliminar solo la figura elegida y conserva mesas, pedidos y otras figuras", async () => {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const sector = await api.createTableSector({ name: "Sector figuras E2E" });
    await api.configureTables({ count: 1 });
    let state = await api.bootstrap();
    const table = state.tables.find((candidate) => candidate.active)!;
    await api.updateTable({
      tableId: table.id,
      number: table.number,
      name: "Mesa con pedido",
      active: true,
      sortOrder: table.sortOrder,
      sectorId: sector.id,
      layoutX: 10,
      layoutY: 10,
      layoutWidth: 16,
      layoutHeight: 16,
      shape: table.shape,
    });
    const first = await api.createFloorPlanShape({
      sectorId: sector.id,
      kind: "RECTANGLE",
      label: "Figura objetivo",
      color: "#22C55E",
      layoutX: 40,
      layoutY: 20,
      layoutWidth: 14,
      layoutHeight: 12,
    });
    const second = await api.createFloorPlanShape({
      sectorId: sector.id,
      kind: "ELLIPSE",
      label: "Figura preservada",
      color: "#0EA5E9",
      layoutX: 65,
      layoutY: 20,
      layoutWidth: 14,
      layoutHeight: 12,
    });
    const category = state.categories[0]!;
    const product = await api.createProduct({
      categoryId: category.id,
      name: "Producto figura E2E",
      code: "FIGURA-E2E",
      prices: ["SALON", "TAKEAWAY", "DELIVERY"].map((priceListCode) => ({
        priceListCode: priceListCode as "SALON" | "TAKEAWAY" | "DELIVERY",
        amountMinor: 1000,
      })),
    });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    const confirmed = await api.confirmOrder({ orderId: order.id });
    state = await api.bootstrap();
    return { sector, tableId: table.id, first, second, orderId: confirmed.id };
  });

  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("tab", { name: "Plano por sectores" }).click();
  await page.getByRole("tab", { name: "Sector figuras E2E · 1" }).click();
  await page.getByRole("button", { name: "Editar plano" }).click();

  const target = page.getByRole("button", {
    name: "Editar figura Figura objetivo",
  });
  await expect(target).toBeVisible();
  await target.click();
  await page
    .getByRole("button", { name: "Eliminar figura", exact: true })
    .click();
  let dialog = page.getByRole("dialog", { name: "Eliminar figura" });
  await expect(dialog).toContainText("Figura objetivo");
  await expect(dialog).toContainText("Rectángulo");
  await expect(dialog).toContainText("Sector figuras E2E");
  await expect(dialog).toContainText("Solo esta figura");
  await page.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(target).toBeVisible();

  await target.click();
  await page
    .getByRole("button", { name: "Eliminar figura", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Eliminar figura" });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(target).toBeVisible();

  await target.click();
  await page
    .getByRole("button", { name: "Eliminar figura", exact: true })
    .click();
  const confirmation = page.getByRole("dialog", { name: "Eliminar figura" });
  const confirmButton = confirmation.getByRole("button", {
    name: "Eliminar figura",
    exact: true,
  });
  await expect(confirmButton).toHaveClass(/rose/);
  await confirmButton.dblclick();
  await expect(confirmation).toBeHidden();

  const persisted = await page.evaluate(
    async (ids) => {
      const state = await window.gastronomy.bootstrap();
      return {
        shapes: state.floorPlanShapes.filter(
          (shape) => shape.sectorId === ids.sectorId,
        ),
        table: state.tables.find((table) => table.id === ids.tableId),
        order: await window.gastronomy.getOrder({ orderId: ids.orderId }),
      };
    },
    {
      sectorId: fixture.sector.id,
      tableId: fixture.tableId,
      orderId: fixture.orderId,
    },
  );
  expect(persisted.shapes).toHaveLength(1);
  expect(persisted.shapes[0]).toMatchObject({
    id: fixture.second.id,
    label: "Figura preservada",
  });
  expect(persisted.table).toMatchObject({
    id: fixture.tableId,
    name: "Mesa con pedido",
    sectorId: fixture.sector.id,
  });
  expect(persisted.order).toMatchObject({
    id: fixture.orderId,
    tableId: fixture.tableId,
  });
  expect(persisted.order?.items).toHaveLength(1);
});
