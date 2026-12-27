import { launchConfiguredPos } from "./pos-fixture";
import {
  test,
  expect,
  type ElectronApplication,
  type Page,
} from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let app: ElectronApplication;
let page: Page;
let userData = "";

async function launch(printers: unknown[], failDirect = false) {
  userData = await mkdtemp(join(tmpdir(), "gastronomy-print-preview-"));
  app = await launchConfiguredPos({
    args: ["apps/desktop-shell", `--user-data-dir=${userData}`],
    cwd: process.cwd(),
  });
  page = await app.firstWindow();
  await app.evaluate(
    ({ app: electronApp, BrowserWindow }, { available, fail }) => {
      (electronApp as any).__printCount = 0;
      (electronApp as any).__lastPrintOptions = null;
      (electronApp as any).__printCaptures = [];
      const install = (window: any) => {
        window.webContents.getPrintersAsync = async () => available;
        window.webContents.print = (
          options: unknown,
          callback: (ok: boolean, reason?: string) => void,
        ) => {
          (electronApp as any).__lastPrintOptions = options;
          (electronApp as any).__printCount += 1;
          (electronApp as any).__printCaptures.push({
            options,
            html: decodeURIComponent(window.webContents.getURL().split(",").slice(1).join(",")),
          });
          const count = (electronApp as any).__printCount;
          callback(
            !(fail && count === 1),
            fail && count === 1 ? "offline" : undefined,
          );
        };
      };
      electronApp.on("browser-window-created", (_event: unknown, window: any) =>
        install(window),
      );
      for (const window of BrowserWindow.getAllWindows()) install(window);
    },
    { available: printers, fail: failDirect },
  );
}

async function settingsFor(
  mode: "SYSTEM_DIALOG" | "SYSTEM_DIRECT",
  deviceName = "",
) {
  return page.evaluate(
    async ({ mode, deviceName }) => {
      const data = await (window as any).gastronomy.bootstrap();
      return {
        ...data.settings,
        printing: {
          ...data.settings.printing,
          bill: { ...data.settings.printing.bill, mode, deviceName, autoPaper: false },
        },
      };
    },
    { mode, deviceName },
  );
}

async function startTest(settings: unknown) {
  await page.evaluate((value) => {
    (window as any).__printResult = null;
    void (window as any).gastronomy
      .testPrinter({ kind: "CUSTOMER_BILL", settings: value })
      .then((result: unknown) => ((window as any).__printResult = result))
      .catch(
        (error: Error) =>
          ((window as any).__printResult = { error: error.message }),
      );
  }, settings);
}

async function previewWindow() {
  await expect
    .poll(
      () =>
        app
          .windows()
          .filter((candidate) =>
            candidate.url().includes("print-preview-controls"),
          ).length,
      { timeout: 30_000 },
    )
    .toBe(1);
  return app
    .windows()
    .find((candidate) => candidate.url().includes("print-preview-controls"))!;
}

async function cancelPreview(preview: Page) {
  const cancel = preview.getByRole("button", { name: "Cancelar" });
  try {
    await cancel.click();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      !/target page, context or browser has been closed|target closed/i.test(
        message,
      )
    ) {
      throw error;
    }
    // The cancel handler destroys the preview window. Playwright can report
    // that closure before its click action has completed; accept that only
    // after Electron confirms the preview window is gone.
    await expect.poll(() => preview.isClosed()).toBe(true);
  }
  await expect
    .poll(
      () =>
        app
          .windows()
          .filter((candidate) =>
            candidate.url().includes("print-preview-controls"),
          ).length,
    )
    .toBe(0);
}

async function result() {
  return expect
    .poll(() => page.evaluate(() => (window as any).__printResult))
    .not.toBeNull();
}

test.afterEach(async () => {
  await app?.evaluate(({ BrowserWindow }) => {
    for (const window of BrowserWindow.getAllWindows()) window.destroy();
  });
  await app?.close();
  if (userData) await rm(userData, { recursive: true, force: true });
});

test("SYSTEM_DIALOG muestra ticket real y cancelar no imprime", async () => {
  await launch([]);
  await startTest(await settingsFor("SYSTEM_DIALOG"));
  const preview = await previewWindow();
  await expect(preview.getByText("PRUEBA DE IMPRESIÓN")).toBeVisible();
  await preview.screenshot({ path: test.info().outputPath("preview.png") });
  await cancelPreview(preview);
  await result();
  expect(await page.evaluate(() => (window as any).__printResult)).toEqual({
    printed: false,
    message: "Impresión cancelada. No se imprimió nada.",
  });
  expect(
    await app.evaluate(
      ({ app: electronApp }) => (electronApp as any).__printCount,
    ),
  ).toBe(0);
});

test("SYSTEM_DIRECT sin destino abre preview y cancelar no imprime", async () => {
  await launch([]);
  await startTest(await settingsFor("SYSTEM_DIRECT"));
  const preview = await previewWindow();
  await expect(preview.getByText("PRUEBA DE IMPRESIÓN")).toBeVisible();
  await cancelPreview(preview);
  await result();
  expect(
    await app.evaluate(
      ({ app: electronApp }) => (electronApp as any).__printCount,
    ),
  ).toBe(0);
});

test("SYSTEM_DIRECT con default válido imprime sin preview", async () => {
  await launch([{ name: "Mock Printer", isDefault: true }]);
  await startTest(await settingsFor("SYSTEM_DIRECT"));
  await result();
  await expect
    .poll(
      () =>
        app
          .windows()
          .filter((candidate) =>
            candidate.url().includes("print-preview-controls"),
          ).length,
    )
    .toBe(0);
  await expect
    .poll(() => page.evaluate(() => (window as any).__printResult.printed))
    .toBe(true);
  expect(
    await app.evaluate(
      ({ app: electronApp }) => (electronApp as any).__printCount,
    ),
  ).toBe(1);
});

