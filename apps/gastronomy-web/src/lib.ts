import type {
  CashSessionDto,
  OrderDto,
  ProductDto,
} from "@gastronomy/contracts";
import { formatMoney as domainFormatMoney } from "@gastronomy/domain";

export const formatMoney = domainFormatMoney;

export function moneyInputValue(
  amountMinor: number,
  fixedDecimals = false,
): string {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new RangeError("El importe debe ser un entero seguro en centavos.");
  }
  const minor = BigInt(amountMinor);
  const absolute = minor < 0n ? -minor : minor;
  const whole = `${minor < 0n ? "-" : ""}${absolute / 100n}`;
  const cents = absolute % 100n;
  return cents === 0n && !fixedDecimals
    ? whole
    : `${whole},${String(cents).padStart(2, "0")}`;
}

export function localDateValue(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const orderTimeFormatter = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" });
export function formatTime(value: string | null) {
  if (!value) return "—";
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? orderTimeFormatter.format(timestamp) : "—";
}

export function formatElapsed(value: string | null) {
  if (!value) return "";
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).valueOf()) / 60_000),
  );
  return `${minutes} min`;
}

export { auditActionLabel, paymentStatusLabels, statusLabels, typeLabels } from "@gastronomy/domain";

export const halfAndHalfLabels = {
  HALF_PLUS_HALF: "50% + 50%",
  MOST_EXPENSIVE: "Variedad más cara",
} as const;

const entityLabels: Record<string, string> = {
  ORDER: "Pedido",
  RESTAURANT_TABLE: "Mesa",
  DELIVERY_LEDGER: "Rendición",
  SETTINGS: "Configuración",
  PRODUCT: "Producto",
  PRICE_BOOK: "Lista de precios",
  INGREDIENT: "Ingrediente",
  PRODUCT_BATCH: "Lote de productos",
  PURCHASE: "Compra",
  PAYMENT: "Pago",
  USER: "Usuario",
  CASH_SESSION: "Caja",
  PRINT_JOB: "Impresión",
  CUSTOMER: "Cliente",
  TABLE_SECTOR: "Sector",
  ORDER_ITEM: "Producto del pedido",
  CATEGORY: "Categoría",
  MODIFIER: "Modificador",
  CASH_MOVEMENT: "Movimiento de caja",
  FINANCE_EXPENSE: "Gasto",
  FINANCE_RECURRING: "Gasto recurrente",
  FINANCE_BOOK: "Libro de gestión financiera",
  WAITER_BATCH: "Comanda del mozo",
};
const permissionLabels: Record<string, string> = {
  "orders.create": "Crear pedidos",
  "cash.open": "Abrir caja",
  "reports.view": "Ver informes",
  "reports.export": "Exportar informes",
  "finance.view": "Ver gastos y costos",
  "orders.cancel": "Cancelar pedidos",
  "payments.collect": "Cobrar pedidos",
  "orders.discount": "Aplicar descuentos",
  "orders.deposit": "Restar / modificar señas",
  "orders.reprint": "Reimprimir",
  "orders.override_price": "Modificar precio de una línea",
  "payments.refund": "Devolver pagos",
  "prices.bulk_update": "Actualizar productos y precios en lote",
  "cash.close": "Cerrar caja",
  "cash.expense": "Movimientos de caja",
  "cash.withdraw": "Autorizar retiros de caja",
  "cash.income": "Autorizar devoluciones recibidas en caja",
  "settings.manage": "Administrar configuración",
  "stock.adjust": "Ajustar stock",
  "purchases.manage": "Registrar compras e ingresos",
  "users.manage": "Administrar usuarios",
  "tables.manage": "Administrar mesas y sectores",
  "orders.edit": "Editar pedidos",
  "customers.manage": "Administrar clientes",
  "finance.manage": "Administrar gastos y costos",
};
export const auditEntityLabel = (value: string) => entityLabels[value] ?? "Otro registro";
export const permissionLabel = (value: string | null) =>
  value ? (permissionLabels[value] ?? "Otro permiso") : "—";


export function parseMoneyInput(value: string) {
  const normalized = value.trim().replace(/\./g, "").replace(",", ".");
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const amountMinor = Math.round(amount * 100);
  return Number.isSafeInteger(amountMinor) ? amountMinor : null;
}

