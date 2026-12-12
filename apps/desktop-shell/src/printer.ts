import { join } from "node:path";
import { app, BrowserWindow, ipcMain } from "electron";
import { tmpdir } from "node:os";
import { isBackgroundTest } from "./e2e-background.cjs";
import {
  measurePrintStage,
  type PrintTimingObserver,
  type PrintTimingOutcome,
} from "./print-timing";
import { getPrinterPaperPreset, type PrinterProfileDto } from "@gastronomy/contracts";
import { resolvePrinterTarget, type PrinterDevice } from "./printer-routing";
import { effectivePaperProfile, paperInventory } from "./printer-inventory";
import { printCupsRaw } from "./cups-raw";
import { renderThermalTicket } from "./thermal-ticket-image";
export { resolvePrinterTarget } from "./printer-routing";

type PrintOptions = {
  getPrinters?: () => Promise<PrinterDevice[]>;
  parent?: BrowserWindow | null;
  forcePreview?: boolean;
  skipPreview?: boolean;
  /** Require a specifically selected device instead of using the system default. */
  requireExplicitDevice?: boolean;
  onTiming?: PrintTimingObserver;
};

export type PrintOutcome = "PRINTED" | "SKIPPED";
type RenderTicket = (profile: PrinterProfileDto) => string;

const previewWindows = new Set<BrowserWindow>();
const previewPreload = join(__dirname, "print-preview-preload.js");
const LOAD_URL_TIMEOUT_MS = 15_000;
const LAYOUT_TIMEOUT_MS = 10_000;
const SILENT_PRINT_TIMEOUT_MS = 30_000;

let silentPrintQueue: Promise<void> = Promise.resolve();

/** Serialize hidden direct-print windows FIFO (concurrency 1) so bursts cannot spawn multiple Chromium renderers at once. */
function runSerializedSilentPrint<T>(task: () => Promise<T>): Promise<T> {
  const run = silentPrintQueue.then(task, task);
  silentPrintQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  errorMessage: string,
): Promise<T> {
  // Suppress late rejections if the timed-out promise settles after window.destroy().
  void promise.catch(() => undefined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(errorMessage)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function backgroundE2e() {
  return isBackgroundTest({
    flag: process.env.GASTRONOMY_E2E_BACKGROUND,
    isPackaged: app.isPackaged,
    userDataPath: app.getPath("userData"),
    tempRoot: tmpdir(),
  });
}
async function printSettings(contents: Electron.WebContents, profile: PrinterProfileDto, timing?: PrintTimingObserver): Promise<Electron.WebContentsPrintOptions> {
  const preset = getPrinterPaperPreset(profile.paperWidth);
  // Ask for the driver's standard named sheet, not a custom roll of the
  // height of the document. Chromium can then paginate long orders/reports.
  const pageSize = profile.paperWidth === "A4" || profile.paperWidth === "A5"
    ? profile.paperWidth
    : {
        width: preset.pageWidthMm * 1000,
        height: await measurePrintStage("layout", timing, () => contentHeightMicrons(contents)),
      };
  return {
    copies: Math.max(1, profile.copies || 1),
    printBackground: false,
    pageSize,
  };
}

async function contentHeightMicrons(contents: Electron.WebContents) {
  const heightPx = Number(
    await withTimeout(
      contents.executeJavaScript(`(() => {
        const ticket = document.querySelector("#print-preview-ticket") ?? document.body;
        return Math.ceil(ticket.getBoundingClientRect().height);
      })()`),
      LAYOUT_TIMEOUT_MS,
      "Tiempo de espera agotado al medir el alto del comprobante.",
    ),
  );
  const measured = Math.ceil((heightPx * 25_400) / 96) + 4_000;
  return Math.max(40_000, Math.min(500_000, measured));
}

function nativePrint(
  contents: Electron.WebContents,
  settings: Electron.WebContentsPrintOptions,
  observer?: PrintTimingObserver,
): Promise<{ success: boolean; reason?: string }> {
  return measurePrintStage(
    "nativeprint",
    observer,
    () => {
      const job = new Promise<{ success: boolean; reason?: string }>(
        (resolve) => {
          contents.print(settings, (success, reason) =>
            resolve({ success, reason }),
          );
        },
      );
      return settings.silent === true
        ? withTimeout(
            job,
            SILENT_PRINT_TIMEOUT_MS,
            "La impresora no confirmó el envío a tiempo. Verificá si salió el ticket antes de reintentar.",
          )
        : job;
    },
    (result): PrintTimingOutcome => (result.success ? "success" : "error"),
  );
}

function escapeText(value: string) {
  return value.replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ] ?? char,
  );
}