test("Imprimir prueba usa una copia corta del perfil en edición", async () => {
  await launch([{ name: "Mock Printer", isDefault: true }]);
  const baseline = await page.evaluate(async () => (await window.gastronomy.bootstrap()).settings);
  const edited = structuredClone(baseline);
  const kinds = ["KITCHEN_ORDER", "CUSTOMER_BILL"] as const;
  for (const kind of kinds) {
    const kitchen = kind === "KITCHEN_ORDER";
    const profile = kitchen ? edited.printing.kitchen : edited.printing.bill;
    profile.mode = "SYSTEM_DIRECT";
    profile.paperWidth = kitchen ? "58mm" : "80mm";
    profile.copies = 3;
    profile.feedLinesBeforeCut = 8;
    const result = await page.evaluate(({ kind, settings }) =>
      window.gastronomy.testPrinter({ kind, settings }), { kind, settings: edited });
    expect(result.printed).toBe(true);
  }

  const captures = await app.evaluate(({ app }) => (app as any).__printCaptures);
  expect(captures).toHaveLength(2);
  for (const [index, capture] of captures.entries()) {
    expect(capture.options.copies).toBe(1);
    expect(capture.options.pageSize.width).toBe(index === 0 ? 58_000 : 72_000);
    expect(capture.options.pageSize.height).toBeLessThanOrEqual(60_000);
    expect(capture.html).toContain("PRUEBA DE IMPRESIÓN");
    expect(capture.html).toContain(index === 0 ? "Comanda de cocina · 58 mm" : "Cuenta del cliente · 80 mm");
  }
  expect(await page.evaluate(async () => (await window.gastronomy.bootstrap()).settings)).toEqual(baseline);
});

test("cocina permite probar y guardar letra y espacio superior sin alterar la cuenta", async () => {
  await launch([]);
  const savedTemplate = () => page.evaluate(async () =>
    (await window.gastronomy.bootstrap()).settings.printing.receiptTemplate);
  const original = await savedTemplate();
  await page.getByRole("link", { name: "Configuración" }).click();
  await page.getByRole("tab", { name: "Impresión", exact: true }).click();
  const kitchen = page.getByRole("region", { name: "Comanda de cocina" });
  const bill = page.getByRole("region", { name: "Cuenta del cliente" });
  for (const profile of [kitchen, bill]) {
    await profile.getByLabel("Detectar automáticamente según impresora").uncheck();
    await profile.getByRole("combobox", { name: /^Formato de papel/ }).selectOption("58mm");
  }
  const font = kitchen.getByRole("combobox", { name: /^Letra de los productos/ });
  const spacing = kitchen.getByRole("combobox", { name: /^Espacio superior/ });
  await expect(font).toHaveValue("100");
  await expect(spacing).toHaveValue("0");
  await expect(bill.getByLabel(/Letra de los productos|Espacio superior/)).toHaveCount(0);
  await font.selectOption("150");
  await spacing.selectOption({ label: "3 cm" });
  await kitchen.getByRole("group", { name: "Formato de comanda" })
    .screenshot({ path: test.info().outputPath("formato-cocina.png") });

  const measure = (preview: Page) => preview.locator("#print-preview-ticket").evaluate(ticket => {
    const product = ticket.querySelector(".product")!;
    return {
      topMm: (ticket.querySelector("h1")!.getBoundingClientRect().top - ticket.getBoundingClientRect().top) * 25.4 / 96,
      fontPx: parseFloat(getComputedStyle(product).fontSize),
      quantityPx: parseFloat(getComputedStyle(product.querySelector(".quantity")!).fontSize),
      overflow: ticket.scrollWidth > ticket.clientWidth,
    };
  });
  await kitchen.getByRole("button", { name: "Imprimir prueba" }).click();
  const draft = await previewWindow();
  await expect(draft.locator(".product")).toContainText("Muzzarella");
  const sample = await measure(draft);
  expect(sample.topMm).toBeCloseTo(30, 1);
  expect(sample.quantityPx).toBe(sample.fontPx);
  expect(sample.overflow).toBe(false);
  await cancelPreview(draft);
  expect(await savedTemplate()).toEqual(original);

  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await expect.poll(savedTemplate).toMatchObject({ kitchenProductFontPercent: 150, kitchenTopSpacingMm: 30 });
  const orderId = await page.evaluate(async () => {
    const api = window.gastronomy;
    const { products } = await api.bootstrap();
    await api.openCashSession({ openingAmountMinor: 0 });
    const table = await api.ensureTable({ number: 21 });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    await api.addOrderItem({ orderId: order.id, productId: products.find(p => p.code === "MUZG")!.id, quantity: 2 });
    await api.confirmOrder({ orderId: order.id });
    return order.id;
  });
  for (const kind of ["KITCHEN_ORDER", "CUSTOMER_BILL"] as const) {
    await page.evaluate(({ orderId, kind }) => {
      (window as any).__printResult = null;
      void window.gastronomy.printOrder({ orderId, kind }).then(r => ((window as any).__printResult = r));
    }, { orderId, kind });
    const preview = await previewWindow();
    const printed = await measure(preview);
    if (kind === "KITCHEN_ORDER") {
      expect(printed).toEqual(sample);
      await preview.screenshot({ path: test.info().outputPath("comanda-58mm-3cm.png") });
    } else {
      expect(printed.topMm).toBe(0);
      expect(printed.fontPx * 1.5).toBeCloseTo(sample.fontPx, 2);
      expect(printed.quantityPx).toBe(printed.fontPx);
    }
    await cancelPreview(preview);
    await result();
  }
});

