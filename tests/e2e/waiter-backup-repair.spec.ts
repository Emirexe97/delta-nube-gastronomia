import { expect, type Page } from "@playwright/test";
import { test, recognized } from "./waiter-turn-lab";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: "block" });
test.setTimeout(100_000);

// Read the real persisted proof, never return or print its credentials.
async function hasProof(page: Page) {
  return page.evaluate(() => new Promise<boolean>((resolve, reject) => {
    const open = indexedDB.open("waiter-turn-v1", 1);
    open.onupgradeneeded = () => open.transaction?.abort();
    open.onerror = () => {
      if (open.error?.name === "AbortError") resolve(false);
      else reject(open.error);
    };
    open.onblocked = () => reject(new Error("Base local bloqueada"));
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains("device")) { db.close(); resolve(false); return; }
      const tx = db.transaction("device", "readonly");
      const read = tx.objectStore("device").get("current");
      tx.oncomplete = () => {
        const saved = read.result;
        db.close();
        resolve(!!saved?.id && !!saved?.generation && typeof saved?.ticket === "string" &&
          !!saved.ticket && saved?.key?.extractable === false);
      };
      tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }));
}

async function watchStorage(page: Page, initiallyBlocked: boolean) {
  await page.addInitScript(({ initiallyBlocked }) => {
    const w = window as Window & { idbGuard?: { blocked: boolean; tries: number; pinSeen: boolean } };
    const original = window.indexedDB;
    const guard = w.idbGuard = { blocked: initiallyBlocked, tries: 0, pinSeen: false };
    Object.defineProperty(window, "indexedDB", { configurable: true, get() {
      if (guard.blocked) {
        guard.tries++;
        throw new DOMException("Corte temporal", "SecurityError");
      }
      return original;
    } });
    const checkPin = () => {
      const pin = document.querySelector<HTMLElement>("#pin");
      if (pin && pin.getClientRects().length && getComputedStyle(pin).visibility !== "hidden")
        guard.pinSeen = true;
    };
    new MutationObserver(checkPin).observe(document, { attributes: true, childList: true, subtree: true });
    const frame = () => { checkPin(); requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  }, { initiallyBlocked });
}

async function guardState(page: Page) {
  return page.evaluate(() => (window as Window & {
    idbGuard?: { blocked: boolean; tries: number; pinSeen: boolean }
  }).idbGuard!);
}

async function releaseStorage(page: Page) {
  await page.evaluate(() => {
    (window as Window & { idbGuard?: { blocked: boolean } }).idbGuard!.blocked = false;
  });
}

async function deleteProof(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase("waiter-turn-v1");
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Base local bloqueada al borrarla"));
  }));
}

async function expectProof(page: Page) {
  await expect.poll(() => hasProof(page), { timeout: 25_000 }).toBe(true);
}

