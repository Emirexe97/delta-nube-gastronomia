import { launchConfiguredPos } from "./pos-fixture";
import { resolveDiscardConfirmation } from "./discard-confirmation";
import {
  installInteractionDiagnostics,
  attachInteractionDiagnostics,
} from "./interaction-diagnostics";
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
  userData = await mkdtemp(join(tmpdir(), "gastronomy-e2e-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await installInteractionDiagnostics(page);
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("button", { name: /Abrir caja/ }).click();
  await page.getByLabel("Cambio / fondo inicial").fill("50000");
  await page
    .getByRole("dialog", { name: "Abrir caja" })
    .getByRole("button", { name: "Abrir caja", exact: true })
    .click();
  await expect(page.getByText("Caja #1 abierta", { exact: true })).toBeVisible();
});

test.afterEach(async ({}, info) => {
  try {
    await attachInteractionDiagnostics(page, app, info, "interaction-state");
  } catch (error) {
    console.warn("Diagnostic capture failed", error);
  }
  try {
    if (info.status !== info.expectedStatus && page && !page.isClosed()) {
      await info.attach("customer-search-state", {
        body: JSON.stringify(
          await page.evaluate(async () => {
            const input = document.querySelector<HTMLInputElement>(
              'input[role="combobox"]',
            );
            return {
              value: input?.value,
              focused: input === document.activeElement,
              activeElement: document.activeElement?.outerHTML,
              expanded: input?.getAttribute("aria-expanded"),
              options: Array.from(
                document.querySelectorAll('[role="option"]'),
              ).map((n) => n.textContent),
              matches: await window.gastronomy.searchCustomers("Cliente E2E"),
              dialogs: Array.from(
                document.querySelectorAll('[role="dialog"]'),
              ).map((n) => n.textContent),
            };
          }),
        ),
        contentType: "application/json",
      });
      await info.attach("failed-ui", {
        body: await page.screenshot(),
        contentType: "image/png",
      });
    }
  } catch (error) {
    console.warn("Could not capture failure diagnostics", error);
  }
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  if (userData) await rm(userData, { recursive: true, force: true });
});

