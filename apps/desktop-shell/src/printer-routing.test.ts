import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { printerProblem, resolvePrinterTarget } from "./printer-routing.ts";
import type { PrinterProfileDto } from "@gastronomy/contracts";

const profile: PrinterProfileDto = {
  profileName: "Comanda cocina",
  deviceName: "",
  mode: "SYSTEM_DIRECT",
  paperWidth: "80mm",
  charsPerLine: 42,
  copies: 1,
  cutter: true,
  cutMode: "PARTIAL",
  feedLinesBeforeCut: 2,
};
const devices = [
  { name: "Kitchen-Printer", isDefault: false },
  { name: "Default-Office", isDefault: true },
];

test("a mozo/kitchen direct ticket requires an explicitly selected device", () => {
  assert.equal(resolvePrinterTarget(profile, devices, true), null);
  assert.equal(
    resolvePrinterTarget(
      { ...profile, deviceName: "Kitchen-Printer" },
      devices,
      true,
    ),
    "Kitchen-Printer",
  );
  assert.equal(
    resolvePrinterTarget({ ...profile, deviceName: "Missing" }, devices, true),
    null,
  );
});

test("profiles that allow the system default keep their existing fallback", () => {
  assert.equal(resolvePrinterTarget(profile, devices), "Default-Office");
});

test("macOS graphic jobs reject a RAW queue, and ESC/POS requires its explicit name", () => {
  const raw = {
    name: "POS80_USB",
    isDefault: true,
    options: { "printer-make-and-model": "Local Raw Printer" },
  };
  assert.throws(
    () => resolvePrinterTarget(profile, [raw], false, "darwin"),
    /ESC\/POS/,
  );
  const thermal = { ...profile, mode: "ESC_POS" as const };
  assert.equal(resolvePrinterTarget(thermal, [raw], false, "darwin"), null);
  assert.equal(
    resolvePrinterTarget(
      { ...thermal, deviceName: raw.name },
      [raw],
      false,
      "darwin",
    ),
    raw.name,
  );
  assert.equal(resolvePrinterTarget(profile, [raw], false, "win32"), raw.name);
  assert.equal(
    resolvePrinterTarget(profile, devices, false, "darwin"),
    "Default-Office",
  );
});

test("macOS rejects generic PostScript on ticket-printer queues, not on office printers", () => {
  const driver = "Generic PostScript Printer";
  const office = { name: "Office_Laser", description: driver };
  const thermalQueues = [
    {
      name: "Caja_USB",
      displayName: "Iridiscent POS",
      options: { "printer-make-and-model": driver },
    },
    {
      name: "Receipt",
      description: driver,
      options: { "device-uri": "usb://Printer/POS-80?serial=example" },
    },
  ];
  for (const queue of thermalQueues) {
    const graphic = { ...profile, deviceName: queue.name };
    assert.throws(
      () => resolvePrinterTarget(graphic, [queue, office], false, "darwin"),
      /PostScript.*ESC\/POS/,
    );
    assert.equal(resolvePrinterTarget(graphic, [queue], false, "win32"), queue.name);
    assert.equal(
      resolvePrinterTarget({ ...graphic, mode: "ESC_POS" }, [queue], false, "darwin"),
      queue.name,
    );
  }
  assert.equal(
    resolvePrinterTarget({ ...profile, deviceName: office.name }, [office], false, "darwin"),
    office.name,
  );
  const withDriver = { name: "POS80_USB", options: { "printer-make-and-model": "POS80 Raster Driver" } };
  assert.equal(
    resolvePrinterTarget({ ...profile, deviceName: withDriver.name }, [withDriver], false, "darwin"),
    withDriver.name,
  );
});

test("macOS does not enqueue another thermal job on a reported offline or stopped queue", () => {
  const thermal = {
    ...profile,
    mode: "ESC_POS" as const,
    deviceName: "Thermal",
  };
  for (const options of [
    { "printer-state-reasons": "offline-report" },
    { "printer-state": "5" },
    { "printer-is-accepting-jobs": "false" },
  ]) {
    assert.throws(
      () =>
        resolvePrinterTarget(
          thermal,
          [{ name: "Thermal", options }],
          false,
          "darwin",
        ),
      /sin conexión/,
    );
  }
  assert.equal(
    resolvePrinterTarget(
      thermal,
      [{ name: "Thermal", options: { "printer-state-reasons": "none" } }],
      false,
      "darwin",
    ),
    "Thermal",
  );
});

test("Windows reports explicit queue faults with specific conditions taking priority", () => {
  assert.equal(printerProblem({ name: "P", status: 0x8 | 0x2 }, "win32"), "Papel atascado");
  assert.equal(printerProblem({ name: "P", status: 0x10 }, "win32"), "Sin papel");
  assert.equal(printerProblem({ name: "P", status: 0x400000 }, "win32"), "Tapa abierta");
  assert.equal(printerProblem({ name: "P", status: 0x80 }, "win32"), "Sin conexión");
  for (const status of [undefined, 0, 0x20, 0x100, 0x400, 0x10000]) {
    assert.equal(printerProblem({ name: "P", status }, "win32"), null);
  }
  assert.equal(printerProblem({ name: "P", status: 0x80 }, "darwin"), null);
});

test("Windows blocks only the explicitly selected faulty printer, never falling back", () => {
  assert.throws(
    () => resolvePrinterTarget(
      { ...profile, deviceName: "Kitchen-Printer" },
      [
        { name: "Kitchen-Printer", status: 0x10 },
        { name: "Default-Office", isDefault: true },
      ],
      true,
      "win32",
    ),
    /Kitchen-Printer.*Sin papel/,
  );
  assert.equal(
    resolvePrinterTarget({ ...profile, deviceName: "Kitchen-Printer" },
      [{ name: "Kitchen-Printer", status: 0 }, { name: "Default-Office", isDefault: true }],
      true, "win32"),
    "Kitchen-Printer",
  );
});
