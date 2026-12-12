import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { WindowsUpdateRecovery } from "../../apps/desktop-shell/src/windows-update-recovery";
import { launchConfiguredPos } from "./pos-fixture";

const prefix = "gastronomy-update-recovery-";
const business = "Café Jacarandá · QA";

function checkDatabase(file: string, expectedPayments: number) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    expect(db.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
      "ok",
    );
    expect(db.prepare("SELECT COUNT(*) AS n FROM payments").get()?.n).toBe(
      expectedPayments,
    );
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    db.close();
  }
}

async function sale(page: Page) {
  return page.evaluate(async () => {
    const api = window.gastronomy;
    const cash = await api.openCashSession({ openingAmountMinor: 100000 });
    const order = await api.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente local QA",
      customerPhone: "1155550421",
    });
    await api.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    await api.confirmOrder({ orderId: order.id });
    await api.completeOrder({
      orderId: order.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "CASH", amountMinor: 1500000 }],
    });
    const closed = await api.closeCashSession({
      countedAmountMinor: 1600000,
      closingFloatAmountMinor: 100000,
    });
    return { id: cash.id, difference: closed.differenceMinor };
  });
}

test("Windows: una sola copia previa, reintento sin instalación y recuperación autorizada", async ({}, info) => {
  test.skip(process.platform !== "win32", "Actualizaciones Windows");
  test.setTimeout(130_000);
  const profile = await mkdtemp(join(tmpdir(), prefix));
  const folder = join(profile, "update-recovery");
  const slot = new WindowsUpdateRecovery(profile);
  let app: ElectronApplication | undefined;
  const open = async () => {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (pair): pair is [string, string] =>
          !/^GASTRONOMY_/i.test(pair[0]) && pair[1] !== undefined,
      ),
    );
    app = await launchConfiguredPos({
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
    return app.firstWindow();
  };
  const quit = async () => {
    if (!app) return;
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
    );
    await app.close();
    app = undefined;
  };
  try {
    let page = await open();
    const version = await app!.evaluate(({ app }) => app.getVersion());
    const status = () =>
      page.evaluate(() => window.gastronomy.getAppUpdateStatus());
    expect((await status()).preUpdateBackupAt).toBeUndefined();
    await page.evaluate(async (business) => {
      const api = window.gastronomy;
      await api.saveSettings({
        ...(await api.bootstrap()).settings,
        businessName: business,
      });
      await api.configureAutomaticBackups!({
        daily: false,
        onClose: false,
        keep: 4,
      });
    }, business);

    // Exercise the actual slot and SQLite snapshot. Development never enables
    // an updater: only the installer handoff is simulated by restarting here.
    const prepare = async (paymentCount: number) => {
      const db = new DatabaseSync(join(profile, "gastronomy.sqlite"), {
        readOnly: true,
      });
      let databaseBytes: bigint;
      try {
        databaseBytes =
          BigInt(Number(db.prepare("PRAGMA page_count").get()?.page_count)) *
          BigInt(Number(db.prepare("PRAGMA page_size").get()?.page_size));
      } finally {
        db.close();
      }
      await slot.prepare(version, "99.0.1", {
        databaseBytes,
        backupTo: async (file) => {
          await app!.evaluate(
            ({ app, dialog }, { file, profile }) => {
              const path = process.getBuiltinModule("path");
              if (
                app.isPackaged ||
                app.getPath("userData") !== profile ||
                path.dirname(path.dirname(file)) !==
                  path.join(profile, "update-recovery") ||
                !path
                  .basename(path.dirname(file))
                  .startsWith(".gastronomy-backup-")
              )
                throw Error("Wrong QA target");
              dialog.showSaveDialog = async () => ({
                canceled: false,
                filePath: file,
              });
            },
            { file, profile },
          );
          expect(
            await page.evaluate(() => window.gastronomy.createBackup()),
          ).toEqual({ path: file });
        },
        validate: (file) => checkDatabase(file, paymentCount),
      });
    };
    await prepare(0);
    await slot.clearPending();
    const first = await sale(page);
    expect(first.difference).toBe(0);
    await prepare(1);
    await quit();
    page = await open();
    await expect.poll(status).toMatchObject({
      previousUpdateIncomplete: true,
      preUpdateBackupAt: expect.any(String),
    });
    expect(await readdir(folder)).toEqual(["antes-de-actualizar.sqlite"]);
    const copy = await slot.restoreSource();
    // Even a read-only SQLite connection can create -wal and -shm beside a WAL
    // database. Inspect a separate file, as the POS does before restoration.
    const inspected = join(profile, "inspect.sqlite");
    await copyFile(copy, inspected);
    checkDatabase(inspected, 1);
    const second = await sale(page);
    expect(second.difference).toBe(0);
    const history = () =>
      page.evaluate(() => window.gastronomy.listCashSessionHistory());
    expect(await history()).toHaveLength(2);
    // No arbitrary source path; the native confirmation is always mandatory.
    await app!.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => {
        throw Error("Unexpected file picker");
      };
      dialog.showMessageBox = async (...args: unknown[]) => {
        const message = args.at(-1) as {
          type: string;
          defaultId: number;
          message: string;
        };
        if (
          message.type === "warning" &&
          (message.defaultId !== 0 ||
            !message.message.includes("anteriores a la actualización"))
        )
          throw Error("Missing safety confirmation");
        return { response: 0, checkboxChecked: false };
      };
    });
    await expect(
      page.evaluate(() =>
        window.gastronomy.restoreBackup("000000", "BEFORE_UPDATE"),
      ),
    ).rejects.toThrow(/PIN/);
    expect(
      await page.evaluate(() =>
        window.gastronomy.restoreBackup("748259", "BEFORE_UPDATE"),
      ),
    ).toMatchObject({ restored: false });
    expect(await history()).toHaveLength(2);

    await page.reload();
    await page
      .getByRole("link", { name: "Configuración", exact: true })
      .click();
    await page
      .getByRole("tab", { name: "Copias de seguridad", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Usar copia previa a la actualización" })
      .click();
    await expect(
      page.getByText(/incluidas las ventas posteriores/),
    ).toBeVisible();
    await page.screenshot({
      path: info.outputPath("recuperar-copia-previa.png"),
      animations: "disabled",
    });
    await page.getByLabel("PIN de administrador para restaurar").fill("748259");
    await app!.evaluate(({ dialog }) => {
      dialog.showMessageBox = async (...args: unknown[]) => {
        const options = args.at(-1) as {
          type: string;
          buttons: string[];
          defaultId: number;
        };
        return {
          response:
            options.type === "warning" &&
            options.defaultId === 0 &&
            options.buttons[1] === "Restaurar copia"
              ? 1
              : 0,
          checkboxChecked: false,
        };
      };
    });
    await Promise.all([
      page.waitForEvent("load"),
      page.getByRole("button", { name: "Continuar", exact: true }).click(),
    ]);
    await expect(
      page.getByRole("link", { name: "Caja", exact: true }),
    ).toBeVisible();
    expect(await history()).toMatchObject([{ session: { id: first.id } }]);
    const recovery = join(profile, "recovery");
    const folders = await readdir(recovery);
    expect(folders).toHaveLength(1);
    checkDatabase(join(recovery, folders[0]!, "current.sqlite"), 2);
    await quit();
    expect((await readFile(copy)).equals(await readFile(inspected))).toBe(true);
    checkDatabase(join(profile, "gastronomy.sqlite"), 1);
    expect(await readdir(folder)).toEqual(["antes-de-actualizar.sqlite"]);
  } finally {
    await quit();
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith(prefix)
    )
      throw Error("Unsafe QA cleanup");
    await rm(profile, { force: true, recursive: true, maxRetries: 5 });
  }
});
