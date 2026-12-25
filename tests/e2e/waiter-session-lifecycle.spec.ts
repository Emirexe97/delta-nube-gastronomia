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

for (const source of ["cookie", "pestaña", "descubrimiento"] as const) {
  test(`un 401 aislado al recuperar por ${source} no obliga a registrar de nuevo`, async ({ page, shift }) => {
    if (source === "pestaña") await page.context().clearCookies();
    else await page.evaluate(() => sessionStorage.clear());
    if (source === "descubrimiento") await page.evaluate(() => localStorage.clear());
    const path = source === "descubrimiento" ? "session" : "rpc";
    let denied = 0;
    await page.route("**/v1/waiter/" + path, route => {
      if (denied) return route.continue();
      denied++;
      return route.fulfill({ status: 401, json: { error: "unauthorized" } });
    });
    shift.state.waiter.name = "Ana reconectada";
    await page.reload();
    await expect(page.locator("#welcome")).toHaveText("Ana reconectada");
    expect(denied).toBe(1);
    await expect(page.locator("#pairing")).toBeHidden();
    await expect(page.locator("#connection")).toHaveText("En línea");
  });
}

test("denegaciones genéricas repetidas de descubrimiento no agotan el vínculo ni repiten el PIN", async ({ page, shift }) => {
  await page.evaluate(() => { sessionStorage.clear(); localStorage.clear(); });
  let denied = 0;
  await page.route("**/v1/waiter/session", route => {
    if (denied >= 2) return route.continue();
    denied++;
    return route.fulfill({ status: 401, json: { error: "unauthorized" } });
  });
  shift.state.waiter.name = "Ana de vuelta";
  await page.reload();
  await expect(page.locator("#retrySession")).toBeVisible();
  await expect(page.locator("#pairMessage")).not.toContainText("QR nuevo");
  await expect(page.locator("#welcome")).toHaveText("Ana de vuelta", { timeout: 9000 });
  await expect(page.locator("#app")).toBeVisible();
  expect(denied).toBe(2);
});

test("sin respaldo, un marcador no da acceso aunque diga que hubo una vinculación", async ({ page, shift }) => {
  await page.evaluate(() => sessionStorage.clear());
  await page.context().clearCookies();
  await page.reload();
  await expect(page.locator("#app")).toBeHidden();
  await expect(page.locator("#pairMessage")).toContainText("pedí una vinculación en caja");
  await expect(page.locator("#retrySession")).toBeVisible();
  await expect(page.locator("#app")).toBeHidden();
  expect(shift.calls).toHaveLength(1);
});

for (const path of ["rpc", "session"] as const) {
  test(`una credencial omitida en ${path} no prueba que el navegador la perdió`, async ({ page, shift }) => {
    await page.evaluate(() => sessionStorage.clear());
    if (path === "session") await page.evaluate(() => localStorage.clear());
    let missed = 0;
    await page.route("**/v1/waiter/" + path, route => {
      if (missed === 2) return route.continue();
      missed++;
      return route.fulfill({ status: 401, json: { error: "unauthorized", sessionStatus: "missing" } });
    });
    shift.state.waiter.name = "Ana recuperada";
    await page.reload();
    await expect(page.locator("#welcome")).toHaveText("Ana recuperada", { timeout: 9000 });
    expect(missed).toBe(2);
    await expect(page.locator("#pin")).toBeHidden();
  });
}

for (const marker of [true, false]) {
  test(`al reabrir sin cookie en las primeras consultas se recupera solo (marca: ${marker})`, async ({ page, shift }) => {
    await page.evaluate(keep => { sessionStorage.clear(); if (!keep) localStorage.clear(); }, marker);
    let misses = 0;
    await page.route("**/v1/waiter/**", route => {
      if (misses >= 4) return route.continue();
      misses++;
      return route.fulfill({ status: 401, json: { error: "unauthorized", sessionStatus: "missing" } });
    });
    shift.state.waiter.name = "Ana de vuelta";
    await page.reload();
    await expect(page.locator("#retrySession")).toBeVisible();
    await expect(page.locator("#pairMessage")).not.toContainText("QR nuevo");
    await expect(page.locator("#app")).toBeHidden();
    await expect(page.locator("#welcome")).toHaveText("Ana de vuelta", { timeout: 9500 });
    expect(misses).toBe(4);
  });
}

test("si se omite la cabecera de la pestaña usa la cookie antes de pedir respaldo", async ({ page, shift }) => {
  let lost = 0;
  await page.route("**/v1/waiter/rpc", route => {
    if (!route.request().headers().authorization) return route.continue();
    lost++;
    return route.fulfill({ status: 401, json: { error: "unauthorized", sessionStatus: "missing" } });
  });
  shift.state.waiter.name = "Ana con cookie";
  await page.locator("#reconnect").click();
  await expect(page.locator("#welcome")).toHaveText("Ana con cookie", { timeout: 7000 });
  expect(lost).toBe(3);
  expect(shift.authEvidence.at(-1)).toBe("cookie");
});