for (const mode of ["control", "bloqueo-en-confirmacion", "perdida-base-local", "historial-12s", "limpia-12s"] as const) {
  test("repara respaldo del turno: " + mode, async ({ page, context, turn }) => {
    let qr = "";
    page.on("framenavigated", frame => {
      if (frame.url().startsWith(turn.origin + "/waiter#")) qr = frame.url();
    });
    let cut = false;
    if (mode === "bloqueo-en-confirmacion") {
      await watchStorage(page, false);
      await page.route("**/v1/waiter/pair/*", async route => {
        const response = await route.fetch();
        if ((await response.json()).status === "completed") {
          cut = true;
          await page.evaluate(() => {
            (window as Window & { idbGuard?: { blocked: boolean } }).idbGuard!.blocked = true;
          });
        }
        await route.fulfill({ response });
      });
    }
    await turn.enter(page, 0);
    await recognized(page, 0);
    expect(qr.length).toBeGreaterThan(0);
    const original = await turn.devices();
    expect(original).toHaveLength(1);
    if (mode === "bloqueo-en-confirmacion") {
      expect(cut).toBe(true);
      expect((await guardState(page)).tries).toBeGreaterThan(0);
      await expect(page.locator("#sessionMenuTrigger")).toBeVisible();
      await page.locator("#sessionMenuTrigger").click();
      await expect(page.locator("#recoveryStatus")).not.toContainText("configurada");
      await page.locator("#closeSession").click();
      await releaseStorage(page);
    } else {
      await expectProof(page);
    }
    if (mode === "perdida-base-local") {
      await deleteProof(page);
      expect(await hasProof(page)).toBe(false);
      // Force a render after actual eviction, then inspect the session menu.
      await page.locator("#sessionMenuTrigger").click();
      await expect(page.locator("#recoveryStatus")).not.toContainText("configurada");
      await page.locator("#closeSession").click();
    }
    const locked = mode === "historial-12s" || mode === "limpia-12s";
    if (locked) await page.evaluate(() => localStorage.clear());
    await page.close();

    if (locked) {
      await context.clearCookies();
      const waiting = await context.newPage();
      await watchStorage(waiting, true);
      let navigations = 0;
      waiting.on("request", req => {
        if (req.isNavigationRequest() && req.frame() === waiting.mainFrame()) navigations++;
      });
      await waiting.goto(mode === "historial-12s" ? qr : turn.origin + "/waiter");
      await expect(waiting.locator("#retrySession")).toBeVisible({ timeout: 20_000 });
      // Keep the client storage unavailable long enough to expose erroneous
      // PIN fallbacks; the guard records even transient visible PINs.
      await waiting.waitForTimeout(12_000);
      const guarded = await guardState(waiting);
      expect(guarded.tries).toBeGreaterThan(0);
      expect(guarded.pinSeen).toBe(false);
      await releaseStorage(waiting);
      await recognized(waiting, 0);
      expect((await guardState(waiting)).pinSeen).toBe(false);
      expect(navigations).toBe(1);
      await expectProof(waiting);
      await waiting.close();
    } else {
      // Retained HttpOnly cookie must lead to a real backup, not a UI marker.
      const viaCookie = await context.newPage();
      await viaCookie.goto(turn.origin + "/waiter");
      await recognized(viaCookie, 0);
      await expectProof(viaCookie);
      await viaCookie.locator("#sessionMenuTrigger").click();
      await expect(viaCookie.locator("#recoveryStatus")).toContainText("configurada");
      await viaCookie.locator("#closeSession").click();
      await viaCookie.close();
    }

    await context.clearCookies();
    const restored = await context.newPage();
    let challenges = 0;
    restored.on("request", req => { if (req.url().endsWith("/recovery/challenge")) challenges++; });
    await restored.goto(turn.origin + "/waiter");
    await recognized(restored, 0);
    expect(challenges).toBeGreaterThan(0);
    await expectProof(restored);
    expect(await turn.devices()).toEqual(original);
    expect(turn.traffic.pairs).toBe(1);
    expect(turn.traffic.sends).toHaveLength(0);
    await restored.close();
  });
}

for (const mode of ["historial", "normal", "historial-con-marca"] as const) {
  test("recupera automáticamente tras un segundo corte de cookie: " + mode, async ({ page, context, turn }) => {
    let qr = "";
    page.on("framenavigated", frame => {
      if (frame.url().startsWith(turn.origin + "/waiter#")) qr = frame.url();
    });
    await turn.enter(page, 0);
    await recognized(page, 0);
    await expectProof(page);
    expect(qr.length).toBeGreaterThan(0);
    const original = await turn.devices();
    expect(original).toHaveLength(1);
    if (mode !== "historial-con-marca") await page.evaluate(() => localStorage.clear());
    await page.close();
    await context.clearCookies();
    await turn.restartRelay();

    const next = await context.newPage();
    await watchStorage(next, false);
    let proofs = 0, drops = 0, navigations = 0;
    next.on("request", req => {
      if (req.isNavigationRequest() && req.frame() === next.mainFrame()) navigations++;
    });
    await next.route("**/v1/waiter/recovery", async route => {
      proofs++;
      if (proofs > 1) { await route.continue(); return; }
      const reply = await route.fetch();
      expect(reply.status()).toBe(200);
      const headers = { ...reply.headers() };
      expect(!!headers["set-cookie"]).toBe(true);
      delete headers["set-cookie"];
      await context.clearCookies();
      drops++;
      await route.fulfill({ status: 200, headers, body: await reply.body() });
    });
    await next.goto(mode === "normal" ? turn.origin + "/waiter" : qr);
    await expect.poll(() => drops, { timeout: 20_000 }).toBe(1);
    // No online event, manual retry, PIN or reload: repeat the proof on the
    // same page after the first recovery's cookie was lost.
    await recognized(next, 0);
    await expectProof(next);
    expect(proofs).toBeGreaterThan(1);
    expect((await guardState(next)).pinSeen).toBe(false);
    expect(navigations).toBe(1);
    expect(await turn.devices()).toEqual(original);
    expect(turn.traffic.pairs).toBe(1);
    expect(turn.traffic.sends).toHaveLength(0);
    await next.close();
  });
}
