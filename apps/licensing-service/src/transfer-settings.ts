import type { DatabaseSync } from "node:sqlite";
import { isTransferSettings, type TransferSettings } from "@gastronomy/licensing";
import { arsToCents, BillingError } from "./sandbox-billing.js";

type Snapshot = { revision: number; settings: TransferSettings | null };

function parseSettings(value: unknown): TransferSettings | null {
  // An explicit null is the only way to unpublish. Missing or partial input is an error.
  if (value === null) return null;
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BillingError("invalid_transfer_settings");
  const input = value as Record<string, unknown>;
  const clean = (field: unknown) => typeof field === "string" ? field.trim() : field;
  const optional = (field: unknown) => field == null || clean(field) === "" ? null : clean(field);
  const settings = {
    amountCents: arsToCents(input.amountArs),
    holder: clean(input.holder), bank: clean(input.bank),
    alias: optional(input.alias), accountNumber: optional(input.accountNumber),
  };
  if (!isTransferSettings(settings)) throw new BillingError("invalid_transfer_settings");
  return settings;
}

/** One global offer, with its own revision independent of each merchant's ledger. */
export function createTransferSettings(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS subscription_transfer_settings (
    singleton INTEGER PRIMARY KEY CHECK(singleton=1),
    revision INTEGER NOT NULL CHECK(revision>=0), settings_json TEXT
  );
  INSERT OR IGNORE INTO subscription_transfer_settings(singleton, revision) VALUES(1, 0);`);
  const read = db.prepare("SELECT revision, settings_json FROM subscription_transfer_settings WHERE singleton=1");
  const write = db.prepare(`UPDATE subscription_transfer_settings SET settings_json=?, revision=revision+1
    WHERE singleton=1 AND revision=?`);

  function current(): Snapshot {
    const { revision, settings_json } = read.get() as { revision: number; settings_json: string | null };
    // A corrupt commercial setting must never prevent a customer from obtaining a license.
    if (settings_json) {
      try {
        const settings: unknown = JSON.parse(settings_json);
        if (isTransferSettings(settings)) return { revision, settings };
      } catch { /* Only show verified, well-formed instructions. */ }
    }
    return { revision, settings: null };
  }
  // Called inside the same transaction as the panel audit record.
  function update(expectedRevision: unknown, input: unknown): Snapshot {
    if (typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
      throw new BillingError("invalid_transfer_settings");
    const settings = parseSettings(input);
    if (write.run(settings ? JSON.stringify(settings) : null, expectedRevision).changes !== 1)
      throw new BillingError("revision_conflict", 409);
    return { revision: expectedRevision + 1, settings };
  }
  return { current, update };
}
