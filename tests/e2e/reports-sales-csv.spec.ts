import { launchConfiguredPos } from "./pos-fixture";
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (char === '"' && quoted && line[i + 1] === '"') {
      value += '"';
      i += 1;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      values.push(value);
      value = "";
    } else value += char;
  }
  values.push(value);
  expect(quoted, "CSV field must close its quotes").toBe(false);
  return values;
}

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-sales-csv-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
  await page.evaluate(() =>
    window.gastronomy.openCashSession({ openingAmountMinor: 100_000 }),
  );
  await page.reload();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-sales-csv-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
    profile = "";
  }
});

test("exporta ventas CSV del rango visible, con escape, importes y cancelación segura", async ({}, testInfo) => {
  const sale = await page.evaluate(async () => {
    const api = window.gastronomy;
    const boot = await api.bootstrap();
    const product = boot.products.find((item) => item.code === "MUZG")!;
    const order = await api.createOrder({
      type: "DELIVERY",
      customerName: 'CSV, cliente "especial"',
      customerPhone: "1155000909",
      deliveryAddress: "Calle CSV 123",
      deliveryFeeMinor: 25_000,
    });
    await api.addOrderItem({ orderId: order.id, productId: product.id });
    const confirmed = await api.confirmOrder({ orderId: order.id });
    await api.payOrder({
      orderId: confirmed.id,
      collectedByDriver: false,
      payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }],
    });
    return {
      date: boot.cashSession!.businessDate,
      orderId: confirmed.id,
      number: confirmed.number,
      subtotal: confirmed.subtotalMinor,
      fee: confirmed.deliveryFeeMinor,
      total: confirmed.totalMinor,
      paid: confirmed.totalMinor,
    };
  });
  const beforeExport = await page.evaluate(
    async (orderId) => ({
      order: await window.gastronomy.getOrder({ orderId }),
      cash: (await window.gastronomy.bootstrap()).cashSession,
    }),
    sale.orderId,
  );
  await page.getByRole("link", { name: "Informes", exact: true }).click();
  await page.getByLabel("Día comercial desde", { exact: true }).fill(sale.date);
  await page.getByLabel("Hasta", { exact: true }).fill(sale.date);
  const button = page.getByRole("button", {
    name: "Exportar ventas CSV",
    exact: true,
  });
  const csvPath = testInfo.outputPath("ventas.csv");
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
  }, csvPath);
  await button.click();
  await expect(
    page.getByText(`Archivo guardado en ${csvPath}`, { exact: true }),
  ).toBeVisible();
  const raw = await readFile(csvPath, "utf8");
  expect(raw.startsWith("\uFEFF")).toBe(true);
  expect(raw).toContain("\r\n");
  const lines = raw
    .replace(/^\uFEFF/, "")
    .split("\r\n")
    .filter(Boolean);
  const headers = parseCsvLine(lines[0]!);
  expect(headers).toEqual([
    "pedido",
    "dia_comercial",
    "creado",
    "tipo",
    "estado",
    "pago",
    "cliente",
    "telefono",
    "subtotal_ars",
    "descuento_ars",
    "envio_ars",
    "total_ars",
    "pagado_ars",
  ]);
  const matching = lines
    .slice(1)
    .map(parseCsvLine)
    .find((row) => row[6] === 'CSV, cliente "especial"');
  expect(matching).toBeDefined();
  expect(matching).toHaveLength(headers.length);
  expect(matching).toMatchObject({
    0: String(sale.number),
    1: sale.date,
    3: "Envío",
    5: "Pagado",
    6: 'CSV, cliente "especial"',
    7: "1155000909",
    8: (sale.subtotal / 100).toFixed(2),
    9: "0.00",
    10: (sale.fee / 100).toFixed(2),
    11: (sale.total / 100).toFixed(2),
    12: (sale.paid / 100).toFixed(2),
  });
  expect(sale.total).toBe(sale.subtotal + sale.fee);
  expect(sale.subtotal).not.toBe(sale.total);

  const emptyPath = testInfo.outputPath("sin-ventas.csv");
  const shiftDate = (delta: number) => {
    const d = new Date(`${sale.date}T12:00:00`);
    d.setDate(d.getDate() + delta);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
  }, emptyPath);
  await page
    .getByLabel("Día comercial desde", { exact: true })
    .fill(shiftDate(1));
  await page.getByLabel("Hasta", { exact: true }).fill(shiftDate(1));
  await button.click();
  await expect(
    page.getByText(`Archivo guardado en ${emptyPath}`, { exact: true }),
  ).toBeVisible();
  const emptyCsv = (await readFile(emptyPath, "utf8")).replace(/^\uFEFF/, "");
  expect(emptyCsv.trim()).toBe(headers.join(","));

  const outputDir = testInfo.outputPath();
  await mkdir(outputDir, { recursive: true });
  const snapshotCsvFiles = async () => {
    const names = (await readdir(outputDir))
      .filter((name) => name.toLowerCase().endsWith(".csv"))
      .sort();
    return Promise.all(
      names.map(
        async (name) =>
          [name, await readFile(join(outputDir, name), "utf8")] as const,
      ),
    );
  };
  const filesBeforeCancel = await snapshotCsvFiles();
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = async () => ({
      canceled: true,
      filePath: undefined,
    });
  });
  await page.getByLabel("Día comercial desde", { exact: true }).fill(sale.date);
  await page.getByLabel("Hasta", { exact: true }).fill(sale.date);
  await button.click();
  await expect(
    page.getByText("Exportación cancelada", { exact: true }),
  ).toBeVisible();
  expect(await snapshotCsvFiles()).toEqual(filesBeforeCancel);
  const afterExport = await page.evaluate(
    async (orderId) => ({
      order: await window.gastronomy.getOrder({ orderId }),
      cash: (await window.gastronomy.bootstrap()).cashSession,
    }),
    sale.orderId,
  );
  expect(afterExport).toEqual(beforeExport);
});
