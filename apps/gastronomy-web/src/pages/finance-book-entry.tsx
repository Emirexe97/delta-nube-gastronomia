import { bookActionLabels } from "./finance-movement-reference";
import { InventoryCountForm, MonthCloseForm } from "./finance-count-close-entry";
import { AdjustmentForm, ReverseForm } from "./finance-adjustment-entry";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import type {
  FinanceBooksDto,
  FinanceEntryInput,
  FinanceAccountKind,
  FinanceReportDto,
} from "@gastronomy/contracts";
import { Field, Input, Select } from "@gastronomy/ui";
import { CashCategoryForm, LinkPurchaseForm, RecurringRateForm } from "./finance-expense-entry";
import { FinanceReviewForm, TreasuryEntryForm } from "./finance-reviewed-entry";
import {
  formatMoney,
  humanError,
  moneyInputValue,
  parsePriceInput,
  parseStockInput,
} from "../lib";

type EntryKind = FinanceEntryInput["kind"];
export interface BookAction {
  kind: EntryKind;
  id?: string;
}
const value = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();
function money(form: FormData, key: string) {
  const parsed = parsePriceInput(value(form, key));
  if (parsed == null) throw new Error("Ingresá un importe válido en pesos.");
  return parsed;
}
function quantity(form: FormData, field: string) {
  const parsed = parseStockInput(value(form, field));
  if (parsed == null)
    throw new Error("Ingresá una cantidad válida con hasta tres decimales.");
  return parsed / 1000;
}
function Choice({
  label,
  name,
  children,
  initial,
}: {
  label: string;
  name: string;
  children: ReactNode;
  initial?: string;
}) {
  return (
    <Field label={label}>
      <Select name={name} required defaultValue={initial ?? ""}>
        <option value="">Elegir…</option>
        {children}
      </Select>
    </Field>
  );
}

