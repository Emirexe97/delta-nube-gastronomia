import { test, expect } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

test("el bootstrap se recupera con Reintentar y una falla de sección permite regresar a Resumen", async () => {
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-app-state-"));
  let app: Awaited<ReturnType<typeof launchConfiguredPos>> | undefined;
  try {
    app = await launchConfiguredPos({
      args: ["apps/desktop-shell", `--user-data-dir=${profile}`],
      cwd: process.cwd(),
    });
    const page = await app.firstWindow();
    expect(resolve(await app.evaluate(({ app: electronApp }) => electronApp.getPath("userData")))).toBe(resolve(profile));

    await app.evaluate(({ ipcMain }) => {
      const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...args: any[]) => Promise<any>>;
      const original = handlers.get("gastronomy:bootstrap");
      if (!original) throw new Error("No se encontró el handler de bootstrap");
      (ipcMain as any).__qaBootstrapFail = true;
      (ipcMain as any).__qaBootstrapOriginal = original;
      handlers.set("gastronomy:bootstrap", async (...args: any[]) => {
        if ((ipcMain as any).__qaBootstrapFail) throw new Error("Falló la lectura de prueba");
        return original(...args);
      });
    });

    await page.reload();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("No se pudo iniciar", { timeout: 20_000 });
    await expect(alert).toContainText("Falló la lectura de prueba");
    await expect(page.getByRole("button", { name: "Reintentar" })).toBeEnabled();
    await app.evaluate(({ ipcMain }) => { (ipcMain as any).__qaBootstrapFail = false; });
    await page.getByRole("button", { name: "Reintentar" }).click();

    await expect(page.getByRole("heading", { name: "Escritorio / Resumen" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);

    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler("gastronomy:getAuditLog");
      ipcMain.handle("gastronomy:getAuditLog", () => ({ unexpected: true }));
    });
    await page.getByRole("link", { name: "Auditoría", exact: true }).click();
    await expect(page.getByRole("heading", { name: "No se pudo cargar esta sección" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Tus demás secciones siguen disponibles.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Volver al Resumen" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    await page.getByRole("link", { name: "Volver al Resumen" }).click();
    await expect(page.getByRole("heading", { name: "Escritorio / Resumen" })).toBeVisible();

  } finally {
    await app?.close();
    await rm(profile, { recursive: true, force: true });
  }
});
