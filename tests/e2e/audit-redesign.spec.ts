import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

let app: ElectronApplication;
let page: Page;
let userData = "";

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-audit-redesign-"));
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
  if (userData) {
    const absoluteProfile = resolve(userData);
    const absoluteTemp = resolve(tmpdir());
    const underTemp = relative(absoluteTemp, absoluteProfile);
    if (
      !underTemp ||
      underTemp === ".." ||
      underTemp.startsWith(`..${sep}`) ||
      isAbsolute(underTemp)
    ) {
      throw new Error(
        `Refusing to remove profile outside temp directory: ${absoluteProfile}`,
      );
    }
    await rm(absoluteProfile, { recursive: true, force: true });
  }
});

test("Auditoría busca y filtra eventos reales, inspecciona el detalle y solo consulta", async () => {
  const seeded = await page.evaluate(async () => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    await api.createUser({
      fullName: "Autorizante Auditoría E2E",
      roleCode: "MANAGER",
      pin: "639517",
      authorizerPin: "748259",
    });
    const product = await api.createProduct({
      categoryId: bootstrap.categories[0]!.id,
      name: "Producto auditoría E2E",
      code: `AUD${Date.now()}`,
      prices: ["SALON", "TAKEAWAY", "DELIVERY"].map((priceListCode) => ({
        priceListCode: priceListCode as "SALON" | "TAKEAWAY" | "DELIVERY",
        amountMinor: 1200,
      })),
    });
    const reason = "Conteo físico de auditoría E2E";
    const secondProduct = await api.createProduct({
      categoryId: bootstrap.categories[0]!.id,
      name: "Segundo producto auditoría E2E",
      code: `AUD2${Date.now()}`,
      prices: ["SALON", "TAKEAWAY", "DELIVERY"].map((priceListCode) => ({
        priceListCode: priceListCode as "SALON" | "TAKEAWAY" | "DELIVERY",
        amountMinor: 1200,
      })),
    });
    const secondReason = "Segundo conteo de auditoría E2E";
    await api.adjustStock({
      productId: secondProduct.id,
      newStockMinor: 4,
      reason: secondReason,
      authorizerPin: "639517",
    });
    await api.adjustStock({
      productId: product.id,
      newStockMinor: 7,
      reason,
      authorizerPin: "639517",
    });
    const events = await api.getAuditLog({ search: product.id, limit: 50 });
    const event = events.find((row) => row.action === "STOCK_ADJUSTED");
    if (!event)
      throw new Error("No se encontró el evento real de ajuste de stock");
    const secondEvent = (
      await api.getAuditLog({ search: secondProduct.id, limit: 50 })
    ).find((row) => row.action === "STOCK_ADJUSTED");
    if (!secondEvent) throw new Error("No se encontró el segundo evento real");
    return { event, reason, secondEvent, secondReason };
  });
  expect(seeded.event.id).toBeTruthy();
  expect(seeded.event.entityId).toBeTruthy();
  expect(seeded.event.businessDate).toBeTruthy();
  expect(seeded.event.reason).toBe(seeded.reason);
  expect(seeded.event.operatorName).toBeTruthy();
  expect(seeded.event.authorizerName).toBe("Autorizante Auditoría E2E");
  const stateBefore = await page.evaluate(
    async (productIds) => {
      const data = await window.gastronomy.bootstrap();
      return {
        products: data.products.filter((item) => productIds.includes(item.id)),
        cashSession: data.cashSession,
        audit: await window.gastronomy.getAuditLog({ limit: 1000 }),
      };
    },
    [seeded.event.entityId, seeded.secondEvent.entityId],
  );

  await page.getByRole("link", { name: "Auditoría", exact: true }).click();
  const search = page.getByLabel("Buscar", {
    exact: true,
  });
  const rows = page.locator("tbody tr");
  await search.fill("Conteo físico de auditoría E2E");
  await expect(rows).toHaveCount(1);
  await search.fill(seeded.event.entityId);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(seeded.event.reason!);

  const action = page
    .locator("select")
    .filter({ has: page.locator('option[value="STOCK_ADJUSTED"]') });
  await action.selectOption("STOCK_ADJUSTED");
  await expect(rows).toHaveCount(1);
  await action.selectOption("");

  await search.fill("");
  const dates = page.locator('input[type="date"]');
  const dateFrom = dates.nth(0);
  const dateTo = dates.nth(1);
  await dateFrom.fill(seeded.event.businessDate!);
  await dateTo.fill(seeded.event.businessDate!);
  await expect(rows.filter({ hasText: seeded.reason })).toHaveCount(1);
  await expect(rows.filter({ hasText: seeded.secondReason })).toHaveCount(1);
  await dateFrom.fill("2000-01-01");
  await dateTo.fill("2000-01-02");
  await expect(
    page.getByText("No hay eventos para este filtro", { exact: true }),
  ).toBeVisible();

  await dateFrom.fill(seeded.event.businessDate!);
  await dateTo.fill(seeded.event.businessDate!);
  const dayAfterEvent = new Date(`${seeded.event.businessDate}T12:00:00`);
  dayAfterEvent.setDate(dayAfterEvent.getDate() + 1);
  await dateFrom.fill(
    `${dayAfterEvent.getFullYear()}-${String(dayAfterEvent.getMonth() + 1).padStart(2, "0")}-${String(dayAfterEvent.getDate()).padStart(2, "0")}`,
  );
  await dateTo.fill(seeded.event.businessDate!);
  await expect(page.getByRole("alert")).toBeVisible();

  await page
    .getByRole("button", { name: "Restablecer filtros", exact: true })
    .click();
  await expect(search).toHaveValue("");
  await expect(action).toHaveValue("");
  await expect(rows.filter({ hasText: seeded.reason })).toHaveCount(1);
  await expect(rows.filter({ hasText: seeded.secondReason })).toHaveCount(1);
  const eventRow = rows.filter({ hasText: seeded.event.reason! });
  const secondRow = rows.filter({ hasText: seeded.secondReason });
  await eventRow.locator("button.aud-event-button").click();
  await expect(eventRow.locator("button.aud-event-button")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await secondRow.locator("button.aud-event-button").focus();
  await page.keyboard.press("Enter");
  await expect(secondRow.locator("button.aud-event-button")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await eventRow.locator("button.aud-event-button").click();
  const details = page.getByRole("region", {
    name: "Detalle del evento",
    exact: true,
  });
  await expect(details).toBeVisible();
  for (const [label, value] of [
    ["Registro", "Producto"],
    ["Operador", seeded.event.operatorName!],
    ["Autorizante", seeded.event.authorizerName!],
    ["Permiso", "Ajustar stock"],
  ] as const) {
    const term = details.locator("dt:visible").getByText(label, { exact: true });
    const field = term.locator("xpath=..");
    await expect(field.locator("dd")).toContainText(value);
  }
  const references = details.getByText("Referencias para soporte", { exact: true });
  const eventId = details.getByText(seeded.event.id, { exact: true });
  const entityId = details.getByText(seeded.event.entityId, { exact: true });
  await expect(eventId).toBeHidden();
  await expect(entityId).toBeHidden();
  await references.press("Enter");
  await expect(eventId).toBeVisible();
  await expect(entityId).toBeVisible();
  await secondRow.locator("button.aud-event-button").click();
  await expect(details.locator("details")).not.toHaveAttribute("open", "");
  await eventRow.locator("button.aud-event-button").click();
  await expect(details.locator(".aud-reason")).toContainText(
    seeded.event.reason!,
  );
  const stateAfter = await page.evaluate(
    async (productIds) => {
      const data = await window.gastronomy.bootstrap();
      return {
        products: data.products.filter((item) => productIds.includes(item.id)),
        cashSession: data.cashSession,
        audit: await window.gastronomy.getAuditLog({ limit: 1000 }),
      };
    },
    [seeded.event.entityId, seeded.secondEvent.entityId],
  );
  expect(stateAfter).toEqual(stateBefore);
});
