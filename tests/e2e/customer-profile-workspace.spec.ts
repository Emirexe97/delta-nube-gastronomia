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
  userData = await mkdtemp(join(tmpdir(), "gastronomy-customer-profile-"));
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
    !basename(absolute).startsWith("gastronomy-customer-profile-")
  ) {
    throw new Error("Unsafe disposable customer profile cleanup");
  }
  await rm(absolute, { recursive: true, force: true });
});

test("ficha: muestra direcciones, notas y deuda/historial paginado sin mutar datos al cerrar", async () => {
  const seeded = await page.evaluate(async () => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    const session = await api.openCashSession({ openingAmountMinor: 125_000 });
    const customer = await api.createCustomer({
      name: "Perfil QA Workspace",
      phone: "11 5558-4200",
      notes: "Entregar después de las 20 hs.\nTocar timbre: 4B.",
      addresses: [
        {
          label: "Casa",
          address: "Av. QA 1200, piso 4B",
          deliveryFeeMinor: 0,
          notes: "Portero eléctrico",
        },
        {
          label: "Trabajo",
          address: "Calle Test 1800",
          deliveryFeeMinor: 180_000,
          notes: "Recepción",
        },
      ],
    });

    const orders: Array<{
      id: string;
      number: number;
      totalMinor: number;
      method: "ACCOUNT" | "CASH";
    }> = [];
    for (let index = 0; index < 11; index += 1) {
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
      const method = index === 0 ? "ACCOUNT" : "CASH";
      await api.payOrder({
        orderId: order.id,
        payments: [{ methodCode: method, amountMinor: confirmed.totalMinor }],
      });
      await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
      orders.push({
        id: order.id,
        number: confirmed.number,
        totalMinor: confirmed.totalMinor,
        method,
      });
    }
    const active = await api.searchCustomersPage({
      query: customer.name,
      page: 1,
      pageSize: 10,
      status: "ACTIVE",
    });
    const customerDto = active.items.find((item) => item.id === customer.id);
    if (!customerDto)
      throw new Error(
        "No se encontró el cliente sintético en el perfil temporal",
      );
    const completeHistory = await api.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 50,
    });
    return {
      customerId: customer.id,
      name: customer.name,
      addresses: customer.addresses,
      notes: customer.notes,
      accountOrder: orders[0]!,
      cashOrder: orders[1]!,
      orders,
      historyOrderNumbers: completeHistory.history.items.map(
        (order) => order.number,
      ),
      debtMinor: customerDto.outstandingMinor,
      cashSessionId: session.id,
    };
  });

  expect(seeded.addresses).toHaveLength(2);
  expect(seeded.addresses.map((address) => address.deliveryFeeMinor)).toEqual([
    0, 180_000,
  ]);
  expect(seeded.debtMinor).toBe(seeded.accountOrder.totalMinor);

  const snapshot = async () =>
    page.evaluate(
      async ({ customerId, cashSessionId }) => {
        const api = window.gastronomy;
        const profile = await api.getCustomerProfile({
          customerId,
          page: 1,
          pageSize: 50,
        });
        const cash = await api.getCashSessionReport({ cashSessionId });
        return {
          customer: {
            id: profile.customer.id,
            name: profile.customer.name,
            notes: profile.customer.notes,
            addresses: profile.customer.addresses,
            outstandingMinor: profile.customer.outstandingMinor,
          },
          history: profile.history.items.map(
            ({ id, number, totalMinor, paymentStatus, operationalStatus }) => ({
              id,
              number,
              totalMinor,
              paymentStatus,
              operationalStatus,
            }),
          ),
          charges: profile.accountCharges.map(
            ({ orderId, orderNumber, outstandingMinor }) => ({
              orderId,
              orderNumber,
              outstandingMinor,
            }),
          ),
          cash,
        };
      },
      { customerId: seeded.customerId, cashSessionId: seeded.cashSessionId },
    );
  const before = await snapshot();

  await page.getByRole("link", { name: "Clientes", exact: true }).click();
  await page.getByLabel("Buscar clientes", { exact: true }).fill(seeded.name);
  await page
    .getByRole("button", { name: `Ver ficha de ${seeded.name}`, exact: true })
    .click();
  const profile = page.getByRole("dialog", { name: /^Ficha · / });
  await expect(profile).toBeVisible();
  await expect(
    profile.getByRole("heading", {
      name: "Direcciones de entrega",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    profile.getByText("Av. QA 1200, piso 4B", { exact: true }),
  ).toBeVisible();
  await expect(
    profile.getByText("Calle Test 1800", { exact: true }),
  ).toBeVisible();
  const addresses = profile.getByRole("region", {
    name: "Direcciones de entrega",
    exact: true,
  });
  const casa = addresses
    .locator("article")
    .filter({ hasText: "Av. QA 1200, piso 4B" });
  const trabajo = addresses
    .locator("article")
    .filter({ hasText: "Calle Test 1800" });
  await expect(casa).toContainText("$ 0");
  await expect(trabajo).toContainText("$ 1.800");
  const customerNote = profile.getByText("Entregar después de las 20 hs.", {
    exact: false,
  });
  await expect(customerNote).toBeVisible();
  expect(await customerNote.textContent()).toBe(
    "Entregar después de las 20 hs.\nTocar timbre: 4B.",
  );
  await expect(
    profile.getByRole("heading", { name: "Cuenta corriente", exact: true }),
  ).toBeVisible();
  await expect(profile.getByText(/Deuda pendiente:/)).toContainText(
    (seeded.debtMinor / 100).toLocaleString("es-AR"),
  );
  const accountCharge = profile
    .getByText(new RegExp(`Pedido #${seeded.accountOrder.number} ·`))
    .locator("..");
  await expect(accountCharge).toContainText(
    `$ ${(seeded.debtMinor / 100).toLocaleString("es-AR")}`,
  );

  const historyHeading = profile.getByRole("heading", {
    name: "Historial de pedidos",
    exact: true,
  });
  await expect(historyHeading).toBeVisible();
  const historyTable = profile.getByRole("table", {
    name: "Pedidos del cliente",
    exact: true,
  });
  await expect(historyTable.locator("tbody tr")).toHaveCount(10);
  await expect(historyTable).toContainText(`#${seeded.historyOrderNumbers[0]}`);
  await expect(historyTable).toContainText("Pagado");
  await profile.getByRole("button", { name: /Siguiente/ }).click();
  await expect(
    profile.getByText("Página 2 de 2", { exact: true }),
  ).toBeVisible();
  await expect(historyTable.locator("tbody tr")).toHaveCount(1);
  await expect(historyTable).toContainText(
    `#${seeded.historyOrderNumbers[10]}`,
  );
  await expect(historyTable).toContainText("Pagado");

  await profile
    .getByRole("button", { name: "Cerrar", exact: true })
    .last()
    .click();
  await expect(profile).toBeHidden();
  expect(await snapshot()).toEqual(before);
  const allOrdersAfter = await page.evaluate(
    async (customerId) =>
      (
        await window.gastronomy.getCustomerProfile({
          customerId,
          page: 1,
          pageSize: 50,
        })
      ).history.items.map(
        ({ id, number, totalMinor, paymentStatus, operationalStatus }) => ({
          id,
          number,
          totalMinor,
          paymentStatus,
          operationalStatus,
        }),
      ),
    seeded.customerId,
  );
  expect(allOrdersAfter).toHaveLength(11);
  expect(allOrdersAfter.map((order) => order.id).sort()).toEqual(
    seeded.orders.map((order) => order.id).sort(),
  );
});
