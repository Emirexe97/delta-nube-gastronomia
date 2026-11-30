import { getPrinterPaperPreset, type PrinterProfileDto } from "@gastronomy/contracts";
import type { PrinterDevice } from "./printer-routing";
import { detectPrinterPaper } from "./printer-paper-detection";
import { readWindowsPrinterDefaults } from "./windows-printer-paper";
import { readCupsDefaultPrinter, readCupsPrinterPaper } from "./cups-printer-paper";

/** Only enrich queues Electron actually enumerated: OS defaults are never substitute destinations. */
export async function paperInventory(
  printers: PrinterDevice[],
  // undefined = settings/chooser (all); "" = only the system default.
  targetName?: string,
): Promise<PrinterDevice[]> {
  if (!printers.length) return [];
  const windows = process.platform === "win32" ? await readWindowsPrinterDefaults() : null;
  const hasDefault = printers.some((device) => device.isDefault);
  const defaultName = hasDefault ? null : windows?.defaultPrinter ??
    (process.platform === "darwin" ? await readCupsDefaultPrinter() : null);
  const result: PrinterDevice[] = printers.map((device) => ({
    ...device,
    isDefault: Boolean(device.isDefault || device.name === defaultName),
    detectedPaperWidth: detectPrinterPaper(device),
  }));
  const candidates = result.filter((device) => targetName === undefined ||
    (targetName ? device.name === targetName : device.isDefault));
  // Bound simultaneous CUPS helpers even on a Mac listing many network queues.
  let next = 0;
  const enrich = async () => {
    while (next < candidates.length) {
      const device = candidates[next++]!;
      const media = windows?.papers.get(device.name) ??
        (process.platform === "darwin" ? await readCupsPrinterPaper(device.name) : null);
      if (media) device.detectedPaperWidth = detectPrinterPaper({
        ...device, options: { ...device.options, PageSize: media },
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, candidates.length) }, enrich));
  return result;
}

export function effectivePaperProfile(profile: PrinterProfileDto, device?: PrinterDevice): PrinterProfileDto {
  const paper = profile.autoPaper === true ? device?.detectedPaperWidth : null;
  if (!paper || paper === profile.paperWidth) return profile;
  const preset = getPrinterPaperPreset(paper);
  if (profile.mode === "ESC_POS" && preset.kind !== "roll")
    throw new Error("La impresora seleccionada informa papel de hojas. Para imprimir en ella elegí un modo del sistema, no ESC/POS.");
  return { ...profile, paperWidth: paper, charsPerLine: preset.defaultCharsPerLine };
}
