import {
  test,
  expect,
  type Page,
  type ElectronApplication,
} from "@playwright/test";
import { mkdtemp, rm, readFile, readdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { CompleteOrderInput } from "../../packages/contracts/src";
import { launchConfiguredPos } from "./pos-fixture";

const prefix = "gastronomy-qa-interruption-";
const nativeModule = createRequire(
  join(process.cwd(), "packages/database/package.json"),
).resolve("better-sqlite3-multiple-ciphers");
const opening = 500_000,
  unit = 1_500_000;
const payment = (
  orderId: string,
  quantity: number,
  methodCode = "CASH",
): CompleteOrderInput => ({
  orderId,
  finalStatus: "DELIVERED",
  idempotencyKey: randomUUID(),
  payments: [{ methodCode, amountMinor: unit * quantity }],
});

async function launch(profile: string) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (v): v is [string, string] =>
        !/^GASTRONOMY_/i.test(v[0]) && typeof v[1] === "string",
    ),
  );
  const app = await launchConfiguredPos({
    args: [
      "apps/desktop-shell",
      "--disable-background-networking",
      "--user-data-dir=" + profile,
    ],
    env: {
      ...env,
      GASTRONOMY_E2E_BACKGROUND: "1",
      GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
      GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
    },
  });
  return app;
}

async function quit(app: ElectronApplication) {
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
  );
  await app.close();
}

async function createTable(
  page: Page,
  number: number,
  quantity: number,
  confirm = true,
) {
  return page.evaluate(
    async ({ number, quantity, confirm }) => {
      const api = window.gastronomy;
      const { currentUser } = await api.bootstrap();
      const table = await api.ensureTable({ number });
      const order = await api.createOrder({
        type: "DINE_IN",
        tableId: table.id,
        waiterUserId: currentUser.id,
        diningGuests: 2,
      });
      await api.addOrderItem({
        orderId: order.id,
        productId: "starter-muzza-grande",
        quantity,
      });
      if (confirm) await api.confirmOrder({ orderId: order.id });
      return order.id;
    },
    { number, quantity, confirm },
  );
}

const complete = (page: Page, input: CompleteOrderInput) =>
  page.evaluate((input) => window.gastronomy.completeOrder(input), input);

// Stop the disposable main process inside the actual payment transaction,
// immediately after SQLite writes its first row, before it can commit.
async function interrupt(
  app: ElectronApplication,
  page: Page,
  profile: string,
  input: CompleteOrderInput,
) {
  const marker = join(profile, "interrupted-in-transaction");
  await app.evaluate(
    ({ app }, { profile, nativeModule, orderId, marker }) => {
      const path = process.getBuiltinModule("path");
      const fs = process.getBuiltinModule("fs");
      const os = process.getBuiltinModule("os");
      if (
        app.isPackaged ||
        path.dirname(profile) !== path.resolve(os.tmpdir()) ||
        !path.basename(profile).startsWith("gastronomy-qa-interruption-") ||
        path.resolve(app.getPath("userData")) !== profile ||
        !process.argv.includes("--user-data-dir=" + profile)
      )
        throw Error("Se requiere el proceso descartable de QA.");
      const Database = process
        .getBuiltinModule("module")
        .createRequire(nativeModule)(nativeModule);
      const prepare = Database.prototype.prepare;
      Database.prototype.prepare = function (sql: string) {
        const stmt = prepare.call(this, sql);
        if (
          this.name !== path.join(profile, "gastronomy.sqlite") ||
          !/^\s*INSERT INTO payments\s*\(/i.test(sql)
        )
          return stmt;
        const db = this;
        const run = stmt.run.bind(stmt);
        stmt.run = (...params: unknown[]) => {
          const inserted = run(...params);
          if (
            db.inTransaction &&
            inserted.changes === 1 &&
            params.includes(orderId)
          ) {
            fs.writeFileSync(marker, "payment row inserted, transaction open", {
              flag: "wx",
            });
            process.kill(process.pid, "SIGKILL");
          }
          return inserted;
        };
        return stmt;
      };
    },
    { profile, nativeModule, orderId: input.orderId, marker },
  );
  const stopped = app.waitForEvent("close", { timeout: 15000 });
  await Promise.all([
    stopped,
    expect(complete(page, input)).rejects.toThrow(
      /closed|destroyed|disconnected/i,
    ),
  ]);
  expect(await readFile(marker, "utf8")).toBe(
    "payment row inserted, transaction open",
  );
}

function inspect(file: string, profile: string) {
  if (!resolve(file).startsWith(profile + sep))
    throw Error("Archivo fuera del laboratorio");
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    expect(db.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
      "ok",
    );
    expect(db.prepare("PRAGMA foreign_key_check").all()).toHaveLength(0);
    return db
      .prepare(
        "SELECT count(*) AS payments, sum(amount_minor) AS paidMinor FROM payments",
      )
      .get();
  } finally {
    db.close();
  }
}

