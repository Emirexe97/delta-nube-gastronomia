import { test, expect, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-table-collection-"));
  app = await launchConfiguredPos({ args: ["apps/desktop-shell", `--user-data-dir=${profile}`], cwd: process.cwd() });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(resolve(await app.evaluate(({ app }) => app.getPath("userData")))).toBe(resolve(profile));
  // Exercise the real print pipeline through a deterministic native driver.
  await app.evaluate(({ app, BrowserWindow }) => {
    (app as any).__collectionPrints = 0;
    const install = (window: any) => {
      window.webContents.getPrintersAsync = async () => [{ name: "QA collection", isDefault: true }];
      window.webContents.print = (_options: unknown, callback: (ok: boolean) => void) => {
        (app as any).__collectionPrints++;
        callback(true);
      };
    };
    app.on("browser-window-created", (_event, window) => install(window));
    BrowserWindow.getAllWindows().forEach(install);
  });
  await page.evaluate(async () => {
    const api = window.gastronomy;
    const { settings } = await api.bootstrap();
    settings.printing.bill = { ...settings.printing.bill, mode: "SYSTEM_DIRECT", deviceName: "QA collection" };
    await api.saveSettings(settings);
    await api.openCashSession({ openingAmountMinor: 100000 });
  });
});

test.afterEach(async () => {
  if (app) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy()));
    await app.close();
  }
  if (profile) {
    if (dirname(resolve(profile)) !== resolve(tmpdir()) || !basename(profile).startsWith("gastronomy-table-collection-"))
      throw new Error("Perfil temporal inseguro");
    await rm(profile, { recursive: true, force: true });
  }
});

async function seed() {
  return page.evaluate(async () => {
    const api = window.gastronomy;
    const { products } = await api.bootstrap();
    const productId = products.find(p => p.code === "MUZG")!.id;
    async function order(number: number) {
      const table = await api.ensureTable({ number });
      const draft = await api.createOrder({ type: "DINE_IN", tableId: table.id, waiterUserId: "user-admin" });
      await api.addOrderItem({ orderId: draft.id, productId });
      return api.confirmOrder({ orderId: draft.id });
    }
    async function print(orderId: string) {
      const job = await api.printOrder({ orderId, kind: "CUSTOMER_BILL" });
      if (job.status !== "PRINTED") throw new Error("La cuenta no se imprimió");
    }
    const occupied = await order(81);
    const due = await order(82);
    const partial = await order(83);
    const paid = await order(84);
    const partialOpen = await order(85);
    await api.payOrder({
      orderId: partialOpen.id,
      split: { mode: "AMOUNT", amountMinor: 100, expectedVersion: partialOpen.version! },
      payments: [{ methodCode: "CASH", amountMinor: 100 }],
    });
    await print(due.id);
    await print(partial.id);
    await print(paid.id);
    const part = Math.floor(partial.totalMinor / 2);
    const initialPayment = await api.payOrder({ orderId: partial.id, payments: [{ methodCode: "CASH", amountMinor: partial.totalMinor }] });
    await api.refundPayment({ orderId: partial.id, paymentId: initialPayment.payments[0]!.id,
      amountMinor: partial.totalMinor - part, reason: "Ajuste parcial", authorizerPin: "748259" });
    await api.payOrder({ orderId: paid.id, payments: [{ methodCode: "CASH", amountMinor: paid.totalMinor }] });
    return { occupied, due, partial, paid, part, productId };
  });
}

