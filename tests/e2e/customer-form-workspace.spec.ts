import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  relative,
  resolve,
  sep,
  join,
} from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

let app: ElectronApplication;
let page: Page;
let userData = "";

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-customer-form-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  const actualUserData = await app.evaluate(({ app: electronApp }) =>
    electronApp.getPath("userData"),
  );
  if (resolve(actualUserData) !== resolve(userData)) {
    throw new Error(
      `Electron userData fuera del perfil desechable: ${actualUserData}`,
    );
  }
  await page.getByRole("link", { name: "Clientes", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Directorio de clientes" }),
  ).toBeVisible();
});

test.afterEach(async () => {
  await app?.close();
  const absolute = resolve(userData);
  const underTemp = relative(resolve(tmpdir()), absolute);
  if (
    !underTemp ||
    underTemp === ".." ||
    underTemp.startsWith(`..${sep}`) ||
    isAbsolute(underTemp) ||
    dirname(absolute) !== resolve(tmpdir()) ||
    !basename(absolute).startsWith("gastronomy-customer-form-")
  )
    throw new Error("Unsafe disposable customer form profile cleanup");
  await rm(absolute, { recursive: true, force: true });
});

async function readCustomer(name: string) {
  return page.evaluate(async (query) => {
    const result = await window.gastronomy.searchCustomersPage({
      query,
      page: 1,
      pageSize: 10,
      status: "ACTIVE",
    });
    const customer = result.items.find((item) => item.name === query);
    if (!customer) throw new Error(`No se encontró el cliente ${query}`);
    return window.gastronomy.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 10,
    });
  }, name);
}

test("alta y edición: persiste domicilios, principal, tarifas, referencias y notas", async () => {
  const name = `Formulario QA ${Date.now()}`;
  const phone = "11 5555-9031";
  const before = await page.evaluate(async () => {
    const bootstrap = await window.gastronomy.bootstrap();
    return {
      orderIds: bootstrap.orders.map((order) => order.id),
      cashId: bootstrap.cashSession?.id ?? null,
    };
  });

  await page
    .getByRole("button", { name: "Nuevo cliente", exact: true })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Nuevo cliente" });
  await dialog.getByRole("textbox", { name: "Nombre" }).fill(name);
  await dialog.getByRole("textbox", { name: "Teléfono" }).fill(phone);
  await dialog
    .getByRole("textbox", { name: "Notas del cliente" })
    .fill("Entregar después de las 19:00\nTocar timbre dos veces");
  await dialog
    .getByRole("textbox", { name: "Etiqueta", exact: true })
    .nth(0)
    .fill("Casa");
  await dialog
    .getByRole("textbox", { name: "Dirección" })
    .nth(0)
    .fill("Av. QA 100");
  await dialog
    .getByRole("textbox", { name: "Referencia", exact: true })
    .nth(0)
    .fill("Portón negro");
  await dialog
    .getByRole("textbox", { name: "Valor del envío" })
    .nth(0)
    .fill("0");
  await dialog.getByRole("button", { name: "Agregar dirección" }).click();
  await dialog
    .getByRole("textbox", { name: "Etiqueta", exact: true })
    .nth(1)
    .fill("Trabajo");
  await dialog
    .getByRole("textbox", { name: "Dirección" })
    .nth(1)
    .fill("Calle QA 1800");
  await dialog
    .getByRole("textbox", { name: "Referencia", exact: true })
    .nth(1)
    .fill("Oficina, 4° piso");
  await dialog
    .getByRole("textbox", { name: "Valor del envío" })
    .nth(1)
    .fill("1800");
  await dialog.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(dialog).toBeHidden();

  let profile = await readCustomer(name);
  const createdAddressIds = Object.fromEntries(
    profile.customer.addresses.map((address) => [address.label, address.id]),
  );
  expect(profile.customer.phone).toBe(phone);
  expect(profile.customer.notes).toBe(
    "Entregar después de las 19:00\nTocar timbre dos veces",
  );
  expect(
    profile.customer.addresses.map((address) => ({
      label: address.label,
      address: address.address,
      notes: address.notes,
      fee: address.deliveryFeeMinor,
    })),
  ).toEqual([
    { label: "Casa", address: "Av. QA 100", notes: "Portón negro", fee: 0 },
    {
      label: "Trabajo",
      address: "Calle QA 1800",
      notes: "Oficina, 4° piso",
      fee: 180000,
    },
  ]);

  await page
    .getByRole("button", { name: `Editar ${name}`, exact: true })
    .click();
  const edit = page.getByRole("dialog", { name: `Editar · ${name}` });
  await edit
    .getByRole("button", { name: "Hacer principal Trabajo", exact: true })
    .click();
  await edit
    .getByRole("textbox", { name: "Notas del cliente" })
    .fill("Nota editada\nConservar en frío");
  await edit
    .getByRole("textbox", { name: "Valor del envío" })
    .nth(0)
    .fill("1.950,25");
  await edit
    .getByRole("textbox", { name: "Referencia", exact: true })
    .nth(0)
    .fill("Oficina editada");
  await edit.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(edit).toBeHidden();

  profile = await readCustomer(name);
  expect(profile.customer.notes).toBe("Nota editada\nConservar en frío");
  expect(
    profile.customer.addresses.map((address) => ({
      label: address.label,
      address: address.address,
      notes: address.notes,
      fee: address.deliveryFeeMinor,
    })),
  ).toEqual([
    {
      label: "Trabajo",
      address: "Calle QA 1800",
      notes: "Oficina editada",
      fee: 195025,
    },
    { label: "Casa", address: "Av. QA 100", notes: "Portón negro", fee: 0 },
  ]);
  const workAddress = profile.customer.addresses.find(
    (address) => address.label === "Trabajo",
  );
  const homeAddress = profile.customer.addresses.find(
    (address) => address.label === "Casa",
  );
  expect(workAddress?.id).toBe(createdAddressIds.Trabajo);
  expect(homeAddress?.id).toBe(createdAddressIds.Casa);

  // Reopen the saved editor to verify persisted values after remount.
  await page
    .getByRole("button", { name: `Editar ${name}`, exact: true })
    .click();
  const reopened = page.getByRole("dialog", { name: `Editar · ${name}` });
  await expect(
    reopened.getByRole("textbox", { name: "Notas del cliente" }),
  ).toHaveValue("Nota editada\nConservar en frío");
  await expect(
    reopened.getByRole("textbox", { name: "Etiqueta", exact: true }).nth(0),
  ).toHaveValue("Trabajo");
  await expect(
    reopened.getByRole("textbox", { name: "Dirección" }).nth(0),
  ).toHaveValue("Calle QA 1800");
  await expect(
    reopened.getByRole("textbox", { name: "Referencia", exact: true }).nth(0),
  ).toHaveValue("Oficina editada");
  await expect(
    reopened.getByRole("textbox", { name: "Valor del envío" }).nth(0),
  ).toHaveValue("1.950,25");
  await expect(
    page
      .getByRole("article", { name: "Trabajo", exact: true })
      .locator(".cfe-principal"),
  ).toContainText("Principal");

  // A second draft on the same customer must be fully discarded.
  await reopened
    .getByRole("button", { name: "Hacer principal Casa", exact: true })
    .click();
  await reopened
    .getByRole("textbox", { name: "Notas del cliente" })
    .fill("Borrador no persistido");
  await reopened
    .getByRole("textbox", { name: "Referencia", exact: true })
    .nth(0)
    .fill("Referencia temporal");
  await reopened
    .getByRole("textbox", { name: "Valor del envío" })
    .nth(0)
    .fill("2.100");
  await reopened.getByRole("button", { name: "Cancelar", exact: true }).click();
  const discardReopened = page.getByRole("dialog", {
    name: "Cambios sin guardar",
  });
  await discardReopened
    .getByRole("button", { name: "Seguir editando", exact: true })
    .click();
  await expect(reopened).toBeVisible();
  await reopened.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Cambios sin guardar" })
    .getByRole("button", { name: "Descartar cambios" })
    .click();
  await expect(reopened).toBeHidden();
  const afterDiscard = await readCustomer(name);
  expect(afterDiscard.customer).toEqual(profile.customer);

  const after = await page.evaluate(async () => {
    const bootstrap = await window.gastronomy.bootstrap();
    return {
      orderIds: bootstrap.orders.map((order) => order.id),
      cashId: bootstrap.cashSession?.id ?? null,
    };
  });
  expect(after).toEqual(before);
});

