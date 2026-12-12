import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const authorizerPin = "748259";
let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-users-directory-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(
    resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
  ).toBe(resolve(profile));

  await page.evaluate(async (authorizerPin) => {
    const api = window.gastronomy;
    const users = [
      {
        staffNumber: 71001,
        fullName: "Lucía Núñez",
        roleCode: "CASHIER" as const,
      },
      {
        staffNumber: 71002,
        fullName: "Tomás Café",
        roleCode: "WAITER" as const,
      },
      {
        staffNumber: 82,
        fullName: "Óscar Solís",
        roleCode: "MANAGER" as const,
      },
    ];
    for (const [index, user] of users.entries()) {
      await api.createUser({
        ...user,
        pin: String(4321 + index),
        authorizerPin,
      });
    }
    const bootstrap = await api.bootstrap();
    const inactive = bootstrap.users.find((user) => user.staffNumber === 71002);
    if (!inactive) throw new Error("Could not find the sample waiter.");
    await api.updateUser({
      userId: inactive.id,
      staffNumber: inactive.staffNumber,
      roleCode: inactive.roleCode,
      active: false,
      reason: "Preparar el caso de filtro por estado",
      authorizerPin,
    });
  }, authorizerPin);
  await page.reload();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-users-directory-")
    ) {
      throw new Error("Unsafe disposable profile cleanup");
    }
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("filtra el directorio sin alterar sus indicadores ni los datos de usuarios", async () => {
  await page.getByRole("link", { name: "Usuarios", exact: true }).click();
  const root = page.locator("main .panel-enter");
  await expect(
    root.getByRole("heading", { name: "Directorio del equipo" }),
  ).toBeVisible();

  const readUsers = () =>
    page.evaluate(async () => (await window.gastronomy.bootstrap()).users);
  const before = await readUsers();
  const metrics = root.locator(".ua-metric strong");
  const expectedMetrics = [
    before.length,
    before.filter((user) => user.active).length,
    before.filter((user) => !user.active).length,
    new Set(before.map((user) => user.roleCode)).size,
  ].map(String);
  await expect(metrics).toHaveText(expectedMetrics);

  const role = root.getByRole("combobox", { name: "Rol", exact: true });
  const state = root.getByRole("combobox", { name: "Estado", exact: true });
  const search = root.getByRole("searchbox", {
    name: "Buscar usuario",
    exact: true,
  });
  const rows = root.locator(".ua-table tbody tr");
  const inactive = before.find((user) => !user.active)!;

  await state.selectOption("inactive");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(inactive.fullName);
  await role.selectOption(inactive.roleCode);
  await expect(rows).toHaveCount(1);
  await search.fill(`#${inactive.staffNumber}`);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(inactive.fullName);

  await search.fill("No existe en el equipo");
  await expect(rows).toHaveCount(0);
  await expect(
    root.getByText("Ningún usuario coincide con los filtros"),
  ).toBeVisible();
  await expect(metrics).toHaveText(expectedMetrics);
  await root.getByRole("button", { name: "Ver todo el equipo" }).click();
  await expect(search).toBeFocused();
  await expect(rows).toHaveCount(before.length);

  const cashier = before.find((user) => user.roleCode === "CASHIER")!;
  await search.fill("lucia nunez");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(cashier.fullName);
  await expect(metrics).toHaveText(expectedMetrics);
  await root.getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(rows).toHaveCount(before.length);

  await expect(search).toBeFocused();
  expect(await readUsers()).toEqual(before);
});

test("conserva el filtro y actualiza el directorio cuando cambia la última cuenta de un rol", async () => {
  await page.getByRole("link", { name: "Usuarios", exact: true }).click();
  const list = page.getByRole("region", { name: "Directorio del equipo" });
  const role = list.getByRole("combobox", { name: "Rol", exact: true });
  const person = "Lucía Núñez";
  await role.selectOption("CASHIER");
  await list.getByRole("button", { name: `Editar ${person}` }).click();
  const edit = page.getByRole("dialog", { name: `Editar ${person}` });
  await edit.getByRole("combobox", { name: "Rol" }).selectOption("WAITER");
  await edit
    .getByLabel("Motivo", { exact: true })
    .fill("Cambio de función de prueba");
  await edit
    .getByLabel("PIN de autorización", { exact: true })
    .fill(authorizerPin);
  await edit.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(edit).toBeHidden();
  await expect(role).toHaveValue("CASHIER");
  await expect(
    list.getByText("Ningún usuario coincide con los filtros"),
  ).toBeVisible();
  await expect(list.getByRole("status")).toHaveText("0 de 4 usuarios");
  await expect(
    page
      .getByText("Roles en uso", { exact: true })
      .locator("..")
      .getByText("3", { exact: true }),
  ).toBeVisible();
  await list.getByRole("button", { name: "Ver todo el equipo" }).click();
  await expect(
    list
      .getByRole("row", { name: new RegExp(person) })
      .getByRole("cell", { name: "Mozo", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    list
      .getByRole("row", { name: new RegExp(person) })
      .getByRole("cell", { name: "Mozo", exact: true }),
  ).toBeVisible();
});

test("ordena el directorio desde sus encabezados y conserva el orden al filtrar", async () => {
  await page.getByRole("link", { name: "Usuarios", exact: true }).click();
  const list = page.getByRole("region", { name: "Directorio del equipo" });
  const names = list.getByRole("rowheader");
  const header = (name: string) =>
    list.getByRole("columnheader", { name, exact: true });
  const sortButton = (name: string) => header(name).getByRole("button");
  const readUsers = () =>
    page.evaluate(async () => (await window.gastronomy.bootstrap()).users);
  const before = await readUsers();
  const admin = "Administrador";
  const cashier = "Lucía Núñez";
  const waiter = "Tomás Café";
  const manager = "Óscar Solís";

  await expect(names).toHaveText(before.map((user) => user.fullName));
  await expect(list.locator("th[aria-sort]")).toHaveCount(0);
  await expect(sortButton("Acción")).toHaveCount(0);

  await sortButton("N.º").click();
  await expect(header("N.º")).toHaveAttribute("aria-sort", "ascending");
  await expect(names).toHaveText([admin, manager, cashier, waiter]);
  await sortButton("N.º").press("Enter");
  await expect(header("N.º")).toHaveAttribute("aria-sort", "descending");
  await expect(names).toHaveText([waiter, cashier, manager, admin]);

  await list.getByRole("combobox", { name: "Estado" }).selectOption("active");
  await expect(names).toHaveText([cashier, manager, admin]);
  await list.getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(names).toHaveText([waiter, cashier, manager, admin]);

  await sortButton("Usuario").click();
  await expect(header("Usuario")).toHaveAttribute("aria-sort", "ascending");
  await expect(header("N.º")).not.toHaveAttribute("aria-sort");
  await expect(names).toHaveText([admin, cashier, manager, waiter]);

  await sortButton("Rol").click();
  await expect(names).toHaveText([admin, cashier, waiter, manager]);

  await sortButton("Permisos").click();
  await expect(names).toHaveText([waiter, cashier, manager, admin]);
  await sortButton("Permisos").press("Space");
  await expect(names).toHaveText([admin, manager, cashier, waiter]);

  await sortButton("Estado").click();
  await expect(names.last()).toHaveText(waiter);
  await sortButton("Estado").click();
  await expect(names.first()).toHaveText(waiter);
  expect(await readUsers()).toEqual(before);
});
