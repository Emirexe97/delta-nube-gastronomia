import type Database from "better-sqlite3-multiple-ciphers";
import type { OrderDto, ShiftAuditEvent } from "@gastronomy/contracts";

import type { NamesByShift } from "./shift-audit-context";

type Db = InstanceType<typeof Database>;
type Row = Record<string, unknown>;
const obj = (v: unknown): Row => {
  if (typeof v !== "string") return {};
  try {
    const parsed: unknown = JSON.parse(v);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Row)
      : {};
  } catch {
    return {};
  }
};
const number = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const string = (v: unknown): string | null =>
  typeof v === "string" && v.length ? v : null;

// The legacy audit log has no shift foreign key. Never pick one of two
// overlapping (including touching) intervals.
function shiftAt(
  db: Db,
  time: string,
  explicit: unknown,
): { id: string; number: number } | null {
  if (typeof explicit === "string") {
    const row = db
      .prepare("SELECT id,number FROM cash_sessions WHERE id=?")
      .get(explicit) as { id: string; number: number } | undefined;
    return row ?? null;
  }
  const rows = db
    .prepare(
      "SELECT id,number FROM cash_sessions WHERE opened_at<=? AND (closed_at IS NULL OR closed_at>=?)",
    )
    .all(time, time) as Array<{ id: string; number: number }>;
  return rows.length === 1 ? rows[0]! : null;
}