test("bloquear IndexedDB no impide vincular ni volver por la cookie", async ({ page }) => {
  const mock = await fixture(sampleState());
  try {
    await page.addInitScript(() => Object.defineProperty(window, "indexedDB", {
      get: () => { throw new DOMException("Bloqueado", "SecurityError"); },
    }));
    await page.route("**/v1/waiter/pair/*", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), recovery: {
        id: "a".repeat(64), ticket: "b".repeat(144), secret: Buffer.alloc(32, 1).toString("base64"),
      } } });
    });
    await page.goto(mock.origin + "/waiter#tenant=test-tenant&terminal=test-terminal&challenge=demo");
    await page.locator("#pin").fill("1234");
    await page.locator("#pairSubmit").click();
    await expect(page.locator("#welcome")).toHaveText("Ana");
    await expect(page.locator("#recoveryStatus")).not.toContainText("configurada");
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await expect(page.locator("#welcome")).toHaveText("Ana");
    expect(mock.authEvidence.at(-1)).toBe("cookie");
    expect(mock.pairSubmits).toHaveLength(1);
  } finally {
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

for (const storage of ["sessionStorage", "localStorage"] as const) {
  test(`si el navegador bloquea ${storage}, se puede recuperar con la cookie`, async ({ page, shift }) => {
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(key => {
      Object.defineProperty(window, key, { get: () => { throw new DOMException("Bloqueado", "SecurityError"); } });
    }, storage);
    shift.state.waiter.name = "Ana con cookie";
    await page.reload();
    await expect(page.locator("#welcome")).toHaveText("Ana con cookie");
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator("#pin")).toBeHidden();
    if (storage === "localStorage") await expect(page.locator("#appMessage")).toContainText(/almacenamiento/i);
    expect(errors).toEqual([]);
  });
}

test("reconstruir el marcador en otra pestaña del mismo mozo no expulsa a la original", async ({ page, shift }) => {
  await page.evaluate(() => localStorage.removeItem("waiter:device:v1"));
  const second = await page.context().newPage();
  await second.goto(shift.origin + "/waiter");
  await expect(second.locator("#welcome")).toContainText("Ana");
  await page.bringToFront();
  shift.state.waiter.name = "Ana confirmada";
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("#welcome")).toHaveText("Ana confirmada");
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#pairing")).toBeHidden();
  await second.close();
});

test("otro mozo en el mismo navegador sí bloquea la pestaña anterior", async ({ page, shift }) => {
  const other = await page.context().newPage();
  await other.goto(shift.origin + "/waiter");
  await expect(other.locator("#welcome")).toContainText("Ana");
  await other.evaluate(() => {
    const key = "waiter:device:v1";
    const device = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...device, generation: "new-tab", waiterId: "other" }));
  });
  await page.bringToFront();
  await expect(page.locator("#app")).toBeHidden();
  await expect(page.locator("#pairMessage")).toContainText("Cambió el acceso");
  await other.close();
});

test("un corte durante la recarga se recupera aunque el teléfono no avise que volvió la red", async ({ page, shift }) => {
  shift.authModes.push("hang");
  await page.reload();
  await expect.poll(() => shift.calls.length).toBe(2);
  shift.state.waiter.name = "Ana tras el corte";
  shift.authModes.push("normal");
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator("#retrySession")).toBeVisible();
  await expect(page.locator("#connection")).not.toHaveText("Sin vincular");
  await expect(page.locator("#welcome")).toHaveText("Ana tras el corte", { timeout: 6500 });
  await expect(page.locator("#pairing")).toBeHidden();
});

for (const action of ["cambiar de red", "actualizar manualmente"] as const) {
  test(`al ${action} no espera a que venza la consulta de la conexión anterior`, async ({ page, shift }) => {
    shift.authModes.push("hang");
    await page.locator("#reconnect").click();
    await expect.poll(() => shift.calls.length).toBe(2);
    shift.authModes.push("normal");
    shift.state.waiter.name = "Ana con datos";
    if (action === "cambiar de red") await page.evaluate(() => window.dispatchEvent(new Event("online")));
    else {
      await page.locator("#sessionMenuTrigger").click();
      await page.locator("#sessionRefresh").click();
    }
    await expect(page.locator("#welcome")).toHaveText("Ana con datos", { timeout: 4000 });
    shift.release();
    await expect(page.locator("#app")).toBeVisible();
  });
}
