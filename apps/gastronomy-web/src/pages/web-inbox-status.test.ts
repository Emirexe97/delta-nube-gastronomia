import { describe, expect, it } from "vitest";
import type { WebInboxSnapshot } from "@gastronomy/contracts";
import { webInboxStatus } from "./web-inbox-status";

const time = "2026-12-16T12:34:56.000Z";
const now = Date.parse(time);
const empty: WebInboxSnapshot = {
  reception: { state: "CURRENT", lastCheckedAt: time },
  pendingCount: 0,
};

describe("estado de recepción de pedidos web", () => {
  it("solo muestra cero con una recepción completa y reciente", () => {
    expect(webInboxStatus(empty, false, now)).toMatchObject({
      count: 0,
      current: true,
      label: "Al día · 09:34:56",
    });
    for (const initial of [undefined, null]) {
      expect(webInboxStatus(initial, false, now).count).toBeNull();
    }
    expect(webInboxStatus(null, false, now).label).toBe("Sin configurar");
    expect(webInboxStatus(undefined, true, now)).toMatchObject({ warning: true, count: null });
  });

  it.each(["WAITING", "PARTIAL", "ERROR"] as const)(
    "no inventa un cero ni una hora en %s",
    (state) => {
      const status = webInboxStatus(
        { ...empty, reception: { state, lastCheckedAt: null } },
        false,
        now,
      );
      expect(status.current).toBe(false);
      expect(status.count).toBeNull();
      expect(status.label).not.toMatch(/\d/);
    },
  );

  it("avisa en el primer error de red o lectura local y conserva los pendientes conocidos", () => {
    for (const local of [true, false]) {
      const snapshot: WebInboxSnapshot = {
        pendingCount: 3,
        reception: { state: local ? "CURRENT" : "ERROR", lastCheckedAt: time },
      };
      expect(webInboxStatus(snapshot, local, now + 1)).toMatchObject({
        count: 3,
        warning: true,
        label: "Sin actualizar desde 09:34:56",
      });
      expect(webInboxStatus({ ...snapshot, pendingCount: 0 }, local, now + 1).count).toBeNull();
    }
  });

  it("detecta el silencio del sincronizador y distingue el día anterior", () => {
    expect(webInboxStatus(empty, false, now + 44_999).current).toBe(true);
    expect(webInboxStatus(empty, false, now + 45_000)).toMatchObject({
      warning: true,
      count: null,
    });
    expect(webInboxStatus(empty, false, now + 86_400_000).label).toContain("16/12");
    expect(webInboxStatus(empty, false, now - 1).current).toBe(false);
  });
});