test("los perfiles A5 y A4 despachan hojas nativas y paginan los pedidos largos", async () => {
  const laser = "Laser hojas";
  await launch([{ name: laser, isDefault: true }]);
  // Capture the actual Chromium print layout without ever reaching a printer.
  await app.evaluate(({ app }) => {
    const jobs = ((app as any).__sheetJobs = [] as any[]);
    app.on("browser-window-created", (_event, window) => {
      window.webContents.print = (options: any, done: any) => {
        void window.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true })
          .then((pdf) => {
            jobs.push({ options, pdf: pdf.toString("base64") });
            done(true);
          }, (error: Error) => done(false, error.message));
      };
    });
  });
  const { orderId, cashId } = await page.evaluate(async (deviceName) => {
    const api = window.gastronomy;
    const { products, settings } = await api.bootstrap();
    for (const [key, paperWidth] of [["kitchen", "A5"], ["bill", "A4"]] as const) {
      settings.printing[key] = { ...settings.printing[key], paperWidth, mode: "SYSTEM_DIRECT", deviceName };
    }
    await api.saveSettings(settings);
    const cash = await api.openCashSession({ openingAmountMinor: 0 });
    const table = await api.ensureTable({ number: 7 });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    for (const [code, quantity, notes] of [["MUZG", 1, "Sin cebolla"], ["EMPC", 3, ""], ["GAS15", 1, "Bien fría"]] as const) {
      await api.addOrderItem({ orderId: order.id, productId: products.find((p) => p.code === code)!.id, quantity, notes });
    }
    await api.confirmOrder({ orderId: order.id });
    return { orderId: order.id, cashId: cash.id };
  }, laser);
  const printBill = () => page.evaluate((orderId) =>
    window.gastronomy.printOrder({ orderId, kind: "CUSTOMER_BILL" }), orderId);
  expect((await printBill()).status).toBe("PRINTED");
  expect((await page.evaluate((orderId) =>
    window.gastronomy.printOrder({ orderId, kind: "KITCHEN_ORDER" }), orderId)).status).toBe("PRINTED");

  await page.evaluate(async (orderId) => {
    const api = window.gastronomy;
    const { products, settings } = await api.bootstrap();
    settings.printing.bill.paperWidth = "A5";
    await api.saveSettings(settings);
    const productId = products.find((p) => p.code === "NAPG")!.id;
    for (let i = 0; i < 64; ++i)
      await api.addOrderItem({ orderId, productId, quantity: 1, notes: `Tanda ${i + 1}` });
  }, orderId);
  expect((await printBill()).status).toBe("PRINTED");
  expect((await page.evaluate((cashSessionId) => window.gastronomy.printCashSessionReport({ filters: { cashSessionId } }), cashId)).printed).toBe(true);

  // The unsaved test uses precisely the edited sheet (and rejects raw on sheets).
  const draft = await settingsFor("SYSTEM_DIALOG");
  draft.printing.bill.paperWidth = "A4";
  await startTest(draft);
  const preview = await previewWindow();
  await expect(preview.getByText("Cuenta del cliente · A4 · 210 × 297 mm")).toBeVisible();
  await preview.getByRole("button", { name: "Imprimir", exact: true }).evaluate((b: HTMLButtonElement) => b.click());
  await result();
  await expect(page.evaluate((settings) => window.gastronomy.testPrinter({ kind: "CUSTOMER_BILL", settings: {
    ...settings, printing: { ...settings.printing, bill: { ...settings.printing.bill, mode: "ESC_POS", deviceName: "POS_USB" } },
  } }), draft)).rejects.toThrow(/rollos térmicos/);

  const jobs: { options: any; pdf: string }[] = await app.evaluate(({ app }) => (app as any).__sheetJobs);
  expect(jobs.map((j) => j.options.pageSize)).toEqual(["A4", "A5", "A5", "A5", "A4"]);
  for (const job of jobs.slice(0, 4))
    expect(job.options).toMatchObject({ deviceName: laser, silent: true });
  for (let index = 0; index < jobs.length; index++) {
    const pdf = Buffer.from(jobs[index].pdf, "base64");
    const raw = pdf.toString("latin1");
    const boxes = [...raw.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
    expect(boxes.length).toBeGreaterThan(0);
    const [w, h] = jobs[index].options.pageSize === "A5" ? [148, 210] : [210, 297];
    for (const box of boxes) {
      expect(Math.abs(Number(box[1]) * 25.4 / 72 - w)).toBeLessThan(0.6);
      expect(Math.abs(Number(box[2]) * 25.4 / 72 - h)).toBeLessThan(0.6);
    }
    const pages = (raw.match(/\/Type\s*\/Page\b/g) ?? []).length;
    if (index === 2) expect(pages).toBeGreaterThan(1);
    else if (index !== 3) expect(pages).toBe(1);
    await writeFile(test.info().outputPath(["cuenta-A4", "comanda-A5", "cuenta-larga-A5", "informe-A5", "prueba-A4"][index] + ".pdf"), pdf);
  }
});

test("papel automático usa la cola exacta, remaqueta la vista previa y conserva el respaldo", async () => {
  const thermal = "PrinterCMD:ESCPO POS80 Printer USB";
  const laser = "Laser facturas";
  await launch([
    { name: thermal, isDefault: true },
    { name: laser, options: { media: "iso_a5_148x210mm" } },
    { name: "Sin datos", options: { "media-supported": "A4,A5" } },
  ]);
  const draft = await settingsFor("SYSTEM_DIALOG");
  Object.assign(draft.printing.bill, { autoPaper: true, paperWidth: "58mm" });
  await startTest(draft);
  const view = await previewWindow();
  await expect(view.getByText("Cuenta del cliente · 80 mm")).toBeVisible();
  const picker = view.getByLabel("Impresora", { exact: true });
  await picker.selectOption(laser);
  await expect(view.getByText("Cuenta del cliente · A5 · 148 × 210 mm")).toBeVisible();
  await expect(view.locator("#print-preview-paper")).toContainText("Papel detectado: Hoja A5");
  expect(await app.evaluate(({ app }) => (app as any).__printCount)).toBe(0);
  await view.getByRole("button", { name: "Imprimir", exact: true }).evaluate((b: HTMLButtonElement) => b.click());
  await result();
  const caps = () => app.evaluate(({ app }) => (app as any).__printCaptures);
  expect((await caps())[0].options).toMatchObject({ silent: true, deviceName: laser, pageSize: "A5" });
  Object.assign(draft.printing.bill, { mode: "SYSTEM_DIRECT", deviceName: "Sin datos" });
  await startTest(draft);
  await result();
  expect((await caps())[1].html).toContain("Cuenta del cliente · 58 mm");
  expect((await caps())[1].options).toMatchObject({ deviceName: "Sin datos", pageSize: { width: 58000 } });
  Object.assign(draft.printing.bill, { deviceName: "" });
  await startTest(draft);
  await result();
  expect((await caps())[2].options).toMatchObject({ deviceName: thermal, pageSize: { width: 72000 } });
  await startTest({ ...draft, printing: { ...draft.printing, bill: { ...draft.printing.bill, deviceName: "Ausente" } } });
  await result();
  expect(await page.evaluate(() => (window as any).__printResult.error)).toMatch(/no se encontró/i);
  expect(await caps()).toHaveLength(3);
});

