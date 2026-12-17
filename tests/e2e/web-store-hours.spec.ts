import { test, expect } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

test("operación web: dos turnos, un feriado y un horario especial persisten en caja", async ({}, info) => {
  const profile = await mkdtemp(join(tmpdir(), "gastronomy-store-hours-"));
  const app = await launchConfiguredPos({
    args: ["apps/desktop-shell", "--user-data-dir=" + profile],
    cwd: process.cwd(),
    env: {
      ...process.env,
      GASTRONOMY_WEB_PROVISION_URL: "",
      GASTRONOMY_WEB_ORDERS_URL: "",
      GASTRONOMY_WEB_ORDERS_TOKEN: "",
      GASTRONOMY_WEB_ORDERS_STORE_ID: "",
    },
  });
  try {
    // Only simulate an activated site. The editor, IPC validation and SQLite writes are real.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler("gastronomy:getWebSiteStatus");
      ipcMain.handle("gastronomy:getWebSiteStatus", () => ({
        state: "ACTIVE",
        slug: "qa-horarios",
        url: "https://qa-horarios.example",
        displayName: "Horarios QA",
        tagline: "Carta de prueba",
        accent: "#773311",
        designMode: "STANDARD",
        message: "Tienda de prueba",
        bannerDataUrl: null,
        logoDataUrl: null,
      }));
    });
    const page = await app.firstWindow();
    const panel = page.getByRole("region", { name: "Operación de tienda" });
    const schedule = panel.getByRole("region", { name: "Horarios de pedidos web" });
    const open = async () => {
      await page.reload();
      await page.getByRole("link", { name: "Configuración", exact: true }).click();
      await page.getByRole("tab", { name: "Página web", exact: true }).click();
      await expect(schedule).toBeVisible();
    };
    const button = (name: string) => panel.getByRole("button", { name, exact: true });
    const input = (name: string) => schedule.getByLabel(name, { exact: true });
    const save = button("Guardar operación");
    await open();
    await expect(schedule.getByText(/las 24 horas/)).toBeVisible();
    await button("Agregar franja, Viernes").click();
    await button("Agregar franja, Viernes").click();
    await input("Cierra, Viernes, franja 2").fill("02:00");
    await expect(schedule.getByText("+1 día", { exact: true })).toBeVisible();
    await input("Abre, Viernes, franja 2").fill("14:30");
    await expect(schedule.getByRole("alert")).toContainText("superponen");
    await expect(save).toBeDisabled();
    await input("Abre, Viernes, franja 2").fill("19:00");
    await button("Agregar excepción").click();
    await input("Fecha de excepción 1").fill("2026-12-25");
    await button("Agregar excepción").click();
    await input("Fecha de excepción 2").fill("2026-12-25");
    await expect(save).toBeDisabled();
    await input("Fecha de excepción 2").fill("2026-12-31");
    await input("Atención de excepción 2").selectOption("special");
    await input("Cierra, excepción 2, franja 1").fill("16:00");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(save).toBeDisabled();
    const read = () => page.evaluate(() => window.gastronomy.getWebStorePolicy());
    await expect.poll(read).toMatchObject({
      weeklyHours: [
        { day: 5, open: "12:00", close: "15:00" },
        { day: 5, open: "19:00", close: "02:00" },
      ],
      dateExceptions: [
        { date: "2026-12-25", hours: [] },
        { date: "2026-12-31", hours: [{ open: "12:00", close: "16:00" }] },
      ],
    });
    await open();
    await expect(input("Cierra, Viernes, franja 2")).toHaveValue("02:00");
    await expect(input("Atención de excepción 1")).toHaveValue("closed");
    await expect(input("Cierra, excepción 2, franja 1")).toHaveValue("16:00");
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]!.setSize(1366, 1240),
    );
    await schedule.evaluate((node) => node.scrollIntoView({ block: "center" }));
    await expect(schedule).toBeInViewport({ ratio: 0.99 });
    await schedule.screenshot({ path: info.outputPath("horarios-web.png") });
    await button("Quitar franja 1, Viernes").click();
    await button("Quitar excepción 1").click();
    await save.click();
    await expect.poll(read).toMatchObject({
      weeklyHours: [{ day: 5, open: "19:00", close: "02:00" }],
      dateExceptions: [{ date: "2026-12-31", hours: [{ open: "12:00", close: "16:00" }] }],
    });
    await button("Quitar franja 1, Viernes").click();
    await expect(panel.getByText(/Quitaste la última franja/)).toBeVisible();
    await button("Quitar excepción 1").click();
    await save.click();
    await expect.poll(read).toEqual({
      paused: false,
      pauseOffline: false,
      weeklyHours: [],
      upsells: [],
      delivery: null,
    });
  } finally {
    await app.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  }
});
