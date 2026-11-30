import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node runs TypeScript test files directly.
import { __setWindowsPrinterPaperTestHooks, readWindowsPrinterDefaults } from "./windows-printer-paper.ts";

const output = JSON.stringify({
  Papers: [
    { Name: "Cocina Ñandú", PaperName: "A4", Width: 827, Height: 1169, Kind: 7 },
    { Name: "Térmica 80", PaperName: "Papel personalizado", Width: 315, Height: 1170, Kind: 0 },
  ],
  DefaultPrinter: "Cocina Ñandú",
});

test.afterEach(() => __setWindowsPrinterPaperTestHooks({ platform: process.platform }));

test("maps exact Windows queue names to active paper names", async () => {
  let calls = 0;
  __setWindowsPrinterPaperTestHooks({
    platform: "win32",
    execFile: (file, args, _options, callback) => {
      calls++;
      assert.match(file, /System32[\\/]WindowsPowerShell[\\/]v1\.0[\\/]powershell\.exe$/i);
      assert.equal(args.includes("-ExecutionPolicy"), false);
      callback(null, output, "");
    },
  });
  const result = await readWindowsPrinterDefaults();
  assert.equal(result.papers.get("Cocina Ñandú"), "A4");
  assert.equal(result.papers.get("Térmica 80"), "80x297.2mm");
  assert.equal(result.defaultPrinter, "Cocina Ñandú");
  assert.equal(calls, 1);
});

test("deduplicates concurrent reads and caches failures briefly", async () => {
  let calls = 0;
  __setWindowsPrinterPaperTestHooks({
    platform: "win32",
    execFile: (_file, _args, _options, callback) => {
      calls++;
      setTimeout(() => callback(new Error("not available") as never, "", ""), 5);
    },
  });
  const [first, second] = await Promise.all([readWindowsPrinterDefaults(), readWindowsPrinterDefaults()]);
  assert.equal(first.papers.size, 0);
  assert.equal(second.papers.size, 0);
  assert.equal(calls, 1);
  assert.equal((await readWindowsPrinterDefaults()).papers.size, 0);
  assert.equal(calls, 1);
});

test("does not invoke PowerShell on non-Windows platforms", async () => {
  let calls = 0;
  __setWindowsPrinterPaperTestHooks({ platform: "darwin", execFile: () => { calls++; } });
  assert.equal((await readWindowsPrinterDefaults()).papers.size, 0);
  assert.equal(calls, 0);
});
