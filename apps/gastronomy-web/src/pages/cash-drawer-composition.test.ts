import { expect, it } from "vitest";
import { cashDrawerComposition, reversalCashEffect } from "./cash-drawer-composition";

it("reconciles the drawer without subtracting the retained float twice", () => {
  const lines = cashDrawerComposition({
    openingAmountMinor: 1_250_000,
    expectedAmountMinor: 2_500_000,
    cashSalesMinor: 1_500_000,
    cashExpenseMinor: 250_000,
  });
  expect(lines.reduce((sum, row) => sum + row.amountMinor, 0)).toBe(2_500_000);
  expect(lines.some((row) => row.label.startsWith("Ajustes"))).toBe(false);
});

it("shows a signed adjustment instead of silently dropping it from the breakdown", () => {
  const lines = cashDrawerComposition({
    openingAmountMinor: 100_000,
    expectedAmountMinor: 70_000,
  });
  expect(
    lines.find((row) => row.label.startsWith("Ajustes"))?.amountMinor,
  ).toBe(-30_000);
  expect(lines.reduce((sum, row) => sum + row.amountMinor, 0)).toBe(70_000);
});

it("shows the counter-movement sign only when it affects the physical drawer", () => {
  const cash = { amountMinor: 12500, affectsCash: true };
  expect(reversalCashEffect({ ...cash, type: "INCOME" })).toBe(-12500);
  expect(reversalCashEffect({ ...cash, type: "EXPENSE" })).toBe(12500);
  expect(reversalCashEffect({ ...cash, type: "WITHDRAWAL" })).toBe(12500);
  expect(reversalCashEffect({ ...cash, type: "ADJUSTMENT", amountMinor: -12500 })).toBe(12500);
  expect(reversalCashEffect({ ...cash, type: "EXPENSE", affectsCash: false })).toBeNull();
});
