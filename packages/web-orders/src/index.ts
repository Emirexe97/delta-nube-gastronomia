import { validateWebSchedule, type WebSchedule } from "./schedule.js";
export * from "./schedule.js";

/** Checkout snapshots are untrusted quotations, never proof of payment or a sale. */
export interface WebOrderSubmission {
  schemaVersion: 1;
  currency: "ARS";
  customer: { name: string; phone: string };
  fulfillment: { type: "DELIVERY" | "TAKEAWAY"; address?: string; location?: WebPoint };
  items: Array<{
    productRef: string;
    name: string;
    quantity: number;
    /** Final quoted unit price, including the selected options. */
    unitPriceMinor: number;
    options?: Array<{ group: string; name: string }>;
    secondHalfRef?: string;
    selections?: Array<{ slotId: string; productId: string }>;
    notes?: string;
  }>;
  deliveryFeeMinor: number;
  paymentMethod: "CASH" | "TRANSFER" | "OTHER";
  notes?: string;
  requestedFor?: string;
}

export interface WebOrderRecord {
  id: string;
  reference: string;
  storeId: string;
  siteId: string;
  sequence: number;
  createdAt: string;
  receivedAt: string | null;
  status: "PENDING_CONFIRMATION";
  paymentStatus: "UNVERIFIED";
  quotedTotalMinor: number;
  submission: WebOrderSubmission;
}

export interface CreateWebOrderResult {
  order: WebOrderRecord;
  whatsappUrl: string;
}

export interface WebOrderPage {
  orders: WebOrderRecord[];
  nextCursor: number;
  hasMore: boolean;
}

export interface WebCatalogProduct {
  productRef: string;
  name: string;
  category: string;
  takeawayPriceMinor: number;
  deliveryPriceMinor: number;
  /** Sellable units, capped at the checkout limit. Omitted when not counted. */
  availableQuantity?: number;
  half?: { groupRef: string; pricing: "HALF_PLUS_HALF" | "MOST_EXPENSIVE" };
  comboSlots?: Array<{ id: string; name: string; quantity: number; productRefs: string[] }>;
}
export interface WebPoint { latitude: number; longitude: number }
export interface WebDeliveryPolicy extends WebPoint {
  radiusMeters: number;
  includedMeters: number;
  baseFeeMinor: number;
  perKmMinor: number;
  minimumMinor: number;
  freeFromMinor: number | null;
}
export interface WebStorePolicy extends WebSchedule {
  paused: boolean;
  pauseOffline: boolean;
  upsells: Array<{ category: string; productRefs: string[] }>;
  delivery: WebDeliveryPolicy | null;
}
export interface WebOrderUpdate {
  id: string;
  status: "CONFIRMED" | "REJECTED";
  totalMinor?: number;
}
export interface WebCatalogSnapshot { products: WebCatalogProduct[]; policy?: WebStorePolicy }

