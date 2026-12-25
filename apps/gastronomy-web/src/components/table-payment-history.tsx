import { useRef, useState } from "react";
import type { OrderDto } from "@gastronomy/contracts";
import { Button, Field, Input } from "@gastronomy/ui";
import { useMutation } from "@tanstack/react-query";
import { useApiMutation } from "../api";
import { formatMoney, formatTime, humanError } from "../lib";
import { OperationDialog } from "./operation-dialog";

export function TablePaymentHistory({ order, canRefund, onRequestRegularRefund, onRefundDialog }: {
  order: OrderDto; canRefund: boolean; onRequestRegularRefund(): void; onRefundDialog(open: boolean): void;
}) {
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);
  const selected = order.payments.find(payment => payment.id === paymentId);
  const refund = useApiMutation((input: Parameters<typeof window.gastronomy.refundPayment>[0]) =>
    window.gastronomy.refundPayment(input), {
      retry: false,
      onSuccess: () => { setPaymentId(null); onRefundDialog(false); setPin(""); setReason(""); setMessage("Pago anulado."); setError(null); },
      onError: value => setError(humanError(value)),
      onSettled: () => { lock.current = false; },
    });
  const print = useMutation({
    retry: false,
    mutationFn: (id: string) => window.gastronomy.printOrder({ orderId: order.id, kind: "CUSTOMER_BILL", paymentId: id }),
    onSuccess: result => { setError(null); setMessage(result.status === "SKIPPED" ? "Impresión cancelada." : "Ticket enviado."); },
    onError: value => { setMessage(null); setError(humanError(value)); },
    onSettled: () => { lock.current = false; },
  });
  if (!order.payments.length) return null;
  return <section aria-label="Historial de pagos" className="table-payment-history">
    <h3>Historial de pagos</h3>
    {canRefund && order.payments.some(payment => !payment.split && payment.refundableMinor > 0) &&
      <Button type="button" variant="secondary" onClick={onRequestRegularRefund}>Devolver pago general</Button>}
    {order.payments.map(payment => <article key={payment.id} className="table-payment-history-row">
      <div>
        <strong>{payment.methodName} · {formatMoney(payment.amountMinor)}</strong>
        <small>{new Date(payment.createdAt).toLocaleDateString("es-AR")} · {formatTime(payment.createdAt)} · {payment.operatorName || "Operador no informado"}</small>
        {payment.split?.voidRequested && payment.refundableMinor > 0 && <small>El mozo solicita anular · Pendiente de autorización en caja con PIN</small>}
        {payment.split?.mode === "EQUAL" && <small>1 de {payment.split.parts} partes del saldo</small>}
        {payment.split?.mode === "AMOUNT" && <small>Importe libre</small>}
        {payment.split && <small>Saldo posterior {formatMoney(payment.split.balanceAfterMinor)}</small>}
        {payment.split?.items?.map(item => <small key={item.itemId}>{item.name} · {item.quarters}/4 unidades · {formatMoney(item.amountMinor)}</small>)}
        {payment.status !== "ACTIVE" && <small>{payment.status === "REFUNDED" ? "Anulado" : "Devuelto parcialmente"}</small>}
      </div>
      {payment.split && payment.refundableMinor > 0 && <div className="table-payment-actions">
        <Button type="button" variant="secondary" disabled={print.isPending || refund.isPending} onClick={() => {
          if (lock.current) return; lock.current = true; setMessage(null); setError(null); print.mutate(payment.id);
        }}>Imprimir ticket</Button>
        {canRefund && payment.refundableMinor > 0 && <Button type="button" variant="secondary" onClick={() => {
          setPaymentId(payment.id); onRefundDialog(true); setReason(""); setPin(""); setError(null); setMessage(null);
        }}>Anular pago</Button>}
      </div>}
    </article>)}
    {message && <p role="status">{message}</p>}
    {error && !paymentId && <p role="alert">{error}</p>}
    <OperationDialog open={Boolean(paymentId)} onClose={() => { setPaymentId(null); onRefundDialog(false); setPin(""); setError(null); }}
      closeDisabled={refund.isPending} area="Salón" crumb="Historial de pagos" title="Anular pago" width={500}
      description="Se devuelve el importe completo disponible de este pago.">
      <form className="table-payment-split" onSubmit={event => {
        event.preventDefault();
        if (!selected || !reason.trim() || pin.length < 4 || lock.current || refund.isPending) return;
        lock.current = true; setError(null);
        refund.mutate({ orderId: order.id, paymentId: selected.id, reason: reason.trim(), authorizerPin: pin, idempotencyKey: crypto.randomUUID() });
      }}>
        {selected && <p>{selected.methodName} · {formatMoney(selected.refundableMinor)}</p>}
        <Field label="Motivo"><Input value={reason} onChange={e => setReason(e.target.value)} required /></Field>
        <Field label="PIN de autorización"><Input type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} required /></Field>
        {error && <p role="alert">{error}</p>}
        <div className="table-payment-actions">
          <Button type="button" variant="secondary" disabled={refund.isPending} onClick={() => { setPaymentId(null); onRefundDialog(false); setPin(""); setError(null); }}>Cancelar</Button>
          <Button type="submit" disabled={!reason.trim() || pin.length < 4 || refund.isPending}>Confirmar anulación</Button>
        </div>
      </form>
    </OperationDialog>
  </section>;
}
