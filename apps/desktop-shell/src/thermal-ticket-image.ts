import { getPrinterPaperPreset, type PrinterProfileDto } from "@gastronomy/contracts";
import { nativeImage, type WebContents } from "electron";
import {
  encodeEscPosRaster,
  MAX_RASTER_HEIGHT_DOTS,
  thermalRasterWidth,
} from "./escpos-raster";

// Capture document coordinates in printer dots, not screen pixels. Only the
// private receipt window is involved; display scaling (including Retina) and
// the size of the operator's desktop must not change the physical receipt.
const STRIPE_HEIGHT = 512;

export async function renderThermalTicket(
  contents: WebContents,
  profile: PrinterProfileDto,
) {
  const width = thermalRasterWidth(profile);
  const pageMm = getPrinterPaperPreset(profile.paperWidth).pageWidthMm;
  const zoom = width / ((pageMm * 96) / 25.4);
  const cdp = contents.debugger;
  cdp.attach("1.3");
  try {
    await cdp.sendCommand("Emulation.setDeviceMetricsOverride", {
      width,
      height: STRIPE_HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.sendCommand("Emulation.setEmulatedMedia", { media: "print" });
    // Keep the reprint border inside its line box when snapping to printer dots.
    // On the narrow roll let a long waiter name wrap before the table number.
    await contents.insertCSS(
      ".reprint{display:inline-block;vertical-align:top;margin-block:2px}" +
        (width === 384
          ? ".meta .meta-line+.meta-line{grid-template-columns:minmax(0,1fr) fit-content(45%)}"
          : ""),
    );
    const height: number = await contents.executeJavaScript(`(async () => {
      await document.fonts.ready;
      const root = document.documentElement;
      const body = document.body;
      root.style.background = "white";
      root.style.overflow = "hidden";
      body.style.zoom = "${zoom}";
      body.style.marginInline = "auto";
      // At 8 dots/mm the 384-dot head prints 48 mm, not the full 58 mm roll.
      // Keep the blank feed physical even when fitting the ticket to that head.
      body.style.setProperty("--paper-feed-scale", "${(8 * pageMm) / width}");
      // Feed/cut is sent once per copy to the actual cutter, not drawn too.
      body.querySelector(":scope > [data-cut-feed]")?.remove();
      // @page margins apply on paper but not on a continuous screen surface.
      const inset = Math.max(0, body.getBoundingClientRect().left);
      root.style.paddingTop = inset + "px";
      return Math.ceil(body.getBoundingClientRect().bottom + inset);
    })()`);
    if (
      !Number.isSafeInteger(height) ||
      height < 1 ||
      height > MAX_RASTER_HEIGHT_DOTS
    )
      throw new Error(
        "El comprobante no tiene un alto válido para la térmica. Si es un informe largo, imprimilo por secciones.",
      );

    const stripes = [];
    for (let y = 0; y < height; y += STRIPE_HEIGHT) {
      const rows = Math.min(STRIPE_HEIGHT, height - y);
      const { data } = await cdp.sendCommand("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y, width, height: rows, scale: 1 },
      });
      const image = nativeImage.createFromBuffer(Buffer.from(data, "base64"), {
        scaleFactor: 1,
      });
      const size = image.getSize();
      if (size.width !== width || size.height !== rows)
        throw new Error(
          "No se pudo preparar el ticket completo al ancho de la impresora. No se envió la impresión.",
        );
      stripes.push({ ...size, bitmap: image.toBitmap({ scaleFactor: 1 }) });
    }
    return encodeEscPosRaster(stripes, profile);
  } finally {
    if (!contents.isDestroyed() && cdp.isAttached()) cdp.detach();
  }
}
