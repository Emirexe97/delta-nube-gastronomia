import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";
import { localLab, prepare } from "./rush-lab";
import { queueRavioli, recognized, reviewRavioli } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });
test.setTimeout(145_000);

type Lab = Awaited<ReturnType<typeof localLab>>;

function traffic(context: BrowserContext, origin: string) {
  const counts = { pairs: 0, sends: [] as string[] };
  context.on("request", request => {
    if (request.method() !== "POST") return;
    if (request.url() === origin + "/v1/waiter/pair") counts.pairs++;
    if (request.url() === origin + "/v1/waiter/rpc") {
      const { method, params } = request.postDataJSON();
      if (method === "waiter.submitBatch") counts.sends.push(params.requestId);
    }
  });
  return counts;
}

async function devices(lab: Lab) {
  return lab.pos.evaluate(async () => (await window.gastronomy.getWaiterDeskStatus()).sessions
    .map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
}

async function invitation(lab: Lab, waiterId: string) {
  const qr = await lab.pos.evaluate(id => window.gastronomy.issueWaiterQr({ waiterId: id }), waiterId);
  const url = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
  if (!url?.startsWith(lab.origin + "/waiter#")) throw new Error("Se esperaba un QR local.");
  return url;
}

async function pair(page: Page, url: string, pin: string) {
  await page.goto(url);
  await page.locator("#pin").fill(pin);
  await page.locator("#pairSubmit").click();
}

async function reopen(context: BrowserContext, origin: string) {
  const page = await context.newPage();
  await page.goto(origin + "/waiter");
  return page;
}

async function restartPos(lab: Lab, operator: string) {
  const oldPid = lab.app.process().pid;
  await lab.restartPos();
  expect(lab.app.process().pid).toBeTruthy();
  expect(lab.app.process().pid).not.toBe(oldPid);
  // The POS operator may be locked on startup; this is not a waiter login.
  if ((await lab.pos.evaluate(() => window.gastronomy.getOperatorSession!())).locked) {
    await lab.pos.evaluate(userId => window.gastronomy.switchOperator!({ userId, pin: "748259" }), operator);
  }
}

for (const mode of ["caja-y-servicio", "tanda-en-espera", "respuesta-perdida", "respuesta-y-servicio"] as const) {
  test("reinicio de caja conserva el turno y la tanda: " + mode, async ({ page, context }) => {
    const lab = await localLab({ restartRecovery: true });
    const counts = traffic(context, lab.origin);
    const lost = mode.startsWith("respuesta");
    try {
      const { staff, session } = await prepare(lab.pos);
      const operator = await lab.pos.evaluate(async () => (await window.gastronomy.bootstrap()).currentUser.id);
      await pair(page, await invitation(lab, staff[0]!.id), staff[0]!.pin);
      await recognized(page, 0);
      const before = await devices(lab);
      expect(before).toHaveLength(1);

      if (mode === "tanda-en-espera") {
        await queueRavioli(page);
      } else if (lost) {
        await reviewRavioli(page);
        lab.setResponseLoss(true);
        await page.locator("#send").click();
        await expect.poll(async () => (await lab.slips()).length, { timeout: 20_000 }).toBe(1);
        await expect.poll(lab.droppedResponses, { timeout: 10_000 }).toBeGreaterThan(0);
      }
      await context.setOffline(true);
      await page.close();
      await context.clearCookies();
      lab.setRelayOutage(true);
      await restartPos(lab, operator);
      if (mode !== "respuesta-perdida") await lab.restartRelay();
      lab.setResponseLoss(false);
      expect(await lab.pos.evaluate(async () => (await window.gastronomy.bootstrap()).cashSession?.id)).toBe(session);
      await context.setOffline(false);
      lab.setRelayOutage(false);
      const next = await reopen(context, lab.origin);
      await recognized(next, 0);
      expect(await devices(lab)).toEqual(before);
      if (mode !== "caja-y-servicio") {
        await expect.poll(async () => (await lab.slips()).length, { timeout: 25_000 }).toBe(1);
        expect(await lab.slips()).toMatchObject([{ table: 41, lines: [{ name: "QA Ravioles", quantity: 1 }] }]);
        await expect(next.locator("#printCard")).toBeVisible({ timeout: 25_000 });
      }
      expect(counts.pairs).toBe(1);
      expect(counts.sends).toHaveLength(mode === "caja-y-servicio" ? 0 : 1);
      expect(await lab.slips()).toHaveLength(mode === "caja-y-servicio" ? 0 : 1);
      expect(await lab.pos.evaluate(() => window.gastronomy.listDelayedWaiterBatches())).toEqual([]);
      await next.close();
    } finally {
      await lab.close();
    }
  });
}

for (const mode of ["solo-red", "reinicio-caja", "reinicio-servicio"] as const) {
  test("recupera la aprobación sin otro QR ni PIN: " + mode, async ({ page, context }) => {
    const lab = await localLab({ restartRecovery: true });
    const counts = traffic(context, lab.origin);
    try {
      const { staff, session } = await prepare(lab.pos);
      const operator = await lab.pos.evaluate(async () => (await window.gastronomy.bootstrap()).currentUser.id);
      lab.setResponseLoss(true);
      await pair(page, await invitation(lab, staff[0]!.id), staff[0]!.pin);
      await expect.poll(lab.droppedResponses, { timeout: 20_000 }).toBeGreaterThan(0);
      const before = await devices(lab);
      expect(before).toHaveLength(1);
      expect((await context.cookies()).some(c => c.name === "waiter_session")).toBe(false);
      await page.close();
      lab.setRelayOutage(true);
      if (mode === "reinicio-caja") {
        await restartPos(lab, operator);
        expect(await lab.pos.evaluate(async () => (await window.gastronomy.bootstrap()).cashSession?.id)).toBe(session);
      }
      if (mode === "reinicio-servicio") await lab.restartRelay();
      lab.setResponseLoss(false);
      lab.setRelayOutage(false);
      const next = await reopen(context, lab.origin);
      // A clean tab must recover by itself: no reload, QR scan, PIN or retry click.
      await recognized(next, 0);
      expect(await devices(lab)).toEqual(before);
      expect(counts.pairs).toBe(1);
      expect(counts.sends).toHaveLength(0);
      expect(await lab.slips()).toHaveLength(0);
      await next.close();
    } finally {
      await lab.close();
    }
  });
}
