import { expect, _electron, type Page } from "@playwright/test";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { CompleteOrderInput } from "../../packages/contracts/src";

export const prefix = "gastronomy-local-pilot-resilience-";
export const business = "Café Jacarandá · QA";
const nativeModule = createRequire(join(process.cwd(), "packages/database/package.json")).resolve(
  "better-sqlite3-multiple-ciphers",
);

export function checkProfile(dir: string) {
  if (dirname(resolve(dir)) !== resolve(tmpdir()) || !basename(dir).startsWith(prefix)) {
    throw new Error("Expected a disposable local pilot profile");
  }
}

// Use signed leases from our own loopback authority. Never contact a hosted
// service, send mail, copy a device identity or change Windows network settings.
export async function pilot(source: string, target: string) {
  const { createLicenseServer } = await import("../../apps/licensing-service/dist/server.js");
  const keys = generateKeyPairSync("ed25519");
  const adminToken = randomBytes(32).toString("hex");
  const authority = createLicenseServer({
    dbPath: join(source, "qa-authority.sqlite"),
    adminToken,
    privateKey: keys.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  });
  try {
    await new Promise<void>((done) => authority.server.listen(0, "127.0.0.1", done));
    const origin = "http://127.0.0.1:" + (authority.server.address() as { port: number }).port;
    async function post(path: string, body: unknown) {
      const response = await fetch(origin + path, {
        method: "POST",
        redirect: "error",
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", authorization: "Bearer " + adminToken },
      });
      expect(response.ok).toBe(true);
      return response.json();
    }
    async function issue(profile: string, email: string) {
      const account = { email, password: randomBytes(18).toString("hex") };
      const { license } = await post("/admin/licenses", {
        businessName: business,
        paidThrough: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      });
      await post("/admin/accounts", { ...account, licenseId: license.id });
      await writeFile(
        join(profile, "local-license-config.json"),
        JSON.stringify({
          serverUrl: origin,
          publicKey: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
        }),
      );
      return account;
    }
    const original = await issue(source, "caja-origen@example.test");
    const replacement = await issue(target, "caja-destino@example.test");
    return { origin, original, replacement, stop: () => authority.close() };
  } catch (error) {
    authority.close();
    throw error;
  }
}

export function pilotLaunchOptions(profile: string, origin: string, emptyCatalog = false, stagedApp?: string) {
  checkProfile(profile);
  if (stagedApp && (
    dirname(resolve(stagedApp)) !== resolve("apps/desktop-shell/.test-tmp") ||
    !/^windows-upgrade-[a-zA-Z0-9_-]+$/.test(basename(stagedApp)) ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)
  )) throw Error("Expected a staged QA app and loopback authority");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key, value]) => !/^GASTRONOMY_/i.test(key) && value !== undefined),
  ) as Record<string, string>;
  return {
    cwd: process.cwd(),
    args: [stagedApp ?? "apps/desktop-shell", "--disable-background-networking", "--user-data-dir=" + profile,
      ...(stagedApp ? ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"] : [])],
    env: {
      ...env,
      GASTRONOMY_E2E_BACKGROUND: "1",
      GASTRONOMY_LOCAL_PILOT: "1",
      ...(emptyCatalog ? { GASTRONOMY_DEV_EMPTY_CATALOG: "1" } : {}),
      GASTRONOMY_WEB_PROVISION_URL: origin,
      GASTRONOMY_WAITER_PROVISION_URL: origin,
    },
  };
}

export async function launch(profile: string, origin: string, offline: boolean, emptyCatalog = false, stagedApp?: string) {
  const app = await _electron.launch(pilotLaunchOptions(profile, origin, emptyCatalog, stagedApp));
  try {
    const page = await app.firstWindow();
    if (stagedApp) expect(await app.evaluate(({ app }) => app.getAppPath())).toBe(stagedApp);
    await page.waitForFunction(() => typeof window.gastronomy?.getLicenseStatus === "function");
    const pid = await app.evaluate(({ app }, profile) => {
      if (
        app.isPackaged ||
        app.getPath("userData") !== profile ||
        !process.argv.includes("--user-data-dir=" + profile) ||
        !app.getAppMetrics().some((m) => m.pid === process.pid && m.type === "Browser")
      )
        throw Error("Wrong test process");
      return process.pid;
    }, profile);
    if (offline) {
      await page.context().setOffline(true);
      expect(await page.evaluate(() => navigator.onLine)).toBe(false);
      const status = await page.evaluate(() => window.gastronomy.refreshLicense());
      expect(status).toMatchObject({
        state: "ACTIVE",
        canOperate: true,
        businessSession: "SIGNED_IN",
        verificationFailed: true,
      });
      await expect(page.getByRole("link", { name: "Caja", exact: true })).toBeVisible();
    }
    return { app, page, profile, pid };
  } catch (error) {
    await app.close();
    throw error;
  }
}
export type Pos = Awaited<ReturnType<typeof launch>>;

export async function stop({ app, page }: Pos) {
  if (page.isClosed()) return;
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.destroy()));
  await app.close();
}

export async function cutPower({ app, profile, pid }: Pos) {
  // The Windows launcher may have a different PID. Only the verified
  // temporary Electron instance terminates itself, never a process by name.
  await Promise.all([
    app.waitForEvent("close", { timeout: 15_000 }),
    expect(
      app.evaluate(
        ({ app }, { profile, pid }) => {
          if (app.isPackaged || app.getPath("userData") !== profile || process.pid !== pid)
            throw Error("Wrong test process");
          process.kill(process.pid, "SIGKILL");
        },
        { profile, pid },
      ),
    ).rejects.toThrow(/closed|destroyed|disconnected/i),
  ]);
}

