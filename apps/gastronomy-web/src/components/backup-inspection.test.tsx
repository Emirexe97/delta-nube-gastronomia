import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { backupAge, BackupInspectionResult, BackupRecoveryGuide } from "./backup-inspection";

describe("Verificación de copias", () => {
  it("distingue el tiempo transcurrido de una fecha incierta", () => {
    const iso = "2026-12-16T10:00:00.000Z";
    const at = Date.parse(iso);
    expect(backupAge(iso, at + 59_999)).toBe("hace menos de un minuto");
    expect(backupAge(iso, at + 60_000)).toBe("hace 1 min");
    expect(backupAge(iso, at + 3_660_000)).toBe("hace 1 h 1 min");
    expect(backupAge(iso, at + 86_400_000)).toBe("hace 1 día y 0 h");
    expect(backupAge(iso, at - 5_000)).toMatch(/fecha futura/);
    expect(backupAge("mal", at)).toBe("fecha desconocida");
  });

  it("muestra la caja abierta y no presenta el archivo como restaurado o como fecha cierta de datos", () => {
    const markup = renderToStaticMarkup(createElement(BackupInspectionResult, {
      result: { state: "checked", data: {
        fileName: "negocio.sqlite", sizeBytes: 2_097_152, modifiedAt: "2026-12-16T10:00:00Z",
        cashOpen: true, lastPaymentAt: null, lastClosedAt: null,
      } },
    }));
    expect(markup).toContain("Sin restaurar");
    expect(markup).toContain("negocio.sqlite");
    expect(markup).toContain("Abierta");
    expect(markup).toContain("Sin registros");
    expect(markup).toContain("fecha puede cambiar");
    expect(markup).toContain("Revisá los pedidos y cobros");
  });

  it("no conserva un éxito en pantalla al cancelar, fallar o empezar otra verificación", () => {
    for (const result of [{ state: "checking" }, { state: "cancelled" }, { state: "error", message: "Archivo dañado" }] as const) {
      const markup = renderToStaticMarkup(createElement(BackupInspectionResult, { result }));
      expect(markup).not.toContain("Integridad verificada");
      if (result.state === "error") expect(markup).toContain("No se restauró nada");
      if (result.state === "cancelled") expect(markup).toContain("No se modificaron los datos");
    }
  });

  it("explica la copia externa, la licencia independiente y los riesgos de reemplazar y cobrar de nuevo", () => {
    const markup = renderToStaticMarkup(createElement(BackupRecoveryGuide));
    expect(markup).toContain("disco externo");
    expect(markup).toContain("no transfiere la licencia");
    expect(markup).toContain("no los combina");
    expect(markup).toContain("No vuelvas a cobrar");
  });
});
