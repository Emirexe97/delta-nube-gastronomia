import { test as base, expect } from "@playwright/test";
import { fixture, sampleState } from "./waiter-session-fixture";

const test = base.extend<{ shift: Awaited<ReturnType<typeof fixture>> & { state: ReturnType<typeof sampleState> } }>({
  shift: async ({ page }, use) => {
    const state = sampleState(), mock = await fixture(state);
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(mock.origin + "/waiter#tenant=test-tenant&terminal=test-terminal&challenge=demo");
      await page.locator("#pin").fill("1234");
      await page.locator("#pairSubmit").click();
      await expect(page.locator("#welcome")).toContainText("Ana");
      await use({ ...mock, state });
      expect(mock.pairSubmits).toHaveLength(1);
      expect(mock.calls.every(call => call.method === "waiter.getState")).toBe(true);
    } finally {
      mock.release();
      mock.server.closeAllConnections();
      await new Promise<void>(resolve => mock.server.close(() => resolve()));
    }
  },
});

for (const cycle of ["visibilidad", "caché de navegación"] as const) {
  test(`despertar por ${cycle}: descarta la lectura suspendida, no la sesión`, async ({ page, shift }) => {
    shift.authModes.push("hang");
    await page.locator("#reconnect").click();
    await expect.poll(() => shift.calls.length).toBe(2);
    shift.authModes.push("normal");
    shift.state.waiter.name = "Ana de vuelta";
    await page.evaluate(cycle => {
      if (cycle === "visibilidad") {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        document.dispatchEvent(new Event("visibilitychange"));
        Reflect.deleteProperty(document, "hidden");
        document.dispatchEvent(new Event("visibilitychange"));
      } else {
        window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
        window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      }
    }, cycle);
    // The old request is still held by the fixture: the new read cannot be its reply.
    await expect(page.locator("#welcome")).toContainText("Ana de vuelta", { timeout: 4500 });
    shift.release();
    await expect(page.locator("#pairing")).toBeHidden();
    expect(shift.calls.length).toBe(3);
  });
}

test("recargar sin marcas JS: un 404 temporal no invalida la cookie del turno", async ({ page, shift }) => {
  await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
  shift.authModes.push("lookup404");
  await page.reload();
  await expect(page.locator("#retrySession")).toBeVisible();
  await expect(page.locator("#pin")).toBeHidden();
  shift.authModes.push("normal");
  await page.locator("#retrySession").click();
  await expect(page.locator("#welcome")).toContainText("Ana");
  await expect(page.locator("#app")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("waiter:session:v1"))).toBeNull();
});

test("una respuesta parcial no desvincula; una revocación confirmada sí", async ({ page, shift }) => {
  shift.authModes.push("partial");
  await page.locator("#reconnect").click();
  await expect(page.locator("#connection")).toHaveText("Desconectado");
  await expect(page.locator("#app")).toBeVisible();
  shift.authModes.push("normal");
  shift.state.waiter.name = "Ana recuperada";
  await page.locator("#reconnect").click();
  await expect(page.locator("#welcome")).toContainText("Ana recuperada");
  shift.authModes.push("revoked");
  await page.locator("#reconnect").click();
  await expect(page.locator("#app")).toBeHidden();
  await expect(page.locator("#pairMessage")).toContainText(/QR nuevo/i);
  await expect(page.locator("#retrySession")).toBeHidden();
});
