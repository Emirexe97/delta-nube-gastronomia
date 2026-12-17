import { describe, expect, it } from "vitest";
import type { ShiftDiagnostics } from "@gastronomy/contracts";
import { diagnosticSignals, diagnosticTime } from "./shift-diagnostics";

const iso = "2026-12-16T12:34:56.000Z";
const now = Date.parse(iso);
const base = {
  checkedAt: iso,
  printing: { kitchen: { state: "DETECTED" }, bill: { state: "PREVIEW" } },
  mobile: {
    cashOpen: true,
    configured: true,
    failed: false,
    lastCheckedAt: iso,
    waiterDevices: 2,
    cashierDevices: 1,
  },
  store: {
    registration: "NOT_REGISTERED",
    linked: true,
    sync: { state: "SYNCED", lastSyncedAt: iso },
  },
  inbox: {
    pendingCount: 0,
    reception: { state: "CURRENT", lastCheckedAt: iso },
  },
  backup: {
    daily: true,
    onClose: true,
    defaultDirectory: true,
    failed: false,
    lastSuccessAt: iso,
  },
} satisfies ShiftDiagnostics;

const signals = (changes: Partial<ShiftDiagnostics>) =>
  diagnosticSignals({ ...base, ...changes }, now);

describe("diagnóstico de turno", () => {
  it("admite un conector manual y separa la sincronización de la consulta de pedidos", () => {
    expect(signals({}).store.tone).toBe("ok");
    const { store, inbox } = signals({
      store: { ...base.store, sync: { state: "ERROR", lastSyncedAt: null } },
    });
    expect(store.tone).toBe("review");
    expect(inbox.tone).toBe("ok");
    expect(inbox.detail).toContain("09:34:56");
    expect(inbox.detail).toContain("Pendientes en caja: 0");
    expect(
      signals({
        store: { ...base.store, registration: "ACTIVE", linked: false },
      }).store.tone,
    ).toBe("review");
  });

  it("no confunde una lectura local con una recepción completa ni informa un falso cero", () => {
    for (const state of ["ERROR", "PARTIAL", "WAITING"] as const) {
      const { inbox } = signals({
        inbox: { reception: { state, lastCheckedAt: iso }, pendingCount: 0 },
      });
      expect(inbox.tone).not.toBe("ok");
      expect(inbox.detail).not.toContain("Pendientes en caja: 0");
    }
    const stale = diagnosticSignals(base, now + 45_000);
    expect(stale.store.tone).toBe("review");
    expect(stale.inbox.tone).toBe("review");
    expect(stale.inbox.detail).not.toContain("Pendientes en caja: 0");
    expect(signals({ inbox: null }).inbox.tone).toBe("review");
    expect(
      signals({ inbox: null, store: { ...base.store, linked: false } }).inbox
        .tone,
    ).toBe("idle");
  });

  it("muestra celulares vinculados, pero solo una consulta reciente acredita la conexión", () => {
    const mobile = (changes: Partial<ShiftDiagnostics["mobile"]>) =>
      signals({ mobile: { ...base.mobile, ...changes } }).mobile;
    expect(mobile({}).hint).toContain("2 de mozo · 1 de cajero");
    expect(mobile({ failed: true }).tone).toBe("review");
    expect(mobile({ cashOpen: false }).label).toBe("Caja cerrada");
    expect(mobile({ configured: false }).tone).toBe("idle");
    expect(mobile({ lastCheckedAt: null }).tone).toBe("idle");
    expect(diagnosticSignals(base, now + 30_000).mobile.tone).toBe("review");
  });

  it("no presenta la vista previa o detección como una impresión exitosa", () => {
    expect(signals({}).printing.tone).toBe("idle");
    const result = signals({
      printing: {
        ...base.printing,
        kitchen: { state: "PROBLEM", reason: "Sin papel" },
      },
    });
    expect(result.printing.tone).toBe("review");
    expect(result.printing.detail).toContain("Cocina: sin papel");
    expect(result.printing.hint).toContain("Antes de reimprimir");
    expect(signals({ printing: null }).printing.label).toBe("Sin datos");
  });

  it("prioriza fallas, falta de automatización y antigüedad de la copia", () => {
    expect(signals({}).backup.hint).toContain("En esta PC");
    expect(
      signals({ backup: { ...base.backup, failed: true } }).backup.hint,
    ).toContain("No repitas el cierre");
    expect(
      signals({ backup: { ...base.backup, daily: false, onClose: false } })
        .backup.label,
    ).toBe("Solo manual");
    expect(
      signals({ backup: { ...base.backup, lastSuccessAt: null } }).backup.tone,
    ).toBe("review");
    expect(diagnosticSignals(base, now + 86_400_000).backup.tone).toBe(
      "review",
    );
  });

  it("no pinta de verde fechas futuras ni inválidas y muestra el día si cambió", () => {
    for (const key of ["mobile", "store", "inbox", "backup"] as const)
      expect(diagnosticSignals(base, now - 1)[key].tone).toBe("review");
    expect(diagnosticTime("x", now)).toContain("revisá el reloj");
    expect(diagnosticTime(iso, now + 86_400_000)).toContain("16/12/2026");
  });
});