test("Salón distingue estados, filtra y resume en grilla, lista y plano", async () => {
  const fixture = await seed();
  expect(await app.evaluate(({ app }) => (app as any).__collectionPrints)).toBe(3);
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  const summary = page.getByRole("region", { name: "Resumen del salón" });
  await expect(summary).toContainText("Saldo pendiente");
  const pending = fixture.due.totalMinor + fixture.partial.totalMinor - fixture.part;
  await expect(summary).toContainText(new Intl.NumberFormat("es-AR", {
    style: "currency", currency: "ARS", minimumFractionDigits: 0, maximumFractionDigits: 2,
  }).format(pending / 100));
  const filters = page.getByRole("group", { name: "Disponibilidad de mesas" });
  const buttons = filters.getByRole("button");
  await expect(buttons.nth(0)).toHaveAccessibleName("Todas");
  await expect(buttons.nth(1)).toHaveAccessibleName("Abiertas");
  const open = filters.getByRole("button", { name: "Abiertas", exact: true });
  const freeTables = page.getByRole("button", { name: /^Abrir mesa \d+$/ });
  const states = [
    ["OCCUPIED", "Ocupada", 81], ["DUE", "Por cobrar", 82],
    ["PARTIAL", "Pago parcial", 83], ["PAID", "Cobrada sin finalizar", 84],
    ["PARTIAL_OPEN", "Pago parcial", 85],
  ] as const;
  for (const view of ["Vista clásica", "Lista de servicio", "Plano por sectores"]) {
    await page.getByRole("tab", { name: view, exact: true }).click();
    await expect(freeTables.first()).toBeVisible();
    await expect(open).toHaveText("Abiertas · 5");
    await open.click();
    await expect(open).toHaveAttribute("aria-pressed", "true");
    await expect(freeTables).toHaveCount(0);
    for (const [state, label, number] of states) {
      const table = page.getByRole("button", { name: `Abrir pedido de mesa ${number}`, exact: true });
      await expect(table).toBeVisible();
      if (view === "Plano por sectores") {
        await expect(table).toHaveAttribute("data-state", state);
        await expect(table).toHaveAccessibleDescription(new RegExp(label));
      } else {
        await expect(page.locator(`.salon-state-badge[data-state="${state}"]`).first()).toHaveText(label);
      }
    }
    if (view === "Vista clásica") await page.screenshot({ path: test.info().outputPath("abiertas.png") });
    await page.getByRole("button", { name: "Por cobrar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Por cobrar", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".salon-collection-amount").first()).toBeVisible();
    if (view === "Plano por sectores") {
      const due = page.getByRole("button", { name: "Abrir pedido de mesa 82", exact: true });
      await due.scrollIntoViewIfNeeded();
      await expect(due).toHaveCSS("background-color", "rgb(242, 234, 250)");
      for (const state of ["DUE", "PARTIAL"]) {
        const label = page.locator(`.salon-plan-table[data-state="${state}"] span.font-bold`).first();
        expect(await label.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      await expect(page.getByRole("region", { name: "Cuentas del sector" })).toContainText("Pago parcial");
    }
    await page.screenshot({ path: test.info().outputPath(view + ".png") });
    if (view === "Plano por sectores") {
      await expect(page.getByRole("button", { name: "Abrir pedido de mesa 82", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Abrir pedido de mesa 83", exact: true })).toBeVisible();
    } else {
      await expect(page.locator('.salon-state-badge[data-state="DUE"]').first()).toBeVisible();
      await expect(page.locator('.salon-state-badge[data-state="PARTIAL"]').first()).toBeVisible();
    }
    if (view === "Plano por sectores")
      await expect(page.getByRole("button", { name: "Abrir pedido de mesa 84", exact: true })).toHaveCount(0);
    else
      await expect(page.locator('.salon-state-badge[data-state="PAID"]')).toHaveCount(0);
    await page.getByRole("button", { name: "Todas", exact: true }).click();
  }
  await open.click();
  await page.evaluate(orderId => window.gastronomy.updateOrderStatus({ orderId, status: "DELIVERED" }), fixture.paid.id);
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await expect(open).toHaveAttribute("aria-pressed", "true");
  await expect(open).toHaveText("Abiertas · 4");
  await expect(page.getByRole("button", { name: "Abrir pedido de mesa 84", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Abrir mesa 84", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Todas", exact: true }).click();
  await page.evaluate(async ({ orderId, productId }) => {
    await window.gastronomy.addOrderItem({ orderId, productId, notes: "Nueva ronda" });
  }, { orderId: fixture.due.id, productId: fixture.productId });
  await page.reload();
  await expect(page.getByText("Actualizar cuenta", { exact: true }).first()).toBeVisible();
  const result = await page.evaluate(({ orderId }) =>
    window.gastronomy.printOrder({ orderId, kind: "CUSTOMER_BILL" }), { orderId: fixture.due.id });
  expect(result.status).toBe("PRINTED");
  await page.reload();
  await expect(page.getByText("Actualizar cuenta", { exact: true })).toHaveCount(0);
});

test("Abiertas sin pedidos muestra el vacío y permite editar el plano completo", async () => {
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  const open = page.getByRole("button", { name: "Abiertas", exact: true });
  await expect(open).toHaveText("Abiertas · 0");
  await open.click();
  for (const view of ["Vista clásica", "Lista de servicio", "Plano por sectores"]) {
    await page.getByRole("tab", { name: view, exact: true }).click();
    const message = view === "Plano por sectores" ? "No hay mesas abiertas en este sector." : "No hay mesas abiertas.";
    await expect(page.getByText(message, { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Editar plano", exact: true }).click();
  await expect(page.getByRole("button", { name: "Editar mesa 1", exact: true })).toBeVisible();
});

test("el reloj desde la impresión se marca tarde al cumplir diez minutos", async () => {
  await seed();
  await page.addInitScript(() => {
    const realNow = Date.now.bind(Date);
    Date.now = () => realNow() + Number(sessionStorage.getItem("qa-clock-offset") || 0);
  });
  await page.evaluate(() => sessionStorage.setItem("qa-clock-offset", String(9 * 60_000 + 30_000)));
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  const clocks = page.locator(".salon-collection-time");
  await expect(clocks.first()).toContainText("9 min");
  await expect(clocks.first()).toHaveAttribute("data-late", "false");
  await page.evaluate(() => sessionStorage.setItem("qa-clock-offset", String(10 * 60_000 + 30_000)));
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await expect(clocks.first()).toContainText("10 min");
  await expect(clocks.first()).toHaveAttribute("data-late", "true");
  await expect(clocks.first()).toHaveCSS("color", "rgb(161, 25, 38)");
});
