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

let app: ElectronApplication;
let page: Page;
let profile = "";

const customers = Array.from({ length: 25 }, (_, index) => {
  const number = index + 1;
  return {
    name: `GlobalSort QA ${String(number).padStart(2, "0")}`,
    phone: `119900${String(number).padStart(4, "0")}`,
    // Reverse the numeric suffix so address sorting reverses name sorting.
    address: `Domicilio GlobalSort ${String(26 - number).padStart(2, "0")}`,
  };
});

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-table-sorting-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(
    resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
  ).toBe(resolve(profile));
});

test.afterEach(async () => {
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-table-sorting-")
    ) {
      throw new Error("Unsafe disposable table-sorting profile cleanup");
    }
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("ordena globalmente el directorio de clientes y conserva el criterio al filtrar", async () => {
  await page.evaluate(async (items) => {
    for (const item of items) await window.gastronomy.createCustomer(item);
  }, customers);

  await page.getByRole("link", { name: "Clientes" }).click();
  const list = page.getByRole("region", { name: "Directorio de clientes" });
  const search = list.getByRole("textbox", { name: "Buscar clientes" });
  const rows = list.locator(".cl-table tbody tr.cl-row");
  const names = () => list.locator(".cl-table tbody .cl-name strong");
  const column = (label: string) =>
    list.getByRole("columnheader", { name: label });

  await search.fill("GlobalSort QA");
  const nextPage = page.getByRole("navigation", {
    name: "Paginación de clientes",
    exact: true,
  });
  await expect(rows).toHaveCount(24);
  await expect(nextPage).toContainText("Página 1 de 2");

  await column("Cliente / teléfono").getByRole("button").click();
  await expect(column("Cliente / teléfono")).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(names()).toHaveText(
    customers.slice(0, 24).map((item) => item.name),
  );
  await nextPage.getByRole("button", { name: "Siguiente" }).click();
  await expect(names()).toHaveText([customers[24]!.name]);

  // Cambiar columna reinicia página y ordena los 25 resultados del servidor.
  await column("Dirección principal").getByRole("button").click();
  await expect(column("Dirección principal")).toHaveAttribute(
    "aria-sort",
    "ascending",
  );
  await expect(nextPage).toContainText("Página 1 de 2");
  await expect(names()).toHaveText(
    customers
      .slice()
      .reverse()
      .slice(0, 24)
      .map((item) => item.name),
  );
  await nextPage.getByRole("button", { name: "Siguiente" }).click();
  await expect(names()).toHaveText([customers[0]!.name]);

  // Filtering must not discard the chosen address sort; all matches fit one page.
  await search.fill("GlobalSort QA 2");
  await expect(rows).toHaveCount(6);
  await expect(names()).toHaveText(
    customers
      .slice(19)
      .reverse()
      .map((item) => item.name),
  );
  await expect(column("Dirección principal")).toHaveAttribute(
    "aria-sort",
    "ascending",
  );

  await column("Dirección principal").getByRole("button").press("Enter");
  await expect(names()).toHaveText(
    customers.slice(19).map((item) => item.name),
  );

  // Ejercitar las proyecciones paginadas contra SQLite, no sólo la demo.
  await page.evaluate(async (query) => {
    const api = window.gastronomy;
    const sort = (column: string) => ({
      column,
      direction: "descending" as const,
    });
    for (const column of ["activity", "paid", "debt"]) {
      await api.searchCustomersPage({
        query,
        page: 1,
        pageSize: 2,
        sort: sort(column),
      });
    }
    const client = (
      await api.searchCustomersPage({ query, page: 1, pageSize: 1 })
    ).items[0]!;
    for (const column of [
      "number",
      "date",
      "channel",
      "status",
      "payment",
      "total",
    ]) {
      await api.getCustomerProfile({
        customerId: client.id,
        page: 1,
        pageSize: 2,
        sort: sort(column),
      });
    }
    for (const column of [
      "number",
      "customer",
      "status",
      "charge",
      "pay",
      "settlement",
    ]) {
      await api.getDeliveryShipments({ scope: "ALL", sort: sort(column) });
    }
    for (const column of ["timestamp", "event", "operator"]) {
      await api.getAuditLog({ limit: 2, sort: sort(column) });
    }
    await api.listCashSessionHistoryPage({ sort: sort("salesTotalMinor") });
  }, customers[0]!.name);
});

test("ordena productos por precio sin mover la selección a otro producto", async () => {
  await page.evaluate(async () => {
    const api = window.gastronomy;
    const categoryId = (await api.bootstrap()).categories.find(
      (c) => c.active,
    )!.id;
    for (const [name, amountMinor] of [
      ["Alfa", 10000],
      ["Beta", 2000],
      ["Gamma", 5000],
    ] as const) {
      await api.createProduct({
        categoryId,
        name: "OrdenQA " + name,
        prices: (["SALON", "TAKEAWAY", "DELIVERY"] as const).map(
          (priceListCode) => ({ priceListCode, amountMinor }),
        ),
      });
    }
  });
  await page.reload();
  await page.getByRole("link", { name: "Productos", exact: true }).click();
  await page.getByLabel("Buscar productos", { exact: true }).fill("OrdenQA");
  const rows = page.locator("tr[data-virtual-row]");
  await expect(rows).toHaveCount(3);
  const selected = page.getByRole("checkbox", {
    name: "Seleccionar OrdenQA Alfa",
    exact: true,
  });
  await selected.check();
  const header = page.getByRole("columnheader", {
    name: "Precio Principal",
    exact: true,
  });
  await header.getByRole("button").click();
  await expect(rows).toContainText([
    "OrdenQA Beta",
    "OrdenQA Gamma",
    "OrdenQA Alfa",
  ]);
  await expect(selected).toBeChecked();
  await header.getByRole("button").press("Space");
  await expect(rows).toContainText([
    "OrdenQA Alfa",
    "OrdenQA Gamma",
    "OrdenQA Beta",
  ]);
  await expect(selected).toBeChecked();
});
