import { _electron, expect, type ElectronApplication, type Page } from "@playwright/test";
import type { DesktopApi } from "../../packages/contracts/src";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, basename, dirname, resolve } from "node:path";
import { createServer, type AddressInfo } from "node:net";
import { launchConfiguredPos } from "./pos-fixture";

export type Line = { name: string; quantity: number };
export type Slip = {
  device: string;
  table: number;
  order: number;
  at: number;
  lines: Line[];
};
export const kitchen = "Cocina simulada",
  bill = "Caja simulada";

export async function localLab(options: { restartRecovery?: boolean } = {}) {
  const { createOrdersServer } =
    await import("../../apps/orders-service/dist/server.js");
  const probe = createServer();
  await new Promise<void>((ok) => probe.listen(0, "127.0.0.1", ok));
  const port = (probe.address() as AddressInfo).port;
  await new Promise<void>((ok) => probe.close(() => ok()));
  const origin = "http://127.0.0.1:" + port;
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-rush-"));
  const installationId = randomUUID(),
    receive = randomBytes(32).toString("base64url");
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const config = {
    dbPath: join(dir, "remote.sqlite"),
    waiterPublicBaseUrl: origin + "/",
    stores: [
      {
        id: "pilot",
        receiveInstallationId: installationId,
        receiveTokenHash: hash(receive),
        whatsappNumber: "5491111111111",
        sites: [{ id: "shop", submitTokenHash: hash(randomUUID()) }],
      },
    ],
  };
  const accepted: number[] = [];
  let relayOutage = false;
  const rejected: {
    waiter: number;
    table?: number;
    method: string;
    status: number;
    error?: string;
    accepted: number;
    at: number;
  }[] = [];
  let dropResponses = false;
  let droppedResponses = 0;
  const archivedSlips: Slip[] = [];
  function createRelay() {
    const instance = createOrdersServer(config);
    if (options.restartRecovery) {
      // POS has processed the request before posting its reply. Lose that reply
      // before the relay receives it, just as if the connection failed in flight.
      const handlers = instance.server.listeners("request");
      instance.server.removeAllListeners("request");
      instance.server.on("request", (req, res) => {
        if (dropResponses && req.method === "POST" &&
            /^\/v1\/waiter\/terminal\/requests\/[0-9a-f-]{36}\/response$/.test(req.url ?? "")) {
          droppedResponses++;
          res.writeHead(503);
          res.end();
          return;
        }
        for (const handler of handlers) handler.call(instance.server, req, res);
      });
    }
    instance.server.on("connection", socket => { if (relayOutage) socket.destroy(); });
    instance.server.on("request", (req, res) => {
      if (
        req.method === "POST" &&
        ["/v1/waiter/rpc", "/v1/waiter/pair"].includes(req.url ?? "")
      )
        res.on("finish", () => {
          if (res.statusCode === 202) accepted.push(Date.now());
        });
    });
    return instance;
  }
  let service = createRelay();
  const listen = () => new Promise<void>((ok, reject) => {
    service.server.once("error", reject);
    service.server.listen(port, "127.0.0.1", ok);
  });
  let app: ElectronApplication | undefined;
  const close = async () => {
    try {
      if (app) {
        await app
          .evaluate(({ BrowserWindow }) =>
            BrowserWindow.getAllWindows().forEach((w) => w.destroy()),
          )
          .catch(() => {});
        await app.close();
      }
    } finally {
      await service.close();
      if (
        dirname(resolve(dir)) === resolve(tmpdir()) &&
        basename(dir).startsWith("gastronomy-rush-")
      )
        await rm(dir, {
          recursive: true,
          force: true,
          maxRetries: 5,
          retryDelay: 300,
        });
    }
  };
  try {
    await listen();
    await writeFile(
      join(dir, "license-state.json"),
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
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (v): v is [string, string] =>
          !/^GASTRONOMY_/i.test(v[0]) && typeof v[1] === "string",
      ),
    );
    const launch = async (restart = false) => {
      app = await (restart ? _electron.launch.bind(_electron) : launchConfiguredPos)({
        args: [
          "apps/desktop-shell",
          "--disable-background-networking",
          "--user-data-dir=" + dir,
        ],
        env: {
          ...env,
          GASTRONOMY_E2E_BACKGROUND: "1",
          GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
          GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
          GASTRONOMY_WEB_ORDERS_URL: origin,
          GASTRONOMY_WEB_ORDERS_STORE_ID: "pilot",
          GASTRONOMY_WEB_ORDERS_TOKEN: receive,
        },
      });
      await app.evaluate(
        ({ app, BrowserWindow }, { dir, kitchen, bill }) => {
          if (app.isPackaged || app.getPath("userData") !== dir)
            throw Error("Se requiere un perfil temporal sin instalar.");
          const slips: Slip[] = [];
          (app as any).__qaSlips = slips;
          const install = (win: Electron.BrowserWindow) => {
            const wc = win.webContents;
            wc.getPrintersAsync = async () =>
              [kitchen, bill].map((name) => ({
                name,
                isDefault: false,
                status: 0,
              })) as any;
            wc.print = (opts, cb) => {
              const device = opts?.deviceName;
              if (
                !device ||
                ![kitchen, bill].includes(device) ||
                opts?.copies !== 1
              )
                return cb?.(false, "Destino o copias no previstos");
              void wc
                .executeJavaScript(
                  `(() => ({
              table: Number(document.querySelector(".meta").textContent.match(/MESA ([0-9]+)/)?.[1]),
              order: Number(document.querySelector(".meta").textContent.match(/PEDIDO #([0-9]+)/)?.[1]),
              lines: Array.from(document.querySelectorAll(".item .product"), el => ({
                name: el.querySelector("strong:not(.quantity)").textContent,
                quantity: Number(el.querySelector(".quantity").textContent.replace("×",""))
              }))
            }))()`,
                )
                .then(
                  (parsed) => {
                    slips.push({ ...parsed, device, at: Date.now() });
                    cb?.(true, "");
                  },
                  () => cb?.(false, "No se pudo leer el ticket de prueba"),
                );
            };
          };
          BrowserWindow.getAllWindows().forEach(install);
          app.on("browser-window-created", (_, win) => install(win));
        },
        { dir, kitchen, bill },
      );
      const windowPos = await app.firstWindow();
      if (restart) await windowPos.waitForFunction(() => typeof window.gastronomy?.switchOperator === "function");
      return windowPos;
    };
    let pos = await launch();
    return {
      get app() { return app!; },
      get pos() { return pos; },
      origin,
      close,
      accepted,
      rejected,
      dbFile: join(dir, "gastronomy.sqlite"),
      async restartRelay() {
        // Reopen the same on-disk SQLite store and origin with no in-memory
        // receipts or connections. The desktop and the phone stay running.
        service.server.closeAllConnections();
        await service.close();
        service = createRelay();
        await listen();
      },
      setRelayOutage(value: boolean) {
        relayOutage = value;
        if (value) service.server.closeAllConnections();
      },
      setResponseLoss(value: boolean) {
        if (!options.restartRecovery) throw new Error("La p\u00e9rdida de respuestas requiere el laboratorio de reinicio.");
        dropResponses = value;
      },
      droppedResponses: () => droppedResponses,
      async restartPos() {
        if (!options.restartRecovery) throw new Error("El reinicio requiere el laboratorio de reinicio.");
        if (!app) throw new Error("La caja no est\u00e1 iniciada.");
        archivedSlips.push(...await app.evaluate(({ app }) => (app as any).__qaSlips as Slip[]));
        await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(w => w.destroy())).catch(() => {});
        await app.close();
        app = undefined;
        pos = await launch(true);
      },
      slips: async () => options.restartRecovery
        ? [...archivedSlips, ...(app ? await app.evaluate(({ app }) => (app as any).__qaSlips as Slip[]) : [])]
        : app!.evaluate(({ app }) => (app as any).__qaSlips as Slip[]),
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export async function prepare(pos: Page, large = false) {
  const state = await pos.evaluate(
    async ({ kitchen, bill, large }) => {
      const api: DesktopApi = window.gastronomy;
      const { settings, categories, currentUser } = await api.bootstrap();
      await api.saveSettings({
        ...settings,
        businessName: "Viernes QA",
        printing: {
          ...settings.printing,
          kitchen: {
            ...settings.printing.kitchen,
            mode: "SYSTEM_DIRECT",
            deviceName: kitchen,
            copies: 1,
            autoPaper: false,
          },
          bill: {
            ...settings.printing.bill,
            mode: "SYSTEM_DIRECT",
            deviceName: bill,
            copies: 1,
            autoPaper: false,
          },
        },
      });
      await api.createDriver({
        fullName: "Repartidor de prueba",
        authorizerPin: "748259",
      });
      const staff = [];
      for (let i = 0; i < (large ? 10 : 5); i++) {
        const pin = String(74291 + i);
        const user = await api.createUser({
          fullName: "Mozo QA " + (i + 1),
          roleCode: "WAITER",
          pin,
          authorizerPin: "748259",
        });
        staff.push({ id: user.id, pin });
      }
      const products = [];
      for (const [i, name] of [
        "Ravioles",
        "Tortilla",
        "Ensalada",
        "Limonada",
        "Flan",
        "Cafe",
        "Pollo",
        "Sopa",
        "Gaseosa",
        "Helado",
      ].entries()) {
        const price = (1600 + i * 350) * 100;
        const saved = await api.createProduct({
          categoryId: categories.find((c) => c.name === "Otros")!.id,
          name: "QA " + name,
          prices: [
            { priceListCode: "SALON", amountMinor: price },
            { priceListCode: "TAKEAWAY", amountMinor: price },
            { priceListCode: "DELIVERY", amountMinor: price },
          ],
        });
        products.push({ id: saved.id, name: "QA " + name, price });
      }
      const tables: Record<number, string> = {};
      for (const number of [
        ...Array.from({ length: large ? 50 : 25 }, (_, i) => 41 + i),
        ...(large ? [91, 92] : [81, 82]),
      ])
        tables[number] = (await api.ensureTable({ number })).id;
      await api.switchOperator!({ userId: currentUser.id, pin: "748259" });
      const opening = 5000000;
      const cash = await api.openCashSession({ openingAmountMinor: opening });
      return { staff, products, tables, opening, session: cash.id };
    },
    { kitchen, bill, large },
  );
  await pos.reload();
  await expect(
    pos.getByRole("link", { name: "Salón", exact: true }),
  ).toBeVisible();
  expect(
    (await pos.evaluate(() => window.gastronomy.getWaiterDeskStatus()))
      .printerReady,
  ).toBe(true);
  return state;
}

export async function sampleResources(app: ElectronApplication) {
  await app.evaluate(({ app }) => {
    const samples: { cpu: number; mib: number }[] = [];
    function sample() {
      const data = app.getAppMetrics();
      samples.push({
        cpu: data.reduce((n, p) => n + p.cpu.percentCPUUsage, 0),
        mib: data.reduce((n, p) => n + (p.memory.privateBytes ?? 0), 0) / 1024,
      });
    }
    sample();
    (app as any).__qaMeter = { samples, timer: setInterval(sample, 500) };
  });
  return () =>
    app.evaluate(({ app }) => {
      const { timer, samples } = (app as any).__qaMeter as {
        timer: ReturnType<typeof setInterval>;
        samples: { cpu: number; mib: number }[];
      };
      clearInterval(timer);
      const cpu = samples.slice(1).map((x) => x.cpu);
      return {
        samples: samples.length,
        initialPrivateMiB: Math.round(samples[0]!.mib),
        peakPrivateMiB: Math.round(Math.max(...samples.map((x) => x.mib))),
        endPrivateMiB: Math.round(samples.at(-1)!.mib),
        meanCpuPercent:
          Math.round((cpu.reduce((a, b) => a + b, 0) / cpu.length) * 10) / 10,
        peakCpuPercent: Math.round(Math.max(...cpu) * 10) / 10,
      };
    });
}
