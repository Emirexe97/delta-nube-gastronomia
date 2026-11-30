import { useState, type ComponentProps, type FormEventHandler, type ReactNode } from "react";
import type { FinanceBooksDto } from "@gastronomy/contracts";
import { Button, Field, Input, Select } from "@gastronomy/ui";
import { OperationDialog, OperationFooter } from "../components/operation-dialog";
import { OperationReview } from "../components/operation-review";
import { formatMoney, localDateValue, moneyInputValue, parsePriceInput } from "../lib";

type Review = ComponentProps<typeof OperationReview>;
export type FinanceEntryFormProps = {
  title: string;
  saving: boolean;
  error: string;
  onClose: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onChange: () => void;
};

/** A single real form owns the date, authorization and footer of every reviewed book entry. */
export function FinanceReviewForm({
  title, badge, crumb, width, dateLabel = "Fecha del movimiento", fixedDate, submitDisabled, id, facts, children,
  saving, error, onClose, onSubmit, onChange,
}: FinanceEntryFormProps & Pick<Review, "id" | "facts" | "children"> & {
  badge: string; crumb: string; width?: number; dateLabel?: string; fixedDate?: string; submitDisabled?: boolean;
}) {
  return (
    <OperationDialog open title={title} area="Finanzas" crumb={crumb} headingBadge={badge}
      width={width} onClose={onClose} closeDisabled={saving}>
      <form className="grid gap-3" onSubmit={onSubmit} onChange={onChange}>
        <fieldset disabled={saving} className="contents">
          <OperationReview id={id} facts={facts} authorization={<>
            <Field label="Concepto o motivo"><Input name="reason" required maxLength={250} /></Field>
            <Field label="PIN de autorización financiera">
              <Input name="pin" type="password" required pattern="[0-9]{4,8}" inputMode="numeric" maxLength={8} autoComplete="off" />
            </Field>
          </>}>
            <div className="or-form-grid">
              {children}
              <Field label={dateLabel}>
                {fixedDate !== undefined
                  ? <Input name="date" type="date" required readOnly value={fixedDate} />
                  : <Input name="date" type="date" required defaultValue={localDateValue()} />}
              </Field>
            </div>
          </OperationReview>
        </fieldset>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <OperationFooter>
          <Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={saving || submitDisabled}>{saving ? "Guardando…" : "Confirmar registro"}</Button>
        </OperationFooter>
      </form>
    </OperationDialog>
  );
}

const accountTypes = { bank: "Banco", wallet: "Billetera", cash: "Caja mayor" } as const;
const displayAmount = (amount: number | null | undefined) =>
  amount != null && Number.isSafeInteger(amount) ? formatMoney(amount) : "No disponible";

function AmountField({ label, name, value, onChange }: {
  label: string; name: string; value: string; onChange: (value: string) => void;
}) {
  return <Field label={label}>
    <Input name={name} required inputMode="decimal" placeholder="0,00" value={value} onChange={e => onChange(e.target.value)} />
  </Field>;
}

type BatchPayment = FinanceBooksDto["sources"]["posPayments"][number];
type Settlement = FinanceBooksDto["settlements"][number];
type TreasuryProps = FinanceEntryFormProps & (
  | { kind: "account_open" }
  | { kind: "settlement_expected"; accounts: FinanceBooksDto["accounts"]; accountOptions: ReactNode;
      available: BatchPayment[]; selected: BatchPayment[]; gross: number; togglePayment: (id: string, checked: boolean) => void }
  | { kind: "settlement_credit"; settlement: Settlement | undefined; accountName: string | undefined }
);

export function TreasuryEntryForm(props: TreasuryProps) {
  switch (props.kind) {
    case "account_open": return <OpenAccountForm {...props} />;
    case "settlement_expected": return <BatchForm {...props} />;
    case "settlement_credit": return <CreditForm {...props} />;
  }
}

