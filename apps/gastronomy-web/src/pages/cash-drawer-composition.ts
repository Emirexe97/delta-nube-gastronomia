import type { CashMovementDto, CashSessionDto } from "@gastronomy/contracts";

type DrawerRow = { label: string; amountMinor: number; detail?: string };

/** Components of the physical drawer, before setting aside the next float. */
export function cashDrawerComposition(
  session: Pick<
    CashSessionDto,
    | "expectedAmountMinor"
    | "openingAmountMinor"
    | "cashSalesMinor"
    | "cashIncomeMinor"
    | "cashExpenseMinor"
    | "cashWithdrawalMinor"
    | "cashRefundMinor"
    | "movements"
  >,
): DrawerRow[] {
  const expenses = session.movements?.filter(
    (m) => m.type === "EXPENSE" && m.affectsCash,
  );
  const expense = expenses?.length === 1 ? expenses[0] : undefined;
  const expenseTotal = session.cashExpenseMinor ?? 0;
  const rows: DrawerRow[] = [
    { label: "Cambio inicial", amountMinor: session.openingAmountMinor },
    { label: "Ventas en efectivo", amountMinor: session.cashSalesMinor ?? 0 },
    { label: "Ingresos manuales", amountMinor: session.cashIncomeMinor ?? 0 },
    {
      label: "Gastos",
      amountMinor: -expenseTotal,
      detail:
        expense &&
        !expense.reversedById &&
        !expense.referenceId &&
        expense.amountMinor === expenseTotal
          ? (expense.reason ?? undefined)
          : undefined,
    },
    { label: "Retiros", amountMinor: -(session.cashWithdrawalMinor ?? 0) },
    { label: "Devoluciones", amountMinor: -(session.cashRefundMinor ?? 0) },
  ];
  // Signed adjustments aren't included in the sale/income/expense aggregates.
  // Keep the composition equal to the session's actual, authoritative balance.
  const other =
    session.expectedAmountMinor -
    rows.reduce((sum, row) => sum + row.amountMinor, 0);
  if (other !== 0)
    rows.push({ label: "Ajustes y otros movimientos", amountMinor: other });
  return rows;
}

/** Signed change to physical cash if a reversible manual movement is annulled. */
export function reversalCashEffect(movement: Pick<CashMovementDto, "type" | "affectsCash" | "amountMinor">): number | null {
  if (!movement.affectsCash) return null;
  return movement.type === "EXPENSE" || movement.type === "WITHDRAWAL"
    ? movement.amountMinor
    : -movement.amountMinor;
}
