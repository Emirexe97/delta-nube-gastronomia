import { describe, expect, it } from "vitest";
import { canConfirmCustomerMerge } from "./customer-merge-dialog";

const source = { id: "origen", active: true };
const target = { id: "receptora", active: true };

describe("confirmación de la fusión", () => {
  it("exige dos fichas activas distintas", () => {
    for (const recipient of [null, source, { ...target, active: false }]) {
      expect(
        canConfirmCustomerMerge(source, recipient, "Duplicada", "0000"),
      ).toBe(false);
    }
    expect(
      canConfirmCustomerMerge(
        { ...source, active: false },
        target,
        "Duplicada",
        "0000",
      ),
    ).toBe(false);
  });
  it("no cuenta espacios en los extremos del motivo", () => {
    for (const reason of ["", "    ", " a b "]) {
      expect(canConfirmCustomerMerge(source, target, reason, "0000")).toBe(
        false,
      );
    }
    expect(
      canConfirmCustomerMerge(source, target, "  Mismo teléfono  ", "0000"),
    ).toBe(true);
  });
  it("sólo admite el formato de PIN de 4 a 8 dígitos antes de pedir autorización", () => {
    for (const pin of ["", "123", "abcd", "12 3", "123456789"]) {
      expect(canConfirmCustomerMerge(source, target, "Duplicada", pin)).toBe(
        false,
      );
    }
    for (const pin of ["0000", "12345678"]) {
      expect(canConfirmCustomerMerge(source, target, "Duplicada", pin)).toBe(
        true,
      );
    }
  });
});
