import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrations } from "../../packages/database/src/migrations";
import {
  activate,
  business,
  checkProfile,
  checkRecovery,
  launch,
  pilot,
  pilotLaunchOptions,
  prefix,
  selectCopy,
  stop,
  type Pos,
} from "./pos-resilience-fixture";

const shell = resolve("apps/desktop-shell");
const staging = join(shell, ".test-tmp");
const baselines = [
  {
    version: "0.1.47",
    schema: 61,
    failure: 63,
    hash: "4b58cb492275324bf17eb52f69de6b604acfe75f91d6397823a24de55a35f28c",
  },
  {
    version: "0.1.50",
    schema: 64,
    failure: 70,
    hash: "f358ea4704cb33aabf0ac2d6644f326c8227b5144e4143bcc64db67336bc826e",
  },
  {
    version: "0.1.52",
    schema: 70,
    failure: 72,
    hash: "fcd03ae5df33b71549f6a19430f41dbb66d9d3a6b14f6ba6c52d68d2a8bfa96c",
  },
  {
    version: "0.1.53",
    schema: 72,
    failure: null,
    hash: "a7f9cc43f3babe0debdc53846206a7b1be04deab746cb851c541abe7868805b2",
  },
  {
    version: "0.1.54",
    schema: 72,
    failure: null,
    hash: "0d2274515cda9345ea240a818f76634a4bfa773ed89cd9f3a79d42696c303ce1",
  },
] as const;
type Baseline = (typeof baselines)[number];
const targetVersions = migrations.map((migration) => migration.version);
const digest = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const version = async (folder: string): Promise<string> =>
  JSON.parse(await readFile(join(folder, "package.json"), "utf8")).version;

// Read only the two app bundles, never an installed program or its data. The
// archived JS uses the checkout's Electron/native runtime, not the NSIS setup.
async function preparePrevious(
  target: string,
  archive: string,
  baseline: Baseline,
) {
  expect(await digest(archive)).toBe(baseline.hash);
  const local = createRequire(join(shell, "package.json"));
  const builder = createRequire(local.resolve("electron-builder/package.json"));
  const asar = createRequire(builder.resolve("app-builder-lib/package.json"))(
    "@electron/asar",
  );
  for (const file of asar.listPackage(archive) as string[]) {
    const relative = file.replaceAll("\\", "/").replace(/^\//, "");
    if (
      !/^(package\.json|dist\/[\w-]+\.js|renderer\/.+\.[\w]+)$/.test(relative)
    )
      continue;
    const path = resolve(target, relative);
    if (!path.startsWith(target + sep)) throw Error("Unsafe archive path");
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, asar.extractFile(archive, join(relative)), {
      flag: "wx",
    });
  }
  expect(await version(target)).toBe(baseline.version);
}

async function prepareCurrent(target: string) {
  // Keep the app name/version unchanged, but do not copy embedded configs,
  // user data, dependencies or keys. Modules resolve from the parent project.
  for (const file of [
    "package.json",
    "dist/main.js",
    "dist/preload.js",
    "dist/print-preview-preload.js",
    "renderer",
  ]) {
    await cp(join(shell, file), join(target, file), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  }
}

function inspect(profile: string) {
  checkProfile(profile);
  return inspectFile(join(profile, "gastronomy.sqlite"));
}

// Include schema definitions and payment identities, not just row counts:
// a failed upgrade must not silently retain new tables or alter old receipts.
function inspectFile(file: string) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    expect(db.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
      "ok",
    );
    expect(db.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
    return {
      schema: db
        .prepare(
          "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name <> 'qa_fail_migration' ORDER BY type, name",
        )
        .all(),
      receipts: db
        .prepare(
          "SELECT p.id, p.order_id, p.amount_minor, m.code FROM payments p JOIN payment_methods m ON m.id=p.payment_method_id ORDER BY p.id",
        )
        .all(),
      movements: db
        .prepare(
          "SELECT id, cash_session_id, type, amount_minor, affects_cash, payment_method_id, order_id FROM cash_movements ORDER BY id",
        )
        .all(),
      pairedDevices: db
        .prepare(
          "SELECT count(*) AS n FROM waiter_sessions WHERE revoked_at IS NULL",
        )
        .get()?.n,
      balances: db
        .prepare(
          "SELECT id, number, opening_amount_minor, expected_amount_minor, counted_amount_minor, difference_minor, status FROM cash_sessions ORDER BY number",
        )
        .all(),
      orders: db
        .prepare(
          "SELECT id, operational_status, payment_status, total_minor, paid_minor, discount_minor, deposit_minor FROM orders ORDER BY id",
        )
        .all(),
      // Historical VAT must stay unknown, not get today's tax assumptions.
      retroactiveFiscalData: db
        .prepare(
          "SELECT 1 FROM pragma_table_info('order_items') WHERE name='fiscal_parts_json'",
        )
        .get()
        ? db
            .prepare(
              "SELECT count(*) AS n FROM order_items WHERE fiscal_vat_snapshot IS NOT NULL OR fiscal_parts_json IS NOT NULL",
            )
            .get()?.n
        : 0,
      migrations: db
        .prepare("SELECT version FROM schema_migrations ORDER BY version")
        .all()
        .map((row) => row.version),
      payments: db
        .prepare(
          "SELECT count(*) AS count, sum(amount_minor) AS total FROM payments",
        )
        .get(),
      shifts: db
        .prepare(
          "SELECT count(*) AS count FROM cash_sessions WHERE status='CLOSED'",
        )
        .get()?.count,
    };
  } finally {
    db.close();
  }
}