test("Mac bloquea PostScript para la térmica desde impresión directa, vista previa e informe", async () => {
  const thermal = "Caja_USB";
  const office = "Laser_Salon";
  const officeLabel = 'Láser $& "Salón"';
  await launch([
    { name: thermal, displayName: "Iridiscent POS", isDefault: true, description: "Generic PostScript Printer" },
    { name: office, displayName: officeLabel, description: "Generic PostScript Printer" },
  ]);
  await app.evaluate(({ app }) => {
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    (app as any).__restorePlatform = () => Object.defineProperty(process, "platform", platform);
    Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  });
  try {
    await startTest(await settingsFor("SYSTEM_DIRECT", thermal));
    await result();
    expect((await page.evaluate(() => (window as any).__printResult)).error).toMatch(/PostScript.*ESC\/POS/);

    const cashSessionId = await page.evaluate(async () => {
      const api = window.gastronomy;
      const { settings, products } = await api.bootstrap();
      await api.saveSettings({
        ...settings,
        printing: {
          ...settings.printing,
          bill: { ...settings.printing.bill, mode: "SYSTEM_DIALOG", deviceName: "", autoPaper: false },
        },
      });
      const cash = await api.openCashSession({ openingAmountMinor: 0 });
      const table = await api.ensureTable({ number: 63 });
      const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
      const product = products.find((item) => item.code === "MUZG")!;
      await api.addOrderItem({ orderId: order.id, productId: product.id, quantity: 1 });
      await api.confirmOrder({ orderId: order.id });
      (window as any).__printResult = null;
      void api.printOrder({ orderId: order.id, kind: "CUSTOMER_BILL" })
        .then((outcome) => ((window as any).__printResult = outcome))
        .catch((error: Error) => ((window as any).__printResult = { error: error.message }));
      return cash.id;
    });
    const preview = await previewWindow();
    await expect(preview.getByText("SALÓN · MESA 63", { exact: true })).toBeVisible();
    const printers = preview.getByLabel("Impresora");
    await expect(printers).toHaveValue(thermal);
    await preview.getByRole("button", { name: "Imprimir", exact: true }).click();
    await expect(preview.getByRole("alert")).toHaveText(/PostScript.*ESC\/POS/);
    expect(await app.evaluate(({ app }) => (app as any).__printCount)).toBe(0);

    await printers.selectOption({ label: officeLabel });
    await preview.getByRole("button", { name: "Imprimir", exact: true }).evaluate((button: HTMLButtonElement) => button.click());
    await result();
    expect((await page.evaluate(() => (window as any).__printResult)).status).toBe("PRINTED");
    expect(await app.evaluate(({ app }) => (app as any).__lastPrintOptions)).toMatchObject({ silent: true, deviceName: office });

    await page.evaluate((cashSessionId) => {
      const api = window.gastronomy;
      (window as any).__printResult = null;
      void api.printCashSessionReport({ filters: { cashSessionId } })
        .then((outcome) => ((window as any).__printResult = outcome))
        .catch((error: Error) => ((window as any).__printResult = { error: error.message }));
    }, cashSessionId);
    const report = await previewWindow();
    await report.getByRole("button", { name: "Imprimir", exact: true }).click();
    await expect(report.getByRole("alert")).toHaveText(/PostScript.*ESC\/POS/);
    await cancelPreview(report);
    await result();
    expect((await page.evaluate(() => (window as any).__printResult)).printed).toBe(false);
    expect(await app.evaluate(({ app }) => (app as any).__printCount)).toBe(1);
  } finally {
    await app.evaluate(({ app }) => (app as any).__restorePlatform());
  }
});

