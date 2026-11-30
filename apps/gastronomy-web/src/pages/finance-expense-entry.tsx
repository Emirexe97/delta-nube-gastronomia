import { useId, useState } from "react";
import type { FinanceBooksDto, FinanceReportDto } from "@gastronomy/contracts";
import { Field, Input, Select } from "@gastronomy/ui";
import { formatMoney, localDateValue, parsePriceInput } from "../lib";
import { FinanceReviewForm, type FinanceEntryFormProps } from "./finance-reviewed-entry";

const displayDate = (iso: string) => iso.split("-").reverse().join("/");

export function LinkPurchaseForm({
  purchases, initialId, ...form
}: FinanceEntryFormProps & {
  purchases: FinanceBooksDto["sources"]["purchases"]; initialId?: string;
}) {
  const [id, setId] = useState(initialId ?? "");
  const [due, setDue] = useState(localDateValue);
  const purchase = purchases.find(p => p.id === id);

  return <FinanceReviewForm {...form} id="fin-vincular-compra" badge="Deuda a proveedor" crumb="Gastos y vencimientos" width={840}
    facts={[
      { label: "Proveedor", value: purchase?.supplierName ?? "Sin seleccionar" },
      { label: "Comprobante", value: purchase ? purchase.documentNumber || "Sin número" : "Sin seleccionar" },
      { label: "Importe de la deuda", value: purchase ? formatMoney(purchase.totalMinor) : "No disponible" },
      { label: "Vencimiento", value: due ? displayDate(due) : "Sin fecha" },
    ]}>
    <div className="or-span">
      <Field label="Compra recibida">
        <Select name="purchase" value={id} onChange={e => setId(e.target.value)} required>
          <option value="">Elegir…</option>
          {purchases.map(p => <option key={p.id} value={p.id}>
            {p.supplierName} · {p.documentNumber || displayDate(p.occurredAt.slice(0, 10))} · {formatMoney(p.totalMinor)}
          </option>)}
        </Select>
      </Field>
    </div>
    <Field label="Vencimiento del proveedor">
      <Input name="due" type="date" value={due} onChange={e => setDue(e.target.value)} required />
    </Field>
  </FinanceReviewForm>;
}

export function CashCategoryForm({ expenses, ...form }: FinanceEntryFormProps & Pick<FinanceReportDto, "expenses">) {
  const [id, setId] = useState("");
  const [category, setCategory] = useState("");
  const suggestionsId = useId();
  const movements = expenses.filter(e => e.id.startsWith("cash-"));
  const movement = movements.find(e => e.id === id);
  const categories = [...new Set(expenses.map(e => e.category))].filter(c => c && c !== "Caja sin clasificar");

  return <FinanceReviewForm {...form} id="fin-clasificar-egreso" badge="Clasificación" crumb="Gastos y vencimientos" width={840}
    facts={[
      { label: "Egreso original", value: movement?.title ?? "Sin seleccionar" },
      { label: "Importe del egreso", value: movement ? formatMoney(movement.amountMinor) : "No disponible" },
      { label: "Categoría actual", value: movement?.category ?? "Sin seleccionar" },
      { label: "Nueva categoría", value: category.trim() || "Sin indicar" },
    ]}>
    <div className="or-span">
      <Field label="Egreso de caja">
        <Select name="movement" value={id} onChange={e => setId(e.target.value)} required>
          <option value="">Elegir…</option>
          {movements.map(e => <option key={e.id} value={e.id}>
            {displayDate(e.incurredOn)} · {e.title} · {formatMoney(e.amountMinor)} · {e.category}
          </option>)}
        </Select>
      </Field>
    </div>
    <Field label="Categoría del egreso">
      <Input name="category" required maxLength={100} list={suggestionsId}
        value={category} onChange={e => setCategory(e.target.value)} placeholder="Elegí o escribí una categoría" />
      <datalist id={suggestionsId}>{categories.map(c => <option key={c} value={c} />)}</datalist>
    </Field>
  </FinanceReviewForm>;
}

export function RecurringRateForm({ recurring, ...form }: FinanceEntryFormProps & Pick<FinanceReportDto, "recurring">) {
  const [id, setId] = useState("");
  const [month, setMonth] = useState("");
  const [amount, setAmount] = useState("");
  const rules = recurring.filter(r => r.active);
  const rule = rules.find(r => r.id === id);
  const parsed = parsePriceInput(amount);

  return <FinanceReviewForm {...form} id="fin-cambiar-importe-mensual" badge="Cambio de importe" crumb="Gastos y vencimientos" width={840}
    facts={[
      { label: "Regla seleccionada", value: rule?.title ?? "Sin seleccionar" },
      { label: "Importe actual", value: rule ? formatMoney(rule.amountMinor) : "No disponible" },
      { label: "Nuevo importe", value: parsed != null ? formatMoney(parsed) : "No disponible" },
      { label: "Vigencia desde", value: month ? displayDate(month) : "Sin seleccionar" },
    ]}>
    <div className="or-span">
      <Field label="Gasto recurrente">
        <Select name="rule" value={id} onChange={e => setId(e.target.value)} required>
          <option value="">Elegir…</option>
          {rules.map(r => <option key={r.id} value={r.id}>{r.title} · {formatMoney(r.amountMinor)}</option>)}
        </Select>
      </Field>
    </div>
    <Field label="Aplicar desde el mes">
      <Input name="startMonth" type="month" value={month} onChange={e => setMonth(e.target.value)} required />
    </Field>
    <Field label="Nuevo importe mensual">
      <Input name="amount" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)}
        placeholder="0,00" required />
    </Field>
  </FinanceReviewForm>;
}
