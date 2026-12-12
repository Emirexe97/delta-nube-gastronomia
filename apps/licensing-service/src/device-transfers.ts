import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { deviceSupportCode } from "@gastronomy/licensing";
import { BillingError } from "./sandbox-billing.js";

type Destination = { installation_id: string; public_key: string; key_fingerprint: string };
type Transfer = Destination & {
  id: string; license_id: string; previous_installation_id: string;
  account_updated_at: string; status: string; expires_at: string;
};
type Audit = (action: string, licenseId: string, requestId: string, reason: string, now: string, actor?: string) => unknown;

// Both request and decide run inside the caller's BEGIN IMMEDIATE transaction.
// No unbound window: the old installation remains authoritative until approval.
export function createDeviceTransfers(db: DatabaseSync, audit: Audit) {
  db.exec(`CREATE TABLE IF NOT EXISTS device_transfers (
    id TEXT PRIMARY KEY, license_id TEXT NOT NULL REFERENCES licenses(id),
    previous_installation_id TEXT NOT NULL, installation_id TEXT NOT NULL,
    key_fingerprint TEXT NOT NULL, public_key TEXT NOT NULL, account_updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('PENDING','APPROVED','REJECTED'))
  );
  CREATE INDEX IF NOT EXISTS transfers_by_license ON device_transfers(license_id,status);
  CREATE INDEX IF NOT EXISTS pending_transfers ON device_transfers(status,expires_at);`);

  function available(licenseId: string, target: Destination) {
    if (db.prepare("SELECT 1 FROM licenses WHERE installation_id=?").get(target.installation_id)) return false;
    // A former device can come back only under the same identity and license.
    return !db.prepare(`SELECT 1 FROM device_requests WHERE
      (installation_id=? AND (status='APPROVED' OR (license_id IS NOT NULL AND key_fingerprint<>?)))
      OR (key_fingerprint=? AND (installation_id<>? OR public_key<>? OR license_id<>?
          OR (status='REJECTED' AND license_id IS NULL)))`)
      .get(target.installation_id, target.key_fingerprint, target.key_fingerprint,
        target.installation_id, target.public_key, licenseId);
  }

  function request(licenseId: string, previous: string, target: Destination, now: string) {
    if (!available(licenseId, target)) return null;
    const account = db.prepare("SELECT updated_at FROM accounts WHERE license_id=? AND status='ACTIVE'")
      .get(licenseId) as { updated_at: string } | undefined;
    if (!account) return null;
    const pending = db.prepare(`SELECT id, installation_id, key_fingerprint FROM device_transfers
      WHERE license_id=? AND previous_installation_id=? AND account_updated_at=? AND status='PENDING' AND expires_at>?`)
      .all(licenseId, previous, account.updated_at, now);
    const same = pending.find(t => t.installation_id === target.installation_id && t.key_fingerprint === target.key_fingerprint);
    if (same) return String(same.id);
    if (pending.length >= 5) return null;
    const id = randomBytes(18).toString("base64url");
    db.prepare(`INSERT INTO device_transfers(id,license_id,previous_installation_id,installation_id,key_fingerprint,
      public_key,account_updated_at,created_at,expires_at,status) VALUES(?,?,?,?,?,?,?,?,?,'PENDING')`)
      .run(id, licenseId, previous, target.installation_id, target.key_fingerprint, target.public_key,
        account.updated_at, now, new Date(Date.parse(now) + 86_400_000).toISOString());
    audit("DEVICE_TRANSFER_REQUESTED", licenseId, id, previous + " → " + target.installation_id, now);
    return id;
  }

  function list(licenseId?: string) {
    return db.prepare(`SELECT t.id,t.license_id AS licenseId,l.business_name AS businessName,
        t.previous_installation_id AS previousInstallationId,t.installation_id AS installationId,
        t.key_fingerprint AS keyFingerprint,t.created_at AS createdAt,t.expires_at AS expiresAt
      FROM device_transfers t JOIN licenses l ON t.license_id=l.id AND t.previous_installation_id=l.installation_id
      JOIN accounts a ON a.license_id=l.id AND a.updated_at=t.account_updated_at
      WHERE t.status='PENDING' AND t.expires_at>? AND (? IS NULL OR t.license_id=?)
      AND NOT EXISTS (SELECT 1 FROM licenses dest WHERE dest.installation_id=t.installation_id)
      ORDER BY t.created_at DESC LIMIT 500`).all(new Date().toISOString(), licenseId ?? null, licenseId ?? null)
      .map(row => ({ ...row, deviceSupportCode: deviceSupportCode(String(row.installationId)),
        previousSupportCode: deviceSupportCode(String(row.previousInstallationId)) }));
  }

  function decide(licenseId: string, id: string, approve: boolean, reason: string, actor: string) {
    if (reason.length < 3 || reason.length > 300) throw new BillingError("invalid_reason");
    const now = new Date().toISOString();
    const t = db.prepare("SELECT * FROM device_transfers WHERE id=? AND license_id=?").get(id, licenseId) as Transfer | undefined;
    if (!t) throw new BillingError("device_transfer_not_found", 404);
    const source = db.prepare(`SELECT l.business_name FROM licenses l JOIN accounts a ON l.id=a.license_id
      WHERE l.id=? AND l.installation_id=? AND a.status='ACTIVE' AND a.updated_at=?`)
      .get(licenseId, t.previous_installation_id, t.account_updated_at);
    if (!source || t.status !== "PENDING" || t.expires_at <= now || (approve && !available(licenseId, t)))
      throw new BillingError("device_transfer_stale", 409);
    db.prepare("UPDATE device_transfers SET status=? WHERE id=?").run(approve ? "APPROVED" : "REJECTED", id);
    if (approve) {
      db.prepare(`UPDATE device_requests SET status='REJECTED',updated_at=?
        WHERE license_id=? AND status='APPROVED'`).run(now, licenseId);
      db.prepare(`INSERT INTO device_requests(id,installation_id,business_name,key_fingerprint,public_key,status,license_id,created_at,updated_at)
        VALUES(?,?,?,?,?,'APPROVED',?,?,?) ON CONFLICT(key_fingerprint) DO UPDATE SET
        status='APPROVED',business_name=excluded.business_name,license_id=excluded.license_id,updated_at=excluded.updated_at`)
        .run(randomBytes(18).toString("base64url"), t.installation_id, source.business_name!, t.key_fingerprint, t.public_key, licenseId, now, now);
      db.prepare("UPDATE licenses SET installation_id=?,revision=revision+1 WHERE id=?").run(t.installation_id, licenseId);
      db.prepare(`UPDATE device_transfers SET status='REJECTED' WHERE status='PENDING'
        AND (license_id=? OR installation_id=? OR key_fingerprint=?)`).run(licenseId, t.installation_id, t.key_fingerprint);
    }
    audit(approve ? "DEVICE_TRANSFER_APPROVED" : "DEVICE_TRANSFER_REJECTED", licenseId, id,
      t.previous_installation_id + " → " + t.installation_id + ": " + reason, now, actor);
  }

  function retired(licenseId: string, installationId: string) {
    return !!db.prepare(`SELECT 1 FROM device_transfers WHERE license_id=? AND previous_installation_id=?
      AND status='APPROVED'`).get(licenseId, installationId);
  }
  return { request, list, decide, retired };
}
