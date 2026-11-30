import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node runs TypeScript tests directly.
import { detectPrinterPaper } from "./printer-paper-detection.ts";

test("detects explicit CUPS/IPP media defaults", () => {
  assert.equal(detectPrinterPaper({ name: "queue", options: { "media-default": "iso_a4_210x297mm" } }), "A4");
  assert.equal(detectPrinterPaper({ name: "queue", options: { PageSize: "A5" } }), "A5");
  assert.equal(detectPrinterPaper({ name: "queue", options: { "media-col-default": { "media-size": { "x-dimension": 8000, "y-dimension": 20000 } } } }), "80mm");
});

test("detects unambiguous thermal model markers", () => {
  assert.equal(detectPrinterPaper({ name: "PrinterCMD:ESCPO POS80 Printer USB" }), "80mm");
  assert.equal(detectPrinterPaper({ name: "receipt POS-58" }), "58mm");
  assert.equal(detectPrinterPaper({ name: "thermal-80", options: { "printer-make-and-model": "Foo" } }), "80mm");
});

test("does not guess from names, generic drivers, or supported formats", () => {
  assert.equal(detectPrinterPaper({ name: "A4 Office Laser" }), null);
  assert.equal(detectPrinterPaper({ name: "Generic Laser", options: { "media-supported": "A4, A5, 80mm" } }), null);
  assert.equal(detectPrinterPaper({ name: "queue", options: { PageSize: "80" } }), null);
  assert.equal(detectPrinterPaper({ name: "queue", options: { PageSize: "A4", "printer-make-and-model": "POS80" } }), null);
});

test("returns null for contradictory active/default options and model markers", () => {
  assert.equal(detectPrinterPaper({ name: "queue", options: { "media-default": "58mm", PageSize: "80mm" } }), null);
  assert.equal(detectPrinterPaper({ name: "POS80 POS58", options: {} }), null);
});

test("prefers the configured stock and ignores ambiguous and unsupported choices", () => {
  for (const media of ["A4,A5", "A4 Small", "180.58mm", "Letter", "210x297"]) {
    assert.equal(detectPrinterPaper({ name: "q", options: { media } }), null, media);
  }
  for (const [media, paper] of [
    ["80 x 58 mm", "80mm"], ["210x297mm", "A4"], ["148x210mm", "A5"], ["57.9x300mm", "58mm"],
  ]) assert.equal(detectPrinterPaper({ name: "q", options: { media } }), paper);
  assert.equal(detectPrinterPaper({ name: "q", options: { "media-ready": ["58mm", "80mm"], media: "A4" } }), "A4");
  assert.equal(detectPrinterPaper({ name: "POS80 POS58", options: { media: "A4" } }), null);
  assert.equal(detectPrinterPaper({ name: "POS80", options: { PageSize: "58mm" } }), "58mm");
  assert.equal(detectPrinterPaper({ name: "POS80", options: { PageSize: "A4", "printer-make-and-model": "Generic PostScript Printer" } }), "80mm");
});
