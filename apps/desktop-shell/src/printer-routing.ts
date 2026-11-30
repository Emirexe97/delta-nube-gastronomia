import type { PrinterPaperWidth, PrinterProfileDto } from "@gastronomy/contracts";

export type PrinterDevice = {
  name: string;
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
