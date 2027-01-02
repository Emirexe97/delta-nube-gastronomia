import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { formatTime } from "../../apps/gastronomy-web/src/lib";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-dispatch-redesign-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  expect(
    resolve(
      await app.evaluate(({ app }) => app.getPath("userData")),
    ).toLowerCase(),
  ).toBe(resolve(profile).toLowerCase());
  await page.evaluate(() =>
    window.gastronomy.openCashSession({ openingAmountMinor: 0 }),
  );
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (
    profile &&
    resolve(profile).startsWith(
      resolve(tmpdir(), "gastronomy-dispatch-redesign-"),
    )
  )
    await rm(profile, { recursive: true, force: true });
});

async function seedOrders() {
  return page.evaluate(async () => {
    const api = window.gastronomy;
    const data = await api.bootstrap();
    const product = data.products[0]!;
    const make = async (input: {
      name: string;
      type: "TAKEAWAY" | "DELIVERY";
      address?: string;
      promisedAt?: string | null;
      status?: "PENDING" | "READY" | "DELIVERED";
    }) => {
      const order = await api.createOrder({
        type: input.type,
        customerName: input.name,
        customerPhone: "11 5555-1234",
        deliveryAddress:
          input.address ??
          (input.type === "DELIVERY" ? "Av. sin turno 243" : undefined),
        promisedAt: input.promisedAt ?? undefined,
      });
      await api.addOrderItem({ orderId: order.id, productId: product.id });
      const populated = await api.getOrder({ orderId: order.id });
      if (populated.items.length === 0)
        throw new Error(`Fixture ${input.name} has no product lines`);
      let saved = await api.confirmOrder({ orderId: order.id });
      if (input.status === "READY")
        saved = await api.updateOrderStatus({
          orderId: saved.id,
          status: "READY",
        });
      if (input.status === "DELIVERED") {
        saved = await api.completeOrder({
          orderId: saved.id,
          finalStatus: "DELIVERED",
          payments: [{ methodCode: "CASH", amountMinor: saved.totalMinor }],
          idempotencyKey: crypto.randomUUID(),
        });
      }
      return {
        number: saved.number,
        id: saved.id,
        items: saved.items.length,
        promisedAt: saved.promisedAt,
        status: saved.operationalStatus,
      };
    };
    const past = new Date(Date.now() - 60 * 60_000).toISOString();
    return {
      late: await make({
        name: "Cliente Atrasado QA",
        type: "DELIVERY",
        address: "Av. QA 145",
        promisedAt: past,
      }),
      ready: await make({
        name: "Cliente Listo QA",
        type: "TAKEAWAY",
        status: "READY",
      }),
      unscheduled: await make({
        name: "Cliente sin horario QA",
        type: "DELIVERY",
      }),
      finished: await make({
        name: "Cliente Pagado QA",
        type: "TAKEAWAY",
        status: "DELIVERED",
      }),
    };
  });
}

test("atajos F3/F4 abren el alta correcta y cancelar conserva la caja", async () => {
  const before = await page.evaluate(() => window.gastronomy.bootstrap());
  for (const [key, title] of [
    ["F3", "Nuevo pedido para retirar"],
    ["F4", "Nuevo envío"],
  ] as const) {
    await page.keyboard.press(key);
    const dialog = page.getByRole("dialog", { name: new RegExp(title) });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByPlaceholder(/Código, nombre, categoría/)).toBeFocused();
    expect((await page.evaluate(() => window.gastronomy.bootstrap())).orders).toEqual(before.orders);
    await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  }
  const after = await page.evaluate(() => window.gastronomy.bootstrap());
  expect(after.orders).toEqual(before.orders);
  expect(after.cashSession).toEqual(before.cashSession);
});