export function FinanceBookEntry({
  action,
  books,
  report,
  month,
  onClose,
  onSaved,
}: {
  action: BookAction;
  books: FinanceBooksDto;
  report: FinanceReportDto;
  month: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [selectedPayments, setSelectedPayments] = useState<string[]>([]);
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [transferFrom, setTransferFrom] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferAmount, setTransferAmount] = useState("");
  const inFlight = useRef(false);
  const accounts = books.accounts.filter((a) => a.active);
  const accountOptions = accounts.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name} · {formatMoney(a.balanceMinor)}
    </option>
  ));
  const obligation = books.obligations.find((o) => o.id === action.id);
  const [paymentAmount, setPaymentAmount] = useState(() =>
    obligation ? moneyInputValue(obligation.outstandingMinor) : "",
  );
  const settlement = books.settlements.find((s) => s.id === action.id);
  const paymentIdsInUse = new Set(
    books.settlements.flatMap((s) => s.paymentIds),
  );
  const available = books.sources.posPayments.filter(
    (p) =>
      p.status === "captured" &&
      !p.alreadySettled &&
      !paymentIdsInUse.has(p.id),
  );
  const selected = available.filter((p) => selectedPayments.includes(p.id));
  const gross = selected.reduce((total, p) => total + p.amountMinor, 0);
  const purchases = books.sources.purchases.filter(
    (p) => p.status === "confirmed" && !p.alreadyLinked,
  );
  const [entityId] = useState(() => crypto.randomUUID());

  function entry(form: FormData): FinanceEntryInput {
    const common = {
      idempotencyKey: key,
      authorizerPin: value(form, "pin"),
      date: value(form, "date"),
      reason: value(form, "reason"),
    };
    const accountId = value(form, "account");
    switch (action.kind) {
      case "account_open":
        return {
          ...common,
          kind: action.kind,
          account: {
            id: entityId,
            name: value(form, "name"),
            kind: value(form, "kind") as FinanceAccountKind,
            openingBalanceMinor: money(form, "amount"),
            active: true,
          },
        };
      case "transfer":
        return {
          ...common,
          kind: action.kind,
          fromAccountId: accountId,
          toAccountId: value(form, "dest"),
          amountMinor: money(form, "amount"),
        };
      case "obligation": {
        const p = purchases.find((p) => p.id === value(form, "purchase"));
        if (!p) throw new Error("Elegí una compra disponible.");
        return {
          ...common,
          kind: action.kind,
          obligation: {
            id: entityId,
            supplierId: p.supplierId,
            supplierName: p.supplierName,
            description: common.reason,
            documentNumber: p.documentNumber,
            purchaseRef: { type: "purchase", id: p.id },
            incurredAt: p.occurredAt,
            dueAt: value(form, "due"),
            amountMinor: p.totalMinor,
          },
        };
      }
      case "obligation_payment":
        if (!obligation)
          throw new Error("Actualizá la obligación del proveedor.");
        return {
          ...common,
          kind: action.kind,
          obligationId: obligation.id,
          accountId,
          amountMinor: money(form, "amount"),
        };
      case "settlement_expected": {
        if (!selected.length)
          throw new Error("Seleccioná los cobros del lote.");
        const commissionMinor = money(form, "deductions");
        const withheldMinor = money(form, "withheld");
        const deductionsMinor = commissionMinor + withheldMinor;
        return {
          ...common,
          kind: action.kind,
          settlement: {
            id: entityId,
            sourceRef: { type: "settlement_batch", id: entityId },
            paymentIds: selected.map((p) => p.id),
            accountId,
            occurredAt: common.date,
            grossMinor: gross,
            commissionMinor,
            withheldMinor,
            deductionsMinor,
            expectedNetMinor: gross - deductionsMinor,
          },
        };
      }
      case "settlement_credit":
        if (!settlement) throw new Error("Actualizá el lote.");
        return {
          ...common,
          kind: action.kind,
          settlementId: settlement.id,
          accountId: settlement.accountId,
          actualNetMinor: money(form, "amount"),
        };
      case "settlement_reconcile":
        return { ...common, kind: action.kind, settlementId: action.id! };
      case "inventory_count": {
        const product = books.sources.theoreticalInventory.find(p => p.itemId === value(form, "product"));
        if (!product)
          throw new Error("Elegí un producto con control de stock.");
        return {
          ...common,
          kind: action.kind,
          count: {
            id: entityId,
            occurredAt: common.date,
            items: [
              {
                itemId: product.itemId,
                unit: product.unit,
                theoreticalQuantity: product.quantity,
                actualQuantity: quantity(form, "actual"),
                wasteQuantity: quantity(form, "waste"),
              },
            ],
          },
        };
      }
      case "month_close":
        return { ...common, kind: action.kind, month: value(form, "month") };
      case "adjustment": {
        const id = value(form, "target");
        const payment = books.sources.posPayments.find(
          (p) => "payment-" + p.id === id,
        );
        const purchase = books.sources.purchases.find(
          (p) => "purchase-" + p.id === id,
        );
        const expense = report.expenses.find((e) => "expense-" + e.id === id);
        if (!payment && !purchase && !expense)
          throw new Error("Elegí el comprobante que origina el ajuste.");
        return {
          ...common,
          kind: action.kind,
          accountId: accountId || undefined,
          amountMinor:
            money(form, "amount") * (value(form, "sign") === "minus" ? -1 : 1),
          targetRef: expense
            ? { type: "expense", id: expense.id }
            : payment
              ? { type: "pos_payment", id: payment.id }
              : { type: "purchase", id: purchase!.id },
        };
      }
      case "reverse":
        return { ...common, kind: action.kind, targetEventId: action.id! };
      case "cash_category": {
        const expense = report.expenses.find(
          (e) => e.id === value(form, "movement"),
        );
        if (!expense) throw new Error("Elegí el egreso original.");
        return {
          ...common,
          kind: action.kind,
          movementId: expense.id.slice(5),
          expectedCategory: expense.category,
          category: value(form, "category"),
        };
      }
      case "recurring_rate": {
        const rule = report.recurring.find(
          (r) => r.id === value(form, "rule") && r.active,
        );
        if (!rule) throw new Error("Elegí una regla activa.");
        return {
          ...common,
          kind: action.kind,
          recurringId: rule.id,
          startMonth: value(form, "startMonth"),
          amountMinor: money(form, "amount"),
          expectedAmountMinor: rule.amountMinor,
        };
      }
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    const form = new FormData(e.currentTarget);
    inFlight.current = true;
    setSaving(true);
    setError("");
    try {
      await window.gastronomy.postFinanceEntry(entry(form));
      onSaved();
    } catch (cause) {
      setError(humanError(cause));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  const formProps = {
    title: bookActionLabels[action.kind], onClose, saving, error,
    onSubmit: submit, onChange: () => setKey(crypto.randomUUID()),
  };
  if (action.kind === "account_open") {
    return <TreasuryEntryForm {...formProps} kind={action.kind} />;
  }
  if (action.kind === "settlement_expected") {
    return <TreasuryEntryForm {...formProps} kind={action.kind}
      accounts={accounts} accountOptions={accountOptions} available={available} selected={selected} gross={gross}
      togglePayment={(id, checked) => setSelectedPayments(previous =>
        checked ? [...previous, id] : previous.filter(item => item !== id)
      )} />;
  }
  if (action.kind === "settlement_credit") {
    return <TreasuryEntryForm {...formProps} kind={action.kind} settlement={settlement}
      accountName={books.accounts.find(a => a.id === settlement?.accountId)?.name} />;
  }
  if (action.kind === "obligation") {
    return <LinkPurchaseForm {...formProps} purchases={purchases} initialId={action.id} />;
  }
  if (action.kind === "cash_category") {
    return <CashCategoryForm {...formProps} expenses={report.expenses} />;
  }
  if (action.kind === "recurring_rate") {
    return <RecurringRateForm {...formProps} recurring={report.recurring} />;
  }
  const modern = action.kind === "transfer" || action.kind === "obligation_payment" || action.kind === "settlement_reconcile";
  if (modern) {
    const fromAccount = accounts.find((a) => a.id === transferFrom);
    const toAccount = accounts.find((a) => a.id === transferTo);
    const paymentMinor = parsePriceInput(paymentAmount);
    const transferMinor = parsePriceInput(transferAmount);
    const safeOutstanding = obligation?.outstandingMinor;
    const remaining = paymentMinor != null && paymentMinor > 0 && safeOutstanding != null && paymentMinor <= safeOutstanding
      ? safeOutstanding - paymentMinor
      : undefined;
    const settlementExtract = settlement?.actualNetMinor;
    const settlementDifference = settlement?.differenceMinor;
    const facts = action.kind === "transfer"
      ? [
          { label: "Origen", value: fromAccount?.name || "Sin seleccionar" },
          { label: "Destino", value: toAccount?.name || "Sin seleccionar" },
          { label: "Importe", value: transferMinor != null ? formatMoney(transferMinor) : "Sin importe" },
        ]
      : action.kind === "obligation_payment"
        ? [
            { label: "Saldo actual", value: safeOutstanding != null ? formatMoney(safeOutstanding) : "No disponible" },
            { label: "Importe a pagar", value: paymentMinor != null ? formatMoney(paymentMinor) : "Sin importe" },
            { label: "Saldo si se confirma", value: remaining != null ? formatMoney(remaining) : "No disponible" },
          ]
        : [
            { label: "Extracto", value: settlementExtract != null ? formatMoney(settlementExtract) : "Sin extracto" },
            { label: "Diferencia", value: settlementDifference != null ? formatMoney(settlementDifference) : "No disponible" },
          ];
    return (
      <FinanceReviewForm {...formProps}
        badge={action.kind === "transfer" ? "Transferencia" : action.kind === "obligation_payment" ? "Pago a proveedor" : "Conciliación"}
        crumb={action.kind === "transfer" ? "Origen y destino" : action.kind === "obligation_payment" ? "Deuda y cuenta de origen" : "Extracto y diferencia"}
        id={action.kind === "transfer" ? "fin-transferir" : action.kind === "obligation_payment" ? "fin-pago-proveedor" : "fin-acreditar-lote"}
        facts={facts}>
        {action.kind === "transfer" ? (
          <>
            <Field label="Cuenta de origen"><Select name="account" required value={transferFrom} onChange={(e) => setTransferFrom(e.target.value)}><option value="">Elegir…</option>{accountOptions}</Select></Field>
            <Field label="Cuenta de destino"><Select name="dest" required value={transferTo} onChange={(e) => setTransferTo(e.target.value)}><option value="">Elegir…</option>{accountOptions}</Select></Field>
            <Field label="Importe a transferir"><Input name="amount" required inputMode="decimal" placeholder="0,00" value={transferAmount} onChange={(e) => setTransferAmount(e.target.value)} /></Field>
          </>
        ) : action.kind === "obligation_payment" && obligation ? (
          <>
            <p className="or-span">{obligation.supplierName} · Saldo {formatMoney(obligation.outstandingMinor)}</p>
            <Choice label="Cuenta de origen" name="account">{accountOptions}</Choice>
            <Field label="Importe a pagar"><Input name="amount" required inputMode="decimal" placeholder="0,00" value={paymentAmount} onChange={(e) => setPaymentAmount(e.target.value)} /></Field>
          </>
        ) : action.kind === "obligation_payment" ? (
          <p>La deuda seleccionada ya no está disponible.</p>
        ) : (
          <p className="or-span">
            Extracto {settlementExtract != null ? formatMoney(settlementExtract) : "Sin dato"} · Diferencia {settlementDifference != null ? formatMoney(settlementDifference) : "Sin dato"}
          </p>
        )}
      </FinanceReviewForm>
    );
  }
  switch (action.kind) {
    case "inventory_count":
      return <InventoryCountForm {...formProps} inventory={books.sources.theoreticalInventory} />;
    case "month_close":
      return <MonthCloseForm {...formProps} initialMonth={month} closures={books.monthlyClosures} report={report} />;
    case "adjustment":
      return <AdjustmentForm {...formProps} books={books} report={report} />;
    case "reverse":
      return <ReverseForm {...formProps} books={books} eventId={action.id} />;
  }
}
