import type { ImportProductsInput } from "./catalog-import";
import type { ShiftAuditDto, ShiftAuditInput, ShiftOrderAuditDto, ShiftOrderAuditInput } from "./shift-audit";
import type { DeliveryShipmentsDto, DeliveryShipmentsInput } from "./delivery-shipments";
import type { OwnerExceptionsDto, OwnerExceptionsInput } from "./owner-exceptions";
export type * from "./shift-audit";
export type * from "./delivery-shipments";
export type * from "./owner-exceptions";
import type { FinanceInsightsDto } from "./finance-insights";
import type { FinanceBooksInput, FinanceBooksDto, FinanceEntryInput, FinanceBookEvent } from "./finance-books";
export type * from "./finance-insights";
export type * from "./finance-books";
export * from "./owner-pace";
export { assertOwnerPeriod } from "./owner-period-range";
import type { OwnerPaceDto, OwnerPaceInput } from "./owner-pace";
import type { DiningPerformanceDto, DiningPerformanceInput, SetDiningGuestsInput } from "./owner-dining";
export type * from "./owner-dining";
export { summarizeDiningPerformance } from "./owner-dining";

export const GASTRONOMY_PORTAL_URL = "https://gastronomia.deltanubeweb.com/";

export interface TableSortRequest {
  column: string;
  direction: "ascending" | "descending";
}
export const GASTRONOMY_REGISTER_URL = `${GASTRONOMY_PORTAL_URL}registro/`;
export const GASTRONOMY_RECOVER_URL = `${GASTRONOMY_PORTAL_URL}recuperar/`;
export const GASTRONOMY_SUBSCRIBE_URL = "https://deltanubeweb.com/gastronomia/#contacto";

export type Id = string;
export type IsoDateTime = string;
export type BusinessDate = string;
export type MoneyMinor = number;

export type LicenseState =
  | "DEVELOPMENT"
  | "NOT_CONFIGURED"
  | "UNACTIVATED"
  | "ACTIVE"
  | "GRACE"
  | "EXPIRED"
  | "SUSPENDED"
  | "INVALID"
  | "CLOCK_ROLLBACK";
export type BusinessSessionState = "SIGNED_OUT" | "SIGNED_IN" | "LEGACY";
export interface SubscriptionTransferDto {
  amountCents: number;
  holder: string;
  bank: string;
  alias: string | null;
  accountNumber: string | null;
}
export interface LicenseStatusDto {
  /** Monthly ARS offer from the authority; only visible to an eligible signed-in business. */
  transferSettings?: SubscriptionTransferDto;
  account?: { email: string } | null;
  /** POS identity is independent of entitlement; present in Electron. */
  businessSession?: BusinessSessionState;
  state: LicenseState;
  canOperate: boolean;
  installationId: string;
  businessName: string | null;
  paidThrough: IsoDateTime | null;
  graceUntil: IsoDateTime | null;
  trial?: { startedAt: IsoDateTime; endsAt: IsoDateTime } | null;
  deviceTransferred?: boolean;
  deviceSupportCode?: string;
  lastVerifiedAt: IsoDateTime | null;
  verificationOverdue: boolean;
  /** The last online attempt failed; the current status is based on the local lease. */
  verificationFailed?: boolean;
  message: string;
  enrollment?: {
    requestId: string | null;
    status: "PENDING" | "APPROVED" | "REJECTED" | null;
    keyFingerprint: string | null;
    businessName?: string;
  };
}

export const AUDIT_FILTER_ACTIONS = [
  "OPERATOR_IDENTIFIED",
  "OPERATOR_LOCKED",
  "CASH_OPENED",
  "CASH_INCOME",
  "CASH_EXPENSE",
  "CASH_WITHDRAWAL",
  "CASH_ADJUSTMENT",
  "CASH_CLOSED",
  "CASH_FORCE_CLOSED",
  "ORDER_ITEM_PRICE_OVERRIDDEN",
  "ORDER_EDITED_AFTER_PRINT",
  "PRINT_RECEIPT_CONFIRMED",
  "ORDER_ITEM_REMOVED",
  "ORDER_MODIFIER_REMOVED",
  "ORDER_DISCOUNT_APPLIED",
  "ORDER_DEPOSIT_APPLIED",
  "PAYMENT_REFUNDED",
  "ORDER_PAYMENT_VOIDED",
  "ORDER_REOPENED",
  "ORDER_CANCELLED",
  "ORDER_SERVED",
  "ORDER_TABLE_CHANGED",
  "CUSTOMER_ARCHIVED",
  "CUSTOMER_ACCOUNT_ADJUSTED",
  "CUSTOMER_MERGED",
  "CUSTOMER_MERGE_RECEIVED",
  "CATEGORY_DELETED",
  "PRODUCT_DELETED",
  "PRODUCT_UPDATED",
  "PRODUCT_COMBO_CONFIGURED",
  "ORDER_COMBO_ADDED",
  "ORDER_REPEATED",
  "PRODUCTS_BULK_UPDATED",
  "PRICE_BOOK_CREATED",
  "PRICE_BOOK_UPDATED",
  "PRICE_BOOKS_ASSIGNED",
  "STOCK_ADJUSTED",
  "PURCHASE_METADATA_CORRECTED",
  "PURCHASE_ITEM_QUANTITY_CORRECTED",
  "PURCHASE_ITEM_COST_CORRECTED",
  "PURCHASE_CANCELLED",
  "PURCHASE_ITEM_PRODUCT_CORRECTED",
  "USER_CREATED",
  "DRIVER_CREATED",
  "USER_UPDATED",
  "USER_DELETED",
  "DELIVERY_SETTLED",
  "CASH_REVERSED",
  "DELIVERY_SETTLEMENT_REVERSED",
  "TABLE_DELETED",
  "TABLE_SECTOR_DELETED",
  "SETTINGS_UPDATED",
  "FINANCE_EXPENSE_CREATED",
  "FINANCE_BOOK_ENTRY",
  "FINANCE_EXPENSE_PAID",
  "FINANCE_EXPENSE_PAYMENT_UNMARKED",
  "FINANCE_EXPENSE_CASH_PAYMENT_CORRECTED",
  "FINANCE_EXPENSE_CLOSED_PAYMENT_CORRECTED",
  "FINANCE_MONTHLY_EXPENSE_CORRECTED",
  "FINANCE_MONTHLY_EXPENSE_CANCELLED",
  "FINANCE_EXPENSE_RETURN_RECEIVED",
  "FINANCE_EXPENSE_CORRECTED",
  "FINANCE_EXPENSE_CANCELLED",
  "FINANCE_RECURRING_CREATED",
  "FINANCE_RECURRING_STOPPED",
  "FINANCE_PRODUCT_COST_SET",
] as const;

export type OrderType = "DINE_IN" | "TAKEAWAY" | "DELIVERY";
export type OrderOperationalStatus =
  | "PENDING"
  | "IN_PREPARATION"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";
export type PaymentStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID";
export type OrderLifecycleStatus = "DRAFT" | "CONFIRMED";
export type CashSessionStatus = "OPEN" | "CLOSED";
export type CashMovementType =
  | "OPENING"
  | "SALE"
  | "SALE_VOID"
  | "INCOME"
  | "EXPENSE"
  | "WITHDRAWAL"
  | "REFUND"
  | "ADJUSTMENT"
  | "CLOSING";
export type HalfAndHalfPricingMode = "HALF_PLUS_HALF" | "MOST_EXPENSIVE";
export type ModifierScope = "FULL_PIZZA" | "FIRST_HALF" | "SECOND_HALF";
export type PrinterMode = "SYSTEM_DIALOG" | "SYSTEM_DIRECT" | "ESC_POS";
// Keep the persisted thermal IDs; older installations need no settings migration.
export type PrinterPaperWidth = keyof typeof PRINTER_PAPER_PRESETS;

export interface PrinterPaperPreset {
  label: string;
  kind: "roll" | "sheet";
  pageWidthMm: number;
  pageHeightMm: number | null;
  marginMm: number;
  defaultCharsPerLine: number;
}

export const PRINTER_PAPER_PRESETS = {
  "58mm": { label: "Rollo térmico 57/58 mm", kind: "roll", pageWidthMm: 58, pageHeightMm: null, marginMm: 2, defaultCharsPerLine: 32 },
  "80mm": { label: "Rollo térmico 80 mm", kind: "roll", pageWidthMm: 72, pageHeightMm: null, marginMm: 1.5, defaultCharsPerLine: 42 },
  A5: { label: "Hoja A5 (148 × 210 mm)", kind: "sheet", pageWidthMm: 148, pageHeightMm: 210, marginMm: 10, defaultCharsPerLine: 48 },
  A4: { label: "Hoja A4 (210 × 297 mm)", kind: "sheet", pageWidthMm: 210, pageHeightMm: 297, marginMm: 12, defaultCharsPerLine: 64 },
} as const satisfies Record<string, PrinterPaperPreset>;

export function isPrinterPaperWidth(value: unknown): value is PrinterPaperWidth {
  return typeof value === "string" && Object.hasOwn(PRINTER_PAPER_PRESETS, value);
}

export function getPrinterPaperPreset(paper: PrinterPaperWidth): PrinterPaperPreset {
  if (!isPrinterPaperWidth(paper)) throw new Error("Elegí un formato de papel válido.");
  return PRINTER_PAPER_PRESETS[paper];
}

export interface PrinterProfileDto {
  profileName: string;
  deviceName: string;
  mode: PrinterMode;
  /** When true, paperWidth is the fallback, not a forced size. Absent in older profiles. */
  autoPaper?: boolean;
  paperWidth: PrinterPaperWidth;
  charsPerLine: number;
  copies: number;
  cutter: boolean;
  cutMode: "FULL" | "PARTIAL";
  feedLinesBeforeCut: number;
}

