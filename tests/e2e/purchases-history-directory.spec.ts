import { launchConfiguredPos } from "./pos-fixture";
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-purchases-directory-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  expect(
    resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
  ).toBe(resolve(profile));

  await page.evaluate(async () => {
    const api = window.gastronomy;
    const product = (await api.bootstrap()).products.find(
      (item) => item.active,
    )!;
    const amounts = [5_040_000, 4_900_000, 4_600_000, 10_092_000, 2_700_000];
    const purchases = [];
    for (const [index, cost] of amounts.entries()) {
      purchases.push(
        await api.createPurchase({
          idempotencyKey: `history-directory-${index}`,
          supplierName:
            index === 0 ? "Almacén Águila" : `Proveedor muestra ${index + 1}`,
          invoiceNumber: `FAC-DIR-${index + 1}`,
          authorizerPin: "748259",
          items: [
            {
              productId: product.id,
              quantityMinor: 1_000,
              unitCostMinor: cost,
            },
          ],
        }),
      );
    }
    await api.correctPurchaseItemCost({
      purchaseId: purchases[0]!.id,
      purchaseItemId: purchases[0]!.items[0]!.id,
      expectedRevision: 0,
      unitCostMinor: 4_920_000,
      reason: "Importe correcto del comprobante",
      authorizerPin: "748259",
      idempotencyKey: "history-directory-correction",
    });
    await api.cancelPurchase({
      purchaseId: purchases[4]!.id,
      expectedRevision: 0,
      reason: "Ingreso de prueba anulado",
      authorizerPin: "748259",
      idempotencyKey: "history-directory-cancellation",
    });
  });
  await page.reload();
});

test.afterEach(async () => {
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-purchases-directory-")
    ) {
      throw new Error("Unsafe disposable purchase profile cleanup");
    }
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("busca, combina filtros y conserva total y documentos al navegar el historial", async () => {
  await page.getByRole("link", { name: "Compras", exact: true }).click();
  const root = page.getByRole("region", { name: "Historial de ingresos" });
  const search = root.getByRole("searchbox", { name: "Buscar ingreso" });
  const status = root.getByRole("combobox", { name: "Estado" });
  const rows = root.locator(".pur-row");
  const metrics = page.getByRole("region", { name: "Resumen de compras" });
  const total = metrics
    .locator(".pur-figure")
    .filter({ hasText: "Costo histórico de compras" });
  await expect(rows).toHaveCount(5);
  await expect(total).toContainText(/245\.120/);
  const readSnapshot = () =>
    page.evaluate(() => window.gastronomy.listPurchases());
  const snapshot = await readSnapshot();
  expect(snapshot).toHaveLength(5);

  await search.fill("almacen aguila");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("FAC-DIR-1");
  await search.fill("FAC-DIR-1");
  await expect(rows).toHaveCount(1);
  await status.selectOption("Corregida");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Almacén Águila");
  const detail = page.getByRole("region", { name: "Detalle del ingreso" });
  await expect(detail.locator(".pur-doc-total")).toContainText(/49\.200/);
  await expect(detail).toContainText(/Original:\s*\$\s*50\.400/);
  await search.fill("FAC-DIR-3");
  await expect(rows).toHaveCount(0);
  await status.selectOption("Registrada");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Proveedor muestra 3");

  await search.fill("sin coincidencia");
  await expect(rows).toHaveCount(0);
  await expect(
    root.getByText("No hay ingresos para esos filtros."),
  ).toBeVisible();
  await expect(total).toContainText(/245\.120/);
  await root.getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(search).toBeFocused();
  await expect(rows).toHaveCount(5);
  await rows.filter({ hasText: "Proveedor muestra 5" }).click();
  await expect(detail).toContainText(
    "Anulada · No se suma al costo histórico.",
  );
  await expect(
    detail.getByRole("button", { name: /Corregir|Anular compra/ }),
  ).toHaveCount(0);
  await expect(total).toContainText(/245\.120/);
  expect(await readSnapshot()).toEqual(snapshot);
});

test("busca en todo el historial, pagina y abre un enlace a un ingreso fuera de la primera página", async () => {
  const older = await page.evaluate(async () => {
    const api = window.gastronomy;
    const older = (await api.listPurchases()).find(
      (p) => p.invoiceNumber === "FAC-DIR-1",
    )!;
    const product = (await api.bootstrap()).products.find((p) => p.active)!;
    for (let i = 0; i < 50; i++) {
      await api.createPurchase({
        supplierName: "Proveedor de prueba",
        invoiceNumber: "PAG-" + i,
        authorizerPin: "748259",
        idempotencyKey: "page-document-" + i,
        items: [
          { productId: product.id, quantityMinor: 1000, unitCostMinor: 100 },
        ],
      });
    }
    return older;
  });
  await page.getByRole("link", { name: "Compras", exact: true }).click();
  const list = page.getByRole("region", { name: "Historial de ingresos" });
  const rows = list.getByRole("button", { name: /^Ver ingreso de / });
  const search = list.getByRole("searchbox");
  await expect(rows).toHaveCount(50);
  await expect(list.getByText("Mostrando 50 de 55 ingresos")).toBeVisible();
  await search.fill("FAC-DIR-1");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(older.supplierName);
  await expect(
    page.getByText("Costo histórico de compras", { exact: true }).locator(".."),
  ).toContainText(/245\.170/);
  await list.getByRole("button", { name: "Limpiar filtros" }).click();
  await list.getByRole("button", { name: "Mostrar más ingresos" }).click();
  await expect(rows).toHaveCount(55);
  await page.evaluate((id) => {
    location.hash = "/compras?ver=" + encodeURIComponent(id);
  }, older.id);
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Detalle del ingreso" })
      .getByRole("heading", { name: older.supplierName }),
  ).toBeVisible();
  await expect(rows.filter({ hasText: older.supplierName })).toBeFocused();
});
