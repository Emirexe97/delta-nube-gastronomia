import type { LicenseStatusDto } from "@gastronomy/contracts";

type ShiftStore = { prepare(sql: string): { get(...values: string[]): unknown } };
type Status = Pick<LicenseStatusDto, "businessSession" | "state" | "trial" | "graceUntil">;
const finishingActions = new Set([
  "closeCashSession", "settleDelivery", "discardDraftOrder", "confirmOrder",
  "payOrder", "completeOrder", "markOrderServed", "cancelOrder",
  "assignDeliveryDriver", "updateOrderStatus", "printOrder",
  "retryPrint", "confirmPrintReceived",
  "activeQr", "checkQr", "cancelQr",
]);

/**
 * This is an exception for a natural expiry, not a new period of validity.
 * The cutoff comes from the verified lease, and the shift and order from the
 * local store, never from a renderer timestamp or its cached bootstrap.
 */
export function canFinishExpiredShift(db: ShiftStore, status: Status, method: string, input: unknown): boolean {
  if (status.state !== "EXPIRED" ||
      (status.businessSession !== "SIGNED_IN" && status.businessSession !== "LEGACY") ||
      !finishingActions.has(method) || !input || typeof input !== "object") return false;
  const cutoff = Date.parse(status.trial?.endsAt ?? status.graceUntil ?? "");
  if (!Number.isFinite(cutoff)) return false;
  const args = input as Record<string, unknown>;
  // Same current session as requireOpenCashSessionRow in the repository.
  const shift = db.prepare("SELECT id, opened_at FROM cash_sessions WHERE status = 'OPEN' ORDER BY opened_at DESC LIMIT 1")
    .get() as { id: string; opened_at: string } | undefined;
  if (!shift || !(Date.parse(shift.opened_at) < cutoff) ||
      (args.cashSessionId != null && args.cashSessionId !== shift.id)) return false;
  if (method === "closeCashSession") return true; // normal pending-order, balance and PIN rules still run
  if (method === "retryPrint" || method === "confirmPrintReceived") {
    if (typeof args.jobId !== "string" || !args.jobId) return false;
    const job = db.prepare("SELECT order_id, kind, status FROM print_jobs WHERE id=?")
      .get(args.jobId) as { order_id: string; kind: string; status: string } | undefined;
    // The job is the authority: renderer-supplied order/kind/status are ignored.
    if (!job || !["QUEUED", "FAILED"].includes(job.status)) return false;
    return canFinishExpiredShift(db, status, "printOrder", { orderId: job.order_id, kind: job.kind });
  }
  if (method === "settleDelivery") {
    // A delivery completed after the cutoff can create a debt for the old order.
    // Only the originating order, not the debt, must predate expiry.
    const ledger = db.prepare(`SELECT o.created_at FROM delivery_ledger d JOIN orders o ON o.id=d.order_id
      WHERE d.id=? AND COALESCE(o.cash_session_paid_id,o.cash_session_created_id)=?`);
    return Array.isArray(args.ledgerIds) && args.ledgerIds.length > 0 &&
      args.ledgerIds.every((id: unknown) => {
        if (typeof id !== "string") return false;
        const row = ledger.get(id, shift.id) as { created_at: string } | undefined;
        return row && Date.parse(row.created_at) < cutoff;
      });
  }
  if (typeof args.orderId !== "string" || !args.orderId) return false;
  // Closure also checks active orders carried over from previous shifts.
  const order = db.prepare("SELECT created_at, operational_status, cash_session_paid_id FROM orders WHERE id=?")
    .get(args.orderId) as { created_at: string; operational_status: string; cash_session_paid_id: string | null } | undefined;
  if (!order || !(Date.parse(order.created_at) < cutoff)) return false;
  if (method === "printOrder" && args.kind === "CUSTOMER_BILL" && order.cash_session_paid_id === shift.id) return true;
  if (!["PENDING", "IN_PREPARATION", "READY", "OUT_FOR_DELIVERY"].includes(order.operational_status)) return false;
  if (method === "updateOrderStatus")
    return typeof args.status === "string" && ["IN_PREPARATION", "READY", "OUT_FOR_DELIVERY", "DELIVERED"].includes(args.status);
  if (method === "completeOrder") return args.finalStatus === "DELIVERED";
  if (method === "assignDeliveryDriver") return typeof args.driverUserId === "string" && !!args.driverUserId;
  if (method === "printOrder") return args.kind === "CUSTOMER_BILL" || args.kind === "KITCHEN_ORDER";
  return true;
}