test("abre caja y crea un takeaway desde la interfaz", async () => {
  await page.setViewportSize({ width: 1366, height: 680 });
  await page.getByRole("link", { name: "Pedidos" }).click();
  await page.getByRole("button", { name: /F3 Para retirar/ }).click();
  await page.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  await expect(page.getByLabel("Hora de entrega")).toBeVisible();
  const createOrderButton = page.getByRole("button", { name: "Crear pedido" });
  await expect(createOrderButton).toBeDisabled();
  await page.getByRole("button", { name: "Crear cliente" }).click();
  const customerDialog = page.getByRole("dialog", {
    name: "Crear cliente sin salir del pedido",
  });
  await customerDialog.getByLabel("Nombre", { exact: true }).fill("Retiro E2E");
  await customerDialog
    .getByLabel("Teléfono", { exact: true })
    .fill("11 5555-0101");
  await expect(
    customerDialog.getByLabel("Dirección (opcional)", { exact: true }),
  ).toHaveValue("");
  await expect(
    customerDialog.getByRole("button", { name: "Guardar y seleccionar" }),
  ).toBeEnabled();
  await customerDialog
    .getByRole("button", { name: "Guardar y seleccionar" })
    .click();
  await expect(page.getByText("Retiro E2E", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cambiar cliente" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Dirección (opcional)", { exact: true }),
  ).toBeHidden();
  await expect(createOrderButton).toBeEnabled();
  await page.getByRole("button", { name: "Crear pedido" }).click();
  await expect(page.getByRole("heading", { name: /Pedido #\d+ · Para retirar/ })).toBeVisible();
  const sidebar = page.locator('[data-app-navigation="true"]');
  await expect(sidebar).toBeVisible();
  const sidebarBox = await sidebar.boundingBox();
  const overlayBox = await page.getByTestId("modal-overlay").boundingBox();
  const orderDialog = page.getByRole("dialog", { name: /Pedido #\d+/ });
  const dialogBox = await orderDialog.boundingBox();
  expect(sidebarBox).not.toBeNull();
  expect(overlayBox).not.toBeNull();
  expect(overlayBox!.x).toBeCloseTo(sidebarBox!.x + sidebarBox!.width);
  expect(overlayBox!.width).toBeCloseTo(
    1366 - (sidebarBox!.x + sidebarBox!.width),
  );
  expect(overlayBox!.y).toBe(0);
  expect(overlayBox!.height).toBe(680);
  expect(dialogBox).not.toBeNull();
  expect(dialogBox!.y).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.y + dialogBox!.height).toBeLessThanOrEqual(680);
  await expect(
    page.getByPlaceholder(/Código, nombre, categoría/),
  ).toBeVisible();
  await page.locator('[id^="order-editor-product-"]').filter({ hasText: "Muzzarella grande" }).click();
  const itemRow = page
    .getByRole("dialog", { name: /Pedido #\d+/ })
    .getByRole("article");
  await expect(itemRow.getByText("Muzzarella grande")).toBeVisible();
  await expect(itemRow.getByLabel("Cantidad de Muzzarella grande")).toHaveValue(
    "1",
  );
  await page.getByRole("button", { name: "Confirmar pedido" }).click();
  await page.getByRole("button", { name: "Cobrar F8", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Cobrar pedido" })
    .getByLabel("Efectivo", { exact: true })
    .fill("20000");
  await expect(
    page
      .getByRole("dialog", { name: "Cobrar pedido" })
      .getByText("$ 5.000", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /Confirmar cobro/ }).click();
  await expect(
    page
      .getByRole("dialog", { name: /Pedido #\d+/ })
      .getByText("Pagado", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Devolver pago" }).click();
  const refundDialog = page.getByRole("dialog", {
    name: "Devolver o anular pago",
  });
  await refundDialog.getByLabel("Motivo").fill("Cobro duplicado E2E");
  await refundDialog.getByLabel("PIN de autorización").fill("748259");
  await refundDialog
    .getByRole("button", { name: "Confirmar devolución" })
    .click();
  await expect(
    page
      .getByRole("dialog", { name: /Pedido #\d+/ })
      .getByText("Impago", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Devuelto", { exact: false })).toBeVisible();
});

test("crea un repartidor y lo ofrece al cargar un delivery", async () => {
  await page.getByRole("link", { name: "Repartidores" }).click();
  await page.getByRole("button", { name: /Nuevo repartidor/ }).click();
  await page.getByLabel("Nombre completo").fill("Repartidor E2E");
  await page.getByLabel("PIN de autorización del responsable").fill("748259");
  await page.getByRole("button", { name: "Crear repartidor" }).click();
  await expect(
    page.getByRole("cell", { name: "Repartidor E2E" }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Pedidos" }).click();
  await page.getByRole("button", { name: /F4 Envío/ }).click();
  await page.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  await page.getByRole("button", { name: "Crear cliente" }).click();
  const customerDialog = page.getByRole("dialog", {
    name: "Crear cliente sin salir del pedido",
  });
  await customerDialog.getByLabel("Nombre").fill("Cliente E2E");
  await customerDialog.getByLabel("Teléfono").fill("11 2222-9090");
  await customerDialog
    .getByLabel("Dirección", { exact: true })
    .fill("Belgrano 100");
  await customerDialog
    .getByLabel("Valor del envío", { exact: true })
    .fill("2500");
  await customerDialog
    .getByRole("button", { name: "Guardar y seleccionar" })
    .click();
  await expect(page.getByText("Cliente E2E", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cambiar cliente" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cambiar cliente" }).click();
  const customerSearch = page.getByRole("combobox", { name: /Buscar cliente/ });
  await customerSearch.fill("Cliente E2");
  await expect(page.getByRole("option", { name: /Cliente E2E/ })).toBeVisible();
  await customerSearch.press("Enter");
  await expect(page.getByText("11 2222-9090", { exact: true })).toBeVisible();
  await expect(
    page
      .getByLabel("Repartidor")
      .getByRole("option", { name: "Repartidor E2E" }),
  ).toHaveCount(1);
  const customerCreationDeliveryDialog = page.getByRole("dialog", {
    name: "Nuevo envío",
  });
  await expect(customerCreationDeliveryDialog).toBeVisible();
  await customerCreationDeliveryDialog
    .getByRole("button", { name: "Cancelar", exact: true })
    .click();
  await resolveDiscardConfirmation(page, "discard");
  await expect(customerCreationDeliveryDialog).toBeHidden();

  await page.getByRole("link", { name: "Clientes" }).click();
  await expect(
    page.getByRole("button", { name: "Editar Cliente E2E" }),
  ).toBeVisible();
  await expect(
    page.getByText("Directorio completo", { exact: true }),
  ).toBeVisible();
  await page
    .getByPlaceholder("Nombre, teléfono o dirección")
    .fill("Cliente E2E");
  await page.getByRole("button", { name: "Editar Cliente E2E" }).click();
  const editCustomerDialog = page.getByRole("dialog", {
    name: /Editar · Cliente E2E/,
  });
  await editCustomerDialog
    .getByRole("button", { name: "Agregar dirección" })
    .click();
  await editCustomerDialog
    .getByLabel("Etiqueta", { exact: true })
    .nth(1)
    .fill("Trabajo");
  await editCustomerDialog
    .getByLabel("Dirección", { exact: true })
    .nth(1)
    .fill("Mitre 900");
  await editCustomerDialog
    .getByLabel("Valor del envío", { exact: true })
    .nth(1)
    .fill("3500");
  await editCustomerDialog
    .getByRole("button", { name: "Guardar cambios" })
    .click();
  await expect(editCustomerDialog).toBeHidden();

  await page.getByRole("link", { name: "Pedidos" }).click();
  await page.getByRole("button", { name: /F4 Envío/ }).click();
  await page.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  const deliverySearch = page.getByRole("combobox", { name: /Buscar cliente/ });
  // A real click waits for the opening dialog to be stable before typing.
  // fill alone only checks editable/visible and can race its initial query reset.
  await deliverySearch.click();
  await expect(deliverySearch).toBeFocused();
  await deliverySearch.fill("Cliente E2E");
  await expect(deliverySearch).toHaveValue("Cliente E2E");
  const deliveryCustomerOption = page.getByRole("option", {
    name: /Cliente E2E/,
  });
  await expect(deliveryCustomerOption).toBeVisible();
  await deliveryCustomerOption.click();
  const addressSelector = page.getByRole("group", { name: "Dirección guardada" });
  await expect(addressSelector).toBeVisible();
  await expect(addressSelector.getByRole("button", { name: "Otra dirección" })).toBeVisible();
  const mitreAddress = addressSelector.getByRole("button", { name: /Trabajo.*Mitre 900/ });
  await mitreAddress.click();
  await expect(mitreAddress).toHaveAttribute("aria-pressed", "true");
  const newDeliveryDialog = page.getByRole("dialog", { name: "Nuevo envío" });
  await expect(
    newDeliveryDialog.getByLabel("Costo de envío", { exact: true }),
  ).toHaveValue("3500");
  await newDeliveryDialog
    .getByLabel("Costo de envío", { exact: true })
    .fill("4200");
  await newDeliveryDialog.getByRole("button", { name: "Crear pedido" }).click();

  const draftDialog = page.getByRole("dialog", { name: /Pedido #\d+ · Envío/ });
  await draftDialog
    .getByRole("button", { name: "Cliente y envío", exact: true })
    .click();
  const editDraftDialog = page.getByRole("region", {
    name: "Datos del cliente y envío",
  });
  await expect(
    editDraftDialog.getByLabel("Costo de envío", { exact: true }),
  ).toHaveValue("4200");
  await editDraftDialog
    .getByLabel("Costo de envío", { exact: true })
    .fill("4600");
  await editDraftDialog
    .getByRole("button", { name: "Guardar datos" })
    .click();
  await expect(draftDialog).toBeVisible();
  await draftDialog.getByRole("button", { name: "Cerrar" }).click();

  await page.getByRole("link", { name: "Clientes" }).click();
  await page.getByPlaceholder("Nombre, teléfono o dirección").fill("Mitre 900");
  const savedOrder = (await page.evaluate(async () =>
    (await window.gastronomy.bootstrap()).orders,
  )).find((order) => order.deliveryAddressSnapshot === "Mitre 900");
  expect(savedOrder?.deliveryFeeMinor).toBe(460_000);
  const customerProfile = await page.evaluate(async (customerId) =>
    window.gastronomy.getCustomerProfile({ customerId, page: 1, pageSize: 20 }),
  savedOrder!.customerId);
  expect(customerProfile.customer.addresses).toContainEqual(
    expect.objectContaining({
      label: "Trabajo",
      address: "Mitre 900",
      deliveryFeeMinor: 460_000,
    }),
  );

  await page.getByRole("link", { name: "Usuarios" }).click();
  await expect(
    page.getByRole("rowheader", { name: "Repartidor E2E", exact: true }),
  ).toHaveCount(1);
  await page.getByRole("link", { name: "Auditoría" }).click();
  await expect(
    page.getByRole("table").getByText("Repartidor creado", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Informes" }).click();
  await expect(
    page.getByRole("heading", { name: "Informes operativos" }),
  ).toBeVisible();
});

test("asigna un mesero al abrir una mesa", async () => {
  await page.getByRole("link", { name: "Usuarios" }).click();
  await page.getByRole("button", { name: "Nuevo usuario" }).click();
  await page.getByLabel("Nombre completo").fill("Mesero E2E");
  await page
    .getByRole("dialog", { name: "Nuevo usuario" })
    .getByLabel("Rol")
    .selectOption("WAITER");
  await page.getByLabel("PIN del usuario").fill("2468");
  await page.getByLabel("PIN de autorización").fill("748259");
  await page.getByRole("button", { name: "Crear usuario" }).click();
  await expect(
    page.getByRole("rowheader", { name: "Mesero E2E", exact: true }),
  ).toBeVisible();

  await page.getByRole("link", { name: "Salón" }).click();
  await page.getByRole("button", { name: "Abrir mesa 1", exact: true }).click();
  await expect(
    page.getByRole("dialog", { name: "Abrir mesa 1", exact: true })
      .getByRole("combobox", { name: "Mozo responsable", exact: true }).locator("option:checked"),
  ).toContainText("Mesero E2E");
  await page
    .getByRole("dialog", { name: "Abrir mesa 1" })
    .getByRole("button", { name: "Abrir mesa" })
    .click();
  await expect(
    page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page
      .getByRole("region", { name: "Mesas del salón" })
      .getByText(/Mesero E2E ·/),
  ).toBeVisible();
});

test("edita precios de producto con autorización e historial", async () => {
  await page.getByRole("link", { name: "Productos" }).click();
  await page.getByRole("tab", { name: "Categorías" }).click();
  await page.getByRole("button", { name: "Nueva categoría" }).click();
  const categoryDialog = page.getByRole("dialog", {
    name: "Nueva categoría",
  });
  const overlay = page.getByTestId("modal-overlay");
  await overlay.click({ position: { x: 4, y: 4 } });
  await expect(categoryDialog).toBeVisible();
  await categoryDialog.getByLabel("Nombre de la categoría").fill("Postres E2E");
  await categoryDialog.getByRole("button", { name: "Crear categoría" }).click();
  await expect(page.getByText("Postres E2E", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Productos", exact: true }).click();

  const originalRow = page
    .getByRole("row")
    .filter({ hasText: "Muzzarella grande" });
  const editButton = originalRow.getByRole("button", {
    name: "Editar Muzzarella grande",
  });
  await editButton.hover();
  await expect(
    editButton.getByText("Editar producto", { exact: true }),
  ).toBeVisible();
  await page.mouse.move(0, 0);
  await editButton.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(editButton).toBeFocused();
  await expect(
    editButton.getByText("Editar producto", { exact: true }),
  ).toBeVisible();
  await editButton.click();
  const dialog = page.getByRole("dialog", {
    name: /Editar ·/,
  });
  await expect(dialog.getByLabel("Nombre", { exact: true })).toHaveValue("Muzzarella grande");
  await dialog.getByRole("tab", { name: "Inventario", exact: true }).click();
  await dialog.getByLabel("Controlar stock de este producto").check();
  await expect(
    dialog.getByLabel("Controlar stock de este producto"),
  ).toBeChecked();
  await expect(dialog.getByRole("textbox", { name: "Stock actual", exact: true })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Stock actual", exact: true }).fill("40");
  await expect(dialog.getByRole("textbox", { name: "Stock actual", exact: true })).toHaveValue("40");
  await dialog.getByRole("textbox", { name: "Objetivo", exact: true }).fill("60");
  await expect(dialog.getByRole("textbox", { name: "Objetivo", exact: true })).toHaveValue("60");
  await dialog.getByRole("textbox", { name: "Mínimo", exact: true }).fill("20");
  await expect(dialog.getByRole("textbox", { name: "Mínimo", exact: true })).toHaveValue("20");
  await dialog.getByRole("textbox", { name: "Crítico", exact: true }).fill("10");
  await expect(dialog.getByRole("textbox", { name: "Crítico", exact: true })).toHaveValue("10");
  await dialog.getByRole("tab", { name: "General", exact: true }).click();
  await dialog.getByLabel("Nombre", { exact: true }).fill("Muzzarella E2E");
  await dialog.getByRole("tab", { name: "Precios", exact: true }).click();
  await dialog.getByLabel("Precio Principal").fill("15000");
  await dialog.getByRole("tab", { name: "General", exact: true }).click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "producto.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(
    dialog.getByAltText("Vista previa del producto"),
  ).toHaveAttribute("src", /^data:image\/webp;base64,/);
  await dialog.getByLabel("Motivo del cambio").fill("Actualización E2E");
  await dialog.getByLabel("PIN de autorización").fill("748259");
  await dialog.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(
    page.getByRole("cell", { name: "Muzzarella E2E", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Editar Muzzarella E2E" }).click();
  const reopenedDialog = page.getByRole("dialog", {
    name: /Editar · Muzzarella E2E/,
  });
  await reopenedDialog
    .getByRole("tab", { name: "Historial", exact: true })
    .click();
  await expect(
    reopenedDialog.getByText("Actualización E2E", { exact: true }),
  ).toBeVisible();
  await reopenedDialog
    .getByRole("tab", { name: "Inventario", exact: true })
    .click();
  await expect(reopenedDialog.getByRole("textbox", { name: "Stock actual", exact: true })).toHaveValue("40");
  await expect(reopenedDialog.getByRole("textbox", { name: "Objetivo", exact: true })).toHaveValue("60");
  await expect(reopenedDialog.getByRole("textbox", { name: "Mínimo", exact: true })).toHaveValue("20");
  await expect(reopenedDialog.getByRole("textbox", { name: "Crítico", exact: true })).toHaveValue("10");
  await reopenedDialog
    .getByRole("tab", { name: "General", exact: true })
    .click();
  await expect(
    reopenedDialog.getByAltText("Vista previa del producto"),
  ).toHaveAttribute("src", /^data:image\/webp;base64,/);
  await page.keyboard.press("Escape");

  await page.getByLabel("Seleccionar Muzzarella E2E").check();
  await page.getByLabel("Seleccionar Napolitana grande").check();
  await page.getByRole("button", { name: /Operación masiva · 2/ }).click();
  const bulkDialog = page.getByRole("dialog", {
    name: /Operación masiva · 2 productos/,
  });
  await bulkDialog.getByLabel("Ajustar precios").check();
  await bulkDialog.getByLabel("Variación (%)", { exact: true }).fill("10");
  await bulkDialog.getByLabel("Motivo").fill("Aumento masivo E2E");
  await bulkDialog.getByLabel("PIN de autorización").fill("748259");
  await bulkDialog
    .getByRole("button", { name: "Aplicar a seleccionados" })
    .click();
  await expect(bulkDialog).toBeHidden();
  await expect(
    page.getByRole("row").filter({ hasText: "Muzzarella E2E" }),
  ).toContainText("$ 16.500");
});

test("carga una mesa y agrega productos desde el editor con teclado", async () => {
  const waiter = await page.evaluate(async () =>
    window.gastronomy.createUser({
      fullName: "Mesero teclado E2E",
      roleCode: "WAITER",
      pin: "2468",
      authorizerPin: "748259",
    }),
  );
  await page.reload();
  await page.getByRole("link", { name: "Salón" }).click();
  const tableInput = page.getByLabel("Número de mesa");
  await tableInput.fill("37");
  await tableInput.press("Tab");
  await expect(page.getByText("Mesa 37 creada", { exact: true })).toBeVisible();
  const waiterInput = page.getByLabel(/^Número de mozo/);
  const waiterName = page.getByLabel(/^Nombre de mozo/);
  await expect(waiterInput).toBeFocused();
  await waiterInput.fill("999");
  await waiterInput.press("Enter");
  await expect(waiterName).toBeFocused();
  await waiterName.press("Enter");
  await expect(page.getByRole("alert")).toContainText(
    "No existe un mozo activo",
  );
  await waiterInput.fill(String(waiter.staffNumber));
  await expect(waiterName.locator("option:checked")).toContainText(
    "Mesero teclado E2E",
  );
  await waiterName.selectOption({ label: "Administrador" });
  await expect(waiterInput).toHaveValue("1");
  await waiterName.selectOption({ label: "Mesero teclado E2E" });
  await expect(waiterInput).toHaveValue(String(waiter.staffNumber));
  await waiterName.press("Enter");
  const editor = page.getByRole("dialog", { name: /Pedido #\d+ · Salón/ });
  await expect(editor).toBeVisible();

  const search = editor.getByPlaceholder(/Código, nombre, categoría/);
  await search.fill("MUZG");
  const pizzaCard = editor.locator('[id^="order-editor-product-"]').filter({
    hasText: "Muzzarella grande",
  });
  await pizzaCard.press("Enter");
  await expect(editor.getByLabel("Cantidad de Muzzarella grande")).toHaveValue(
    "1",
  );
  await editor.getByLabel("Cantidad de Muzzarella grande").fill("2");
  await editor.getByLabel("Cantidad de Muzzarella grande").press("Enter");
  await expect(editor.getByLabel("Cantidad de Muzzarella grande")).toHaveValue(
    "2",
  );

  await search.fill("Gaseosa");
  const sodaCard = editor.locator('[id^="order-editor-product-"]').filter({
    hasText: "Gaseosa 1,5 L",
  });
  await sodaCard.press("Enter");
  await expect(editor.getByLabel("Cantidad de Gaseosa 1,5 L")).toHaveValue("1");
  const sodaRow = editor.getByRole("article").filter({
    hasText: "Gaseosa 1,5 L",
  });
  await sodaRow
    .getByRole("button", { name: "Editar precio de Gaseosa 1,5 L" })
    .click();
  const sodaPrice = page.getByRole("dialog", { name: "Editar precio" });
  const catalogPrice = await sodaPrice
    .getByLabel("Precio unitario")
    .inputValue();
  await sodaPrice.getByLabel("Precio unitario").fill("9999");
  await sodaPrice.getByLabel("PIN de autorización").fill("0000");
  await sodaPrice.getByRole("button", { name: "Guardar precio" }).click();
  await expect(sodaPrice.getByRole("alert")).toContainText("PIN incorrecto");
  await sodaPrice.getByLabel("PIN de autorización").fill("748259");
  await sodaPrice.getByRole("button", { name: "Guardar precio" }).click();
  await expect(sodaPrice).toBeHidden();
  const persisted = await page.evaluate(async () => {
    const data = await window.gastronomy.bootstrap();
    const order = data.orders.find((item) => item.tableNumber === 37)!;
    return {
      items: order.items,
      product: data.products.find((item) => item.code === "GAS15")!,
    };
  });
  expect(persisted.items.reduce((sum, item) => sum + item.quantity, 0)).toBe(3);
  expect(
    persisted.items.find((item) => item.productNameSnapshot === "Gaseosa 1,5 L")
      ?.unitPriceMinorSnapshot,
  ).toBe(999900);
  expect(
    persisted.product.prices.find((item) => item.priceListCode === "SALON")
      ?.amountMinor,
  ).toBe(Math.round(Number(catalogPrice.replace(",", ".")) * 100));
  await editor.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByRole("link", { name: "Pedidos" }).click();
  await expect(
    page.getByRole("table").getByText("Salón", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Resumen" }).click();
  await expect(
    page.getByRole("heading", { name: "Mesas con saldo", exact: true }),
  ).toBeVisible();
});
test("protege modales anidados y completa atajos y recuperación por teclado", async () => {
  await page.getByRole("link", { name: "Pedidos" }).click();

  await page.keyboard.press("F3");
  await page.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  const newOrder = page.getByRole("dialog", { name: "Nuevo pedido para retirar" });
  await expect(newOrder).toBeVisible();
  await newOrder.getByRole("button", { name: "Crear cliente" }).click();
  const nestedCustomer = page.getByRole("dialog", {
    name: "Crear cliente sin salir del pedido",
  });
  await expect(nestedCustomer).toBeVisible();
  await page.keyboard.press("F4");
  await expect(nestedCustomer).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Nuevo envío" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(nestedCustomer).toBeHidden();
  await expect(newOrder).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(newOrder).toBeHidden();

  await page.evaluate(async () => {
    const api = window.gastronomy;
    const product = (await api.bootstrap()).products[0]!;
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Pedido teclado E2E",
      customerPhone: "11 5555-3000",
    });
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    await api.confirmOrder({ orderId: order.id });
  });
  await page.reload();
  await page.getByRole("link", { name: "Pedidos" }).click();

  await page.keyboard.press("F6");
  await expect(
    page.getByPlaceholder("Pedido, cliente, teléfono o dirección"),
  ).toBeFocused();

  await page.getByRole("row").filter({ hasText: "Pedido teclado E2E" }).click();
  const editor = page.getByRole("dialog", {
    name: /Pedido #\d+ · Para retirar/,
  });
  await expect(editor).toBeVisible();
  await editor.getByRole("button", { name: "Aplicar descuento" }).click();
  const discount = page.getByRole("dialog", { name: "Aplicar descuento" });
  await discount.getByLabel("Porcentaje", { exact: true }).fill("10");
  await discount.getByLabel("Motivo").fill("Error humano E2E");
  await discount.getByLabel("PIN de autorización").fill("0000");
  await discount.getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(discount.getByRole("alert")).toContainText("PIN incorrecto");
  await page.keyboard.press("Escape");
  await expect(discount).toBeHidden();
  await expect(editor).toBeVisible();

  await page.keyboard.press("F8");
  const payment = page.getByRole("dialog", { name: "Cobrar pedido" });
  await expect(payment).toBeVisible();
  await expect(payment.getByLabel("Efectivo", { exact: true })).toBeFocused();
  await payment.getByRole("button", { name: "Confirmar cobro" }).click();
  await expect(payment).toBeHidden();
  await expect(editor.getByText("Pagado", { exact: true })).toBeVisible();

  await editor.getByRole("button", { name: "Devolver pago" }).click();
  const refund = page.getByRole("dialog", {
    name: "Devolver o anular pago",
  });
  await expect(refund.getByLabel(/Importe a devolver · máximo/)).toHaveValue(
    "20000",
  );
  await refund.getByLabel("Motivo").fill("Restaurar estado E2E");
  await refund.getByLabel("PIN de autorización").fill("748259");
  await expect(refund.getByLabel("Motivo")).toHaveValue("Restaurar estado E2E");
  await expect(refund.getByLabel("PIN de autorización")).toHaveValue("748259");
  await expect(
    refund.getByRole("button", { name: "Confirmar devolución" }),
  ).toBeEnabled();
  await refund
    .getByRole("button", { name: "Confirmar devolución" })
    .press("Enter");
  await expect(refund).toBeHidden();
  await expect(editor.getByText("Impago", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");

  await page.keyboard.press("F3");
  await page.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  const draftCreation = page.getByRole("dialog", {
    name: "Nuevo pedido para retirar",
  });
  await draftCreation
    .getByLabel("Nombre del cliente *", { exact: true })
    .fill("Borrador protegido E2E");
  await draftCreation
    .getByLabel("Teléfono *", { exact: true })
    .fill("2625 000 000");
  await expect(
    draftCreation.getByLabel("Dirección (opcional)", { exact: true }),
  ).toBeHidden();
  await draftCreation.getByRole("button", { name: "Crear pedido" }).click();
  const draftEditor = page.getByRole("dialog", {
    name: /Pedido #\d+ · Para retirar/,
  });
  await draftEditor.locator('[id^="order-editor-product-"]').filter({ hasText: "Muzzarella grande" }).click();
  const draftItem = draftEditor.getByRole("article");
  await expect(draftItem.getByText("Muzzarella grande")).toBeVisible();
  await expect(
    draftItem.getByLabel("Cantidad de Muzzarella grande"),
  ).toHaveValue("1");
  await draftEditor.getByRole("button", { name: "Descartar borrador" }).click();
  const discard = page.getByRole("dialog", { name: "Descartar borrador" });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Conservar borrador" }).click();
  await expect(draftEditor).toBeVisible();
  await draftEditor.getByRole("button", { name: "Descartar borrador" }).click();
  await page
    .getByRole("dialog", { name: "Descartar borrador" })
    .getByRole("button", { name: "Descartar definitivamente" })
    .click();
  await expect(draftEditor).toBeHidden();
});

test("guarda perfiles de impresión compatibles con el POS", async () => {
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return;
    win.webContents.getPrintersAsync = async () => [
      { name: "POS80", displayName: "POS80", isDefault: true },
      { name: "POS58", displayName: "POS58", isDefault: false },
    ] as never;
  });
  await page.getByRole("link", { name: "Configuración" }).click();
  await page.getByRole("tab", { name: "Impresión", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Impresión", exact: true }),
  ).toBeVisible();
  const kitchenProfile = page.getByRole("region", {
    name: "Comanda de cocina",
  });
  await kitchenProfile.getByLabel("Nombre del perfil").fill("Cocina E2E");
  const paper = kitchenProfile.getByRole("combobox", { name: /^Formato de (papel|respaldo)/ });
  await expect(paper.locator("option")).toHaveText(["Rollo térmico 57/58 mm", "Rollo térmico 80 mm", "Hoja A5 (148 × 210 mm)", "Hoja A4 (210 × 297 mm)"]);
  await paper.selectOption("58mm");
  await kitchenProfile.getByRole("combobox", { name: /^Modo/ }).selectOption("SYSTEM_DIRECT");
  await kitchenProfile.getByRole("combobox", { name: /^Impresora/ }).selectOption("POS80");
  await kitchenProfile.getByLabel("Detectar automáticamente según impresora").check();
  await expect(kitchenProfile.getByRole("status")).toContainText("POS80");
  await expect(kitchenProfile.getByRole("status")).toContainText("80 mm");
  await paper.selectOption("A5");
  await expect(kitchenProfile.getByRole("combobox", { name: /^Modo/ })).toHaveValue("SYSTEM_DIRECT");
  await expect(kitchenProfile.getByRole("combobox", { name: /^Impresora/ })).toHaveValue("POS80");
  await paper.selectOption("58mm");
  const billProfile = page.getByRole("region", { name: "Cuenta del cliente" });
  const billMode = billProfile.getByRole("combobox", { name: /^Modo/ });
  await billProfile.getByLabel("Detectar automáticamente según impresora").uncheck();
  await billMode.selectOption("SYSTEM_DIRECT");
  await billProfile.getByRole("combobox", { name: /^Impresora/ }).selectOption("POS58");
  await billProfile.getByRole("combobox", { name: /^Formato de papel/ }).selectOption("A5");
  await expect(billMode).toHaveValue("SYSTEM_DIALOG");
  await expect(billProfile.getByRole("combobox", { name: /^Impresora/ })).toHaveValue("");
  await expect(billProfile.getByLabel("Cortador")).toHaveCount(0);
  await expect(billMode.locator('option[value="ESC_POS"]')).toHaveCount(0);
  await kitchenProfile.getByLabel("Copias").fill("2");
  await page.getByRole("tab", { name: "Textos", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Textos de impresión" }),
  ).toBeVisible();
  const kitchenTexts = page.getByRole("region", { name: "Textos de comanda" });
  const billTexts = page.getByRole("region", { name: "Textos de cuenta" });
  await kitchenTexts.getByLabel("Encabezado de comanda").fill("COCINA E2E");
  await kitchenTexts.getByLabel("Pie de comanda").fill("Revisar pedido E2E");
  await billTexts.getByLabel("Encabezado de cuenta").fill("Restaurante E2E");
  await billTexts.getByLabel("Pie de cuenta").fill("Gracias E2E");
  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /^Configuración guardada\.$/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Caja", exact: true }).click();
  await page.getByRole("link", { name: "Configuración" }).click();
  await page.getByRole("tab", { name: "Impresión", exact: true }).click();
  const persistedKitchen = page.getByRole("region", {
    name: "Comanda de cocina",
  });
  await expect(persistedKitchen.getByLabel("Nombre del perfil")).toHaveValue(
    "Cocina E2E",
  );
  await expect(persistedKitchen.getByLabel("Copias")).toHaveValue("2");
  await expect(persistedKitchen.getByRole("combobox", { name: /^Formato de respaldo/ })).toHaveValue("58mm");
  await expect(persistedKitchen.getByLabel("Detectar automáticamente según impresora")).toBeChecked();
  await persistedKitchen.getByLabel("Detectar automáticamente según impresora").uncheck();
  await expect(persistedKitchen.getByText("Manual: se usará siempre Rollo térmico 57/58 mm.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Cuenta del cliente" }).getByRole("combobox", { name: /^Formato de papel/ })).toHaveValue("A5");
  await page.getByRole("tab", { name: "Textos", exact: true }).click();
  await expect(page.getByLabel("Encabezado de comanda")).toHaveValue(
    "COCINA E2E",
  );
  await expect(page.getByLabel("Pie de comanda")).toHaveValue(
    "Revisar pedido E2E",
  );
  await expect(page.getByLabel("Encabezado de cuenta")).toHaveValue(
    "Restaurante E2E",
  );
  await expect(page.getByLabel("Pie de cuenta")).toHaveValue("Gracias E2E");
});

test("reserva la gestión de mesas al plano por sectores", async () => {
  await page.getByRole("link", { name: "Configuración" }).click();
  await expect(page.getByLabel("Secciones de configuración")).not.toContainText(
    "Mesas",
  );
  await expect(page.getByLabel("Mesas activas")).toHaveCount(0);

  await page.getByRole("link", { name: "Salón" }).click();
  await expect(page.getByLabel("Mesas activas")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Actualizar salón" }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "Plano por sectores" }).click();
  await expect(
    page.getByRole("button", { name: "Editar plano" }),
  ).toBeVisible();
});

test("concilia la caja con cambio final distinto y confirmación definitiva", async () => {
  await page.getByRole("link", { name: "Caja" }).click();
  await page.getByRole("button", { name: /Conciliar y cerrar caja/ }).click();
  const dialog = page.getByRole("dialog", {
    name: "Conciliar y cerrar caja",
  });
  await expect(
    dialog.getByText("Composición del efectivo esperado"),
  ).toBeVisible();
  await expect(
    dialog.getByText(/No hay pedidos ni rendiciones pendientes/),
  ).toBeVisible();
  await expect(
    dialog.getByRole("checkbox", { name: /Forzar cierre/ }),
  ).toHaveCount(0);
  await dialog.getByLabel("Total contado en caja").fill("49000");
  await dialog.getByLabel("Cambio final para la próxima caja").fill("30000");
  await expect(dialog.getByText("Efectivo a retirar")).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Revisar cierre" }),
  ).toBeDisabled();
  await expect(
    dialog.getByText("Indicá el motivo de la diferencia de arqueo.", {
      exact: true,
    }),
  ).toBeVisible();
  await dialog.getByLabel("Motivo de la diferencia").fill("Diferencia E2E");
  await expect(dialog.getByLabel("PIN de autorización")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Revisar cierre" }).click();
  const confirmation = page.getByRole("dialog", {
    name: "Confirmar cierre definitivo",
  });
  await expect(
    confirmation
      .getByText("Efectivo a retirar")
      .locator("..")
      .getByText("$ 19.000", { exact: true }),
  ).toBeVisible();
  await confirmation
    .getByRole("button", { name: "Confirmar cierre definitivo" })
    .click();
  await expect(page.getByText("La caja está cerrada")).toBeVisible();
});
