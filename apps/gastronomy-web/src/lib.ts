import type {
  CashSessionDto,
  OrderDto,
  OrderOperationalStatus,
  OrderType,
  PaymentStatus,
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

export const typeLabels: Record<OrderType, string> = {
  DINE_IN: "Salón",
  TAKEAWAY: "Para retirar",
  DELIVERY: "Envío",
};

export const halfAndHalfLabels = {
  HALF_PLUS_HALF: "50% + 50%",
  MOST_EXPENSIVE: "Variedad más cara",
} as const;

const auditLabels: Record<string, string> = {
  ORDER_DRAFT_CREATED: "Borrador creado",
  ORDER_DRAFT_UPDATED: "Datos del borrador actualizados",
  ORDER_DETAILS_UPDATED: "Datos del pedido actualizados",
  ORDER_DRAFT_DISCARDED: "Borrador descartado",
  ORDER_CONFIRMED: "Pedido confirmado",
  ORDER_CREATED: "Pedido creado",
  ORDER_PAID: "Pedido cobrado",
  PAYMENT_REFUNDED: "Pago devuelto",
  ORDER_PAYMENT_VOIDED: "Cobro deshecho",
  ORDER_REOPENED: "Cierre deshecho",
  PAGO_DEVUELTO: "Pago devuelto",
  ORDER_SERVED: "Pedido servido en mesa",
  ORDER_CANCELLED: "Pedido cancelado",
  ORDER_STATUS_CHANGED: "Estado actualizado",
  ORDER_PRINT_QUEUED: "Impresión solicitada",
  ORDER_REPRINT_QUEUED: "Reimpresión solicitada",
  PRINT_RETRY_QUEUED: "Reintento de impresión solicitado",
  PRINT_QUEUED_RECOVERED: "Impresión pendiente reanudada",
  ORDER_EDITED_AFTER_PRINT: "Editado después de imprimir",
  ORDER_ITEM_REMOVED: "Producto quitado",
  ORDER_ITEM_PRICE_OVERRIDDEN: "Precio manual autorizado",
  ORDER_MODIFIER_ADDED: "Modificador agregado",
  ORDER_MODIFIER_REMOVED: "Modificador quitado",
  ORDER_DISCOUNT_APPLIED: "Descuento aplicado",
  TABLE_CREATED: "Mesa creada",
  TABLE_REACTIVATED: "Mesa reactivada",
  TABLE_UPDATED: "Mesa actualizada",
  TABLES_CONFIGURED: "Mesas configuradas",
  TABLE_SECTOR_DELETED: "Sector eliminado",
  SECTOR_ELIMINADO: "Sector eliminado",
  DELIVERY_SETTLED: "Rendición liquidada",
  SETTINGS_UPDATED: "Configuración actualizada",
  STOCK_ADJUSTED: "Stock ajustado",
  PURCHASE_ITEM_QUANTITY_CORRECTED: "Cantidad de compra corregida",
  PURCHASE_ITEM_COST_CORRECTED: "Costo de compra corregido",
  PURCHASE_METADATA_CORRECTED: "Datos de compra corregidos",
  PURCHASE_CREATED: "Ingreso de mercadería registrado",
  USER_CREATED: "Usuario creado",
  USER_UPDATED: "Usuario actualizado",
  CUSTOMER_CREATED: "Cliente creado",
  CUSTOMER_UPDATED: "Cliente actualizado",
  DRIVER_CREATED: "Repartidor creado",
  PRODUCT_CREATED: "Producto creado",
  PRICE_BOOK_CREATED: "Lista de precios creada",
  PRICE_BOOK_UPDATED: "Lista de precios actualizada",
  PRICE_BOOKS_ASSIGNED: "Listas asignadas a modos de venta",
  PRODUCT_UPDATED: "Producto actualizado",
  PRODUCT_COMBO_CONFIGURED: "Configuración de combo modificada",
  ORDER_COMBO_ADDED: "Combo agregado al pedido",
  ORDER_REPEATED: "Pedido repetido como borrador",
  PURCHASE_CANCELLED: "Compra anulada",
  PURCHASE_ITEM_PRODUCT_CORRECTED: "Producto de compra corregido",
  PRODUCTS_BULK_UPDATED: "Productos actualizados en lote",
  PRODUCTOS_ACTUALIZADOS_EN_LOTE: "Productos actualizados en lote",
  CATEGORY_CREATED: "Categoría creada",
  MODIFIER_CREATED: "Modificador creado",
  CASH_OPENED: "Caja abierta",
  CASH_CLOSED: "Caja cerrada",
  CASH_FORCE_CLOSED: "Caja cerrada forzosamente",
  CASH_INCOME: "Ingreso de caja",
  CASH_EXPENSE: "Gasto de caja",
  CASH_WITHDRAWAL: "Retiro de caja",
  CASH_ADJUSTMENT: "Ajuste de caja",
  CASH_REVERSED: "Movimiento de caja revertido",
  ORDER_DEPOSIT_APPLIED: "Seña aplicada",
  ORDER_TABLE_CHANGED: "Pedido trasladado de mesa",
  ORDER_FULFILLMENT_TYPE_CHANGED: "Modalidad del pedido cambiada",
  ORDER_ITEM_NOTES_UPDATED: "Notas del producto actualizadas",
  ORDER_EMPTY_CANCELLED: "Pedido vacío cancelado",
  DELIVERY_DRIVER_ASSIGNED: "Repartidor asignado",
  DELIVERY_DRIVER_UNASSIGNED: "Repartidor quitado",
  DELIVERY_SETTLED_ON_PAYMENT: "Rendición liquidada al cobrar",
  DELIVERY_SETTLEMENT_REVERSED: "Rendición revertida",
  PRINT_SUCCEEDED: "Impresión completada",
  PRINT_FAILED: "Impresión fallida",
  CUSTOMER_ACCOUNT_SETTLED: "Cuenta de cliente cobrada",
  CUSTOMER_ACCOUNT_ADJUSTED: "Deuda de cliente ajustada",
  CUSTOMER_ARCHIVED: "Cliente archivado",
  CUSTOMER_REACTIVATED: "Cliente reactivado",
  CUSTOMER_MERGED: "Ficha de cliente fusionada",
  CUSTOMER_MERGE_RECEIVED: "Datos de cliente incorporados",
  CATEGORY_UPDATED: "Categoría actualizada",
  CATEGORY_DELETED: "Categoría eliminada",
  PRODUCT_DELETED: "Producto eliminado",
  USER_DELETED: "Usuario eliminado",
  TABLE_DELETED: "Mesa eliminada",
  FINANCE_EXPENSE_CREATED: "Gasto registrado",
  FINANCE_BOOK_ENTRY: "Movimiento de gestión financiera",
  FINANCE_EXPENSE_PAID: "Gasto pagado",
  FINANCE_EXPENSE_PAYMENT_UNMARKED: "Marca de pago deshecha",
  FINANCE_MONTHLY_EXPENSE_CORRECTED: "Gasto de un mes corregido",
  FINANCE_MONTHLY_EXPENSE_CANCELLED: "Gasto de un mes anulado",
  FINANCE_EXPENSE_CLOSED_PAYMENT_CORRECTED:
    "Pago erróneo de caja cerrada corregido",
  FINANCE_EXPENSE_CASH_PAYMENT_CORRECTED: "Pago registrado corregido",
  FINANCE_EXPENSE_RETURN_RECEIVED: "Devolución de gasto recibida",
  FINANCE_EXPENSE_CORRECTED: "Gasto corregido",
  FINANCE_EXPENSE_CANCELLED: "Gasto anulado",
  FINANCE_RECURRING_CREATED: "Gasto recurrente creado",
  FINANCE_RECURRING_STOPPED: "Gasto recurrente detenido",
  FINANCE_PRODUCT_COST_SET: "Costo de producto actualizado",
  INGREDIENT_CREATED: "Ingrediente creado",
  INGREDIENT_UPDATED: "Ingrediente actualizado",
  PRODUCT_COST_CONFIGURATION_SET: "Costo de producto configurado",
};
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
};
const permissionLabels: Record<string, string> = {
  "orders.cancel": "Cancelar pedidos",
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
export const auditActionLabel = (value: string) =>
  auditLabels[value] ??
  value
    .toLocaleLowerCase("es-AR")
    .replaceAll("_", " ")
    .replace(/^./, (letter) => letter.toUpperCase());
export const auditEntityLabel = (value: string) => entityLabels[value] ?? value;
export const permissionLabel = (value: string | null) =>
  value ? (permissionLabels[value] ?? value) : "—";

export const statusLabels: Record<OrderOperationalStatus, string> = {
  PENDING: "Pendiente",
  IN_PREPARATION: "En preparación",
  READY: "Listo",
  OUT_FOR_DELIVERY: "En reparto",
  DELIVERED: "Entregado",
  CANCELLED: "Cancelado",
};

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  UNPAID: "Impago",
  PARTIALLY_PAID: "Pago parcial",
  PAID: "Pagado",
};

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

export function humanError(error: unknown) {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': /, "")
    : "Ocurrió un error inesperado.";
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

/** Ventas cobradas y vigentes de una caja; evita mezclar cajas históricas. */
export function countPendingCashOrders(orders: readonly OrderDto[], sessionId?: string) {
  if (!sessionId) return 0;
  return orders.filter((order) =>
    (order.cashSessionCreatedId === sessionId || order.cashSessionPaidId === sessionId) &&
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
