import { test, expect } from "@playwright/test";
import { waiterBrowserRelayLab } from "./waiter-browser-relay-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });
test("relectura y heartbeat con reloj de caja adelantado 20 y 130 segundos", async ({ page }) => {
  test.setTimeout(90000);
  const lab = await waiterBrowserRelayLab();
  try {
    const qr = await lab.invite();
    await page.goto(qr.url);
    await page.locator("#pin").fill("1234");
    await page.locator("#pairSubmit").click();
    await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 20000 });
    await expect.poll(() => lab.stats().beats, { timeout: 15000 }).toBeGreaterThan(0);
    // Observe even transient false offline badges during startup after each reload.
    await page.addInitScript(() => {
      const seen = new Set<string>();
      (window as Window & { connectionSeen?: Set<string> }).connectionSeen = seen;
      new MutationObserver(() => {
        const text = document.getElementById("connection")?.textContent?.trim();
        if (text) seen.add(text);
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    for (const offset of [20000, 130000]) {
      const before = lab.stats();
      lab.setSkew(offset);
      await page.reload();
      await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 20000 });
      await expect(page.locator("#app")).toBeVisible();
      await expect(page.locator("#welcome")).toHaveText("Ana");
      await expect(page.locator("#pin")).toBeHidden();
      await expect.poll(() => lab.stats().stateReads, { timeout: 15000 }).toBeGreaterThan(before.stateReads);
      await expect.poll(() => lab.stats().beats, { timeout: 15000 }).toBeGreaterThan(before.beats);
      const seen = await page.evaluate(() =>
        [...((window as Window & { connectionSeen?: Set<string> }).connectionSeen ?? [])]);
      expect(seen).not.toContain("Sin conexión");
      expect(lab.stats().failed).toBe(false);
      expect(lab.stats().pairs).toBe(1);
    }
  } finally { await page.close(); await lab.close(); }
});
