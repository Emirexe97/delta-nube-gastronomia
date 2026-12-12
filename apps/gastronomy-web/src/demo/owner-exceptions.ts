import type {
  BootstrapDto,
  OwnerExceptionsDto,
  OwnerExceptionsInput,
  OwnerExceptionItemDto,
  AuditEntryDto,
  CashSessionDto,
  OrderDto,
} from "@gastronomy/contracts";

type DemoState = {
  data: BootstrapDto;
  audit: AuditEntryDto[];
  movements: Array<{
    id: string;
    sessionId: string;
    type: string;
    amountMinor: number;
    orderId: string | null;
    reason: string | null;
    createdAt: string;
  }>;
  historicalSessions: CashSessionDto[];
};
const bucket = (items: OwnerExceptionItemDto[]) => ({
  count: items.length,
  amountMinor: items.reduce((n, x) => n + x.amountMinor, 0),
  items,
});
/** Use the demo's actual persisted state shape (not SQL-shaped aliases). */
export function buildDemoOwnerExceptions(
  state: DemoState,
  input: OwnerExceptionsInput,
): OwnerExceptionsDto {
  const orders = state.data.orders;
  const sessions = [
    ...state.historicalSessions,
    ...(state.data.cashSession ? [state.data.cashSession] : []),
  ];
  const sessionDate = new Map(sessions.map((s) => [s.id, s.businessDate]));
  const orderMap = new Map<string, OrderDto>(orders.map((o) => [o.id, o]));
  const orderDate = (o: OrderDto) =>
    sessionDate.get(o.cashSessionCreatedId) ?? o.createdAt.slice(0, 10);
  const range = (date: string) =>
    date >= input.dateFrom && date <= input.dateTo;
  const discounts = orders
    .filter(
      (o) =>
        o.discountMinor > 0 &&
        o.lifecycleStatus === "CONFIRMED" &&
        o.operationalStatus !== "CANCELLED" &&
        range(orderDate(o)),
    )
    .map((o) => ({
      id: "discount:" + o.id,
      orderId: o.id,
      orderNumber: o.number,
      businessDate: orderDate(o),
      amountMinor: o.discountMinor,
      reason:
        [...state.audit]
          .filter(
            (e) => e.entityId === o.id && e.action === "DESCUENTO_APLICADO",
          )
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp))[0]?.reason ??
        null,
      detail: "Descuento de pedido (no incluye descuentos de línea)",
    }));
  const refunds = state.movements
    .filter(
      (m) =>
        m.type === "REFUND" &&
        m.orderId &&
        !m.reason?.startsWith("Vuelto cobro pedido #") &&
        range(sessionDate.get(m.sessionId) ?? m.createdAt.slice(0, 10)),
    )
    .map((m) => {
      const o = orderMap.get(m.orderId!);
      return o
        ? {
            id: m.id,
            orderId: o.id,
            orderNumber: o.number,
            businessDate:
              sessionDate.get(m.sessionId) ?? m.createdAt.slice(0, 10),
            amountMinor: m.amountMinor,
            reason: m.reason,
            detail: "Devolución comercial",
          }
        : null;
    })
    .filter((item): item is OwnerExceptionItemDto => item !== null);
  const canceled = state.audit
    .filter(
      (e) =>
        e.action === "PEDIDO_CANCELADO" &&
        range(e.businessDate ?? e.timestamp.slice(0, 10)),
    )
    .map((e) => {
      const o = orderMap.get(e.entityId);
      return o
        ? {
            id: e.id,
            orderId: o.id,
            orderNumber: o.number,
            businessDate: e.businessDate ?? e.timestamp.slice(0, 10),
            amountMinor: o.totalMinor,
            reason: e.reason,
            detail: "Pedido cancelado; importe nominal, no fue un cobro",
          }
        : null;
    })
    .filter((item): item is OwnerExceptionItemDto => item !== null);
  return {
    dateFrom: input.dateFrom,
    dateTo: input.dateTo,
    discounts: bucket(discounts),
    refunds: bucket(refunds),
    voids: bucket(canceled),
  };
}
