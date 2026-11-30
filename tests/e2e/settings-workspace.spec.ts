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