test("ESC/POS rasteriza los tickets reales con Electron y envía GS v 0 a CUPS", async () => {
  const deviceName = "POS80_Printer_USB";
  await launch([{ name: deviceName, options: { "printer-make-and-model": "Local Raw Printer" } }]);
  const { orderId, cashSessionId } = await page.evaluate(async (deviceName) => {
    const api = window.gastronomy;
    const { products, settings } = await api.bootstrap();
    const profile = (paperWidth: "58mm" | "80mm") => ({
      ...settings.printing.kitchen, mode: "ESC_POS" as const, deviceName,
      autoPaper: false, paperWidth, copies: 2, cutter: true, cutMode: "PARTIAL" as const,
      feedLinesBeforeCut: 8,
    });
    settings.printing.kitchen = profile("58mm");
    settings.printing.receiptTemplate.kitchenTopSpacingMm = 30;
    // Same POS80 with a fixed narrow kitchen profile and an automatically
    // sized bill/report: the 58 mm fallback must not constrain the latter.
    settings.printing.bill = { ...settings.printing.bill, ...profile("58mm"), autoPaper: true };
    await api.saveSettings(settings);
    // An empty compact report fits in one capture. Exercise real expense rows
    // so the second raster strip must contain ink, not just the cut feed.
    const cash = await api.openCashSession({ openingAmountMinor: 500_000 });
    for (const reason of ["Hielo", "Verdulería", "Harina"]) {
      await api.registerCashMovement({
        type: "EXPENSE", amountMinor: 10_000, paymentMethodCode: "CASH",
        reason, authorizerPin: "748259",
      });
    }
    const table = await api.ensureTable({ number: 63 });
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    for (const [code, notes] of [
      ["MUZG", "Sin cebolla"], ["NAPG", "Sin ajo"], ["ESPG", "Bien cocida"],
      ["EMPC", "Al horno"], ["GAS15", "Bien fría"],
    ]) {
      const product = products.find((item) => item.code === code)!;
      await api.addOrderItem({ orderId: order.id, productId: product.id, quantity: 1, notes });
    }
    await api.confirmOrder({ orderId: order.id });
    return { orderId: order.id, cashSessionId: cash.id };
  }, deviceName);

  await app.evaluate(({ app, BrowserWindow }) => {
    const childProcess = process.getBuiltinModule("node:child_process");
    const { EventEmitter } = process.getBuiltinModule("node:events");
    const { PassThrough } = process.getBuiltinModule("node:stream");
    const originalSpawn = childProcess.spawn;
    const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
    const captures: { args: string[]; bytes: number[]; html: string }[] = [];
    (app as any).__escPosCaptures = captures;
    (app as any).__restoreCups = () => {
      childProcess.spawn = originalSpawn;
      Object.defineProperty(process, "platform", platform);
    };
    childProcess.spawn = (command: string, args: string[]) => {
      if (command !== "/usr/bin/lp") throw new Error("Proceso inesperado en la simulación");
      const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stderr: new PassThrough() });
      const chunks: Buffer[] = [];
      child.stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
      child.stdin.on("end", () => {
        const window = (BrowserWindow as any).getAllWindows()
          .find((candidate: any) => candidate.webContents.getURL().startsWith("data:text/html"));
        captures.push({ args, bytes: Array.from(Buffer.concat(chunks)), html: window?.webContents.getURL() ?? "" });
        child.emit("close", 0);
      });
      return child;
    };
    Object.defineProperty(process, "platform", { ...platform, value: "darwin" });
  });

  const decodeRaster = (bytes: number[]) => {
    const frames: { width: number; height: number; frameBytes: number; data: number[] }[] = [];
    const cuts: number[] = [];
    const feeds: number[] = [];
    expect(bytes.slice(0, 2)).toEqual([0x1b, 0x40]);
    for (let i = 2; i < bytes.length;) {
      if (bytes[i] === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30) {
        expect(bytes[i + 3]).toBe(0);
        const widthBytes = bytes[i + 4] | (bytes[i + 5] << 8);
        const height = bytes[i + 6] | (bytes[i + 7] << 8);
        const length = widthBytes * height;
        const data = bytes.slice(i + 8, i + 8 + length);
        expect(data).toHaveLength(length);
        frames.push({ width: widthBytes * 8, height, frameBytes: 8 + length, data });
        i += 8 + length;
      } else if (bytes[i] === 0x1d && bytes[i + 1] === 0x56) {
        cuts.push(bytes[i + 2]);
        i += 3;
      } else if (bytes[i] === 0x0a) {
        feeds.push(bytes[i]);
        i += 1;
      } else {
        throw new Error(`Comando ESC/POS inesperado en offset ${i}: 0x${bytes[i].toString(16)}`);
      }
    }
    return { frames, cuts, feeds };
  };
  try {
    const diagnostic = await page.evaluate(() => window.gastronomy.testPrinter({ kind: "CUSTOMER_BILL" }));
    expect(diagnostic.printed).toBe(true);
    const jobs = ["KITCHEN_ORDER", "CUSTOMER_BILL", "CUSTOMER_BILL"] as const;
    // Repeat the POS80 account after other tickets. Each call must remain a
    // separate raw spool submission; this test does not use a physical printer.
    for (const kind of jobs)
      expect((await page.evaluate(({ orderId, kind }) => window.gastronomy.printOrder({ orderId, kind }), { orderId, kind })).status).toBe("PRINTED");
    expect((await page.evaluate((cashSessionId) =>
      window.gastronomy.printCashSessionReport({ filters: { cashSessionId } }), cashSessionId)).printed).toBe(true);

    const { captures, graphicCalls } = await app.evaluate(({ app }) => ({
      captures: (app as any).__escPosCaptures, graphicCalls: (app as any).__printCount,
    }));
    expect(graphicCalls).toBe(0);
    expect(captures).toHaveLength(5);
    await Promise.all([
      writeFile(test.info().outputPath("diagnostico-corto.bin"), Buffer.from(captures[0].bytes)),
      writeFile(test.info().outputPath("comanda-58mm.bin"), Buffer.from(captures[1].bytes)),
      writeFile(test.info().outputPath("cuenta-80mm.bin"), Buffer.from(captures[2].bytes)),
    ]);
    for (const [index, capture] of captures.entries()) {
      expect(capture.args.slice(0, 4)).toEqual(["-d", deviceName, "-o", "raw"]);
      expect(capture.html).toContain("data:text/html");
      const ticketHtml = decodeURIComponent(capture.html.split(",").slice(1).join(","));
      if (index === 0) {
        expect(ticketHtml).toContain("PRUEBA DE IMPRESIÓN");
      } else if (index === 4) {
        expect(ticketHtml).toContain("Informe provisorio #");
        expect(ticketHtml).toContain("Gastos en efectivo (3)");
        expect(ticketHtml).toContain("Verdulería");
      } else {
        expect(ticketHtml).toContain('<section class="meta">');
        expect(ticketHtml).toMatch(index === 1 ? /COMANDA/ : /TOTAL/);
      }
      expect(Buffer.from(capture.bytes).toString("latin1")).not.toMatch(/%!PS-Adobe|%PDF|<!doctype|<body>/i);
      expect(capture.bytes.slice(0, 2)).toEqual([0x1b, 0x40]);
      const { frames, cuts, feeds } = decodeRaster(capture.bytes);
      expect(frames.length).toBeGreaterThan(0);
      const expectedWidth = index === 1 ? 384 : 576;
      const width = frames[0].width;
      expect(width).toBe(expectedWidth);
      // The first 3 cm must be white even on the narrower 384-dot head.
      const firstInk = frames.flatMap(frame => frame.data).findIndex(byte => byte !== 0);
      const firstInkRow = Math.floor(firstInk / (width / 8));
      if (index === 1) {
        expect(firstInkRow).toBeGreaterThanOrEqual(30 * 8);
        expect(firstInkRow).toBeLessThan(35 * 8);
      } else {
        expect(firstInkRow).toBeLessThan(30 * 8);
      }
      // Independently bound the complete GS v 0 packet (8-byte header + raster
      // payload) to 4096 bytes; no production-derived constant is imported.
      const maxRows = width === 576 ? 56 : 85;
      expect(frames.every((frame) => frame.height > 0 && frame.height <= maxRows && frame.width === width && frame.frameBytes <= 4096)).toBe(true);
      expect(frames.some((frame) => frame.data.some((byte) => byte !== 0))).toBe(true);
      expect(cuts).toEqual(index === 0 ? [1] : [1, 1]);
      expect(feeds).toHaveLength(index === 0 ? 2 : 16);
    }
    for (const capture of captures.slice(1)) {
      const { frames } = decodeRaster(capture.bytes);
      const copy = frames.slice(0, frames.length / 2);
      expect(copy.reduce((sum, frame) => sum + frame.height, 0)).toBeGreaterThan(512);
      let rowsSeen = 0;
      expect(copy.some((frame) => {
        const startsInLaterCapture = rowsSeen >= 512;
        rowsSeen += frame.height;
        return startsInLaterCapture && frame.data.some((byte) => byte !== 0);
      })).toBe(true);
      expect(frames.slice(frames.length / 2)).toEqual(copy);
    }
    const kitchenText = decodeURIComponent(captures[1].html.split(",").slice(1).join(","));
    const billText = decodeURIComponent(captures[2].html.split(",").slice(1).join(","));
    expect(kitchenText).toContain("Sin cebolla");
    expect(billText).toMatch(/Total|TOTAL/);

    // A missing capture must never be silently reprinted as text or PostScript.
    await app.evaluate(({ app }) => {
      app.once("browser-window-created", (_event, win) => {
        const dbg = win.webContents.debugger;
        const send = dbg.sendCommand.bind(dbg);
        dbg.sendCommand = (method, ...args) => method === "Page.captureScreenshot"
          ? Promise.reject(new Error("Captura interrumpida"))
          : send(method, ...args);
      });
    });
    await expect(page.evaluate(() => window.gastronomy.testPrinter({ kind: "KITCHEN_ORDER" }))).rejects.toThrow(/Captura interrumpida/);
    expect(await app.evaluate(({ app }) => [(app as any).__escPosCaptures.length, (app as any).__printCount])).toEqual([5, 0]);
  } finally {
    await app.evaluate(({ app }) => (app as any).__restoreCups());
  }
});

