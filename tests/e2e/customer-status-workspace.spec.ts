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

const ADMIN_PIN = "748259";
let app: ElectronApplication;
let page: Page;
let userData = "";

test.beforeEach(async () => {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-customer-status-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  const actual = await app.evaluate(({ app: electronApp }) =>
    electronApp.getPath("userData"),
  );
  if (resolve(actual) !== resolve(userData))
    throw new Error(`Electron userData fuera del perfil desechable: ${actual}`);
  await page.getByRole("link", { name: "Clientes", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "Directorio de clientes" }),
  ).toBeVisible();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  const absolute = resolve(userData);
  const underTemp = relative(resolve(tmpdir()), absolute);
  if (
    !underTemp ||
    underTemp === ".." ||
    underTemp.startsWith(`..${sep}`) ||
    isAbsolute(underTemp) ||
    dirname(absolute) !== resolve(tmpdir()) ||
    !basename(absolute).startsWith("gastronomy-customer-status-")
  )
    throw new Error("Unsafe disposable customer status profile cleanup");
  await rm(absolute, { recursive: true, force: true });
});

type Seed = {
  id: string;
  name: string;
  phone: string;
  orderId: string;
  orderNumber: number;
  debtMinor: number;
};

async function seedCustomer(
  paymentMethodCode: "CASH" | "ACCOUNT" = "CASH",
): Promise<Seed> {
  return page.evaluate(async (paymentMethodCode) => {
    const api = window.gastronomy;
    const bootstrap = await api.bootstrap();
    await api.openCashSession({ openingAmountMinor: 125_000 });
    const stamp = Date.now();
    const customer = await api.createCustomer({
      name: `QA Estado ${stamp}`,
      phone: `11 5555-${String(stamp).slice(-4)}`,
      notes: "Cliente sintético para validar cambio de estado.",
      addresses: [{ label: "Casa", address: "Calle de prueba 120" }],
    });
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
      payments: [
        { methodCode: paymentMethodCode, amountMinor: confirmed.totalMinor },
      ],
    });
    await api.updateOrderStatus({ orderId: order.id, status: "DELIVERED" });
    const profile = await api.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 50,
    });
    const debtMinor =
      paymentMethodCode === "ACCOUNT" ? confirmed.totalMinor : 0;
    if (
      !profile.history.items.length ||
      profile.customer.outstandingMinor !== debtMinor
    )
      throw new Error(
        "La ficha sintética debe tener historial real y el saldo esperado",
      );
    return {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      orderId: order.id,
      orderNumber: confirmed.number,
      debtMinor,
    };
  }, paymentMethodCode);
}

async function snapshot(seed: Seed) {
  return page.evaluate(
    async ({ customerId }) => {
      const api = window.gastronomy;
      const [profile, bootstrap, audit] = await Promise.all([
        api.getCustomerProfile({ customerId, page: 1, pageSize: 50 }),
        api.bootstrap(),
        api.getAuditLog({ limit: 200 }),
      ]);
      return {
        customer: profile.customer,
        history: profile.history.items,
        accountCharges: profile.accountCharges,
        orders: bootstrap.orders,
        audit,
      };
    },
    { customerId: seed.id },
  );
}

async function openProfile(seed: Seed) {
  await page.getByLabel("Buscar clientes", { exact: true }).fill(seed.name);
  await page
    .getByRole("button", { name: `Ver ficha de ${seed.name}`, exact: true })
    .click();
  const profile = page.getByRole("dialog", {
    name: `Ficha · ${seed.name}`,
    exact: true,
  });
  await expect(profile).toBeVisible();
  await expect(profile).toContainText(seed.name);
  await expect(profile).toContainText(seed.phone);
  return profile;
}

async function openStatusChange(seed: Seed, action: "Archivar" | "Reactivar") {
  const profile = await openProfile(seed);
  return {
    profile,
    dialog: await openStatusChangeFromProfile(profile, action),
  };
}

