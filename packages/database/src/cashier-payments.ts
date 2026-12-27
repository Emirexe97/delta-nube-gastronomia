import type Database from "better-sqlite3-multiple-ciphers";

type Payload = Record<string, unknown>;
type Refundable = {
  orderId: string; number: number; version: number; tableNumber: number | null;
  customerName: string | null; method: string; paymentId: string; refundableMinor: number;
};

/** Amounts entered per method are net. Only the POS can add cash change. */
export function cashierTender(input: Payload, balance: number, methods: { code: string; name: string }[]) {
  const mixed = "parts" in input;
  const parts = mixed ? input.parts : [{ methodCode: input.methodCode, amountMinor: balance }];
  if (!Array.isArray(parts) || (mixed && ("methodCode" in input || parts.length < 2 || parts.length > 8)))
    throw new Error("Revisá los medios del cobro mixto del pedido.");
  const used = new Set<string>();
  const labels: string[] = [];
  let remaining = balance;
  let changeMinor = 0;
  const payments = parts.map((raw: unknown) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw) ||
        Object.keys(raw).some(k => k !== "methodCode" && k !== "amountMinor"))
      throw new Error("Revisá los datos de cobro del pedido.");
    const { methodCode, amountMinor } = raw as Payload;
    const method = methods.find(m => m.code === methodCode);
    if (!method || used.has(method.code))
      throw new Error("El medio de pago está repetido o no está habilitado para este pedido.");
    if (typeof amountMinor !== "number" || !Number.isSafeInteger(amountMinor) ||
        amountMinor <= 0 || amountMinor > remaining)
      throw new Error("Revisá los importes del pedido. Deben sumar el saldo exacto.");
    remaining -= amountMinor;
    used.add(method.code);
    labels.push(method.name);
    if (method.code !== "CASH") return { methodCode: method.code, amountMinor };
    const received = input.receivedMinor === undefined ? amountMinor : input.receivedMinor;
    if (typeof received !== "number" || !Number.isSafeInteger(received) || received < amountMinor)
      throw new Error("Revisá el efectivo recibido para el pedido.");
    changeMinor = received - amountMinor;
    return { methodCode: method.code, amountMinor: received, receivedMinor: received };
  });
  if (remaining !== 0 || !Number.isSafeInteger(balance + changeMinor) ||
      (input.receivedMinor !== undefined && !used.has("CASH")))
    throw new Error("Revisá los importes y el efectivo del pedido.");
  return { payments, changeMinor, method: labels.join(" + ") };
}

// Use exactly the same scope for the list and the final check inside the
// command transaction. Legacy gross payments with unallocated change are
// deliberately left to the desk instead of guessing a net refundable amount.
export function cashierRefunds(db: InstanceType<typeof Database>, shift: string, offset: number, paymentId?: string) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Página de pedidos inválida.");
  const rows = db.prepare(`
    SELECT p.order_id AS orderId, COALESCE(o.shift_number,o.number) AS number,
      o.version, t.number AS tableNumber, o.customer_name_snapshot AS customerName,
      m.name AS method, p.id AS paymentId,
      p.amount_minor - p.change_given_minor - COALESCE((
        SELECT SUM(r.amount_minor) FROM payment_refunds r WHERE r.payment_id=p.id
      ),0) AS refundableMinor
    FROM payments p JOIN payment_methods m ON m.id=p.payment_method_id
    JOIN orders o ON o.id=p.order_id LEFT JOIN restaurant_tables t ON t.id=o.table_id
    WHERE p.cash_session_id=? AND o.cash_session_created_id=? AND p.voided_at IS NULL
      AND o.lifecycle_status='CONFIRMED' AND o.operational_status<>'CANCELLED'
      AND COALESCE(o.collected_by_driver,0)=0 AND p.table_split_json IS NULL
      AND m.code NOT IN ('ACCOUNT','MP_QR') AND refundableMinor>0
      AND NOT EXISTS (SELECT 1 FROM delivery_ledger d WHERE d.order_id=o.id AND d.status='SETTLED')
      AND NOT EXISTS (SELECT 1 FROM mp_qr_intents q WHERE q.order_id=o.id AND q.state IN ('CREATING','PENDING'))
      AND o.paid_minor >= (SELECT SUM(a.amount_minor-a.change_given_minor)
        FROM payments a WHERE a.order_id=o.id AND a.voided_at IS NULL)
        - COALESCE((SELECT SUM(b.amount_minor) FROM payment_refunds b WHERE b.order_id=o.id),0)
      ${paymentId ? "AND p.id=?" : ""}
    ORDER BY p.created_at DESC,p.rowid DESC LIMIT 41 OFFSET ?
  `).all(shift, shift, ...(paymentId ? [paymentId] : []), offset) as Refundable[];
  return { payments: rows.slice(0, 40), nextOffset: rows.length > 40 ? offset + 40 : null };
}

export function cashierRefundRequest(db: InstanceType<typeof Database>, shift: string, input: Payload) {
  const allowed = ["requestId", "action", "orderId", "paymentId", "amountMinor", "reason",
    "expectedVersion", "expectedRefundableMinor", "authorizerPin"];
  const { paymentId, orderId, amountMinor, reason } = input;
  if (Object.keys(input).some(k => !allowed.includes(k)) ||
      typeof paymentId !== "string" || !paymentId || paymentId.length > 128 ||
      typeof orderId !== "string" || !orderId || orderId.length > 128 ||
      typeof amountMinor !== "number" || !Number.isSafeInteger(amountMinor) || amountMinor < 1 ||
      typeof reason !== "string" || reason.trim().length < 3 || reason.length > 250)
    throw new Error("Revisá el pago, el importe y el motivo de devolución del pedido.");
  const payment = cashierRefunds(db, shift, 0, paymentId).payments[0];
  if (!payment || payment.orderId !== orderId || payment.version !== input.expectedVersion ||
      payment.refundableMinor !== input.expectedRefundableMinor || amountMinor > payment.refundableMinor)
    throw new Error("El pago del pedido cambió o no admite esa devolución. Actualizá la lista.");
  return { payment, amountMinor, reason: reason.trim() };
}
