import type Database from "better-sqlite3-multiple-ciphers";
import type {
  OwnerExceptionsDto,
  OwnerExceptionsInput,
  OwnerExceptionGroupDto,
} from "@gastronomy/contracts";
type Db = InstanceType<typeof Database>;
type Row = Record<string, unknown>;
const group = (rows: Row[]): OwnerExceptionGroupDto => {
  const items = rows.map((r) => ({
    id: String(r.id),
    orderId: String(r.order_id),
    orderNumber: Number(r.order_number),
    businessDate: String(r.business_date),
    amountMinor: Number(r.amount_minor ?? 0),
    reason: r.reason == null ? null : String(r.reason),
    detail: String(r.detail ?? ""),
  }));
  return {
    count: items.length,
    amountMinor: items.reduce((n, x) => n + x.amountMinor, 0),
    items,
  };
};

/** Reads full commercial-period exception reports. Orders cancelled before payment are not losses. */
export function readOwnerExceptions(
  db: Db,
  input: OwnerExceptionsInput,
): OwnerExceptionsDto {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(input.dateFrom) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(input.dateTo) ||
    input.dateFrom > input.dateTo
  )
    throw new Error("Período inválido.");
  const discounts = db
    .prepare(
      `
    SELECT o.id,o.id order_id,COALESCE(o.shift_number,o.number) order_number,cs.business_date,
      o.discount_minor amount_minor,NULL reason,
      'Descuento de pedido (no incluye descuentos de línea)' detail
    FROM orders o JOIN cash_sessions cs ON cs.id=o.cash_session_created_id
    WHERE cs.business_date BETWEEN @dateFrom AND @dateTo AND o.discount_minor>0
      AND o.lifecycle_status='CONFIRMED' AND o.operational_status<>'CANCELLED'
    ORDER BY cs.business_date,o.id`,
    )
    .all(input) as Row[];
  // Reasons enrich discounts but must never make the period totals unavailable
  // if an old/incomplete audit table cannot be queried.
  const discountReasons = new Map<string, string>();
  try {
    const reasons = db
      .prepare(
        `
      SELECT o.id order_id,(SELECT a.reason FROM audit_log a
        WHERE a.entity_type='ORDER' AND a.entity_id=o.id AND a.action='ORDER_DISCOUNT_APPLIED'
          AND CAST(COALESCE(json_extract(a.after_json,'$.discountMinor'),-1) AS INTEGER)=o.discount_minor
        ORDER BY a.timestamp DESC,a.id DESC LIMIT 1) reason
      FROM orders o JOIN cash_sessions cs ON cs.id=o.cash_session_created_id
      WHERE cs.business_date BETWEEN @dateFrom AND @dateTo AND o.discount_minor>0
        AND o.lifecycle_status='CONFIRMED' AND o.operational_status<>'CANCELLED'`,
      )
      .all(input) as Row[];
    for (const row of reasons)
      if (row.reason != null)
        discountReasons.set(String(row.order_id), String(row.reason));
  } catch {
    /* audit reason is optional; never suppress the underlying discount */
  }
  for (const row of discounts)
    row.reason = discountReasons.get(String(row.order_id)) ?? null;
  const refunds = db
    .prepare(
      `
    SELECT r.id,r.order_id,COALESCE(o.shift_number,o.number) order_number,cs.business_date,
      r.amount_minor,r.reason,'Devolución comercial (no vuelto)' detail
    FROM payment_refunds r JOIN orders o ON o.id=r.order_id
    JOIN cash_sessions cs ON cs.id=r.cash_session_id
    WHERE cs.business_date BETWEEN @dateFrom AND @dateTo
    ORDER BY cs.business_date,r.created_at,r.id`,
    )
    .all(input) as Row[];
  // Only operational order cancellations belong here. Sale reversals stay in
  // the accounting ledger; mixing both records can double-count reopened orders.
  let voids: Row[];
  try {
    voids = db
      .prepare(
        `
      WITH canceled AS (
        SELECT o.id,o.shift_number,o.number,o.cancelled_at,o.total_minor,o.cancellation_reason,
          COALESCE((SELECT a.business_date FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id
            AND a.action='ORDER_CANCELLED' ORDER BY a.timestamp DESC,a.id DESC LIMIT 1),
            (SELECT s.business_date FROM cash_sessions s WHERE s.opened_at<=o.cancelled_at
              AND (s.closed_at IS NULL OR o.cancelled_at<=s.closed_at) ORDER BY s.opened_at DESC LIMIT 1),
            substr(o.cancelled_at,1,10)) business_date,
          (SELECT a.reason FROM audit_log a WHERE a.entity_type='ORDER' AND a.entity_id=o.id
            AND a.action='ORDER_CANCELLED' ORDER BY a.timestamp DESC,a.id DESC LIMIT 1) audit_reason
        FROM orders o WHERE o.cancelled_at IS NOT NULL
      )
      SELECT id id,id order_id,COALESCE(shift_number,number) order_number,business_date,
        total_minor amount_minor,COALESCE(audit_reason,cancellation_reason) reason,
        'Pedido cancelado; importe nominal, no fue un cobro' detail
      FROM canceled WHERE business_date BETWEEN @dateFrom AND @dateTo
      ORDER BY business_date,cancelled_at,id`,
      )
      .all(input) as Row[];
  } catch {
    // Persisted cancellation is authoritative even if audit access fails.
    voids = db
      .prepare(
        `
      WITH canceled AS (
        SELECT o.id,o.shift_number,o.number,o.cancelled_at,o.total_minor,o.cancellation_reason,
          COALESCE((SELECT s.business_date FROM cash_sessions s WHERE s.opened_at<=o.cancelled_at
            AND (s.closed_at IS NULL OR o.cancelled_at<=s.closed_at) ORDER BY s.opened_at DESC LIMIT 1),
            substr(o.cancelled_at,1,10)) business_date
        FROM orders o WHERE o.cancelled_at IS NOT NULL
      )
      SELECT id id,id order_id,COALESCE(shift_number,number) order_number,
        business_date,total_minor amount_minor,cancellation_reason reason,
        'Pedido cancelado; importe nominal, no fue un cobro' detail
      FROM canceled WHERE business_date BETWEEN @dateFrom AND @dateTo
      ORDER BY business_date,cancelled_at,id`,
      )
      .all(input) as Row[];
  }
  return {
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    discounts: group(discounts),
    refunds: group(refunds),
    voids: group(voids),
  };
}