async function restore(
  app: ElectronApplication,
  page: Page,
  profile: string,
  path: string,
) {
  await app.evaluate(
    ({ app, dialog }, { profile, file }) => {
      const path = process.getBuiltinModule("path");
      if (
        app.isPackaged ||
        app.getPath("userData") !== profile ||
        !path.resolve(file).startsWith(profile + path.sep)
      )
        throw Error("Restauración fuera de QA");
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
      dialog.showMessageBox = async (
        _owner: unknown,
        settings?: Electron.MessageBoxOptions,
      ) => ({
        response: settings?.type === "warning" ? 1 : 0,
        checkboxChecked: false,
      });
    },
    { profile, file: path },
  );
  const r = await page.evaluate(() =>
    window.gastronomy.restoreBackup("748259"),
  );
  expect(r.restored).toBe(true);
  await page.reload();
  await expect(
    page.getByRole("link", { name: "Caja", exact: true }),
  ).toBeVisible();
}

async function afterClose(page: Page, previous?: string) {
  await expect
    .poll(
      async () => {
        const s = await page.evaluate(() =>
          window.gastronomy.getAutomaticBackups!(),
        );
        return (
          s.lastTrigger === "close" &&
          !!s.lastFile &&
          s.lastFile !== previous &&
          !s.lastError
        );
      },
      { timeout: 12000 },
    )
    .toBe(true);
  return (await page.evaluate(() => window.gastronomy.getAutomaticBackups!()))
    .lastFile!;
}

