import type { PrinterDiagnostic, PrinterPaperWidth, PrinterProfileDto } from "@gastronomy/contracts";

export type PrinterDevice = {
  name: string;
  status?: number;
  displayName?: string;
  description?: string;
  isDefault?: boolean;
  detectedPaperWidth?: PrinterPaperWidth | null;
  options?: {
    PageSize?: string;
    media?: string;
    "media-default"?: string;
    "printer-make-and-model"?: string;
    system_driverinfo?: string;
    "printer-info"?: string;
    "device-uri"?: string;
    "printer-state"?: string;
    "printer-state-reasons"?: string;
    "printer-is-accepting-jobs"?: string;
  };
};

/** Returns an actionable Windows queue problem, ignoring non-error status bits. */
export function printerProblem(
  device: PrinterDevice,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const status = device.status;
  if (platform !== "win32" || typeof status !== "number" || !Number.isInteger(status) || status <= 0 || status >= 0xffffffff) return null;

  // Winspool flags can be combined; prefer the most actionable/specific fault.
  const problems: [number, string][] = [
    [0x8, "Papel atascado"],
    [0x10, "Sin papel"],
    [0x400000, "Tapa abierta"],
    [0x40, "Error de papel"],
    [0x80, "Sin conexión"],
    [0x1, "Pausada"],
    [0x1000, "No disponible"],
    [0x4, "No disponible"],
    [0x800, "No disponible"],
    [0x40000, "Sin tóner"],
    [0x100000, "Error de impresora"],
    [0x2, "Error de impresora"],
  ];
  return problems.find(([flag]) => (status & flag) !== 0)?.[1] ?? null;
}

function incompatibleMacGraphicDriver(printer: PrinterDevice) {
  const options = printer.options;
  const models = [
    options?.["printer-make-and-model"],
    options?.system_driverinfo,
    printer.description,
  ].map((model) => model?.trim() ?? "");
  if (models.some((model) => /^(?:(?:local|generic|cups) )?raw(?: printer| queue)?$/i.test(model)))
    return "RAW";

  // Generic PostScript is valid on an office laser that speaks it natively.
  // Reject it only when the queue exposes evidence that it is a receipt printer.
  const usbUri = options?.["device-uri"]?.match(/^usb:\/\/[^?]+/i)?.[0];
  const identifiesThermal = [
    printer.name,
    printer.displayName,
    ...models,
    options?.["printer-info"],
    usbUri?.replace(/%20/gi, " "),
  ].some((label) =>
    /\b(?:irid[ei]scent|pos[ -]?(?:58|80)|esc[ /-]?pos|(?:thermal|receipt)[ -]+printer)\b/i.test(
      label?.replaceAll("_", " ") ?? "",
    ),
  );
  if (identifiesThermal && models.some((model) => /^generic postscript(?: printer)?$/i.test(model)))
    return "PostScript genérico";
  return null;
}

/** Direct kitchen tickets must never silently fall back to an unrelated default printer. */
export function resolvePrinterTarget(
  profile: PrinterProfileDto,
  printers: PrinterDevice[],
  requireExplicitDevice = false,
  platform: NodeJS.Platform = process.platform,
) {
  if (
    (requireExplicitDevice || profile.mode === "ESC_POS") &&
    !profile.deviceName
  )
    return null;
  const printer = profile.deviceName
    ? printers.find((item) => item.name === profile.deviceName)
    : printers.find((item) => item.isDefault === true);
  if (printer && platform === "win32") {
    const problem = printerProblem(printer, platform);
    if (problem) {
      throw new Error(
        `La impresora «${printer.displayName || printer.name}» figura «${problem}». Revisá su estado antes de enviar el ticket.`,
      );
    }
  }
  if (printer && platform === "darwin" && profile.mode === "ESC_POS") {
    const info = printer.options;
    const reasons = info?.["printer-state-reasons"] ?? "";
    if (
      info?.["printer-state"] === "5" ||
      info?.["printer-is-accepting-jobs"] === "false" ||
      /\b(?:offline|paused|shutdown)\b/i.test(reasons)
    ) {
      throw new Error(
        `La cola «${printer.name}» figura detenida o sin conexión. Revisá la conexión y el Centro de Impresión de la Mac antes de enviar el ticket.`,
      );
    }
  }
  if (printer && platform === "darwin" && profile.mode !== "ESC_POS") {
    const incompatibleDriver = incompatibleMacGraphicDriver(printer);
    if (incompatibleDriver) {
      throw new Error(
        `La cola «${printer.displayName || printer.name}» usa ${incompatibleDriver} y puede imprimir código en vez del ticket. Si tu térmica admite ESC/POS, elegí «Térmica ESC/POS (Mac)» en Configuración > Impresión. Para impresión gráfica, elegí una cola con el controlador del modelo.`,
      );
    }
  }
  return printer?.name ?? null;
}

/** Check the configured route, never dispatch a job or expose a queue name. */
export function diagnosePrinter(
  profile: PrinterProfileDto,
  devices: PrinterDevice[],
  kitchen: boolean,
  platform: NodeJS.Platform = process.platform,
): PrinterDiagnostic {
  const problem = (reason: string): PrinterDiagnostic => ({ state: "PROBLEM", reason });
  if (!devices.length) return problem("Sin impresoras detectadas");
  if (profile.mode === "SYSTEM_DIALOG") return { state: "PREVIEW" };
  if (profile.mode === "ESC_POS" && (platform !== "darwin" || ["A4", "A5"].includes(profile.paperWidth)))
    return problem("ESC/POS requiere Mac y rollo térmico");
  if ((kitchen || profile.mode === "ESC_POS") && !profile.deviceName.trim())
    return problem("Falta elegir impresora");
  try {
    return resolvePrinterTarget(profile, devices, kitchen, platform)
      ? { state: "DETECTED" }
      : problem(profile.deviceName ? "No se encontró la impresora" : "Sin predeterminada");
  } catch {
    const device = devices.find(d => profile.deviceName ? d.name === profile.deviceName : d.isDefault);
    return problem((device && printerProblem(device, platform)) || "Revisá la cola o el controlador");
  }
}