test("la pizza mitad y mitad muestra variedades una sola vez y OBS sólo contiene notas manuales", async () => {
  await launch([]);
  const setup = await page.evaluate(async () => {
    const api = window.gastronomy;
    const data = await api.bootstrap();
    await api.openCashSession({ openingAmountMinor: 0 });
    const table = await api.ensureTable({ number: 63 });
    const first = data.products.find((product) => product.code === "MUZG")!;
    const second = data.products.find(
      (product) => product.name === "Napolitana grande",
    )!;
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    const updated = await api.addHalfAndHalfItem({
      orderId: order.id,
      firstProductId: first.id,
      secondProductId: second.id,
    });
    await api.confirmOrder({ orderId: order.id });
    await api.saveSettings({
      ...data.settings,
      printing: {
        ...data.settings.printing,
        kitchen: {
          ...data.settings.printing.kitchen,
          mode: "SYSTEM_DIALOG",
          paperWidth: "58mm",
        },
        bill: { ...data.settings.printing.bill, mode: "SYSTEM_DIALOG" },
      },
    });
    return {
      orderId: order.id,
      item: updated.items[0]!,
      firstName: first.name,
      secondName: second.name,
    };
  });
  expect(setup.item.notes).toBeNull();

  const startPrint = async (kind: "KITCHEN_ORDER" | "CUSTOMER_BILL") => {
    await page.evaluate(
      ({ orderId, kind }) => {
        (window as any).__printResult = null;
        void window.gastronomy.printOrder({ orderId, kind }).then((value) => {
          (window as any).__printResult = value;
        });
      },
      { orderId: setup.orderId, kind },
    );
    return previewWindow();
  };
  let preview = await startPrint("KITCHEN_ORDER");
  await expect(preview.locator(".product")).toContainText(
    "Pizza grande mitad y mitad",
  );
  await expect(preview.locator(".halves")).toHaveText(
    `½ ${setup.firstName} · ½ ${setup.secondName}`,
  );
  const line = await preview.locator(".item").textContent();
  expect(line!.split(setup.firstName)).toHaveLength(2);
  expect(line!.split(setup.secondName)).toHaveLength(2);
  await expect(preview.getByText("OBS:")).toHaveCount(0);
  await preview.screenshot({
    path: test.info().outputPath("half-and-half-kitchen-58mm.png"),
  });
  await cancelPreview(preview);
  await result();

  const manualNote = `Primera mitad (${setup.firstName}): sin ajo. Segunda mitad: bien cocida.`;
  await page.evaluate(
    async ({ orderId, itemId, notes }) => {
      const { settings } = await window.gastronomy.bootstrap();
      settings.printing.receiptTemplate.kitchenProductFontPercent = 200;
      await window.gastronomy.saveSettings(settings);
      await window.gastronomy.updateOrderItemNotes({ orderId, itemId, notes });
    },
    { orderId: setup.orderId, itemId: setup.item.id, notes: manualNote },
  );
  preview = await startPrint("KITCHEN_ORDER");
  await expect(preview.locator(".halves")).toHaveText(
    `½ ${setup.firstName} · ½ ${setup.secondName}`,
  );
  await expect(preview.locator(".item-obs")).toHaveText(`OBS: ${manualNote}`);
  const large = await preview.locator(".item").evaluate(item => {
    const font = (selector: string) => parseFloat(getComputedStyle(item.querySelector(selector)!).fontSize);
    return { product: font(".product"), halves: font(".halves"), note: font(".item-obs"), overflow: item.scrollWidth > item.clientWidth };
  });
  expect(large.halves).toBe(large.product);
  expect(large.product).toBeCloseTo(large.note * 2, 2);
  expect(large.overflow).toBe(false);
  await cancelPreview(preview);
  await result();

  preview = await startPrint("CUSTOMER_BILL");
  await expect(preview.locator(".product")).toContainText("Pizza grande mitad y mitad");
  await expect(preview.locator(".halves")).toHaveText(
    `½ ${setup.firstName} · ½ ${setup.secondName}`,
  );
  await expect(preview.locator(".item-obs")).toHaveCount(0);
  await cancelPreview(preview);
  await result();
});