test("Café Horizonte QA: corte durante un cobro, reinicio, cierre, restauración y vuelta atrás", async ({}, info) => {
  test.setTimeout(125000);
  const profile = resolve(await mkdtemp(join(tmpdir(), prefix)));
  let instance: ElectronApplication | undefined;
  try {
    instance = await launch(profile);
    let page = await instance.firstWindow();
    const shift = await page.evaluate(async (opening) => {
      const api = window.gastronomy;
      const { settings } = await api.bootstrap();
      await api.saveSettings({
        ...settings,
        businessName: "Café Horizonte QA",
      });
      return api.openCashSession({ openingAmountMinor: opening });
    }, opening);
    const paid = payment(await createTable(page, 31, 1), 1);
    await complete(page, paid);
    const interrupted = payment(await createTable(page, 32, 2), 2, "DEBIT");
    const draft = payment(await createTable(page, 33, 3, false), 3);
    await interrupt(instance, page, profile, interrupted);
    instance = undefined;
    const file = join(profile, "gastronomy.sqlite");
    expect(inspect(file, profile)).toMatchObject({
      payments: 1,
      paidMinor: unit,
    });
    const t0 = Date.now();
    instance = await launch(profile);
    page = await instance.firstWindow();
    await page.getByRole("link", { name: "Salón", exact: true }).click();
    for (const n of [32, 33])
      await expect(
        page.getByRole("button", {
          name: "Abrir pedido de mesa " + n,
          exact: true,
        }),
      ).toBeVisible();
    const resumeMs = Date.now() - t0;
    await page.screenshot({
      path: info.outputPath("salon-recuperado.png"),
      animations: "disabled",
    });
    const before = await page.evaluate(() => window.gastronomy.bootstrap());
    expect(before.cashSession).toMatchObject({
      id: shift.id,
      status: "OPEN",
      expectedAmountMinor: opening + unit,
    });
    for (const [input, qty, status] of [
      [paid, 1, "CONFIRMED"],
      [interrupted, 2, "CONFIRMED"],
      [draft, 3, "DRAFT"],
    ] as const) {
      const order = before.orders.find((o) => o.id === input.orderId)!;
      expect(order).toMatchObject({
        lifecycleStatus: status,
        totalMinor: unit * qty,
      });
      expect(order.items).toHaveLength(1);
      expect(order.items[0]).toMatchObject({
        productId: "starter-muzza-grande",
        quantity: qty,
      });
      expect(order.payments).toHaveLength(input === paid ? 1 : 0);
    }
    // Lost confirmation: repeating the same original command cannot bill twice.
    expect((await complete(page, paid)).payments).toHaveLength(1);
    await expect(
      page.evaluate(() =>
        window.gastronomy.closeCashSession({ countedAmountMinor: 2000000 }),
      ),
    ).rejects.toThrow(/pendient|activ|pedido|abiert/i);
    await expect(
      page.evaluate(() => window.gastronomy.restoreBackup("748259")),
    ).rejects.toThrow(/cerrá la caja/i);
    await page
      .getByRole("link", { name: "Configuración", exact: true })
      .click();
    await page
      .getByRole("tab", { name: "Copias de seguridad", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Restaurar copia", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Crear copia local", exact: true }),
    ).toBeEnabled();
    await expect(
      page.getByText(
        "Cerrá la caja para restaurar. Podés crear una copia con el turno abierto.",
      ),
    ).toBeVisible();
    await expect(page.getByLabel("PIN de administrador para restaurar")).toHaveCount(0);
    await page.screenshot({
      path: info.outputPath("copia-con-caja-abierta.png"),
      animations: "disabled",
    });
    await complete(page, interrupted);
    await page.evaluate(
      (orderId) => window.gastronomy.confirmOrder({ orderId }),
      draft.orderId,
    );
    await complete(page, draft);
    const close = (cash: number) =>
      page.evaluate(
        ({ opening, cash }) =>
          window.gastronomy.closeCashSession({
            countedAmountMinor: opening + cash,
            closingFloatAmountMinor: opening,
          }),
        { opening, cash },
      );
    const firstClose = await close(4 * unit);
    expect(firstClose).toMatchObject({
      id: shift.id,
      status: "CLOSED",
      differenceMinor: 0,
      expectedAmountMinor: opening + 4 * unit,
    });
    const copy = await afterClose(page);
    expect(inspect(copy, profile)).toMatchObject({
      payments: 3,
      paidMinor: 6 * unit,
    });
    await quit(instance);
    instance = await launch(profile);
    page = await instance.firstWindow();
    const second = await page.evaluate(
      (opening) =>
        window.gastronomy.openCashSession({ openingAmountMinor: opening }),
      opening,
    );
    const last = payment(await createTable(page, 32, 1), 1);
    await complete(page, last);
    const secondClose = await close(unit);
    expect(secondClose).toMatchObject({ id: second.id, differenceMinor: 0 });
    const newer = await afterClose(page, copy);
    expect(inspect(newer, profile)).toMatchObject({
      payments: 4,
      paidMinor: 7 * unit,
    });
    await restore(instance, page, profile, copy);
    const report = (id: string) =>
      page.evaluate(
        (cashSessionId) =>
          window.gastronomy.getCashSessionReport({ cashSessionId }),
        id,
      );
    expect((await report(shift.id)).totals).toMatchObject({
      orderCount: 3,
      salesMinor: 6 * unit,
    });
    expect(
      await page.evaluate(() => window.gastronomy.listCashSessionHistory()),
    ).toHaveLength(1);
    expect(inspect(file, profile)).toMatchObject({
      payments: 3,
      paidMinor: 6 * unit,
    });
    const recoveryRoot = join(profile, "recovery");
    const folders = await readdir(recoveryRoot);
    expect(folders).toHaveLength(1);
    const previous = join(recoveryRoot, folders[0]!, "current.sqlite");
    expect(inspect(previous, profile)).toMatchObject({
      payments: 4,
      paidMinor: 7 * unit,
    });
    await restore(instance, page, profile, previous);
    await quit(instance);
    instance = await launch(profile);
    page = await instance.firstWindow();
    expect(
      await page.evaluate(() => window.gastronomy.listCashSessionHistory()),
    ).toHaveLength(2);
    expect((await report(shift.id)).totals).toMatchObject({
      orderCount: 3,
      salesMinor: 6 * unit,
    });
    expect((await report(second.id)).totals).toMatchObject({
      orderCount: 1,
      salesMinor: unit,
    });
    expect(inspect(file, profile)).toMatchObject({
      payments: 4,
      paidMinor: 7 * unit,
    });
    await writeFile(
      info.outputPath("continuidad.json"),
      JSON.stringify(
        {
          resumeMs,
          abruptStop: "after payment insert, before commit",
          beforeRetry: { paid: 1, unpaid: 1, draft: 1 },
          shift1: {
            salesMinor: 6 * unit,
            differenceMinor: firstClose.differenceMinor,
          },
          shift2: {
            salesMinor: unit,
            differenceMinor: secondClose.differenceMinor,
          },
          restoredPayments: 3,
          afterRollbackPayments: 4,
          integrity: "ok",
          foreignKeyViolations: 0,
        },
        null,
        2,
      ) + "\n",
    );
  } finally {
    if (instance) await quit(instance).catch(() => {});
    if (
      dirname(profile) !== resolve(tmpdir()) ||
      !basename(profile).startsWith(prefix)
    )
      throw Error("Perfil inesperado.");
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
});
