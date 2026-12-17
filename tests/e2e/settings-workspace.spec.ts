import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

let app: ElectronApplication;
let page: Page;
let profile = "";

test.beforeEach(async () => {
  profile = await mkdtemp(join(tmpdir(), "gastronomy-settings-workspace-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  expect(
    resolve(await app.evaluate(({ app }) => app.getPath("userData"))),
  ).toBe(resolve(profile));
  await expect(page.getByText("Delta Nube", { exact: true })).toBeVisible();
});

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().forEach((window) => window.destroy()),
  );
  await app?.close();
  if (profile) {
    if (
      dirname(resolve(profile)) !== resolve(tmpdir()) ||
      !basename(profile).startsWith("gastronomy-settings-workspace-")
    )
      throw new Error("Unsafe disposable profile cleanup");
    await rm(profile, { recursive: true, force: true });
  }
});

test("Configuración usa una barra horizontal sobre el panel sin recortar pestañas", async ({}, testInfo) => {
  await page.setViewportSize({ width: 1350, height: 760 });
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  const bar = page.getByRole("tablist", { name: "Secciones de configuración" });
  const tabs = bar.getByRole("tab");
  await expect(tabs).toHaveCount(9);
  await expect(bar).toHaveAttribute("aria-orientation", "horizontal");

  for (const [width, rows] of [
    [1350, 1],
    [1200, 1],
    [1024, 2],
    [500, 3],
  ] as const) {
    await page.setViewportSize({ width, height: 760 });
    await expect
      .poll(() =>
        tabs.evaluateAll(
          (items) =>
            new Set(items.map((item) => item.getBoundingClientRect().top)).size,
        ),
      )
      .toBe(rows);
    const barBox = await bar.boundingBox();
    const panelBox = await page.getByRole("tabpanel").boundingBox();
    expect(barBox!.y + barBox!.height).toBeLessThanOrEqual(panelBox!.y);
    expect(barBox!.width).toBeCloseTo(panelBox!.width, 0);
    expect(barBox!.x + barBox!.width).toBeLessThanOrEqual(width);
    expect(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`configuracion-${width}.png`),
      animations: "disabled",
    });
  }

  await tabs.first().focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tabs.last()).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "Tutorial" })).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(tabs.first()).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: "General" })).toBeVisible();

  await page.setViewportSize({ width: 1350, height: 730 });
  await bar.getByRole("tab", { name: "Impresión" }).click();
  await page
    .getByLabel("Copias", { exact: true })
    .last()
    .scrollIntoViewIfNeeded();
  await expect(bar).toBeInViewport({ ratio: 1 });
  await bar.getByRole("tab", { name: "Textos" }).click();
  const texts = page.getByRole("tabpanel", { name: "Textos" });
  await expect(texts).toBeVisible();
  const barBox = await bar.boundingBox();
  await expect
    .poll(async () => (await texts.boundingBox())!.y)
    .toBeGreaterThanOrEqual(barBox!.y + barBox!.height);
});

test("settings workspace exposes nine sections and persists only explicitly saved edits", async () => {
  const baseline = await page.evaluate(
    async () => (await window.gastronomy.bootstrap()).settings,
  );
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  const tabs = [
    "General",
    "Impresión",
    "Modo Mozo",
    "Textos",
    "Copias de seguridad",
    "Licencia",
    "Página web",
    "Actualizaciones",
    "Tutorial",
  ];
  await expect(page.getByRole("tab")).toHaveCount(9);
  for (const tabName of tabs)
    await expect(
      page.getByRole("tab", { name: tabName, exact: true }),
    ).toBeVisible();
  const save = page.getByRole("button", {
    name: "Guardar configuración",
    exact: true,
  });
  await expect(save).toBeDisabled();
  await expect(
    page.getByText("Sin cambios pendientes", { exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-navigation-dirty="true"]')).toHaveCount(0);

  const businessName = page.getByLabel("Nombre visible", { exact: true });
  const changedName = `${baseline.businessName} workspace E2E`;
  await businessName.fill(changedName);
  await expect(save).toBeEnabled();
  await expect(
    page.getByText("Cambios sin guardar", { exact: true }),
  ).toBeVisible();
  await expect(page.locator('[data-navigation-dirty="true"]')).toHaveCount(1);
  await expect
    .poll(() => page.evaluate(() => window.history.state?.gastronomyDirtyGuard))
    .toBe(true);
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.gastronomy.bootstrap())).settings
          .businessName,
    )
    .toBe(baseline.businessName);

  await save.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Configuración guardada." }),
  ).toBeVisible();
  await expect(page.locator('[data-navigation-dirty="true"]')).toHaveCount(0);
  await expect
    .poll(
      async () =>
        (await page.evaluate(() => window.gastronomy.bootstrap())).settings
          .businessName,
    )
    .toBe(changedName);

  await page.reload();
  await page.getByRole("link", { name: "Configuración", exact: true }).click();
  await expect(businessName).toHaveValue(changedName);
  await expect(save).toBeDisabled();
  await expect(page.locator('[data-navigation-dirty="true"]')).toHaveCount(0);
  const after = await page.evaluate(
    async () => (await window.gastronomy.bootstrap()).settings,
  );
  expect(after.businessName).toBe(changedName);
  expect(after).toEqual({ ...baseline, businessName: changedName });
});
