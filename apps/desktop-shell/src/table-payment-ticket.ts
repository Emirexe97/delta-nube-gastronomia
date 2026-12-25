import type { OrderDto } from "@gastronomy/contracts";
import { formatMoney } from "@gastronomy/domain";

/** The payment snapshot, never the current table contents, is the individual receipt. */
export function individualReceipt(order: OrderDto, escape: (value: unknown) => string) {
  const payment = order.payments.find(p => p.id === order.receiptPaymentId);
  if (!payment?.split) throw new Error("No se encontró el comprobante individual.");
  const split = payment.split;
  const detail = split.mode === "ITEMS"
    ? split.items!.map(item => `<div class="row item"><span>${(item.quarters / 4).toLocaleString("es-AR")} × ${escape(item.name)}</span><strong>${escape(formatMoney(item.amountMinor))}</strong></div>`).join("")
    : split.mode === "EQUAL" ? `1 de ${split.parts} partes del saldo` : "Importe a cuenta";
  return `<h2 class="center">COMPROBANTE INDIVIDUAL${payment.refundedMinor ? " · ANULADO" : ""}</h2>
    <p class="center">Mesa ${order.tableNumber} · Pedido #${order.number} · ${escape(payment.id.slice(0, 8))}</p>
    <p class="center">${escape(new Date(payment.createdAt).toLocaleString("es-AR"))} · ${escape(payment.operatorName || "Caja")}</p>
    <section class="payments">${detail}</section>
    <section class="totals"><div class="row total"><span>${escape(payment.methodName)}</span><span>${escape(formatMoney(payment.amountMinor))}</span></div>
    <div class="row"><span>Saldo al cobrar</span><strong>${escape(formatMoney(split.balanceAfterMinor))}</strong></div></section>
    <p class="center">No válido como factura</p>`;
}

export function tableBalanceRows(order: OrderDto) {
  if (order.type !== "DINE_IN" || !order.paidMinor) return "";
  return `<div class="row"><span>Ya abonado</span><strong>${formatMoney(order.paidMinor)}</strong></div>
    <div class="row total"><span>SALDO PENDIENTE</span><strong>${formatMoney(Math.max(0, order.totalMinor - order.paidMinor))}</strong></div>`;
}
