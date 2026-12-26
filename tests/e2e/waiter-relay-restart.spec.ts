import { expect } from "@playwright/test";
import { test, recognized, queueRavioli, reviewRavioli } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });

for (const revoked of [false, true]) {
  test("reinicio de servicio con el teléfono cerrado y una tanda en espera: " +
    (revoked ? "baja durante el corte" : "continúa el mismo turno"), async ({ page, context, turn }) => {
      await turn.enter(page, 0);
      await recognized(page, 0);
      const before = await turn.devices();
      expect(before).toHaveLength(1);
      await queueRavioli(page);
      await page.close();
      await context.clearCookies();
      expect(turn.traffic.sends).toHaveLength(0);
      turn.setRelayOutage(true);
      if (revoked) {
        await turn.pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), before[0]!.id);
      }
      await turn.restartRelay();
      expect(await turn.slips()).toHaveLength(0);
      turn.setRelayOutage(false);
      await context.setOffline(false);
      const next = await context.newPage();
      await next.goto(turn.origin + "/waiter");
      if (revoked) {
        await expect(next.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 25000 });
        await expect(next.locator("#app")).toBeHidden();
        expect(await turn.devices()).toEqual([]);
        expect(turn.traffic.sends).toHaveLength(0);
        expect(await turn.slips()).toHaveLength(0);
      } else {
        await recognized(next, 0);
        await expect.poll(async () => (await turn.slips()).length, { timeout: 25000 }).toBe(1);
        expect(await turn.devices()).toEqual(before);
        expect(await turn.slips()).toMatchObject([{ table: 41, lines: [{ name: "QA Ravioles", quantity: 1 }] }]);
        expect(turn.traffic.sends).toHaveLength(1);
      }
      expect(turn.traffic.pairs).toBe(1);
      expect(await turn.pos.evaluate(() => window.gastronomy.listDelayedWaiterBatches())).toEqual([]);
    });
}

test("reinicio entre el inicio y la confirmación de la recuperación del teléfono", async ({ page, context, turn }) => {
  await turn.enter(page, 0);
  await recognized(page, 0);
  const before = await turn.devices();
  await page.close();
  await context.clearCookies();
  const next = await context.newPage();
  const replies: number[] = [];
  let rebooted = false;
  next.on("response", reply => {
    if (reply.url() === turn.origin + "/v1/waiter/recovery") replies.push(reply.status());
  });
  await next.route("**/v1/waiter/recovery", async route => {
    if (!rebooted) {
      rebooted = true;
      await turn.restartRelay();
    }
    await route.continue();
  });
  await next.goto(turn.origin + "/waiter");
  await recognized(next, 0);
  expect(replies).toEqual([409, 200]);
  expect(await turn.devices()).toEqual(before);
  expect(turn.traffic.pairs).toBe(1);
});

test("reinicio después de imprimir pero antes de entregar la respuesta al teléfono", async ({ page, turn }) => {
  await turn.enter(page, 0);
  await recognized(page, 0);
  const before = await turn.devices();
  await reviewRavioli(page);
  let restarted = false;
  await page.route("**/v1/waiter/rpc", async route => {
    if (route.request().postDataJSON().method !== "waiter.submitBatch" || restarted) return route.continue();
    const reply = await route.fetch();
    expect(reply.status()).toBe(202);
    await expect.poll(async () => (await turn.slips()).length, { timeout: 10000 }).toBe(1);
    await turn.restartRelay();
    restarted = true;
    await route.abort("connectionreset");
  });
  await page.locator("#send").click();
  await expect.poll(() => restarted, { timeout: 16000 }).toBe(true);
  await expect(page.locator("#printCard")).toBeVisible({ timeout: 25000 });
  await recognized(page, 0);
  expect(turn.traffic.sends).toHaveLength(1);
  expect(turn.traffic.lookups).toContain(turn.traffic.sends[0]);
  expect(turn.traffic.pairs).toBe(1);
  expect(await turn.devices()).toEqual(before);
  expect(await turn.slips()).toMatchObject([{ table: 41, lines: [{ name: "QA Ravioles", quantity: 1 }] }]);
});
