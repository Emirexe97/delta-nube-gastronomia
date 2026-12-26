import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { decodeWebSiteQr } from "../../apps/desktop-shell/test/verify-website-qr.mjs";
import { localLab, prepare } from "./rush-lab";

type Lab = Awaited<ReturnType<typeof localLab>>;

async function invitation({ pos, origin }: Lab, waiterId: string) {
  const qr = await pos.evaluate(id => window.gastronomy.issueWaiterQr({ waiterId: id }), waiterId);
  const url = decodeWebSiteQr(Buffer.from(qr.image.split(",")[1]!, "base64"));
  if (!url?.startsWith(origin + "/waiter#")) throw new Error("Se esperaba un QR del laboratorio");
  return url;
}

function countRequests(context: BrowserContext, origin: string) {
  const counts = { pairs: 0, sends: 0 };
  context.on("request", request => {
    if (request.method() !== "POST") return;
    if (request.url() === origin + "/v1/waiter/pair") counts.pairs++;
    if (request.url() === origin + "/v1/waiter/rpc" && request.postDataJSON().method === "waiter.submitBatch")
      counts.sends++;
  });
  return counts;
}

async function enter(page: Page, link: string, pin: string) {
  await page.goto(link);
  await page.locator("#pin").fill(pin);
  await page.locator("#pairSubmit").click();
}

async function online(page: Page, name: string) {
  await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 30000 });
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#welcome")).toHaveText(name);
  await expect(page.locator("#pin")).toBeHidden();
  await expect(page.locator("#recoveryStatus")).toContainText("Recuperación del turno configurada");
}

async function devices({ pos }: Lab) {
  return pos.evaluate(async () => (await window.gastronomy.getWaiterDeskStatus()).sessions
    .map(({ name, id }) => ({ name, id })).sort((a, b) => a.name.localeCompare(b.name)));
}

test("cinco teléfonos vuelven juntos: dos envíos pendientes y una baja selectiva durante el corte", async ({ browser }) => {
  test.setTimeout(120000);
  const lab = await localLab();
  const contexts: BrowserContext[] = [];
  try {
    const { staff } = await prepare(lab.pos);
    const phones = [];
    for (const [index, user] of staff.entries()) {
      const context = await browser.newContext({ serviceWorkers: "allow", hasTouch: true, viewport: { width: 390, height: 844 } });
      contexts.push(context);
      const link = await invitation(lab, user.id);
      const page = await context.newPage();
      phones.push({ context, page, link, pin: user.pin, name: "Mozo QA " + (index + 1), counts: countRequests(context, lab.origin) });
    }
    await Promise.all(phones.map(async phone => {
      await enter(phone.page, phone.link, phone.pin);
      await online(phone.page, phone.name);
      await expect(phone.page.locator("#offlineReady")).toContainText("Carta disponible");
      await expect(phone.page.locator("#offlineShell")).toContainText("lista para abrir sin Internet");
    }));
    const initial = await devices(lab);
    expect(initial.map(s => s.name)).toEqual(phones.map(p => p.name));
    const firstTwo = phones.slice(0, 2);
    await Promise.all(firstTwo.map(async ({ page }, i) => {
      await page.getByRole("button", { name: "Mesa " + (41 + i), exact: true }).click();
      const dish = i ? "QA Flan" : "QA Ravioles";
      await page.locator("#productSearch").fill(dish);
      await page.locator(".product-name").filter({ hasText: dish }).click();
      await page.locator("#reviewOrder").click();
      await expect(page.locator("#send")).toBeEnabled();
    }));
    lab.setRelayOutage(true);
    await Promise.all(contexts.map(c => c.setOffline(true)));
    await Promise.all(firstTwo.map(async ({ page }) => {
      page.once("dialog", dialog => void dialog.accept());
      await page.locator("#queueOffline").click();
      await expect(page.locator("#pendingTitle")).toContainText("Guardado en este teléfono");
    }));
    const revoked = initial[1]!;
    await lab.pos.evaluate(sessionId => window.gastronomy.revokeWaiterDevice({ sessionId }), revoked.id);
    expect(await lab.slips()).toHaveLength(0);
    await Promise.all(phones.map(async (phone, index) => {
      await phone.page.close();
      if (index !== 0) await phone.context.clearCookies();
      await phone.context.setOffline(false);
      phone.page = await phone.context.newPage();
      await phone.page.goto(lab.origin + (index % 2 ? "/waiter/" : "/waiter"));
      await expect(phone.page.locator("#networkNotice")).toBeVisible({ timeout: 15000 });
      expect(phone.counts).toEqual({ pairs: 1, sends: 0 });
    }));
    lab.setRelayOutage(false);
    await Promise.all(phones.map(async ({ page, name }) => {
      if (name !== revoked.name) return online(page, name);
      await expect(page.locator("#pairMessage")).toContainText("QR nuevo", { timeout: 30000 });
      await expect(page.locator("#app")).toBeHidden();
    }));
    await expect.poll(async () => (await lab.slips()).length, { timeout: 25000 }).toBe(1);
    expect(await lab.slips()).toMatchObject([{ table: 41, lines: [{ name: "QA Ravioles", quantity: 1 }] }]);
    expect(await devices(lab)).toEqual(initial.filter(s => s.id !== revoked.id));
    for (const [i, phone] of phones.entries()) expect(phone.counts).toEqual({ pairs: 1, sends: i === 0 ? 1 : 0 });
    expect(await lab.pos.evaluate(() => window.gastronomy.listDelayedWaiterBatches())).toEqual([]);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
    await lab.close();
  }
});

