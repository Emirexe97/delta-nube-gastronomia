import type Database from "better-sqlite3-multiple-ciphers";
import type { OrderDto, ShiftOrderContext } from "@gastronomy/contracts";
type Db = InstanceType<typeof Database>;
type Row = Record<string, unknown>;
export type NamesByShift = ReadonlyMap<string, ReadonlyMap<string, string>>;

// A refund or a collection in another shift may have a different cashier.
// Resolve participants against that event's own closure, never the selected one.
export function namesByShift(db: Db, orderId: string): NamesByShift {
  const rows = db
    .prepare(
      `SELECT cash_session_id, json_extract(order_json,'$.auditNames') names
    FROM shift_order_closures WHERE order_id=?`,
    )
    .all(orderId) as Row[];
  const result = new Map<string, Map<string, string>>();
  for (const row of rows) {
    if (row.names != null)
      result.set(
        String(row.cash_session_id),
        new Map(JSON.parse(String(row.names))),
      );
  }
  return result;
}

// Kept inside the existing immutable JSON. Old installations read the order
// normally and old closures are never supplemented with today's balances.
export type SavedOrder = OrderDto & {
  auditContext?: ShiftOrderContext;
  auditNames?: [string, string][];
};

export function orderContexts(db: Db, ids: string[]) {
  const result = new Map<string, ShiftOrderContext>();
  if (!ids.length) return result;
  const rows = db
    .prepare(
      `SELECT o.id, s.name sector, dl.direction, dl.status,
      dl.amount_due_minor, dl.settled_amount_minor, dl.settled_at,
      c.amount_minor charged, c.adjustment_minor,
      (SELECT SUM(a.amount_minor) FROM customer_account_allocations a WHERE a.order_id=o.id) allocated
    FROM orders o LEFT JOIN restaurant_tables t ON o.table_id=t.id
    LEFT JOIN table_sectors s ON s.id=t.sector_id
    LEFT JOIN delivery_ledger dl ON dl.order_id=o.id
    LEFT JOIN customer_account_charges c ON c.order_id=o.id
    WHERE o.id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(...ids) as Row[];
  for (const r of rows) {
    result.set(String(r.id), {
      sectorName: r.sector == null ? null : String(r.sector),
      settlement:
        r.status === "SETTLED" || r.status === "PENDING"
          ? {
              status: r.status,
              direction: r.direction as
                "BUSINESS_OWES_DRIVER" | "DRIVER_OWES_BUSINESS",
              amountDueMinor: Number(r.amount_due_minor),
              settledAmountMinor: Number(r.settled_amount_minor),
              settledAt: r.settled_at == null ? null : String(r.settled_at),
            }
          : null,
      account:
        r.charged == null
          ? null
          : {
              chargedMinor: Number(r.charged),
              outstandingMinor: Math.max(
                0,
                Number(r.charged) +
                  Number(r.adjustment_minor) -
                  Number(r.allocated ?? 0),
              ),
            },
    });
  }
  return result;
}

// Only persist the participants of each order; do not copy the staff directory.
// Batch queries use the order indexes and share the existing 100-order limit.
export function participantNames(db: Db, ids: string[]) {
  const names = new Map<string, [string, string][]>();
  const selected = ids.map(() => "(?)").join(",");
  const rows = db
    .prepare(
      `WITH selected(id) AS (VALUES ${selected}),
    participants(id, user_id) AS (
      SELECT o.id, o.driver_user_id FROM selected s JOIN orders o ON o.id=s.id
      UNION SELECT o.id, o.waiter_user_id FROM selected s JOIN orders o ON o.id=s.id
      UNION SELECT e.aggregate_id, e.actor_user_id FROM selected s JOIN domain_events e ON e.aggregate_type='Order' AND e.aggregate_id=s.id
      UNION SELECT e.aggregate_id, CASE WHEN json_valid(e.payload_json) THEN json_extract(e.payload_json,'$.driverUserId') END
        FROM selected s JOIN domain_events e ON e.aggregate_type='Order' AND e.aggregate_id=s.id
      UNION SELECT e.aggregate_id, CASE WHEN json_valid(e.payload_json) THEN json_extract(e.payload_json,'$.previousDriverUserId') END
        FROM selected s JOIN domain_events e ON e.aggregate_type='Order' AND e.aggregate_id=s.id
      UNION SELECT a.entity_id, a.operator_user_id FROM selected s JOIN audit_log a ON a.entity_type='ORDER' AND a.entity_id=s.id
      UNION SELECT a.entity_id, a.authorizer_user_id FROM selected s JOIN audit_log a ON a.entity_type='ORDER' AND a.entity_id=s.id
      UNION SELECT f.order_id, f.authorized_by_user_id FROM selected s JOIN payment_refunds f ON f.order_id=s.id
      UNION SELECT dl.order_id, dl.settled_by_user_id FROM selected s JOIN delivery_ledger dl ON dl.order_id=s.id
      UNION SELECT m.order_id, m.user_id FROM selected s JOIN cash_movements m ON m.order_id=s.id
      UNION SELECT a.order_id, r.created_by_user_id FROM selected s JOIN customer_account_allocations a ON a.order_id=s.id
        JOIN customer_account_receipts r ON r.id=a.receipt_id
    ) SELECT p.id, u.id user_id, u.full_name FROM participants p JOIN users u ON u.id=p.user_id`,
    )
    .all(...ids) as Row[];
  for (const row of rows) {
    const id = String(row.id);
    const entries = names.get(id) ?? [];
    entries.push([String(row.user_id), String(row.full_name)]);
    names.set(id, entries);
  }
  return names;
}

export function legacyOrderContext(
  order: OrderDto,
  settlementStatus: unknown,
): ShiftOrderContext {
  const charged = order.payments
    .filter((p) => p.methodCode === "ACCOUNT")
    .reduce((sum, p) => sum + p.amountMinor - (p.refundedMinor ?? 0), 0);
  return {
    settlement:
      settlementStatus === "PENDING" || settlementStatus === "SETTLED"
        ? { status: settlementStatus }
        : null,
    account:
      charged > 0 ? { chargedMinor: charged, outstandingMinor: null } : null,
  };
}