test("la lista de despacho filtra y busca; foco, historial y acceso al editor conviven", async () => {
  const fixture = await seedOrders();
  expect(fixture.late.items).toBeGreaterThan(0);
  expect(fixture.ready.items).toBeGreaterThan(0);
  expect(fixture.unscheduled.items).toBeGreaterThan(0);
  expect(fixture.finished.items).toBeGreaterThan(0);
  expect(fixture.late.promisedAt).not.toBeNull();
  expect(Date.parse(fixture.late.promisedAt!)).toBeLessThan(Date.now());
  expect(fixture.unscheduled.promisedAt).toBeNull();
  expect(fixture.finished.status).toBe("DELIVERED");
  expect(
    new Set([
      fixture.late.id,
      fixture.ready.id,
      fixture.unscheduled.id,
      fixture.finished.id,
    ]).size,
  ).toBe(4);
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();

  const list = page.getByRole("region", { name: "Cola de despacho" });
  const focus = page.getByRole("region", { name: "Pedido en foco" });
  await expect(list).toBeVisible();
  await expect(focus).toBeVisible();
  const all = page.getByRole("button", { name: "Todos", exact: true });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  for (const label of ["Atrasados", "Listos"]) {
    const filter = page.getByRole("button", { name: label, exact: true });
    await expect(filter).toHaveAttribute("aria-pressed", "false");
    await filter.click();
    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await all.click();
  }
  await expect(
    page.getByRole("button", { name: "Atrasados", exact: true }),
  ).toContainText("1");
  await expect(
    page.getByRole("button", { name: "Listos", exact: true }),
  ).toContainText("1");
  await page.getByRole("button", { name: "Más filtros", exact: true }).click();
  const extras = page.getByRole("group", { name: "Más filtros de pedidos" });
  for (const label of ["Para retirar", "Envío", "Pendientes", "Pagados"])
    await expect(
      extras.getByRole("button", { name: label, exact: true }),
    ).toBeVisible();

  const search = page.getByPlaceholder(
    "Pedido, cliente, teléfono o dirección",
    { exact: true },
  );
  await search.fill("Av. QA 145");
  await expect(
    list.getByRole("row").filter({ hasText: "Cliente Atrasado QA" }),
  ).toBeVisible();
  await search.fill("Cliente Pagado QA");
  await expect(
    page
      .getByRole("region", { name: "Historial de pedidos" })
      .locator(`tr[data-order-id="${fixture.finished.id}"]`),
  ).toBeVisible();
  await expect(
    list.getByRole("row").filter({ hasText: "Cliente Pagado QA" }),
  ).toHaveCount(0);
  await search.fill("");

  const rows = list.locator("tbody tr[data-order-id]");
  await expect(rows.first()).toBeVisible();
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toHaveAttribute("data-order-id", fixture.ready.id);
  await rows.first().focus();
  const previewBefore = await focus.innerText();
  await page.keyboard.press("ArrowDown");
  await expect(focus).toBeVisible();
  await expect.poll(() => focus.innerText()).not.toBe(previewBefore);
  await expect(focus).toContainText("Cliente Atrasado QA");
  await expect(focus).toContainText("Av. QA 145");
  await expect(focus).toContainText(formatTime(fixture.late.promisedAt!));
  await expect(
    page.getByRole("button", { name: "Ver historial", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ver historial", exact: true })
    .click();
  const history = page.getByRole("region", { name: "Pedidos finalizados" });
  await expect(
    history.getByRole("region", { name: "Historial de pedidos" }),
  ).toBeVisible();
  await expect(
    history.locator(`tr[data-order-id="${fixture.finished.id}"]`),
  ).toBeVisible();
  await history
    .getByRole("button", { name: "Ocultar historial", exact: true })
    .click();
  await expect(
    history.getByRole("region", { name: "Historial de pedidos" }),
  ).toHaveCount(0);

  await extras.getByRole("button", { name: "Pagados", exact: true }).click();
  await expect(
    history.getByRole("region", { name: "Historial de pedidos" }),
  ).toBeVisible();
  await expect(
    history.locator(`tr[data-order-id="${fixture.finished.id}"]`),
  ).toBeVisible();

  const row = list.locator(`tr[data-order-id="${fixture.ready.id}"]`);
  await expect(row).toHaveCount(0);
  await extras.getByRole("button", { name: "Pendientes", exact: true }).click();
  const readyRow = list.locator(`tr[data-order-id="${fixture.ready.id}"]`);
  await expect(readyRow).toBeVisible();
  await readyRow.focus();
  await expect(focus).toContainText("Cliente Listo QA");
  await focus
    .getByRole("button", { name: "Abrir pedido", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", {
      name: new RegExp(`Pedido #${fixture.ready.number} ·`),
    }),
  ).toBeVisible();
});

test("Enter abre una fila y F4 permite volver al retiro sin perder lo escrito", async () => {
  const fixture = await seedOrders();
  await page.reload();
  await page.getByRole("link", { name: "Pedidos", exact: true }).click();
  const list = page.getByRole("region", { name: "Cola de despacho" });
  const row = list.locator(`tr[data-order-id="${fixture.ready.id}"]`);
  await row.focus();
  await page.keyboard.press("Enter");
  const editor = page.getByRole("dialog", {
    name: new RegExp(`Pedido #${fixture.ready.number}`),
  });
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await row.click();
  await expect(editor).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("F3");
  const entry = page.getByRole("dialog", { name: /Nuevo pedido para retirar/ });
  await expect(entry).toBeVisible();
  await entry.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  const name = entry.getByLabel("Nombre del cliente *", { exact: true });
  await name.fill("Retiro de Lara");
  await page.keyboard.press("F4");
  const delivery = page.getByRole("dialog", { name: /Nuevo envío/ });
  await expect(delivery).toBeVisible();
  await delivery.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  await delivery.getByLabel("Nombre del cliente *", { exact: true }).fill("Envío de Luis");
  await delivery.getByRole("button", { name: /Retiro de Lara/ }).click();
  await expect(entry).toBeVisible();
  await expect(name).toHaveValue("Retiro de Lara");
  await page.keyboard.press("Control+Tab");
  await expect(delivery).toBeVisible();
  await expect(delivery.getByLabel("Nombre del cliente *", { exact: true })).toHaveValue("Envío de Luis");
});
