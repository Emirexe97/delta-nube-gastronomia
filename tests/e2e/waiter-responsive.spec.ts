import { test, expect, type Locator, type Page } from "@playwright/test";
import { fixture, sampleState } from "./waiter-session-fixture";

test.use({ hasTouch: true, isMobile: true, reducedMotion: "reduce" });

// Check the actual hit target, not just Playwright's DOM visibility. Scroll the
// document into the space left by the sticky header and action dock.
async function reachable(page: Page, target: Locator, modal = false) {
  await expect(target).toBeVisible();
  await target.scrollIntoViewIfNeeded();
  await target.evaluate((node, inModal) => {
    const rect = node.getBoundingClientRect();
    const dialog = node.closest("dialog");
    if (inModal && dialog) {
      const bounds = dialog.getBoundingClientRect();
      dialog.scrollTop += rect.top - (bounds.top + (dialog.clientHeight - rect.height) / 2);
    } else {
      const header = document.querySelector("header")!.getBoundingClientRect();
      const dock = document.querySelector<HTMLElement>("#sendBar")!;
      const bottom = dock.hidden ? innerHeight : dock.getBoundingClientRect().top;
      window.scrollBy(0, rect.top - (header.bottom + (bottom - header.bottom - rect.height) / 2));
    }
  }, modal);
  const geometry = await target.evaluate((node, inModal) => {
    const r = node.getBoundingClientRect();
    const dialog = node.closest("dialog");
    const header = document.querySelector("header")!.getBoundingClientRect();
    const dock = document.querySelector<HTMLElement>("#sendBar")!;
    const inDock = !!node.closest("#sendBar");
    const inHeader = !!node.closest("header");
    const top = inModal && dialog ? Math.max(0, dialog.getBoundingClientRect().top) : inHeader ? 0 : header.bottom;
    const bottom = inModal && dialog ? Math.min(innerHeight, dialog.getBoundingClientRect().bottom)
      : inDock || dock.hidden ? innerHeight : dock.getBoundingClientRect().top;
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { x: r.left, right: r.right, width: r.width, height: r.height, y: r.top, end: r.bottom,
      top, bottom, viewport: innerWidth, hit: !!hit && (node === hit || node.contains(hit)),
      documentWidth: document.documentElement.scrollWidth };
  }, modal);
  expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewport);
  expect(geometry.width).toBeGreaterThanOrEqual(44);
  expect(geometry.height).toBeGreaterThanOrEqual(44);
  expect(geometry.x).toBeGreaterThanOrEqual(-1);
  expect(geometry.right).toBeLessThanOrEqual(geometry.viewport + 1);
  expect(geometry.y).toBeGreaterThanOrEqual(geometry.top - 1);
  expect(geometry.end).toBeLessThanOrEqual(geometry.bottom + 1);
  expect(geometry.hit).toBe(true);
}

async function nonOverlappingActions(container: Locator) {
  const overlaps = await container.evaluate(node => {
    const buttons = Array.from(node.querySelectorAll("button")).filter(button =>
      button.getClientRects().length && getComputedStyle(button).visibility !== "hidden");
    return buttons.some((a, i) => buttons.slice(i + 1).some(b => {
      const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
      return Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 &&
        Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1;
    }));
  });
  expect(overlaps).toBe(false);
}

test("Modo Mozo: acciones táctiles y desplazamiento en tamaños estrechos y bajos", async ({ page }) => {
  test.setTimeout(180_000);
  const state = sampleState();
  state.waiter.name = "María Fernanda del Valle · Turno de salón";
  state.tables[0].name = "Mesa 4 · Terraza cubierta junto a la ventana";
  state.menu.categories = [
    { id: "food", name: "Platos principales de la casa" },
    { id: "drinks", name: "Bebidas" },
    { id: "dessert", name: "Postres" },
    { id: "special", name: "Especialidades de temporada" },
    { id: "more", name: "Cafetería" },
  ];
  const lastName = "Milanesa de berenjena con puré de papas y ensalada fresca";
  state.menu.products = [
    { id: "dish", name: "Milanesa", categoryId: "food" },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: "special-" + i, name: i === 11 ? lastName : "Especialidad de la casa número " + (i + 1),
      categoryId: "special",
    })),
  ];
  const mock = await fixture(state);
  const tap = async (target: Locator, modal = false) => {
    await reachable(page, target, modal);
    await target.tap();
  };
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(mock.origin + "/waiter#tenant=test-tenant&terminal=test-terminal&challenge=demo");
    await page.locator("#pin").fill("1234");
    await page.locator("#pairSubmit").tap();
    await expect(page.locator("#welcome")).toContainText(state.waiter.name);

    for (const [width, height] of [[280, 568], [320, 568], [360, 640], [390, 844], [430, 932], [667, 320]]) {
      await test.step(`Flujo táctil ${width}×${height}`, async () => {
        await page.setViewportSize({ width, height });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await tap(page.getByRole("button", { name: state.tables[0].name, exact: true }));
        await expect(page.locator("#menuCard")).toBeVisible();
        await expect(page.locator("#productSearch")).not.toBeFocused();
        await expect(page.locator("#catalogTitle")).toHaveText("¿Qué te pidieron?");
        await tap(page.locator("#categories").getByRole("button", { name: /Más/ }));
        const categories = page.locator("#categoryList");
        await expect(categories).toBeVisible();
        await tap(categories.getByRole("button", { name: "Especialidades de temporada", exact: true }), true);
        const add = page.getByRole("button", { name: "Agregar " + lastName, exact: true });
        await tap(add);
        await expect(page.locator("#reviewOrder")).toBeVisible();
        const note = page.getByRole("button", { name: "Observaciones: " + lastName, exact: true });
        await tap(note);
        const dialog = page.locator("#itemDialog");
        await expect(dialog).toBeVisible();
        await reachable(page, dialog.locator("#itemNote"), true);
        await dialog.locator("#itemNote").fill("Sin sal ni cebolla; separar la guarnición y avisar antes de servir.");
        await tap(dialog.locator("#saveItem"), true);
        await tap(page.locator("#reviewOrder"));
        await expect(page.locator("#draftCard")).toBeVisible();
        await tap(page.locator("#draft .edit-line-note").first());
        await expect(dialog.locator("#itemNote")).toHaveValue(/Sin sal/);
        await dialog.locator("#itemNote").fill("Sin sal ni cebolla; servir la guarnición aparte.");
        await tap(dialog.locator("#saveItem"), true);
        await nonOverlappingActions(page.locator("#sendBar"));
        await tap(page.locator("#changePrint"));
        const print = page.locator("#printDialog");
        await expect(print).toBeVisible();
        await nonOverlappingActions(print);
        await reachable(page, print.locator("#scopeFull"), true);
        await tap(print.locator("#scopeAdded"), true);
        await expect(print).toBeHidden();
        await tap(page.locator("#changePrint"));
        await tap(print.locator("#scopeCancel"), true);
        await expect(print).toBeHidden();
        // Reset the draft without submitting, so the next size exercises the
        // same entry points in the same paired session.
        page.once("dialog", dialog => dialog.accept());
        await tap(page.locator("#clearDraft"));
        await tap(page.locator("#stageBack"));
        await expect(page.locator("#tableChooser")).toBeVisible();
      });
    }
    expect(mock.calls.some(call => call.method === "waiter.submitBatch" || call.method === "waiter.reprintTable")).toBe(false);
  } finally {
    mock.release();
    mock.server.closeAllConnections();
    await new Promise<void>(resolve => mock.server.close(() => resolve()));
  }
});
