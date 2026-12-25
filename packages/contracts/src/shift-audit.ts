import type {
  TableSortRequest,
  CashSessionDto,
  OrderDto,
  OrderType,
} from "./index";

export type ShiftAuditSection = "orders" | "movements" | "deliveries";
export interface ShiftOrderFilters {
  type?: OrderType;
  driverName?: string;
  waiterName?: string;
  method?: string;
  status?: string;
}
export interface ShiftOrderOptions {
  types: OrderType[];
  drivers: string[];
  waiters: string[];
  methods: string[];
  statuses: string[];
}
export interface ShiftAuditInput {
  filters?: ShiftOrderFilters;
  sort?: TableSortRequest;
  cashSessionId: string;
  section: ShiftAuditSection;
  search?: string;
  page?: number;
  pageSize?: number;
}
export interface ShiftOrderAuditInput {
  cashSessionId: string;
  orderId: string;
}
export interface ShiftAuditOrder {
  orderId: string;
  number: number;
  type: OrderType;
  status: string;
  customerName: string | null;
  driverName: string | null;
  waiterName: string | null;
  customerPhone: string | null;
  tableNumber: number | null;
  methods: string[];
  paymentStatus: OrderDto["paymentStatus"];
  totalMinor: number;
  collectedMinor: number;
  reasons: string[];
  deliveryFeeMinor?: number;
  driverPayMinor?: number;
  settlementLabel?: string;
  hasClosingSnapshot?: boolean;
}
export interface ShiftAuditEvent {
  /** Original order charge, not a cash movement for settling a driver or a debt. */
  isCharge?: boolean;
  incident?:
    "discount" | "cancellation" | "payment" | "driver" | "item" | "refund";
  detail?: string;
  status?: string;
  id: string;
  occurredAt: string;
  cashSessionId: string | null;
  sessionNumber: number | null;
  orderId: string | null;
  orderNumber: number | null;
  label: string;
  method: string | null;
  amountMinor: number | null;
  cashEffectMinor: number | null;
  operator: string | null;
  authorizer?: string | null;
  receivedMinor?: number | null;
  reference?: string | null;
  reason: string | null;
}
export interface ShiftAuditDto {
  session: CashSessionDto;
  orders: ShiftAuditOrder[];
  options?: ShiftOrderOptions;
  /** Stable sequence of matching IDs only, with the same ordering as the paged rows. */
  orderIds?: string[];
  movements: ShiftAuditEvent[];
  page: number;
  pageSize: number;
  totalCount: number;
}
export interface ShiftOrderContext {
  sectorName?: string | null;
  settlement?: {
    status: "PENDING" | "SETTLED";
    direction?: "DRIVER_OWES_BUSINESS" | "BUSINESS_OWES_DRIVER";
    amountDueMinor?: number;
    settledAmountMinor?: number;
    settledAt?: string | null;
  } | null;
  account?: { chargedMinor: number; outstandingMinor: number | null } | null;
}
export interface ShiftOrderAuditDto {
  /** Net funds collected for this order in this shift only. */
  collectedMinor: number;
  context?: ShiftOrderContext;
  session: CashSessionDto;
  order: OrderDto;
  /** Copy stored on closing. Legacy shifts with insufficient evidence return null. */
  orderAtClose: OrderDto | null;
  events: ShiftAuditEvent[];
}
