import { test, expect, type ElectronApplication } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { WebStorePolicy } from "@gastronomy/contracts";
import { launchConfiguredPos } from "./pos-fixture";

// No traces with one-time POS credentials, no operator-supplied URLs or profiles.
test.use({ trace: "off", screenshot: "off", viewport: { width: 390, height: 844 } });
test("piloto de horarios: caja temporal, carta, corte, excepciones y acuse", async ({
  page,
}, info) => {
  const mode = process.env.DNG_HOURS_PILOT;
  test.skip(mode !== "local" && mode !== "https", "Se requiere activar el piloto explícitamente.");
  test.setTimeout(550_000);
  const { startHoursPilot } = await import("../../scripts/hosting/temporary-store/hours-pilot.mjs");
  const pilot = await startHoursPilot(mode);
  const { origin, installationId, storeId, receiveToken } = pilot;
  const history: object[] = [];
  let app: ElectronApplication | undefined, profile: string | undefined;
  const log = (result: object) => {
    const record = { at: new Date().toISOString(), ...result };
    history.push(record);
    console.log(JSON.stringify(record));
  };
  try {
    log({ mode, origin });
    const get = (path: string) =>
      page.request.get(origin + path, { maxRedirects: 0, timeout: 15_000, maxRetries: 2 });
    expect((await get("/v1/web-orders?after=0&limit=50")).status()).toBe(403);
    expect((await get("/v1/web-sites")).status()).toBe(404);
    expect(
      (await page.request.post(origin + "/api/checkout", { maxRedirects: 0, data: {} })).status(),
    ).toBe(403);
    type Snapshot = {
      published: boolean;
      revision: number;
      accepting: boolean;
      reason: string;
      snapshot: { products: Array<{ productRef: string }>; policy?: WebStorePolicy };
    };
    const catalog = async (): Promise<Snapshot> => {
      const response = await get("/api/catalog");
      expect(response.status()).toBe(200);
      return response.json();
    };
    expect((await catalog()).published).toBe(false);
    profile = await mkdtemp(join(tmpdir(), "gastronomy-hours-pos-"));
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
    app = await launchConfiguredPos({
      args: ["apps/desktop-shell", "--user-data-dir=" + profile],
      env: {
        ...process.env,
        GASTRONOMY_LOCAL_PILOT: "0",
        GASTRONOMY_WEB_PROVISION_URL: origin,
        GASTRONOMY_WAITER_PROVISION_URL: origin,
        GASTRONOMY_WEB_ORDERS_URL: origin,
        GASTRONOMY_WEB_ORDERS_STORE_ID: storeId,
        GASTRONOMY_WEB_ORDERS_TOKEN: receiveToken,
      },
    });
    const pos = await app.firstWindow();
    const productId = await pos.evaluate(async () => {
      const api = window.gastronomy;
      const cat = await api.createCategory({ name: "Solo pruebas", stockControlEnabled: false });
      const p = await api.createProduct({
        name: "Café de prueba",
        categoryId: cat.id,
        prices: [
          { priceListCode: "TAKEAWAY", amountMinor: 150000 },
          { priceListCode: "DELIVERY", amountMinor: 150000 },
          { priceListCode: "SALON", amountMinor: 150000 },
        ],
      });
      await api.setWebPublication({ productId: p.id, enabled: true });
      return p.id;
    });
    const wait = { timeout: 42_000, intervals: [500, 1000, 2000] };
    let revision = 0;
    await expect
      .poll(async () => {
        const data = await catalog();
        revision = data.revision;
        return data.snapshot.products.map((p: { productRef: string }) => p.productRef);
      }, wait)
      .toEqual([productId]);
    page.on("response", (response) => {
      if (response.url() === origin + "/api/catalog")
        log({ stage: "lectura de la carta en pantalla", http: response.status() });
    });
    page.on("requestfailed", (request) => {
      if (request.url() === origin + "/api/catalog")
        log({ stage: "falló la lectura en pantalla", error: request.failure()?.errorText });
    });
    await page.goto(origin, { waitUntil: "domcontentloaded" });
    const add = page.getByRole("button", { name: "Agregar Café de prueba", exact: true });
    const notice = page.locator("#catalogNotice");
    await expect(add).toBeEnabled({ timeout: 12000 });
    const save = async (stage: string, policy: WebStorePolicy, expected: boolean) => {
      let current!: Snapshot;
      const started = Date.now();
      await pos.evaluate((p) => window.gastronomy.saveWebStorePolicy(p), policy);
      expect(await pos.evaluate(() => window.gastronomy.getWebStorePolicy())).toEqual(policy);
      await expect
        .poll(async () => {
          current = await catalog();
          return {
            changed: current.revision > revision,
            policy: current.snapshot.policy,
            accepting: current.accepting,
          };
        }, wait)
        .toEqual({ changed: true, policy, accepting: expected });
      revision = current.revision;
      log({
        stage,
        revision: current.revision,
        accepting: current.accepting,
        observedMs: Date.now() - started,
        reason: current.reason,
        policy,
      });
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(add).toBeEnabled({ enabled: expected, timeout: 12000 });
      if (!expected) await expect(notice).toContainText(current.reason);
      else await expect(notice).toBeHidden();
      return current;
    };
    const checkout = async (stage: string, code: number, key = randomUUID()) => {
      const response = await page.request.post(origin + "/api/checkout", {
        maxRedirects: 0,
        headers: { "x-pilot-buyer": pilot.buyer, origin, "idempotency-key": key },
        data: {
          schemaVersion: 1,
          currency: "ARS",
          customer: { name: "Cliente Piloto", phone: "1100000000" },
          paymentMethod: "OTHER",
          fulfillment: { type: "TAKEAWAY" },
          deliveryFeeMinor: 0,
          items: [
            { productRef: productId, name: "Café de prueba", quantity: 1, unitPriceMinor: 150000 },
          ],
        },
      });
      expect(response.status()).toBe(code);
      const data = await response.json();
      if (code === 409) expect(data.error).toBe("catalog_changed");
      log({ stage, checkout: code });
      return data.order?.id;
    };
    const local = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(new Date());
    const [date, clock] = local.split(" ");
    const day = new Date(date + "T00:00:00Z").getUTCDay();
    const min = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
    if (min < 4 || min >= 1434)
      throw new Error("Ejecutar a más de seis minutos del cambio de fecha en Argentina.");
    const hhmm = (n: number) =>
      String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
    const first =
      min > 15 * 60 ? { open: "12:00", close: "15:00" } : { open: "00:00", close: hhmm(min - 1) };
    const openAt = hhmm(min + (new Date().getUTCSeconds() < 12 ? 1 : 2));
    const policy: WebStorePolicy = {
      paused: false,
      pauseOffline: false,
      delivery: null,
      upsells: [],
      weeklyHours: [
        { day, ...first },
        { day, open: openAt, close: "00:00" },
      ],
    };
    const gap = await save("corte semanal", policy, false);
    expect(gap.reason).toContain("hoy a las " + openAt);
    await checkout("rechazo en el corte", 409);
    await page.screenshot({ path: info.outputPath("corte.png") });
    if (mode === "https") {
      const publishes = pilot.events.filter((e) => e.action === "publish").length;
      // Wait for the actual boundary instead of polling the public shop for two minutes.
      await sleep(Math.max(0, Date.parse(date + "T" + openAt + ":00-03:00") - Date.now() + 500));
      const reopened = await catalog();
      expect(reopened.accepting).toBe(true);
      expect(reopened.revision).toBe(gap.revision);
      expect(pilot.events.filter((e) => e.action === "publish")).toHaveLength(publishes);
      log({ stage: "reapertura por reloj real sin republicar", revision: gap.revision, openAt });
      // Allow a second automatic 45 s refresh if the first one fails in transit.
      // No focus event, page reload or forced browser request at this boundary.
      await expect(add).toBeEnabled({ timeout: 103_000 });
      await expect(notice).toBeHidden();
      log({ stage: "reapertura automática en pantalla sin recargar" });
      await page.screenshot({ path: info.outputPath("reapertura.png") });
    }
    await save("excepción cerrada", { ...policy, dateExceptions: [{ date, hours: [] }] }, false);
    await checkout("rechazo por feriado", 409);
    await page.screenshot({ path: info.outputPath("feriado.png") });
    const special = {
      ...policy,
      weeklyHours: [{ day, ...first }],
      dateExceptions: [{ date, hours: [first, { open: hhmm(min - 1), close: "00:00" }] }],
    };
    await save("horario especial abierto", special, true);
    const key = randomUUID();
    const accepted = await checkout("horario especial", 201, key);
    expect(accepted).toBeTruthy();
    expect(await checkout("reintento de la misma solicitud", 200, key)).toBe(accepted);
    await expect
      .poll(
        () =>
          pos.evaluate(async () =>
            (await window.gastronomy.listWebOrders()).map((o) => [o.original.id, o.status]),
          ),
        wait,
      )
      .toEqual([[accepted, "PENDING"]]);
    await expect
      .poll(() => pilot.events.some((e) => e.action === "ack" && e.code === 200), wait)
      .toBe(true);
    log({ stage: "solicitud pendiente recibida una vez", ack: 200 });
    await save(
      "retirar excepción y volver al horario semanal",
      { ...policy, weeklyHours: [{ day, ...first }] },
      false,
    );
    await expect
      .poll(
        () => pos.evaluate(async () => (await window.gastronomy.getWebSyncStatus()).state),
        wait,
      )
      .toBe("SYNCED");
    expect(
      await pos.evaluate(async () => (await window.gastronomy.bootstrap()).orders.length),
    ).toBe(0);
    expect(await pos.evaluate(async () => (await window.gastronomy.listWebOrders()).length)).toBe(
      1,
    );
    log({
      stage: "confirmación de recepción en caja",
      webPending: 1,
      posOrders: 0,
      sync: "SYNCED",
      events: pilot.events,
    });
    await writeFile(info.outputPath("horarios.json"), JSON.stringify(history, null, 2));
  } finally {
    try {
      await app?.close();
    } finally {
      await pilot.close();
      if (profile)
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
    }
  }
});