const single = test.extend<{ shift: { lab: Lab; link: string; counts: ReturnType<typeof countRequests> } }>({
  shift: async ({ context }, use) => {
    const lab = await localLab();
    try {
      const id = await lab.pos.evaluate(async () => {
        const api = window.gastronomy;
        await api.openCashSession({ openingAmountMinor: 0 });
        return (await api.createUser({
          fullName: "Mozo de prueba", roleCode: "WAITER", pin: "4721", authorizerPin: "748259",
        })).id;
      });
      const counts = countRequests(context, lab.origin);
      await use({ lab, link: await invitation(lab, id), counts });
      expect(counts).toEqual({ pairs: 1, sends: 0 });
      expect(await devices(lab)).toHaveLength(1);
    } finally {
      await lab.close();
    }
  },
});
// The five-phone test above runs the actual worker. Intercept only the
// selected network boundaries here, leaving the POS and relay unchanged.
single.use({ serviceWorkers: "block", hasTouch: true, viewport: { width: 390, height: 844 } });

for (const reload of [false, true]) {
  single("corte después de aceptar el PIN, antes de recibir la credencial: " +
    (reload ? "recarga y consulta automática sin reenviar PIN" : "consulta en la pestaña original"), async ({ page, shift }) => {
    let blocked = true;
    await page.route("**/v1/waiter/pair/*", route =>
      blocked ? route.abort("connectionreset") : route.continue());
    await enter(page, shift.link, "4721");
    await expect(page.locator("#pairSubmit")).toHaveText("Consultar estado");
    await expect.poll(async () => (await devices(shift.lab)).length).toBe(1);
    expect((await page.context().cookies()).some(c => c.name === "waiter_session")).toBe(false);
    const lookup = await page.evaluate(() => sessionStorage.getItem("waiter:pair-lookup:v1"));
    expect(JSON.parse(lookup!).lookupKey).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.parse(lookup!)).not.toHaveProperty("pin");
    expect(lookup).not.toContain(new URLSearchParams(new URL(shift.link).hash.slice(1)).get("challenge")!);
    expect(await page.evaluate(() => localStorage.getItem("waiter:pair-lookup:v1"))).toBeNull();
    blocked = false;
    if (reload) await page.reload();
    else await page.locator("#pairSubmit").click();
    await online(page, "Mozo de prueba");
    expect(await page.evaluate(() => sessionStorage.getItem("waiter:pair-lookup:v1"))).toBeNull();
    await expect(page.locator("#pairSubmit")).toBeHidden();
  });
}

