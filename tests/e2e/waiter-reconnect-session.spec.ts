import { test, expect, type Page } from "@playwright/test";
import { fixture, sampleState as state } from "./waiter-session-fixture";

async function addSession(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem("waiter:tenant:v1", "test-tenant");
    sessionStorage.setItem("waiter:terminal:v1", "test-terminal");
    sessionStorage.setItem("waiter:session:v1", "test-token");
  });
}

test("Mis mesas muestra solo mesas asignadas y permite abrir una", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const mock = await fixture(state());
  const page = await context.newPage();
  await addSession(page);
  try {
    await page.goto(`${mock.origin}/waiter`);
    await page.locator("#tableFilters").getByRole("button", { name: "Mis mesas", exact: true }).click();
    const myTables = page.locator("#otherTables");
    await expect(myTables.getByRole("button", { name: "Mesa 4", exact: true })).toBeVisible();
    await expect(myTables.getByRole("button", { name: "Mesa 5", exact: true })).toHaveCount(0);
    await myTables.getByRole("button", { name: "Mesa 4", exact: true }).click();
    await expect(page.locator("#table")).toHaveValue("table-owned");
    await expect.poll(() => mock.calls.some(call => call.method === "waiter.getTable" && call.params?.tableId === "table-owned")).toBe(true);
    await expect(page.locator("#menuCard")).toBeVisible();
    const search = page.getByRole("searchbox", { name: "Buscar productos" });
    await expect(search).toBeVisible();
    await expect(page.locator("#catalogTitle")).toBeFocused();
    await expect(page.locator("#products")).toBeInViewport();
    expect(await page.locator("#products").evaluate(node => node.previousElementSibling?.id)).toBe("categories");
    await expect(search).toBeInViewport();
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("reabrir una pestaña vinculada restablece la sesión sin pedir PIN", async ({ browser }) => {
  const context = await browser.newContext();
  const liveState = state();
  const mock = await fixture(liveState);
  try {
    const first = await context.newPage();
    await first.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-paired`);
    await first.locator("#pin").fill("1234");
    await first.locator("#pairForm button[type=submit]").click();
    await expect(first.locator("#app")).toBeVisible();
    await expect.poll(() => context.cookies(mock.origin + "/v1/waiter/rpc").then(cookies => cookies.some(cookie => cookie.name === "waiter_session" && cookie.httpOnly))).toBe(true);
    await first.close();

    mock.authModes.push("offline-once");
    const reopened = await context.newPage();
    await reopened.goto(`${mock.origin}/waiter`);
    await expect(reopened.locator("#retrySession")).toBeVisible();
    await expect(reopened.locator("#pin")).toBeHidden();
    await reopened.locator("#retrySession").click();
    await expect(reopened.locator("#app")).toBeVisible();
    await expect(reopened.locator("#pairing")).toBeHidden();
    await expect(reopened.locator("#pin")).toBeHidden();
    await expect.poll(() => mock.calls.filter(call => call.method === "waiter.getState").length).toBe(3);
    expect(mock.authEvidence).toContain("bearer");
    expect(mock.authEvidence).toContain("cookie");
    expect(await reopened.evaluate(() => sessionStorage.getItem("waiter:session:v1"))).toBeNull();

    const stateCallsBeforeLifecycle = mock.calls.filter(call => call.method === "waiter.getState").length;
    liveState.waiter.name = "Ana (visible)";
    await reopened.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(reopened.locator("#welcome")).toContainText("Ana (visible)");
    liveState.waiter.name = "Ana (restaurada)";
    await reopened.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(reopened.locator("#welcome")).toContainText("Ana (restaurada)");
    expect(mock.calls.filter(call => call.method === "waiter.getState")).toHaveLength(stateCallsBeforeLifecycle + 2);

    mock.authModes.push("unauthorized");
    await reopened.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await expect(reopened.locator("#connection")).toHaveText("Desconectado");
    await expect(reopened.locator("#app")).toBeVisible();
    await expect(reopened.locator("#pairing")).toBeHidden();
    mock.authModes.push("normal");
    await expect(reopened.locator("#connection")).toHaveText("En línea", { timeout: 9000 });
    mock.authModes.push("revoked");
    await reopened.locator("#reconnect").click();
    await expect(reopened.locator("#app")).toBeHidden();
    await expect(reopened.locator("#pairing")).toBeVisible();
    await expect(reopened.locator("#pin")).toBeHidden();
    await expect(reopened.locator("#retrySession")).toBeHidden();
    await expect(reopened.locator("#pairMessage")).toContainText(/QR nuevo/i);
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("recuperar una pestaña sin datos JS usa la cookie HttpOnly y conserva el mozo", async ({ browser }) => {
  const context = await browser.newContext();
  const mock = await fixture(state());
  try {
    const first = await context.newPage();
    await first.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-cookie-recovery`);
    await first.locator("#pin").fill("1234");
    await first.locator("#pairForm button[type=submit]").click();
    await expect(first.locator("#app")).toBeVisible();
    expect(mock.pairSubmits).toHaveLength(1);

    // Simulate cleared local/session storage. The browser context keeps the
    // HttpOnly cookie, which page JavaScript cannot inspect or delete.
    await first.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
    await first.close();

    const reopened = await context.newPage();
    await reopened.goto(`${mock.origin}/waiter`);
    await expect(reopened.locator("#app")).toBeVisible();
    await expect(reopened.locator("#pairing")).toBeHidden();
    await expect(reopened.locator("#pin")).toBeHidden();
    await expect(reopened.locator("#retrySession")).toBeHidden();
    expect(mock.pairSubmits).toHaveLength(1);
    expect(mock.sessionCalls).toContain("cookie");
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("un 401 de infraestructura conserva el vínculo y permite reintentar sin QR", async ({ browser }) => {
  const context = await browser.newContext();
  const mock = await fixture(state());
  try {
    const page = await context.newPage();
    await page.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-infra-401`);
    await page.locator("#pin").fill("1234");
    await page.locator("#pairForm button[type=submit]").click();
    await expect(page.locator("#app")).toBeVisible();

    mock.authModes.push("infra-unauthorized-once");
    const stateCallsBefore = mock.calls.filter(call => call.method === "waiter.getState").length;
    await page.locator("#tableFilters").getByRole("button", { name: "Mis mesas", exact: true }).click();
    await page.locator("#otherTables").getByRole("button", { name: "Mesa 4", exact: true }).click();
    await expect(page.locator("#menuCard")).toBeVisible();
    await page.locator("#sessionMenuTrigger").click();
    await page.locator("#sessionRefresh").click();
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator("#pairing")).toBeHidden();
    await expect(page.locator("#pairForm")).toBeHidden();
    await expect(page.locator("#pairMessage")).not.toContainText(/QR nuevo/i);

    await page.locator("#sessionMenuTrigger").click();
    await page.locator("#sessionRefresh").click();
    await expect.poll(() => mock.calls.filter(call => call.method === "waiter.getState").length)
      .toBe(stateCallsBefore + 2);
    await expect(page.locator("#app")).toBeVisible();
    expect(mock.pairSubmits).toHaveLength(1);
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("un bearer viejo rechazado cae a cookie vigente en modo lectura sin escanear otra vez", async ({ browser }) => {
  const context = await browser.newContext();
  const mock = await fixture(state());
  try {
    const page = await context.newPage();
    await page.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-stale-bearer`);
    await page.locator("#pin").fill("1234");
    await page.locator("#pairForm button[type=submit]").click();
    await expect(page.locator("#app")).toBeVisible();

    mock.authModes.push("stale-bearer");
    await page.evaluate(() => sessionStorage.setItem("waiter:session:v1", "old-bearer-token"));
    await page.reload();
    await expect(page.locator("#app")).toBeVisible();
    await expect(page.locator("#pairing")).toBeHidden();
    await expect(page.locator("#pin")).toBeHidden();
    expect(mock.authEvidence).toContain("bearer");
    expect(mock.authEvidence).toContain("cookie");
    expect(mock.pairSubmits).toHaveLength(1);
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("reabrir el QR vigente del mismo terminal conserva el vínculo", async ({ browser }) => {
  const context = await browser.newContext();
  const mock = await fixture(state());
  const qrUrl = `${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-original`;
  try {
    const first = await context.newPage();
    await first.goto(qrUrl);
    await first.locator("#pin").fill("1234");
    await first.locator("#pairForm button[type=submit]").click();
    await expect(first.locator("#app")).toBeVisible();
    expect(mock.pairSubmits).toEqual([{ tenantId: "test-tenant", terminalId: "test-terminal", challengeId: "challenge-original", pin: "1234" }]);
    await first.close();

    const reopened = await context.newPage();
    await reopened.goto(qrUrl);
    await expect(reopened.locator("#app")).toBeVisible();
    await expect(reopened.locator("#pin")).toBeHidden();
    await expect(reopened.locator("#pairForm")).toBeHidden();
    expect(mock.calls.filter(call => call.method === "waiter.getState")).toHaveLength(2);
    expect(mock.authEvidence).toContain("cookie");

    const differentQr = await context.newPage();
    await differentQr.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-other-mozo`);
    await expect(differentQr.locator("#pairForm")).toBeVisible();
    await expect(differentQr.locator("#pin")).toBeVisible();
    await differentQr.locator("#pin").fill("5678");
    await differentQr.locator("#pairForm button[type=submit]").click();
    await expect(differentQr.locator("#app")).toBeVisible();
    expect(mock.pairSubmits.at(-1)).toEqual({ tenantId: "test-tenant", terminalId: "test-terminal", challengeId: "challenge-other-mozo", pin: "5678" });
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("un PIN inválido consume el QR y pide uno nuevo", async ({ browser }) => {
  const context = await browser.newContext();
  const mock = await fixture(state());
  mock.setPairMode("invalid");
  try {
    const page = await context.newPage();
    await page.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-invalid`);
    const submit = page.locator("#pairForm button[type=submit]");
    await page.locator("#pin").fill("9999");
    await submit.click();
    await expect(page.locator("#pairMessage")).toContainText(/PIN incorrecto.*QR nuevo/i);
    await expect(page.locator("#pairForm")).toBeHidden();
    await expect(page.locator("#pin")).toBeHidden();
    await page.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-fresh`);
    await expect(page.locator("#pairForm")).toBeVisible();
    await expect(page.locator("#pin")).toBeVisible();
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});

test("el cierre de caja bloquea una sesión del mozo y exige QR nuevo", async ({ browser }) => {
  const context = await browser.newContext();
  const mock = await fixture(state());
  try {
    const page = await context.newPage();
    await page.goto(`${mock.origin}/waiter#tenant=test-tenant&terminal=test-terminal&challenge=challenge-before-close`);
    await page.locator("#pin").fill("1234");
    await page.locator("#pairForm button[type=submit]").click();
    await expect(page.locator("#app")).toBeVisible();

    mock.authModes.push("closed");
    await page.locator("#reconnect").click();
    await expect(page.locator("#app")).toBeHidden();
    await expect(page.locator("#pairing")).toBeVisible();
    await expect(page.locator("#pin")).toBeHidden();
    await expect(page.locator("#pairMessage")).toContainText(/QR nuevo/i);
  } finally {
    await context.close(); mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});