async function openStatusChangeFromProfile(
  profile: ReturnType<typeof page.getByRole>,
  action: "Archivar" | "Reactivar",
) {
  const title =
    action === "Archivar" ? "Archivar cliente" : "Reactivar cliente";
  await profile.getByRole("button", { name: action, exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: title,
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("region", { name: "Cambio de estado", exact: true }),
  ).toBeVisible();
  return dialog;
}

async function fillReadyForm(
  dialog: ReturnType<typeof page.getByRole>,
  reason = "Pedido por el cliente para ordenar su ficha",
) {
  await dialog.getByLabel("Motivo", { exact: true }).fill(reason);
  await dialog
    .getByLabel("PIN de autorización", { exact: true })
    .fill(ADMIN_PIN);
  await expect(
    dialog.getByRole("button", {
      name: /^(Archivar|Reactivar) cliente$/,
      exact: true,
    }),
  ).toBeEnabled();
}

test("archivar requiere motivo y PIN, cancelar/Escape no mutan y conserva historial y auditoría hasta confirmar", async () => {
  const seeded = await seedCustomer();
  const before = await snapshot(seeded);
  const { profile, dialog } = await openStatusChange(seeded, "Archivar");
  await expect(
    dialog.getByRole("heading", { name: "Archivar cliente", exact: true }),
  ).toBeVisible();
  await expect(dialog).toContainText(seeded.name);
  await expect(dialog).toContainText(seeded.phone);
  await expect(dialog.getByText("Activa", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("region", { name: "Cambio de estado", exact: true }),
  ).toHaveText(/Activa[\s\S]*Archivada/);
  const confirm = dialog.getByRole("button", {
    name: "Archivar cliente",
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await dialog
    .getByLabel("Motivo", { exact: true })
    .fill("Solicitud confirmada por el cliente");
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel("Motivo", { exact: true }).fill("");
  await dialog.getByLabel("Motivo", { exact: true }).fill("abc");
  await dialog
    .getByLabel("PIN de autorización", { exact: true })
    .fill(ADMIN_PIN);
  await expect(confirm).toBeDisabled();
  await dialog
    .getByLabel("Motivo", { exact: true })
    .fill("Solicitud confirmada por el cliente");
  await expect(confirm).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await snapshot(seeded)).toEqual(before);

  const reopenedDialog = await openStatusChangeFromProfile(profile, "Archivar");
  await expect(
    reopenedDialog.getByLabel("Motivo", { exact: true }),
  ).toHaveValue("");
  await expect(
    reopenedDialog.getByLabel("PIN de autorización", { exact: true }),
  ).toHaveValue("");
  await reopenedDialog
    .getByRole("button", { name: "Cancelar", exact: true })
    .click();
  await expect(reopenedDialog).toBeHidden();
  expect(await snapshot(seeded)).toEqual(before);

  const reopened = await openStatusChangeFromProfile(profile, "Archivar");
  await fillReadyForm(reopened);
  await reopened
    .getByLabel("PIN de autorización", { exact: true })
    .press("Escape");
  await expect(reopened).toBeHidden();
  expect(await snapshot(seeded)).toEqual(before);

  const retry = await openStatusChangeFromProfile(profile, "Archivar");
  await fillReadyForm(retry);
  await retry.getByLabel("PIN de autorización", { exact: true }).fill("0000");
  await retry
    .getByRole("button", { name: "Archivar cliente", exact: true })
    .click();
  await expect(retry.getByRole("alert")).toContainText(/PIN|autoriz/i);
  expect(await snapshot(seeded)).toEqual(before);

  await retry
    .getByLabel("PIN de autorización", { exact: true })
    .fill(ADMIN_PIN);
  await retry
    .getByRole("button", { name: "Archivar cliente", exact: true })
    .click();
  await expect(retry).toBeHidden();
  const after = await snapshot(seeded);
  expect(after.customer).toMatchObject({
    id: seeded.id,
    name: seeded.name,
    phone: seeded.phone,
    active: false,
  });
  expect(after.history).toEqual(before.history);
  expect(after.history).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: seeded.orderId,
        number: seeded.orderNumber,
      }),
    ]),
  );
  expect(after.customer.outstandingMinor).toBe(0);
  expect(after.accountCharges).toEqual(before.accountCharges);
  expect(after.orders).toEqual(before.orders);
  expect(after.audit).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        action: "CUSTOMER_ARCHIVED",
        entityId: seeded.id,
        reason: "Pedido por el cliente para ordenar su ficha",
        authorizerName: expect.any(String),
      }),
    ]),
  );

  await profile
    .getByRole("button", { name: "Cerrar", exact: true })
    .last()
    .click();
  const directory = page.getByRole("region", {
    name: "Directorio de clientes",
  });
  await page.getByRole("button", { name: "Archivados", exact: true }).click();
  await expect(
    directory.getByRole("heading", {
      name: "Directorio de archivados",
      exact: true,
    }),
  ).toBeVisible();
  await expect(directory).toContainText(seeded.name);
  await expect(directory).toContainText(seeded.phone);
  await page.getByLabel("Buscar clientes", { exact: true }).fill(seeded.name);
  await expect(
    page.getByRole("button", {
      name: `Ver ficha de ${seeded.name}`,
      exact: true,
    }),
  ).toBeVisible();
});