export const KITCHEN_PRODUCT_FONT_PERCENTS = [100, 125, 150, 175, 200] as const;
export const KITCHEN_TOP_SPACINGS_MM = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50] as const;

export interface ReceiptTemplateDto {
  kitchenHeader: string;
  kitchenFooter: string;
  /** Legacy templates default to 100%. */
  kitchenProductFontPercent?: number;
  /** Millimeters before the first kitchen text; legacy templates default to 0. */
  kitchenTopSpacingMm?: number;
  title: string;
  subtitle: string;
  footer: string;
  nonFiscalLegend: string;
  showOrderNumber: boolean;
  showDate: boolean;
  showTable: boolean;
  showWaiter: boolean;
  showCustomer: boolean;
  showItemQuantity: boolean;
  showItemUnitPrice: boolean;
  showItemTotal: boolean;
  showPaymentSummary: boolean;
}

export interface PrintingSettingsDto {
  terminalLabel: string;
  kitchen: PrinterProfileDto;
  bill: PrinterProfileDto;
  receiptTemplate: ReceiptTemplateDto;
}

export interface AppSettingsDto {
  businessName: string;
  currency: "ARS";
  halfAndHalfPricingMode: HalfAndHalfPricingMode;
  stockEnabled: boolean;
  maxConcurrentCashSessions: number;
  allowCloseWithPendingOrders: boolean;
  touchProductPanelEnabled: boolean;
  deliverySettlementEnabled: boolean;
  /** Whether delivery fees belong to the driver; absent legacy values mean true. */
  deliveryFeeBelongsToDriver?: boolean;
  /** Whether new half-and-half pizzas can be added; absent legacy values mean true. */
  halfAndHalfEnabled?: boolean;
  deliveryDriverPaymentMode?: "ON_ORDER_PAYMENT" | "ACCUMULATED";
  enabledOrderStatuses: OrderOperationalStatus[];
  quickDelayMinutes: number[];
  modules: {
    diningRoom: boolean;
    takeaway: boolean;
    delivery: boolean;
    modifiers: boolean;
    discounts: boolean;
    advancedStatuses: boolean;
  };
  printing: PrintingSettingsDto;
}

export interface UserDto {
  id: Id;
  staffNumber: number;
  fullName: string;
  roleCode: "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "DELIVERY_DRIVER";
  roleName: string;
  permissions: string[];
  active: boolean;
}

export interface OperatorSessionDto {
  locked: boolean;
  identified: boolean;
  operators: Pick<UserDto, "id" | "staffNumber" | "fullName" | "roleName">[];
}

export interface HalfAndHalfGroupDto {
  id: Id;
  name: string;
  pricingMode?: HalfAndHalfPricingMode;
}

export interface CategoryHalfAndHalfConfig {
  halfAndHalfGroups?: HalfAndHalfGroupDto[];
  defaultHalfAndHalfGroupId?: Id | null;
}

export type HalfAndHalfAssignment =
  | { mode: "INHERIT" }
  | { mode: "GROUP"; groupId: Id }
  | { mode: "DISABLED" };

export interface CategoryDto extends CategoryHalfAndHalfConfig {
  id: Id;
  name: string;
  sortOrder: number;
  active: boolean;
  stockControlEnabled: boolean;
}

export type PriceChannel = "SALON" | "TAKEAWAY" | "DELIVERY";
export const PRICE_BOOK_ROUNDING_INCREMENT_MINOR_VALUES = [1, 1000, 10000, 100000] as const;
export type PriceBookRoundingIncrementMinor = typeof PRICE_BOOK_ROUNDING_INCREMENT_MINOR_VALUES[number];
export function isPriceBookRoundingIncrementMinor(value: unknown): value is PriceBookRoundingIncrementMinor {
  return typeof value === "number" && PRICE_BOOK_ROUNDING_INCREMENT_MINOR_VALUES.includes(value as PriceBookRoundingIncrementMinor);
}
export interface PriceBookDto {
  id: Id;
  name: string;
  adjustmentBps: number;
  isBase: boolean;
  roundingIncrementMinor?: PriceBookRoundingIncrementMinor;
}
export interface PriceBooksDto {
  books: PriceBookDto[];
  assignments: Record<PriceChannel, Id>;
}
export interface ProductPriceBookDto {
  baseMinor: MoneyMinor;
  overrides: Record<Id, MoneyMinor>;
}
export interface SavePriceBookInput {
  id?: Id;
  name: string;
  adjustmentBps: number;
  reason: string;
  authorizerPin: string;
  roundingIncrementMinor?: PriceBookRoundingIncrementMinor;
  /** Patch keyed by product id: fixed minor-unit price, or null to clear. */
  productOverrides?: Record<Id, number | null>;
}
export interface AssignPriceBooksInput {
  assignments: Record<PriceChannel, Id>;
  reason: string;
  authorizerPin: string;
}

export interface ProductPriceDto {
  priceListId: Id;
  priceListCode: string;
  amountMinor: MoneyMinor;
}

export interface ProductKitchenSettings {
  /** Enabled by default for legacy products and imports. */
  printInKitchen?: boolean;
  /** Blank uses the commercial name. */
  kitchenName?: string | null;
}

export interface ProductDto extends ProductKitchenSettings {
  halfAndHalf?: HalfAndHalfAssignment;
  priceBook?: ProductPriceBookDto;
  webPublished?: boolean;
  id: Id;
  categoryId: Id;
  categoryName: string;
  name: string;
  code: string | null;
  parentProductId?: Id | null;
  sortOrder: number;
  active: boolean;
  stockMinor: number | null;
  stockTargetMinor: number | null;
  stockMinMinor: number | null;
  stockCriticalMinor: number | null;
  imageDataUrl: string | null;
  /** Bootstrap never carries photo bytes. If present, fetch this product's photo on demand. */
  hasImage?: boolean;
  prices: ProductPriceDto[];
  comboDefinition?: ComboDefinitionDto | null;
}

export interface ComboDefinitionDto {
  slots: Array<{ id: Id; name: string; quantity: number; productIds: Id[] }>;
}

export interface OrderComboComponentDto {
  slotId: Id;
  slotName: string;
  productId: Id;
  nameSnapshot: string;
  quantity: number;
  modifiers: Array<{
    modifierId: Id;
    nameSnapshot: string;
    unitPriceMinorSnapshot: MoneyMinor;
  }>;
}

export interface ConfigureProductComboInput extends IdempotentRequest {
  productId: Id;
  definition: ComboDefinitionDto | null;
  reason: string;
  authorizerPin: string;
}

export interface CreateComboInput extends IdempotentRequest, ProductKitchenSettings {
  priceBook?: ProductPriceBookDto;
  categoryId: Id;
  name: string;
  code?: string | null;
  prices: Array<{
    priceListCode: "SALON" | "TAKEAWAY" | "DELIVERY";
    amountMinor: MoneyMinor;
  }>;
  definition: ComboDefinitionDto;
  reason: string;
  authorizerPin: string;
}

export interface AddComboItemInput extends IdempotentRequest {
  orderId: Id;
  comboProductId: Id;
  selections: Array<{ slotId: Id; productId: Id; modifierIds?: Id[] }>;
  quantity?: number;
  notes?: string | null;
}

export interface RepeatOrderInput extends IdempotentRequest {
  sourceOrderId: Id;
  customerId: Id;
  type: "TAKEAWAY" | "DELIVERY";
  customerAddressId?: Id | null;
}

export interface ModifierDto {
  id: Id;
  groupId: Id;
  groupName: string;
  name: string;
  priceMinor: MoneyMinor;
  active: boolean;
}

export interface CustomerAddressDto {
  id: Id;
  label: string;
  isDefault?: boolean;
  address: string;
  notes: string | null;
  deliveryFeeMinor: MoneyMinor;
}

export interface CustomerDto {
  id: Id;
  name: string;
  phone: string;
  notes: string | null;
  preferences: string | null;
  tags: string[];
  preferredPaymentMethodCode: string | null;
  active: boolean;
  mergedIntoCustomerId: Id | null;
  addresses: CustomerAddressDto[];
  updatedAt: IsoDateTime;
  outstandingMinor?: MoneyMinor;
  orderCount?: number;
  totalPaidMinor?: MoneyMinor;
  totalSpentMinor?: MoneyMinor;
  lastOrderAt?: IsoDateTime | null;
  pendingCount?: number;
}

export interface CustomerProfileInput {
  customerId: Id;
  page: number;
  pageSize: number;
  sort?: TableSortRequest;
}

export interface CashHistoryInput {
  page?: number;
  pageSize?: number;
  search?: string;
  sort?: TableSortRequest;
}

export interface AuditLogInput {
  dateFrom?: BusinessDate;
  dateTo?: BusinessDate;
  action?: string;
  limit?: number;
  search?: string;
  offset?: number;
  sort?: TableSortRequest;
}

export interface SearchCustomersPageInput {
  sort?: TableSortRequest;
  query: string;
  page: number;
  pageSize: number;
  status?: "ACTIVE" | "ARCHIVED" | "ALL";
}

