import { expect } from "@playwright/test";
import { test, recognized, queueRavioli } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });

// Both operators use legitimate QR codes and PINs from the same isolated POS.
// Only the second registration has a storage failure, not the entire profile.
for (const [storage, revokeFirst, evict] of [
  ["normal", false],
  ["respaldo no disponible", false],
  ["sin espacio para el marcador", false],
  ["respaldo no disponible", true],
  ["sin espacio para el marcador", true],
  ["respaldo no disponible", false, "sin cookie inicial"],
  ["respaldo no disponible", false, "sin almacenamiento web al reabrir"],
] as const) {
  test("cambio de persona y reapertura" + (revokeFirst ? " con baja previa: " : ": ") + storage +
    (evict ? " · " + evict : ""), async ({ page, context, turn }) => {
    await turn.enter(page, 0);
    await recognized(page, 0);
    await expect(page.locator("#recoveryStatus")).toContainText("Recuperación del turno configurada");
    await page.close();
    if (evict === "sin cookie inicial") await context.clearCookies();
    if (revokeFirst) {
      const [first] = await turn.devices();
      await turn.pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), first!.id);
      expect(await turn.devices()).toEqual([]);
    }
    const second = await context.newPage();
    await second.addInitScript(mode => {
      const recordFailure = () => document.documentElement?.setAttribute("data-qa-storage-failed", "true");
      if (mode === "respaldo no disponible") {
        Object.defineProperty(window, "indexedDB", {
          get() { recordFailure(); throw new DOMException("Blocked storage", "SecurityError"); },
        });
      }
      if (mode === "sin espacio para el marcador") {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (this === localStorage && key === "waiter:device:v1") {
            recordFailure();
            throw new DOMException("Storage full", "QuotaExceededError");
          }
          return set.call(this, key, value);
        };
      }
    }, storage);
    await turn.enter(second, 1);
    await expect.poll(async () => (await turn.devices()).map(d => d.name), { timeout: 12000 })
      .toEqual(revokeFirst ? ["Mozo QA 2"] : ["Mozo QA 1", "Mozo QA 2"]);
    if (storage !== "normal")
      await expect(second.locator("html")).toHaveAttribute("data-qa-storage-failed", "true");
    await recognized(second, 1);
    // Close the second user's tab. The browser subsequently loses cookies
    // and the web marker but can once again open the IndexedDB store.
    await second.evaluate(all => all ? localStorage.clear() : localStorage.removeItem("waiter:device:v1"),
      evict === "sin almacenamiento web al reabrir");
    await second.close();
    await context.clearCookies();
    const reopened = await context.newPage();
    await reopened.goto(turn.origin + "/waiter");
    await expect(reopened.locator("#app:visible, #pairMessage:has-text('escaneá el QR'):visible, #pairMessage:has-text('QR nuevo'):visible"))
      .toHaveCount(1, { timeout: 20000 });
    const identity = await reopened.locator("#app").isVisible()
      ? await reopened.locator("#welcome").textContent() : "sin acceso";
    expect(turn.traffic.pairs).toBe(2);
    expect(turn.traffic.sends).toHaveLength(0);
    if (revokeFirst) expect((await turn.devices()).map(s => s.name)).toEqual(["Mozo QA 2"]);
    expect(identity, "No recuperar a la persona anterior")
      .toBe(storage === "respaldo no disponible" ? "sin acceso" : "Mozo QA 2");
  });
}

for (const [samePerson, cancel] of [[false, false], [true, false], [true, true]] as const) {
  test("baja con pedido en espera y nuevo QR en el mismo teléfono: " +
    (cancel ? "volver a borrador antes del cambio" : samePerson ? "mismo mozo" : "otro mozo"), async ({ page, context, turn }) => {
      await turn.enter(page, 0);
      await recognized(page, 0);
      const [old] = await turn.devices();
      await queueRavioli(page);
      if (cancel) {
        page.once("dialog", dialog => void dialog.accept());
        await page.locator("#undoOffline").click();
        await expect(page.locator("#draft")).toContainText("QA Ravioles");
        await expect(page.locator("#undoOffline")).toBeHidden();
      }
      await page.close();
      await turn.pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), old!.id);
      expect(await turn.devices()).toEqual([]);
      expect(turn.traffic.sends).toHaveLength(0);
      await context.setOffline(false);
      const next = await context.newPage();
      const user = samePerson ? 0 : 1;
      await turn.enter(next, user);
      await recognized(next, user);
      const current = await turn.devices();
      expect(current).toHaveLength(1);
      expect(current[0]?.id).not.toBe(old!.id);
      expect(turn.traffic.pairs).toBe(2);
      // Wait for the POS to see a fresh heartbeat on the NEW session before
      // checking whether any queued submission from the old one crossed over.
      await expect.poll(async () => turn.pos.evaluate(async () =>
        (await window.gastronomy.getWaiterDeskStatus()).sessions[0]?.contact?.pendingCount),
        { timeout: 35000 }).toBe(0);
      if (samePerson) {
        if (!cancel)
          await expect(next.locator("#deliveryNotice")).toContainText("quedó como borrador");
        // Reopening the table must recover the original lines, not the
        // authorization from the revoked pairing.
        if (!(await next.locator("#draft").isVisible())) {
          const table = next.getByRole("button", { name: /Mesa 41/ }).first();
          if (await table.isVisible()) await table.click();
          if (await next.locator("#reviewOrder").isVisible()) await next.locator("#reviewOrder").click();
        }
        await expect(next.locator("#draft")).toContainText("QA Ravioles");
        await expect(next.locator("#send")).toBeEnabled();
      }
      expect(turn.traffic.sends, "No entregar automáticamente una tanda de un acceso dado de baja").toHaveLength(0);
      expect(await turn.slips()).toHaveLength(0);
      await expect(next.locator("#resumePending")).toBeHidden();
    });
}
