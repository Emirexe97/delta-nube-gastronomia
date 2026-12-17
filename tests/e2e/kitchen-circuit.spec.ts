import { expect, test, type ElectronApplication } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { launchConfiguredPos } from "./pos-fixture";

const prefix = "gastronomy-kitchen-circuit-";
type Driver = { __kitchenProbe: { sent: number; offline: boolean } };

test("circuito de comandas: 20 muestras, corte, reintento y recepción observada sin reimprimir", async ({}, info) => {
  test.setTimeout(120_000);
  const profile = await mkdtemp(join(tmpdir(), prefix));
  let electron: ElectronApplication | undefined;
  try {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        (item): item is [string, string] =>
          !/^GASTRONOMY_/i.test(item[0]) && typeof item[1] === "string",
      ),
    );
    electron = await launchConfiguredPos({
      args: [
        "apps/desktop-shell",
        "--disable-background-networking",
        "--user-data-dir=" + profile,
      ],
      env: {
        ...env,
        GASTRONOMY_E2E_BACKGROUND: "1",
        GASTRONOMY_WEB_PROVISION_URL: "http://127.0.0.1:1",
        GASTRONOMY_WAITER_PROVISION_URL: "http://127.0.0.1:1",
      },
    });
    const page = await electron.firstWindow();
    await electron.evaluate(({ app, BrowserWindow }, profile) => {
      if (app.isPackaged || app.getPath("userData") !== profile)
        throw Error("Perfil incorrecto");
      const state = { sent: 0, offline: false };
      (app as unknown as Driver).__kitchenProbe = state;
      const install = (win: Electron.BrowserWindow) => {
        win.webContents.getPrintersAsync = async () => [
          {
            name: "QA",
            displayName: "QA",
            description: "QA",
            isDefault: true,
            status: 0,
            options: {},
          },
        ];
        win.webContents.print = (_options, done) => {
          state.sent++;
          if (state.offline) done?.(false, "Desconexión QA");
          else done?.(true, "");
        };
      };
      app.on("browser-window-created", (_, win) => install(win));
      BrowserWindow.getAllWindows().forEach(install);
    }, profile);
    const sent = () =>
      electron!.evaluate(
        ({ app }) => (app as unknown as Driver).__kitchenProbe.sent,
      );
    const offline = (value: boolean) =>
      electron!.evaluate(({ app }, down) => {
        (app as unknown as Driver).__kitchenProbe.offline = down;
      }, value);
    const read = () =>
      page.evaluate(() => window.gastronomy.getKitchenCircuit!());
    expect((await read()).session).toBeNull();
    const setup = await page.evaluate(async () => {
      const api = window.gastronomy;
      const { settings } = await api.bootstrap();
      const waiter = await api.createUser({
        fullName: "Mozo QA",
        roleCode: "WAITER",
        pin: "274815",
        authorizerPin: "748259",
      });
      await api.saveSettings({
        ...settings,
        printing: {
          ...settings.printing,
          kitchen: {
            ...settings.printing.kitchen,
            mode: "SYSTEM_DIRECT",
            deviceName: "QA",
            copies: 1,
            autoPaper: false,
          },
        },
      });
      const session = await api.openCashSession({ openingAmountMinor: 0 });
      const create = async () => {
        const order = await api.createOrder({
          type: "TAKEAWAY",
          customerName: "Cliente de laboratorio",
          customerPhone: "11 5555-0101",
        });
        await api.addOrderItem({
          orderId: order.id,
          productId: "starter-muzza-grande",
        });
        await api.confirmOrder({ orderId: order.id });
        return order.id;
      };
      // Simulated observations exercise the transport and the math. They
      // cannot be used to estimate physical or staff performance.
      for (let i = 0; i < 20; i++) {
        const orderId = await create();
        const { jobId } = await api.printOrder({
          orderId,
          kind: "KITCHEN_ORDER",
        });
        await api.recordKitchenMilestone!({
          jobId,
          cashSessionId: session.id,
          milestone: "ARRIVAL",
        });
        await api.recordKitchenMilestone!({
          jobId,
          cashSessionId: session.id,
          milestone: "ACK",
        });
      }
      const interrupted = await create();
      const observed = await create();
      return {
        interrupted,
        observed,
        cashSessionId: session.id,
        waiter: waiter.id,
      };
    });
    const baseline = await read();
    for (const stage of Object.values(baseline.stages)) {
      expect(stage.samples).toBe(20);
      expect(stage.p50Ms).toBeGreaterThanOrEqual(0);
      expect(stage.p95Ms).toBeGreaterThanOrEqual(stage.p50Ms!);
    }
    const print = (orderId: string) =>
      page.evaluate(
        (orderId) =>
          window.gastronomy.printOrder({ orderId, kind: "KITCHEN_ORDER" }),
        orderId,
      );
    await offline(true);
    await expect(print(setup.interrupted)).rejects.toThrow(/Desconexión QA/);
    const failed = (await read()).rows.find((r) => r.status === "FAILED")!;
    expect(failed.interruption).toBe("FAILED");
    await offline(false);
    await page.evaluate(
      (jobId) => window.gastronomy.retryPrint({ jobId }),
      failed.jobId,
    );
    expect((await read()).stages).toEqual(baseline.stages);
    const { jobId } = await print(setup.observed);
    await print(setup.observed);
    const before = await sent();
    expect(before).toBe(24);
    const report = await read();
    expect(report.reprints).toBe(1);
    expect(report.rows).toHaveLength(22);
    expect(report.stages.confirmationToArrival.samples).toBe(20);
    expect(JSON.stringify(report)).not.toContain("Cliente de laboratorio");
    await page.reload();
    await page.getByRole("link", { name: "Resumen", exact: true }).click();
    const open = page.getByRole("button", {
      name: "Tiempos de cocina",
      exact: true,
    });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Tiempos de cocina" });
    const ticket = dialog.getByRole("article", { name: /Pedido #22 / });
    await expect(ticket).toContainText("Sin llegada registrada");
    await expect(
      ticket.getByRole("button", { name: /Cocina dio el OK/ }),
    ).toBeDisabled();
    await expect(
      dialog.getByRole("row", { name: /Confirmación → cocina/ }),
    ).toContainText("20");
    await page.screenshot({
      path: info.outputPath("tiempos-turno.png"),
      animations: "disabled",
    });
    await ticket.getByRole("button", { name: /Llegó el papel/ }).click();
    await expect(ticket).toContainText("Falta el OK");
    expect((await read()).stages.confirmationToArrival.samples).toBe(21);
    expect((await read()).stages.arrivalToAck.samples).toBe(20);
    await ticket.getByRole("button", { name: /Cocina dio el OK/ }).click();
    await expect(ticket).toContainText("Con OK");
    await expect(ticket).toContainText("hasta cocina");
    expect((await read()).stages.arrivalToAck.samples).toBe(21);
    await ticket.getByRole("button", { name: "Registrar corte" }).click();
    await ticket.getByRole("button", { name: "Confirmar corte" }).click();
    await expect(ticket).toContainText("Corte registrado");
    await dialog.getByLabel("Filtrar comandas").selectOption("cuts");
    await expect(dialog.getByRole("article")).toHaveCount(2);
    await expect(dialog).toContainText("Reintento");
    await page.screenshot({
      path: info.outputPath("tiempos-cortes.png"),
      animations: "disabled",
    });
    const after = await read();
    expect(after.stages).toEqual(baseline.stages);
    expect(
      after.rows.find((row) => row.jobId === jobId)?.acknowledgedAt,
    ).toBeTruthy();
    expect(await sent()).toBe(before);
    await writeFile(
      info.outputPath("muestra-qa.json"),
      JSON.stringify(
        {
          alcance:
            "Electron local. Impresora simulada. Marcas sintéticas sin demora intencional, no miden papel ni respuesta humana real.",
          ...after.stages,
          interrupciones: after.rows.filter((r) => r.interruption).length,
          reimpresiones: after.reprints,
        },
        null,
        2,
      ),
    );
    await page.setViewportSize({ width: 500, height: 800 });
    expect(
      await dialog
        .locator(".kc-panel")
        .evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
    await page.evaluate(
      (userId) => window.gastronomy.switchOperator!({ userId, pin: "274815" }),
      setup.waiter,
    );
    await expect(read()).rejects.toThrow(/permiso/);
    await expect(
      page.evaluate(
        (input) => window.gastronomy.recordKitchenMilestone!(input),
        {
          cashSessionId: setup.cashSessionId,
          jobId,
          milestone: "CUT" as const,
        },
      ),
    ).rejects.toThrow(/permiso/);
  } finally {
    try {
      await electron?.close();
    } finally {
      if (
        dirname(resolve(profile)) !== resolve(tmpdir()) ||
        !basename(profile).startsWith(prefix)
      )
        throw Error("Perfil fuera del directorio de pruebas");
      await rm(profile, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 250,
      });
    }
  }
});
