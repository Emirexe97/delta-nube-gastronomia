import { expect, test, type Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  activate,
  business,
  checkProfile,
  launch,
  pilot,
  pilotLaunchOptions,
  prefix,
  stop,
  type Pos,
} from "./pos-resilience-fixture";

const shell = resolve("apps/desktop-shell");
const staging = join(shell, ".test-tmp");
const archive = join(
  shell,
  "release/0.1.47/windows/win-unpacked/resources/app.asar",
);
const baselineHash =
  "4b58cb492275324bf17eb52f69de6b604acfe75f91d6397823a24de55a35f28c";
const digest = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const version = async (folder: string): Promise<string> =>
  JSON.parse(await readFile(join(folder, "package.json"), "utf8")).version;

// Read only the two app bundles, never an installed program or its data. The
// archived JS uses the checkout's Electron/native runtime, not the NSIS setup.
async function preparePrevious(target: string) {
  expect(await digest(archive)).toBe(baselineHash);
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
  expect(await version(target)).toBe("0.1.47");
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
  const db = new DatabaseSync(join(profile, "gastronomy.sqlite"), {
    readOnly: true,
  });
  try {
    expect(db.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
      "ok",
    );
    expect(db.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
    return {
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

async function savePreUpdateCopy({ page, app, profile }: Pos) {
  checkProfile(profile);
  const file = join(profile, "before-update.sqlite");
  await app.evaluate(
    ({ app, dialog }, { file, profile }) => {
      if (
        app.isPackaged ||
        app.getPath("userData") !== profile ||
        process.getBuiltinModule("path").dirname(file) !== profile
      )
        throw Error("Wrong temporary profile");
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    },
    { file, profile },
  );
  expect(await page.evaluate(() => window.gastronomy.createBackup())).toEqual({
    path: file,
  });
  return file;
}

// Break the second pending migration on a disposable copy only. Launch the
// actual staged entrypoint without Playwright: the expected exit precedes
// creation of the first BrowserWindow. No setup program is involved.
async function failMigration(profile: string, origin: string, program: string) {
  const opts = pilotLaunchOptions(profile, origin, true, program);
  const original = inspect(profile);
  const file = join(profile, "gastronomy.sqlite");
  const db = new DatabaseSync(file);
  try {
    db.exec(`CREATE TRIGGER qa_fail_migration BEFORE INSERT ON schema_migrations
      WHEN NEW.version=63 BEGIN SELECT RAISE(ABORT, 'QA_MIGRATION_63'); END`);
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
  expect((result.stdout + result.stderr).includes("QA_MIGRATION_63")).toBe(
    true,
  );
  expect(inspect(profile)).toEqual(original);
  const retry = new DatabaseSync(file);
  try {
    for (const [table, column] of [
      ["payments", "voided_at"],
      ["orders", "dining_guests"],
    ] as const) {
      expect(
        retry
          .prepare("SELECT name FROM pragma_table_info(?) WHERE name=?")
          .get(table, column),
      ).toBeUndefined();
    }
    retry.exec("DROP TRIGGER qa_fail_migration");
  } finally {
    retry.close();
  }
}

async function seed(page: Page) {
  return page.evaluate(async (business) => {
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
    const close = await api.closeCashSession({
      countedAmountMinor: 1_100_000,
      closingFloatAmountMinor: 500_000,
    });
    return {
      admin: currentUser.id,
      customer: customer.id,
      shift: shift.id,
      table: table.id,
      product: product.id,
      order: order.id,
      difference: close.differenceMinor,
    };
  }, business);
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
    return {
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

test("Windows: instalación limpia, migración 0.1.47 y reapertura del mismo comercio sin reactivar", async ({}, info) => {
  test.skip(
    process.platform !== "win32" || !existsSync(archive),
    "Requiere el archivo local de Windows 0.1.47; no se descarga",
  );
  test.setTimeout(150_000);
  await mkdir(staging, { recursive: true });
  expect(await realpath(staging)).toBe(staging);
  const directories: string[] = [];
  const temp = async (root: string, name: string) => {
    const dir = await mkdtemp(join(root, name));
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
    await preparePrevious(program);
    await prepareCurrent(next);
    const current = await version(shell);
    expect(current).not.toBe("0.1.47");
    service = await pilot(profile, clean);
    const { origin, original, replacement } = service;
    const open = async (path: string, dir: string, expected: string) => {
      pos = await launch(path, origin, false, true, dir);
      expect(await pos.app.evaluate(({ app }) => app.getVersion())).toBe(
        expected,
      );
      expect(
        (await pos.page.evaluate(() => window.gastronomy.getAppUpdateStatus()))
          .state,
      ).toBe("DISABLED");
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

    page = await open(profile, program, "0.1.47");
    const id = await activate(page, original);
    expect(id).not.toBe(separateId);
    const seedIds = await seed(page);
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
      product: { stock: 18_000 },
      order: { total: 900_000, status: "PAID" },
      shift: { status: "CLOSED", difference: 0, sales: 900_000, count: 1 },
      tutorial: "SKIPPED",
    });
    expect(before.order.payments).toHaveLength(2);
    const backup = await savePreUpdateCopy(pos!);
    await quit();
    const backupHash = await digest(backup);
    const initial = inspect(profile);
    expect(initial.migrations.at(-1)).toBe(61);
    expect(initial).toMatchObject({
      payments: { count: 2, total: 900_000 },
      shifts: 1,
    });
    const sqlite = join(profile, "gastronomy.sqlite");
    const hash = await digest(sqlite);
    // Only the app tree changes. Never copy, edit or restore the user's profile.
    service.stop();
    service = undefined;
    await rename(program, previous);
    directories.push(previous);
    await rename(next, program);
    expect(await digest(sqlite)).toBe(hash);
    const scratch = await temp(tmpdir(), prefix);
    await cp(backup, join(scratch, "gastronomy.sqlite"));
    // Only the disposable authority's public key and loopback URL, never a lease.
    await cp(
      join(profile, "local-license-config.json"),
      join(scratch, "local-license-config.json"),
    );
    expect(inspect(scratch)).toEqual(initial);
    await failMigration(scratch, origin, program);
    const recovered = await open(scratch, program, current);
    expect(
      await recovered.evaluate(() => window.gastronomy.getLicenseStatus()),
    ).toMatchObject({ businessSession: "SIGNED_OUT" });
    await quit();
    const retried = inspect(scratch);
    expect(retried.migrations).toEqual(expect.arrayContaining([62, 63]));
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
    expect(
      await page.evaluate(() => window.gastronomy.getOperatorSession!()),
    ).toMatchObject({ locked: false });
    const after = await snapshot(page, seedIds);
    expect(after).toMatchObject(before);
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
    expect(
      await page.evaluate(() => window.gastronomy.getOperatorSession!()),
    ).toMatchObject({ locked: true, identified: false });
    await expect(
      page.evaluate(() => window.gastronomy.bootstrap()),
    ).rejects.toThrow(/bloqueado|operador/i);
    await expect(
      page.getByRole("heading", { name: "Puesto bloqueado" }),
    ).toBeVisible();
    await page
      .getByLabel("Empleado", { exact: true })
      .selectOption(seedIds.admin);
    await page.screenshot({
      path: info.outputPath("puesto-compartido.png"),
      animations: "disabled",
    });
    const pin = page.getByLabel("PIN personal", { exact: true });
    await pin.fill("748259");
    await pin.press("Enter");
    await expect(
      page.getByRole("link", { name: "Caja", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => window.gastronomy.getAutomaticBackups!()),
    ).toMatchObject({ daily: false, onClose: true, keep: 7 });
    expect(await snapshot(page, seedIds)).toEqual(after);
    const sale = await page.evaluate(async (productId) => {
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
    }, seedIds.product);
    expect(sale).toEqual({
      number: 2,
      sales: 450_000,
      difference: 0,
      stock: 17_000,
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
    await quit();
    const final = inspect(profile);
    expect(final).toMatchObject({
      payments: { count: 3, total: 1_350_000 },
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
    expect(await digest(archive)).toBe(baselineHash);
    await writeFile(
      info.outputPath("actualizacion.json"),
      JSON.stringify(
        {
          business,
          from: "0.1.47",
          to: current,
          archiveSha256: baselineHash,
          mode: "application bundles, native setup excluded",
          freshProfile: true,
          isolatedProfiles: true,
          migrationsBefore: initial.migrations.length,
          migrationsAfter: migrated.migrations.length,
          manualPreUpdateBackupIntact: true,
          forcedMigrationFailure: 63,
          rollbackAndRetryVerified: true,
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
        } else checkProfile(dir);
        await rm(dir, {
          force: true,
          recursive: true,
          maxRetries: 5,
          retryDelay: 300,
        });
      }
    }
  }
});
