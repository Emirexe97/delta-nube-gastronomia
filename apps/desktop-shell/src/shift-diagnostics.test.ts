import assert from "node:assert/strict";
import test from "node:test";
import type { PrinterProfileDto } from "@gastronomy/contracts";
// @ts-expect-error Node runs TypeScript tests directly.
import { operatorPermission } from "./operator-permissions.ts";
// @ts-expect-error Node runs TypeScript tests directly.
import { diagnosePrinter } from "./printer-routing.ts";
// @ts-expect-error Node runs TypeScript tests directly.
import { readShiftDiagnostics } from "./shift-diagnostics.ts";
// @ts-expect-error Node runs TypeScript tests directly.
import { createWaiterRelay } from "./waiter-relay.ts";

const kitchen: PrinterProfileDto = {
  mode: "SYSTEM_DIRECT",
  profileName: "Cocina",
  deviceName: "private",
  paperWidth: "80mm",
  charsPerLine: 42,
  copies: 1,
  cutter: true,
  cutMode: "PARTIAL",
  feedLinesBeforeCut: 1,
};

test("admission requires settings permission, not just access to reports", () => {
  assert.equal(operatorPermission("getShiftDiagnostics"), "settings.manage");
});

test("reports actual printer routes and sanitized queue faults without falling back for kitchen", () => {
  const devices = [
    { name: "private", status: 0x10 },
    { name: "other", isDefault: true },
  ];
  const unset = { ...kitchen, deviceName: "" };
  assert.deepEqual(diagnosePrinter(kitchen, devices, true, "win32"), {
    state: "PROBLEM",
    reason: "Sin papel",
  });
  assert.equal(diagnosePrinter(unset, devices, true).state, "PROBLEM");
  assert.equal(diagnosePrinter(unset, devices, false).state, "DETECTED");
  assert.equal(
    diagnosePrinter({ ...unset, mode: "SYSTEM_DIALOG" }, devices, true).state,
    "PREVIEW",
  );
  assert.equal(
    diagnosePrinter({ ...kitchen, mode: "SYSTEM_DIALOG" }, [], true).state,
    "PROBLEM",
  );
  assert.equal(
    diagnosePrinter(kitchen, [{ name: "other" }], true).state,
    "PROBLEM",
  );
  assert.equal(
    diagnosePrinter({ ...kitchen, mode: "ESC_POS" }, devices, true, "win32")
      .state,
    "PROBLEM",
  );
  const mac = [{ name: "private", options: { "printer-state": "5" } }];
  assert.equal(
    diagnosePrinter({ ...kitchen, mode: "ESC_POS" }, mac, true, "darwin").state,
    "PROBLEM",
  );
});

test("hung OS, failed reads and sensitive backup details do not leak or mask independent checks", async () => {
  const snapshot = await readShiftDiagnostics(
    {
      printing: () => new Promise(() => {}),
      mobile: () => {
        throw new Error("private");
      },
      store: () => ({
        registration: "ACTIVE",
        linked: true,
        sync: { state: "PENDING", lastSyncedAt: null },
      }),
      inbox: () => {
        throw new Error("private");
      },
      backup: async () => ({
        daily: true,
        onClose: true,
        keep: 5,
        directory: "private",
        defaultDirectory: false,
        lastFile: "private",
        lastTrigger: "daily",
        lastSuccessAt: null,
        lastError: "private",
      }),
    },
    10,
  );
  assert.equal(snapshot.printing, null);
  assert.equal(snapshot.inbox, null);
  assert.equal(snapshot.mobile, null);
  assert.equal(snapshot.store?.registration, "ACTIVE");
  assert.equal(snapshot.backup?.failed, true);
  assert.equal(JSON.stringify(snapshot).includes("private"), false);
});

const config = {
  origin: "https://example.invalid",
  token: "unused",
  installation: "test",
  storeId: "one",
};

test("mobile check needs a full poll for this shift and preserves last success on failure", async () => {
  let shift: string | null = "first";
  let offline = false;
  let now = 10000;
  const relay = createWaiterRelay({
    config: () => config,
    cashSessionId: () => shift,
    now: () => now,
    process: async () => null,
    fetch: async () =>
      offline ? Response.json({}) : Response.json({ requests: [] }),
  });
  assert.equal(relay.diagnostics().lastCheckedAt, null);
  await relay.tick();
  const checked = new Date(now).toISOString();
  assert.equal(relay.diagnostics().lastCheckedAt, checked);
  now += 1000;
  offline = true;
  await relay.tick();
  assert.deepEqual(relay.diagnostics(), {
    configured: true,
    cashOpen: true,
    failed: true,
    lastCheckedAt: checked,
  });
  shift = null;
  assert.equal(relay.diagnostics().cashOpen, false);
  shift = "second";
  assert.deepEqual(relay.diagnostics(), {
    configured: true,
    cashOpen: true,
    failed: false,
    lastCheckedAt: null,
  });
  now += 5000;
  offline = false;
  await relay.tick();
  assert.equal(relay.diagnostics().lastCheckedAt, new Date(now).toISOString());
  relay.reset();
  assert.equal(relay.diagnostics().lastCheckedAt, null);
});

test("an old poll arriving after reset cannot mark the relay online or offline", async () => {
  for (const response of [
    Response.json({ requests: [] }),
    Response.json({}, { status: 500 }),
  ]) {
    let release!: (value: Response) => void;
    const relay = createWaiterRelay({
      config: () => config,
      cashSessionId: () => "first",
      process: async () => null,
      fetch: () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    });
    const pending = relay.tick();
    relay.reset();
    release(response);
    await pending;
    assert.equal(relay.diagnostics().lastCheckedAt, null);
    assert.equal(relay.connectionError(), null);
    assert.equal(relay.diagnostics().failed, false);
  }
});