/** Strict public catalog contract; never include private inventory or cost fields. */
export function parseWebCatalogSnapshot(value: unknown): WebCatalogSnapshot {
  const row = object(value, ["products"], ["policy"], "catalog");
  if (!Array.isArray(row.products) || row.products.length > 5000) return fail("catalog.products");
  const seen = new Set<string>();
  const products = row.products.map((value, index): WebCatalogProduct => {
    const product = object(value, ["productRef", "name", "category", "takeawayPriceMinor", "deliveryPriceMinor"], ["availableQuantity","half","comboSlots"], `catalog.products[${index}]`);
    const productRef = text(product.productRef, 128, "catalog.productRef");
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(productRef) || seen.has(productRef)) return fail("catalog.productRef");
    seen.add(productRef);
    const composition: Pick<WebCatalogProduct, "half" | "comboSlots"> = {};
    if (Object.hasOwn(product, "half")) {
      const half = object(product.half, ["groupRef", "pricing"], [], "mitades");
      if (half.pricing !== "HALF_PLUS_HALF" && half.pricing !== "MOST_EXPENSIVE") return fail("precio mitades");
      composition.half = { groupRef: text(half.groupRef, 128, "grupo"), pricing: half.pricing };
    }
    if (Object.hasOwn(product, "comboSlots")) {
      const slots = product.comboSlots;
      if (composition.half || !Array.isArray(slots) || !slots.length || slots.length > 12) return fail("combo");
      const ids = new Set<string>();
      composition.comboSlots = slots.map(s => {
        const slot = object(s, ["id","name","quantity","productRefs"], [], "grupo de combo");
        const id = text(slot.id, 80, "id de grupo");
        if (ids.has(id) || !Array.isArray(slot.productRefs) || !slot.productRefs.length || slot.productRefs.length > 100) return fail("opciones");
        ids.add(id);
        const productRefs = slot.productRefs.map(ref => text(ref, 128, "opción"));
        if (new Set(productRefs).size !== productRefs.length) return fail("opciones repetidas");
        return { id, name: text(slot.name,80,"nombre de grupo"), quantity: integer(slot.quantity,1,99,"cantidad de grupo"), productRefs };
      });
    }
    return { productRef, name: text(product.name, 120, "catalog.name"), category: text(product.category, 80, "catalog.category"), takeawayPriceMinor: integer(product.takeawayPriceMinor, 0, MAX_MONEY, "catalog.takeawayPriceMinor"), deliveryPriceMinor: integer(product.deliveryPriceMinor, 0, MAX_MONEY, "catalog.deliveryPriceMinor"),
      ...composition,
      ...(Object.hasOwn(product, "availableQuantity") ? { availableQuantity: integer(product.availableQuantity, 1, 100, "catalog.availableQuantity") } : {}) };
  });
  const singles = new Set(products.filter(p => !p.comboSlots).map(p => p.productRef));
  if (products.some(p => p.comboSlots?.some(s => s.productRefs.some(ref => !singles.has(ref))))) return fail("componente no publicado");
  if (!Object.hasOwn(row, "policy")) return { products };
  const policy = parseWebStorePolicy(row.policy);
  if (policy.upsells.some(rule => rule.productRefs.some(ref => !seen.has(ref)))) fail("upsells.productRefs");
  return { products, policy };
}

export class WebOrderValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebOrderValidationError";
  }
}

const MAX_MONEY = 1_000_000_000_000;
const fail = (field: string): never => {
  throw new WebOrderValidationError(`Campo inválido: ${field}`);
};

function object(
  value: unknown,
  required: string[],
  optional: string[],
  field: string,
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return fail(field);
  const row = value as Record<string, unknown>;
  const keys = Object.keys(row);
  if (
    required.some((key) => !Object.hasOwn(row, key)) ||
    keys.some((key) => !required.includes(key) && !optional.includes(key))
  )
    return fail(field);
  return row;
}

function text(
  value: unknown,
  max: number,
  field: string,
  multiline = false,
): string {
  if (typeof value !== "string") return fail(field);
  const result = value.trim();
  const controls = multiline
    ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/
    : /[\x00-\x1f\x7f]/;
  if (!result || result.length > max || controls.test(result))
    return fail(field);
  return result;
}

function integer(
  value: unknown,
  min: number,
  max: number,
  field: string,
): number {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    return fail(field);
  return value;
}

