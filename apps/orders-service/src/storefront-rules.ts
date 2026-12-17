import { webScheduleStatus } from "@gastronomy/web-orders";
import type {
  WebCatalogSnapshot,
  WebDeliveryPolicy,
  WebOrderSubmission,
  WebPoint,
  WebStorePolicy,
} from "@gastronomy/web-orders";

/** Price and inventory checks share one catalog version under BEGIN IMMEDIATE.
 * Count in half units so two pizza halves and a standalone item cannot
 * independently spend the same published capacity. This is not a reservation. */
export function matchesCatalog(
  snapshot: WebCatalogSnapshot,
  order: WebOrderSubmission,
  checkNames: boolean,
) {
  const products = new Map(snapshot.products.map((p) => [p.productRef, p]));
  const consumed = new Map<string, number>();
  function consume(ref: string, halves: number) {
    const product = products.get(ref);
    if (!product) return false;
    const next = (consumed.get(ref) ?? 0) + halves;
    consumed.set(ref, next);
    return (
      product.availableQuantity === undefined ||
      next <= product.availableQuantity * 2
    );
  }
  const key =
    order.fulfillment.type === "DELIVERY"
      ? "deliveryPriceMinor"
      : "takeawayPriceMinor";
  for (const item of order.items) {
    const product = products.get(item.productRef);
    if (!product || (checkNames && product.name !== item.name)) return false;
    let price = product[key];
    if (item.secondHalfRef) {
      const other = products.get(item.secondHalfRef);
      if (
        !product.half ||
        !other?.half ||
        product.category !== other.category ||
        product.half.groupRef !== other.half.groupRef ||
        product.half.pricing !== other.half.pricing ||
        !consume(item.productRef, item.quantity) ||
        !consume(item.secondHalfRef, item.quantity)
      )
        return false;
      price =
        product.half.pricing === "MOST_EXPENSIVE"
          ? Math.max(price, other[key])
          : Math.round((price + other[key]) / 2);
    } else if (product.comboSlots) {
      if (
        !item.selections ||
        item.selections.length !== product.comboSlots.length
      )
        return false;
      for (const slot of product.comboSlots) {
        const selected = item.selections.find((s) => s.slotId === slot.id);
        if (
          !selected ||
          !slot.productRefs.includes(selected.productId) ||
          !consume(selected.productId, item.quantity * slot.quantity * 2)
        )
          return false;
      }
    } else if (item.selections || !consume(item.productRef, item.quantity * 2))
      return false;
    if (item.unitPriceMinor !== price) return false;
  }
  return true;
}

// A circular delivery area, not driving distance. Keep this pure: the exact
// same function is bundled into the public checkout. Never trust its result there.
export function deliveryQuote(
  policy: WebDeliveryPolicy,
  point: WebPoint,
  subtotalMinor: number,
) {
  const radians = Math.PI / 180;
  const a =
    Math.sin(((point.latitude - policy.latitude) * radians) / 2) ** 2 +
    Math.cos(policy.latitude * radians) *
      Math.cos(point.latitude * radians) *
      Math.sin(((point.longitude - policy.longitude) * radians) / 2) ** 2;
  const meters = Math.ceil(
    12742000 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, a)))),
  );
  if (meters > policy.radiusMeters)
    return { meters, feeMinor: 0, valid: false, reason: "coverage" };
  if (subtotalMinor < policy.minimumMinor)
    return { meters, feeMinor: 0, valid: false, reason: "minimum" };
  const extraKm = Math.ceil(Math.max(0, meters - policy.includedMeters) / 1000);
  const free =
    policy.freeFromMinor !== null && subtotalMinor >= policy.freeFromMinor;
  return {
    meters,
    valid: true,
    feeMinor: free ? 0 : policy.baseFeeMinor + policy.perKmMinor * extraKm,
    reason: "",
  };
}

export function orderAcceptance(
  policy: WebStorePolicy | undefined,
  lastConnection: number,
  now = Date.now(),
) {
  if (policy?.paused)
    return {
      accepting: false,
      reason: "El local pausó los pedidos por el momento.",
    };
  if (policy?.pauseOffline && now - lastConnection > 90_000)
    return {
      accepting: false,
      reason: "El local no tiene conexión. Volvé a intentar en unos minutos.",
    };
  if (policy) {
    const status = webScheduleStatus(policy, now);
    if (!status.open)
      return {
        accepting: false,
        reason: "Estamos fuera del horario de pedidos. " +
          (status.next ? "Volvemos a abrir " + status.next + " (hora argentina). " : "") +
          "Podés seguir mirando la carta.",
      };
  }
  return { accepting: true, reason: "" };
}
