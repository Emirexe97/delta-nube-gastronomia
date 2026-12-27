import {
  isPrinterPaperWidth,
  KITCHEN_PRODUCT_FONT_PERCENTS,
  KITCHEN_TOP_SPACINGS_MM,
  PRINTER_PAPER_PRESETS,
  type AppSettingsDto,
  type ReceiptTemplateDto,
} from "@gastronomy/contracts";

/** The printer can also receive an unsaved settings draft for a test ticket. */
export function kitchenTicketFormat({
  kitchenProductFontPercent = 100,
  kitchenTopSpacingMm = 0,
}: ReceiptTemplateDto) {
  if (!KITCHEN_PRODUCT_FONT_PERCENTS.some(value => value === kitchenProductFontPercent))
    throw new Error("Elegí un tamaño válido para los productos de la comanda de cocina.");
  if (!KITCHEN_TOP_SPACINGS_MM.some(value => value === kitchenTopSpacingMm))
    throw new Error("Elegí un espacio superior válido para la comanda de cocina.");
  return { productScale: kitchenProductFontPercent / 100, topSpacingMm: kitchenTopSpacingMm };
}

export function assertAppSettings(settings: AppSettingsDto) {
  if (!settings.businessName.trim())
    throw new Error("Ingresá el nombre visible del negocio.");
  if (settings.maxConcurrentCashSessions !== 1)
    throw new Error("La versión local admite una sola caja abierta a la vez.");
  if (
    settings.halfAndHalfEnabled !== undefined &&
    typeof settings.halfAndHalfEnabled !== "boolean"
  )
    throw new Error(
      "La configuración de mitad y mitad debe ser verdadera o falsa.",
    );
  kitchenTicketFormat(settings.printing.receiptTemplate);
  for (const profile of [settings.printing.kitchen, settings.printing.bill]) {
    if (profile.autoPaper !== undefined && typeof profile.autoPaper !== "boolean")
      throw new Error("La selección automática de papel debe estar activada o desactivada.");
    if (!isPrinterPaperWidth(profile.paperWidth))
      throw new Error("Elegí un ancho de papel válido para cada perfil de impresión.");
    if (profile.mode === "ESC_POS" && PRINTER_PAPER_PRESETS[profile.paperWidth].kind === "sheet")
      throw new Error("El modo ESC/POS sólo admite rollos térmicos.");
    if (!profile.profileName.trim())
      throw new Error("Cada perfil de impresión necesita un nombre.");
    if (
      !Number.isInteger(profile.copies) ||
      profile.copies < 1 ||
      profile.copies > 3
    )
      throw new Error("Las copias deben estar entre 1 y 3.");
    if (
      !Number.isInteger(profile.charsPerLine) ||
      profile.charsPerLine < 20 ||
      profile.charsPerLine > 64
    )
      throw new Error("Los caracteres por línea deben estar entre 20 y 64.");
    if (
      !Number.isInteger(profile.feedLinesBeforeCut) ||
      profile.feedLinesBeforeCut < 0 ||
      profile.feedLinesBeforeCut > 8
    )
      throw new Error("Las líneas antes del corte deben estar entre 0 y 8.");
    if (profile.mode === "ESC_POS" && !profile.deviceName.trim())
      throw new Error("Elegí la cola o dispositivo de la impresora ESC/POS.");
  }
  return settings;
}
