import { expect } from "@playwright/test";
import { test, recognized } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });

test("un latido lento no desconecta al mozo; una caída real sí", async ({ page, turn }) => {
  test.setTimeout(120_000);
  let delayed = false, delayFinished = false, down = false, probeId = "", probeCompleted = false;
  await page.addInitScript(() => {
    const history: string[] = [];
    (window as unknown as { connectionHistory: string[] }).connectionHistory = history;
    new MutationObserver(() => {
      const text = document.getElementById("connection")?.textContent;
      if (text && history[history.length - 1] !== text) history.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  page.on("response", async response => {
    if (!probeId || !response.url().includes("/requests/" + encodeURIComponent(probeId))) return;
    try {
      const body = await response.json();
      if (body.status === "completed" && body.result?.cashSessionId && body.result?.waiter?.id) probeCompleted = true;
    } catch { /* A cancelled poll is not a completed probe. */ }
  });
  await page.route("**/v1/waiter/rpc", async route => {
    const packet = route.request().postDataJSON();
    if (down) { await route.abort("failed"); return; }
    if (!probeId && delayed && packet.method === "waiter.getState" && packet.params?.tablesOnly) {
      const response = await route.fetch();
      if (response.status() === 202) probeId = (await response.json()).requestId;
      await route.fulfill({ response });
      return;
    }
    if (delayed || packet.method !== "waiter.heartbeat") { await route.continue(); return; }
    const response = await route.fetch();
    if (response.status() !== 202) { await route.fulfill({ response }); return; }
    delayed = true;
    // Delay a real accepted heartbeat beyond the client's 10-second deadline.
    await new Promise(resolve => setTimeout(resolve, 11_800));
    delayFinished = true;
    await route.fulfill({ response }).catch(() => {});
  });
  await turn.enter(page, 0);
  await recognized(page, 0);
  const devices = await turn.devices();
  await expect.poll(() => delayed, { timeout: 25_000 }).toBe(true);
  await expect.poll(() => probeCompleted, { timeout: 25_000 }).toBe(true);
  await expect.poll(() => delayFinished, { timeout: 20_000 }).toBe(true);
  await expect(page.locator("#connection")).toHaveText("En línea");
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#welcome")).toHaveText("Mozo QA 1");
  await expect(page.locator("#pin")).toBeHidden();
  const history = await page.evaluate(() =>
    (window as unknown as { connectionHistory: string[] }).connectionHistory);
  expect(history).not.toContain("Sin conexión");
  expect(await turn.devices()).toEqual(devices);
  expect(await turn.pos.evaluate(async () =>
    !!(await window.gastronomy.getWaiterDeskStatus()).sessions[0]?.contact)).toBe(true);
  await page.getByRole("button", { name: "Mesa 41", exact: true }).click();
  await expect(page.locator("#productSearch")).toBeVisible();
  expect(turn.traffic.pairs).toBe(1);
  expect(turn.traffic.sends).toHaveLength(0);

  // Break actual RPC transport without firing the browser's offline event.
  down = true;
  await expect(page.locator("#connection")).toHaveText("Sin conexión", { timeout: 40_000 });
  await expect(page.locator("#app")).toBeVisible();
  down = false;
  await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 35_000 });
  expect(turn.traffic.pairs).toBe(1);
  expect(turn.traffic.sends).toHaveLength(0);
  await page.close();
});
