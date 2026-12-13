import type { OrderDto, OrderIntake } from "@gastronomy/contracts";

export type IntakeChannel = OrderIntake["channel"];
export interface IntakeFormSnapshot {
  channel: IntakeChannel;
  selectedType: "TAKEAWAY" | "DELIVERY";
  customerId: string | null;
  customerAddressId: string | null;
  name: string;
  phone: string;
  address: string;
  driverUserId: string;
  delay: string;
  scheduleMode: "QUICK" | "SCHEDULED";
  timingChanged: boolean;
  scheduledAt: string;
  fee: string;
  notes: string;
}

export type IntakeOrder = OrderDto;

const CHANNEL_LABELS: Record<IntakeChannel, string> = {
  PHONE: "Teléfono",
  WHATSAPP: "WhatsApp",
  COUNTER: "Mostrador",
  MOBILE: "Móvil",
};

export function channelLabel(channel: IntakeChannel) {
  return CHANNEL_LABELS[channel];
}

export function intakeChannel(order: IntakeOrder): IntakeChannel {
  return order.intake?.channel ?? "COUNTER";
}

export function isIntakeDraft(order: OrderDto): order is IntakeOrder {
  return (
    order.lifecycleStatus === "DRAFT" &&
    (order.type === "TAKEAWAY" || order.type === "DELIVERY")
  );
}

export function sortIntakeDrafts(orders: OrderDto[]) {
  return orders
    .filter(isIntakeDraft)
    .sort(
      (a, b) =>
        Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
        a.number - b.number,
    );
}

export function elapsedLabel(createdAt: string, now: number) {
  const minutes = Math.max(
    0,
    Math.floor((now - Date.parse(createdAt)) / 60_000),
  );
  if (minutes < 1) return "recién";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function isIntakeOverdue(order: IntakeOrder, now: number) {
  const promised = order.promisedAt ? Date.parse(order.promisedAt) : NaN;
  return (
    (Number.isFinite(promised) && promised < now) ||
    now - Date.parse(order.createdAt) >= 10 * 60_000
  );
}

/** Formats incomplete client details without showing an empty/anonymous tab. */
export function intakeTitle(order: IntakeOrder) {
  return (
    order.customerNameSnapshot?.trim() ||
    order.customerPhoneSnapshot?.trim() ||
    `Pedido #${order.number}`
  );
}

export function duplicatePhoneGroups(orders: IntakeOrder[]) {
  const byPhone = new Map<string, IntakeOrder[]>();
  for (const order of orders) {
    let phone = (order.customerPhoneSnapshot ?? "").replace(/\D/g, "");
    if (phone.startsWith("549")) phone = phone.slice(3);
    else if (phone.startsWith("54")) phone = phone.slice(2);
    if (phone.startsWith("0")) phone = phone.slice(1);
    if (phone.length < 6) continue;
    const rows = byPhone.get(phone) ?? [];
    rows.push(order);
    byPhone.set(phone, rows);
  }
  return [...byPhone.values()].filter((rows) => rows.length > 1);
}