async function savePreUpdateCopy(pos: Pos, shared = false) {
  const { page, profile } = pos;
  checkProfile(profile);
  const file = join(
    profile,
    shared ? "before-update-shared.sqlite" : "before-update.sqlite",
  );
  await selectCopy(pos, file, true);
  expect(await page.evaluate(() => window.gastronomy.createBackup())).toEqual({
    path: file,
  });
  return file;
}

// Break a pending migration on a disposable copy only. Launch the
// actual staged entrypoint without Playwright: the expected exit precedes
// creation of the first BrowserWindow. No setup program is involved.
async function failMigration(
  profile: string,
  origin: string,
  program: string,
  failure: NonNullable<Baseline["failure"]>,
) {
  const marker = "QA_MIGRATION_" + failure;
  const opts = pilotLaunchOptions(profile, origin, true, program);
  const original = inspect(profile);
  const file = join(profile, "gastronomy.sqlite");
  const db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TRIGGER qa_fail_migration BEFORE INSERT ON schema_migrations
      WHEN NEW.version=${failure} BEGIN SELECT RAISE(ABORT, '${marker}'); END`);
  } finally {
    db.close();
  }
  const electron = createRequire(join(shell, "package.json"))("electron");
  const result = spawnSync(electron, opts.args, {
    cwd: opts.cwd,
    env: opts.env,
    timeout: 20000,
    windowsHide: true,
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  expect((result.stdout + result.stderr).includes(marker)).toBe(true);
  expect(inspect(profile)).toEqual(original);
  const retry = new DatabaseSync(file);
  try {
    retry.exec("DROP TRIGGER qa_fail_migration");
  } finally {
    retry.close();
  }
  expect(inspect(profile)).toEqual(original);
}

async function seed(page: Page, extended: boolean) {
  return page.evaluate(
    async ({ business, extended }) => {
      const api = window.gastronomy;
      const { settings, currentUser } = await api.bootstrap();
      await api.saveSettings({
        ...settings,
        businessName: business,
        stockEnabled: true,
        touchProductPanelEnabled: !settings.touchProductPanelEnabled,
        printing: {
          ...settings.printing,
          terminalLabel: "Mostrador QA",
          kitchen: {
            ...settings.printing.kitchen,
            copies: 2,
            deviceName: "Cocina QA",
          },
          receiptTemplate: {
            ...settings.printing.receiptTemplate,
            footer: "Gracias por visitar Jacarandá QA",
          },
        },
      });
      const category = await api.createCategory({
        name: "Meriendas QA",
        stockControlEnabled: true,
      });
      const product = await api.createProduct({
        categoryId: category.id,
        name: "Tostado del día QA",
        code: "UPG-QA",
        stockMinor: 20_000,
        prices: (["SALON", "TAKEAWAY", "DELIVERY"] as const).map(
          (priceListCode) => ({ priceListCode, amountMinor: 450_000 }),
        ),
      });
      const customer = await api.createCustomer({
        name: "Cliente migración QA",
        phone: "1155550321",
        notes: "Sin sal",
        address: "Calle Prueba 123",
      });
      const shift = await api.openCashSession({ openingAmountMinor: 500_000 });
      const table = await api.ensureTable({ number: 12 });
      const order = await api.createOrder({
        type: "DINE_IN",
        tableId: table.id,
        waiterUserId: currentUser.id,
        diningGuests: 2,
      });
      await api.addOrderItem({
        orderId: order.id,
        productId: product.id,
        quantity: 2,
      });
      await api.confirmOrder({ orderId: order.id });
      await api.completeOrder({
        orderId: order.id,
        finalStatus: "DELIVERED",
        payments: [
          { methodCode: "CASH", amountMinor: 600_000 },
          { methodCode: "DEBIT", amountMinor: 300_000 },
        ],
      });
      let extra = null;
      if (extended) {
        const authorizerPin = "748259";
        const cashier = await api.createUser({
          fullName: "Caja QA",
          roleCode: "CASHIER",
          pin: "3651",
          authorizerPin,
        });
        const takeaway = async () => {
          const { id: orderId } = await api.createOrder({
            type: "TAKEAWAY",
            customerName: customer.name,
            customerPhone: customer.phone,
          });
          await api.addOrderItem({ orderId, productId: product.id });
          return orderId;
        };
        const orderId = await takeaway();
        await api.applyOrderDiscount({
          orderId,
          mode: "FIXED",
          value: 50_000,
          reason: "Promoción QA",
          authorizerPin,
        });
        await api.confirmOrder({ orderId });
        await api.applyOrderDeposit({
          orderId,
          depositMinor: 100_000,
          notes: "Reserva QA",
          authorizerPin,
        });
        await api.completeOrder({
          orderId,
          finalStatus: "DELIVERED",
          payments: [{ methodCode: "DEBIT", amountMinor: 300_000 }],
        });
        const cancelled = await takeaway();
        await api.confirmOrder({ orderId: cancelled });
        await api.cancelOrder({
          orderId: cancelled,
          reason: "Cancelado QA",
          authorizerPin,
        });
        extra = { cashier: cashier.id, orderId, cancelled };
      }
      const close = await api.closeCashSession({
        countedAmountMinor: 1_100_000,
        closingFloatAmountMinor: 500_000,
      });
      return {
        extra,
        admin: currentUser.id,
        customer: customer.id,
        shift: shift.id,
        table: table.id,
        product: product.id,
        order: order.id,
        difference: close.differenceMinor,
      };
    },
    { business, extended },
  );
}
type Seed = Awaited<ReturnType<typeof seed>>;

async function snapshot(page: Page, ids: Seed) {
  return page.evaluate(async (ids) => {
    const api = window.gastronomy;
    const state = await api.bootstrap();
    const product = state.products.find((p) => p.id === ids.product)!;
    const client = (await api.searchCustomers("1155550321")).find(
      (c) => c.id === ids.customer,
    )!;
    const table = state.tables.find((t) => t.id === ids.table)!;
    const order = await api.getOrder({ orderId: ids.order });
    const report = await api.getCashSessionReport({ cashSessionId: ids.shift });
    let extra = null;
    if (ids.extra) {
      const staff = state.users.find((user) => user.id === ids.extra!.cashier)!;
      const adjusted = await api.getOrder({ orderId: ids.extra.orderId });
      const cancelled = await api.getOrder({ orderId: ids.extra.cancelled });
      extra = {
        cashier: { ...staff, permissions: [...staff.permissions].sort() },
        discount: adjusted.discountMinor,
        deposit: adjusted.depositMinor,
        notes: adjusted.depositNotes,
        subtotal: adjusted.subtotalMinor,
        total: adjusted.totalMinor,
        paid: adjusted.paidMinor,
        status: adjusted.paymentStatus,
        cancelled: cancelled.operationalStatus,
        cancelledPayments: cancelled.payments.length,
      };
    }
    return {
      extra,
      settings: state.settings,
      admin: state.currentUser.id,
      tutorial: (await api.getTutorialProgress()).status,
      client: {
        id: client.id,
        name: client.name,
        phone: client.phone,
        notes: client.notes,
      },
      table: {
        id: table.id,
        number: table.number,
        currentOrderId: table.currentOrderId,
      },
      product: {
        id: product.id,
        category: product.categoryId,
        code: product.code,
        name: product.name,
        stock: product.stockMinor,
        prices: Object.fromEntries(
          product.prices.map((p) => [p.priceListCode, p.amountMinor]),
        ),
      },
      order: {
        id: order.id,
        total: order.totalMinor,
        status: order.paymentStatus,
        payments: order.payments
          .map((p) => ({
            id: p.id,
            method: p.methodCode,
            amount: p.amountMinor,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      },
      shift: {
        id: report.session.id,
        status: report.session.status,
        difference: report.session.differenceMinor,
        sales: report.totals.salesMinor,
        count: report.totals.orderCount,
      },
    };
  }, ids);
}

async function unlockShared(page: Page, userId: string, shot?: string) {
  expect(
    await page.evaluate(() => window.gastronomy.getOperatorSession!()),
  ).toMatchObject({ locked: true, identified: false });
  await expect(
    page.evaluate(() => window.gastronomy.bootstrap()),
  ).rejects.toThrow(/bloqueado|operador/i);
  await expect(
    page.getByRole("heading", { name: "Puesto bloqueado" }),
  ).toBeVisible();
  await page.getByLabel("Empleado", { exact: true }).selectOption(userId);
  if (shot)
    await page.screenshot({
      path: shot,
      animations: "disabled",
    });
  const pin = page.getByLabel("PIN personal", { exact: true });
  await pin.fill("748259");
  await pin.press("Enter");
  await expect(
    page.getByRole("link", { name: "Caja", exact: true }),
  ).toBeVisible();
}

async function sellAndClose(page: Page, product: string) {
  return page.evaluate(async (productId) => {
    const api = window.gastronomy;
    const cash = await api.openCashSession({ openingAmountMinor: 500_000 });
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente QA",
      customerPhone: "1155550322",
    });
    await api.addOrderItem({ orderId: order.id, productId });
    await api.confirmOrder({ orderId: order.id });
    await api.completeOrder({
      orderId: order.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "CASH", amountMinor: 450_000 }],
    });
    const closed = await api.closeCashSession({
      countedAmountMinor: 950_000,
      closingFloatAmountMinor: 500_000,
    });
    const stock = (await api.bootstrap()).products.find(
      (p) => p.id === productId,
    )?.stockMinor;
    return {
      number: cash.number,
      sales: closed.salesTotalMinor,
      difference: closed.differenceMinor,
      stock,
    };
  }, product);
}

for (const baseline of baselines) {
  test(`Windows: inicio limpio, migración ${baseline.version}, recuperación y reapertura`, async ({}, info) => {
    await upgrade(baseline, info);
  });
}

async function upgrade(baseline: Baseline, info: TestInfo) {
  const archive = join(
    shell,
    "release",
    baseline.version,
    "windows/win-unpacked/resources/app.asar",
  );
  const baselineHash = baseline.hash;
  const extended = baseline.version === "0.1.50";
  const firstTotal = extended ? 1_200_000 : 900_000;
  const firstStock = extended ? 17_000 : 18_000;
  const firstPayments = extended ? 3 : 2;
  test.skip(
    process.platform !== "win32" || !existsSync(archive),
    `Requiere el archivo local de Windows ${baseline.version}; no se descarga`,
  );
  test.setTimeout(300_000);
  await mkdir(staging, { recursive: true });
  expect(await realpath(staging)).toBe(staging);
  const directories: string[] = [];
  const temp = async (root: string, name: string) => {
    const dir = await mkdtemp(join(root, name));
    expect(await realpath(dir)).toBe(dir);
    if (root !== staging) checkProfile(dir);
    directories.push(dir);
    return dir;
  };
  let pos: Pos | undefined;
  let service: Awaited<ReturnType<typeof pilot>> | undefined;
  async function quit() {
    if (pos) {
      await stop(pos);
      pos = undefined;
    }
  }
  try {
    const profile = await temp(tmpdir(), prefix);
    const clean = await temp(tmpdir(), prefix);
    const program = await temp(staging, "windows-upgrade-");
    const next = await temp(staging, "windows-upgrade-");
    const previous = program + "-previous";
    await preparePrevious(program, archive, baseline);
    await prepareCurrent(next);
    const current = await version(shell);
    // A candidate can still carry the released version number.
    const fromMain = await digest(join(program, "dist/main.js"));
    const toMain = await digest(join(next, "dist/main.js"));
    expect(toMain).not.toBe(fromMain);
    if (baseline.failure !== null) expect(targetVersions).toContain(baseline.failure);
    else expect(targetVersions).toContain(baseline.schema);
    service = await pilot(profile, clean);
    const { origin, original, replacement } = service;
    const open = async (
      path: string,
      dir: string,
      expected: string,
      authority = origin,
    ) => {
      expect(await realpath(path)).toBe(path);
      expect(await realpath(dir)).toBe(dir);
      pos = await launch(path, authority, false, true, dir);
      expect(await pos.app.evaluate(({ app }) => app.getVersion())).toBe(
        expected,
      );
      expect(
        (await pos.page.evaluate(() => window.gastronomy.getAppUpdateStatus()))
          .state,
      ).toBe("DISABLED");
      await pos.app.evaluate(({ app, webContents }, authority) => {
        const protect = (contents: Electron.WebContents) => {
          contents.print = () => {
            throw Error("Impresión física bloqueada en QA");
          };
          contents.getPrintersAsync = async () => [];
        };
        for (const contents of webContents.getAllWebContents())
          protect(contents);
        app.on("web-contents-created", (_, contents) => protect(contents));
        const localFetch = globalThis.fetch;
        globalThis.fetch = (input, options) => {
          const url = new URL(
            typeof input === "string" || input instanceof URL
              ? input
              : input.url,
          );
          if (url.origin !== authority)
            throw Error("Solo se permite la autoridad local de QA");
          return localFetch(input, { ...options, redirect: "error" });
        };
      }, authority);
      return pos.page;
    };

    // Start with a fresh current-version profile and a separate QA account.
    expect(existsSync(join(clean, "gastronomy.sqlite"))).toBe(false);
    let page = await open(clean, next, current);
    expect(
      (await page.evaluate(() => window.gastronomy.getLicenseStatus()))
        .businessSession,
    ).toBe("SIGNED_OUT");
    await expect(
      page.evaluate(() => window.gastronomy.bootstrap()),
    ).rejects.toThrow();
    await expect(
      page.getByRole("heading", { name: "Iniciar sesión" }),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath("primer-inicio.png"),
      animations: "disabled",
    });
    await page
      .getByLabel("Correo de la cuenta", { exact: true })
      .fill(replacement.email);
    await page
      .getByLabel("Contraseña de la cuenta", { exact: true })
      .fill(replacement.password);
    await page
      .getByRole("button", { name: "Iniciar sesión", exact: true })
      .click();
    await page.getByLabel("PIN actual", { exact: true }).fill("1234");
    await page.getByLabel("PIN nuevo", { exact: true }).fill("748259");
    await page.getByLabel("Repetí el PIN nuevo").fill("748259");
    await page.getByRole("button", { name: "Guardar PIN y continuar" }).click();
    await expect(page.getByTestId("first-run-restore-choice")).toBeVisible();
    await page.screenshot({
      path: info.outputPath("nuevo-o-restaurar.png"),
      animations: "disabled",
    });
    await page.getByTestId("first-run-new-business").click();
    await page.getByRole("button", { name: "Omitir por ahora" }).click();
    await expect(page.getByTestId("user-tutorial")).toHaveCount(0);
    const separateId = (
      await page.evaluate(() => window.gastronomy.getLicenseStatus())
    ).installationId;
    expect(
      (await page.evaluate(() => window.gastronomy.bootstrap())).products,
    ).toEqual([]);
    expect(
      await page.evaluate(() => window.gastronomy.listCashSessionHistory()),
    ).toEqual([]);
    expect(
      (await page.evaluate(() => window.gastronomy.signOutLicenseAccount()))
        .businessSession,
    ).toBe("SIGNED_OUT");
    await quit();

    page = await open(profile, program, baseline.version);
    const id = await activate(page, original);
    expect(id).not.toBe(separateId);
    const seedIds = await seed(page, extended);
    expect(seedIds.difference).toBe(0);
    const before = await snapshot(page, seedIds);
    expect(before).toMatchObject({
      settings: {
        businessName: business,
        stockEnabled: true,
        printing: {
          terminalLabel: "Mostrador QA",
          kitchen: { copies: 2, deviceName: "Cocina QA" },
        },
      },
      product: { stock: firstStock },
      order: { total: 900_000, status: "PAID" },
      shift: {
        status: "CLOSED",
        difference: 0,
        sales: firstTotal,
        count: extended ? 2 : 1,
      },
      tutorial: "SKIPPED",
    });
    expect(before.order.payments).toHaveLength(2);
    if (extended) {
      expect(before.extra).toMatchObject({
        cashier: { roleCode: "CASHIER", active: true },
        discount: 50_000,
        deposit: 100_000,
        notes: "Reserva QA",
        subtotal: 450_000,
        total: 300_000,
        paid: 300_000,
        status: "PAID",
        cancelled: "CANCELLED",
        cancelledPayments: 0,
      });
    }
    const backup = await savePreUpdateCopy(pos!);
    let sharedBackup: string | undefined;
    if (extended) {
      await page.evaluate(
        (userId) =>
          window.gastronomy.switchOperator!({ userId, pin: "748259" }),
        seedIds.admin,
      );
      sharedBackup = await savePreUpdateCopy(pos!, true);
    }
    await quit();
    const backupHash = await digest(backup);
    const initial = inspect(profile);
    expect(initial.pairedDevices).toBe(0);
    expect(initial.migrations).toEqual(
      targetVersions.filter((v) => v <= baseline.schema),
    );
    expect(initial.migrations.at(-1)).toBe(baseline.schema);
    expect(inspectFile(backup)).toEqual(initial);
    expect(initial.balances).toMatchObject([
      {
        opening_amount_minor: 500_000,
        expected_amount_minor: 1_100_000,
        counted_amount_minor: 1_100_000,
        difference_minor: 0,
        status: "CLOSED",
      },
    ]);
    expect(initial.receipts.filter((p) => p.code === "CASH")).toMatchObject([
      { amount_minor: 600_000 },
    ]);
    expect(
      initial.receipts
        .filter((p) => p.code === "DEBIT")
        .map((p) => p.amount_minor),
    ).toEqual(extended ? [300_000, 300_000] : [300_000]);
    expect(initial).toMatchObject({
      payments: { count: firstPayments, total: firstTotal },
      shifts: 1,
    });
    const sqlite = join(profile, "gastronomy.sqlite");
    const hash = await digest(sqlite);
    // Only the app tree changes. Never copy, edit or restore the user's profile.
    service.stop();
    service = undefined;
    expect(await realpath(program)).toBe(program);
    expect(await realpath(next)).toBe(next);
    expect(existsSync(previous)).toBe(false);
    await rename(program, previous);
    directories.push(previous);
    await rename(next, program);
    directories.splice(directories.indexOf(next), 1);
    expect(await digest(join(program, "dist/main.js"))).toBe(toMain);
    expect(await digest(join(previous, "dist/main.js"))).toBe(fromMain);
    expect(await digest(sqlite)).toBe(hash);
    const scratch = await temp(tmpdir(), prefix);
    await cp(sharedBackup ?? backup, join(scratch, "gastronomy.sqlite"));
    // Only the disposable authority's public key and loopback URL, never a lease.
    await cp(
      join(profile, "local-license-config.json"),
      join(scratch, "local-license-config.json"),
    );
    expect(inspect(scratch)).toEqual(initial);
    // An update within the same schema has no new migration to interrupt.
    if (baseline.failure !== null)
      await failMigration(scratch, origin, program, baseline.failure);
    else expect(inspect(scratch).migrations).toEqual(targetVersions);
    const recovered = await open(scratch, program, current);
    expect(
      await recovered.evaluate(() => window.gastronomy.getLicenseStatus()),
    ).toMatchObject({ businessSession: "SIGNED_OUT" });
    await quit();
    const retried = inspect(scratch);
    expect(retried.migrations).toEqual(targetVersions);
    expect(retried.receipts).toEqual(initial.receipts);
    expect(retried.movements).toEqual(initial.movements);
    expect(retried.balances).toEqual(initial.balances);
    expect(retried.orders).toEqual(initial.orders);
    expect(retried.retroactiveFiscalData).toBe(0);
    expect(retried.payments).toEqual(initial.payments);
    expect(retried.shifts).toBe(initial.shifts);
    expect(await digest(backup)).toBe(backupHash);
    page = await open(profile, program, current);
    const session = await page.evaluate(() =>
      window.gastronomy.refreshLicense(),
    );
    expect(session).toMatchObject({
      businessSession: "SIGNED_IN",
      state: "ACTIVE",
      canOperate: true,
      installationId: id,
      account: { email: original.email },
      verificationFailed: true,
    });
    expect(
      await page.evaluate(() =>
        window.gastronomy.isInitialAdminPinSetupRequired(),
      ),
    ).toBe(false);
    if (extended) await unlockShared(page, seedIds.admin);
    else
      expect(
        await page.evaluate(() => window.gastronomy.getOperatorSession!()),
      ).toMatchObject({ locked: false });
    const after = await snapshot(page, seedIds);
    expect(after).toMatchObject(before);
    expect(after.extra).toEqual(before.extra);
    expect(
      await page.evaluate(async () => {
        const state = await window.gastronomy.bootstrap();
        return {
          qr: !!state.qrMode,
          fiscal: !!(
            state.fiscalPreviewEnabled || state.fiscalHistoryAvailable
          ),
          cashierFiscal: state.users
            .filter((user) => user.roleCode === "CASHIER")
            .flatMap((user) =>
              user.permissions.filter((permission) =>
                permission.startsWith("fiscal."),
              ),
            ),
        };
      }),
    ).toEqual({ qr: false, fiscal: false, cashierFiscal: [] });
    expect(
      await page.evaluate(() => window.gastronomy.listCashSessionHistory()),
    ).toHaveLength(1);
    await page.getByRole("link", { name: "Caja", exact: true }).click();
    await page.getByRole("button", { name: "Historial", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Ver informe", exact: true }),
    ).toHaveCount(1);
    await page.screenshot({
      path: info.outputPath("caja-migrada.png"),
      animations: "disabled",
    });
    const migrated = inspect(profile);
    expect(migrated.migrations).toEqual(
      expect.arrayContaining(initial.migrations),
    );
    expect(migrated.payments).toEqual(initial.payments);
    expect(migrated).toEqual(retried);
    if (seedIds.extra) {
      const user = await page.evaluate(async (userId) => {
        const api = window.gastronomy;
        await api.switchOperator!({ userId, pin: "3651" });
        return (await api.bootstrap()).currentUser;
      }, seedIds.extra.cashier);
      expect(user.id).toBe(seedIds.extra.cashier);
      expect(user.permissions).not.toContain("settings.manage");
      await expect(
        page.evaluate(() => window.gastronomy.restoreBackup("748259")),
      ).rejects.toThrow(/permiso/i);
      await page.evaluate(
        (userId) =>
          window.gastronomy.switchOperator!({ userId, pin: "748259" }),
        seedIds.admin,
      );
    }
    await page.evaluate(async (admin) => {
      const api = window.gastronomy;
      await api.configureAutomaticBackups!({
        daily: false,
        onClose: true,
        keep: 7,
      });
      await api.switchOperator!({ userId: admin, pin: "748259" });
    }, seedIds.admin);
    await quit();
    page = await open(profile, program, current);
    expect(
      await page.evaluate(() => window.gastronomy.getLicenseStatus()),
    ).toMatchObject({
      businessSession: "SIGNED_IN",
      installationId: id,
      canOperate: true,
    });
    await unlockShared(
      page,
      seedIds.admin,
      info.outputPath("puesto-compartido.png"),
    );
    expect(
      await page.evaluate(() => window.gastronomy.getAutomaticBackups!()),
    ).toMatchObject({ daily: false, onClose: true, keep: 7 });
    expect(await snapshot(page, seedIds)).toEqual(after);
    const sale = await sellAndClose(page, seedIds.product);
    expect(sale).toEqual({
      number: 2,
      sales: 450_000,
      difference: 0,
      stock: firstStock - 1_000,
    });
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.gastronomy.getAutomaticBackups!()))
            .lastTrigger,
      )
      .toBe("close");
    expect(
      await page.evaluate(() => window.gastronomy.listCashSessionHistory()),
    ).toHaveLength(2);
    await page.getByRole("link", { name: "Caja", exact: true }).click();
    await page.getByRole("button", { name: "Historial", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Ver informe", exact: true }),
    ).toHaveCount(2);
    await page.screenshot({
      path: info.outputPath("dos-cierres.png"),
      animations: "disabled",
    });
    const postSale = await snapshot(page, seedIds);
    expect(postSale.product.stock).toBe(sale.stock);
    const automatic = await page.evaluate(() =>
      window.gastronomy.getAutomaticBackups!(),
    );
    const automaticFile = automatic.lastFile!;
    expect(automatic.lastError).toBeNull();
    expect(dirname(automaticFile)).toBe(join(profile, "automatic-backups"));
    expect(await realpath(automaticFile)).toBe(automaticFile);
    await quit();
    const automaticHash = await digest(automaticFile);
    const final = inspect(profile);
    expect(inspectFile(automaticFile)).toEqual(final);
    expect(final).toMatchObject({
      payments: { count: firstPayments + 1, total: firstTotal + 450_000 },
      shifts: 2,
      migrations: migrated.migrations,
    });
    page = await open(clean, program, current);
    await expect(
      page.getByRole("heading", { name: "Iniciar sesión" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => window.gastronomy.getLicenseStatus()),
    ).toMatchObject({
      businessSession: "SIGNED_OUT",
      installationId: separateId,
    });
    await expect(
      page.evaluate(() => window.gastronomy.bootstrap()),
    ).rejects.toThrow();
    await quit();
    expect(inspect(clean).shifts).toBe(0);
    // Exercise both directions on independent QA installations. Never point an
    // old executable at a database that has been opened by the newer build.
    const fallback = await temp(tmpdir(), prefix);
    const replacementPC = await temp(tmpdir(), prefix);
    service = await pilot(fallback, replacementPC);
    const recoveryAuthority = service.origin;
    const restore = async (
      target: string,
      dir: string,
      expectedVersion: string,
      account: typeof original,
      file: string,
      expected: typeof before,
      expectedDb: typeof initial,
    ) => {
      const copy = join(target, "restore-qa.sqlite");
      await cp(file, copy, { force: false, errorOnExist: true });
      expect(await digest(copy)).toBe(await digest(file));
      expect(inspectFile(copy)).toEqual(expectedDb);
      page = await open(target, dir, expectedVersion, recoveryAuthority);
      const installationId = await activate(page, account);
      expect(installationId).not.toBe(id);
      await page.evaluate(() =>
        window.gastronomy.createCustomer({
          name: "Sólo en destino",
          phone: "1155550423",
        }),
      );
      await selectCopy(pos!, copy, false);
      await expect(
        page.evaluate(() => window.gastronomy.restoreBackup("0000")),
      ).rejects.toThrow(/PIN/i);
      expect(
        await page.evaluate(() =>
          window.gastronomy.searchCustomers("Sólo en destino"),
        ),
      ).toHaveLength(1);
      expect(
        await page.evaluate(() => window.gastronomy.restoreBackup("748259")),
      ).toMatchObject({
        restored: true,
      });
      const recovery = join(target, "recovery");
      const folders = await readdir(recovery);
      expect(folders).toHaveLength(1);
      const rescue = join(recovery, folders[0]!, "current.sqlite");
      expect(await realpath(rescue)).toBe(rescue);
      await checkRecovery(pos!, rescue);
      const shared = target === replacementPC;
      // 0.1.47 predates shared terminals.
      if (shared || extended) {
        expect(
          await page.evaluate(() => window.gastronomy.getOperatorSession!()),
        ).toMatchObject({ locked: shared, identified: false });
      }
      await quit();
      expect(inspect(target)).toEqual(expectedDb);
      page = await open(target, dir, expectedVersion, recoveryAuthority);
      if (shared) await unlockShared(page, seedIds.admin);
      expect(
        await page.evaluate(() => window.gastronomy.getLicenseStatus()),
      ).toMatchObject({
        installationId,
        account: { email: account.email },
        canOperate: true,
      });
      expect(
        await page.evaluate(() =>
          window.gastronomy.searchCustomers("Sólo en destino"),
        ),
      ).toHaveLength(0);
      const restored = await snapshot(page, seedIds);
      // Tutorial progress belongs to the destination account, not the business.
      expect(restored).toEqual({ ...expected, tutorial: restored.tutorial });
      expect(
        await page.evaluate(() => window.gastronomy.listCashSessionHistory()),
      ).toHaveLength(expectedDb.shifts as number);
    };
    await restore(
      replacementPC,
      program,
      current,
      service.replacement,
      automaticFile,
      postSale,
      final,
    );
    await quit();
    await restore(
      fallback,
      previous,
      baseline.version,
      service.original,
      backup,
      before,
      initial,
    );
    // The pre-update snapshot lacks the newer sale. Record a distinct sale on
    // the old build; it must not change the upgraded profile or either backup.
    const resumed = await sellAndClose(page, seedIds.product);
    expect(resumed).toEqual(sale);
    await quit();
    const fallbackDb = inspect(fallback);
    expect(fallbackDb.migrations).toEqual(initial.migrations);
    expect(fallbackDb.payments).toEqual(final.payments);
    expect(fallbackDb.shifts).toBe(2);
    expect(fallbackDb.receipts).not.toEqual(final.receipts);
    if (sharedBackup) {
      // Freeze the behavior of the released build, not an expectation for any
      // future release. Its normal restore wizard cannot open a shared copy.
      service.stop();
      service = undefined;
      const wizard = await temp(tmpdir(), prefix);
      const cold = await temp(tmpdir(), prefix);
      service = await pilot(wizard, cold);
      const sharedHash = await digest(sharedBackup);
      const selected = join(wizard, "shared-64.sqlite");
      await cp(sharedBackup, selected, { force: false, errorOnExist: true });
      expect(inspectFile(selected)).toEqual(initial);
      page = await open(wizard, previous, baseline.version, service.origin);
      await activate(page, service.original);
      await page.evaluate(() =>
        window.gastronomy.createCustomer({
          name: "Sólo en destino",
          phone: "1155550423",
        }),
      );
      await selectCopy(pos!, selected, false);
      await expect(
        page.evaluate(() => window.gastronomy.restoreBackup("748259")),
      ).rejects.toThrow(
        /No se restauró la copia.*recuperaron los datos anteriores/i,
      );
      expect(
        await page.evaluate(() =>
          window.gastronomy.searchCustomers("Sólo en destino"),
        ),
      ).toHaveLength(1);
      expect(inspect(wizard).shifts).toBe(0);
      await quit();
      info.annotations.push({
        type: "legacy-limitation",
        description:
          "0.1.50: su asistente revierte la restauración de una copia con puesto compartido.",
      });

      // The fixed build must restore exactly the same file and keep it locked.
      expect(await digest(selected)).toBe(sharedHash);
      page = await open(wizard, program, current, service.origin);
      await selectCopy(pos!, selected, false);
      expect(
        await page.evaluate(() => window.gastronomy.restoreBackup("748259")),
      ).toMatchObject({ restored: true });
      await quit();
      expect(inspect(wizard)).toEqual(migrated);
      page = await open(wizard, program, current, service.origin);
      await unlockShared(page, seedIds.admin);
      expect(await snapshot(page, seedIds)).toEqual(after);
      await quit();

      // Independent cold-start rehearsal in an empty lab profile ONLY.
      // Closed shift, no paired devices, no copying accounts/sidecars; not an
      // instruction to overwrite a live database or to downgrade schema 70.
      const untouched = join(cold, "gastronomy.sqlite");
      expect(existsSync(untouched)).toBe(false);
      await cp(sharedBackup, untouched, { force: false, errorOnExist: true });
      expect(await digest(untouched)).toBe(sharedHash);
      expect(inspect(cold)).toEqual(initial);
      page = await open(cold, previous, baseline.version, service.origin);
      expect(
        await page.evaluate(() => window.gastronomy.getLicenseStatus()),
      ).toMatchObject({ businessSession: "SIGNED_OUT" });
      expect(
        await page.evaluate(
          (account) => window.gastronomy.signInLicenseAccount(account),
          service.replacement,
        ),
      ).toMatchObject({ canOperate: true });
      await page.reload();
      await unlockShared(page, seedIds.admin);
      const reopened = await snapshot(page, seedIds);
      expect(reopened).toEqual({ ...before, tutorial: reopened.tutorial });
      expect(await sellAndClose(page, seedIds.product)).toEqual(sale);
      await quit();
      expect(inspect(cold).payments).toEqual(final.payments);
      expect(await digest(sharedBackup)).toBe(sharedHash);
    }
    expect(inspect(profile)).toEqual(final);
    expect(await digest(backup)).toBe(backupHash);
    expect(await digest(automaticFile)).toBe(automaticHash);
    expect(await digest(archive)).toBe(baselineHash);
    await writeFile(
      info.outputPath("actualizacion.json"),
      JSON.stringify(
        {
          business,
          from: baseline.version,
          fromMainSha256: fromMain,
          toMainSha256: toMain,
          to: current,
          archiveSha256: baselineHash,
          mode: "application bundles, native setup excluded",
          freshProfile: true,
          isolatedProfiles: true,
          migrationsBefore: initial.migrations.length,
          migrationsAfter: migrated.migrations.length,
          manualPreUpdateBackupIntact: true,
          forcedMigrationFailure: baseline.failure,
          rollbackAndRetryVerified: true,
          restoredNonSharedOnPreviousBuild: true,
          sharedPreUpdateBackup: sharedBackup
            ? {
                archivedWizard: "rejected; original destination preserved",
                archivedColdStartInEmptyQaProfile: "sale and closing verified",
                candidateWizard: "restored, migrated and locked",
              }
            : null,
          saleOnPreviousAfterRestore: resumed,
          restoredOnCandidateFromAutomaticClose: true,
          rescueCopiesVerified: true,
          wrongPinRejected: true,
          cashMovementsPreserved: true,
          legacySale: before.extra
            ? {
                subtotal: before.extra.subtotal,
                discount: before.extra.discount,
                deposit: before.extra.deposit,
                paid: before.extra.paid,
                otherOrderCancelled: before.extra.cancelled === "CANCELLED",
                cashierPinPreservedAndRestoreDenied: true,
              }
            : null,
          oldDataWithoutInventedFiscalValues: true,
          qrAndFiscalPreviewOff: true,
          verifiedBeforeByMethod: {
            CASH: 600_000,
            DEBIT: firstTotal - 600_000,
          },
          pendingMigrationsApplied: targetVersions.slice(
            initial.migrations.length,
          ),
          foreignKeyErrors: 0,
          backupDidNotTransferSession: true,
          offlineBusinessSessionPreserved: true,
          sameInstallation: true,
          operatorPinPreserved: true,
          sharedTerminalRelocked: true,
          explicitLogoutPreserved: true,
          compared: Object.keys(before),
          firstShift: before.shift.sales,
          secondShift: sale.sales,
          amountUnit: "ARS cents",
          differences: [before.shift.difference, sale.difference],
          payments: final.payments,
          stockUnits: sale.stock! / 1000,
          integrity: "ok",
        },
        null,
        2,
      ),
    );
  } finally {
    try {
      await quit();
    } finally {
      service?.stop();
      for (const dir of directories.reverse()) {
        if (
          dirname(dir) === staging &&
          /^windows-upgrade-[a-zA-Z0-9_-]+$/.test(basename(dir))
        ) {
          if (existsSync(dir) && (await realpath(dir)) !== dir)
            throw Error("Unexpected program folder");
        } else {
          checkProfile(dir);
          if ((await realpath(dir)) !== dir)
            throw Error("Unexpected profile folder");
        }
        await rm(dir, {
          force: true,
          recursive: true,
          maxRetries: 5,
          retryDelay: 300,
        });
      }
    }
  }
}