/** Return the complete timeline, enriching existing events rather than counting the same incident twice. */
export function readAuditEvidence(
  db: Db,
  order: OrderDto,
  events: ShiftAuditEvent[],
  directory?: NamesByShift,
): ShiftAuditEvent[] {
  const result = events.map((e) => ({ ...e }));
  const used = new Set<string>();
  const userNames = new Map<string, string | null>();
  const user = (id: unknown, sessionId: string | null): string | null => {
    const names = sessionId ? directory?.get(sessionId) : undefined;
    if (typeof id !== "string") return null;
    if (names) return names.get(id) ?? null;
    if (!userNames.has(id)) {
      const row = db
        .prepare("SELECT full_name FROM users WHERE id=?")
        .get(id) as { full_name: string } | undefined;
      userNames.set(id, row?.full_name ?? null);
    }
    return userNames.get(id) ?? null;
  };
  const domain = db
    .prepare(
      "SELECT * FROM domain_events WHERE aggregate_type='Order' AND aggregate_id=? ORDER BY occurred_at,rowid",
    )
    .all(order.id) as Row[];
  const payloads = new Map(
    domain.map((d) => [String(d.id), obj(d.payload_json)]),
  );
  let previousDriver: string | null | undefined;
  for (const d of domain) {
    const p = payloads.get(String(d.id))!;
    if (!Object.hasOwn(p, "driverUserId")) continue;
    const next = string(p.driverUserId);
    const previous = Object.hasOwn(p, "previousDriverUserId")
      ? string(p.previousDriverUserId)
      : previousDriver;
    const e = result.find((e) => e.id === d.id);
    if (
      e &&
      previous !== undefined &&
      previous !== next &&
      (previous !== null || previousDriver !== undefined)
    ) {
      e.incident = "driver";
      e.label = "Cambio de repartidor";
      const name = (id: string | null) =>
        id === null
          ? "Sin repartidor"
          : (user(id, e.cashSessionId) ?? "Repartidor no disponible");
      e.detail = name(previous) + " → " + name(next);
    }
    if (next !== null || previousDriver !== undefined) previousDriver = next;
  }
  // Probe the indexed entity key for this order and its related records;
  // never scan the entire audit log or parse unrelated audit payloads.
  const rows = db
    .prepare(
      `WITH entities(entity_type,entity_id) AS (
      SELECT 'ORDER', @id
      UNION ALL SELECT 'PAYMENT',id FROM payments WHERE order_id=@id
      UNION ALL SELECT 'DELIVERY_LEDGER',id FROM delivery_ledger WHERE order_id=@id
      UNION ALL SELECT 'PRINT_JOB',id FROM print_jobs WHERE order_id=@id
    ) SELECT a.* FROM entities e JOIN audit_log a
      ON a.entity_type=e.entity_type AND a.entity_id=e.entity_id
      ORDER BY a.timestamp,a.rowid`,
    )
    .all({ id: order.id }) as Row[];
  const jobs = db
    .prepare(
      "SELECT id,printed_at,kitchen_snapshot_json FROM print_jobs WHERE order_id=? AND kind='KITCHEN_ORDER' AND status='PRINTED' AND printed_at IS NOT NULL ORDER BY printed_at,rowid",
    )
    .all(order.id) as Row[];
  const itemName = (itemId: unknown, time: string): string | null => {
    if (typeof itemId !== "string") return null;
    // Only a snapshot containing this exact line can identify a deleted item.
    const supplied = order.items.find((item) => item.id === itemId);
    if (supplied) return supplied.productNameSnapshot;
    for (let i = jobs.length - 1; i >= 0; i--) {
      const job = jobs[i]!;
      if (String(job.printed_at) > time) continue;
      const snapshot = obj(job.kitchen_snapshot_json);
      const ticket = snapshot.order as Row | undefined;
      const baseline = snapshot.baseline as Row | undefined;
      const items = Array.isArray(baseline?.items)
        ? baseline.items
        : Array.isArray(ticket?.items)
          ? ticket.items
          : [];
      const item = items.find((item) => item && item.id === itemId) as
        Row | undefined;
      if (item) return string(item.productNameSnapshot);
    }
    return null;
  };
  const actionMap: Record<
    string,
    {
      label: string;
      incident?: NonNullable<ShiftAuditEvent["incident"]>;
      domainAction?: string;
      eventType?: string;
    }
  > = {
    ORDER_DISCOUNT_APPLIED: {
      label: "Descuento aplicado",
      incident: "discount",
      domainAction: "DISCOUNT_APPLIED",
    },
    ORDER_CANCELLED: {
      label: "Pedido anulado",
      incident: "cancellation",
      eventType: "OrderCancelled",
    },
    ORDER_EMPTY_CANCELLED: {
      label: "Pedido anulado",
      incident: "cancellation",
      eventType: "OrderCancelled",
    },
    ORDER_ITEM_REMOVED: {
      label: "Producto eliminado",
      incident: "item",
      domainAction: "ITEM_REMOVED",
    },
    ORDER_PAYMENT_VOIDED: {
      label: "Cobro deshecho",
      incident: "payment",
      eventType: "OrderPaymentVoided",
    },
    PAYMENT_REFUNDED: { label: "Devolución", incident: "refund" },
    DELIVERY_SETTLED: { label: "Rendición de reparto" },
    DELIVERY_SETTLED_ON_PAYMENT: { label: "Rendición de reparto al cobrar" },
    DELIVERY_SETTLEMENT_REVERSED: {
      label: "Rendición deshecha",
      incident: "payment",
    },
  };
  for (const a of rows) {
    const action = String(a.action),
      before = obj(a.before_json),
      after = obj(a.after_json);
    const spec =
      actionMap[action] ??
      (action === "ORDER_EDITED_AFTER_PRINT" &&
      String(a.reason).includes("Producto eliminado")
        ? actionMap.ORDER_ITEM_REMOVED
        : undefined);
    if (!spec) continue;
    if (action.startsWith("DELIVERY_") && a.entity_type !== "DELIVERY_LEDGER")
      continue;
    const refund =
      action === "PAYMENT_REFUNDED" && typeof after.refundId === "string"
        ? (db
            .prepare("SELECT * FROM payment_refunds WHERE id=? AND order_id=?")
            .get(after.refundId, order.id) as Row | undefined)
        : undefined;
    const time = String(refund?.created_at ?? a.timestamp);
    const shift = shiftAt(
      db,
      time,
      refund?.cash_session_id ?? after.cashSessionId,
    );
    if (!shift) continue;
    const incident = spec.incident;
    // A void has one cash movement per payment. Its audit payload carries
    // those exact IDs; use them instead of displaying a second aggregate void.
    if (action === "ORDER_PAYMENT_VOIDED" && Array.isArray(after.payments)) {
      const ids = new Set(
        after.payments.flatMap((p) =>
          p && typeof p === "object" && typeof p.movementId === "string"
            ? [p.movementId as string]
            : [],
        ),
      );
      const movements = result.filter(
        (e) => ids.has(e.id) && e.cashSessionId === shift.id,
      );
      if (ids.size && movements.length === ids.size) {
        for (const movement of movements) {
          Object.assign(movement, {
            incident: "payment",
            operator: user(a.operator_user_id, shift.id),
            authorizer: user(a.authorizer_user_id, shift.id),
            reason: string(a.reason),
          });
          const original = db
            .prepare(
              `SELECT m.rowid seq,m.amount_minor,p.name method
            FROM cash_movements m LEFT JOIN payment_methods p ON p.id=m.payment_method_id
            WHERE m.id=? AND m.order_id=? AND m.cash_session_id=? AND m.type='SALE_VOID'`,
            )
            .get(movement.id, order.id, shift.id) as Row | undefined;
          if (original) {
            // A later sale is only comparable when the void and replacement
            // amounts each identify exactly one movement in this session.
            const sameVoids = db
              .prepare(
                `SELECT COUNT(*) n FROM cash_movements
              WHERE order_id=? AND cash_session_id=? AND type='SALE_VOID' AND amount_minor=?`,
              )
              .get(order.id, shift.id, original.amount_minor) as Row;
            const later = db
              .prepare(
                `SELECT p.name method FROM cash_movements m
              LEFT JOIN payment_methods p ON p.id=m.payment_method_id
              WHERE m.order_id=? AND m.cash_session_id=? AND m.type='SALE'
                AND m.amount_minor=? AND m.rowid>?`,
              )
              .all(
                order.id,
                shift.id,
                original.amount_minor,
                original.seq,
              ) as Row[];
            const oldMethod = string(original.method),
              newMethod = later.length === 1 ? string(later[0]?.method) : null;
            if (oldMethod)
              movement.detail =
                Number(sameVoids.n) === 1 &&
                newMethod &&
                newMethod !== oldMethod
                  ? oldMethod + " → Cobro posterior: " + newMethod
                  : "Método anterior: " + oldMethod;
          }
          used.add(movement.id);
        }
        for (let i = result.length - 1; i >= 0; i--) {
          const e = result[i]!;
          const p = payloads.get(e.id);
          const linked =
            Array.isArray(p?.payments) &&
            p.payments.length === ids.size &&
            p.payments.every(
              (p) => p && typeof p === "object" && ids.has(p.movementId),
            );
          if (
            e.cashSessionId === shift.id &&
            linked &&
            domain.some(
              (d) => d.id === e.id && d.event_type === "OrderPaymentVoided",
            )
          )
            result.splice(i, 1);
        }
        continue;
      }
    }
    let detail: string | null = null;
    let amount: number | null = null;
    if (incident === "discount") {
      amount = number(after.discountMinor);
      if (after.mode === "PERCENTAGE" && number(after.value) !== null)
        detail = String(after.value) + "%";
    } else if (incident === "item") {
      const name =
        string(before.productNameSnapshot) ?? itemName(before.itemId, time);
      const quantity = number(before.quantity);
      detail =
        name && quantity !== null ? String(quantity) + " × " + name : name;
      amount = number(before.lineTotalMinor);
    } else if (incident === "payment") {
      // A log entry is not a cash movement. Do not synthesize a signed amount.
      const oldMethod = string(before.methodName) ?? string(before.methodCode);
      const newMethod = string(after.methodName) ?? string(after.methodCode);
      if (oldMethod && newMethod) detail = oldMethod + " → " + newMethod;
    } else if (incident === "refund" && refund)
      amount = -Number(refund.amount_minor);
    else if (
      action === "DELIVERY_SETTLED" ||
      action === "DELIVERY_SETTLED_ON_PAYMENT"
    )
      amount = number(after.amountMinor);
    const refundMovements = refund
      ? (db
          .prepare(
            `SELECT m.id FROM cash_movements m
      JOIN payments p ON p.id=? WHERE m.order_id=? AND m.cash_session_id=?
      AND m.type='REFUND' AND m.created_at=? AND m.amount_minor=?
      AND m.payment_method_id=p.payment_method_id AND m.reason=?`,
          )
          .all(
            refund.payment_id,
            order.id,
            shift.id,
            time,
            refund.amount_minor,
            "Devolución pedido #" + order.number + ": " + String(refund.reason),
          ) as Row[])
      : [];
    const candidates = result.filter((e) => {
      if (refund)
        return !used.has(e.id) && refundMovements.some((m) => m.id === e.id);
      const distance = Math.abs(Date.parse(e.occurredAt) - Date.parse(time));
      if (
        used.has(e.id) ||
        e.cashSessionId !== shift.id ||
        !Number.isFinite(distance) ||
        distance > 1500
      )
        return false;
      const d = domain.find((d) => d.id === e.id);
      const p = payloads.get(e.id);
      if (spec.domainAction)
        return (
          p?.action === spec.domainAction &&
          (spec.domainAction !== "ITEM_REMOVED" ||
            p.itemId === before.itemId) &&
          (spec.domainAction !== "DISCOUNT_APPLIED" ||
            p.discountMinor === after.discountMinor)
        );
      if (spec.eventType)
        return (
          d?.event_type === spec.eventType &&
          (spec.eventType !== "OrderCancelled" || p?.reason === a.reason)
        );
      if (incident === "refund")
        return e.label === "Devolución" && e.amountMinor === amount;
      return false;
    });
    const existing = candidates.length === 1 ? candidates[0] : undefined;
    // Identical legacy movements cannot be matched safely to individual
    // refunds. Keep the real movements rather than inventing a duplicate.
    if (refundMovements.length > 1 || candidates.length > 1) continue;
    const fields = {
      label: spec.label,
      ...(incident ? { incident } : { status: "SETTLED" }),
      operator: user(a.operator_user_id, shift.id),
      authorizer: user(a.authorizer_user_id, shift.id),
      reason: string(a.reason),
      ...(detail ? { detail } : {}),
    };
    if (existing) {
      used.add(existing.id);
      Object.assign(existing, fields);
      // Keep actual cash movement amount and cash effect; audit amounts are not cash movements.
      if (existing.amountMinor === null) existing.amountMinor = amount;
    } else {
      result.push({
        id: "audit:" + String(a.id),
        occurredAt: time,
        cashSessionId: shift.id,
        sessionNumber: shift.number,
        orderId: order.id,
        orderNumber: order.number,
        method: null,
        amountMinor: amount,
        cashEffectMinor: null,
        ...fields,
      });
    }
  }
  for (const job of jobs) {
    const time = String(job.printed_at),
      shift = shiftAt(db, time, null);
    if (!shift) continue;
    result.push({
      id: "kitchen:" + String(job.id),
      occurredAt: time,
      cashSessionId: shift.id,
      sessionNumber: shift.number,
      orderId: order.id,
      orderNumber: order.number,
      label: "Enviado a cocina",
      method: null,
      amountMinor: null,
      cashEffectMinor: null,
      operator: null,
      reason: null,
      status: "PRINTED",
    });
  }
  return result;
}