/** Money editor for the catalog. Never turns a blank price into a free product. */
export function parsePriceInput(value: string): number | null {
  const raw = value.trim();
  // In es-AR, 1.000 means one thousand; 10.50 is also accepted as 10,50.
  const normalized = /^\d+\.\d{1,2}$/.test(raw) ? raw.replace(".", ",") : raw;
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.replace(/\./g, "").split(",");
  const cents = Number(whole + fraction.padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function parseStockInput(value: string) {
  const normalized = value.trim().replace(",", ".");
  if (!/^\d+(?:\.\d{0,3})?$/.test(normalized)) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) return null;
  const stockMinor = Math.round(amount * 1000);
  return Number.isSafeInteger(stockMinor) ? stockMinor : null;
}

const technicalDiagnostics = [
  /^(?:SqliteError|TypeError|ReferenceError|SyntaxError|RangeError|ZodError|Error invoking remote method|No handler registered)/,
  /^(?:Cannot read properties|Cannot access |Unexpected token|Failed to execute |(?:UNIQUE|FOREIGN KEY|NOT NULL) constraint failed)/,
  /\b(?:SQLITE_\w+|ENOENT|ENODEV|EIO|EBUSY|EISDIR|EPIPE|ERR_\w+)\b/,
  /\b[A-Za-z]:[\\/]|file:\/\/|\/(?:Users|home|var|tmp)\/|\n\s*at\s/,
  /^(?:\[\s*\{|\{\s*"|[A-Z]+(?:_[A-Z0-9]+)+$)/,
];

/** Only the display copy is normalized. Keep the original error for diagnostics and recovery. */
export function humanErrorMessage(
  raw: string | null | undefined,
  fallback = "No se pudo completar la operación. Revisá el estado antes de volver a intentarlo.",
) {
  const message = raw?.trim()
    .replace(/^Error invoking remote method '[^']+':\s*/, "")
    .replace(/^(?:Error:\s*)+/, "")
    .trim();
  if (!message) return fallback;
  if (message.includes("integrity_check:"))
    return "No se pudo verificar la integridad de los datos. Conservá los archivos y consultá a soporte.";
  if (/\bCUPS\b|^No se pudo iniciar lp:/.test(message))
    return "No se pudo imprimir. Revisá la impresora seleccionada y su conexión.";
  if (/\b(?:ENOSPC|SQLITE_FULL)\b|database or disk is full/i.test(message))
    return "No hay espacio suficiente en el disco. Liberá espacio para continuar.";
  if (/\b(?:EACCES|EPERM|SQLITE_READONLY)\b/.test(message))
    return "No se pudo acceder al archivo. Revisá los permisos de la carpeta.";
  if (/\b(?:SQLITE_BUSY|SQLITE_LOCKED)\b|database is locked/i.test(message))
    return "Los datos están en uso. Esperá unos segundos y volvé a intentar.";
  if (/\b(?:ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|ERR_NETWORK|ERR_INTERNET_DISCONNECTED)\b|failed to fetch|fetch failed|networkerror/i.test(message))
    return "No se pudo conectar. Revisá la conexión y el estado de la operación.";
  if (technicalDiagnostics.some((pattern) => pattern.test(message))) return fallback;
  return message;
}

export function humanError(error: unknown, fallback?: string) {
  return humanErrorMessage(error instanceof Error ? error.message : null, fallback);
}

export function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-AR")
    .trim();
}

export function rankProducts(
  products: ProductDto[],
  query: string,
  categoryId: string | null = null,
) {
  const normalizedQuery = normalizeSearch(query);
  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  return products
    .filter(
      (product) =>
        product.active && (!categoryId || product.categoryId === categoryId),
    )
    .map((product, index) => {
      const code = normalizeSearch(product.code ?? "");
      const name = normalizeSearch(product.name);
      const haystack = `${code} ${name} ${normalizeSearch(product.categoryName)}`;
      if (!tokens.every((token) => haystack.includes(token))) return null;
      const score = !normalizedQuery
        ? 5
        : code === normalizedQuery
          ? 0
          : code.startsWith(normalizedQuery)
            ? 1
            : name.startsWith(normalizedQuery)
              ? 2
              : name
                    .split(/\s+/)
                    .some((word) => word.startsWith(normalizedQuery))
                ? 3
                : 4;
      return { product, score, index };
    })
    .filter(
      (entry): entry is { product: ProductDto; score: number; index: number } =>
        Boolean(entry),
    )
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.product);
}

export function promisedTiming(value: string | null, now = Date.now()) {
  if (!value) return { label: "Sin horario", tone: "slate" as const };
  const minutes = Math.round((new Date(value).valueOf() - now) / 60_000);
  if (minutes < 0)
    return {
      label: `Atrasado ${Math.abs(minutes)} min`,
      tone: "rose" as const,
    };
  if (minutes <= 10)
    return {
      label: minutes === 0 ? "Es ahora" : `Faltan ${minutes} min`,
      tone: "amber" as const,
    };
  return { label: `Faltan ${minutes} min`, tone: "green" as const };
}

/** Pedidos operativos que impiden cerrar la caja, incluso heredados de otro turno. */
export function countPendingCashOrders(orders: readonly OrderDto[], sessionId?: string) {
  if (!sessionId) return 0;
  return orders.filter((order) =>
    order.operationalStatus !== "DELIVERED" && order.operationalStatus !== "CANCELLED"
  ).length;
}

export function salesRowsForShift(orders: OrderDto[], sales: CashSessionDto["salesByOrder"]) {
  const byId = new Map(orders.map((order) => [order.id, order]));
  return (sales ?? []).flatMap((sale) => {
    const order = byId.get(sale.orderId);
    return order ? [{ order, sale, updatedAtMs: Date.parse(order.updatedAt) }] : [];
  }).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

export function salesByChannel(orders: OrderDto[]) {
  return {
    DINE_IN: orders
      .filter((o) => o.type === "DINE_IN")
      .reduce((s, o) => s + o.paidMinor, 0),
    TAKEAWAY: orders
      .filter((o) => o.type === "TAKEAWAY")
      .reduce((s, o) => s + o.paidMinor, 0),
    DELIVERY: orders
      .filter((o) => o.type === "DELIVERY")
      .reduce((s, o) => s + o.paidMinor, 0),
  };
}

export function paymentText(order: OrderDto) {
  return (
    order.payments
      .filter((p) => p.status !== "REFUNDED" && p.amountMinor > p.refundedMinor)
      .map((p) => p.methodName || p.methodCode)
      .join(" · ") || "Sin detalle"
  );
}
