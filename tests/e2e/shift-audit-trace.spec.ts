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
  userData = await mkdtemp(join(tmpdir(), "gastronomy-shift-trace-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  if (userData) await rm(userData, { recursive: true, force: true });
});

test("permite rastrear pedidos cerrados, filtrar y recorrer el resultado ordenado", async () => {
  test.setTimeout(90_000);
  // Preparar operaciones reales por el puente del POS; la consulta se verifica en la UI.
  const fixture = await page.evaluate(async () => {
    const api = window.gastronomy;
    const session = await api.openCashSession({ openingAmountMinor: 0 });
    const firstDriver = await api.createDriver({
      fullName: "Repartidor inicial QA",
      authorizerPin: "748259",
    });
    const driver = await api.createDriver({
      fullName: "Repartidor final QA",
      authorizerPin: "748259",
    });
    const waiter = await api.createUser({
      fullName: "Moza auditoría QA",
      roleCode: "WAITER",
      pin: "274815",
      authorizerPin: "748259",
    });
    const delivery = await api.createOrder({
      type: "DELIVERY",
      customerName: "Elena Entrega QA",
      customerPhone: "11 5555-8844",
      deliveryAddress: "San Martín 123",
      deliveryFeeMinor: 2500,
      driverUserId: firstDriver.id,
    });
    await api.addOrderItem({
      orderId: delivery.id,
      productId: "starter-muzza-grande",
    });
    const confirmed = await api.confirmOrder({ orderId: delivery.id });
    await api.assignDeliveryDriver({
      orderId: delivery.id,
      driverUserId: driver.id,
    });
    await api.updateOrderStatus({ orderId: delivery.id, status: "READY" });
    await api.updateOrderStatus({
      orderId: delivery.id,
      status: "OUT_FOR_DELIVERY",
    });
    await api.completeOrder({
      orderId: delivery.id,
      finalStatus: "DELIVERED",
      payments: [
        {
          methodCode: "TRANSFER",
          amountMinor: confirmed.totalMinor,
          reference: "QA-TRAZA",
        },
      ],
    });

    const table = await api.ensureTable({ number: 87 });
    const dineIn = await api.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: waiter.id,
    });
    const dineInItems = await api.addOrderItem({
      orderId: dineIn.id,
      productId: "starter-muzza-grande",
    });
    await api.completeOrder({
      orderId: dineIn.id,
      finalStatus: "DELIVERED",
      payments: [
        { methodCode: "TRANSFER", amountMinor: dineInItems.totalMinor },
      ],
    });

    // Un grupo de 13 resultados obliga a cruzar el límite de 12 sin depender de datos externos.
    const numbers: number[] = [];
    for (let i = 0; i < 13; i++) {
      const order = await api.createOrder({
        type: "TAKEAWAY",
        customerName: `Lote auditoría QA ${String(i + 1).padStart(2, "0")}`,
        customerPhone: `115555${String(1000 + i)}`,
      });
      const items = await api.addOrderItem({
        orderId: order.id,
        productId: "starter-muzza-grande",
      });
      await api.completeOrder({
        orderId: order.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "TRANSFER", amountMinor: items.totalMinor }],
      });
      numbers.push(order.number);
    }
    const current = await api.bootstrap();
    await api.closeCashSession({
      countedAmountMinor: current.cashSession!.expectedAmountMinor,
    });
    return {
      shift: session.number,
      delivery: delivery.number,
      dineIn: dineIn.number,
      numbers,
    };
  });

  await page.reload();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: "Historial", exact: true }).click();
  const shift = page
    .getByRole("row")
    .filter({
      has: page.getByRole("cell", { name: `#${fixture.shift}`, exact: true }),
    });
  await shift
    .getByRole("button", { name: "Auditar turno", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "Auditar turno" });
  await dialog.getByRole("tab", { name: "Pedidos", exact: true }).click();
  const search = dialog.getByRole("searchbox", { name: /Buscar por pedido/ });
  const filter = (name: string) =>
    dialog.getByRole("combobox", { name, exact: true });
  const clear = dialog.getByRole("button", { name: "Limpiar filtros" });

  await test.step("buscar teléfono sin espacios y revisar el envío reasignado", async () => {
    await search.fill("1155558844");
    const view = dialog.getByRole("button", {
      name: `Ver pedido #${fixture.delivery}`,
      exact: true,
    });
    await expect(view).toBeVisible();
    await filter("Canal").selectOption({ label: "Envío" });
    await filter("Repartidor").selectOption({ label: "Repartidor final QA" });
    await filter("Medio de pago").selectOption({ label: "Transferencia" });
    await filter("Estado").selectOption({ label: "Entregado" });
    await expect(view).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("lista.png") });
    await view.click();
    await expect(
      dialog.getByRole("heading", {
        name: new RegExp(`Pedido #${fixture.delivery}\\b`),
      }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Elena Entrega QA", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Repartidor final QA", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText(/11 5555-8844/)).toBeVisible();
    await expect(
      dialog.getByText("San Martín 123", { exact: true }),
    ).toBeVisible();
    await expect(dialog.getByText(/QA-TRAZA/).first()).toBeVisible();
    const incidents = dialog.getByRole("region", { name: "Incidencias" });
    await expect(incidents).toContainText(
      "Repartidor inicial QA → Repartidor final QA",
    );
    await expect(
      dialog.getByText("Repartidor al entregar", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Registró en caja", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByText("Cobrado neto en este turno", { exact: true }),
    ).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("ficha.png") });
    await expect(
      dialog.getByRole("button", { name: "Pedido siguiente" }),
    ).toBeDisabled();
    await dialog.getByRole("button", { name: "Volver al turno" }).click();
    await clear.click();
    await expect(search).toHaveValue("");
    await expect(filter("Canal")).toHaveValue("");
  });

  await test.step("filtrar salón por mozo y limpiar la selección", async () => {
    await filter("Canal").selectOption({ label: "Salón" });
    await filter("Mozo").selectOption({ label: "Moza auditoría QA" });
    await dialog
      .getByRole("button", {
        name: `Ver pedido #${fixture.dineIn}`,
        exact: true,
      })
      .click();
    await expect(dialog.getByText("Sector", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("Moza auditoría QA", { exact: true }).first(),
    ).toBeVisible();
    await expect(dialog.getByText("Dirección", { exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Volver al turno" }).click();
    await clear.click();
    await expect(filter("Canal")).toHaveValue("");
    await expect(filter("Mozo")).toHaveValue("");
  });

  await test.step("navegar entre páginas sin perder búsqueda ni orden", async () => {
    await search.fill("Lote auditoría QA");
    await filter("Canal").selectOption({ label: "Para retirar" });
    await dialog.getByRole("button", { name: "Pedido", exact: true }).click();
    const lastOnFirstPage = fixture.numbers[11]!;
    const firstOnSecondPage = fixture.numbers[12]!;
    await dialog
      .getByRole("button", {
        name: `Ver pedido #${lastOnFirstPage}`,
        exact: true,
      })
      .click();
    await expect(
      dialog.getByRole("heading", {
        name: new RegExp(`Pedido #${lastOnFirstPage}\\b`),
      }),
    ).toBeVisible();
    await expect(dialog.getByText("12 de 13", { exact: true })).toBeVisible();
    await expect(
      dialog.getByText("Horario pactado", { exact: true }),
    ).toBeVisible();
    await expect(
      dialog.getByRole("region", { name: "Incidencias" }),
    ).toHaveCount(0);
    await dialog.getByRole("button", { name: "Pedido siguiente" }).click();
    await expect(
      dialog.getByRole("heading", {
        name: new RegExp(`Pedido #${firstOnSecondPage}\\b`),
      }),
    ).toBeVisible();
    await expect(dialog.getByText("13 de 13", { exact: true })).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: "Pedido siguiente" }),
    ).toBeDisabled();
    await dialog.getByRole("button", { name: "Pedido anterior" }).click();
    await expect(
      dialog.getByRole("heading", {
        name: new RegExp(`Pedido #${lastOnFirstPage}\\b`),
      }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Volver al turno" }).click();
    await expect(search).toHaveValue("Lote auditoría QA");
    await expect(
      dialog.getByRole("columnheader", { name: "Pedido", exact: true }),
    ).toHaveAttribute("aria-sort", "ascending");
    await dialog.getByRole("button", { name: "Pedido", exact: true }).click();
    await expect(
      dialog.getByRole("button", {
        name: `Ver pedido #${firstOnSecondPage}`,
        exact: true,
      }),
    ).toBeVisible();
  });
});