test("cancelar descarta edición y alta sin crear registros", async () => {
  const name = `Formulario Cancel QA ${Date.now()}`;
  const baseline = await page.evaluate(() =>
    window.gastronomy.searchCustomersPage({
      query: "",
      page: 1,
      pageSize: 100,
      status: "ACTIVE",
    }),
  );

  await page
    .getByRole("button", { name: "Nuevo cliente", exact: true })
    .first()
    .click();
  const create = page.getByRole("dialog", { name: "Nuevo cliente" });
  await create.getByRole("textbox", { name: "Nombre" }).fill(name);
  await create.getByRole("textbox", { name: "Teléfono" }).fill("11 5555-9032");
  await create
    .getByRole("textbox", { name: "Dirección" })
    .fill("Calle cancelada 1");
  await create.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Cambios sin guardar" })
    .getByRole("button", { name: "Descartar cambios" })
    .click();
  await expect(create).toBeHidden();
  const afterCreateCancel = await page.evaluate(() =>
    window.gastronomy.searchCustomersPage({
      query: "",
      page: 1,
      pageSize: 100,
      status: "ACTIVE",
    }),
  );
  expect(afterCreateCancel).toEqual(baseline);

  const savedName = `Formulario Persistido QA ${Date.now()}`;
  await page
    .getByRole("button", { name: "Nuevo cliente", exact: true })
    .first()
    .click();
  const save = page.getByRole("dialog", { name: "Nuevo cliente" });
  await save.getByRole("textbox", { name: "Nombre" }).fill(savedName);
  await save.getByRole("textbox", { name: "Teléfono" }).fill("11 5555-9033");
  await save
    .getByRole("textbox", { name: "Dirección" })
    .fill("Calle persistida 2");
  await save.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(save).toBeHidden();
  const persistedBefore = await readCustomer(savedName);
  await page
    .getByRole("button", { name: `Editar ${savedName}`, exact: true })
    .click();
  const edit = page.getByRole("dialog", { name: `Editar · ${savedName}` });
  await edit
    .getByRole("textbox", { name: "Nombre" })
    .fill("No debería guardarse");
  await edit
    .getByRole("textbox", { name: "Notas del cliente" })
    .fill("Borrador descartado");
  await edit.getByRole("textbox", { name: "Valor del envío" }).fill("18,50");
  await edit.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Cambios sin guardar" })
    .getByRole("button", { name: "Descartar cambios" })
    .click();
  await expect(edit).toBeHidden();
  const persistedAfter = await readCustomer(savedName);
  expect(persistedAfter.customer).toEqual(persistedBefore.customer);
});
