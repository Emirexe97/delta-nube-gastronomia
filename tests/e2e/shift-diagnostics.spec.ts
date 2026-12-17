import { expect, test, type ElectronApplication } from "@playwright/test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

const prefix = "gastronomy-shift-diagnostics-";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    (item): item is [string, string] =>
      !/^GASTRONOMY_/i.test(item[0]) && typeof item[1] === "string",
  ),
);

async function launch(
  profile: string,
  service?: { origin: string; token: string },
) {
  const url = service?.origin ?? "http://127.0.0.1:1";
  return launchConfiguredPos({
    args: [
      "apps/desktop-shell",
      "--disable-background-networking",
      "--user-data-dir=" + profile,
    ],
    env: {
      ...env,
      GASTRONOMY_E2E_BACKGROUND: "1",
      GASTRONOMY_WEB_ORDERS_URL: service ? url : "",
      GASTRONOMY_WEB_ORDERS_STORE_ID: service ? "turno-qa" : "",
      GASTRONOMY_WEB_ORDERS_TOKEN: service?.token ?? "",
      GASTRONOMY_WEB_PROVISION_URL: url,
      GASTRONOMY_WAITER_PROVISION_URL: url,
    },
  });
}

async function cleanup(profile: string) {
  if (
    dirname(resolve(profile)) !== resolve(tmpdir()) ||
    !basename(profile).startsWith(prefix)
  )
    throw new Error("Perfil fuera del directorio temporal de prueba");
  await rm(profile, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 250,
  });
}

