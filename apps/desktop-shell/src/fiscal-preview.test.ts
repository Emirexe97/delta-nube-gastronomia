import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { operatorPermission } from "./operator-permissions.ts";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { canFinishExpiredShift } from "./expired-shift.ts";

test("la vista previa fiscal no amplía los permisos de caja ni las excepciones de fin de turno", () => {
  const store = {
    prepare() {
      throw Error("No debe consultar el turno");
    },
  };
  for (const [method, permission] of [
    ["saveFiscalProfile", "settings.manage"],
    ["getFiscalProfile", "settings.manage"],
    ["getFiscalVatRules", "settings.manage"],
    ["saveFiscalVatRules", "settings.manage"],
    ["arcaHomologation", "settings.manage"],
    ["fiscalHistory", "fiscal.history"],
    ["fiscalSimulation", "fiscal.simulate"],
    ["fiscalCredit", "fiscal.credit"],
    ["reprintFiscal", "fiscal.reprint"],
    ["reviewFiscalOrder", "payments.collect"],
  ] as const) {
    assert.equal(operatorPermission(method), permission);
    assert.equal(
      canFinishExpiredShift(
        store,
        {
          state: "EXPIRED",
          businessSession: "SIGNED_IN",
          graceUntil: "2099-01-01T00:00:00Z",
        },
        method,
        { orderId: "local" },
      ),
      false,
    );
  }
});
