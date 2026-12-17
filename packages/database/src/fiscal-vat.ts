import type Database from "better-sqlite3-multiple-ciphers";
import type { FiscalVatChange, FiscalVatRule } from "@gastronomy/contracts";
import { isFiscalVatCode, type FiscalVatSnapshots } from "@gastronomy/domain";

type Db = InstanceType<typeof Database>;

export function vatRules(db: Db) {
  return db
    .prepare(
      `
    WITH subjects(kind, id, name, label) AS (
      SELECT 'PRODUCT',p.id,p.name,c.name || COALESCE(' · ' || p.code,'')
      FROM products p JOIN categories c ON c.id=p.category_id
      WHERE p.active=1 AND p.combo_definition_json IS NULL
      UNION ALL
      SELECT 'MODIFIER',m.id,m.name,'Adicional · ' || g.name
      FROM modifiers m JOIN modifier_groups g ON g.id=m.group_id
      WHERE m.active=1
      UNION ALL SELECT 'DELIVERY','store','Envío del local','Delivery'
    )
    SELECT s.kind,s.id,s.name,s.label AS "group",r.code FROM subjects s
    LEFT JOIN fiscal_vat_rules r ON r.kind=s.kind AND r.subject_id=s.id
    ORDER BY s.label COLLATE NOCASE,s.name COLLATE NOCASE,s.id
  `,
    )
    .all() as FiscalVatRule[];
}

// Called under the same immediate transaction as the settings audit entry.
export function applyVatChanges(db: Db, changes: FiscalVatChange[]) {
  if (!Array.isArray(changes) || !changes.length)
    throw Error("No hay cambios de IVA para guardar.");
  const previous = new Map(
    vatRules(db).map((r) => [r.kind + ":" + r.id, r.code]),
  );
  const put =
    db.prepare(`INSERT INTO fiscal_vat_rules(kind,subject_id,code) VALUES (?,?,?)
    ON CONFLICT(kind,subject_id) DO UPDATE SET code=excluded.code`);
  const remove = db.prepare(
    "DELETE FROM fiscal_vat_rules WHERE kind=? AND subject_id=?",
  );
  const audit: FiscalVatChange[] = [];
  for (const change of changes) {
    if (
      !change ||
      !["PRODUCT", "MODIFIER", "DELIVERY"].includes(change.kind) ||
      typeof change.id !== "string" ||
      (change.code !== null && !isFiscalVatCode(change.code))
    )
      throw Error("Tratamiento de IVA no válido.");
    const { kind, id, code } = change;
    const key = kind + ":" + id;
    const prior = previous.get(key);
    if (prior === undefined || prior !== change.previous)
      throw Error(
        "El catálogo o el IVA cambió. Cerrá y volvé a abrir la configuración.",
      );
    previous.delete(key);
    if (prior === code) continue;
    if (code === null) remove.run(kind, id);
    else put.run(kind, id, code);
    audit.push({ kind, id, code, previous: prior });
  }
  return audit;
}

// MIXED alone is not enough; a frozen allocation must also be available.
export function sharedVat(codes: unknown[]) {
  if (!codes.length || !codes.every(isFiscalVatCode)) return null;
  return codes.every((c) => c === codes[0]) ? codes[0]! : "MIXED";
}

export function readVatSnapshots(db: Db, orderId: string): FiscalVatSnapshots {
  const items = db
    .prepare(
      "SELECT id, fiscal_vat_snapshot, fiscal_parts_json FROM order_items WHERE order_id=?",
    )
    .raw()
    .all(orderId) as [string, string | null, string | null][];
  const parts: NonNullable<FiscalVatSnapshots["parts"]> = new Map();
  for (const [id, code, json] of items) {
    if (code !== "MIXED" || !json) continue;
    try {
      parts.set(id, JSON.parse(json));
    } catch {
      /* Incomplete: never replace with live catalog values. */
    }
  }
  const modifiers = db
    .prepare(
      `SELECT m.id, m.fiscal_vat_snapshot FROM order_item_modifiers m
    JOIN order_items i ON i.id=m.order_item_id WHERE i.order_id=?`,
    )
    .raw()
    .all(orderId);
  return {
    items: new Map(items.map(([id, code]) => [id, code])),
    parts,
    modifiers: new Map(modifiers as [string, string | null][]),
    delivery: db
      .prepare("SELECT delivery_vat_snapshot FROM orders WHERE id=?")
      .pluck()
      .get(orderId) as string | null,
  };
}
