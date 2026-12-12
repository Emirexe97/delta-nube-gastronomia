export type RoutePermission = string | readonly string[];

/** Required permissions for each protected POS route; alternatives are ORed. */
export const routePermissions: Record<string, RoutePermission> = {
  "/resumen": "reports.view",
  "/informes": "reports.view",
  "/usuarios": "users.manage",
  "/configuracion": "settings.manage",
  "/mi-cuenta": "settings.manage",
  "/auditoria": ["settings.manage", "users.manage"],
  "/catalogo": "prices.bulk_update",
  "/clientes": "customers.manage",
  "/compras": "purchases.manage",
  "/finanzas": "finance.view",
  "/repartidores": ["cash.open", "cash.close"],
  "/caja": ["cash.open", "cash.close"],
  "/salon": ["orders.create", "orders.edit"],
  "/pedidos": ["orders.create", "orders.edit"],
};

export function canAccessRoute(path: string, permissions: readonly string[]): boolean {
  const normalized = (path.split(/[?#]/)[0] ?? "").replace(/\/+$/, "").toLowerCase() || "/";
  const required = routePermissions[normalized];
  if (!required) return normalized === "/";
  if (permissions.includes("*")) return true;
  return (Array.isArray(required) ? required : [required]).some(permission => permissions.includes(permission));
}

export function canAccessNavigation(path: string, permissions: readonly string[]): boolean {
  return canAccessRoute(path, permissions);
}
