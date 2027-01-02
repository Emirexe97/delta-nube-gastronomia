import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

let app: ElectronApplication;
let page: Page;
let userData: string;

test.beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-customers-e2e-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
});

test.afterAll(async () => {
  await app?.close();
  const absolute = resolve(userData);
  const underTemp = relative(resolve(tmpdir()), absolute);
  if (!underTemp || underTemp === ".." || underTemp.startsWith(`..${sep}`) || isAbsolute(underTemp) || dirname(absolute) !== resolve(tmpdir()) || !basename(absolute).startsWith("gastronomy-customers-e2e-")) {
    throw new Error("Unsafe disposable customer workflow profile cleanup");
  }
  await rm(absolute, { recursive: true, force: true });
});

async function createCustomer(input: {
  name: string;
  phone: string;
  address: string;
}) {
  await page
    .getByRole("button", { name: "Nuevo cliente", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Nuevo cliente" });
  await dialog.getByLabel("Teléfono", { exact: true }).fill(input.phone);
  await dialog.getByLabel("Nombre", { exact: true }).fill(input.name);
  await dialog.getByLabel("Dirección", { exact: true }).fill(input.address);
  await dialog.getByLabel("Dirección", { exact: true }).press("Tab");
  await dialog.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(
    page.getByRole("button", { name: `Editar ${input.name}` }),
  ).toBeVisible();
}

test("valida la ficha y evita reutilizar un cliente anterior durante autocompletar", async () => {
  await page.getByRole("link", { name: "Clientes" }).click();
  await expect(
    page.getByText("Directorio completo", { exact: true }),
  ).toBeVisible();

  await createCustomer({
    name: "Ana Selección QA",
    phone: "11 4444-1000",
    address: "Rivadavia 100",
  });
  await createCustomer({
    name: "Mariana Selección QA",
    phone: "11 5555-2000",
    address: "Mitre 200",
  });
  const persistedMariana = await page.evaluate(
    async () => await window.gastronomy.searchCustomers("Mariana Selección QA"),
  );
  expect(persistedMariana[0]?.addresses[0]?.address).toBe("Mitre 200");

  await page
    .getByRole("button", { name: "Ver ficha de Mariana Selección QA" })
    .click();
  const profile = page.getByRole("dialog", { name: "Ficha · Mariana Selección QA" });
  await expect(
    profile.getByRole("heading", { name: "Historial de pedidos" }),
  ).toBeVisible();
  await expect(profile.getByText("Ticket promedio")).toBeVisible();
  await expect(
    profile.getByRole("heading", { name: "Productos habituales" }),
  ).toBeVisible();
  await expect(
    profile.getByRole("heading", { name: "Direcciones de entrega" }),
  ).toBeVisible();
  await expect(
    profile.getByText("Todavía no hay pedidos vinculados a esta ficha."),
  ).toBeVisible();
  await profile.getByText("Cerrar", { exact: true }).click();

  await page
    .getByRole("button", { name: "Nuevo cliente", exact: true })
    .first()
    .click();
  let customerDialog = page.getByRole("dialog", { name: "Nuevo cliente" });
  await customerDialog.getByLabel("Teléfono", { exact: true }).fill("11 4444-1000");
  await customerDialog.getByLabel("Nombre").fill("Familiar de Ana");
  await expect(
    customerDialog.getByText("Posibles coincidencias"),
  ).toBeVisible();
  await expect(
    customerDialog.getByText(/podés guardar igualmente/i),
  ).toBeVisible();
  await customerDialog
    .getByRole("button", { name: "Agregar dirección" })
    .click();
  await customerDialog
    .getByLabel("Referencia", { exact: true })
    .nth(1)
    .fill("Portón azul");
  await expect(
    customerDialog.getByText(/Completá la dirección o eliminá esta fila/),
  ).toBeVisible();
  await expect(
    customerDialog.getByRole("button", { name: "Guardar cliente" }),
  ).toBeDisabled();
  await customerDialog.getByRole("button", { name: "Cancelar" }).click();
  const discardDialog = page.getByRole("dialog", {
    name: "Cambios sin guardar",
  });
  await expect(
    discardDialog.getByText(
      "Si descartás, se pierde esta edición.",
    ),
  ).toBeVisible();
  await discardDialog
    .getByRole("button", { name: "Descartar cambios" })
    .click();

  await page.getByRole("link", { name: "Caja" }).click();
  await page.getByRole("button", { name: /Abrir caja/ }).click();
  await page.getByLabel("Cambio / fondo inicial").fill("50000");
  await page
    .getByRole("dialog", { name: "Abrir caja" })
    .getByRole("button", { name: "Abrir caja", exact: true })
    .click();

  await page.getByRole("link", { name: "Pedidos" }).click();
  await page.getByRole("button", { name: /F4 Envío/ }).click();
  const newOrder = page.getByRole("dialog", { name: "Nuevo envío" });
  await newOrder.getByRole("button", { name: "Agregar cliente", exact: true }).click();
  const search = newOrder.getByRole("combobox", { name: /Buscar cliente/ });

  await search.fill("Ana Selección QA");
  await expect(newOrder.getByRole("listbox")).toBeVisible();
  await search.press("Tab");
  await expect(newOrder.getByLabel("Teléfono *", { exact: true })).toHaveValue(
    "",
  );
  await search.focus();
  await expect(newOrder.getByRole("listbox")).toBeVisible();
  await newOrder.getByRole("option", { name: /Ana Selección QA/ }).click();
  await expect(
    newOrder.getByRole("combobox", { name: /Buscar cliente/ }),
  ).toHaveCount(0);
  await expect(newOrder.getByText("11 4444-1000", { exact: true })).toBeVisible();

  await newOrder.getByRole("button", { name: "Cambiar cliente" }).click();
  await search.fill("Mariana Selección QA");
  await expect(newOrder.getByLabel("Teléfono *", { exact: true })).toHaveValue(
    "",
  );
  await newOrder.getByRole("option", { name: /Mariana Selección QA/ }).click();
  await expect(newOrder).toBeVisible();
  await expect(newOrder.getByText("11 5555-2000", { exact: true })).toBeVisible();
  await expect(newOrder.getByRole("button", { name: /Mitre 200/ })).toHaveAttribute("aria-pressed", "true");
  await newOrder.getByRole("button", { name: "Crear pedido" }).click();
  await expect(page.getByTestId("modal-overlay").getByRole("tab", { name: /Mariana Selección QA, Envío/ })).toBeVisible();
  await page
    .getByRole("dialog", { name: /Pedido #\d+ · Envío/ })
    .getByRole("button", { name: "Cerrar" })
    .click();
  await page.getByRole("link", { name: "Clientes" }).click();
  await page
    .getByPlaceholder("Nombre, teléfono o dirección")
    .fill("Mariana Selección QA");
  await page
    .getByRole("button", { name: "Ver ficha de Mariana Selección QA" })
    .click();
  const advancedProfile = page.getByRole("dialog", {
    name: "Ficha · Mariana Selección QA",
  });
  await advancedProfile.getByRole("button", { name: "Nuevo pedido" }).click();
  const prefilledOrder = page.getByRole("dialog", { name: "Nuevo envío" });
  await prefilledOrder.getByRole("button", { name: "Cliente y envío", exact: true }).click();
  await expect(prefilledOrder.getByText("11 5555-2000", { exact: true })).toBeVisible();
  await expect(prefilledOrder.getByRole("button", { name: /Mitre 200/ })).toHaveAttribute("aria-pressed", "true");
});
