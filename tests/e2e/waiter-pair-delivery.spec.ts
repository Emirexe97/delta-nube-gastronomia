import { expect } from "@playwright/test";
import { test, recognized } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });

// Interrupt distinct boundaries, including after the server consumed the
// one-shot reply. Each run owns an isolated POS, browser and SQLite relay.
for (const mode of ["503", "401", "sin 202", "sin respuesta final", "reinicio del servicio", "pestaña cerrada",
  "historial", "sin intervención", "baja antes de recuperar"] as const) {
  test("alta interrumpida sin reenviar PIN: " + mode, async ({ page, context, turn }) => {
    let interrupted = false;
    let invitation = "";
    page.on("framenavigated", frame => {
      if (frame.url().startsWith(turn.origin + "/waiter#")) invitation = frame.url();
    });
    if (mode === "sin 202") {
      await page.route("**/v1/waiter/pair", async route => {
        const response = await route.fetch();
        expect(response.status()).toBe(202);
        interrupted = true;
        await route.abort("connectionreset");
      });
    } else {
      await page.route("**/v1/waiter/pair/*", async route => {
        if (interrupted) return route.continue();
        if (mode === "sin respuesta final") {
          const response = await route.fetch();
          if ((await response.json()).status !== "completed") return route.fulfill({ response });
          // route.fetch may install the cookie even if the phone gets no headers.
          await context.clearCookies();
        }
        interrupted = true;
        if (mode === "401" || mode === "503")
          return route.fulfill({ status: Number(mode), contentType: "text/html", body: "Interrupción temporal" });
        await route.abort("connectionreset");
      });
    }
    await turn.enter(page, 0);
    await expect.poll(() => interrupted, { timeout: 20_000 }).toBe(true);
    await expect(page.locator("#pairSubmit")).toHaveText("Consultar estado");
    await expect(page.locator("#pin")).toHaveValue("");
    // Stop this document before its automatic retry. A new document must
    // succeed with no bearer or cookie received from the initial pairing.
    const newTab = mode === "pestaña cerrada" || mode === "historial" || mode === "baja antes de recuperar";
    if (newTab) await page.close();
    await expect.poll(async () => (await turn.devices()).length, { timeout: 15_000 }).toBe(1);
    const before = await turn.devices();
    expect((await context.cookies()).some(c => c.name === "waiter_session")).toBe(false);
    if (mode === "reinicio del servicio") await turn.restartRelay();
    if (mode === "baja antes de recuperar")
      await turn.pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), before[0]!.id);
    const next = newTab ? await context.newPage() : page;
    if (mode === "historial") {
      expect(invitation.length).toBeGreaterThan(0);
      await next.goto(invitation);
    } else if (newTab) await next.goto(turn.origin + "/waiter");
    else if (mode !== "sin intervención") await next.reload();
    if (mode === "baja antes de recuperar") {
      await expect(next.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 20_000 });
      await expect(next.locator("#app")).toBeHidden();
      expect(await turn.devices()).toEqual([]);
      expect(turn.traffic.pairs).toBe(1);
      expect(turn.traffic.sends).toHaveLength(0);
      return;
    }
    await recognized(next, 0);
    await expect(next.locator("#recoveryStatus")).toContainText("configurada");
    expect(await next.evaluate(() => sessionStorage.getItem("waiter:pair-lookup:v1"))).toBeNull();

    // The backup acquired after the interruption must also survive the next
    // loss of a tab and cookie, even after the service discards its receipt.
    await next.close();
    await context.clearCookies();
    const final = await context.newPage();
    await final.goto(turn.origin + "/waiter");
    await recognized(final, 0);
    expect(await turn.devices()).toEqual(before);
    expect(turn.traffic.pairs).toBe(1);
    expect(turn.traffic.sends).toHaveLength(0);
    expect(await turn.slips()).toHaveLength(0);
  });
}