export function parseWebPoint(value: unknown): WebPoint {
  const point = object(value, ["latitude", "longitude"], [], "ubicación");
  return coordinates(point);
}
function coordinates(point: Record<string, unknown>): WebPoint {
  const { latitude, longitude } = point;
  if (typeof latitude !== "number" || !Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
      typeof longitude !== "number" || !Number.isFinite(longitude) || Math.abs(longitude) > 180)
    return fail("ubicación");
  return { latitude, longitude };
}
export function parseWebStorePolicy(value: unknown): WebStorePolicy {
  const row = object(value, ["paused", "pauseOffline", "weeklyHours", "upsells", "delivery"], ["dateExceptions"], "tienda");
  if (typeof row.paused !== "boolean" || typeof row.pauseOffline !== "boolean" ||
      !Array.isArray(row.upsells) || row.upsells.length > 50) return fail("tienda");
  const schedule = { weeklyHours: row.weeklyHours, dateExceptions: row.dateExceptions } as WebSchedule;
  const scheduleError = validateWebSchedule(schedule);
  if (scheduleError) throw new WebOrderValidationError(scheduleError);
  const weeklyHours = schedule.weeklyHours.map(h => {
    object(h, ["day", "open", "close"], [], "horario");
    return { day: h.day, open: h.open, close: h.close };
  });
  const dateExceptions = schedule.dateExceptions?.map(entry => {
    object(entry, ["date", "hours"], [], "excepción");
    const hours = entry.hours.map(h => {
      object(h, ["open", "close"], [], "horario especial");
      return { open: h.open, close: h.close };
    });
    return { date: entry.date, hours };
  });
  const categories = new Set<string>();
  const upsells = row.upsells.map(raw => {
    const rule = object(raw, ["category", "productRefs"], [], "sugerencia");
    const category = text(rule.category, 80, "categoría");
    if (categories.has(category) || !Array.isArray(rule.productRefs) || rule.productRefs.length > 6) return fail("sugerencias");
    categories.add(category);
    const productRefs = rule.productRefs.map(ref => text(ref, 128, "producto"));
    if (new Set(productRefs).size !== productRefs.length || productRefs.some(ref => !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(ref))) return fail("productos sugeridos");
    return { category, productRefs };
  });
  let delivery: WebDeliveryPolicy | null = null;
  if (row.delivery !== null) {
    const d = object(row.delivery, ["latitude", "longitude", "radiusMeters", "includedMeters", "baseFeeMinor", "perKmMinor", "minimumMinor", "freeFromMinor"], [], "envío");
    const radiusMeters = integer(d.radiusMeters, 1, 100000, "radio");
    delivery = {
      ...coordinates(d), radiusMeters,
      includedMeters: integer(d.includedMeters, 0, radiusMeters, "distancia incluida"),
      baseFeeMinor: integer(d.baseFeeMinor, 0, MAX_MONEY, "tarifa base"),
      perKmMinor: integer(d.perKmMinor, 0, MAX_MONEY, "adicional"),
      minimumMinor: integer(d.minimumMinor, 0, MAX_MONEY, "mínimo"),
      freeFromMinor: d.freeFromMinor === null ? null : integer(d.freeFromMinor, 1, MAX_MONEY, "envío gratis"),
    };
    if (delivery.baseFeeMinor + Math.ceil((radiusMeters - delivery.includedMeters) / 1000) * delivery.perKmMinor > MAX_MONEY) return fail("tarifa máxima");
  }
  return { paused: row.paused, pauseOffline: row.pauseOffline, weeklyHours,
    ...(dateExceptions ? { dateExceptions } : {}), upsells, delivery };
}

function iso(value: unknown, field: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    return fail(field);
  return value;
}

