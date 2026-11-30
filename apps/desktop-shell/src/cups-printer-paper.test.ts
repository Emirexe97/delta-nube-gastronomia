import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error Node runs TypeScript tests directly in this repository.
import { readCupsDefaultPrinter, readCupsPrinterPaper } from "./cups-printer-paper.ts";

type Call = { file: string; args: readonly string[]; options: { env: NodeJS.ProcessEnv } };
function fakeExec(outputs: Record<string, string>, calls: Call[], delay = 0) {
  return ((file: string, args: readonly string[], options: any, callback: Function) => {
    calls.push({ file, args, options });
    setTimeout(() => callback(null, outputs[`${file} ${args.join(" ")}`] ?? "", ""), delay);
  }) as any;
}

test("reads the CUPS default queue with a C locale", async () => {
  const calls: Call[] = [];
  const execFile = fakeExec({ "/usr/bin/lpstat -d": "system default destination: POS80_USB\n" }, calls);
  assert.equal(await readCupsDefaultPrinter({ platform: "darwin", execFile }), "POS80_USB");
  assert.equal(calls[0]?.file, "/usr/bin/lpstat");
  assert.deepEqual(calls[0]?.args, ["-d"]);
  assert.equal(calls[0]?.options.env.LANG, "C");
  assert.equal(calls[0]?.options.env.LC_ALL, "C");
});

test("extracts only the active PageSize option, not supported formats", async () => {
  const calls: Call[] = [];
  const execFile = fakeExec({
    "/usr/bin/lpoptions -p queue -l": "PageSize/Media Size: 58mm *80mm A4\nInputSlot/Tray: *Auto Manual\n",
  }, calls);
  assert.equal(await readCupsPrinterPaper("queue", { platform: "darwin", execFile }), "80mm");
  assert.deepEqual(calls[0]?.args, ["-p", "queue", "-l"]);
});

test("bypasses CUPS off Darwin and rejects option-injection queue names", async () => {
  let count = 0;
  const execFile = (() => { count++; }) as any;
  assert.equal(await readCupsDefaultPrinter({ platform: "win32", execFile }), null);
  assert.equal(await readCupsPrinterPaper("-o raw", { platform: "darwin", execFile }), null);
  assert.equal(await readCupsPrinterPaper("bad/name", { platform: "darwin", execFile }), null);
  assert.equal(count, 0);
});

test("deduplicates concurrent reads and caches briefly", async () => {
  const calls: Call[] = [];
  let now = 1000;
  const execFile = fakeExec({ "/usr/bin/lpoptions -p q -l": "PageSize/Size: *58mm 80mm\n" }, calls, 5);
  const options = { platform: "darwin" as const, execFile, now: () => now };
  const values = await Promise.all([readCupsPrinterPaper("q", options), readCupsPrinterPaper("q", options)]);
  assert.deepEqual(values, ["58mm", "58mm"]);
  assert.equal(calls.length, 1);
  assert.equal(await readCupsPrinterPaper("q", options), "58mm");
  assert.equal(calls.length, 1);
  now += 2_001;
  await readCupsPrinterPaper("q", options);
  assert.equal(calls.length, 2);
});

test("returns null on malformed output or command errors", async () => {
  const bad = fakeExec({ "/usr/bin/lpoptions -p q2 -l": "PageSize/Size: 58mm 80mm\\n" }, []);
  assert.equal(await readCupsPrinterPaper("q2", { platform: "darwin", execFile: bad }), null);
  const failing = ((file: string, args: readonly string[], options: any, callback: Function) => callback(new Error("missing"), "", "")) as any;
  assert.equal(await readCupsDefaultPrinter({ platform: "darwin", execFile: failing }), null);
});
