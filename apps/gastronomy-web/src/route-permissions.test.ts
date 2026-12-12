import { describe, expect, it } from "vitest";
import { canAccessNavigation, canAccessRoute } from "./route-permissions";

describe("POS route permissions", () => {
  it("allows direct/hash paths only with matching permission", () => {
    expect(canAccessRoute("/informes?periodo=mes", ["reports.view"])).toBe(true);
    expect(canAccessRoute("/informes", ["orders.create"])).toBe(false);
    expect(canAccessRoute("/auditoria", ["users.manage"])).toBe(true);
    expect(canAccessRoute("/auditoria", [])).toBe(false);
    expect(canAccessRoute("/USUARIOS/?buscar=1", ["orders.create"])).toBe(false);
    expect(canAccessRoute("/ruta-no-listada", ["orders.create"])).toBe(false);
  });
  it("uses OR permissions for operational areas and wildcard", () => {
    expect(canAccessRoute("/caja", ["cash.close"])).toBe(true);
    expect(canAccessRoute("/salon", ["orders.edit"])).toBe(true);
    expect(canAccessRoute("/salon", [])).toBe(false);
    expect(canAccessRoute("/usuarios", ["*"])).toBe(true);
  });
  it("applies the same rule to menu links", () => {
    expect(canAccessNavigation("/compras", [])).toBe(false);
    expect(canAccessNavigation("/pedidos", ["orders.create"])).toBe(true);
  });
});
