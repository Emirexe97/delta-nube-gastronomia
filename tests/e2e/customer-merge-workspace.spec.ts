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
  userData = await mkdtemp(join(tmpdir(), "gastronomy-customer-merge-"));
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
  await app?.close();
  const absolute = resolve(userData);
  const underTemp = relative(resolve(tmpdir()), absolute);
  if (
    !underTemp ||
    underTemp === ".." ||
    underTemp.startsWith(`..${sep}`) ||
    isAbsolute(underTemp) ||
    dirname(absolute) !== resolve(tmpdir()) ||
    !basename(absolute).startsWith("gastronomy-customer-merge-")
  )
    throw new Error("Unsafe disposable customer merge profile cleanup");
  await rm(absolute, { recursive: true, force: true });
});

type Seed = {
  source: { id: string; name: string };
  target: { id: string; name: string };
  orders: unknown;
  cash: unknown;
  audit: unknown;
};

async function seed(): Promise<Seed> {
  return page.evaluate(async () => {
    const api = window.gastronomy;
    const stamp = Date.now();
    const source = await api.createCustomer({
      name: `QA Origen ${stamp}`,
      phone: "11 5555-7101",
      notes: "Notas de origen",
      addresses: [
        {
          label: "Casa",
          address: "Av. Origen 10",
          deliveryFeeMinor: 0,
          notes: "Portón",
        },
      ],
    });
    const target = await api.createCustomer({
      name: `QA Receptora ${stamp}`,
      phone: "11 5555-7102",
      notes: "Notas receptoras",
      addresses: [
        {
          label: "Trabajo",
          address: "Calle Receptora 20",
          deliveryFeeMinor: 2500,
          notes: "Recepción",
        },
      ],
    });
    const before = await api.bootstrap();
    const audit = await api.getAuditLog({ limit: 200 });
    return {
      source: { id: source.id, name: source.name },
      target: { id: target.id, name: target.name },
      orders: before.orders,
      cash: before.cashSession,
      audit,
    };
  });
}

async function openMerge(sourceName: string) {
  await page.getByLabel("Buscar clientes", { exact: true }).fill(sourceName);
  await page
    .getByRole("button", { name: `Ver ficha de ${sourceName}`, exact: true })
    .click();
  const profile = page.getByRole("dialog", {
    name: `Ficha · ${sourceName}`,
    exact: true,
  });
  await profile
    .getByRole("button", { name: "Fusionar duplicado", exact: true })
    .click();
  const merge = page.getByRole("dialog", {
    name: "Fusionar ficha duplicada",
    exact: true,
  });
  await expect(merge).toBeVisible();
  return merge;
}

async function openMergeFromProfile(sourceName: string) {
  const profile = page.getByRole("dialog", {
    name: `Ficha · ${sourceName}`,
    exact: true,
  });
  await profile
    .getByRole("button", { name: "Fusionar duplicado", exact: true })
    .click();
  const merge = page.getByRole("dialog", {
    name: "Fusionar ficha duplicada",
    exact: true,
  });
  await expect(merge).toBeVisible();
  return merge;
}

async function chooseTarget(
  merge: ReturnType<typeof page.getByRole>,
  targetName: string,
) {
  const search = merge.getByLabel("Buscar ficha receptora", { exact: true });
  await search.fill(targetName.slice(0, 10));
  const option = merge.getByRole("button").filter({ hasText: targetName });
  await expect(option).toBeVisible();
  await option.click();
}

async function snapshot(ids: Seed) {
  return page.evaluate(
    async ({ sourceId, targetId }) => {
      const api = window.gastronomy;
      const [source, target, bootstrap, audit] = await Promise.all([
        api.getCustomerProfile({ customerId: sourceId, page: 1, pageSize: 50 }),
        api.getCustomerProfile({ customerId: targetId, page: 1, pageSize: 50 }),
        api.bootstrap(),
        api.getAuditLog({ limit: 200 }),
      ]);
      return {
        source: source.customer,
        target: target.customer,
        orders: bootstrap.orders,
        cash: bootstrap.cashSession,
        audit,
      };
    },
    { sourceId: ids.source.id, targetId: ids.target.id },
  );
}

test("muestra origen archivado y receptora activa, permite cambiar receptora y conserva estados", async () => {
  const seeded = await seed();
  const alternate = await page.evaluate(async () =>
    window.gastronomy.createCustomer({
      name: `QA Alterna ${Date.now()}`,
      phone: "11 5555-7103",
      addresses: [{ label: "Casa", address: "Calle Alterna 30" }],
    }),
  );
  const merge = await openMerge(seeded.source.name);
  await expect(
    merge.getByRole("article", { name: "Ficha de origen", exact: true }),
  ).toContainText(seeded.source.name);
  await expect(
    merge.getByRole("article", { name: "Ficha de origen", exact: true }),
  ).toContainText("Se archiva");
  await chooseTarget(merge, seeded.target.name);
  const targetCard = merge.getByRole("article", {
    name: "Ficha receptora",
    exact: true,
  });
  await expect(targetCard).toContainText(seeded.target.name);
  await expect(targetCard).toContainText("Se conserva");
  await merge
    .getByLabel("Motivo de la fusión", { exact: true })
    .fill("Duplicada confirmada por el comercio");
  await merge
    .getByLabel("PIN de autorización", { exact: true })
    .fill(ADMIN_PIN);
  await merge
    .getByRole("button", { name: "Cambiar receptora", exact: true })
    .click();
  await expect(
    merge.getByLabel("Motivo de la fusión", { exact: true }),
  ).toHaveValue("");
  await expect(
    merge.getByLabel("PIN de autorización", { exact: true }),
  ).toHaveValue("");
  await merge
    .getByLabel("Buscar ficha receptora", { exact: true })
    .fill(seeded.source.name);
  await expect(
    merge.getByText("No hay otras fichas activas que coincidan.", { exact: true }),
  ).toBeVisible();
  await expect(
    merge.getByRole("button").filter({ hasText: seeded.source.name }),
  ).toHaveCount(0);
  await chooseTarget(merge, alternate.name);
  await expect(
    merge.getByRole("article", { name: "Ficha receptora", exact: true }),
  ).toContainText(alternate.name);
  await merge.getByRole("button", { name: "Cancelar", exact: true }).click();
  await page
    .getByRole("dialog", { name: `Ficha · ${seeded.source.name}`, exact: true })
    .getByRole("button", { name: "Cerrar", exact: true })
    .last()
    .click();
});

