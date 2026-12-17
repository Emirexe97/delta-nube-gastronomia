import type Database from "better-sqlite3-multiple-ciphers";
import type { FiscalAccess } from "@gastronomy/contracts";

export const effectivePermissionsSql = `
  SELECT rp.permission_code FROM role_permissions rp
  JOIN users u ON u.role_id=rp.role_id WHERE u.id=?
  AND NOT EXISTS (SELECT 1 FROM fiscal_user_permissions f
    WHERE f.user_id=u.id AND f.permission_code=rp.permission_code)
  UNION ALL
  SELECT permission_code FROM fiscal_user_permissions WHERE user_id=? AND allowed=1
  ORDER BY permission_code`;

const options: FiscalAccess[] = [
  "fiscal.history",
  "fiscal.reprint",
  "fiscal.simulate",
  "fiscal.credit",
];

// Omission preserves existing overrides unless the role changes. An explicit [] revokes all.
export function setFiscalAccess(
  db: InstanceType<typeof Database>,
  id: string,
  role: string,
  access: FiscalAccess[] | undefined,
  roleChanged = false,
) {
  if (!roleChanged && access === undefined) return;
  db.prepare("DELETE FROM fiscal_user_permissions WHERE user_id=?").run(id);
  if (access === undefined) return;
  const permitted = role === "WAITER" ? options.slice(0, 2) : options;
  if (
    !["WAITER", "CASHIER", "MANAGER"].includes(role) ||
    !Array.isArray(access) ||
    access.length !== new Set(access).size ||
    access.some((p) => !permitted.includes(p)) ||
    (access.length > 0 && !access.includes("fiscal.history"))
  )
    throw Error("Revisá los permisos de facturación para este rol.");
  const save = db.prepare(
    "INSERT INTO fiscal_user_permissions(user_id,permission_code,allowed) VALUES (?,?,?)",
  );
  for (const p of options) save.run(id, p, Number(access.includes(p)));
}