/** Strict whitelist + canonical property ordering for durable idempotency hashes. */
export function parseWebOrderSubmission(value: unknown): WebOrderSubmission {
  const row = object(
    value,
    [
      "schemaVersion",
      "currency",
      "customer",
      "fulfillment",
      "items",
      "deliveryFeeMinor",
      "paymentMethod",
    ],
    ["notes", "requestedFor"],
    "pedido",
  );
  if (row.schemaVersion !== 1 || row.currency !== "ARS")
    return fail("schemaVersion/currency");
  const customer = object(row.customer, ["name", "phone"], [], "customer");
  const phone = text(customer.phone, 30, "customer.phone");
  if (
    !/^\+?[\d ()-]+$/.test(phone) ||
    !/^\d{8,15}$/.test(phone.replace(/\D/g, ""))
  )
    return fail("customer.phone");
  const fulfillment = object(
    row.fulfillment,
    ["type"],
    ["address", "location"],
    "fulfillment",
  );
  if (fulfillment.type !== "DELIVERY" && fulfillment.type !== "TAKEAWAY")
    return fail("fulfillment.type");
  const delivery = fulfillment.type === "DELIVERY";
  if (!delivery && (Object.hasOwn(fulfillment, "address") || Object.hasOwn(fulfillment, "location")))
    return fail("fulfillment.address");
  if (!Array.isArray(row.items) || !row.items.length || row.items.length > 50)
    return fail("items");
  const items = row.items.map((value, index) => {
    const field = `items[${index}]`;
    const item = object(
      value,
      ["productRef", "name", "quantity", "unitPriceMinor"],
      ["options", "notes", "secondHalfRef", "selections"],
      field,
    );
    const productRef = text(item.productRef, 128, `${field}.productRef`);
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(productRef))
      return fail(`${field}.productRef`);
    const composition: Pick<WebOrderSubmission["items"][number], "secondHalfRef" | "selections"> = {};
    if (Object.hasOwn(item, "secondHalfRef")) {
      const other = text(item.secondHalfRef, 128, "segunda mitad");
      if (other === productRef || !/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(other) || Object.hasOwn(item, "options")) return fail("segunda mitad");
      composition.secondHalfRef = other;
    }
    if (Object.hasOwn(item, "selections")) {
      if (composition.secondHalfRef || Object.hasOwn(item, "options") || !Array.isArray(item.selections) || !item.selections.length || item.selections.length > 12) return fail("combo");
      const ids = new Set<string>();
      composition.selections = item.selections.map(raw => {
        const selection = object(raw, ["slotId","productId"], [], "selección");
        const slotId = text(selection.slotId,80,"grupo"), productId = text(selection.productId,128,"producto");
        if (ids.has(slotId) || !/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/.test(productId)) return fail("selección");
        ids.add(slotId);
        return { slotId, productId };
      });
    }
    let options: Array<{ group: string; name: string }> | undefined;
    if (Object.hasOwn(item, "options")) {
      if (!Array.isArray(item.options) || item.options.length > 20)
        return fail(`${field}.options`);
      options = item.options.map((value) => {
        const option = object(value, ["group", "name"], [], `${field}.options`);
        return {
          group: text(option.group, 80, `${field}.options.group`),
          name: text(option.name, 120, `${field}.options.name`),
        };
      });
    }
    return {
      productRef,
      name: text(item.name, 120, `${field}.name`),
      quantity: integer(item.quantity, 1, composition.secondHalfRef || composition.selections ? 99 : 100, `${field}.quantity`),
      ...composition,
      unitPriceMinor: integer(
        item.unitPriceMinor,
        0,
        MAX_MONEY,
        `${field}.unitPriceMinor`,
      ),
      ...(options !== undefined ? { options } : {}),
      ...(Object.hasOwn(item, "notes")
        ? { notes: text(item.notes, 500, `${field}.notes`, true) }
        : {}),
    };
  });
  if (
    row.paymentMethod !== "CASH" &&
    row.paymentMethod !== "TRANSFER" &&
    row.paymentMethod !== "OTHER"
  )
    return fail("paymentMethod");
  const deliveryFeeMinor = integer(
    row.deliveryFeeMinor,
    0,
    MAX_MONEY,
    "deliveryFeeMinor",
  );
  if (!delivery && deliveryFeeMinor !== 0) return fail("deliveryFeeMinor");
  const result: WebOrderSubmission = {
    schemaVersion: 1,
    currency: "ARS",
    customer: { name: text(customer.name, 120, "customer.name"), phone },
    fulfillment: {
      type: fulfillment.type,
      ...(delivery
        ? {
            ...(Object.hasOwn(fulfillment, "location") ? { location: parseWebPoint(fulfillment.location) } : {}),
            address: text(
              fulfillment.address,
              500,
              "fulfillment.address",
              true,
            ),
          }
        : {}),
    },
    items,
    deliveryFeeMinor,
    paymentMethod: row.paymentMethod as WebOrderSubmission["paymentMethod"],
    ...(Object.hasOwn(row, "notes")
      ? { notes: text(row.notes, 1000, "notes", true) }
      : {}),
    ...(Object.hasOwn(row, "requestedFor")
      ? { requestedFor: iso(row.requestedFor, "requestedFor") }
      : {}),
  };
  quotedTotalMinor(result);
  return result;
}

