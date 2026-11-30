import { useState } from "react";
import type { FinanceBooksDto, FinanceReportDto } from "@gastronomy/contracts";
import { Field, Input, Select } from "@gastronomy/ui";
import {
  FinanceReviewForm,
  type FinanceEntryFormProps,
} from "./finance-reviewed-entry";
import { formatMoney, parsePriceInput } from "../lib";
import {
  bookActionLabels,
  financeMovementReference,
} from "./finance-movement-reference";

export function AdjustmentForm({
  books,
  report,
  ...form
}: FinanceEntryFormProps & {
  books: FinanceBooksDto;
  report: FinanceReportDto;
}) {
  const [target, setTarget] = useState("");
  const [sign, setSign] = useState<"plus" | "minus">("plus");
  const [amount, setAmount] = useState("");
  const [account, setAccount] = useState("");
  const expenses = report.expenses.filter(
    (e) => !e.cancelledAt && !e.id.startsWith("cash-"),
  );
  const purchases = books.sources.purchases;
  const payments = books.sources.posPayments;
  const accounts = books.accounts.filter((a) => a.active);
  const selectedExpense = expenses.find((e) => `expense-${e.id}` === target);
  const selectedPurchase = purchases.find((p) => `purchase-${p.id}` === target);
  const selectedPayment = payments.find((p) => `payment-${p.id}` === target);
  const sourceLabel = selectedExpense
    ? selectedExpense.title + " · " + selectedExpense.incurredOn
    : selectedPurchase
      ? selectedPurchase.supplierName +
        " · " +
        (selectedPurchase.documentNumber ||
          selectedPurchase.occurredAt.slice(0, 10))
      : selectedPayment
        ? "Pedido #" +
          (selectedPayment.orderNumber ?? selectedPayment.orderId) +
          " · " +
          selectedPayment.method
        : "Sin seleccionar";
  const parsedAmount = parsePriceInput(amount);

  const signedAmount =
    parsedAmount != null && parsedAmount > 0
      ? parsedAmount * (sign === "minus" ? -1 : 1)
      : null;
  return (
    <FinanceReviewForm
      {...form}
      id="fin-registrar-ajuste"
      badge="Ajuste"
      crumb="Resultados y costos"
      width={840}
      facts={[
        { label: "Comprobante", value: sourceLabel },
        {
          label: "Importe con signo",
          value:
            signedAmount == null
              ? "Sin importe válido"
              : formatMoney(signedAmount),
        },
        {
          label: "Cuenta",
          value:
            accounts.find((a) => a.id === account)?.name ??
            "Solo registrar ajuste",
        },
      ]}
    >
      <div className="or-span">
        <Field label="Comprobante del ajuste">
          <Select
            name="target"
            required
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">Elegir…</option>
            {expenses.map((e) => (
              <option key={e.id} value={`expense-${e.id}`}>
                Gasto · {e.title} · {e.incurredOn} ·{" "}
                {formatMoney(e.amountMinor)}
              </option>
            ))}
            {purchases.map((p) => (
              <option key={p.id} value={`purchase-${p.id}`}>
                Compra · {p.supplierName} ·{" "}
                {p.documentNumber ?? p.occurredAt.slice(0, 10)} ·{" "}
                {formatMoney(p.totalMinor)}
              </option>
            ))}
            {payments.map((p) => (
              <option key={p.id} value={`payment-${p.id}`}>
                Pago · Pedido #{p.orderNumber ?? p.orderId} · {p.method} ·{" "}
                {formatMoney(p.amountMinor)} · {p.occurredAt.slice(0, 10)}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Sentido del ajuste">
        <Select
          name="sign"
          required
          value={sign}
          onChange={(e) => setSign(e.target.value as "plus" | "minus")}
        >
          <option value="plus">Aumento</option>
          <option value="minus">Disminución</option>
        </Select>
      </Field>
      <Field label="Importe del ajuste">
        <Input
          name="amount"
          required
          inputMode="decimal"
          placeholder="0,00"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      </Field>
      <Field label="Cuenta afectada (opcional)">
        <Select
          name="account"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
        >
          <option value="">Solo registrar ajuste</option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name} · {formatMoney(a.balanceMinor)}
            </option>
          ))}
        </Select>
      </Field>
    </FinanceReviewForm>
  );
}

export function ReverseForm({
  books,
  eventId,
  ...form
}: FinanceEntryFormProps & {
  books: FinanceBooksDto;
  eventId: string | undefined;
}) {
  // The originating ledger row fixes the target. Reviewing a different event must never silently reverse this one.
  const original = books.entries.find((e) => e.id === eventId);
  const unavailable = !original || books.reversedEventIds.includes(original.id);
  const adjustment =
    original?.input.kind === "adjustment" ? original.input : undefined;
  const adjustedAccount = books.accounts.find(
    (a) => a.id === adjustment?.accountId,
  );
  return (
    <FinanceReviewForm
      {...form}
      id="fin-revertir-movimiento"
      badge="Reversión"
      crumb="Tesorería y cobros"
      width={840}
      submitDisabled={unavailable}
      facts={
        original
          ? [
              {
                label: "Operación original",
                value: bookActionLabels[original.input.kind],
              },
              {
                label: "Referencia original",
                value: financeMovementReference(original, books),
              },
              {
                label: "Efecto de la reversión",
                value: adjustment
                  ? adjustment.accountId
                    ? (adjustedAccount?.name ?? adjustment.accountId) +
                      " · " +
                      formatMoney(-adjustment.amountMinor)
                    : "Sin movimiento en cuentas de fondos"
                  : null,
              },
              {
                label: "Fecha original",
                value: original.input.date
                  .slice(0, 10)
                  .split("-")
                  .reverse()
                  .join("/"),
              },
              { label: "Registrado por", value: original.actorName },
            ]
          : []
      }
    >
      {unavailable ? (
        <p className="or-span" role="alert">
          Este movimiento no está disponible para revertir. Cerrá la ventana y
          actualizá Finanzas.
        </p>
      ) : (
        <div className="or-span min-w-0 break-words">
          <p className="text-xs font-semibold text-slate-600">
            Motivo original
          </p>
          <p className="font-semibold">{original.input.reason}</p>
          <details className="mt-2 text-sm text-slate-600">
            <summary className="cursor-pointer">
              Identificador del movimiento
            </summary>
            <p className="break-all">{original.id}</p>
          </details>
        </div>
      )}
    </FinanceReviewForm>
  );
}
