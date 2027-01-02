import type { CreateOrderInput, OrderDto } from "@gastronomy/contracts";
import type { Operation } from "./operation-desk";

export type CatalogStart = {
  task: Operation & { newType: "TAKEAWAY" | "DELIVERY" };
  onMode(type: "TAKEAWAY" | "DELIVERY"): void;
  onDetails(): void;
  onCreated(id: string, error?: string): void;
};

// Browsing products (including variants and combos) must not consume an order
// number. The preview is local only; every write below uses the real draft ID.
export function prepareCatalogStart(task: CatalogStart["task"], sessionId: string, delayMinutes: number) {
  const customer = task.initialCustomer;
  const address = task.newType === "DELIVERY" ? customer?.addresses[0] : undefined;
  const now = new Date().toISOString();
  const preview: OrderDto = {
    id: task.id, number: 0, type: task.newType, lifecycleStatus: "DRAFT",
    operationalStatus: "PENDING", paymentStatus: "UNPAID", cashSessionCreatedId: sessionId,
    cashSessionPaidId: null, tableId: null, tableNumber: null, customerId: customer?.id ?? null,
    customerNameSnapshot: customer?.name ?? null, customerPhoneSnapshot: customer?.phone ?? null,
    deliveryAddressSnapshot: address?.address ?? null, deliveryAddressNotesSnapshot: address?.notes ?? null,
    deliveryFeeMinor: address?.deliveryFeeMinor ?? 0, promisedAt: null, scheduled: false,
    waiterUserId: null, waiterName: null, driverUserId: null, driverName: null,
    collectedByDriver: false, notes: null, subtotalMinor: 0, discountMinor: 0,
    depositMinor: 0, totalMinor: 0, paidMinor: 0, printedAt: null, printCount: 0,
    createdAt: now, updatedAt: now, items: [], payments: [],
  };
  let creation: Promise<OrderDto> | undefined;
  let draftId: string | undefined;
  let request: CreateOrderInput | undefined;
  return {
    preview,
    get draftId() { return draftId; },
    async add<T extends { orderId: string }>(input: T, write: (input: T) => Promise<OrderDto>) {
      if (input.orderId !== task.id || !sessionId) throw new Error("Revisá la caja antes de cargar el pedido.");
      request ??= {
        type: task.newType, cashSessionId: sessionId, idempotencyKey: crypto.randomUUID(),
        customerId: customer?.id ?? null, customerName: customer?.name ?? null, customerPhone: customer?.phone ?? null,
        customerAddressId: address?.id ?? null, deliveryAddress: address?.address ?? null,
        deliveryFeeMinor: preview.deliveryFeeMinor,
        promisedAt: new Date(Date.now() + delayMinutes * 60_000).toISOString(), scheduled: false,
      };
      creation ??= window.gastronomy.createOrder(request).catch(error => {
        creation = undefined;
        throw error;
      });
      const draft = await creation;
      draftId = draft.id;
      return write({ ...input, orderId: draft.id });
    },
  };
}
