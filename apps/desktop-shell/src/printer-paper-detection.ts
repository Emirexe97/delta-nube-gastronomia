import type { PrinterPaperWidth } from "@gastronomy/contracts";

type Device = { name: string; displayName?: string; description?: string; options?: object };
const close = (a: number, b: number) => Math.abs(a - b) < 0.45;

function fromDimensions(width: number, height?: number): PrinterPaperWidth | null {
  if (width >= 56.6 && width <= 58.4) return "58mm";
  if (close(width, 80)) return "80mm";
  if (height) {
    const [short, long] = [Math.min(width, height), Math.max(width, height)];
    if (close(short, 210) && close(long, 297)) return "A4";
    if (close(short, 148) && close(long, 210)) return "A5";
  }
  return null;
}

function fromMedia(input: unknown): PrinterPaperWidth | null {
  if (typeof input !== "string") return null;
  const s = input.trim().toLowerCase().replaceAll("×", "x");
  const iso = /^(?:iso[_ -])?(a[45])(?:[_ -](\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)mm)?$/.exec(s);
  if (iso) {
    const sheet = iso[1] === "a4" ? "A4" : "A5";
    return !iso[2] || fromDimensions(Number(iso[2]), Number(iso[3])) === sheet ? sheet : null;
  }
  // Only the FIRST dimension is a roll width. Don't match 58 inside 180.58mm.
  const dims = /^(?:(?:custom|roll(?: paper)?|receipt|thermal)[_ .-]*)?(\d+(?:\.\d+)?)\s*(?:mm\s*)?x\s*(\d+(?:\.\d+)?)\s*mm$/.exec(s);
  if (dims && Number(dims[2]) > 0) return fromDimensions(Number(dims[1]), Number(dims[2]));
  const roll = /^(?:(?:roll(?: paper)?|thermal|receipt)[ _-]*(57|58|80)(?:\s*mm)?|(\d+(?:\.\d+)?)\s*mm)$/.exec(s);
  return roll ? fromDimensions(Number(roll[1] ?? roll[2])) : null;
}

function fromCollection(input: unknown): PrinterPaperWidth | null {
  if (typeof input === "string") return fromMedia(input);
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const col = input as Record<string, unknown>;
  const size = (col["media-size"] ?? col) as Record<string, unknown> | null;
  const x = size?.["x-dimension"], y = size?.["y-dimension"];
  if (typeof x === "number" && typeof y === "number" && y > 0)
    return fromDimensions(x / 100, y / 100); // IPP uses hundredths of a mm.
  return fromMedia(col["media-size-name"]);
}

/** Active media (not supported trays), or a clear thermal width in the model. Never assume an office printer is A4. */
export function detectPrinterPaper(device: Device): PrinterPaperWidth | null {
  const options = Object.entries(device.options ?? {});
  const thermal = new Set<PrinterPaperWidth>();
  const labels = [device.name, device.displayName, device.description, ...options
    .filter(([k]) => /^(?:printer-make-and-model|system_driverinfo|printer-info)$/i.test(k)).map(([, v]) => v)];
  for (const label of labels) {
    if (typeof label !== "string") continue;
    const normalized = label.replaceAll("_", " ");
    for (const match of normalized.matchAll(/\b(?:pos|thermal|receipt|roll)[ -]?(57|58|80)(?:\s*mm)?\b/gi))
      thermal.add(match[1] === "80" ? "80mm" : "58mm");
  }
  if (thermal.size > 1) return null;
  const model = Array.from(thermal)[0] ?? null;
  const active = options.filter(([k]) => /^(?:media|media-default|media-col-default|page[-_ ]?size|paper[-_ ]?size)$/i.test(k));
  const media = new Set(active.map(([k, v]) => k.toLowerCase() === "media-col-default" ? fromCollection(v) : fromMedia(v)));
  if (media.size > 1) return null;
  const configured = Array.from(media)[0] ?? null;
  if (model && configured && model !== configured) {
    // An 80 mm printer can be set up with a guide for narrower stock.
    if (model === "80mm" && configured === "58mm") return configured;
    // Raw/generic PostScript queues often inherit an office sheet default even on a POS80.
    const generic = labels.some((v) => typeof v === "string" && /^(?:(?:local |generic |cups )?raw(?: printer| queue)?|generic postscript(?: printer)?)$/i.test(v.trim()));
    return generic && (configured === "A4" || configured === "A5") ? model : null;
  }
  return configured ?? model;
}
