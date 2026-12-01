import type { PrinterProfileDto } from "@gastronomy/contracts";

const ESC = 0x1b;
const GS = 0x1d;
export const MAX_RASTER_HEIGHT_DOTS = 24_000;
const RASTER_HEADER_BYTES = 8;
// Bound the complete ESC/POS command, not the CUPS job or USB writes.
// At 80 mm, the previous 128-row command was over 9 KB. Smaller commands
// avoid requiring large raster blocks on thermal printers with modest buffers.
const MAX_RASTER_FRAME_BYTES = 4 * 1024;
// Ordered halftone keeps light CSS rules (e.g. #999 dotted item separators)
// visible on one-bit paper, without ever speckling the white background.
const INK_THRESHOLDS = [
  [96, 184],
  [216, 144],
] as const;

export function thermalRasterWidth(profile: PrinterProfileDto): 384 | 576 {
  if (profile.paperWidth === "58mm") return 384;
  if (profile.paperWidth === "80mm") return 576;
  throw new RangeError("El formato raster ESC/POS requiere un rollo de 57/58 u 80 mm.");
}

/**
 * Encode BGRA Electron NativeImage stripes as bounded ESC/POS GS v 0 bands.
 * Alpha is composited over paper white before monochrome conversion.
 */
export function encodeEscPosRaster(
  stripes: readonly { width: number; height: number; bitmap: Buffer }[],
  profile: PrinterProfileDto,
): Buffer {
  const width = thermalRasterWidth(profile);
  const rowBytes = width >>> 3;
  const rowsPerFrame = Math.floor(
    (MAX_RASTER_FRAME_BYTES - RASTER_HEADER_BYTES) / rowBytes,
  );
  let totalHeight = 0;
  for (const stripe of stripes) {
    if (!Number.isSafeInteger(stripe.height) || stripe.height <= 0) {
      throw new RangeError(
        "La altura de la franja debe ser un entero positivo.",
      );
    }
    if (stripe.width !== width) {
      throw new RangeError(
        `El ancho de la franja debe ser de ${width} puntos para este papel.`,
      );
    }
    const expectedBytes = width * stripe.height * 4;
    if (
      !Number.isSafeInteger(expectedBytes) ||
      stripe.bitmap.length !== expectedBytes
    ) {
      throw new RangeError(
        "El bitmap BGRA debe contener exactamente ancho × alto × 4 bytes.",
      );
    }
    totalHeight += stripe.height;
    if (totalHeight > MAX_RASTER_HEIGHT_DOTS) {
      throw new RangeError(
        `La imagen supera el máximo de ${MAX_RASTER_HEIGHT_DOTS} puntos de alto.`,
      );
    }
  }

  const copies = Math.max(
    1,
    Math.min(3, Math.floor(Number(profile.copies) || 1)),
  );
  const feed = Math.max(
    0,
    Math.min(8, Math.floor(Number(profile.feedLinesBeforeCut) || 0)),
  );
  const chunks: Buffer[] = [Buffer.from([ESC, 0x40])];
  const rasterChunks: Buffer[] = [];
  let hasInk = false;
  let stripeY = 0;
  for (const stripe of stripes) {
    for (let top = 0; top < stripe.height; top += rowsPerFrame) {
      const rows = Math.min(rowsPerFrame, stripe.height - top);
      const dataLength = rowBytes * rows;
      const packet = Buffer.allocUnsafe(RASTER_HEADER_BYTES + dataLength);
      packet[0] = GS;
      packet[1] = 0x76; // GS v 0, raster bit image
      packet[2] = 0x30;
      packet[3] = 0; // m = normal density (not part of the width).
      packet.writeUInt16LE(rowBytes, 4);
      packet.writeUInt16LE(rows, 6);
      let out = RASTER_HEADER_BYTES;
      const sourceStart = top * width * 4;
      for (let y = 0; y < rows; y += 1) {
        const sourceRow = sourceStart + y * width * 4;
        const thresholds = INK_THRESHOLDS[(stripeY + top + y) % 2]!;
        for (let x = 0; x < width; x += 8) {
          let packed = 0;
          for (let bit = 0; bit < 8; bit += 1) {
            const p = sourceRow + (x + bit) * 4;
            const alpha = stripe.bitmap[p + 3]!;
            // BGRA channels; integer luminance approximates Rec. 601.
            const gray =
              (stripe.bitmap[p]! * 29 +
                stripe.bitmap[p + 1]! * 150 +
                stripe.bitmap[p + 2]! * 77 +
                128) >>>
              8;
            const coveredGray =
              (gray * alpha + 255 * (255 - alpha) + 127) / 255;
            if (coveredGray < thresholds[bit % 2]!) packed |= 0x80 >>> bit;
          }
          packet[out++] = packed;
          if (packed !== 0) hasInk = true;
        }
      }
      rasterChunks.push(packet);
    }
    stripeY += stripe.height;
  }

  if (!hasInk)
    throw new Error(
      "La imagen del ticket quedó en blanco. No se envió la impresión.",
    );
  for (let copy = 0; copy < copies; copy += 1) {
    chunks.push(...rasterChunks);
    if (profile.cutter) {
      for (let line = 0; line < feed; line += 1)
        chunks.push(Buffer.from([0x0a]));
      chunks.push(Buffer.from([GS, 0x56, profile.cutMode === "FULL" ? 0 : 1]));
    } else if (copy < copies - 1) {
      chunks.push(Buffer.from([0x0a]));
    }
  }
  return Buffer.concat(chunks);
}
