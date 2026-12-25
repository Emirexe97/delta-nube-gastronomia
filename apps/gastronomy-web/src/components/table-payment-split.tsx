import { useMemo, useRef, useState } from "react";
import type { BootstrapDto, OrderDto, TableSplitRequest } from "@gastronomy/contracts";
import { quoteTableSplit, tableSplitView } from "@gastronomy/domain";
import { Button, Field, Input, Select } from "@gastronomy/ui";
import { useOrderDispatchMutation } from "../api";
import { formatMoney, humanError, moneyInputValue, parsePriceInput } from "../lib";
import { OperationDialog } from "./operation-dialog";
import "./table-payment-split.css";

type SplitMode = "ITEMS" | "EQUAL" | "AMOUNT";

function units(q: number) {
  return q ? [Math.floor(q / 4) || "", ["", "¼", "½", "¾"][q % 4]].filter(Boolean).join(" ") : "0";
}

export function TablePaymentSplit({ open, order, data, onClose }: {
  open: boolean; order: OrderDto; data: BootstrapDto; onClose(): void;
}) {
  // Mount the form only while open so a new session never inherits a previous selection.
  return open ? <SplitForm key={order.id} order={order} data={data} onClose={onClose} /> : null;
}

function SplitForm({ order, data, onClose }: { order: OrderDto; data: BootstrapDto; onClose(): void }) {
  const view = tableSplitView(order);
  const methods = data.paymentMethods.filter(method => method.active && method.code !== "MP_QR" && method.code !== "ACCOUNT");
  const [method, setMethod] = useState(methods.find(m => m.code === "CASH")?.code ?? methods[0]?.code ?? "");
  const [mode, setMode] = useState<SplitMode>("ITEMS");
  const [quarters, setQuarters] = useState<Record<string, number>>({});
  const [parts, setParts] = useState("2");
  const [amount, setAmount] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const request = useMemo<TableSplitRequest | null>(() => {
    if (order.version == null) return null;
    const expectedVersion = order.version;
    if (mode === "ITEMS") {
      const items = Object.entries(quarters).filter(([, q]) => q > 0).map(([itemId, q]) => ({ itemId, quarters: q }));
      return items.length ? { mode, expectedVersion, items } : null;
    }
    if (mode === "EQUAL") {
      const count = Number(parts);
      return Number.isInteger(count) && count >= 2 ? { mode, expectedVersion, parts: count } : null;
    }
    const amountMinor = parsePriceInput(amount);
    return amountMinor != null && amountMinor > 0 ? { mode, expectedVersion, amountMinor } : null;
  }, [order.version, mode, quarters, parts, amount]);
  const quote = useMemo(() => {
    if (!request) return null;
    try { return quoteTableSplit(order, request); } catch { return null; }
  }, [order, request]);
  const pay = useOrderDispatchMutation(
    (input: Parameters<typeof window.gastronomy.payOrder>[0]) => window.gastronomy.payOrder(input),
    "payment",
    {
      onSuccess: (saved, input) => {
        setQuarters({}); setAmount(""); setError(null);
        if (input.split?.mode === "EQUAL") {
          if (input.split.parts > 2) setParts(String(input.split.parts - 1));
          else setMode("AMOUNT");
        }
        setFeedback(`Pago registrado · ${formatMoney(input.payments[0]!.amountMinor)} · Saldo ${formatMoney(saved.totalMinor - saved.paidMinor)}`);
      },
      onError: value => { setError(humanError(value)); setFeedback(null); },
      onSettled: () => { lock.current = false; },
    },
  );
  const canSubmit = Boolean(request && quote && quote.amountMinor > 0 && quote.amountMinor <= view.balanceMinor &&
    methods.some(m => m.code === method) && !pay.isPending);
  return <OperationDialog open onClose={onClose} closeDisabled={pay.isPending} area="Salón" crumb="Cobro parcial"
    width={680} title="Dividir cuenta" description={`Mesa ${order.tableNumber ?? ""} · Pedido #${order.number}`}>
    <form className="table-payment-split" onSubmit={event => {
      event.preventDefault();
      if (!canSubmit || !request || !quote || lock.current) return;
      lock.current = true; setError(null); setFeedback(null);
      pay.mutate({ orderId: order.id, idempotencyKey: crypto.randomUUID(), split: request,
        payments: [{ methodCode: method, amountMinor: quote.amountMinor }] });
    }}>
      <div className="table-payment-metrics">
        <span>Total <b>{formatMoney(view.totalMinor)}</b></span>
        <span>Cobrado <b>{formatMoney(view.paidMinor)}</b></span>
        <span>Saldo <b>{formatMoney(view.balanceMinor)}</b></span>
      </div>
      {view.balanceMinor > 0 ? <>
        <div className="table-payment-modes" role="group" aria-label="Modo de división">
          {([["ITEMS", "Por consumo"], ["EQUAL", "Partes iguales"], ["AMOUNT", "Importe libre"]] as const).map(([value, label]) =>
            <Button key={value} type="button" variant={mode === value ? "primary" : "secondary"} aria-pressed={mode === value}
              onClick={() => { setMode(value); setError(null); setFeedback(null); }}>{label}</Button>)}
        </div>
        {mode === "ITEMS" ? <div className="table-payment-items">
          {view.items.map(item => <div key={item.itemId} className="table-payment-item">
            <div><strong>{item.name}</strong><small>{formatMoney(item.totalMinor)} · {item.totalQuarters === item.paidQuarters
              ? "Ya cobrado" : `Pagado: ${units(item.paidQuarters)} de ${units(item.totalQuarters)}`}</small></div>
            <Field label={`Cantidad a cobrar de ${item.name}`}>
              <Select aria-label={`Cantidad a cobrar de ${item.name}`}
                disabled={item.totalQuarters === item.paidQuarters || pay.isPending} value={quarters[item.itemId] ?? 0} onChange={event => setQuarters(current => ({ ...current, [item.itemId]: Number(event.target.value) }))}>
                {Array.from({ length: Math.min(396, Math.max(0, item.totalQuarters - item.paidQuarters)) + 1 }, (_, q) =>
                  <option key={q} value={q}>{units(q)}</option>)}
              </Select>
            </Field>
          </div>)}
        </div> : mode === "EQUAL" ?
          <Field label="Cantidad de partes" hint="Se cobra una parte del saldo pendiente. El siguiente cobro descuenta una parte de la cantidad elegida." hintMode="inline"><Input type="number" min={2} max={99} step={1} value={parts} onChange={e => setParts(e.target.value)} /></Field> :
          <Field label="Importe"><Input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder={moneyInputValue(view.balanceMinor)} /></Field>}
        {request && !quote && <p role="alert">Revisá las cantidades y el saldo. El cobro no puede superar lo pendiente.</p>}
        <Field label="Medio de pago"><Select value={method} onChange={e => setMethod(e.target.value)}>
          {!methods.length && <option value="">Sin medios disponibles</option>}
          {methods.map(m => <option key={m.code} value={m.code}>{m.name}</option>)}
        </Select></Field>
        <div className="table-payment-metrics">
          <span>A cobrar <b>{formatMoney(quote?.amountMinor ?? 0)}</b></span>
          <span>Restante <b>{formatMoney(Math.max(0, view.balanceMinor - (quote?.amountMinor ?? 0)))}</b></span>
        </div>
      </> : <p role="status">Cuenta cobrada sin finalizar.</p>}
      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
      <div className="table-payment-actions">
        <Button type="button" variant="secondary" disabled={pay.isPending} onClick={onClose}>Cerrar</Button>
        <Button type="submit" disabled={!canSubmit}>{pay.isPending ? "Registrando…" : "Registrar pago"}</Button>
      </div>
    </form>
  </OperationDialog>;
}
