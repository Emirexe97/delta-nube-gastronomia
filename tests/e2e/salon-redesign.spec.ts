import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile: string;

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-salon-redesign-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  await page.evaluate(() =>
    window.gastronomy.openCashSession({ openingAmountMinor: 0 }),
  );
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  await rm(profile, { recursive: true, force: true });
});

async function records() {
  return page.evaluate(async () => {
    const state = await window.gastronomy.bootstrap();
    return {
      tables: state.tables,
      orders: state.orders,
      products: state.products,
      cashSession: state.cashSession,
    };
  });
}

test("rediseño de Salón conserva foco, filtros y acceso directo al pedido", async ({}, testInfo) => {
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const state = await api.bootstrap();
    const table = await api.ensureTable({ number: 61, name: "Terraza QA" });
    const draft = await api.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: state.currentUser.id,
    });
    const product = state.products.find(
      (candidate) => candidate.code === "MUZG",
    )!;
    await api.addOrderItem({ orderId: draft.id, productId: product.id });
    const updated = await api.getOrder({ orderId: draft.id });
    return {
      number: table.number,
      orderNumber: draft.number,
      productName: product.name,
      totalMinor: updated.totalMinor,
    };
  });
  await page.reload();
  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  await page.getByRole("link", { name: "Salón", exact: true }).click();

  const before = await records();
  const focus = page.getByRole("region", { name: "Mesa en foco" });
  // QuickEntry is outside the consumption panel; keep the global selector.
  const tableInput = page.getByLabel("Número de mesa", { exact: true });
  await expect(focus).toBeVisible();
  await expect(tableInput).toBeFocused();

  const occupiedCard = page.getByRole("button", {
    name: `Abrir pedido de mesa ${fixture.number}`,
    exact: true,
  });
  await expect(occupiedCard).toBeVisible();
  await expect(occupiedCard).toHaveAttribute(
    "aria-label",
    `Abrir pedido de mesa ${fixture.number}`,
  );
  const consumption = focus;
  await expect(consumption).toBeVisible();
  await expect(consumption).toContainText(fixture.productName);
  await expect(consumption).toContainText(
    (fixture.totalMinor / 100).toLocaleString("es-AR"),
  );
  const png = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage())
      .toPNG()
      .toString("base64"),
  );
  await writeFile(
    testInfo.outputPath("salon-redesign-representative.png"),
    Buffer.from(png, "base64"),
  );
  for (const name of [
    "Vista clásica",
    "Plano por sectores",
    "Lista de servicio",
  ])
    await expect(page.getByRole("tab", { name, exact: true })).toBeVisible();

  // Hovering a card must not steal the keyboard quick-entry focus.
  await occupiedCard.hover();
  await expect(tableInput).toBeFocused();
  const freeCard = page.getByRole("button", {
    name: "Abrir mesa 1",
    exact: true,
  });
  await expect(freeCard).toBeVisible();
  await freeCard.hover();
  await expect(
    focus.getByRole("heading", { name: "Mesa 01", exact: true }),
  ).toBeVisible();
  await expect(tableInput).toBeFocused();

  const all = page.getByRole("button", { name: "Todas", exact: true });
  const occupied = page.getByRole("button", { name: "Ocupadas", exact: true });
  const free = page.getByRole("button", { name: "Libres", exact: true });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(occupied).toHaveAttribute("aria-pressed", "false");
  await expect(free).toHaveAttribute("aria-pressed", "false");
  await occupied.click();
  await expect(occupied).toHaveAttribute("aria-pressed", "true");
  await expect(freeCard).toHaveCount(0);
  await expect(occupiedCard).toBeVisible();
  await free.click();
  await expect(free).toHaveAttribute("aria-pressed", "true");
  await expect(occupiedCard).toHaveCount(0);
  await all.click();
  await expect(all).toHaveAttribute("aria-pressed", "true");

  // The redesigned card still opens the existing order editor.
  await occupiedCard.click();
  const editor = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
  await expect(editor).toBeVisible();
  await expect(editor).toHaveAccessibleDescription(`Mesa ${fixture.number}`);
  await expect(
    editor.locator(":scope > header").getByText(`Mesa ${fixture.number}`, { exact: true }),
  ).toBeVisible();
  await editor.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(editor).toBeHidden();

  // An occupied number bypasses waiter selection and reopens the same order.
  await expect(tableInput).toBeFocused();
  await page.keyboard.type(String(fixture.number));
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("dialog", {
      name: `Pedido #${fixture.orderNumber} · Salón`,
      exact: true,
    }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(tableInput).toBeFocused();
  expect(await records()).toEqual(before);
});

test("Administrar mesas mantiene la gestión separada de las tarjetas", async () => {
  await expect(
    page.getByRole("button", { name: "Administrar mesas", exact: true }),
  ).toBeVisible();
  const cards = page.getByRole("region", { name: "Mesas del salón" });
  await expect(
    cards.getByRole("button", { name: /Eliminar mesa/ }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Administrar mesas", exact: true })
    .click();
  const manager = page.getByRole("dialog", { name: /Administrar mesas/i });
  await expect(manager).toBeVisible();
  await expect(manager.getByText(/filtrar|buscar/i).first()).toBeVisible();
});

test("filtro de ocupadas muestra estado vacío y permite volver a Todas", async () => {
  await page.getByRole("button", { name: "Ocupadas", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Ocupadas", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("region", { name: "Mesas del salón" }).getByRole("status"),
  ).toHaveText("No hay mesas ocupadas.");
  await page.getByRole("button", { name: "Todas", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Abrir mesa 1", exact: true }),
  ).toBeVisible();
});