single("alta consumida: recargar con la cookie instalada pero la respuesta incompleta", async ({ page, shift }) => {
  let truncated = 0;
  await page.route("**/v1/waiter/pair/*", async route => {
    const response = await route.fetch();
    if ((await response.json()).status !== "completed") return route.fulfill({ response });
    truncated++;
    await route.fulfill({ response, body: "{" });
  });
  await enter(page, shift.link, "4721");
  await expect(page.locator("#pairSubmit")).toHaveText("Consultar estado", { timeout: 15000 });
  expect(truncated).toBe(1);
  expect((await page.context().cookies()).some(c => c.name === "waiter_session")).toBe(true);
  await page.reload();
  await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 20000 });
  await expect(page.locator("#welcome")).toHaveText("Mozo de prueba");
  await expect(page.locator("#pin")).toBeHidden();
  expect(await page.evaluate(() => sessionStorage.getItem("waiter:pair-lookup:v1"))).toBeNull();
  expect(await page.evaluate(() => sessionStorage.getItem("waiter:session:v1"))).toBeNull();
});

single("el teléfono se cierra antes de ver las primeras mesas y reabre sin cookie", async ({ page, context, shift }) => {
  let dropped = 0;
  await page.route("**/v1/waiter/rpc", route => {
    if (route.request().postDataJSON().method !== "waiter.getState") return route.continue();
    dropped++;
    return route.abort("connectionreset");
  });
  await enter(page, shift.link, "4721");
  await expect.poll(() => dropped).toBe(1);
  await expect(page.locator("#retrySession")).toBeVisible();
  await expect(page.locator("#app")).toBeHidden();
  const before = await devices(shift.lab);
  await page.close();
  await context.clearCookies();
  const next = await context.newPage();
  await next.goto(shift.lab.origin + "/waiter/");
  await online(next, "Mozo de prueba");
  expect(await devices(shift.lab)).toEqual(before);
});

single("recuperación interrumpida tras confirmación del servicio y una pestaña descartada", async ({ page, context, shift }) => {
  await enter(page, shift.link, "4721");
  await online(page, "Mozo de prueba");
  const before = await devices(shift.lab);
  await page.close();
  await context.clearCookies();
  const interrupted = await context.newPage();
  let accepted = 0;
  await interrupted.route("**/v1/waiter/recovery", async route => {
    const reply = await route.fetch();
    expect(reply.status()).toBe(200);
    expect(await reply.json()).toEqual({ restored: true });
    accepted++;
    await route.abort("connectionreset");
  });
  await interrupted.goto(shift.lab.origin + "/waiter");
  await expect.poll(() => accepted, { timeout: 10000 }).toBe(1);
  await interrupted.close();
  // route.fetch can populate the context cookie jar even if the browser
  // did not receive the reply. Simulate the lost Set-Cookie explicitly.
  await context.clearCookies();
  const next = await context.newPage();
  let challenges = 0;
  next.on("request", req => { if (req.url().endsWith("/recovery/challenge")) challenges++; });
  await next.goto(shift.link);
  await online(next, "Mozo de prueba");
  expect(challenges).toBe(1);
  expect(await devices(shift.lab)).toEqual(before);
});

for (const history of [false, true]) {
  single("otra pestaña recupera primero el único respaldo: " + (history ? "historial del QR" : "favorito"),
    async ({ page, context, shift }) => {
      await enter(page, shift.link, "4721");
      await online(page, "Mozo de prueba");
      const before = await devices(shift.lab);
      await page.evaluate(() => localStorage.removeItem("waiter:device:v1"));
      await page.close();
      await context.clearCookies();
      const clean = shift.lab.origin + "/waiter";
      const slow = await context.newPage();
      const fast = await context.newPage();
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      let waiting = false;
      await slow.route("**/v1/waiter/recovery", async route => {
        waiting = true;
        await gate;
        await route.continue();
      });
      try {
        await slow.goto(history ? shift.link : clean);
        await expect.poll(() => waiting, { timeout: 10000 }).toBe(true);
        await fast.goto(clean);
        await online(fast, "Mozo de prueba");
      } finally {
        release();
      }
      await slow.bringToFront();
      await expect(slow.locator("#app:visible, #pin:visible")).toHaveCount(1, { timeout: 14000 });
      const askedForPin = await slow.locator("#pin").isVisible();
      expect(askedForPin, "Continuar el mismo turno sin intervención ni PIN").toBe(false);
      await online(slow, "Mozo de prueba");
      await online(fast, "Mozo de prueba");
      expect(await devices(shift.lab)).toEqual(before);
      expect(shift.counts).toEqual({ pairs: 1, sends: 0 });
    });
}