function previewDocument(
  ticket: string,
  profile: PrinterProfileDto,
  initialMessage = "",
  printers?: PrinterDevice[],
  selectedDevice?: PrinterDevice,
) {
  const preset = getPrinterPaperPreset(profile.paperWidth);
  const contentMm = preset.pageWidthMm - preset.marginMm * 2;
  const sheetStyle = preset.kind === "sheet" ? `@media screen{body{background:#eef1f4!important}#print-preview-ticket{box-sizing:border-box;background:white;box-shadow:0 1px 4px #0002;width:min(calc(100% - 24px),${preset.pageWidthMm}mm);min-height:${preset.pageHeightMm}mm;padding:${preset.marginMm}mm}}` : "";
  const paperLabel = profile.autoPaper
    ? `<span id="print-preview-paper">Papel ${selectedDevice?.detectedPaperWidth ? "detectado" : "de respaldo"}: ${escapeText(preset.label)}</span>`
    : "";
  const picker = printers
    ? `<label for="print-preview-printer">Impresora</label><select id="print-preview-printer" ${profile.autoPaper ? "data-auto-paper" : ""} style="max-width:100%"><option value="">${printers.length ? "Elegí una impresora…" : "No hay impresoras disponibles"}</option>${printers.map((printer) =>
        `<option value="${escapeText(printer.name)}"${printer.name === selectedDevice?.name ? " selected" : ""}>${escapeText(printer.displayName || printer.name)}</option>`,
      ).join("")}</select>${paperLabel}`
    : "";
  const controls = `<style>@media screen{body{width:auto!important;margin:0!important}#print-preview-ticket{width:min(calc(100% - 32px),${contentMm}mm);margin:16px auto}}@media print{#print-preview-controls{display:none!important}#print-preview-ticket{display:contents}}</style><section id="print-preview-controls" style="position:sticky;top:0;z-index:9999;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px;background:#f3f4f6;border-bottom:1px solid #cbd5e1;font:14px system-ui,sans-serif">${picker}<button id="print-preview-print" type="button">Imprimir</button><button id="print-preview-cancel" type="button">Cancelar</button><span id="print-preview-error" role="alert" style="color:#b91c1c">${escapeText(initialMessage)}</span></section>`;
  return ticket.includes("<body>")
    ? ticket
        .replace("<body>", () => `<body>${controls}<style>${sheetStyle}</style><main id="print-preview-ticket">`)
        .replace("</body>", "</main></body>")
    : `${ticket}${controls}`;
}

function isPreviewWindow(value: BrowserWindow) {
  return previewWindows.has(value) && !value.isDestroyed();
}