test("motivo insuficiente o PIN faltante deshabilita y cancelar/Escape no fusionan", async () => {
  const seeded = await seed();
  const before = await snapshot(seeded);
  const merge = await openMerge(seeded.source.name);
  await chooseTarget(merge, seeded.target.name);
  const submit = merge.getByRole("button", {
    name: "Fusionar en ficha receptora",
    exact: true,
  });
  await expect(submit).toBeDisabled();
  await merge
    .getByLabel("Motivo de la fusión", { exact: true })
    .fill("Duplicada confirmada por el comercio");
  await expect(submit).toBeDisabled();
  await merge
    .getByLabel("PIN de autorización", { exact: true })
    .fill(ADMIN_PIN);
  await expect(submit).toBeEnabled();
  await merge.getByLabel("Motivo de la fusión", { exact: true }).fill("abc");
  await expect(submit).toBeDisabled();
  await merge
    .getByLabel("Motivo de la fusión", { exact: true })
    .fill("Duplicada confirmada por el comercio");
  await expect(submit).toBeEnabled();
  await merge.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(merge).toBeHidden();
  expect(await snapshot(seeded)).toEqual(before);

  const reopened = await openMergeFromProfile(seeded.source.name);
  await chooseTarget(reopened, seeded.target.name);
  await reopened
    .getByLabel("Motivo de la fusión", { exact: true })
    .fill("Duplicada confirmada por el comercio");
  await reopened
    .getByLabel("PIN de autorización", { exact: true })
    .fill(ADMIN_PIN);
  await reopened
    .getByLabel("PIN de autorización", { exact: true })
    .press("Escape");
  await expect(reopened).toBeHidden();
  expect(await snapshot(seeded)).toEqual(before);
});

test("PIN inválido de cuatro dígitos rechaza sin mutación y PIN válido fusiona datos sintéticos", async () => {
  const seeded = await seed();
  const before = await snapshot(seeded);
  const merge = await openMerge(seeded.source.name);
  await chooseTarget(merge, seeded.target.name);
  await merge
    .getByLabel("Motivo de la fusión", { exact: true })
    .fill("Duplicada confirmada por el comercio");
  await merge.getByLabel("PIN de autorización", { exact: true }).fill("0000");
  await expect(
    merge.getByRole("button", {
      name: "Fusionar en ficha receptora",
      exact: true,
    }),
  ).toBeEnabled();
  await merge
    .getByRole("button", { name: "Fusionar en ficha receptora", exact: true })
    .click();
  await expect(merge.getByRole("alert")).toContainText(/PIN|autoriz/i);
  expect(await snapshot(seeded)).toEqual(before);

  await merge
    .getByLabel("PIN de autorización", { exact: true })
    .fill(ADMIN_PIN);
  await merge
    .getByRole("button", { name: "Fusionar en ficha receptora", exact: true })
    .click();
  await expect(merge).toBeHidden();
  const after = await snapshot(seeded);
  expect(after.source).toMatchObject({
    active: false,
    mergedIntoCustomerId: seeded.target.id,
  });
  expect(after.target).toMatchObject({
    active: true,
    name: seeded.target.name,
  });
  expect(after.source.addresses).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: "Casa",
        address: "Av. Origen 10",
        deliveryFeeMinor: 0,
        notes: "Portón",
      }),
    ]),
  );
  expect(after.target.addresses).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        label: "Trabajo",
        address: "Calle Receptora 20",
        deliveryFeeMinor: 2500,
        notes: "Recepción",
      }),
      expect.objectContaining({
        label: "Casa",
        address: "Av. Origen 10",
        deliveryFeeMinor: 0,
        notes: "Portón",
      }),
    ]),
  );
  expect(after.target.notes).toContain("Notas receptoras");
  expect(after.target.notes).toContain(
    `Ficha fusionada de ${seeded.source.name}: Notas de origen`,
  );
  expect(after.orders).toEqual(before.orders);
  expect(after.cash).toEqual(before.cash);
  expect(after.audit).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        action: "CUSTOMER_MERGED",
        entityId: seeded.source.id,
        reason: "Duplicada confirmada por el comercio",
        authorizerName: expect.any(String),
      }),
      expect.objectContaining({
        action: "CUSTOMER_MERGE_RECEIVED",
        entityId: seeded.target.id,
        reason: "Duplicada confirmada por el comercio",
        authorizerName: expect.any(String),
      }),
    ]),
  );
});
