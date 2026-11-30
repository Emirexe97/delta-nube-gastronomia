import type { BootstrapDto, CashMovementDto } from "@gastronomy/contracts";

export type CashMethodSummaryRow = {
  code: string;
  name: string;
  salesMinor: number;
  incomeMinor: number;
  outMinor: number;
  netMinor: number;
};

function manualDelta(movement: CashMovementDto): number | null {
  switch (movement.type) {
    case "INCOME":
    case "ADJUSTMENT":
      return movement.amountMinor;
    case "EXPENSE":
    case "WITHDRAWAL":
      return -movement.amountMinor;
    // Sales already include refunds and change; the initial float isn't a sale.
    default:
      return null;
  }
}

/** Builds the informational breakdown by payment method; opening float is deliberately excluded. */
export function cashMethodSummary(
  salesByPaymentMethod: readonly {
    code: string;
    name: string;
    amountMinor: number;
  }[],
  movements: readonly CashMovementDto[],
  allPaymentMethods: readonly BootstrapDto["paymentMethods"][number][],
): CashMethodSummaryRow[] {
  const methodMap = new Map<string, CashMethodSummaryRow>();
  function getRow(code: string, name?: string | null) {
    let row = methodMap.get(code);
    if (!row) {
      row = {
        code,
        name: name || code,
        salesMinor: 0,
        incomeMinor: 0,
        outMinor: 0,
        netMinor: 0,
      };
      methodMap.set(code, row);
    }
    return row;
  }
  for (const method of allPaymentMethods) getRow(method.code, method.name);
  for (const sale of salesByPaymentMethod) {
    const row = getRow(sale.code, sale.name);
    if (sale.name) row.name = sale.name;
    row.salesMinor += sale.amountMinor;
  }

  // Omit cancelling pairs only if both parts belong to this drawer. A reversal
  // of an earlier shift still contributes its actual signed amount here.
  const movementsById = new Map(
    movements.map((movement) => [movement.id, movement]),
  );
  const neutralized = new Set<string>();
  for (const reversal of movements) {
    if (
      !reversal.referenceId ||
      neutralized.has(reversal.id) ||
      neutralized.has(reversal.referenceId)
    )
      continue;
    const original = movementsById.get(reversal.referenceId);
    if (
      !original ||
      (original.paymentMethodCode || "CASH") !==
        (reversal.paymentMethodCode || "CASH")
    )
      continue;
    const first = manualDelta(original),
      second = manualDelta(reversal);
    if (first !== null && second !== null && first + second === 0) {
      neutralized.add(original.id);
      neutralized.add(reversal.id);
    }
  }
  for (const movement of movements) {
    if (neutralized.has(movement.id)) continue;
    const delta = manualDelta(movement);
    if (delta === null) continue;
    const row = getRow(
      movement.paymentMethodCode || "CASH",
      movement.paymentMethodName,
    );
    if (movement.paymentMethodName) row.name = movement.paymentMethodName;
    if (delta >= 0) row.incomeMinor += delta;
    else row.outMinor -= delta;
  }

  return [...methodMap.values()]
    .map((row) => ({
      ...row,
      netMinor: row.salesMinor + row.incomeMinor - row.outMinor,
    }))
    .filter(
      (row) =>
        row.salesMinor !== 0 || row.incomeMinor !== 0 || row.outMinor !== 0,
    );
}
