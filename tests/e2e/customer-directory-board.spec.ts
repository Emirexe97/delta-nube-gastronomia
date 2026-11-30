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
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

let app: ElectronApplication;
let page: Page;
let userData = "";

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-customer-board-"));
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
    !basename(absolute).startsWith("gastronomy-customer-board-")
  ) {
    throw new Error("Unsafe disposable customer board profile cleanup");
  }
  await rm(absolute, { recursive: true, force: true });
});

test("directorio: pagina 25 clientes, filtra sin alterar indicadores globales y cancela sin mutar", async () => {
  const originalCustomers = await page.evaluate(async () => {
    const api = window.gastronomy;
    for (let index = 0; index < 25; index += 1) {
      const suffix = String(index).padStart(2, "0");
      await api.createCustomer({
        name: `Directorio QA ${suffix}`,
        phone: `11 5551-22${suffix}`,
        addresses:
          index === 24
            ? [
                {
                  label: "Casa",
                  address: "Calle Paginar 124",
                  deliveryFeeMinor: 70000,
                },
              ]
            : [],
      });
    }
    return api.searchCustomersPage({
      query: "",
      page: 1,
      pageSize: 100,
      status: "ACTIVE",
    });
  });

  await page.getByRole("link", { name: "Clientes", exact: true }).click();
  const board = page.getByRole("region", { name: "Directorio de clientes" });
  const rows = board.locator(".cl-row");
  const summary = page.getByRole("region", { name: "Resumen de clientes" });
  const figure = (label: string) =>
    summary.locator(".cl-figure").filter({ hasText: label }).locator("strong");

  await expect(rows).toHaveCount(24);
  await expect(figure("Clientes activos")).toHaveText("25");
  await expect(figure("Con dirección · página")).toHaveText("0");

  const pagination = page.getByRole("navigation", {
    name: "Paginación de clientes",
    exact: true,
  });
  await pagination.getByRole("button", { name: "Siguiente" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Directorio QA 24");
  await expect(figure("Clientes activos")).toHaveText("25");
  await expect(figure("Con dirección · página")).toHaveText("1");

  const search = page.getByRole("textbox", { name: "Buscar clientes" });
  await search.fill("Calle Paginar");
  await expect(figure("Coincidencias")).toHaveText("1");
  await expect(rows).toContainText("Envío:");
  await expect(figure("Con dirección · página")).toHaveText("1");

  await search.fill("sin-coincidencias-directorio-qa");
  await expect(
    page.getByText("No encontramos ese cliente", { exact: true }),
  ).toBeVisible();
  await expect(figure("Coincidencias")).toHaveText("0");
  await expect(figure("Con dirección · página")).toHaveText("0");

  await page.getByRole("button", { name: "Crearlo ahora" }).click();
  const dialog = page.getByRole("dialog", { name: "Nuevo cliente" });
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  const discard = page.getByRole("dialog", { name: "Cambios sin guardar" });
  if (await discard.isVisible()) {
    await discard.getByRole("button", { name: "Descartar cambios" }).click();
  }
  await expect(dialog).toBeHidden();

  const afterCancel = await page.evaluate(async () =>
    window.gastronomy.searchCustomersPage({
      query: "",
      page: 1,
      pageSize: 100,
      status: "ACTIVE",
    }),
  );
  expect(afterCancel).toEqual(originalCustomers);
  expect(afterCancel.total).toBe(25);
  expect(afterCancel.items).toHaveLength(25);
});

test("directorio: separa pagos imputados de deuda y conserva saldos al alternar estados y cancelar ficha", async () => {
  const actualUserData = await app.evaluate(({ app: electronApp }) =>
    electronApp.getPath("userData"),
  );
  expect(resolve(actualUserData)).toBe(resolve(userData));

  const seeded = await page.evaluate(async () => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    await api.openCashSession({ openingAmountMinor: 0 });
    const lucia = await api.createCustomer({
      name: "Lucía Fernández",
      phone: "11 5550-1100",
      addresses: [
        { label: "Casa", address: "Av. Santa Fe 1842", deliveryFeeMinor: 0 },
      ],
    });
    const martin = await api.createCustomer({
      name: "Martín Pereyra",
      phone: "11 5550-1101",
      addresses: [
        { label: "Casa", address: "Tucumán 742", deliveryFeeMinor: 0 },
      ],
    });
    const archiveSentinel = await api.createCustomer({
      name: "Archivo Directorio QA",
      phone: "11 5550-1199",
    });
    await api.setCustomerActive({
      customerId: archiveSentinel.id,
      active: false,
      reason: "Fixture aislado para filtro de archivados",
      authorizerPin: "748259",
    });

    const seedOrder = async (
      customer: typeof lucia,
      method: "CASH" | "ACCOUNT",
    ) => {
      const order = await api.createOrder({
        type: "TAKEAWAY",
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
      });
      await api.addOrderItem({
        orderId: order.id,
        productId: bootstrap.products[0]!.id,
      });
      const confirmed = await api.confirmOrder({ orderId: order.id });
      await api.payOrder({
        orderId: order.id,
        payments: [{ methodCode: method, amountMinor: confirmed.totalMinor }],
      });
      await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
      return confirmed.totalMinor;
    };

    const paidOrderMinor = await seedOrder(lucia, "CASH");
    const accountOrderMinor = await seedOrder(martin, "ACCOUNT");
    const active = await api.searchCustomersPage({
      query: "",
      page: 1,
      pageSize: 100,
      status: "ACTIVE",
    });
    const luciaDto = active.items.find((customer) => customer.id === lucia.id);
    const martinDto = active.items.find(
      (customer) => customer.id === martin.id,
    );
    if (!luciaDto || !martinDto)
      throw new Error(
        "No se encontraron los clientes fixture en la agenda activa",
      );
    return {
      lucia: {
        id: lucia.id,
        name: lucia.name,
        paidMinor: luciaDto.totalPaidMinor ?? 0,
        debtMinor: luciaDto.outstandingMinor ?? 0,
      },
      martin: {
        id: martin.id,
        name: martin.name,
        paidMinor: martinDto.totalPaidMinor ?? 0,
        debtMinor: martinDto.outstandingMinor ?? 0,
      },
      archiveSentinel: { id: archiveSentinel.id, name: archiveSentinel.name },
      paidOrderMinor,
      accountOrderMinor,
    };
  });

  expect(seeded.lucia.paidMinor).toBe(seeded.paidOrderMinor);
  expect(seeded.lucia.debtMinor).toBe(0);
  expect(seeded.martin.paidMinor).toBe(seeded.accountOrderMinor);
  expect(seeded.martin.debtMinor).toBe(seeded.accountOrderMinor);

  await page.getByRole("link", { name: "Clientes", exact: true }).click();
  const rowFor = (name: string) =>
    page.locator("tr.cl-row").filter({ hasText: name }).first();
  const readCellAmount = async (name: string, cellIndex: number) => {
    const text = (
      await rowFor(name).locator("td").nth(cellIndex).innerText()
    ).trim();
    return text.replace(/[^0-9]/g, "");
  };
  const displayedUnits = (minor: number) => String(minor / 100);

  await expect(rowFor(seeded.lucia.name)).toBeVisible();
  await expect(rowFor(seeded.martin.name)).toBeVisible();
  await expect
    .poll(() => readCellAmount(seeded.lucia.name, 3))
    .toBe(displayedUnits(seeded.lucia.paidMinor));
  await expect(rowFor(seeded.lucia.name).locator("td").nth(4)).toHaveText(
    "Sin deuda",
  );
  await expect
    .poll(() => readCellAmount(seeded.martin.name, 3))
    .toBe(displayedUnits(seeded.martin.paidMinor));
  await expect
    .poll(() => readCellAmount(seeded.martin.name, 4))
    .toBe(displayedUnits(seeded.martin.debtMinor));

  const beforeCancel = await page.evaluate(
    async (ids) => {
      const result = await window.gastronomy.searchCustomersPage({
        query: "",
        page: 1,
        pageSize: 100,
        status: "ACTIVE",
      });
      return result.items
        .filter((customer) => ids.includes(customer.id))
        .map(({ id, totalPaidMinor, outstandingMinor }) => ({
          id,
          totalPaidMinor,
          outstandingMinor,
        }));
    },
    [seeded.lucia.id, seeded.martin.id],
  );

  // A debt-free archived fixture lets us switch status without altering either balance sample.
  await page.getByRole("button", { name: "Archivados", exact: true }).click();
  await expect(rowFor(seeded.archiveSentinel.name)).toBeVisible();
  await expect(rowFor(seeded.lucia.name)).toHaveCount(0);

  await page.getByRole("button", { name: "Activos", exact: true }).click();
  await expect(rowFor(seeded.lucia.name)).toBeVisible();
  await expect(rowFor(seeded.martin.name)).toBeVisible();
  await page
    .getByRole("button", { name: `Editar ${seeded.martin.name}`, exact: true })
    .click();
  const editDialog = page.getByRole("dialog", {
    name: `Editar · ${seeded.martin.name}`,
  });
  await editDialog
    .getByRole("textbox", { name: "Nombre" })
    .fill("Martín Pereyra Modificado");
  await editDialog
    .getByRole("button", { name: "Cancelar", exact: true })
    .click();
  const discard = page.getByRole("dialog", { name: "Cambios sin guardar" });
  if (await discard.isVisible())
    await discard.getByRole("button", { name: "Descartar cambios" }).click();
  await expect(editDialog).toBeHidden();

  const afterCancel = await page.evaluate(
    async (ids) => {
      const result = await window.gastronomy.searchCustomersPage({
        query: "",
        page: 1,
        pageSize: 100,
        status: "ACTIVE",
      });
      return result.items
        .filter((customer) => ids.includes(customer.id))
        .map(({ id, totalPaidMinor, outstandingMinor }) => ({
          id,
          totalPaidMinor,
          outstandingMinor,
        }));
    },
    [seeded.lucia.id, seeded.martin.id],
  );
  expect(afterCancel).toEqual(beforeCancel);
  expect(
    afterCancel.find((customer) => customer.id === seeded.martin.id)
      ?.totalPaidMinor,
  ).toBe(seeded.martin.paidMinor);
  expect(
    afterCancel.find((customer) => customer.id === seeded.martin.id)
      ?.outstandingMinor,
  ).toBe(seeded.martin.debtMinor);
  const luciaAfter = await page.evaluate(async (id) => {
    const result = await window.gastronomy.searchCustomersPage({
      query: "",
      page: 1,
      pageSize: 100,
      status: "ACTIVE",
    });
    const customer = result.items.find((candidate) => candidate.id === id);
    return {
      totalPaidMinor: customer?.totalPaidMinor ?? 0,
      outstandingMinor: customer?.outstandingMinor ?? 0,
    };
  }, seeded.lucia.id);
  expect(luciaAfter).toEqual({
    totalPaidMinor: seeded.lucia.paidMinor,
    outstandingMinor: 0,
  });
});