test("reactivar cliente archivado conserva su historial y actualiza los filtros", async () => {
  const seeded = await seedCustomer();
  await page.evaluate(
    async ({ customerId }) => {
      await window.gastronomy.setCustomerActive({
        customerId,
        active: false,
        reason: "Archivo inicial del fixture de prueba",
        authorizerPin: "748259",
      });
    },
    { customerId: seeded.id },
  );
  await page.getByRole("button", { name: "Archivados", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Directorio de clientes" })
      .getByRole("heading", { name: "Directorio de archivados", exact: true }),
  ).toBeVisible();
  const before = await snapshot(seeded);
  const { profile, dialog } = await openStatusChange(seeded, "Reactivar");
  await expect(
    dialog.getByRole("heading", { name: "Reactivar cliente", exact: true }),
  ).toBeVisible();
  await expect(dialog).toContainText(seeded.name);
  await expect(dialog).toContainText(seeded.phone);
  await expect(dialog.getByText("Archivada", { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole("region", { name: "Cambio de estado", exact: true }),
  ).toHaveText(/Archivada[\s\S]*Activa/);
  await expect(
    dialog.getByRole("button", { name: "Reactivar cliente", exact: true }),
  ).toBeDisabled();
  await dialog
    .getByLabel("Motivo", { exact: true })
    .fill("El comercio confirma la reactivación del cliente");
  await expect(
    dialog.getByRole("button", { name: "Reactivar cliente", exact: true }),
  ).toBeDisabled();
  await fillReadyForm(
    dialog,
    "El comercio confirma la reactivación del cliente",
  );
  await dialog
    .getByRole("button", { name: "Reactivar cliente", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  const after = await snapshot(seeded);
  expect(after.customer).toMatchObject({
    id: seeded.id,
    name: seeded.name,
    phone: seeded.phone,
    active: true,
  });
  expect(after.history).toEqual(before.history);
  expect(after.history).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: seeded.orderId,
        number: seeded.orderNumber,
      }),
    ]),
  );
  expect(after.customer.outstandingMinor).toBe(0);
  expect(after.accountCharges).toEqual(before.accountCharges);
  expect(after.orders).toEqual(before.orders);
  const archivedCountBefore = before.audit.filter(
    (event) =>
      event.action === "CUSTOMER_ARCHIVED" && event.entityId === seeded.id,
  ).length;
  const archivedCountAfter = after.audit.filter(
    (event) =>
      event.action === "CUSTOMER_ARCHIVED" && event.entityId === seeded.id,
  ).length;
  expect(archivedCountAfter).toBe(archivedCountBefore);
  await profile
    .getByRole("button", { name: "Cerrar", exact: true })
    .last()
    .click();
  await page.getByRole("button", { name: "Activos", exact: true }).click();
  const directory = page.getByRole("region", {
    name: "Directorio de clientes",
  });
  await expect(directory).toContainText(seeded.name);
  await page.getByLabel("Buscar clientes", { exact: true }).fill(seeded.name);
  await expect(
    page.getByRole("button", {
      name: `Ver ficha de ${seeded.name}`,
      exact: true,
    }),
  ).toBeVisible();
});

test("rechaza archivar un cliente con deuda y no cambia ficha ni auditoría", async () => {
  const seeded = await seedCustomer("ACCOUNT");
  expect(seeded.debtMinor).toBeGreaterThan(0);
  const before = await snapshot(seeded);
  const { dialog } = await openStatusChange(seeded, "Archivar");
  await fillReadyForm(dialog);
  await dialog
    .getByRole("button", { name: "Archivar cliente", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText(/deuda|saldo|cuenta/i);
  expect(await snapshot(seeded)).toEqual(before);
});
