import { expect, type Page } from "@playwright/test";
import { test, recognized } from "./waiter-turn-lab";

// Fail only localStorage writes; reads, removals and sessionStorage remain real.
async function pressure(page: Page, prefix: string) {
  await page.evaluate(prefix => {
    const w = window as typeof window & { quotaPrefix?: string; quotaFailures?: number };
    w.quotaPrefix = prefix;
    w.quotaFailures = 0;
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && w.quotaPrefix && key.startsWith(w.quotaPrefix)) {
        w.quotaFailures = (w.quotaFailures ?? 0) + 1;
        throw new DOMException("Storage full", "QuotaExceededError");
      }
      return original.call(this, key, value);
    };
  }, prefix);
}

async function release(page: Page) {
  await page.evaluate(() => { (window as typeof window & { quotaPrefix?: string }).quotaPrefix = ""; });
}

async function failures(page: Page) {
  return page.evaluate(() => (window as typeof window & { quotaFailures?: number }).quotaFailures ?? 0);
}

async function stored(page: Page, prefix: string) {
  return page.evaluate(prefix => Object.keys(localStorage)
    .filter(key => key.startsWith(prefix)).map(key => localStorage.getItem(key)), prefix);
}

async function setup(page: Page, turn: {
  enter: (page: Page, index: number) => Promise<void>;
}) {
  await turn.enter(page, 0);
  await recognized(page, 0);
  await page.getByRole("button", { name: "Mesa 41", exact: true }).click();
  await expect(page.locator("#productSearch")).toBeVisible();
}

async function addDish(page: Page) {
  await page.locator("#productSearch").fill("QA Ravioles");
  await page.locator(".product-name").filter({ hasText: "QA Ravioles" }).click();
}

test.use({ serviceWorkers: "block", hasTouch: true, viewport: { width: 390, height: 844 } });

test("sin espacio para el borrador no se ofrece guardarlo ni se envía; al liberar se recupera", async ({ page, turn }) => {
  test.setTimeout(90000);
  await setup(page, turn);
  await pressure(page, "waiter:draft:v1:");
  await addDish(page);
  await expect(page.locator("#appMessage")).toContainText("No se pudo guardar el borrador");
  expect(await failures(page)).toBeGreaterThan(0);
  await page.locator("#reviewOrder").click();
  await expect(page.locator("#parkDraft")).toBeDisabled();
  expect(turn.traffic.sends).toHaveLength(0);
  expect(await turn.slips()).toHaveLength(0);
  // The in-memory draft survives the failed write. Another edit retries
  // persistence after space is freed.
  await release(page);
  await page.locator("#addMore").click();
  await addDish(page);
  await page.locator("#reviewOrder").click();
  await expect(page.locator("#parkDraft")).toBeEnabled();
  expect(await stored(page, "waiter:draft:v1:")).toHaveLength(1);
  expect(turn.traffic.sends).toHaveLength(0);
  expect(turn.traffic.pairs).toBe(1);
  await recognized(page, 0);
});

test("sin espacio para el pendiente no envía ni marca confirmado; reintenta una sola vez al liberar", async ({ page, turn }) => {
  test.setTimeout(90000);
  await setup(page, turn);
  await addDish(page);
  await page.locator("#reviewOrder").click();
  const before = await stored(page, "waiter:draft:v1:");
  expect(before).toHaveLength(1);
  await pressure(page, "waiter:pending:v1:");
  await page.locator("#send").click();
  await expect(page.locator("#appMessage")).toContainText("No pudimos guardar el pedido");
  expect(await failures(page)).toBeGreaterThan(0);
  expect(await stored(page, "waiter:pending:v1:")).toEqual([]);
  expect(await stored(page, "waiter:draft:v1:")).toEqual(before);
  await expect(page.locator("#draft")).toContainText("QA Ravioles");
  expect(turn.traffic.sends).toHaveLength(0);
  expect(await turn.slips()).toHaveLength(0);
  await release(page);
  await page.locator("#send").click();
  await expect.poll(() => turn.traffic.sends.length, { timeout: 20000 }).toBe(1);
  await expect.poll(async () => (await turn.slips()).length, { timeout: 20000 }).toBe(1);
  expect(turn.traffic.sends).toHaveLength(1);
  expect(turn.traffic.pairs).toBe(1);
  await recognized(page, 0);
});

test("sin espacio al poner en cola sin red no aparece como guardado ni se envía al reconectar", async ({ page, context, turn }) => {
  test.setTimeout(90000);
  try {
    await setup(page, turn);
    await addDish(page);
    await page.locator("#reviewOrder").click();
    await pressure(page, "waiter:pending:v1:");
    await context.setOffline(true);
    await expect(page.locator("#queueOffline")).toBeEnabled({ timeout: 20000 });
    page.once("dialog", dialog => void dialog.accept());
    await page.locator("#queueOffline").click();
    await expect(page.locator("#appMessage")).toContainText("No pudimos guardar el pedido");
    await expect(page.locator("#pendingTitle")).not.toContainText("Guardado");
    expect(await failures(page)).toBeGreaterThan(0);
    expect(await stored(page, "waiter:pending:v1:")).toEqual([]);
    await context.setOffline(false);
    await expect(page.locator("#connection")).toHaveText("En línea", { timeout: 20000 });
    await recognized(page, 0);
    expect(turn.traffic.pairs).toBe(1);
    expect(turn.traffic.sends).toHaveLength(0);
    expect(await turn.slips()).toHaveLength(0);
  } finally {
    await context.setOffline(false);
  }
});
