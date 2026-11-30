import { describe, expect, it } from "vitest";
import type { BootstrapDto, CashMovementDto } from "@gastronomy/contracts";
import { cashMethodSummary } from "./cash-method-summary";

const methods: BootstrapDto["paymentMethods"] = [
  {
    id: "cash",
    code: "CASH",
    name: "Efectivo",
    affectsCash: true,
    active: true,
  },
  {
    id: "transfer",
    code: "TRANSFER",
    name: "Transferencia",
    affectsCash: false,
    active: true,
  },
  {
    id: "old",
    code: "OLD",
    name: "Método histórico",
    affectsCash: false,
    active: false,
  },
];

function movement(
  type: CashMovementDto["type"],
  amountMinor: number,
  overrides: Partial<CashMovementDto> = {},
): CashMovementDto {
  return {
    id: `${type}-${amountMinor}-${overrides.id ?? "x"}`,
    type,
    amountMinor,
    affectsCash: true,
    paymentMethodCode: "CASH",
    paymentMethodName: "Efectivo",
    orderId: null,
    userId: "user",
    reason: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("cashMethodSummary", () => {
  it("keeps opening change separate and sums sales, payments and expense by method", () => {
    expect(
      cashMethodSummary(
        [
          { code: "CASH", name: "Efectivo", amountMinor: 1_500_000 },
          { code: "TRANSFER", name: "Transferencia", amountMinor: 1_500_000 },
        ],
        [movement("OPENING", 1_250_000), movement("EXPENSE", 250_000)],
        methods,
      ),
    ).toEqual([
      {
        code: "CASH",
        name: "Efectivo",
        salesMinor: 1_500_000,
        incomeMinor: 0,
        outMinor: 250_000,
        netMinor: 1_250_000,
      },
      {
        code: "TRANSFER",
        name: "Transferencia",
        salesMinor: 1_500_000,
        incomeMinor: 0,
        outMinor: 0,
        netMinor: 1_500_000,
      },
    ]);
  });

  it("classifies positive/negative adjustments, outflows and standalone incomes", () => {
    expect(
      cashMethodSummary(
        [],
        [
          movement("ADJUSTMENT", 700),
          movement("ADJUSTMENT", -300),
          movement("WITHDRAWAL", 200),
          movement("INCOME", 100),
        ],
        methods,
      ),
    ).toContainEqual({
      code: "CASH",
      name: "Efectivo",
      salesMinor: 0,
      incomeMinor: 800,
      outMinor: 500,
      netMinor: 300,
    });
  });

  it("neutralizes same-list reversals but keeps cross-session reversal rows", () => {
    expect(
      cashMethodSummary(
        [],
        [
          movement("EXPENSE", 500, { id: "original", reversedById: "reverse" }),
          movement("INCOME", 500, { id: "reverse", referenceId: "original" }),
          movement("ADJUSTMENT", -300, {
            id: "adjust-original",
            reversedById: "adjust-reverse",
          }),
          movement("EXPENSE", -300, {
            id: "adjust-reverse",
            referenceId: "adjust-original",
          }),
          movement("REFUND", 250),
        ],
        methods,
      ),
    ).toEqual([]);

    expect(
      cashMethodSummary(
        [],
        [
          movement("EXPENSE", 500, {
            id: "prior-original",
            reversedById: "later-reversal",
          }),
          movement("INCOME", 200, {
            id: "current-reversal",
            referenceId: "prior-shift-original",
          }),
        ],
        methods,
      ),
    ).toEqual([
      {
        code: "CASH",
        name: "Efectivo",
        salesMinor: 0,
        incomeMinor: 200,
        outMinor: 500,
        netMinor: -300,
      },
    ]);
  });

  it("does not count refunds again when sales are already net of refunds", () => {
    expect(
      cashMethodSummary(
        [{ code: "CASH", name: "Efectivo", amountMinor: 750 }],
        [movement("REFUND", 250)],
        methods,
      ),
    ).toContainEqual({
      code: "CASH",
      name: "Efectivo",
      salesMinor: 750,
      incomeMinor: 0,
      outMinor: 0,
      netMinor: 750,
    });
  });

  it("retains inactive historical methods and method attribution on movements", () => {
    expect(
      cashMethodSummary(
        [],
        [
          movement("INCOME", 120, {
            paymentMethodCode: "OLD",
            paymentMethodName: "Viejo",
          }),
          movement("INCOME", 80, {
            paymentMethodCode: null,
            paymentMethodName: null,
          }),
        ],
        methods,
      ),
    ).toEqual([
      {
        code: "CASH",
        name: "Efectivo",
        salesMinor: 0,
        incomeMinor: 80,
        outMinor: 0,
        netMinor: 80,
      },
      {
        code: "OLD",
        name: "Viejo",
        salesMinor: 0,
        incomeMinor: 120,
        outMinor: 0,
        netMinor: 120,
      },
    ]);
  });

  it("preserves negative net for movement-only methods", () => {
    expect(
      cashMethodSummary(
        [],
        [
          movement("EXPENSE", 1_000, {
            paymentMethodCode: "OLD",
            paymentMethodName: null,
          }),
        ],
        methods,
      ),
    ).toContainEqual({
      code: "OLD",
      name: "Método histórico",
      salesMinor: 0,
      incomeMinor: 0,
      outMinor: 1_000,
      netMinor: -1_000,
    });
  });

  it("cannot cancel the same entry twice in a chain of reversals", () => {
    const original = movement("EXPENSE", 500, {
      id: "one",
      reversedById: "two",
    });
    const reversal = movement("INCOME", 500, {
      id: "two",
      referenceId: "one",
      reversedById: "three",
    });
    const restored = movement("EXPENSE", 500, {
      id: "three",
      referenceId: "two",
    });
    for (const entries of [
      [restored, reversal, original],
      [original, reversal, restored],
    ]) {
      expect(cashMethodSummary([], entries, methods)[0]?.netMinor).toBe(-500);
    }
  });
});