type Mock = { __diag: { reads: number; printed: number; available: boolean } };
test("el encargado diagnostica el turno y una caída sin imprimir ni repetir operaciones; caja no accede", async ({}, info) => {
  test.setTimeout(90000);
  const { createOrdersServer } =
    await import("../../apps/orders-service/dist/server.js");
  // The mobile service checks the complete Host, including the local test port.
  const probe = createServer();
  await new Promise<void>((ok, fail) =>
    probe.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((ok) => probe.close(() => ok()));
  const origin = "http://127.0.0.1:" + port;
  const profile = await mkdtemp(join(tmpdir(), prefix));
  const token = randomBytes(32).toString("hex");
  const installationId = randomUUID();
  const remote = createOrdersServer({
    dbPath: join(profile, "orders-qa.sqlite"),
    waiterPublicBaseUrl: origin,
    stores: [
      {
        id: "turno-qa",
        receiveInstallationId: installationId,
        receiveTokenHash: hash(token),
        whatsappNumber: "5491111111111",
        sites: [
          {
            id: "carta-qa",
            submitTokenHash: hash(randomBytes(32).toString("hex")),
          },
        ],
      },
    ],
  });
  let app: ElectronApplication | undefined;
  try {
    const connect = () =>
      new Promise<void>((ok, fail) => {
        remote.server.once("error", fail);
        remote.server.listen(port, "127.0.0.1", () => {
          remote.server.off("error", fail);
          ok();
        });
      });
    await connect();
    await writeFile(
      join(profile, "license-state.json"),
      JSON.stringify({
        schema: 1,
        installationId,
        token: null,
        lastTrustedTime: 0,
        maxSeenWallClock: Date.now(),
        lastVerifiedAt: null,
        revision: 0,
      }),
    );
    app = await launch(profile, { origin, token });
    const pos = await app.firstWindow();
    await app.evaluate(({ app, BrowserWindow }) => {
      const state: Mock["__diag"] = { reads: 0, printed: 0, available: true };
      (app as unknown as Mock).__diag = state;
      const install = (win: Electron.BrowserWindow) => {
        win.webContents.getPrintersAsync = async () => {
          state.reads++;
          if (!state.available) return [];
          return [
            {
              name: "private-qa",
              isDefault: true,
              displayName: "QA",
              description: "",
              status: 0,
              options: {},
            },
          ];
        };
        win.webContents.print = () => {
          state.printed++;
        };
      };
      app.on("browser-window-created", (_, win) => install(win));
      BrowserWindow.getAllWindows().forEach(install);
    });
    const { manager, cashier } = await pos.evaluate(async () => {
      const api = window.gastronomy;
      const { settings } = await api.bootstrap();
      const manager = await api.createUser({
        fullName: "Encargado de prueba",
        roleCode: "MANAGER",
        pin: "274815",
        authorizerPin: "748259",
      });
      const cashier = await api.createUser({
        fullName: "Cajera de prueba",
        roleCode: "CASHIER",
        pin: "583194",
        authorizerPin: "748259",
      });
      await api.saveSettings({
        ...settings,
        printing: {
          ...settings.printing,
          kitchen: {
            ...settings.printing.kitchen,
            mode: "SYSTEM_DIRECT",
            deviceName: "private-qa",
          },
          bill: {
            ...settings.printing.bill,
            mode: "SYSTEM_DIRECT",
            deviceName: "private-qa",
          },
        },
      });
      await api.openCashSession({ openingAmountMinor: 0 });
      await api.retryWebSync();
      return { manager: manager.id, cashier: cashier.id };
    });
    const openAs = async (userId: string, pin: string) => {
      await pos.evaluate((input) => window.gastronomy.switchOperator!(input), {
        userId,
        pin,
      });
      await pos.reload();
      await pos.getByRole("link", { name: "Resumen", exact: true }).click();
      await expect(
        pos.getByRole("heading", { name: "Resumen del turno" }),
      ).toBeVisible();
    };
    await openAs(manager, "274815");
    const open = pos.getByRole("button", { name: "Diagnóstico del turno" });
    await expect(open).toBeVisible();
    const driver = () =>
      app!.evaluate(({ app }) => (app as unknown as Mock).__diag);
    expect((await driver()).reads).toBe(0);
    const read = () =>
      pos.evaluate(() => window.gastronomy.getShiftDiagnostics!());
    await expect
      .poll(async () => (await read()).mobile?.lastCheckedAt)
      .toBeTruthy();
    const before = await read();
    expect(before.inbox?.reception.state).toBe("CURRENT");
    expect(JSON.stringify(before)).not.toMatch(
      /private-qa|lastFile|"directory"|token|http:|sessionId|Encargado de prueba/i,
    );
    await open.click();
    const dialog = pos.getByRole("dialog", { name: "Diagnóstico del turno" });
    await expect(dialog.getByRole("listitem")).toHaveCount(5);
    await expect(dialog).toContainText("Detectadas");
    await expect(dialog).toContainText("Con respuesta");
    await expect(dialog).toContainText("Sincronizada");
    await expect(dialog).toContainText("Pendientes en caja: 0");
    await pos.screenshot({
      path: info.outputPath("diagnostico-turno.png"),
      animations: "disabled",
    });
    await dialog.getByRole("link", { name: "Ver bandeja" }).click();
    await expect(pos.getByRole("tab", { name: /Pedidos web/ })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await pos.getByRole("link", { name: "Resumen", exact: true }).click();
    await open.click();
    await expect(dialog).toContainText("Detectadas");
    await app.evaluate(({ app }) => {
      (app as unknown as Mock).__diag.available = false;
    });
    await new Promise<void>((ok) => {
      remote.server.close(() => ok());
      remote.server.closeAllConnections();
    });
    await pos.evaluate(() => window.gastronomy.retryWebSync());
    await expect
      .poll(async () => (await read()).mobile?.failed, { timeout: 10000 })
      .toBe(true);
    await dialog.getByRole("button", { name: "Actualizar" }).click();
    await expect(dialog).toContainText("Sin conexión");
    await expect(dialog).toContainText("sin impresoras detectadas");
    await expect(dialog).toContainText("Sin sincronizar");
    await expect(dialog).toContainText("Sin actualizar");
    await expect(dialog).not.toContainText("Pendientes en caja: 0");
    await pos.screenshot({
      path: info.outputPath("diagnostico-corte.png"),
      animations: "disabled",
    });
    const after = await read();
    expect(after.inbox?.reception.lastCheckedAt).toBeTruthy();
    expect(after.backup).toEqual(before.backup);
    await connect();
    await app.evaluate(({ app }) => {
      (app as unknown as Mock).__diag.available = true;
    });
    await pos.evaluate(() => window.gastronomy.retryWebSync());
    await expect
      .poll(async () => (await read()).mobile?.failed, { timeout: 10000 })
      .toBe(false);
    await dialog.getByRole("button", { name: "Actualizar" }).click();
    await expect(dialog).toContainText("Sin alertas detectadas");
    await expect(dialog).toContainText("Con respuesta");
    await expect(dialog).toContainText("Pendientes en caja: 0");
    await expect(dialog).toContainText("Detectadas");
    expect((await driver()).printed).toBe(0);
    expect(
      await pos.evaluate(
        async () => (await window.gastronomy.bootstrap()).orders.length,
      ),
    ).toBe(0);
    await dialog.getByRole("link", { name: "Impresión" }).click();
    await expect(pos.getByRole("tab", { name: "Impresión" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    // Opening settings starts an independent OS scan. The POS correctly
    // refuses operator changes until that desktop operation has finished.
    await expect(pos.getByTestId("refresh-printers")).toBeEnabled();
    await openAs(cashier, "583194");
    await expect(open).toHaveCount(0);
    await expect(read()).rejects.toThrow(/permiso/i);
  } finally {
    try {
      await app?.close();
    } finally {
      await remote.close();
      await cleanup(profile);
    }
  }
});

test("caja cerrada, servicio sin vincular, lecturas parciales y fallo de actualización", async () => {
  const profile = await mkdtemp(join(tmpdir(), prefix));
  let app: ElectronApplication | undefined;
  try {
    app = await launch(profile);
    const pos = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows())
        win.webContents.getPrintersAsync = async () => {
          throw new Error("privado");
        };
    });
    await pos.getByRole("link", { name: "Resumen", exact: true }).click();
    const trigger = pos.getByRole("button", { name: "Diagnóstico del turno" });
    await trigger.click();
    const dialog = pos.getByRole("dialog", { name: "Diagnóstico del turno" });
    await expect(dialog).toContainText("Caja cerrada");
    await expect(dialog).toContainText("Sin datos");
    await expect(dialog).toContainText("Sin vincular");
    await expect(dialog).not.toContainText("Pendientes en caja: 0");
    await expect(dialog).not.toContainText("privado");
    await pos.setViewportSize({ width: 500, height: 700 });
    await expect(dialog.getByRole("listitem")).toHaveCount(5);
    expect(
      await dialog
        .getByRole("listitem")
        .evaluateAll((rows) =>
          rows.every(
            (row) =>
              row.scrollWidth <= row.clientWidth &&
              row.getBoundingClientRect().right <= window.innerWidth,
          ),
        ),
    ).toBe(true);
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler("gastronomy:getShiftDiagnostics");
      ipcMain.handle("gastronomy:getShiftDiagnostics", () => {
        throw new Error("privado");
      });
    });
    await dialog.getByRole("button", { name: "Actualizar" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByRole("listitem")).toHaveCount(0);
    await expect(dialog).not.toContainText("privado");
    await pos.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  } finally {
    try {
      await app?.close();
    } finally {
      await cleanup(profile);
    }
  }
});