function OpenAccountForm({ kind: _kind, ...form }: Extract<TreasuryProps, {kind: "account_open"}>) {
  const [type, setType] = useState<keyof typeof accountTypes | "">("bank");
  const [balance, setBalance] = useState("0");
  return <FinanceReviewForm {...form} id="fin-crear-cuenta" badge="Alta de cuenta" crumb="Registro financiero"
    facts={[
      { label: "Tipo de cuenta", value: type ? accountTypes[type] : "Sin seleccionar" },
      { label: "Saldo inicial", value: displayAmount(parsePriceInput(balance)) },
    ]}>
    <Field label="Nombre de la cuenta"><Input name="name" required maxLength={100} placeholder="Banco, billetera o caja mayor" /></Field>
    <Field label="Tipo de cuenta">
      <Select name="kind" required value={type} onChange={e => setType(e.target.value as typeof type)}>
        <option value="">Elegir…</option>
        {Object.entries(accountTypes).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
      </Select>
    </Field>
    <AmountField label="Saldo inicial" name="amount" value={balance} onChange={setBalance} />
  </FinanceReviewForm>;
}

function BatchForm({ kind: _kind, accounts, accountOptions, available, selected, gross, togglePayment, ...form }:
  Extract<TreasuryProps, {kind: "settlement_expected"}>) {
  const [accountId, setAccountId] = useState("");
  const [search, setSearch] = useState("");
  const [fees, setFees] = useState("0");
  const [withheld, setWithheld] = useState("0");
  const commission = parsePriceInput(fees);
  const retention = parsePriceInput(withheld);
  const deductions = commission != null && retention != null ? commission + retention : null;
  const excessive = selected.length > 0 && deductions != null && deductions > gross;
  const net = selected.length && deductions != null && !excessive ? gross - deductions : null;
  const term = search.trim().toLowerCase();
  const matches = available.filter(p => [p.method, p.orderNumber ?? p.orderId, p.occurredAt].join(" ").toLowerCase().includes(term));
  const selectedIds = new Set(selected.map(p => p.id));
  return <FinanceReviewForm {...form} id="fin-crear-lote" badge="Lote previsto" crumb="Acreditaciones" width={900}
    dateLabel="Fecha prevista de acreditación" facts={[
      {label: "Cuenta de destino", value: accounts.find(a => a.id === accountId)?.name ?? "Sin seleccionar"},
      {label: "Pagos seleccionados", value: selected.length},
      {label: "Bruto seleccionado", value: displayAmount(gross)},
      {label: "Comisiones", value: displayAmount(commission)},
      {label: "Retenciones", value: displayAmount(retention)},
      {label: "Neto previsto", value: displayAmount(net)},
    ]}>
    <Field label="Cuenta de acreditación">
      <Select name="account" required value={accountId} onChange={e => setAccountId(e.target.value)}>
        <option value="">Elegir…</option>{accountOptions}
      </Select>
    </Field>
    <Field label="Buscar cobros digitales"><Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Medio, pedido o fecha" /></Field>
    <fieldset className="or-span min-w-0 rounded border bg-slate-50 p-2">
      <legend className="px-1 text-xs font-semibold text-slate-700">Cobros digitales disponibles</legend>
      <div className="max-h-44 space-y-1 overflow-y-auto">
        {matches.map(p => <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-white">
          <input type="checkbox" checked={selectedIds.has(p.id)} onChange={e => togglePayment(p.id, e.target.checked)} />
          <span className="min-w-0 break-words">{p.method} · Pedido #{p.orderNumber ?? p.orderId} · {p.occurredAt.slice(0, 10)} · {formatMoney(p.amountMinor)}</span>
        </label>)}
        {!matches.length && <p className="px-2 py-1 text-sm text-slate-600">{available.length ? "Ningún cobro coincide con la búsqueda." : "Sin cobros digitales disponibles para armar un lote."}</p>}
      </div>
    </fieldset>
    <AmountField label="Comisiones del lote" name="deductions" value={fees} onChange={setFees} />
    <AmountField label="Retenciones recuperables" name="withheld" value={withheld} onChange={setWithheld} />
    {excessive && <p className="or-span text-sm text-rose-700">Las comisiones y retenciones superan el bruto seleccionado.</p>}
  </FinanceReviewForm>;
}

function CreditForm({ kind: _kind, settlement, accountName, ...form }: Extract<TreasuryProps, {kind: "settlement_credit"}>) {
  const [amount, setAmount] = useState(() => settlement ? moneyInputValue(settlement.expectedNetMinor) : "");
  const actual = parsePriceInput(amount);
  const difference = actual != null && settlement ? actual - settlement.expectedNetMinor : null;
  return <FinanceReviewForm {...form} id="fin-registrar-acreditacion" badge="Extracto" crumb="Acreditaciones"
    facts={[
      {label: "Cuenta de destino", value: accountName ?? "No disponible"},
      {label: "Neto previsto", value: displayAmount(settlement?.expectedNetMinor)},
      {label: "Neto acreditado", value: displayAmount(actual)},
      {label: "Diferencia", value: displayAmount(difference)},
    ]}>
    {settlement
      ? <AmountField label="Importe acreditado según extracto" name="amount" value={amount} onChange={setAmount} />
      : <p className="or-span" role="alert">El lote ya no está disponible. Cerrá esta ventana y actualizá Finanzas.</p>}
  </FinanceReviewForm>;
}