/** Arithmetic consistency only: these prices still require merchant verification. */
export function quotedTotalMinor(order: WebOrderSubmission): number {
  let total = integer(order.deliveryFeeMinor, 0, MAX_MONEY, "deliveryFeeMinor");
  for (const item of order.items) {
    total +=
      integer(item.unitPriceMinor, 0, MAX_MONEY, "unitPriceMinor") *
      integer(item.quantity, 1, 100, "quantity");
    integer(total, 0, MAX_MONEY, "quotedTotalMinor");
  }
  return total;
}

export function createWhatsAppUrl(
  phone: string,
  order: WebOrderSubmission,
  reference: string,
): string {
  if (!/^\d{8,15}$/.test(phone)) return fail("whatsappNumber");
  const safe = parseWebOrderSubmission(order);
  const money = (minor: number) =>
    new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency: "ARS",
    }).format(minor / 100);
  const message = [
    `Solicitud ${text(reference, 64, "reference")} — pendiente de confirmación`,
    `Cliente: ${safe.customer.name} · ${safe.customer.phone}`,
    safe.fulfillment.type === "DELIVERY"
      ? `Envío: ${safe.fulfillment.address}`
      : "Para retirar",
    ...(safe.requestedFor ? [`Fecha solicitada: ${safe.requestedFor}`] : []),
    ...safe.items.flatMap((item) => [
      `${item.quantity} × ${item.name} — ${money(item.unitPriceMinor * item.quantity)}`,
      ...(item.options ?? []).map(
        (option) => `  ${option.group}: ${option.name}`,
      ),
      ...(item.notes ? [`  Nota: ${item.notes}`] : []),
    ]),
    `Envío: ${money(safe.deliveryFeeMinor)}`,
    `Total cotizado: ${money(quotedTotalMinor(safe))}`,
    `Forma de pago: ${{ CASH: "Efectivo", TRANSFER: "Transferencia", OTHER: "A coordinar" }[safe.paymentMethod]} (sin verificar)`,
    ...(safe.notes ? [`Observaciones: ${safe.notes}`] : []),
    "El negocio debe confirmar disponibilidad, importe y pago.",
  ].join("\n");
  const url = new URL(`https://wa.me/${phone}`);
  url.searchParams.set("text", message);
  return url.toString();
}

export function parseWebOrderRecord(value: unknown): WebOrderRecord {
  const row = object(
    value,
    [
      "id",
      "reference",
      "storeId",
      "siteId",
      "sequence",
      "createdAt",
      "receivedAt",
      "status",
      "paymentStatus",
      "quotedTotalMinor",
      "submission",
    ],
    [],
    "order",
  );
  const submission = parseWebOrderSubmission(row.submission);
  if (
    row.status !== "PENDING_CONFIRMATION" ||
    row.paymentStatus !== "UNVERIFIED" ||
    row.quotedTotalMinor !== quotedTotalMinor(submission)
  )
    return fail("order.status/paymentStatus/quotedTotalMinor");
  const id = text(row.id, 64, "order.id");
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id))
    return fail("order.id");
  return {
    id,
    reference: text(row.reference, 64, "order.reference"),
    storeId: text(row.storeId, 64, "order.storeId"),
    siteId: text(row.siteId, 64, "order.siteId"),
    sequence: integer(
      row.sequence,
      1,
      Number.MAX_SAFE_INTEGER,
      "order.sequence",
    ),
    createdAt: iso(row.createdAt, "order.createdAt"),
    receivedAt:
      row.receivedAt === null ? null : iso(row.receivedAt, "order.receivedAt"),
    status: "PENDING_CONFIRMATION",
    paymentStatus: "UNVERIFIED",
    quotedTotalMinor: quotedTotalMinor(submission),
    submission,
  };
}

export { WebOrdersClient, WebOrdersHttpError } from "./client.js";
