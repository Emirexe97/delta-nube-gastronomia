import type {
  FinanceBookEvent,
  FinanceBooksDto,
  FinanceEntryInput,
} from "@gastronomy/contracts";
import { formatMoney } from "../lib";
export const bookActionLabels: Record<FinanceEntryInput["kind"], string> = {
  account_open: "Crear cuenta de fondos",
  transfer: "Transferir entre cuentas",
  obligation: "Vincular compra a proveedor",
  obligation_payment: "Registrar pago a proveedor",
  settlement_expected: "Crear lote de acreditación",
  settlement_credit: "Registrar acreditación",
  settlement_reconcile: "Conciliar acreditación",
  inventory_count: "Registrar conteo físico",
  month_close: "Cerrar mes",
  adjustment: "Registrar ajuste",
  reverse: "Revertir movimiento",
  cash_category: "Clasificar gasto de caja",
  recurring_rate: "Cambiar importe mensual",
};

export function financeMovementReference(
  event: FinanceBookEvent,
  books: FinanceBooksDto,
) {
  const e = event.input;
  const account = (id: string) =>
    books.accounts.find((a) => a.id === id)?.name ?? id;
  switch (e.kind) {
    case "account_open":
      return (
        e.account.name + " · " + formatMoney(e.account.openingBalanceMinor)
      );
    case "transfer":
      return (
        account(e.fromAccountId) +
        " → " +
        account(e.toAccountId) +
        " · " +
        formatMoney(e.amountMinor)
      );
    case "obligation":
      return (
        e.obligation.supplierName +
        " · " +
        formatMoney(e.obligation.amountMinor)
      );
    case "obligation_payment":
      return account(e.accountId) + " · " + formatMoney(e.amountMinor);
    case "settlement_expected":
      return (
        account(e.settlement.accountId) +
        " · " +
        formatMoney(e.settlement.expectedNetMinor)
      );
    case "settlement_credit":
      return account(e.accountId) + " · " + formatMoney(e.actualNetMinor);
    case "month_close":
      return e.month;
    case "adjustment":
      return formatMoney(e.amountMinor);
    default:
      return e.reason;
  }
}
