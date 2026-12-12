import type Database from "better-sqlite3-multiple-ciphers";
import { randomUUID } from "node:crypto";

type Db = InstanceType<typeof Database>;
type Row = Record<string, unknown>;

/** Attach a salon order to the observed active table occupancy, creating it if needed. */
export function attachDiningOrder(
  db: Db,
  orderId: string,
  tableId: string,
  businessDate: string,
  at: string,
) {
  const previousServiceId = (
    db
      .prepare("SELECT dining_service_id FROM orders WHERE id=?")
      .get(orderId) as Row | undefined
  )?.dining_service_id;
  const previousGroup =
    previousServiceId == null
      ? undefined
      : (db
          .prepare(
            "SELECT group_id,business_date,guests FROM dining_services WHERE id=?",
          )
          .get(previousServiceId) as Row | undefined);
  const groupId =
    previousGroup?.group_id == null ? orderId : String(previousGroup.group_id);
  const groupDate =
    previousGroup?.business_date == null
      ? businessDate
      : String(previousGroup.business_date);
  const previousGuests = previousGroup;
  let service = db
    .prepare(
      "SELECT id FROM dining_services WHERE table_id=? AND status='OPEN'",
    )
    .get(tableId) as Row | undefined;
  if (!service) {
    const id = randomUUID();
    db.prepare(
      `INSERT INTO dining_services(id,group_id,guests,business_date,table_id,opened_at,status,created_by_order_id,created_at)
      VALUES(?,?,?,?,?,?, 'OPEN',?,?)`,
    ).run(
      id,
      groupId,
      previousGuests?.guests ?? null,
      groupDate,
      tableId,
      at,
      orderId,
      at,
    );
    service = { id };
  }
  const serviceId = String(service.id);
  db.prepare(
    "INSERT OR IGNORE INTO dining_service_orders(service_id,order_id,attached_at) VALUES(?,?,?)",
  ).run(serviceId, orderId, at);
  db.prepare("UPDATE orders SET dining_service_id=? WHERE id=?").run(
    serviceId,
    orderId,
  );
  return serviceId;
}

/** Close only after the real table occupancy is empty; drafts can be abandoned. */
export function releaseDiningTableIfEmpty(db: Db, tableId: string, at: string) {
  const remaining = db
    .prepare(
      `SELECT 1 FROM orders WHERE table_id=?
    AND operational_status NOT IN ('DELIVERED','CANCELLED') LIMIT 1`,
    )
    .get(tableId);
  if (remaining) return false;
  const service = db
    .prepare(
      "SELECT id FROM dining_services WHERE table_id=? AND status='OPEN'",
    )
    .get(tableId) as Row | undefined;
  if (!service) return false;
  const confirmed = db
    .prepare(
      `SELECT 1 FROM dining_service_orders dso JOIN orders o ON o.id=dso.order_id
    WHERE dso.service_id=? AND o.lifecycle_status='CONFIRMED' AND o.operational_status<>'CANCELLED' LIMIT 1`,
    )
    .get(service.id);
  db.prepare(
    "UPDATE dining_services SET status=?,released_at=? WHERE id=? AND status='OPEN'",
  ).run(confirmed ? "COMPLETED" : "ABANDONED", at, service.id);
  return true;
}