test("la observación del producto sólo aparece en la comanda", async () => {
  await launch([]);
  const setup = await page.evaluate(async () => {
    const api = (window as any).gastronomy;
    const data = await api.bootstrap();
    await api.openCashSession({ openingAmountMinor: 0 });
    const table = await api.ensureTable({ number: 62 });
    const product =
      data.products.find((item: any) => item.code === "MUZG") ??
      data.products[0];
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    await api.addOrderItem({
      orderId: order.id,
      productId: product.id,
      quantity: 1,
    });
    const current = await api.bootstrap();
    const item = current.orders.find(
      (candidate: any) => candidate.id === order.id,
    ).items[0];
    await api.updateOrderItemNotes({
      orderId: order.id,
      itemId: item.id,
      notes: "SIN AJO — ALERGIA",
    });
    await api.confirmOrder({ orderId: order.id });
    await api.saveSettings({
      ...data.settings,
      printing: {
        ...data.settings.printing,
        kitchen: { ...data.settings.printing.kitchen, mode: "SYSTEM_DIALOG" },
        bill: { ...data.settings.printing.bill, mode: "SYSTEM_DIALOG" },
      },
    });
    return order.id;
  });

  await page.evaluate((orderId) => {
    (window as any).__printResult = null;
    void (window as any).gastronomy
      .printOrder({ orderId, kind: "KITCHEN_ORDER" })
      .then((result: unknown) => ((window as any).__printResult = result));
  }, setup);
  const kitchenPreview = await previewWindow();
  await expect(kitchenPreview.getByText("OBS:")).toBeVisible();
  await expect(kitchenPreview.getByText("SIN AJO — ALERGIA")).toBeVisible();
  await cancelPreview(kitchenPreview);
  await result();

  await page.evaluate((orderId) => {
    (window as any).__printResult = null;
    void (window as any).gastronomy
      .printOrder({ orderId, kind: "CUSTOMER_BILL" })
      .then((value: unknown) => ((window as any).__printResult = value));
  }, setup);
  const billPreview = await previewWindow();
  await expect(billPreview.getByText("SIN AJO — ALERGIA")).toHaveCount(0);
  await cancelPreview(billPreview);
  await result();
});

test("pedido y observaciones en comanda y cuenta tienen negrita, mayúsculas y mayor tamaño", async () => {
  await launch([]);
  const setup = await page.evaluate(async () => {
    const api = (window as any).gastronomy;
    const data = await api.bootstrap();
    await api.openCashSession({ openingAmountMinor: 0 });
    const table = await api.ensureTable({ number: 64 });
    const product =
      data.products.find((item: any) => item.code === "MUZG") ??
      data.products[0];
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    await api.addOrderItem({
      orderId: order.id,
      productId: product.id,
      quantity: 1,
    });
    const current = await api.bootstrap();
    const item = current.orders.find(
      (candidate: any) => candidate.id === order.id,
    ).items[0];
    await api.updateOrderItemNotes({
      orderId: order.id,
      itemId: item.id,
      notes: "sin cebolla",
    });
    await api.confirmOrder({ orderId: order.id });
    await api.saveSettings({
      ...data.settings,
      printing: {
        ...data.settings.printing,
        kitchen: { ...data.settings.printing.kitchen, mode: "SYSTEM_DIALOG" },
        bill: { ...data.settings.printing.bill, mode: "SYSTEM_DIALOG" },
      },
    });
    return order.id;
  });

  await page.evaluate((orderId) => {
    (window as any).__printResult = null;
    void (window as any).gastronomy
      .printOrder({ orderId, kind: "KITCHEN_ORDER" })
      .then((result: unknown) => ((window as any).__printResult = result));
  }, setup);
  const kitchenPreview = await previewWindow();
  const kitchenStyles = await kitchenPreview.evaluate(() => {
    const body = window.getComputedStyle(document.body);
    const product = window.getComputedStyle(
      document.querySelector(".product")!,
    );
    const obs = window.getComputedStyle(
      document.querySelector(".order-note.item-obs")!,
    );
    return {
      bodyFontSize: parseFloat(body.fontSize),
      productWeight: Number(product.fontWeight) || product.fontWeight,
      productTransform: product.textTransform,
      productFontSize: parseFloat(product.fontSize),
      obsWeight: Number(obs.fontWeight) || obs.fontWeight,
      obsTransform: obs.textTransform,
      obsFontSize: parseFloat(obs.fontSize),
    };
  });
  expect(kitchenStyles.productTransform).toBe("uppercase");
  expect(kitchenStyles.productWeight).toBeGreaterThanOrEqual(700);
  expect(kitchenStyles.productFontSize).toBeGreaterThan(
    kitchenStyles.bodyFontSize + 2,
  );
  expect(kitchenStyles.obsTransform).toBe("uppercase");
  expect(kitchenStyles.obsWeight).toBeGreaterThanOrEqual(700);
  expect(kitchenStyles.obsFontSize).toBeGreaterThan(
    kitchenStyles.bodyFontSize + 2,
  );
  await cancelPreview(kitchenPreview);
  await result();

  await page.evaluate((orderId) => {
    (window as any).__printResult = null;
    void (window as any).gastronomy
      .printOrder({ orderId, kind: "CUSTOMER_BILL" })
      .then((value: unknown) => ((window as any).__printResult = value));
  }, setup);
  const billPreview = await previewWindow();
  const billStyles = await billPreview.evaluate(() => {
    const body = window.getComputedStyle(document.body);
    const product = window.getComputedStyle(
      document.querySelector(".product")!,
    );
    return {
      bodyFontSize: parseFloat(body.fontSize),
      productWeight: Number(product.fontWeight) || product.fontWeight,
      productTransform: product.textTransform,
      productFontSize: parseFloat(product.fontSize),
    };
  });
  expect(billStyles.productTransform).toBe("uppercase");
  expect(billStyles.productWeight).toBeGreaterThanOrEqual(700);
  expect(billStyles.productFontSize).toBeGreaterThan(
    billStyles.bodyFontSize + 2,
  );
  await cancelPreview(billPreview);
  await result();
});