export interface CustomerSearchPageDto {
  items: CustomerDto[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface CustomerProfileDto {
  customer: CustomerDto;
  accountCharges: Array<{
    orderId: Id;
    orderNumber: number;
    createdAt: IsoDateTime;
    amountMinor: MoneyMinor;
    settledMinor: MoneyMinor;
    outstandingMinor: MoneyMinor;
    adjustmentMinor: MoneyMinor;
  }>;
  accountReceipts: Array<{
    id: Id;
    createdAt: IsoDateTime;
    amountMinor: MoneyMinor;
    methodCode: string;
    methodName: string;
    reference: string | null;
    allocations: Array<{
      orderId: Id;
      orderNumber: number;
      amountMinor: MoneyMinor;
    }>;
  }>;
  metrics: {
    orderCount: number;
    totalSpentMinor: MoneyMinor;
    averageTicketMinor: MoneyMinor;
    outstandingMinor: MoneyMinor;
    frequencyDays: number | null;
    lastOrderAt: IsoDateTime | null;
    usualPaymentMethodCode: string | null;
    usualPaymentMethodName: string | null;
  };
  topProducts: Array<{
    productId: Id | null;
    name: string;
    quantity: number;
    totalMinor: MoneyMinor;
  }>;
  topAddresses: Array<{
    addressId: Id | null;
    address: string;
    orderCount: number;
    lastUsedAt: IsoDateTime;
  }>;
  history: {
    items: OrderDto[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
  };
}

export interface CustomerAddressInput {
  id?: Id;
  label: string;
  address: string;
  notes?: string | null;
  deliveryFeeMinor?: MoneyMinor;
}

export interface UpdateCustomerInput {
  customerId: Id;
  name: string;
  phone: string;
  notes?: string | null;
  preferences?: string | null;
  tags?: string[];
  preferredPaymentMethodCode?: string | null;
  addresses: CustomerAddressInput[];
  expectedUpdatedAt: IsoDateTime;
}

/** Only present for an outstanding printed bill or an open, fully paid table. */
export interface TableCollectionDto {
  state: "DUE" | "PARTIAL" | "PAID";
  balanceMinor: MoneyMinor;
  paidMinor: MoneyMinor;
  printedAt: IsoDateTime | null;
  needsReprint: boolean;
}

export interface RestaurantTableDto {
  id: Id;
  number: number;
  name: string | null;
  active: boolean;
  sortOrder: number;
  sectorId: Id;
  layoutX: number;
  layoutY: number;
  layoutWidth: number;
  layoutHeight: number;
  shape: "ROUND" | "SQUARE" | "RECTANGLE";
  currentOrderId: Id | null;
  currentTotalMinor: MoneyMinor;
  collection?: TableCollectionDto;
  waiterName: string | null;
  openedAt: IsoDateTime | null;
}

export interface TableSectorDto {
  id: Id;
  name: string;
  sortOrder: number;
}

export interface FloorPlanShapeDto {
  id: Id;
  sectorId: Id;
  kind: "RECTANGLE" | "ELLIPSE" | "LINE" | "POLYGON" | "POLYLINE";
  label: string | null;
  color: string;
  points: Array<{ x: number; y: number }>;
  strokeColor: string;
  strokeWidth: number;
  fillOpacity: number;
  layoutX: number;
  layoutY: number;
  layoutWidth: number;
  layoutHeight: number;
  sortOrder: number;
}

export interface OrderItemModifierDto {
  id: Id;
  modifierId?: Id | null;
  nameSnapshot: string;
  unitPriceMinorSnapshot: MoneyMinor;
  scope: ModifierScope;
}

export interface OrderItemHalfDto {
  productId: Id;
  nameSnapshot: string;
  priceMinorSnapshot: MoneyMinor;
  position: "FIRST" | "SECOND";
}

export interface OrderItemDto {
  /** Non-default kitchen options frozen at sale time by product ID, including halves and combo parts. */
  kitchenOptions?: Record<Id, string | false>;
  halfAndHalfGroupNameSnapshot?: string;
  id: Id;
  productId: Id | null;
  productNameSnapshot: string;
  quantity: number;
  unitPriceMinorSnapshot: MoneyMinor;
  discountMinorSnapshot: MoneyMinor;
  notes: string | null;
  halves: OrderItemHalfDto[];
  modifiers: OrderItemModifierDto[];
  comboComponents?: OrderComboComponentDto[];
  lineTotalMinor: MoneyMinor;
}

export type TableSplitRequest = { expectedVersion: number } & (
  | { mode: "ITEMS"; items: { itemId: Id; quarters: number }[] }
  | { mode: "EQUAL"; parts: number }
  | { mode: "AMOUNT"; amountMinor: MoneyMinor }
);

export interface TableSplitReceipt {
  mode: TableSplitRequest["mode"];
  parts?: number;
  items?: { itemId: Id; quarters: number; name: string; amountMinor: MoneyMinor }[];
  balanceAfterMinor: MoneyMinor;
  voidRequested?: boolean;
}

export interface PaymentDto {
  operatorName?: string;
  split?: TableSplitReceipt;
  id: Id;
  methodCode: string;
  methodName: string;
  amountMinor: MoneyMinor;
  receivedMinor: MoneyMinor | null;
  reference: string | null;
  createdAt: IsoDateTime;
  refundedMinor: MoneyMinor;
  refundableMinor: MoneyMinor;
  status: "ACTIVE" | "PARTIALLY_REFUNDED" | "REFUNDED";
}

export type KitchenPrintScope = "FULL" | "ADDED" | "CHANGES";

/** Quantities are positive deltas, or the units that need different preparation. */
export type KitchenChangeLineDto =
  | { action: "ADD" | "REMOVE"; item: OrderItemDto }
  | { action: "CHANGE"; item: OrderItemDto; previous: OrderItemDto };

export interface KitchenChangesDto {
  revision: number;
  lines: KitchenChangeLineDto[];
  notes?: { before: string | null; after: string | null };
}

export interface OrderIntake {
  channel: "COUNTER" | "PHONE" | "WHATSAPP" | "MOBILE";
  state: "EDITING" | "WAITING";
  owner: "DESKTOP" | "MOBILE" | "FREE";
  ownerName: string;
  revision: number;
  updatedAt: IsoDateTime;
}

export interface UpdateOrderIntakeInput {
  orderId: Id;
  revision: number;
  action: "EDIT" | "RELEASE" | "CLAIM" | "TAKEOVER";
  channel?: OrderIntake["channel"];
  state?: OrderIntake["state"];
  fields?: Pick<CreateOrderInput, "customerId" | "customerAddressId" | "customerName" | "customerPhone" |
    "deliveryAddress" | "notes" | "deliveryFeeMinor" | "driverUserId" | "scheduled" | "promisedAt"> & {
      type: "TAKEAWAY" | "DELIVERY";
    };
}

export interface OrderDto {
  /** Print projection only. Does not turn a payment receipt into a table bill. */
  receiptPaymentId?: Id;
  intake?: OrderIntake;
  /** Actual people in this dining party, never the capacity of its table. */
  diningGuests?: number | null;
  /** SQLite order revision. Absent in older snapshots and non-native clients. */
  version?: number;
  /** Session that authorized reopening a closed local order. */
  reopenedInCashSessionId?: Id | null;
  /** Quantities in the last successful kitchen snapshot; null for legacy prints. */
  kitchenPrintedQuantities?: Record<Id, number> | null;
  /** Pending differences, or the fixed differences on a modification ticket. */
  kitchenChanges?: KitchenChangesDto | null;
  /** Present on an immutable kitchen print ticket. */
  kitchenPrintScope?: KitchenPrintScope;
  /** Ticket only: prior successful output of this document, not the other profile. */
  isReprint?: boolean;
  /** Service tracking is independent from payment and closing the table. */
  servicePendingSince?: string | null;
  servedAt?: string | null;
  serviceRevision?: number;
  id: Id;
  number: number;
  type: OrderType;
  operationalStatus: OrderOperationalStatus;
  paymentStatus: PaymentStatus;
  lifecycleStatus: OrderLifecycleStatus;
  cashSessionCreatedId: Id;
  cashSessionPaidId: Id | null;
  tableId: Id | null;
  tableNumber: number | null;
  customerId: Id | null;
  customerNameSnapshot: string | null;
  customerPhoneSnapshot: string | null;
  deliveryAddressSnapshot: string | null;
  deliveryAddressNotesSnapshot: string | null;
  deliveryFeeMinor: MoneyMinor;
  /** Ownership selected when payment was first recorded; absent until then. */
  deliveryFeeBelongsToDriver?: boolean;
  /** Agreed amount for the driver. Null follows the order's fee ownership. */
  driverRemunerationMinor?: number | null;
  promisedAt: IsoDateTime | null;
  scheduled: boolean;
  waiterUserId: Id | null;
  waiterName: string | null;
  driverUserId: Id | null;
  driverName: string | null;
  collectedByDriver: boolean;
  notes: string | null;
  subtotalMinor: MoneyMinor;
  discountMinor: MoneyMinor;
  depositMinor: MoneyMinor;
  depositNotes?: string | null;
  totalMinor: MoneyMinor;
  paidMinor: MoneyMinor;
  changeAmountMinor?: MoneyMinor | null;
  changeMethodCode?: string | null;
  changeMethodName?: string | null;
  printedAt: IsoDateTime | null;
  printCount: number;
  /** Intentos físicos de impresión, exitosos o fallidos. */
  printAttemptCount?: number;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  items: OrderItemDto[];
  payments: PaymentDto[];
}

export interface CashSessionDto {
  id: Id;
  number: number;
  businessDate: BusinessDate;
  openedAt: IsoDateTime;
  closedAt: IsoDateTime | null;
  openedByUserId: Id;
  openedByName: string;
  openingAmountMinor: MoneyMinor;
  closedByName?: string | null;
  closingReason?: string | null;
  closingAuthorizedBy?: string | null;
  forcedClose?: boolean;
  expectedAmountMinor: MoneyMinor;
  countedAmountMinor: MoneyMinor | null;
  differenceMinor: MoneyMinor | null;
  closingFloatAmountMinor?: MoneyMinor | null;
  cashRemovedAmountMinor?: MoneyMinor | null;
  floatDifferenceMinor?: MoneyMinor | null;
  cashSalesMinor?: MoneyMinor;
  cashIncomeMinor?: MoneyMinor;
  cashExpenseMinor?: MoneyMinor;
  cashWithdrawalMinor?: MoneyMinor;
  cashRefundMinor?: MoneyMinor;
  /** Ventas cobradas netas asociadas exclusivamente a esta caja. */
  salesTotalMinor?: MoneyMinor;
  salesByType?: Record<OrderType, MoneyMinor>;
  /** Netos por pedido de la caja abierta; no son los totales de toda la vida del pedido. */
  salesByOrder?: Array<{ orderId: Id; amountMinor: MoneyMinor; methodNames: string[] }>;
  salesByPaymentMethod?: Array<{
    code: string;
    name: string;
    amountMinor: MoneyMinor;
  }>;
  movements?: CashMovementDto[];
  status: CashSessionStatus;
}

export interface CashMovementDto {
  id: Id;
  type: CashMovementType;
  amountMinor: MoneyMinor;
  affectsCash: boolean;
  paymentMethodCode: string | null;
  paymentMethodName?: string | null;
  orderId: Id | null;
  userId: Id;
  reason: string | null;
  createdAt: IsoDateTime;
  referenceId?: Id | null;
  reversedById?: Id | null;
}

export interface CashSessionHistoryItemDto {
  session: CashSessionDto;
  detailAvailable: boolean;
}

export interface CashSessionHistoryRowDto {
  id: Id;
  number: number;
  businessDate: BusinessDate;
  openedAt: IsoDateTime;
  closedAt: IsoDateTime | null;
  openedByName: string;
  salesTotalMinor: MoneyMinor;
  detailAvailable: boolean;
  status: CashSessionStatus;
}

export interface CashSessionHistoryPageDto {
  items: CashSessionHistoryRowDto[];
  page: number;
  pageSize: number;
  totalCount: number;
  hasNextPage: boolean;
}

export interface CashSessionReportFilters {
  cashSessionId: Id;
  tableId?: Id;
  waiterUserId?: Id;
  productId?: Id;
  categoryName?: string;
  orderType?: OrderType;
  paymentMethodCode?: string;
  operationalStatus?: OrderOperationalStatus;
}

export interface CashSessionReportPrintSections {
  salesIndicators?: boolean;
  topProducts?: boolean;
  topRevenue?: boolean;
  restock?: boolean;
  peakHours?: boolean;
  tableAverage?: boolean;
  cancellations?: boolean;
  weeklyComparison?: boolean;
  byProduct?: boolean;
  byCategory?: boolean;
  byTable?: boolean;
  byWaiter?: boolean;
  orderDetails?: boolean;
}

export interface CashSessionReportWaiterTableDto {
  tableId: Id | null;
  name: string;
  orderCount: number;
  amountMinor: MoneyMinor;
}

export interface CashSessionReportWaiterDto {
  waiterUserId: Id | null;
  name: string;
  orderCount: number;
  amountMinor: MoneyMinor;
  tables?: CashSessionReportWaiterTableDto[];
}

export interface CashSessionReportDto {
  session: CashSessionDto;
  detailAvailable: boolean;
  retentionCutoff: BusinessDate;
  /** Current stock of products sold in the selection, not a historical snapshot. */
  restockAlerts?: Array<{
    productId: Id;
    name: string;
    stockMinor: number;
    level: "OUT" | "CRITICAL" | "LOW";
  }>;
  /** Nominal amount of orders cancelled during this shift, never a cash outflow. */
  cancellations?: { count: number; amountMinor: MoneyMinor };
  weeklyComparison?: { sampleSize: number; averageSalesMinor: MoneyMinor };
  totals: {
    salesMinor: MoneyMinor;
    orderCount: number;
    averageTicketMinor: MoneyMinor;
    discountsMinor: MoneyMinor;
    depositsMinor?: MoneyMinor;
    refundsMinor: MoneyMinor;
  };
  byTable: Array<{
    tableId: Id | null;
    name: string;
    orderCount: number;
    amountMinor: MoneyMinor;
  }>;
  byWaiter: CashSessionReportWaiterDto[];
  byProduct: Array<{
    productId: Id | null;
    name: string;
    quantity: number;
    amountMinor: MoneyMinor;
  }>;
  byCategory: Array<{
    name: string;
    quantity: number;
    amountMinor: MoneyMinor;
  }>;
  byType: Array<{
    type: OrderType;
    orderCount: number;
    amountMinor: MoneyMinor;
  }>;
  byPaymentMethod: Array<{
    code: string;
    name: string;
    amountMinor: MoneyMinor;
  }>;
  orders: OrderDto[];
  movements: CashMovementDto[];
  filters: CashSessionReportFilters;
}
export interface DeliveryLedgerDto {
  id: Id;
  orderId: Id;
  orderNumber: number;
  cashSessionId: Id;
  businessDate: BusinessDate;
  driverUserId: Id;
  driverName: string;
  restaurantAmountMinor: MoneyMinor;
  deliveryFeeMinor: MoneyMinor;
  deliveryFeeBelongsToDriver?: boolean;
  direction: "DRIVER_OWES_BUSINESS" | "BUSINESS_OWES_DRIVER";
  amountDueMinor: MoneyMinor;
  settledAmountMinor: MoneyMinor;
  status: "PENDING" | "SETTLED";
  createdAt: IsoDateTime;
  settledAt: IsoDateTime | null;
}

export interface DriverDeliveryActivityDto {
  driverUserId: Id;
  cashSessionId: Id;
  businessDate: BusinessDate;
  deliveryCount: number;
  earningsMinor: MoneyMinor;
  lastDeliveryAt: IsoDateTime;
}

/** Dispatch projection. TAKEAWAY reuses the same register/dashboard snapshot;
 * ledger and driver activity apply only to DELIVERY. */
export interface DeliveryProjectionDto {
  order: OrderDto;
  /** The order's payment/origin shift, not necessarily the register that is open now. */
  cashSessionId: Id | null;
  openCashSessionId: Id | null;
  deliveryLedger: DeliveryLedgerDto[];
  driverDeliveryActivity: DriverDeliveryActivityDto[];
  financials?: { cashSession: CashSessionDto; dashboard: DashboardSummaryDto };
}

export interface PaymentMethodDto {
  id: Id;
  code: string;
  name: string;
  affectsCash: boolean;
  active: boolean;
}

export interface PrintJobDto {
  paymentId?: Id;
  id: Id;
  orderId: Id;
  orderNumber: number;
  kind: "KITCHEN_ORDER" | "CUSTOMER_BILL";
  status: "QUEUED" | "RECOVERING" | "PRINTED" | "FAILED";
  printerName: string | null;
  copies: number;
  attempts: number;
  lastError: string | null;
  createdAt: IsoDateTime;
  printedAt: IsoDateTime | null;
}

export interface OrderPrintStateDto {
  order: OrderDto;
  /** Current table when a bill changes its collection state without confirmation. */
  table?: RestaurantTableDto | null;
  cashSessionId: Id | null;
  printJobs: PrintJobDto[];
  confirmation?: {
    stocks: Array<{ productId: Id; stockMinor: MoneyMinor | null }>;
    table: RestaurantTableDto | null;
    dashboard: DashboardSummaryDto;
  };
}

export interface DashboardSummaryDto {
  orderCount: number;
  openOrderCount: number;
  salesTotalMinor: MoneyMinor;
  averageTicketMinor: MoneyMinor;
  byType: Record<OrderType, MoneyMinor>;
  byPaymentMethod: Array<{
    code: string;
    name: string;
    amountMinor: MoneyMinor;
  }>;
}

export interface ReportFilters {
  dateFrom: BusinessDate;
  dateTo: BusinessDate;
}

export interface DetailedReportDto {
  filters: ReportFilters;
  salesTotalMinor: MoneyMinor;
  orderCount: number;
  averageTicketMinor: MoneyMinor;
  byType: Array<{
    type: OrderType;
    amountMinor: MoneyMinor;
    orderCount: number;
  }>;
  byPaymentMethod: Array<{
    code: string;
    name: string;
    amountMinor: MoneyMinor;
  }>;
  byProduct: Array<{ name: string; quantity: number; amountMinor: MoneyMinor }>;
  byCategory: Array<{
    name: string;
    quantity: number;
    amountMinor: MoneyMinor;
  }>;
  byHour: Array<{ hour: number; orderCount: number; amountMinor: MoneyMinor }>;
  byWaiter: Array<{
    name: string;
    orderCount: number;
    amountMinor: MoneyMinor;
  }>;
  cash: {
    openingMinor: MoneyMinor;
    incomeMinor: MoneyMinor;
    expenseMinor: MoneyMinor;
    withdrawalMinor: MoneyMinor;
    refundMinor: MoneyMinor;
    differencesMinor: MoneyMinor;
    sessions: Array<{
      id: Id;
      number: number;
      businessDate: BusinessDate;
      openedAt: IsoDateTime;
      closedAt: IsoDateTime | null;
      status: CashSessionStatus;
      expectedAmountMinor: MoneyMinor;
      countedAmountMinor: MoneyMinor | null;
      differenceMinor: MoneyMinor | null;
    }>;
  };
  delivery: {
    orderCount: number;
    feesMinor: MoneyMinor;
    pendingDriverOwesMinor: MoneyMinor;
    pendingBusinessOwesMinor: MoneyMinor;
  };
}

export interface AuditEntryDto {
  id: Id;
  timestamp: IsoDateTime;
  businessDate: BusinessDate | null;
  operatorName: string | null;
  authorizerName: string | null;
  permissionUsed: string | null;
  entityType: string;
  entityId: Id;
  action: string;
  reason: string | null;
  beforeJson: string | null;
  afterJson: string | null;
}

export interface BootstrapDto {
  /** Top 12 active products by units in confirmed, non-cancelled orders over the last 90 days. */
  frequentProductIds?: Id[];
  /** Absent when the optional desktop QR integration is off. */
  qrMode?: "TEST" | "LIVE";
  fiscalPreviewEnabled?: boolean;
  fiscalHistoryAvailable?: boolean;
  operatorIdentified?: boolean;
  /** At least one sale payment was recorded in this database, across shifts. */
  hasRecordedSale?: boolean;
  canOfferFirstRunRestore?: boolean;
  settings: AppSettingsDto;
  currentUser: UserDto;
  cashSession: CashSessionDto | null;
  categories: CategoryDto[];
  products: ProductDto[];
  modifiers: ModifierDto[];
  tableSectors: TableSectorDto[];
  floorPlanShapes: FloorPlanShapeDto[];
  tables: RestaurantTableDto[];
  orders: OrderDto[];
  users: UserDto[];
  deliveryLedger: DeliveryLedgerDto[];
  driverDeliveryActivity: DriverDeliveryActivityDto[];
  paymentMethods: PaymentMethodDto[];
  printJobs: PrintJobDto[];
  dashboard: DashboardSummaryDto;
}

export interface DeliveryHistoryInput {
  scope: "ALL" | "DATE";
  date?: string;
}

export interface DeliveryHistoryDto {
  deliveryLedger: DeliveryLedgerDto[];
  driverDeliveryActivity: DriverDeliveryActivityDto[];
}

export interface IdempotentRequest {
  idempotencyKey?: string;
  terminalId?: string;
  cashSessionId?: string;
}

export interface ReverseCashMovementInput extends IdempotentRequest {
  movementId: string;
  reason: string;
  authorizerPin: string;
}

export interface ReverseDeliverySettlementInput extends IdempotentRequest {
  ledgerId: string;
  reason: string;
  authorizerPin: string;
}

export interface OpenCashSessionInput {
  openingAmountMinor: MoneyMinor;
  note?: string;
}

export interface CashMovementInput extends IdempotentRequest {
  type: Extract<
    CashMovementType,
    "INCOME" | "EXPENSE" | "WITHDRAWAL" | "ADJUSTMENT"
  >;
  amountMinor: MoneyMinor;
  reason: string;
  paymentMethodCode?: string;
  authorizerPin?: string;
}

export interface CloseCashSessionInput extends IdempotentRequest {
  countedAmountMinor: MoneyMinor;
  closingFloatAmountMinor?: MoneyMinor;
  force?: boolean;
  reason?: string;
  authorizerPin?: string;
}

export interface MarkOrderServedInput extends IdempotentRequest {
  orderId: Id;
  expectedServiceRevision: number;
}

export interface CreateOrderInput extends IdempotentRequest {
  diningGuests?: number | null;
  type: OrderType;
  tableId?: Id | null;
  customerId?: Id | null;
  customerAddressId?: Id | null;
  customerName?: string | null;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  deliveryFeeMinor?: MoneyMinor;
  promisedAt?: IsoDateTime | null;
  scheduled?: boolean;
  notes?: string | null;
  driverUserId?: Id | null;
  waiterUserId?: Id | null;
}

export interface UpdateDraftOrderInput extends CreateOrderInput {
  orderId: Id;
  /** Required authorization for changes after payment. */
  reason?: string;
  authorizerPin?: string;
  /** Exact refunds needed when the updated total is below the amount funded. */
  refunds?: Array<{ paymentId: Id; amountMinor: MoneyMinor }>;
  /** Confirm physical recovery/return of a previously settled driver amount. */
  reverseDeliverySettlement?: boolean;
  /** Remaining driver-held customer cash has physically been remitted to the business. */
  driverCashRemitted?: boolean;
}

export interface ConfirmOrderInput extends IdempotentRequest {
  orderId: Id;
}

export interface CreateCategoryInput extends CategoryHalfAndHalfConfig {
  name: string;
  stockControlEnabled?: boolean;
}

export interface UpdateCategoryInput extends CreateCategoryInput {
  categoryId: Id;
  active: boolean;
  sortOrder: number;
  reason: string;
  authorizerPin: string;
}

export interface CreateProductInput extends ProductKitchenSettings {
  halfAndHalf?: HalfAndHalfAssignment;
  priceBook?: ProductPriceBookDto;
  categoryId: Id;
  name: string;
  code?: string | null;
  parentProductId?: Id | null;
  stockMinor?: number | null;
  stockTargetMinor?: number | null;
  stockMinMinor?: number | null;
  stockCriticalMinor?: number | null;
  imageDataUrl?: string | null;
  prices: Array<{
    priceListCode: "SALON" | "TAKEAWAY" | "DELIVERY";
    amountMinor: MoneyMinor;
  }>;
}

export interface UpdateProductInput extends ProductKitchenSettings {
  halfAndHalf?: HalfAndHalfAssignment;
  priceBook?: ProductPriceBookDto;
  productId: Id;
  categoryId: Id;
  name: string;
  code?: string | null;
  parentProductId?: Id | null;
  active: boolean;
  stockMinor?: number | null;
  stockTargetMinor?: number | null;
  stockMinMinor?: number | null;
  stockCriticalMinor?: number | null;
  imageDataUrl?: string | null;
  prices: Array<{
    priceListCode: "SALON" | "TAKEAWAY" | "DELIVERY";
    amountMinor: MoneyMinor;
  }>;
  reason: string;
  authorizerPin: string;
}

export interface BulkUpdateProductsInput extends IdempotentRequest {
  productIds: Id[];
  categoryId?: Id | null;
  active?: boolean | null;
  priceAdjustment?: {
    mode: "PERCENTAGE" | "FIXED";
    value: number;
    bookIds?: Id[];
    priceListCodes: Array<"SALON" | "TAKEAWAY" | "DELIVERY">;
  } | null;
  reason: string;
  authorizerPin: string;
}

export interface PurchaseItemDto {
  id: Id;
  productId: Id;
  productName: string;
  quantityMinor: number;
  unitCostMinor: MoneyMinor;
  lineTotalMinor: MoneyMinor;
  stockBeforeMinor: number;
  stockAfterMinor: number;
  effectiveQuantityMinor?: number;
  effectiveUnitCostMinor?: MoneyMinor;
  effectiveLineTotalMinor?: MoneyMinor;
  effectiveProductId?: Id;
  effectiveProductName?: string;
}

export interface PurchaseDto {
  id: Id;
  revision?: number;
  supplierName: string;
  invoiceNumber: string | null;
  notes: string | null;
  totalMinor: MoneyMinor;
  createdByUserId: Id;
  createdByUserName: string;
  createdAt: IsoDateTime;
  items: PurchaseItemDto[];
  effectiveTotalMinor?: MoneyMinor;
  cancelledAt?: IsoDateTime | null;
  cancellationReason?: string | null;
}

export interface CancelPurchaseInput extends IdempotentRequest {
  purchaseId: Id;
  expectedRevision: number;
  reason: string;
  authorizerPin: string;
}

export interface CorrectPurchaseItemProductInput extends IdempotentRequest {
  purchaseId: Id;
  purchaseItemId: Id;
  expectedRevision: number;
  productId: Id;
  reason: string;
  authorizerPin: string;
}

export interface CorrectPurchaseItemQuantityInput extends IdempotentRequest {
  purchaseId: Id;
  purchaseItemId: Id;
  expectedRevision: number;
  quantityMinor: number;
  reason: string;
  authorizerPin: string;
}

export interface CorrectPurchaseItemCostInput extends IdempotentRequest {
  purchaseId: Id;
  purchaseItemId: Id;
  expectedRevision: number;
  unitCostMinor: MoneyMinor;
  reason: string;
  authorizerPin: string;
}

export interface CorrectPurchaseMetadataInput extends IdempotentRequest {
  purchaseId: Id;
  expectedRevision: number;
  supplierName: string;
  invoiceNumber?: string | null;
  notes?: string | null;
  reason: string;
  authorizerPin: string;
}
export interface CreatePurchaseInput extends IdempotentRequest {
  supplierName: string;
  invoiceNumber?: string | null;
  notes?: string | null;
  items: Array<{
    productId: Id;
    quantityMinor: number;
    unitCostMinor: MoneyMinor;
  }>;
  authorizerPin: string;
}

export interface RefundPaymentInput extends IdempotentRequest {
  orderId: Id;
  paymentId: Id;
  reason: string;
  authorizerPin: string;
  /** Omit to refund the complete remaining payment. */
  amountMinor?: MoneyMinor;
  reverseDeliverySettlement?: boolean;
}

export interface ReopenOrderInput extends IdempotentRequest {
  orderId: Id;
  expectedVersion: number;
  undoPayment?: boolean;
  reason: string;
  authorizerPin: string;
}

export interface PrinterDeviceDto {
  name: string;
  problem?: string | null;
  displayName: string;
  isDefault: boolean;
  detectedPaperWidth?: PrinterPaperWidth | null;
}

export interface UpdateOrderItemNotesInput {
  orderId: Id;
  itemId: Id;
  notes: string | null;
}

export interface UpdateOrderItemQuantityInput {
  orderId: Id;
  itemId: Id;
  quantity: number;
}

export interface UpdateOrderItemPriceInput {
  orderId: Id;
  itemId: Id;
  unitPriceMinor: MoneyMinor;
  authorizerPin: string;
}

export interface AddOrderItemInput extends IdempotentRequest {
  orderId: Id;
  productId: Id;
  quantity?: number;
  notes?: string | null;
  unitPriceMinorOverride?: MoneyMinor;
  authorizerPin?: string;
}

export interface AddHalfAndHalfItemInput {
  orderId: Id;
  firstProductId: Id;
  secondProductId: Id;
  quantity?: number;
  notes?: string | null;
}

export interface ChangeOutput {
  methodCode: string;
  amountMinor: MoneyMinor;
}

export interface PayOrderInput extends IdempotentRequest {
  /** Revision shown when the operator opened the payment dialog. */
  expectedOrderVersion?: number;
  /** Only on confirmed DINE_IN orders. Never accepted by completeOrder. */
  split?: TableSplitRequest;
  orderId: Id;
  customerId?: Id | null;
  /** Explicit delivery driver selection, committed atomically with the payment. */
  driverUserId?: Id;
  collectedByDriver?: boolean;
  payDriverNow?: boolean;
  payments: Array<{
    methodCode: string;
    amountMinor: MoneyMinor;
    receivedMinor?: MoneyMinor | null;
    reference?: string | null;
  }>;
  change?: ChangeOutput | null;
}

export type FinanceExpenseKind = "GENERAL" | "FIXED" | "PAYROLL";

export interface FinanceExpenseDto {
  /** A future recurring occurrence projected for the agenda; it is not yet payable. */
  forecast?: boolean;
  /** Business date of payment, used when a prior-period expense was paid in this shift. */
  paidBusinessDate?: string;
  canRecoverMonthlyExpense?: boolean;
  returnInfo?: FinanceExpenseReturnDto | null;
  canReceiveReturn?: boolean;
  closedCashPaymentCorrection?: FinanceExpenseDto["cashPaymentCorrection"];
  cashPaymentCorrection?: {
    cashSessionId: Id;
    cashSessionNumber: number;
    amountMinor: MoneyMinor;
    paymentMethodName: string;
    affectsCash: boolean;
  } | null;
  canUnmarkPayment?: boolean;
  revision?: number;
  cancelledAt?: IsoDateTime | null;
  cancellationReason?: string | null;
  id: Id;
  title: string;
  category: string;
  kind: FinanceExpenseKind;
  amountMinor: MoneyMinor;
  incurredOn: string;
  dueOn: string;
  paidAt: IsoDateTime | null;
  paymentMethodCode: string | null;
  employeeId: Id | null;
  employeeName: string | null;
  recurringId: Id | null;
  note: string | null;
}

export interface FinanceExpenseReturnDto {
  id: Id;
  expenseId: Id;
  expenseTitle: string;
  expenseCategory: string;
  amountMinor: MoneyMinor;
  receivedOn: BusinessDate;
  receivedAt: IsoDateTime;
  destination: "CASH_SESSION" | "EXTERNAL";
  paymentMethodCode: string;
  paymentMethodName: string;
  affectsCash: boolean;
  cashSessionId: Id | null;
  cashSessionNumber: number | null;
  cashMovementId: Id | null;
  originalMovementId: Id | null;
  reason: string;
}

export interface FinanceRecurringDto {
  id: Id;
  title: string;
  category: string;
  kind: "FIXED" | "PAYROLL";
  amountMinor: MoneyMinor;
  dayOfMonth: number;
  startMonth: string;
  employeeId: Id | null;
  active: boolean;
  stopMonth?: string | null;
}

export interface FinanceReportDto extends FinanceInsightsDto {
  commissionCostsMinor?: MoneyMinor;
  managementAdjustmentMinor?: MoneyMinor;
  expenseReturns?: FinanceExpenseReturnDto[];
  expenseReturnsMinor?: MoneyMinor;
  netExpensesMinor?: MoneyMinor;
  from: string;
  to: string;
  salesMinor: MoneyMinor;
  refundsMinor: MoneyMinor;
  cogsMinor: MoneyMinor;
  deliveryCostsMinor: MoneyMinor;
  unknownCostItems: number;
  costedItems: number;
  expensesMinor: MoneyMinor;
  payrollMinor: MoneyMinor;
  fixedMinor: MoneyMinor;
  unpaidMinor: MoneyMinor;
  purchasesMinor: MoneyMinor;
  grossProfitMinor: MoneyMinor;
  estimatedOperatingProfitMinor: MoneyMinor;
  expenses: FinanceExpenseDto[];
  recurring: FinanceRecurringDto[];
  productCosts: Array<{
    productId: Id;
    productName: string;
    unitCostMinor: MoneyMinor | null;
    source: "MANUAL" | "PURCHASE" | "UNKNOWN" | "RECIPE";
  }>;
  monthly: Array<{
    commissionCostsMinor?: MoneyMinor;
    managementAdjustmentMinor?: MoneyMinor;
    expenseReturnsMinor?: MoneyMinor;
    netExpensesMinor?: MoneyMinor;
    month: string;
    salesMinor: MoneyMinor;
    cogsMinor: MoneyMinor;
    deliveryCostsMinor: MoneyMinor;
    expensesMinor: MoneyMinor;
  }>;
}

export type IngredientUnit = "KG" | "L" | "UNIT";
export interface IngredientDto { id: Id; name: string; presentation: string; baseUnit: IngredientUnit; presentationQuantityMicros: number; presentationCostMinor: number; }
export interface RecipeIngredientDto { ingredientId: string; quantityMicros: number; }
export interface ProductCostConfigurationDto { productId: string; recipeEnabled: boolean; recipeItems: RecipeIngredientDto[]; manualUnitCostMinor: number | null; }
export interface SaveIngredientInput { ingredientId?: string; name: string; presentation: string; baseUnit: IngredientUnit; presentationQuantityMicros: number; presentationCostMinor: number; }
export interface SetProductCostConfigurationInput extends ProductCostConfigurationDto {}

export interface CreateFinanceExpenseInput extends IdempotentRequest {
  title: string;
  category: string;
  kind: FinanceExpenseKind;
  amountMinor: MoneyMinor;
  incurredOn: string;
  dueOn?: string;
  employeeId?: Id | null;
  note?: string | null;
  authorizerPin: string;
}

export interface CorrectFinanceExpenseInput extends CreateFinanceExpenseInput {
  expenseId: Id;
  expectedRevision: number;
  reason: string;
}

export interface CancelFinanceExpenseInput extends IdempotentRequest {
  expenseId: Id;
  expectedRevision: number;
  reason: string;
  authorizerPin: string;
}

export interface UnmarkFinanceExpensePaymentInput extends IdempotentRequest {
  expenseId: Id;
  expectedRevision: number;
  reason: string;
  authorizerPin: string;
}

export interface CorrectFinanceExpenseCashPaymentInput extends IdempotentRequest {
  expenseId: Id;
  expectedRevision: number;
  reason: string;
  authorizerPin: string;
}

export interface CorrectFinanceMonthlyExpenseInput extends IdempotentRequest {
  expenseId: Id;
  expectedRevision: number;
  reason: string;
  title: string;
  category: string;
  amountMinor: MoneyMinor;
  dueOn?: string;
  note?: string | null;
  authorizerPin: string;
}

export interface CorrectFinanceExpenseClosedCashPaymentInput extends CorrectFinanceExpenseCashPaymentInput {
  confirmedUnpaid: boolean;
}

export interface PayFinanceExpenseInput extends IdempotentRequest {
  expenseId: Id;
  paymentMethodCode: string;
  fromCash: boolean;
  expectedRevision?: number;
  authorizerPin: string;
}

export interface ReceiveFinanceExpenseReturnInput extends IdempotentRequest {
  expenseId: Id;
  expectedRevision: number;
  destination: "CASH_SESSION" | "EXTERNAL";
  paymentMethodCode: string;
  reason: string;
  authorizerPin?: string;
}

export interface CreateFinanceRecurringInput extends IdempotentRequest {
  title: string;
  category: string;
  kind: "FIXED" | "PAYROLL";
  amountMinor: MoneyMinor;
  dayOfMonth: number;
  startMonth: string;
  employeeId?: Id | null;
  authorizerPin: string;
}

export interface SettleCustomerAccountInput extends IdempotentRequest {
  customerId: Id;
  amountMinor: MoneyMinor;
  methodCode: string;
  reference?: string | null;
  /** Omitir para imputar a los cargos más antiguos. */
  orderIds?: Id[];
}

export interface AdjustCustomerAccountInput extends IdempotentRequest {
  customerId: Id;
  reason: string;
  authorizerPin: string;
  charges: {
    orderId: Id;
    expectedOutstandingMinor: MoneyMinor;
    outstandingMinor: MoneyMinor;
  }[];
}

export interface OrderActionGuardDto {
  allowed: boolean;
  reason: string | null;
  suggestedAction: "CONFIRM" | "OPEN_PAYMENT" | "DISCARD_DRAFT" | null;
}

export interface CompleteOrderInput extends PayOrderInput {
  finalStatus: "DELIVERED";
}

export interface CancelOrderInput extends IdempotentRequest {
  orderId: Id;
  reason: string;
  authorizerPin: string;
}

export interface ChangeOrderTableInput extends IdempotentRequest {
  orderId: Id;
  targetTableId: Id;
  authorizerPin: string;
  reason?: string;
}

export interface SettleDeliveryInput extends IdempotentRequest {
  ledgerIds: Id[];
  reason: string;
  authorizerPin: string;
  /** One active payment method for the selected batch; legacy callers use CASH. */
  paymentMethodCode?: string;
}

export interface AppUpdateStatusDto {
  /** Optional local Windows recovery point, without exposing filesystem paths. */
  preUpdateBackupAt?: string;
  previousUpdateIncomplete?: boolean;
  state: "DISABLED" | "IDLE" | "CHECKING" | "CURRENT" | "DOWNLOADING" | "READY" | "INSTALLING" | "ERROR";
  currentVersion: string;
  availableVersion: string | null;
  progress: number | null;
  message: string;
}

export * from "./web-commerce";
export * from "./kitchen-circuit";
import type { KitchenCircuit, KitchenMarkInput } from "./kitchen-circuit";
export * from "./tutorial";
import type { SaveTutorialProgressInput, TutorialProgressDto } from "./tutorial";
import type { WebCommerceApi, WebInboxReception, WebSiteStatus, WebSyncStatus } from "./web-commerce";

export * from "./waiter-desk";
import type { WaiterDeskApi } from "./waiter-desk";
export interface BackupContents {
  cashOpen: boolean;
  lastClosedAt: string | null;
  lastPaymentAt: string | null;
}

export interface BackupInspection extends BackupContents {
  fileName: string;
  modifiedAt: string;
  sizeBytes: number;
}

export interface AutomaticBackupStatus {
  daily: boolean;
  onClose: boolean;
  keep: number;
  directory: string;
  defaultDirectory?: boolean;
  lastSuccessAt: string | null;
  lastFile: string | null;
  lastError: string | null;
  lastTrigger: "daily" | "close" | "manual" | null;
}

export type PrinterDiagnostic =
  | { state: "DETECTED" | "PREVIEW" }
  | { state: "PROBLEM"; reason: string };

/** Local observations only. Null means the check failed, not that a service is disabled. */
export interface ShiftDiagnostics {
  checkedAt: string;
  printing: { kitchen: PrinterDiagnostic; bill: PrinterDiagnostic } | null;
  mobile: {
    configured: boolean;
    cashOpen: boolean;
    failed: boolean;
    lastCheckedAt: string | null;
    waiterDevices: number;
    cashierDevices: number;
  } | null;
  store: {
    registration: WebSiteStatus["state"];
    sync: Pick<WebSyncStatus, "state" | "lastSyncedAt">;
    linked: boolean;
  } | null;
  inbox: { reception: WebInboxReception; pendingCount: number } | null;
  backup: (Pick<AutomaticBackupStatus, "daily" | "onClose" | "defaultDirectory" | "lastSuccessAt"> & {
    failed: boolean;
  }) | null;
}

export * from "./qr-payments";
import type { QrPaymentsApi } from "./qr-payments";
export * from "./fiscal-preview";
export * from "./fiscal-documents";
import type { FiscalPreviewApi } from "./fiscal-preview";
export interface DesktopApi extends WebCommerceApi, WaiterDeskApi, QrPaymentsApi, FiscalPreviewApi {
  getShiftDiagnostics?(): Promise<ShiftDiagnostics>;
  getKitchenCircuit?(input?: { cashSessionId?: Id }): Promise<KitchenCircuit>;
  recordKitchenMilestone?(input: KitchenMarkInput): Promise<void>;
  getTutorialProgress(): Promise<TutorialProgressDto>;
  saveTutorialProgress(input: SaveTutorialProgressInput): Promise<TutorialProgressDto>;
  isInitialAdminPinSetupRequired(): Promise<boolean>;
  getOperatorSession?(): Promise<OperatorSessionDto>;
  switchOperator?(input: { userId: Id; pin: string }): Promise<void>;
  lockOperator?(): Promise<void>;
  setInitialAdminPin(input: { currentPin: string; newPin: string }): Promise<{ configured: true }>;
  askPosAssistantAi(input: PosAssistantAiInput): Promise<PosAssistantAiResult>;
  listIngredients(): Promise<IngredientDto[]>;
  saveIngredient(input: SaveIngredientInput): Promise<IngredientDto>;
  getProductCostConfiguration(input: { productId: string }): Promise<ProductCostConfigurationDto>;
  setProductCostConfiguration(input: SetProductCostConfigurationInput): Promise<ProductCostConfigurationDto>;
  getAppUpdateStatus(): Promise<AppUpdateStatusDto>;
  checkAppUpdate(): Promise<AppUpdateStatusDto>;
  installAppUpdate(): Promise<AppUpdateStatusDto>;
  getLicenseStatus(): Promise<LicenseStatusDto>;
  signInLicenseAccount(input: { email: string; password: string }): Promise<LicenseStatusDto>;
  signOutLicenseAccount(): Promise<LicenseStatusDto>;
  requestLicenseAccess(input: {
    businessName: string;
    webSite?: { slug: string; whatsappNumber: string };
  }): Promise<LicenseStatusDto>;
  activateLicense(input: { code: string }): Promise<LicenseStatusDto>;
  refreshLicense(): Promise<LicenseStatusDto>;
  bootstrap(options?: { deliveryScope?: "OPERATIONAL" }): Promise<BootstrapDto>;
  getDeliveryHistory(input: DeliveryHistoryInput): Promise<DeliveryHistoryDto>;
  getProductImage(input: { productId: Id }): Promise<string | null>;
  getOrder(input: { orderId: Id }): Promise<OrderDto>;
  getDeliveryProjection(input: { orderId: Id; previousDriverId?: Id | null; includeFinancials?: boolean }): Promise<DeliveryProjectionDto>;
  getOrderPrintState(input: { orderId: Id; includeConfirmation?: boolean }): Promise<OrderPrintStateDto>;
  ensureTable(input: { number: number }): Promise<RestaurantTableDto>;
  openCashSession(input: OpenCashSessionInput): Promise<CashSessionDto>;
  registerCashMovement(input: CashMovementInput): Promise<CashSessionDto>;

  reverseCashMovement(input: ReverseCashMovementInput): Promise<CashSessionDto>;
  reverseDeliverySettlement(
    input: ReverseDeliverySettlementInput,
  ): Promise<DeliveryLedgerDto>;

  closeCashSession(input: CloseCashSessionInput): Promise<CashSessionDto>;
  listCashSessionHistory(): Promise<CashSessionHistoryItemDto[]>;
  listCashSessionHistoryPage(input?: CashHistoryInput): Promise<CashSessionHistoryPageDto>;
  getShiftAudit(input: ShiftAuditInput): Promise<ShiftAuditDto>;
  getShiftOrderAudit(input: ShiftOrderAuditInput): Promise<ShiftOrderAuditDto>;
  getDeliveryShipments(input: DeliveryShipmentsInput): Promise<DeliveryShipmentsDto>;
  getCashSessionReport(
    filters: CashSessionReportFilters,
  ): Promise<CashSessionReportDto>;
  markOrderServed(input: MarkOrderServedInput): Promise<OrderDto>;
  createOrder(input: CreateOrderInput): Promise<OrderDto>;
  repeatOrder(input: RepeatOrderInput): Promise<OrderDto>;
  updateDraftOrder(input: UpdateDraftOrderInput): Promise<OrderDto>;
  updateOrderIntake(input: UpdateOrderIntakeInput): Promise<OrderDto>;
  confirmOrder(input: ConfirmOrderInput): Promise<OrderDto>;
  discardDraftOrder(input: { orderId: Id }): Promise<{ discarded: boolean }>;
  addOrderItem(input: AddOrderItemInput): Promise<OrderDto>;
  updateOrderItemQuantity(
    input: UpdateOrderItemQuantityInput,
  ): Promise<OrderDto>;
  updateOrderItemPrice(input: UpdateOrderItemPriceInput): Promise<OrderDto>;
  updateOrderItemNotes(input: UpdateOrderItemNotesInput): Promise<OrderDto>;
  addHalfAndHalfItem(input: AddHalfAndHalfItemInput): Promise<OrderDto>;
  addComboItem(input: AddComboItemInput): Promise<OrderDto>;
  removeOrderItem(input: { orderId: Id; itemId: Id }): Promise<OrderDto>;
  addOrderItemModifier(input: {
    orderId: Id;
    itemId: Id;
    modifierId: Id;
    scope: ModifierScope;
  }): Promise<OrderDto>;
  removeOrderItemModifier(input: {
    orderId: Id;
    modifierId: Id;
  }): Promise<OrderDto>;
  applyOrderDiscount(input: {
    orderId: Id;
    mode: "PERCENTAGE" | "FIXED";
    value: number;
    reason: string;
    authorizerPin: string;
  }): Promise<OrderDto>;
  applyOrderDeposit(input: {
    orderId: Id;
    depositMinor: MoneyMinor;
    notes?: string | null;
    authorizerPin: string;
  }): Promise<OrderDto>;
  updateOrderStatus(input: {
    orderId: Id;
    status: OrderOperationalStatus;
  }): Promise<OrderDto>;
  assignDeliveryDriver(input: {
    orderId: Id;
    driverUserId: Id | null;
    driverRemunerationMinor?: number | null;
  }): Promise<OrderDto>;
  payOrder(input: PayOrderInput): Promise<OrderDto>;
  refundPayment(input: RefundPaymentInput): Promise<OrderDto>;
  reopenOrder(input: ReopenOrderInput): Promise<OrderDto>;
  completeOrder(input: CompleteOrderInput): Promise<OrderDto>;
  cancelOrder(input: CancelOrderInput): Promise<OrderDto>;
  changeOrderTable(input: ChangeOrderTableInput): Promise<OrderDto>;
  printOrder(input: {
    orderId: Id;
    paymentId?: Id;
    kind: "KITCHEN_ORDER" | "CUSTOMER_BILL";
    kitchenScope?: KitchenPrintScope;
  }): Promise<{ jobId: Id; status: string }>;
  retryPrint(input: { jobId: Id }): Promise<{ jobId: Id; status: string }>;
  confirmPrintReceived?(input: { jobId: Id }): Promise<void>;
  /** Only the paper detected for the report destination, not the printer inventory. */
  getCashReportPaper(): Promise<PrinterPaperWidth | null>;
  printCashSessionReport(input: {
    filters: CashSessionReportFilters;
    sections?: CashSessionReportPrintSections;
  }): Promise<{ printed: boolean; message: string }>;
  searchCustomers(query: string): Promise<CustomerDto[]>;
  searchCustomersPage(
    input: SearchCustomersPageInput,
  ): Promise<CustomerSearchPageDto>;
  getCustomerProfile(input: CustomerProfileInput): Promise<CustomerProfileDto>;
  settleCustomerAccount(
    input: SettleCustomerAccountInput,
  ): Promise<CustomerProfileDto>;
  adjustCustomerAccount(
    input: AdjustCustomerAccountInput,
  ): Promise<CustomerProfileDto>;
  createCustomer(input: {
    name: string;
    phone: string;
    notes?: string | null;
    preferences?: string | null;
    tags?: string[];
    preferredPaymentMethodCode?: string | null;
    address?: string | null;
    addresses?: CustomerAddressInput[];
  }): Promise<CustomerDto>;
  updateCustomer(input: UpdateCustomerInput): Promise<CustomerDto>;
  setCustomerActive(input: {
    customerId: Id;
    active: boolean;
    reason: string;
    authorizerPin: string;
  }): Promise<CustomerDto>;
  mergeCustomers(input: {
    sourceCustomerId: Id;
    targetCustomerId: Id;
    reason: string;
    authorizerPin: string;
  }): Promise<CustomerDto>;
  createCategory(input: CreateCategoryInput): Promise<CategoryDto>;
  updateCategory(input: UpdateCategoryInput): Promise<CategoryDto>;
  deleteCategory(input: {
    categoryId: Id;
    reason: string;
    authorizerPin: string;
  }): Promise<{ deleted: true }>;
  getPriceBooks(): Promise<PriceBooksDto>;
  savePriceBook(input: SavePriceBookInput): Promise<PriceBooksDto>;
  assignPriceBooks(input: AssignPriceBooksInput): Promise<PriceBooksDto>;
  importProducts(input: ImportProductsInput): Promise<ProductDto[]>;
  createProduct(input: CreateProductInput): Promise<ProductDto>;
  createCombo(input: CreateComboInput): Promise<ProductDto>;
  updateProduct(input: UpdateProductInput): Promise<ProductDto>;
  configureProductCombo(input: ConfigureProductComboInput): Promise<ProductDto>;
  deleteProduct(input: {
    productId: Id;
    reason: string;
    authorizerPin: string;
  }): Promise<{ deleted: true }>;
  bulkUpdateProducts(input: BulkUpdateProductsInput): Promise<ProductDto[]>;
  createModifier(input: {
    groupName: string;
    name: string;
    priceMinor: MoneyMinor;
  }): Promise<ModifierDto>;
  listPurchases(): Promise<PurchaseDto[]>;
  createPurchase(input: CreatePurchaseInput): Promise<PurchaseDto>;
  cancelPurchase(input: CancelPurchaseInput): Promise<PurchaseDto>;
  correctPurchaseItemProduct(
    input: CorrectPurchaseItemProductInput,
  ): Promise<PurchaseDto>;
  correctPurchaseMetadata(
    input: CorrectPurchaseMetadataInput,
  ): Promise<PurchaseDto>;
  correctPurchaseItemQuantity(
    input: CorrectPurchaseItemQuantityInput,
  ): Promise<PurchaseDto>;
  correctPurchaseItemCost(
    input: CorrectPurchaseItemCostInput,
  ): Promise<PurchaseDto>;
  getFinanceProductCosts(): Promise<FinanceReportDto["productCosts"]>;
  getFinanceBooks(input: FinanceBooksInput): Promise<FinanceBooksDto>;
  postFinanceEntry(input: FinanceEntryInput): Promise<FinanceBookEvent>;
  getFinanceReport(input: {
    /** Skip recurring expense generation for read-only analytics. */
    readOnly?: boolean;
    from: string;
    to: string;
  }): Promise<FinanceReportDto>;
  createFinanceExpense(
    input: CreateFinanceExpenseInput,
  ): Promise<FinanceExpenseDto>;
  payFinanceExpense(input: PayFinanceExpenseInput): Promise<FinanceExpenseDto>;
  unmarkFinanceExpensePayment(
    input: UnmarkFinanceExpensePaymentInput,
  ): Promise<FinanceExpenseDto>;
  correctFinanceExpenseCashPayment(
    input: CorrectFinanceExpenseCashPaymentInput,
  ): Promise<FinanceExpenseDto>;
  correctFinanceMonthlyExpense(
    input: CorrectFinanceMonthlyExpenseInput,
  ): Promise<FinanceExpenseDto>;
  cancelFinanceMonthlyExpense(
    input: CancelFinanceExpenseInput,
  ): Promise<FinanceExpenseDto>;
  correctFinanceExpenseClosedCashPayment(
    input: CorrectFinanceExpenseClosedCashPaymentInput,
  ): Promise<FinanceExpenseDto>;
  receiveFinanceExpenseReturn(
    input: ReceiveFinanceExpenseReturnInput,
  ): Promise<FinanceExpenseDto>;
  correctFinanceExpense(
    input: CorrectFinanceExpenseInput,
  ): Promise<FinanceExpenseDto>;
  cancelFinanceExpense(
    input: CancelFinanceExpenseInput,
  ): Promise<FinanceExpenseDto>;
  createFinanceRecurring(
    input: CreateFinanceRecurringInput,
  ): Promise<FinanceRecurringDto>;
  stopFinanceRecurring(input: {
    recurringId: Id;
    authorizerPin: string;
  }): Promise<FinanceRecurringDto>;
  setFinanceProductCost(input: {
    productId: Id;
    unitCostMinor: MoneyMinor | null;
  }): Promise<void>;
  adjustStock(input: {
    productId: Id;
    newStockMinor: number;
    reason: string;
    authorizerPin: string;
  }): Promise<ProductDto>;
  createUser(input: {
    fiscalAccess?: import("./fiscal-documents").FiscalAccess[];
    staffNumber?: number;
    fullName: string;
    roleCode: "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "DELIVERY_DRIVER";
    pin: string;
    authorizerPin: string;
  }): Promise<UserDto>;
  createDriver(input: {
    staffNumber?: number;
    fullName: string;
    authorizerPin: string;
  }): Promise<UserDto>;
  updateUser(input: {
    fiscalAccess?: import("./fiscal-documents").FiscalAccess[];
    userId: Id;
    staffNumber?: number;
    roleCode: "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "DELIVERY_DRIVER";
    active: boolean;
    newPin?: string | null;
    reason: string;
    authorizerPin: string;
  }): Promise<UserDto>;
  deleteUser(input: {
    userId: Id;
    reason: string;
    authorizerPin: string;
  }): Promise<{ deleted: true }>;
  settleDelivery(input: SettleDeliveryInput): Promise<DeliveryLedgerDto[]>;

  configureTables(input: { count: number }): Promise<RestaurantTableDto[]>;
  createTableSector(input: { name: string }): Promise<TableSectorDto>;
  updateTableSector(input: {
    sectorId: Id;
    name: string;
    sortOrder?: number;
  }): Promise<TableSectorDto>;
  deleteTableSector(input: {
    sectorId: Id;
  }): Promise<{ deleted: true; fallbackSectorId: Id }>;
  createFloorPlanShape(input: {
    sectorId: Id;
    kind: FloorPlanShapeDto["kind"];
    label?: string | null;
    color: string;
    points?: Array<{ x: number; y: number }>;
    strokeColor?: string;
    strokeWidth?: number;
    fillOpacity?: number;
    layoutX: number;
    layoutY: number;
    layoutWidth: number;
    layoutHeight: number;
  }): Promise<FloorPlanShapeDto>;
  updateFloorPlanShape(input: {
    shapeId: Id;
    sectorId: Id;
    kind: FloorPlanShapeDto["kind"];
    label?: string | null;
    color: string;
    points?: Array<{ x: number; y: number }>;
    strokeColor?: string;
    strokeWidth?: number;
    fillOpacity?: number;
    layoutX: number;
    layoutY: number;
    layoutWidth: number;
    layoutHeight: number;
    sortOrder?: number;
  }): Promise<FloorPlanShapeDto>;
  deleteFloorPlanShape(input: { shapeId: Id }): Promise<{ deleted: true }>;
  updateTable(input: {
    tableId: Id;
    number: number;
    name?: string | null;
    active: boolean;
    sortOrder?: number;
    sectorId?: Id;
    layoutX?: number;
    layoutY?: number;
    layoutWidth?: number;
    layoutHeight?: number;
    shape?: RestaurantTableDto["shape"];
  }): Promise<RestaurantTableDto>;
  deleteTable(input: { tableId: Id }): Promise<{ deleted: true }>;
  exportSalesCsv(filters?: ReportFilters): Promise<{ path: string | null }>;
  getDetailedReport(filters: ReportFilters): Promise<DetailedReportDto>;
  getOwnerExceptions(input: OwnerExceptionsInput): Promise<OwnerExceptionsDto>;
  getOwnerPace(input: OwnerPaceInput): Promise<OwnerPaceDto>;
  getDiningPerformance(input: DiningPerformanceInput): Promise<DiningPerformanceDto>;
  setDiningGuests(input: SetDiningGuestsInput): Promise<OrderDto>;
  getAuditLog(input: AuditLogInput): Promise<AuditEntryDto[]>;
  createBackup(): Promise<{ path: string | null }>;
  inspectBackup?(): Promise<BackupInspection | null>;
  getAutomaticBackups?(): Promise<AutomaticBackupStatus>;
  onAutomaticBackupProblem?(listener: (failed: boolean) => void): () => void;
  configureAutomaticBackups?(input: Pick<AutomaticBackupStatus, "daily" | "onClose" | "keep">): Promise<AutomaticBackupStatus>;
  chooseBackupDirectory?(): Promise<AutomaticBackupStatus>;
  runAutomaticBackup?(): Promise<AutomaticBackupStatus>;
  restoreBackup(pin: string, source?: "BEFORE_UPDATE"): Promise<{ path: string | null; restored: boolean }>;
  listPrinters(): Promise<PrinterDeviceDto[]>;
  testPrinter(input: {
    kind: "KITCHEN_ORDER" | "CUSTOMER_BILL";
    settings?: AppSettingsDto;
  }): Promise<{ printed: boolean; message: string }>;
  saveSettings(settings: AppSettingsDto): Promise<AppSettingsDto>;
  getDashboard(businessDate?: BusinessDate): Promise<DashboardSummaryDto>;
}

export interface PosAssistantAiInput {
  requestId: string;
  text: string;
  staffNumber: number;
  pin: string;
}
export type PosAssistantAiResult =
  | { ok: true; questionId: string | null; remaining: { user: number; merchant: number } }
  | { ok: false; code: "unavailable" | "unauthorized" | "user_daily_limit" | "merchant_daily_limit" | "cooldown" | "invalid" | "duplicate"; retryAfter?: number; remaining?: { user: number; merchant: number } };

declare global {
  interface Window {
    gastronomy: DesktopApi;
  }
}
export * from "./catalog-import";