async function showPreview(
  renderTicket: RenderTicket,
  profile: PrinterProfileDto,
  parent?: BrowserWindow | null,
  initialMessage = "",
  getDevices?: NonNullable<PrintOptions["getPrinters"]>,
): Promise<PrintOutcome> {
  let printers = await getDevices?.();
  let selected = profile.deviceName
    ? printers?.find((device) => device.name === profile.deviceName)
    : printers?.find((device) => device.isDefault);
  let effective = effectivePaperProfile(profile, selected);
  const preset = getPrinterPaperPreset(effective.paperWidth);
  const window = new BrowserWindow({
    parent: parent && !parent.isDestroyed() ? parent : undefined,
    width: preset.kind === "sheet" ? Math.ceil(preset.pageWidthMm * 96 / 25.4) + 64 : 560,
    height: 760,
    show: false,
    title: "Vista previa de impresión",
    webPreferences: {
      preload: previewPreload,
      backgroundThrottling: backgroundE2e() ? false : undefined,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const contents = window.webContents;
  previewWindows.add(window);
  let settled = false;
  let printing = false;
  let resolveResult!: (outcome: PrintOutcome) => void;
  let rejectResult!: (error: Error) => void;
  const result = new Promise<PrintOutcome>((resolve, reject) => {
    resolveResult = resolve;
    rejectResult = reject;
  });
  const finish = (outcome: PrintOutcome, error?: Error) => {
    if (settled) return;
    settled = true;
    previewWindows.delete(window);
    if (error) rejectResult(error);
    else resolveResult(outcome);
    if (!window.isDestroyed()) window.destroy();
  };
  const loadPreview = (message: string) => withTimeout(
    window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(previewDocument(
      renderTicket(effective), effective, message, printers, selected,
    ))}`),
    LOAD_URL_TIMEOUT_MS, "Tiempo de espera agotado al cargar la vista previa de impresión.",
  );
  const changeDevice = async (requested: unknown) => {
    if (!profile.autoPaper || !isPreviewWindow(window) || printing || typeof requested !== "string") return;
    printing = true;
    try {
      selected = printers?.find((device) => device.name === requested);
      effective = effectivePaperProfile(profile, selected);
      await loadPreview("");
    } catch (error) {
      if (isPreviewWindow(window)) finish("SKIPPED", error instanceof Error ? error : new Error("Falló la vista previa."));
    } finally { printing = false; }
  };
  const print = async (requestedDevice: unknown) => {
    if (!isPreviewWindow(window) || printing) return;
    printing = true;
    try {
      let deviceName: string | null = null;
      if (getDevices) {
        if (typeof requestedDevice !== "string" || !requestedDevice.trim())
          throw new Error("Elegí una impresora disponible antes de imprimir.");
        printers = await getDevices();
        deviceName = resolvePrinterTarget(
          { ...profile, deviceName: requestedDevice },
          printers,
          true,
        );
        if (!deviceName)
          throw new Error("La impresora elegida no está disponible. Reconectala y volvé a abrir la vista previa.");
        const device = printers.find((item) => item.name === deviceName);
        const next = effectivePaperProfile(profile, device);
        if (profile.autoPaper && (next.paperWidth !== effective.paperWidth || deviceName !== selected?.name)) {
          if (!isPreviewWindow(window)) return;
          selected = device;
          effective = next;
          await loadPreview("Cambió la impresora o su papel. Revisá el formato y volvé a pulsar Imprimir.");
          return;
        }
      }
      if (!isPreviewWindow(window)) return;
      const settings = await printSettings(contents, effective);
      if (!isPreviewWindow(window)) return;
      // When paper or driver safety depends on this queue, don't allow an OS
      // dialog to silently change the destination after rendering the ticket.
      const { success, reason } = await nativePrint(contents, {
        ...settings,
        silent: deviceName !== null,
        ...(deviceName ? { deviceName } : {}),
      });
      if (!isPreviewWindow(window)) return;
      if (success) finish("PRINTED");
      else contents.send("print-preview:error", reason || "Falló la impresión.");
    } catch (error) {
      if (isPreviewWindow(window))
        contents.send(
          "print-preview:error",
          error instanceof Error ? error.message : "Falló la impresión.",
        );
    } finally {
      printing = false;
    }
  };
  const cancel = () => finish("SKIPPED");
  const onPrint = (event: Electron.IpcMainEvent, requestedDevice: unknown) => {
    if (event.sender === contents) void print(requestedDevice);
  };
  const onCancel = (event: Electron.IpcMainEvent) => {
    if (event.sender === window.webContents) cancel();
  };
  const onDevice = (event: Electron.IpcMainEvent, requested: unknown) => {
    if (event.sender === contents) void changeDevice(requested);
  };
  ipcMain.on("print-preview:device", onDevice);
  ipcMain.on("print-preview:print", onPrint);
  ipcMain.on("print-preview:cancel", onCancel);
  window.on("closed", cancel);
  const onNavigate = (event: Electron.Event) => event.preventDefault();
  const onGone = () =>
    finish("SKIPPED", new Error("La vista previa dejó de responder."));
  const onUnresponsive = () =>
    finish("SKIPPED", new Error("La vista previa dejó de responder."));
  window.webContents.on("will-navigate", onNavigate);
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("render-process-gone", onGone);
  window.on("unresponsive", onUnresponsive);
  // A rejection can happen while loadURL is still pending; mark it observed immediately.
  void result.catch(() => undefined);
  try {
    await loadPreview(initialMessage);
    if (!window.isDestroyed() && !backgroundE2e()) window.show();
  } catch (error) {
    finish(
      "SKIPPED",
      error instanceof Error
        ? error
        : new Error("No se pudo abrir la vista previa."),
    );
  }
  try {
    return await result;
  } finally {
    ipcMain.removeListener("print-preview:print", onPrint);
    ipcMain.removeListener("print-preview:device", onDevice);
    ipcMain.removeListener("print-preview:cancel", onCancel);
    window.removeListener("closed", cancel);
    contents.removeListener("will-navigate", onNavigate);
    contents.removeListener("render-process-gone", onGone);
    window.removeListener("unresponsive", onUnresponsive);
    previewWindows.delete(window);
  }
}

/** Dispatch a report without the app's preview. `silent: false` opens Electron's
 * native print dialog; only Electron's documented cancel reason is non-fatal. */
async function dispatchWithoutPreview(
  html: string,
  profile: PrinterProfileDto,
  deviceName?: string,
  onTiming?: PrintTimingObserver,
): Promise<PrintOutcome> {
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      backgroundThrottling: backgroundE2e() ? false : undefined,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  try {
    await measurePrintStage("loadURL", onTiming, () =>
      withTimeout(
        window.loadURL(
          `data:text/html;charset=utf-8,${encodeURIComponent(html)}`,
        ),
        LOAD_URL_TIMEOUT_MS,
        "Tiempo de espera agotado al cargar el comprobante para imprimir.",
      ),
    );
    const settings = await printSettings(window.webContents, profile, onTiming);
    const result = await nativePrint(
      window.webContents,
      {
        ...settings,
        silent: false,
        ...(deviceName ? { deviceName } : {}),
      },
      onTiming,
    );
    if (result.success) return "PRINTED";
    if (result.reason === "Print job canceled") return "SKIPPED";
    throw new Error(result.reason || "Falló la impresión.");
  } catch (error) {
    throw error instanceof Error ? error : new Error("Falló la impresión.");
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}

export async function printHtml(
  renderTicket: RenderTicket,
  profile: PrinterProfileDto,
  options: PrintOptions = {},
): Promise<PrintOutcome> {
  const getPrinters =
    options.getPrinters ??
    (async () => {
      const owner =
        options.parent ??
        BrowserWindow.getAllWindows().find((item) => !item.isDestroyed());
      if (!owner) return [];
      return owner.webContents.getPrintersAsync();
    });
  const escPos = profile.mode === "ESC_POS";
  // Printer tests also accept an unsaved settings draft over IPC.
  if (escPos && getPrinterPaperPreset(profile.paperWidth).kind !== "roll")
    throw new Error("Para A5 o A4 elegí una impresora de hojas y un modo de impresión del sistema. ESC/POS sólo admite rollos térmicos.");
  const isMac = process.platform === "darwin";
  const auto = profile.autoPaper === true;
  const needsPicker = isMac || auto;
  const loadDevices = async (target?: string) => {
    const devices = await withTimeout(getPrinters(), 10_000, "La lista de impresoras no respondió a tiempo.");
    return auto ? paperInventory(devices, target) : devices;
  };
  const showGraphicPreview = (message?: string) =>
    showPreview(
      renderTicket,
      profile,
      options.parent,
      message,
      needsPicker ? () => loadDevices() : undefined,
    );
  if (escPos && !isMac) {
    throw new Error("El modo térmico ESC/POS de este perfil requiere macOS. Elegí otro modo en Configuración > Impresión.");
  }
  if (options.forcePreview) {
    if (escPos) throw new Error("La vista previa gráfica requiere el modo Vista previa.");
    return showGraphicPreview();
  }
  if (profile.mode === "SYSTEM_DIALOG") {
    return options.skipPreview && !needsPicker
      ? dispatchWithoutPreview(renderTicket(profile), profile, undefined, options.onTiming)
      : showGraphicPreview();
  }
  if (escPos && !profile.deviceName.trim()) {
    throw new Error("Seleccioná la impresora térmica por nombre para usar ESC/POS.");
  }
  if (options.requireExplicitDevice && !profile.deviceName.trim()) {
    throw new Error("Seleccioná una impresora específica para la comanda antes de usar impresión directa.");
  }
  let printers: PrinterDevice[] = [];
  try {
    printers = await measurePrintStage(
      "getPrinters",
      options.onTiming,
      () => loadDevices(profile.deviceName),
    );
  } catch (error) {
    if (escPos || options.requireExplicitDevice || profile.deviceName) {
      throw new Error(`No se pudo consultar la lista de impresoras. Verificá la conexión del dispositivo e intentá nuevamente${error instanceof Error && error.message ? ` (${error.message})` : ""}.`);
    }
  }
  const target = resolvePrinterTarget(profile, printers, options.requireExplicitDevice);
  if (!target) {
    if (options.requireExplicitDevice) {
      throw new Error(profile.deviceName
        ? `La impresora seleccionada no está disponible: ${profile.deviceName}. Conectala o elegí otro dispositivo en Configuración > Impresión.`
        : "No hay una impresora específica seleccionada. Elegí el comandero en Configuración > Impresión.");
    }
    if (profile.deviceName) {
      throw new Error(
        `No se encontró la impresora configurada: ${profile.deviceName}.`,
      );
    }
    if (options.skipPreview && !needsPicker)
      return dispatchWithoutPreview(renderTicket(profile), profile, undefined, options.onTiming);
    return showGraphicPreview(
      isMac && printers.length
        ? "No se encontró una impresora predeterminada. Elegí una de la lista."
        : "No se encontró una impresora disponible.",
    );
  }

  const effective = effectivePaperProfile(profile, printers.find((device) => device.name === target));
  return runSerializedSilentPrint<PrintOutcome>(async () => {
    const window = new BrowserWindow({
      show: false,
      webPreferences: {
        backgroundThrottling: backgroundE2e() ? false : undefined,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    try {
      await measurePrintStage("loadURL", options.onTiming, () =>
        withTimeout(
          window.loadURL(
            `data:text/html;charset=utf-8,${encodeURIComponent(renderTicket(effective))}`,
          ),
          LOAD_URL_TIMEOUT_MS,
          "Tiempo de espera agotado al cargar el comprobante para imprimir.",
        ),
      );
      if (escPos) {
        const ticket = await measurePrintStage("layout", options.onTiming, () =>
          withTimeout(
            renderThermalTicket(window.webContents, effective),
            SILENT_PRINT_TIMEOUT_MS,
            "Tiempo de espera agotado al preparar la imagen del ticket. No se envió la impresión.",
          ),
        );
        await measurePrintStage("nativeprint", options.onTiming, () => printCupsRaw(target, ticket));
        return "PRINTED";
      }
      const settings = await printSettings(window.webContents, effective, options.onTiming);
      const result = await nativePrint(
        window.webContents,
        { ...settings, silent: true, deviceName: target },
        options.onTiming,
      );
      if (!result.success) throw new Error(result.reason || "Falló la impresión directa.");
    } catch (error) {
      throw error instanceof Error
        ? error
        : new Error(
            "Falló la impresión directa; revise la impresora y reintente.",
          );
    } finally {
      if (!window.isDestroyed()) window.destroy();
    }
    return "PRINTED";
  });
}
