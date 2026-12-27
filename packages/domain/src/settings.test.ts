import assert from "node:assert/strict";
import test from "node:test";
import type { AppSettingsDto } from "@gastronomy/contracts";
import {
  getPrinterPaperPreset,
  isPrinterPaperWidth,
  KITCHEN_PRODUCT_FONT_PERCENTS,
  KITCHEN_TOP_SPACINGS_MM,
} from "@gastronomy/contracts";
import { assertAppSettings, kitchenTicketFormat } from "./settings";

const valid: AppSettingsDto = {
  businessName: "Local",
  currency: "ARS" as const,
  halfAndHalfPricingMode: "HALF_PLUS_HALF" as const,
  stockEnabled: false,
  maxConcurrentCashSessions: 1,
  allowCloseWithPendingOrders: false,
  touchProductPanelEnabled: false,
  deliverySettlementEnabled: false,
  enabledOrderStatuses: [],
  quickDelayMinutes: [],
  modules: {
    diningRoom: true,
    takeaway: true,
    delivery: true,
    modifiers: true,
    discounts: true,
    advancedStatuses: false,
  },
  printing: {
    terminalLabel: "Caja",
    kitchen: {
      profileName: "Cocina",
      deviceName: "",
      mode: "SYSTEM_DIALOG" as const,
      paperWidth: "80mm" as const,
      charsPerLine: 42,
      copies: 1,
      cutter: true,
      cutMode: "PARTIAL" as const,
      feedLinesBeforeCut: 4,
    },
    bill: {
      profileName: "Cuenta",
      deviceName: "",
      mode: "SYSTEM_DIALOG" as const,
      paperWidth: "80mm" as const,
      charsPerLine: 42,
      copies: 1,
      cutter: true,
      cutMode: "PARTIAL" as const,
      feedLinesBeforeCut: 4,
    },
    receiptTemplate: {
      kitchenHeader: "",
      kitchenFooter: "",
      title: "",
      subtitle: "",
      footer: "",
      nonFiscalLegend: "",
      showOrderNumber: true,
      showDate: true,
      showTable: true,
      showWaiter: true,
      showCustomer: true,
      showItemQuantity: true,
      showItemUnitPrice: true,
      showItemTotal: true,
      showPaymentSummary: true,
    },
  },
};

test("settings accepts absent and boolean half-and-half flag but rejects non-booleans", () => {
  assert.equal(assertAppSettings(valid), valid);
  assert.equal(
    assertAppSettings({ ...valid, halfAndHalfEnabled: true })
      .halfAndHalfEnabled,
    true,
  );
  assert.equal(
    assertAppSettings({ ...valid, halfAndHalfEnabled: false })
      .halfAndHalfEnabled,
    false,
  );
  for (const value of ["false", 0, 1, null])
    assert.throws(
      () =>
        assertAppSettings({
          ...valid,
          halfAndHalfEnabled: value,
        } as unknown as AppSettingsDto),
      /mitad y mitad/,
    );
});

test("kitchen receipt typography and top spacing accept only supported values", () => {
  const withTemplate = (changes: Record<string, unknown>) => ({
    ...valid,
    printing: {
      ...valid.printing,
      receiptTemplate: { ...valid.printing.receiptTemplate, ...changes },
    },
  } as unknown as AppSettingsDto);

  assert.deepEqual(kitchenTicketFormat(valid.printing.receiptTemplate), { productScale: 1, topSpacingMm: 0 });
  for (const kitchenProductFontPercent of KITCHEN_PRODUCT_FONT_PERCENTS) {
    for (const kitchenTopSpacingMm of KITCHEN_TOP_SPACINGS_MM) {
      const settings = withTemplate({ kitchenProductFontPercent, kitchenTopSpacingMm });
      assert.equal(assertAppSettings(settings), settings);
      assert.deepEqual(kitchenTicketFormat(settings.printing.receiptTemplate), {
        productScale: kitchenProductFontPercent / 100,
        topSpacingMm: kitchenTopSpacingMm,
      });
    }
  }
  for (const value of [null, "125", 0, 110, 225, NaN, Infinity])
    assert.throws(() => assertAppSettings(withTemplate({ kitchenProductFontPercent: value })), /tamaño válido/);
  for (const value of [null, "20", -5, 2, 55, NaN, Infinity])
    assert.throws(() => assertAppSettings(withTemplate({ kitchenTopSpacingMm: value })), /espacio superior válido/);
  assert.doesNotThrow(() => assertAppSettings(withTemplate({ kitchenProductFontPercent: undefined, kitchenTopSpacingMm: undefined })));
});

test("ESC/POS settings require a named device", () => {
  assert.throws(
    () => assertAppSettings({
      ...valid,
      printing: {
        ...valid.printing,
        kitchen: { ...valid.printing.kitchen, mode: "ESC_POS", deviceName: " " },
      },
    }),
    /cola o dispositivo.*ESC\/POS/,
  );
  assert.equal(assertAppSettings({
    ...valid,
    printing: {
      ...valid.printing,
      kitchen: { ...valid.printing.kitchen, mode: "ESC_POS", deviceName: "Cocina" },
    },
  }).printing.kitchen.deviceName, "Cocina");
});

test("paper presets validate all supported paper IDs and reject ESC/POS sheets", () => {
  for (const autoPaper of [true, false, undefined]) {
    const bill = { ...valid.printing.bill, autoPaper };
    assert.equal(assertAppSettings({ ...valid, printing: { ...valid.printing, bill } }).printing.bill.autoPaper, autoPaper);
  }
  assert.throws(() => assertAppSettings({ ...valid, printing: { ...valid.printing,
    bill: { ...valid.printing.bill, autoPaper: "false" } } } as unknown as AppSettingsDto), /automática de papel/);
  assert.equal(isPrinterPaperWidth("A5"), true);
  assert.equal(isPrinterPaperWidth("Letter"), false);
  assert.deepEqual(getPrinterPaperPreset("A5"), {
    label: "Hoja A5 (148 × 210 mm)",
    kind: "sheet",
    pageWidthMm: 148,
    pageHeightMm: 210,
    marginMm: 10,
    defaultCharsPerLine: 48,
  });
  for (const paperWidth of ["58mm", "80mm", "A5", "A4"] as const) {
    assert.equal(assertAppSettings({
      ...valid,
      printing: {
        ...valid.printing,
        bill: { ...valid.printing.bill, paperWidth },
      },
    }).printing.bill.paperWidth, paperWidth);
  }

  assert.throws(() => assertAppSettings({
    ...valid,
    printing: {
      ...valid.printing,
      bill: { ...valid.printing.bill, paperWidth: "Letter" },
    },
  } as unknown as AppSettingsDto), /ancho de papel válido/);

  assert.throws(() => assertAppSettings({
    ...valid,
    printing: {
      ...valid.printing,
      kitchen: {
        ...valid.printing.kitchen,
        mode: "ESC_POS",
        deviceName: "Impresora",
        paperWidth: "A4",
      },
    },
  }), /ESC\/POS.*rollos térmicos/);
});