export async function activate(page: Page, account: { email: string; password: string }) {
  const state = await page.evaluate((input) => window.gastronomy.signInLicenseAccount(input), account);
  expect(state).toMatchObject({ state: "ACTIVE", canOperate: true, account: { email: account.email } });
  await page.evaluate(async () => {
    const api = window.gastronomy;
    await api.setInitialAdminPin({ currentPin: "1234", newPin: "748259" });
    await api.saveTutorialProgress({ version: 1, status: "SKIPPED", stepId: "welcome" });
  });
  await page.reload();
  await expect(page.getByRole("link", { name: "Caja", exact: true })).toBeVisible();
  return state.installationId;
}

// Interrupt the real outer SQLite transaction immediately before or after COMMIT.
// No timers decide when to crash. Both cuts require proof of the sale, its
// drawer entry and its command receipt, and both precede the IPC response.
export async function interruptCharge(pos: Pos, command: CompleteOrderInput, stage: "before" | "after") {
  const { app, page, profile } = pos;
  const marker = join(profile, "qa-" + stage + ".json");
  await app.evaluate(
    ({ app }, { nativeModule, marker, orderId, key, stage, pid }) => {
      const path = process.getBuiltinModule("path");
      const fs = process.getBuiltinModule("fs");
      if (app.isPackaged || process.pid !== pid || path.dirname(marker) !== app.getPath("userData"))
        throw Error("Wrong test profile");
      const Database = process.getBuiltinModule("module").createRequire(nativeModule)(nativeModule);
      const transact = Database.prototype.transaction;
      Database.prototype.transaction = function (work: (...args: unknown[]) => unknown) {
        const db = this;
        if (db.name !== path.join(app.getPath("userData"), "gastronomy.sqlite") || db.inTransaction)
          return transact.call(db, work);
        function interruptAt(result: unknown, point: string) {
          // completeOrder's durable result is the order ID, not the DTO.
          if (result !== orderId || point !== stage) return;
          const count = (sql: string, value: string) => db.prepare(sql).get(value).n;
          fs.writeFileSync(
            marker,
            JSON.stringify({
              inTransaction: db.inTransaction,
              payments: count("SELECT COUNT(*) AS n FROM payments WHERE order_id=?", orderId),
              sales: count(
                "SELECT COUNT(*) AS n FROM cash_movements WHERE type='SALE' AND order_id=?",
                orderId,
              ),
              receipts: count("SELECT COUNT(*) AS n FROM command_receipts WHERE idempotency_key=?", key),
            }),
            { flag: "wx" },
          );
          process.kill(process.pid, "SIGKILL");
        }
        const commit = transact.call(db, function (this: unknown, ...args: unknown[]) {
          const result = work.apply(this, args);
          interruptAt(result, "before");
          return result;
        });
        return new Proxy(commit, {
          apply(fn, self, args) {
            const result = Reflect.apply(fn, self, args);
            interruptAt(result, "after");
            return result;
          },
        });
      };
    },
    { nativeModule, marker, orderId: command.orderId, key: command.idempotencyKey!, stage, pid: pos.pid },
  );
  await Promise.all([
    app.waitForEvent("close", { timeout: 15_000 }),
    expect(page.evaluate((input) => window.gastronomy.completeOrder(input), command)).rejects.toThrow(
      /closed|destroyed|disconnected/i,
    ),
  ]);
  expect(JSON.parse(await readFile(marker, "utf8"))).toEqual({
    inTransaction: stage === "before",
    payments: 1,
    sales: 1,
    receipts: 1,
  });
}

// Replace only the native file selection and confirmation. Use the actual
// backup, validation, recovery copy, replacement and renderer reload paths.
export async function selectCopy(pos: Pos, file: string, save: boolean, mediaProfile?: string) {
  checkProfile(pos.profile);
  if (mediaProfile) checkProfile(mediaProfile);
  await pos.app.evaluate(
    ({ app, dialog }, { profile, file, save, mediaProfile }) => {
      const path = process.getBuiltinModule("path");
      const drive = mediaProfile && path.join(mediaProfile, "qa-usb");
      const allowed = drive
        ? !save && (path.resolve(file) === drive || path.dirname(path.resolve(file)) === drive)
        : path.dirname(path.resolve(file)) === profile;
      if (app.getPath("userData") !== profile || !allowed)
        throw Error("File outside QA profile");
      if (save) {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
      } else {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
        dialog.showMessageBox = async (...args: unknown[]) => {
          const details = args.at(-1) as { type: string; buttons: string[] };
          const confirm = details.type === "warning" && details.buttons[1] === "Restaurar copia";
          return { response: confirm ? 1 : 0, checkboxChecked: false };
        };
      }
    },
    { profile: pos.profile, file, save, mediaProfile },
  );
}

export async function checkRecovery(pos: Pos, previous: string) {
  expect(
    await pos.app.evaluate(
      (_, { previous, nativeModule }) => {
        const Database = process.getBuiltinModule("module").createRequire(nativeModule)(nativeModule);
        const db = new Database(previous, { readonly: true, fileMustExist: true });
        try {
          return (
            db.pragma("integrity_check", { simple: true }) === "ok" &&
            db.prepare("SELECT COUNT(*) AS n FROM customers WHERE name=?").get("Sólo en destino").n === 1
          );
        } finally {
          db.close();
        }
      },
      { previous, nativeModule },
    ),
  ).toBe(true);
}
