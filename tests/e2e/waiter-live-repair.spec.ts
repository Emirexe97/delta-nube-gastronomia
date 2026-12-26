import { expect } from "@playwright/test";
import { recognized, test } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });
test.setTimeout(120_000);

// Exercise repair in the open document, without a menu click, foreground
// event, navigation or reload to trigger it. A later clean tab verifies the
// committed proof by using it, not by checking the status indicator.
for (const changeWaiter of [false, true]) {
  test("respaldo sin recargar: " + (changeWaiter ? "respuesta vieja después de otro QR" : "error transitorio al reparar"),
    async ({ page, context, turn }) => {
      await turn.enter(page, 0);
      await recognized(page, 0);
      await expect(page.locator("#recoveryStatus")).toContainText("configurada");
      const initial = await turn.devices();
      expect(initial).toHaveLength(1);
      let attempts = 0, captured = false, delivered = false;
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      await page.route("**/v1/waiter/recovery/repair", async route => {
        attempts++;
        if (!changeWaiter && attempts === 1) return route.fulfill({ status: 503, json: { error: "busy" } });
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        captured = true;
        if (changeWaiter) await gate;
        await route.fulfill({ response });
        delivered = true;
      });
      await page.evaluate(() => new Promise<void>((resolve, reject) => {
        const deletion = indexedDB.deleteDatabase("waiter-turn-v1");
        deletion.onsuccess = () => resolve();
        deletion.onerror = () => reject(deletion.error);
      }));
      try {
        await expect.poll(() => captured, { timeout: 65_000 }).toBe(true);
        expect(attempts).toBe(changeWaiter ? 1 : 2);
        await recognized(page, 0);
        if (changeWaiter) {
          const second = await context.newPage();
          await turn.enter(second, 1);
          await recognized(second, 1);
          await expect(second.locator("#recoveryStatus")).toContainText("configurada");
          await expect(page.locator("#app")).toBeHidden();
          release();
          await expect.poll(() => delivered).toBe(true);
          await second.close();
        } else {
          await expect(page.locator("#recoveryStatus")).toContainText("configurada");
          await expect.poll(() => delivered).toBe(true);
        }
        const before = await turn.devices();
        if (!changeWaiter) expect(before).toEqual(initial);
        await page.close();
        await context.clearCookies();
        const next = await context.newPage();
        let proofs = 0;
        next.on("request", req => { if (req.url().endsWith("/recovery/challenge")) proofs++; });
        await next.goto(turn.origin + "/waiter");
        await recognized(next, changeWaiter ? 1 : 0);
        expect(proofs).toBeGreaterThan(0);
        expect(await turn.devices()).toEqual(before);
        expect(turn.traffic.pairs).toBe(changeWaiter ? 2 : 1);
        expect(turn.traffic.sends).toHaveLength(0);
        expect(await turn.slips()).toHaveLength(0);
      } finally {
        release();
      }
    });
}