test("la referencia de la dirección delivery sólo aparece en la comanda", async () => {
  await launch([]);
  const setup = await page.evaluate(async () => {
    const api = (window as any).gastronomy;
    const data = await api.bootstrap();
    await api.openCashSession({ openingAmountMinor: 0 });
    const customer = await api.createCustomer({
      name: "Cliente con referencia",
      phone: "11 5555-0101",
      addresses: [
        {
          label: "Casa",
          address: "Av. Siempre Viva 742",
          notes: "Tocar timbre rojo; dejar en recepción",
          deliveryFeeMinor: 0,
          active: true,
        },
      ],
    });
    const order = await api.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: customer.addresses[0].id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: customer.addresses[0].address,
      deliveryFeeMinor: 0,
    });
    const product =
      data.products.find((item: any) => item.code === "MUZG") ??
      data.products[0];
    await api.addOrderItem({
      orderId: order.id,
      productId: product.id,
      quantity: 1,
    });
    await api.confirmOrder({ orderId: order.id });
    await api.saveSettings({
      ...data.settings,
      printing: {
        ...data.settings.printing,
        kitchen: { ...data.settings.printing.kitchen, mode: "SYSTEM_DIALOG" },
        bill: { ...data.settings.printing.bill, mode: "SYSTEM_DIALOG" },
      },
    });
    return order.id;
  });

  await page.evaluate((orderId) => {
    (window as any).__printResult = null;
    void (window as any).gastronomy
      .printOrder({ orderId, kind: "KITCHEN_ORDER" })
      .then((result: unknown) => ((window as any).__printResult = result));
  }, setup);
  const kitchenPreview = await previewWindow();
  await expect(
    kitchenPreview.getByText(
      "Referencia: Tocar timbre rojo; dejar en recepción",
    ),
  ).toBeVisible();
  await cancelPreview(kitchenPreview);
  await result();

  await page.evaluate((orderId) => {
    (window as any).__printResult = null;
    void (window as any).gastronomy
      .printOrder({ orderId, kind: "CUSTOMER_BILL" })
      .then((value: unknown) => ((window as any).__printResult = value));
  }, setup);
  const billPreview = await previewWindow();
  await expect(
    billPreview.getByText("Referencia: Tocar timbre rojo; dejar en recepción"),
  ).toHaveCount(0);
  await cancelPreview(billPreview);
  await result();
});

test("fallo directo no abre preview y queda disponible para reintentar", async () => {
  await launch([{ name: "Mock Printer", isDefault: true }], true);
  await startTest(await settingsFor("SYSTEM_DIRECT"));
  await result();
  await expect
    .poll(
      () =>
        app
          .windows()
          .filter((candidate) =>
            candidate.url().includes("print-preview-controls"),
          ).length,
    )
    .toBe(0);
  expect(
    (await page.evaluate(() => (window as any).__printResult)).error,
  ).toContain("offline");
  expect(
    await app.evaluate(
      ({ app: electronApp }) => (electronApp as any).__printCount,
    ),
  ).toBe(1);
  const options = await app.evaluate(
    ({ app: electronApp }) => (electronApp as any).__lastPrintOptions,
  );
  expect(options.pageSize.width).toBe(72_000);
  expect(options.pageSize.height).toBeLessThan(297_000);
});

test("cancelar un job real libera la mesa y permite imprimir después", async () => {
  await launch([{ name: "Mock Printer", isDefault: true }]);
  const setup = await page.evaluate(async () => {
    const api = (window as any).gastronomy;
    const data = await api.bootstrap();
    const cash = await api.openCashSession({ openingAmountMinor: 0 });
    const table = await api.ensureTable({ number: 61 });
    const product =
      data.products.find((item: any) => item.code === "MUZG") ??
      data.products[0];
    const order = await api.createOrder({ type: "DINE_IN", tableId: table.id });
    await api.addOrderItem({
      orderId: order.id,
      productId: product.id,
      quantity: 1,
    });
    await api.confirmOrder({ orderId: order.id });
    await api.saveSettings({
      ...data.settings,
      printing: {
        ...data.settings.printing,
        bill: {
          ...data.settings.printing.bill,
          mode: "SYSTEM_DIALOG",
          deviceName: "",
        },
      },
    });
    return { orderId: order.id, cashId: cash.id };
  });
  await page.reload();
  await page.getByRole("link", { name: "Salón", exact: true }).click();
  await page.getByRole("button", { name: "Abrir pedido de mesa 61" }).click();
  const editor = page.getByRole("dialog", { name: /Pedido #/ });
  await editor.getByRole("button", { name: "Cuenta", exact: true }).click();
  const preview = await previewWindow();
  const queued = await page.evaluate(
    async (orderId) =>
      (await (window as any).gastronomy.bootstrap()).printJobs.find(
        (job: any) => job.orderId === orderId,
      ),
    setup.orderId,
  );
  expect(queued.status).toBe("QUEUED");
  expect(
    await page.evaluate(
      async (orderId) =>
        (await (window as any).gastronomy.bootstrap()).orders.find(
          (order: any) => order.id === orderId,
        ).printCount,
      setup.orderId,
    ),
  ).toBe(0);
  await cancelPreview(preview);
  await expect(
    editor.getByText(
      "Cuenta no impresa. Podés continuar trabajando y volver a imprimirla cuando quieras.",
    ),
  ).toBeVisible();
  await expect(
    editor.getByRole("button", { name: "Reintentar cuenta" }),
  ).toBeEnabled();
  await expect
    .poll(
      async () =>
        await page.evaluate(
          async (jobId) =>
            !(await (window as any).gastronomy.bootstrap()).printJobs.some(
              (job: any) => job.id === jobId,
            ),
          queued.id,
        ),
    )
    .toBe(true);
  const canceledJob = await page.evaluate(
    async (jobId) =>
      (await (window as any).gastronomy.bootstrap()).printJobs.find(
        (job: any) => job.id === jobId,
      ),
    queued.id,
  );
  expect(canceledJob).toBeUndefined();
  await page.evaluate(async (orderId) => {
    const api = (window as any).gastronomy;
    const data = await api.bootstrap();
    const product =
      data.products.find((item: any) => item.code === "MUZG") ??
      data.products[0];
    await api.addOrderItem({ orderId, productId: product.id, quantity: 1 });
  }, setup.orderId);
  await editor.getByRole("button", { name: "Reintentar cuenta" }).click();
  const retryPreview = await previewWindow();
  await retryPreview.getByRole("button", { name: "Imprimir" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        async (orderId) =>
          (await (window as any).gastronomy.bootstrap()).orders.find(
            (order: any) => order.id === orderId,
          ).printCount,
        setup.orderId,
      ),
    )
    .toBe(1);
  expect(
    await page.evaluate(
      async (orderId) =>
        (await (window as any).gastronomy.bootstrap()).orders.find(
          (order: any) => order.id === orderId,
        ).printCount,
      setup.orderId,
    ),
  ).toBe(1);
});
