import type {
  AuditEntryDto,
  TutorialProgressDto,
  BootstrapDto,
  CategoryDto,
  HalfAndHalfAssignment,
  CustomerDto,
  DeliveryLedgerDto,
  DriverDeliveryActivityDto,
  DeliveryProjectionDto,
  DesktopApi,
  DetailedReportDto,
  FloorPlanShapeDto,
  CashSessionDto,
  CashSessionReportDto,
  CashSessionReportFilters,
  CashSessionHistoryItemDto,
  CashHistoryInput,
  CashSessionHistoryPageDto,
  CashMovementType,
  OrderDto,
  CustomerProfileDto,
  OrderPrintStateDto,
  MarkOrderServedInput,
  OrderItemDto,
  ProductDto,
  PriceBookDto, PriceBooksDto, PriceChannel, SavePriceBookInput, AssignPriceBooksInput,
  PurchaseDto,
  FinanceExpenseDto,
  FinanceInsightsDto,
  FinanceBookEvent, FinanceBooksDto, FinanceBooksInput, FinanceEntryInput,
  FinanceExpenseReturnDto,
  ReceiveFinanceExpenseReturnInput,
  CorrectFinanceExpenseInput,
  CorrectFinanceMonthlyExpenseInput,
  CorrectFinanceExpenseCashPaymentInput,
  CorrectFinanceExpenseClosedCashPaymentInput,
  CorrectPurchaseItemCostInput,
  CancelPurchaseInput,
  CorrectPurchaseItemProductInput,
  CorrectPurchaseItemQuantityInput,
  CancelFinanceExpenseInput,
  UnmarkFinanceExpensePaymentInput,
  PayFinanceExpenseInput,
  FinanceRecurringDto,
  ReportFilters,
  UserDto,
  AddComboItemInput,
  ConfigureProductComboInput,
  CreateComboInput,
  RepeatOrderInput,
  IngredientDto, SaveIngredientInput, ProductCostConfigurationDto, SetProductCostConfigurationInput,
  AdjustCustomerAccountInput,
} from "@gastronomy/contracts";
import { assertTutorialProgressInput, isPriceBookRoundingIncrementMinor, normalizeImportProductsInput } from "@gastronomy/contracts";
import { buildFinanceBooks, validateFinanceEntry, financeClosingSnapshot, financeMonthRange, withFinanceBookResults, calculateFinanceRecovery, projectFinanceRecurringExpenses, sortTableRows, normalizeKitchenName } from "@gastronomy/domain";
import { demoFinanceBookSources, applyDemoFinanceBookChange } from "./finance-book-sources";
import { createDemoBootstrap, emptyDashboard } from "./demo-data";
import { billContent, tableCollection } from "@gastronomy/domain";
import { beginDemoDining, trackDemoRelease, buildDemoDiningPerformance, type DemoDiningVisits } from "./owner-dining";
import { buildDemoOwnerExceptions } from "./owner-exceptions";
import { buildDemoOwnerPace } from "./owner-pace";
import { assertOwnerPeriod } from "@gastronomy/contracts";
import { populateRepeatedDemoOrder } from "./repeat-order";
import { getShiftAudit as getDemoShiftAudit, getShiftOrderAudit as getDemoShiftOrderAudit, snapshotOrdersAtClose } from "./shift-audit";
import { projectDemoShipments } from "./delivery-shipments";
import { auditActionLabel, paymentStatusLabels, statusLabels, typeLabels } from "../lib";
import {
  assertOffPremiseCustomer,
  assertOrderTransition,
  assertAppSettings,
  assertOperationalTransition,
  accountPaymentMinor,
  assertAccountReversal,
  assertOrderAction,
  assertOrderItemPrice,
  captureKitchenPrint,
  getKitchenChanges,
  snapshotKitchenOptions,
  readKitchenBaseline,
  type KitchenBaseline,
  paymentStatusFor,
  businessDateFromOpening,
  assertComboDefinition,
  calculateComboPrice,
  calculateHalfAndHalfBase,
  canCombineHalves,
  halfAndHalfItemName,
  legacyPizzaGroups,
  normalizeHalfAndHalfConfig,
  resolveHalfAndHalfGroup,
  validateHalfAndHalfAssignment,
  calculateBookPrice,
  applyBookAdjustment,
  assertComboLineAmount,
  assertIngredientValues,
  calculateIngredientRecipeCost,
  createRecipeCostCalculator,
  calculateOrderItemCost,
  planLegacyChannelPrices,
  resolveCustomerAccountAdjustments,
  validateTableSplitPayment,
  canAddTableRound,
  hasActiveTableSplit,
  cashRestockAlerts,
  cashWeeklyComparison,
} from "@gastronomy/domain";

export const DEMO_STORAGE_KEY = "delta-nube-gastronomia.demo.v5";
const DEMO_PIN = "1234";
const SUMMARY_ONLY_SEED_SESSION = "cash-demo-old";

const SENSITIVE_DEMO_AUDIT_ACTIONS = new Set([
  "CAJA_ABIERTA",
  "CAJA_INCOME",
  "CAJA_EXPENSE",
  "CAJA_WITHDRAWAL",
  "CAJA_ADJUSTMENT",
  "CAJA_CERRADA",
  "ORDER_ITEM_PRICE_OVERRIDDEN",
  "ORDER_EDITED_AFTER_PRINT",
  "PRODUCTO_QUITADO",
  "MODIFICADOR_QUITADO",
  "DESCUENTO_APLICADO",
  "PAGO_DEVUELTO",
  "FINANCE_BOOK_ENTRY",
  "PEDIDO_CANCELADO",
  "ORDER_SERVED",
  "ORDER_REOPENED",
  "CUSTOMER_ARCHIVED",
  "CUSTOMER_ACCOUNT_ADJUSTED",
  "CUSTOMER_MERGED",
  "CUSTOMER_MERGE_RECEIVED",
  "CATEGORY_DELETED",
  "PRODUCT_DELETED",
  "PRODUCTO_ACTUALIZADO",
  "PRODUCTOS_ACTUALIZADOS_EN_LOTE",
  "PRICE_BOOK_CREATED",
  "PRICE_BOOK_UPDATED",
  "PRICE_BOOKS_ASSIGNED",
  "STOCK_AJUSTADO",
  "PURCHASE_CREATED",
  "PURCHASE_METADATA_CORRECTED",
  "PURCHASE_ITEM_COST_CORRECTED",
  "PURCHASE_ITEM_QUANTITY_CORRECTED",
  "FINANCE_EXPENSE_CORRECTED",
  "FINANCE_EXPENSE_CANCELLED",
  "FINANCE_MONTHLY_EXPENSE_CORRECTED",
  "FINANCE_MONTHLY_EXPENSE_CANCELLED",
  "FINANCE_EXPENSE_PAID",
  "FINANCE_EXPENSE_PAYMENT_UNMARKED",
  "FINANCE_EXPENSE_CASH_PAYMENT_CORRECTED",
  "FINANCE_EXPENSE_CLOSED_PAYMENT_CORRECTED",
  "FINANCE_EXPENSE_RETURN_RECEIVED",
  "USUARIO_CREADO",
  "DRIVER_CREATED",
  "USUARIO_ACTUALIZADO",
  "USER_DELETED",
  "RENDICION_LIQUIDADA",
  "MESA_ELIMINADA",
  "SECTOR_ELIMINADO",
  "CONFIGURACION_GUARDADA",
]);

export interface DemoStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

interface DemoState {
  splitPaymentReceipts?: Record<string, { fingerprint: string; orderId: string }>;
  diningVisits?: DemoDiningVisits;
  completedOrderReceipts?: Record<string, { fingerprint: string; orderId: string }>;
  version: 13;
  tutorialProgress?: Record<string, TutorialProgressDto>;
  priceBooks?: PriceBookDto[];
  priceBookAssignments?: Record<PriceChannel, string>;
  orderNumbersByCashSession?: Record<string, number>;
  paymentCashSessionById?: Record<string, string | null>;
  data: BootstrapDto;
  printSnapshots?: Record<string, {
    ticket: OrderDto;
    kitchenQuantities: Record<string, number>;
    baseline?: KitchenBaseline | null;
  }>;
  historicalSessions: CashSessionDto[];
  summaryOnlyCashSessionIds: string[];
  orderEvents?: import("./shift-audit").DemoOrderEvent[];
  orderReopenReceipts?: Record<string, { fingerprint: string; result: OrderDto }>;
  orderReopenEvents?: Array<{ id: string; orderId: string; sessionId: string; paymentIds: string[]; amountMinor: number; reason: string; createdAt: string }>;
  settlementAtClose?: Record<string,Record<string,string>>;
  orderCloseSnapshots?: Record<string, Record<string, OrderDto>>;
  movements: Array<{
    id: string;
    sessionId: string;
    type: CashMovementType;
    amountMinor: number;
    affectsCash: boolean;
    paymentMethodCode: string | null;
    orderId: string | null;
    referenceId?: string;
    receivedMinor?: number | null;
    reference?: string | null;
    authorizerName?: string | null;
    userId: string;
    reason: string | null;
    createdAt: string;
  }>;
  customers: CustomerDto[];
  accountReceipts?: Array<{
    id: string;
    customerId: string;
    movementId: string;
    createdAt: string;
    amountMinor: number;
    methodCode: string;
    methodName: string;
    reference: string | null;
    allocations: Array<{
      orderId: string;
      orderNumber: number;
      amountMinor: number;
    }>;
  }>;
  customerAccountAdjustments?: Record<string, number>;
  customerAccountAdjustmentReceipts?: Record<string, { fingerprint: string }>;
  audit: AuditEntryDto[];
  purchases: PurchaseDto[];
  purchaseReceipts: Record<string, { purchaseId: string; requestJson: string; result?: PurchaseDto }>;
  purchaseMetadataCorrectionReceipts?: Record<string, { fingerprint: string; result: PurchaseDto }>;
  purchaseCancellations?: Array<{ id: string; purchaseId: string; purchaseRevision: number; reason: string; createdAt: string; operatorUserId: string; authorizerUserId: string }>;
  purchaseCancellationReceipts?: Record<string, { fingerprint: string; result: PurchaseDto }>;
  purchaseItemProductCorrections?: Array<{ id: string; purchaseId: string; purchaseItemId: string; previousProductId: string; previousProductName: string; correctedProductId: string; correctedProductName: string; purchaseRevision: number; reason: string; operatorUserId: string; authorizerUserId: string; createdAt: string }>;
  purchaseItemProductCorrectionReceipts?: Record<string, { fingerprint: string; result: PurchaseDto }>;
  purchaseItemCostCorrections?: Array<{
    id: string; purchaseId: string; purchaseItemId: string;
    previousUnitCostMinor: number; correctedUnitCostMinor: number;
    previousLineTotalMinor: number; correctedLineTotalMinor: number;
    purchaseRevision: number; reason: string; operatorUserId: string;
    authorizerUserId: string; createdAt: string;
  }>;
  purchaseItemCostCorrectionReceipts?: Record<string, { fingerprint: string; result: PurchaseDto }>;
  purchaseItemQuantityCorrections?: Array<{
    id: string; purchaseId: string; purchaseItemId: string;
    previousQuantityMinor: number; correctedQuantityMinor: number;
    unitCostMinor: number; previousLineTotalMinor: number; correctedLineTotalMinor: number; purchaseRevision: number;
    reason: string; operatorUserId: string; authorizerUserId: string; createdAt: string;
  }>;
  purchaseItemQuantityCorrectionReceipts?: Record<string, { fingerprint: string; result: PurchaseDto }>;
  financeExpenses?: FinanceExpenseDto[];
  financeBookEvents?: FinanceBookEvent[];
  financeRecurring?: FinanceRecurringDto[];
  financeManualCosts?: Record<string, number>;
  ingredients?: IngredientDto[];
  productCostRecipes?: Record<string, { enabled: boolean; items: Array<{ ingredientId:string; quantityMicros:number }> }>;
  financeItemCosts?: Record<
    string,
    { unitCostMinor: number | null; quantity: number }
  >;
  orderRepeatReceipts?: Record<string, { fingerprint: string; result: OrderDto }>;
  comboConfigReceipts?: Record<string, { fingerprint: string; result: ProductDto }>;
  comboCreateReceipts?: Record<string, { fingerprint: string; result: ProductDto }>;
  catalogImportReceipts?: Record<string, { fingerprint: string; result: ProductDto[] }>;
  comboAddReceipts?: Record<string, { fingerprint: string; result: OrderDto }>;
  lineAddReceipts?: Record<string, string>;
  financeExpenseMovements?: Record<string, string>;
  financeExpenseRecoveryReceipts?: Record<string, { fingerprint: string; result: FinanceExpenseDto }>;
  financeExpensePaymentReceipts?: Record<string, { fingerprint: string; result: FinanceExpenseDto }>;
  financeExpensePaymentRevisionRequired?: Record<string, boolean>;
  serviceReceipts?: Record<string, { fingerprint: string; result: OrderDto }>;
  financeExpensePaymentCorrections?: Array<{
    id: string; expenseId: string; cashSessionId: string; cashSessionNumber: number;
    originalMovementId: string; compensationMovementId: string; amountMinor: number;
    paymentMethodCode: string; paymentMethodName: string; affectsCash: boolean;
    operatorUserId: string; authorizerUserId: string; reason: string; correctedAt: string;
    before: FinanceExpenseDto; after: FinanceExpenseDto;
  }>;
  financeExpenseClosedPaymentCorrections?: Array<{
    id: string; expenseId: string; cashSessionId: string; cashSessionNumber: number;
    originalMovementId: string; amountMinor: number; paymentMethodCode: string;
    paymentMethodName: string; affectsCash: boolean; operatorUserId: string;
    authorizerUserId: string; reason: string; correctedAt: string;
    before: FinanceExpenseDto; after: FinanceExpenseDto;
  }>;
  financeExpenseReturns?: Array<FinanceExpenseReturnDto & {
    operatorUserId: string; authorizerUserId: string | null;
    before: FinanceExpenseDto; after: FinanceExpenseDto;
  }>;
  sequence: number;
}

const clone = <T>(value: T): T => structuredClone(value);
const now = () => new Date().toISOString();
const today = () => now().slice(0, 10);
const normalizePhone = (value: string) => value.replace(/\D/g, "");
const normalizeCustomerSearch = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-AR");
const uid = (prefix: string, state: DemoState) =>
  `${prefix}-demo-${++state.sequence}`;
// Payments and movements share the persisted uid sequence. Seed records predate it.
const demoEventSequence = (id: string) => Number(/-demo-(\d+)$/.exec(id)?.[1] ?? 0);
const legacySeedStock = new Map<string, number>([
  ["prod-muzza", 35],
  ["prod-napo", 24],
  ["prod-especial", 18],
  ["prod-emp-carne", 80],
  ["prod-emp-jyq", 64],
  ["prod-gaseosa", 28],
  ["prod-agua", 42],
  ["prod-flan", 12],
]);

function normalizeProductPrices(
  prices: Array<{
    priceListCode: "SALON" | "TAKEAWAY" | "DELIVERY";
    amountMinor: number;
  }>,
) {
  const salon = prices.find((price) => price.priceListCode === "SALON");
  const offPremise =
    prices.find((price) => price.priceListCode === "TAKEAWAY") ??
    prices.find((price) => price.priceListCode === "DELIVERY");
  if (!salon || !offPremise)
    throw new Error("Completá los precios de Salón y Delivery / Para retirar.");
  if (
    ![salon.amountMinor, offPremise.amountMinor].every(
      (amount) => Number.isSafeInteger(amount) && amount >= 0,
    )
  )
    throw new Error("Ingresá precios válidos y dentro del rango permitido.");
  return [
    { priceListCode: "SALON" as const, amountMinor: salon.amountMinor },
    {
      priceListCode: "TAKEAWAY" as const,
      amountMinor: offPremise.amountMinor,
    },
    {
      priceListCode: "DELIVERY" as const,
      amountMinor: offPremise.amountMinor,
    },
  ];
}

function validateProductInventory(input: {
  stockMinor?: number | null;
  stockTargetMinor?: number | null;
  stockMinMinor?: number | null;
  stockCriticalMinor?: number | null;
  imageDataUrl?: string | null;
}) {
  for (const [label, value] of [
    ["stock inicial", input.stockMinor],
    ["stock objetivo", input.stockTargetMinor],
    ["stock mínimo", input.stockMinMinor],
    ["stock crítico", input.stockCriticalMinor],
  ] as const) {
    if (value != null && (!Number.isSafeInteger(value) || value < 0))
      throw new Error(`El ${label} no es válido.`);
  }
  if (
    (input.stockCriticalMinor != null &&
      input.stockMinMinor != null &&
      input.stockCriticalMinor > input.stockMinMinor) ||
    (input.stockMinMinor != null &&
      input.stockTargetMinor != null &&
      input.stockMinMinor > input.stockTargetMinor) ||
    (input.stockCriticalMinor != null &&
      input.stockTargetMinor != null &&
      input.stockCriticalMinor > input.stockTargetMinor)
  ) {
    throw new Error(
      "El stock debe respetar: crítico menor o igual al mínimo, y mínimo menor o igual al objetivo.",
    );
  }
  if (
    input.imageDataUrl != null &&
    (!/^data:image\/webp;base64,[a-z0-9+/]+=*$/i.test(input.imageDataUrl) ||
      input.imageDataUrl.length > 2_100_000)
  ) {
    throw new Error("La foto del producto debe ser una imagen WebP válida.");
  }
}

function validateCustomerInput(input: {
  name: string;
  phone: string;
  notes?: string | null;
  preferences?: string | null;
  tags?: string[];
  addresses?: Array<{
    label: string;
    address: string;
    notes?: string | null;
    deliveryFeeMinor?: number;
  }>;
}) {
  const name = input.name.trim();
  const phone = input.phone.trim();
  if (name.length < 2 || name.length > 120)
    throw new Error("El nombre debe tener entre 2 y 120 caracteres.");
  if (phone.length > 40 || phone.replace(/\D/g, "").length < 6)
    throw new Error("Ingresá un teléfono válido de hasta 40 caracteres.");
  if ((input.notes?.trim().length ?? 0) > 1_000)
    throw new Error("Las notas del cliente admiten hasta 1000 caracteres.");
  if ((input.preferences?.trim().length ?? 0) > 1_000)
    throw new Error("Las preferencias admiten hasta 1000 caracteres.");
  const tags = [...new Set((input.tags ?? []).map((tag) => tag.trim()))].filter(
    Boolean,
  );
  if (tags.length > 12 || tags.some((tag) => tag.length > 30))
    throw new Error("Usá hasta 12 etiquetas de 30 caracteres como máximo.");
  if ((input.addresses?.length ?? 0) > 20)
    throw new Error("Un cliente puede tener hasta 20 direcciones.");
  for (const address of input.addresses ?? []) {
    if (
      address.label.trim().length > 60 ||
      address.address.trim().length > 240 ||
      (address.notes?.trim().length ?? 0) > 500
    )
      throw new Error(
        "Revisá las direcciones: etiqueta 60, dirección 240 y referencia 500 caracteres como máximo.",
      );
    if (
      !Number.isSafeInteger(address.deliveryFeeMinor ?? 0) ||
      (address.deliveryFeeMinor ?? 0) < 0
    )
      throw new Error("El valor de envío de una dirección no es válido.");
  }
}

function validateFloorPlanShapeInput(input: {
  sectorId: string;
  kind: string;
  label?: string | null;
  color: string;
  layoutX: number;
  layoutY: number;
  layoutWidth: number;
  layoutHeight: number;
  points?: Array<{ x: number; y: number }>;
  strokeColor?: string;
  strokeWidth?: number;
  fillOpacity?: number;
}) {
  if (
    !["RECTANGLE", "ELLIPSE", "LINE", "POLYGON", "POLYLINE"].includes(
      input.kind,
    )
  )
    throw new Error("El tipo de figura no es válido.");
  if (!/^#[0-9A-F]{6}$/i.test(input.color))
    throw new Error("El color de la figura no es válido.");
  if ((input.label?.trim().length ?? 0) > 60)
    throw new Error("La etiqueta admite hasta 60 caracteres.");
  const points = input.points ?? [];
  const minimumPoints =
    input.kind === "POLYGON" ? 3 : input.kind === "POLYLINE" ? 2 : 0;
  const maximumPoints = minimumPoints ? 64 : 0;
  if (points.length < minimumPoints || points.length > maximumPoints)
    throw new Error("La cantidad de nodos de la figura no es válida.");
  if (
    !points.every(
      (point) =>
        Number.isFinite(point.x) &&
        Number.isFinite(point.y) &&
        point.x >= 0 &&
        point.x <= 100 &&
        point.y >= 0 &&
        point.y <= 100,
    )
  )
    throw new Error("Las coordenadas de la figura no son válidas.");
  if (!/^#[0-9A-F]{6}$/i.test(input.strokeColor ?? input.color))
    throw new Error("El color del borde no es válido.");
  if (
    !Number.isFinite(input.strokeWidth ?? 2) ||
    (input.strokeWidth ?? 2) < 1 ||
    (input.strokeWidth ?? 2) > 12
  )
    throw new Error("El grosor del borde no es válido.");
  if (
    !Number.isFinite(input.fillOpacity ?? 1) ||
    (input.fillOpacity ?? 1) < 0 ||
    (input.fillOpacity ?? 1) > 1
  )
    throw new Error("La opacidad del relleno no es válida.");
  if (
    ![
      input.layoutX,
      input.layoutY,
      input.layoutWidth,
      input.layoutHeight,
    ].every(Number.isFinite) ||
    input.layoutX < 0 ||
    input.layoutY < 0 ||
    input.layoutWidth < 2 ||
    input.layoutWidth > 100 ||
    input.layoutHeight < 2 ||
    input.layoutHeight > 100 ||
    input.layoutX + input.layoutWidth > 100 ||
    input.layoutY + input.layoutHeight > 100
  )
    throw new Error("La posición o el tamaño de la figura no es válido.");
}

function seedState(): DemoState {
  const updatedAt = now();
  const oldDate = new Date();
  oldDate.setDate(oldDate.getDate() - 120);
  const oldBusinessDate = oldDate.toISOString().slice(0, 10);
  const bootstrap = createDemoBootstrap();
  initializeHalfAndHalfGroups(bootstrap);
  for (const product of bootstrap.products) {
    product.priceBook = productBookFromPrices(product.prices, { SALON: "book-base", TAKEAWAY: "book-off-premise", DELIVERY: "book-off-premise" });
    product.printInKitchen ??= true;
    product.kitchenName ??= null;
  }
  return {
    version: 13,
    data: bootstrap,
    priceBooks: [{ id: "book-base", name: "Principal", adjustmentBps: 0, isBase: true }, { id: "book-off-premise", name: "Fuera de salón", adjustmentBps: 0, isBase: false }],
    priceBookAssignments: { SALON: "book-base", TAKEAWAY: "book-off-premise", DELIVERY: "book-off-premise" },
    summaryOnlyCashSessionIds: [SUMMARY_ONLY_SEED_SESSION],
    historicalSessions: [
      {
        id: SUMMARY_ONLY_SEED_SESSION,
        number: 1,
        businessDate: oldBusinessDate,
        openedAt: `${oldBusinessDate}T12:00:00.000Z`,
        closedAt: `${oldBusinessDate}T23:00:00.000Z`,
        openedByUserId: "user-admin",
        openedByName: "Administrador Demo",
        openingAmountMinor: 2_000_000,
        expectedAmountMinor: 8_500_000,
        countedAmountMinor: 8_500_000,
        differenceMinor: 0,
        closingFloatAmountMinor: 2_000_000,
        cashRemovedAmountMinor: 6_500_000,
        floatDifferenceMinor: 0,
        cashSalesMinor: 6_000_000,
        cashIncomeMinor: 500_000,
        cashExpenseMinor: 0,
        cashWithdrawalMinor: 0,
        cashRefundMinor: 0,
        salesTotalMinor: 8_000_000,
        salesByType: {
          DINE_IN: 5_000_000,
          TAKEAWAY: 1_000_000,
          DELIVERY: 2_000_000,
        },
        salesByPaymentMethod: [
          { code: "CASH", name: "Efectivo", amountMinor: 6_000_000 },
          { code: "TRANSFER", name: "Transferencia", amountMinor: 2_000_000 },
        ],
        status: "CLOSED",
      },
    ],
    orderCloseSnapshots: {},
    movements: [],
    customers: [
      {
        id: "customer-ana",
        name: "Ana Rodríguez",
        phone: "11 4444-9080",
        notes: "Timbre 4° B",
        preferences: "Prefiere contacto por WhatsApp.",
        tags: ["Frecuente"],
        preferredPaymentMethodCode: "TRANSFER",
        active: true,
        mergedIntoCustomerId: null,
        updatedAt,
        outstandingMinor: 0,
        addresses: [
          {
            id: "address-ana",
            label: "Casa",
            address: "Av. Rivadavia 3250, 4° B",
            notes: null,
            deliveryFeeMinor: 250_000,
          },
        ],
      },
      {
        id: "customer-mariana",
        name: "Mariana Pérez",
        phone: "11 5555-0182",
        notes: null,
        preferences: null,
        tags: [],
        preferredPaymentMethodCode: null,
        active: true,
        mergedIntoCustomerId: null,
        updatedAt,
        outstandingMinor: 0,
        addresses: [
          {
            id: "address-mariana",
            label: "Casa",
            address: "Av. San Martín 1420",
            notes: "Portón negro",
            deliveryFeeMinor: 320_000,
          },
        ],
      },
    ],
    audit: [],
    purchases: [],
    purchaseReceipts: {},
    sequence: 2000,
  };
}

function loadState(storage: DemoStorage): DemoState {
  try {
    const raw = storage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return seedState();
    const parsed = JSON.parse(raw) as Omit<DemoState, "version"> & {
      version: number;
    };
    if (
      ![5, 6, 7, 8, 9, 10, 11, 12, 13].includes(parsed.version) ||
      !parsed.data?.settings?.printing
    )
      return seedState();
    if (parsed.version === 5) {
      for (const product of parsed.data.products) {
        if (product.stockMinor === legacySeedStock.get(product.id))
          product.stockMinor *= 1000;
      }
      parsed.version = 6;
    }
    parsed.historicalSessions ??= [];
    // Older demo profiles contain the same summary-only sample, without this metadata.
    parsed.summaryOnlyCashSessionIds ??= [SUMMARY_ONLY_SEED_SESSION];
    parsed.orderCloseSnapshots ??= {};
    parsed.paymentCashSessionById ??= {};
    parsed.movements ??= [];
    parsed.purchases ??= [];
    parsed.ingredients ??= [];
    parsed.productCostRecipes ??= {};
    parsed.purchaseReceipts ??= {};
    parsed.financeExpenseRecoveryReceipts ??= {};
    parsed.financeExpensePaymentReceipts ??= {};
    parsed.financeExpensePaymentRevisionRequired ??= {};
    parsed.financeExpenseReturns ??= [];
    for (const expense of parsed.financeExpenses ?? []) {
      expense.revision ??= 0;
      expense.cancelledAt ??= null;
      expense.cancellationReason ??= null;
    }
    parsed.data.tableSectors ??= [
      { id: "sector-main", name: "Salón", sortOrder: 1 },
    ];
    parsed.data.floorPlanShapes ??= [];
    for (const shape of parsed.data.floorPlanShapes) {
      shape.points ??= [];
      shape.strokeColor ??= shape.color;
      shape.strokeWidth ??= 2;
      shape.fillOpacity ??= 1;
    }
    for (const table of parsed.data.tables) {
      table.sectorId ??= parsed.data.tableSectors[0]!.id;
      table.layoutX ??= 5 + ((table.number - 1) % 10) * 9.2;
      table.layoutY ??= 5 + (Math.floor((table.number - 1) / 10) % 10) * 9.2;
      table.layoutWidth ??= 7;
      table.layoutHeight ??= 7;
      table.shape ??= "SQUARE";
    }
    for (const product of parsed.data.products) {
      product.printInKitchen ??= true;
      product.kitchenName ??= null;
      product.stockTargetMinor ??= null;
      product.stockMinMinor ??= null;
      product.stockCriticalMinor ??= null;
      product.imageDataUrl ??= null;
    }
    for (const customer of parsed.customers) {
      if (
        !customer.updatedAt ||
        !Number.isFinite(Date.parse(customer.updatedAt))
      )
        customer.updatedAt = now();
      for (const address of customer.addresses) address.deliveryFeeMinor ??= 0;
      customer.preferences ??= null;
      customer.tags ??= [];
      customer.preferredPaymentMethodCode ??= null;
      customer.active ??= true;
      customer.mergedIntoCustomerId ??= null;
    }
    for (const ledger of parsed.data.deliveryLedger) {
      if (
        ledger.status === "PENDING" &&
        ledger.amountDueMinor <= ledger.settledAmountMinor
      ) {
        ledger.status = "SETTLED";
        ledger.settledAmountMinor = ledger.amountDueMinor;
        ledger.settledAt ??= ledger.createdAt;
      }
    }
    // Older demo profiles predate fee ownership; retain the historical default.
    parsed.data.settings.deliveryFeeBelongsToDriver ??= true;
    // Historical demo profiles predate this option; keep the feature enabled.
    parsed.data.settings.halfAndHalfEnabled ??= true;
    initializeHalfAndHalfGroups(parsed.data);
    for (const order of parsed.data.orders) {
      // Old paid orders followed the legacy rule that the driver owned the fee.
      if (order.paidMinor > 0) order.deliveryFeeBelongsToDriver ??= true;
      if (order.serviceRevision == null) {
        const serviceActive = order.type === "DINE_IN" &&
          order.lifecycleStatus === "CONFIRMED" &&
          !["DELIVERED", "CANCELLED"].includes(order.operationalStatus);
        order.servicePendingSince = serviceActive && order.items.length > 0
          ? order.createdAt
          : null;
        order.servedAt = null;
        order.serviceRevision = serviceActive && order.items.length > 0 ? 1 : 0;
      } else {
        order.servicePendingSince ??= null;
        order.servedAt ??= null;
      }
    }
    parsed.orderNumbersByCashSession ??= {};
    for (const order of parsed.data.orders) {
      if (order.cashSessionCreatedId)
        parsed.orderNumbersByCashSession[order.cashSessionCreatedId] = Math.max(
          parsed.orderNumbersByCashSession[order.cashSessionCreatedId] ?? 0,
          order.number,
        );
    }
    // Migrate legacy channel prices only when price books were never configured.
    if (!parsed.priceBooks) {
      const channels = ["SALON", "TAKEAWAY", "DELIVERY"] as const;
      const plan = planLegacyChannelPrices(
        parsed.data.products.map((product) => ({
          id: product.id,
          prices: Object.fromEntries(
            channels.map((channel) => [
              channel,
              product.prices.find((price) => price.priceListCode === channel)
                ?.amountMinor,
            ]),
          ) as Partial<Record<PriceChannel, number>>,
        })),
      );
      const baseId = "book-base";
      const deliveryId = "book-delivery";
      const takeawayId = "book-takeaway";
      const books: PriceBookDto[] = [
        { id: baseId, name: "Principal", adjustmentBps: 0, isBase: true },
        { id: deliveryId, name: "Delivery", adjustmentBps: 0, isBase: false },
      ];
      if (plan.separateTakeaway)
        books.push({
          id: takeawayId,
          name: "Retiro",
          adjustmentBps: 0,
          isBase: false,
        });
      parsed.priceBooks = books;
      parsed.priceBookAssignments = {
        SALON: baseId,
        TAKEAWAY: plan.separateTakeaway ? takeawayId : deliveryId,
        DELIVERY: deliveryId,
      };
      const planById = new Map(
        plan.products.map((product) => [product.id, product]),
      );
      for (const product of parsed.data.products) {
        const prices = planById.get(product.id)!;
        const overrides: Record<string, number> = {
          [deliveryId]: prices.delivery,
        };
        if (plan.separateTakeaway) overrides[takeawayId] = prices.takeaway;
        product.priceBook = { baseMinor: prices.salon, overrides };
      }
    }
    parsed.priceBooks ??= [{ id: "book-base", name: "Principal", adjustmentBps: 0, isBase: true }];
    parsed.priceBookAssignments ??= { SALON: parsed.priceBooks.find((book) => book.isBase)!.id, TAKEAWAY: parsed.priceBooks.find((book) => book.isBase)!.id, DELIVERY: parsed.priceBooks.find((book) => book.isBase)!.id };
    parsed.version = 13;
    for (const product of parsed.data.products) refreshProductPrices(product, parsed as DemoState);
    return parsed as DemoState;
  } catch {
    return seedState();
  }
}

function requirePin(pin: string) {
  if (pin !== DEMO_PIN)
    throw new Error("PIN incorrecto. En la demostración usá 1234.");
}

function roleName(role: UserDto["roleCode"]) {
  return (
    {
      ADMIN: "Administrador",
      MANAGER: "Encargado",
      CASHIER: "Cajero",
      WAITER: "Mozo",
      DELIVERY_DRIVER: "Repartidor",
    } as const
  )[role];
}

function nextAvailableStaffNumber(users: UserDto[]) {
  const used = new Set(users.map((user) => user.staffNumber));
  let candidate = 1;
  while (used.has(candidate)) candidate += 1;
  return candidate;
}

function methodName(data: BootstrapDto, code: string) {
  return (
    data.paymentMethods.find((method) => method.code === code)?.name ?? code
  );
}

function initializeHalfAndHalfGroups(data: BootstrapDto) {
  for (const category of data.categories) {
    if (category.halfAndHalfGroups !== undefined) continue;
    const products = data.products.filter((product) => product.categoryId === category.id && !product.comboDefinition);
    const plans = legacyPizzaGroups(category.name, products);
    category.halfAndHalfGroups = plans.map(({ group }) => group);
    category.defaultHalfAndHalfGroupId = null;
    for (const { group, productIds } of plans) {
      const ids = new Set(productIds);
      for (const product of products)
        if (ids.has(product.id)) product.halfAndHalf = { mode: "GROUP", groupId: group.id };
    }
  }
}

function orderPrice(product: ProductDto, type: OrderDto["type"], state?: DemoState) {
  const channel: PriceChannel = type === "DINE_IN" ? "SALON" : type;
  const assignment = state?.priceBookAssignments ?? {
    SALON: "book-base",
    TAKEAWAY: "book-base",
    DELIVERY: "book-base",
  };
  const books = state?.priceBooks ?? [
    { id: "book-base", name: "Principal", adjustmentBps: 0, isBase: true },
  ];
  const book =
    books.find((candidate) => candidate.id === assignment[channel]) ??
    books.find((candidate) => candidate.isBase)!;
  if (product.priceBook)
    return calculateBookPrice(
      product.priceBook.baseMinor,
      book.adjustmentBps,
      product.priceBook.overrides[book.id],
      book.roundingIncrementMinor,
    );
  return (
    product.prices.find((price) => price.priceListCode === channel)
      ?.amountMinor ?? 0
  );
}

function refreshProductPrices(product: ProductDto, state: DemoState) {
  if (product.priceBook) validateDemoProductBook(product.priceBook, state.priceBooks!);
  const assignments = state.priceBookAssignments!;
  product.prices = (["SALON", "TAKEAWAY", "DELIVERY"] as const).map(
    (channel) => {
      const book = state.priceBooks!.find(
        (item) => item.id === assignments[channel],
      )!;
      const amountMinor = product.priceBook
        ? calculateBookPrice(
            product.priceBook.baseMinor,
            book.adjustmentBps,
            product.priceBook.overrides[book.id],
            book.roundingIncrementMinor,
          )
        : (product.prices.find((price) => price.priceListCode === channel)
            ?.amountMinor ?? 0);
      return { priceListId: book.id, priceListCode: channel, amountMinor };
    },
  );
}

function validateDemoProductBook(config: NonNullable<ProductDto["priceBook"]>, books: PriceBookDto[]) {
  if (!config.overrides || typeof config.overrides !== "object" || Array.isArray(config.overrides) ||
      Object.keys(config.overrides).some(id => !books.some(book => book.id === id && !book.isBase)))
    throw new Error("Hay un precio propio asociado a una lista no válida.");
  for (const book of books)
    calculateBookPrice(
      config.baseMinor,
      book.adjustmentBps,
      config.overrides[book.id],
      book.roundingIncrementMinor,
    );
}

function productBookFromPrices(
  prices: Array<{priceListCode: string; amountMinor: number}>,
  assignments: Record<PriceChannel, string>,
  books: PriceBookDto[] = [],
  prior?: ProductDto["priceBook"],
) {
  const baseId = books.find(b => b.isBase)?.id ?? "book-base";
  const principal = prices.find(p => assignments[p.priceListCode as PriceChannel] === baseId)?.amountMinor
    ?? prior?.baseMinor ?? prices[0]?.amountMinor ?? 0;
  const overrides = {...prior?.overrides};
  const desired = new Map<string, number>();
  for (const p of prices) {
    const id = assignments[p.priceListCode as PriceChannel];
    if (desired.has(id) && desired.get(id) !== p.amountMinor)
      throw new Error("Los modos comparten una lista. Editá el precio desde la ficha de listas.");
    desired.set(id, p.amountMinor);
  }
  for (const [id, amount] of desired) {
    if (id === baseId || overrides[id] === amount) continue;
    let calculated: number | undefined;
    try {
      const book = books.find((b) => b.id === id);
      calculated = calculateBookPrice(
        principal,
        book?.adjustmentBps ?? 0,
        undefined,
        book?.roundingIncrementMinor,
      );
    } catch {
      /* An explicit fixed amount can still represent this price. */
    }
    if (calculated === amount) delete overrides[id];
    else overrides[id] = amount;
  }
  return {baseMinor:principal, overrides};
}

function refreshOrder(order: OrderDto) {
  order.version = (order.version ?? 0) + 1;
  for (const item of order.items) {
    const modifiers = item.modifiers.reduce(
      (sum, modifier) => sum + modifier.unitPriceMinorSnapshot,
      0,
    );
    item.lineTotalMinor = Math.max(
      0,
      (item.unitPriceMinorSnapshot + modifiers) * item.quantity -
        item.discountMinorSnapshot,
    );
  }
  order.subtotalMinor = order.items.reduce(
    (sum, item) => sum + item.lineTotalMinor,
    0,
  );
  order.totalMinor = Math.max(
    0,
    order.subtotalMinor +
      order.deliveryFeeMinor -
      order.discountMinor -
      (order.depositMinor ?? 0),
  );
  order.paidMinor = Math.max(
    0,
    order.payments.reduce(
      (sum, payment) =>
        sum + payment.amountMinor - (payment.refundedMinor ?? 0),
      0,
    ) - (order.changeAmountMinor ?? 0),
  );
  order.paymentStatus = paymentStatusFor(
    order.totalMinor,
    order.paidMinor ?? 0,
    order.depositMinor ?? 0,
  );
  order.updatedAt = now();
}

// Only additions may extend a partially collected table; existing lines stay locked.
function assertDemoRound(order: OrderDto) {
  if (!canAddTableRound(order)) assertOrderAction(order, "EDIT");
}

function refreshTables({ data, printSnapshots }: DemoState) {
  const bills = new Map<string, BootstrapDto["printJobs"][number]>();
  for (const job of data.printJobs) {
    if (job.kind !== "CUSTOMER_BILL" || job.paymentId || job.status !== "PRINTED" || !job.printedAt) continue;
    if (job.printedAt > (bills.get(job.orderId)?.printedAt ?? "")) bills.set(job.orderId, job);
  }
  for (const table of data.tables) {
    const order = data.orders.find(
      (candidate) =>
        candidate.tableId === table.id &&
        !["DELIVERED", "CANCELLED"].includes(candidate.operationalStatus),
    );
    table.currentOrderId = order?.id ?? null;
    table.currentTotalMinor = order?.totalMinor ?? 0;
    const bill = order && bills.get(order.id);
    const ticket = bill && printSnapshots?.[bill.id]?.ticket;
    table.collection = order ? tableCollection(order, bill?.printedAt ?? null,
      Boolean(ticket && billContent(ticket) !== billContent(order)), hasActiveTableSplit(order)) : undefined;
    table.waiterName = order?.waiterName ?? null;
    table.openedAt = order?.createdAt ?? null;
  }
}

function makeDashboard(data: BootstrapDto) {
  const currentSessionId = data.cashSession?.id;
  const valid = data.orders.filter(
    (order) =>
      order.lifecycleStatus === "CONFIRMED" &&
      order.operationalStatus !== "CANCELLED" &&
      (currentSessionId ? order.cashSessionPaidId === currentSessionId : true),
  );
  const paid = valid.filter((order) => order.paidMinor > 0);
  const result = emptyDashboard();
  // El contador de ventas debe representar operaciones cobradas, no pedidos
  // confirmados todavía impagos. Los pedidos abiertos conservan su métrica.
  result.orderCount = paid.length;
  result.openOrderCount = valid.filter(
    (order) => order.operationalStatus !== "DELIVERED",
  ).length;
  result.salesTotalMinor = paid.reduce(
    (sum, order) => sum + order.paidMinor,
    0,
  );
  result.averageTicketMinor = paid.length
    ? Math.round(result.salesTotalMinor / paid.length)
    : 0;
  for (const order of paid) result.byType[order.type] += order.paidMinor;
  const paymentTotals = new Map<string, number>();
  for (const order of paid)
    for (const payment of order.payments)
      paymentTotals.set(
        payment.methodCode,
        (paymentTotals.get(payment.methodCode) ?? 0) +
          payment.amountMinor -
          payment.refundedMinor,
      );
  result.byPaymentMethod = [...paymentTotals].map(([code, amountMinor]) => ({
    code,
    name: methodName(data, code),
    amountMinor,
  }));
  return result;
}

function makeDriverDeliveryActivity(
  orders: OrderDto[],
  sessions: CashSessionDto[],
): DriverDeliveryActivityDto[] {
  const byDriver = new Map<string, DriverDeliveryActivityDto>();
  const sessionsById = new Map(
    sessions.map((session) => [session.id, session]),
  );
  for (const order of orders) {
    if (
      order.type !== "DELIVERY" ||
      order.operationalStatus !== "DELIVERED" ||
      !order.driverUserId
    )
      continue;
    const cashSessionId = order.cashSessionPaidId ?? order.cashSessionCreatedId;
    const businessDate =
      sessionsById.get(cashSessionId)?.businessDate ?? today();
    const activityKey = `${order.driverUserId}:${cashSessionId}`;
    const current = byDriver.get(activityKey);
    const earningsMinor = order.driverRemunerationMinor ??
      ((order.deliveryFeeBelongsToDriver ?? true) ? order.deliveryFeeMinor : 0);
    if (current) {
      current.deliveryCount += 1;
      current.earningsMinor += earningsMinor;
      if (order.updatedAt > current.lastDeliveryAt)
        current.lastDeliveryAt = order.updatedAt;
    } else {
      byDriver.set(activityKey, {
        driverUserId: order.driverUserId,
        cashSessionId,
        businessDate,
        deliveryCount: 1,
        earningsMinor,
        lastDeliveryAt: order.updatedAt,
      });
    }
  }
  return [...byDriver.values()].sort((a, b) =>
    b.lastDeliveryAt.localeCompare(a.lastDeliveryAt),
  );
}

function resolvePaymentSessionAssignments(state: DemoState): Map<string, string | null> {
  const assignments = new Map<string, string | null>();
  const usedSales = new Set<string>();
  for (const order of state.data.orders) {
    for (const payment of order.payments) {
      if (Object.prototype.hasOwnProperty.call(state.paymentCashSessionById ?? {}, payment.id)) {
        assignments.set(payment.id, state.paymentCashSessionById?.[payment.id] ?? null);
        continue;
      }
      const candidates = state.movements
        .filter((movement) => movement.type === "SALE" && movement.orderId === order.id &&
          movement.paymentMethodCode === payment.methodCode && movement.amountMinor === payment.amountMinor &&
          !usedSales.has(movement.id))
        .sort((left, right) => Math.abs(Date.parse(left.createdAt) - Date.parse(payment.createdAt)) - Math.abs(Date.parse(right.createdAt) - Date.parse(payment.createdAt)));
      const movement = candidates[0];
      if (movement) {
        usedSales.add(movement.id);
        assignments.set(payment.id, movement.sessionId);
      } else {
        assignments.set(payment.id, order.cashSessionPaidId ?? null);
      }
    }
  }
  return assignments;
}

function normalize(state: DemoState) {
  const orderNumbers = state.orderNumbersByCashSession ?? {};
  for (const order of state.data.orders) {
    if (order.cashSessionCreatedId)
      orderNumbers[order.cashSessionCreatedId] = Math.max(
        orderNumbers[order.cashSessionCreatedId] ?? 0,
        order.number,
      );
  }
  state.orderNumbersByCashSession = orderNumbers;
  if (!state.data.paymentMethods.some((method) => method.code === "ACCOUNT"))
    state.data.paymentMethods.push({
      id: "payment-account",
      code: "ACCOUNT",
      name: "Cuenta corriente",
      affectsCash: false,
      active: true,
    });
  for (const order of state.data.orders) {
    const lastKitchenPrint = state.data.printJobs.find((job) =>
      job.orderId === order.id && job.kind === "KITCHEN_ORDER" && job.status === "PRINTED",
    );
    const printed = lastKitchenPrint && state.printSnapshots?.[lastKitchenPrint.id];
    order.kitchenPrintedQuantities = lastKitchenPrint ? printed?.kitchenQuantities ?? null : {};
    order.kitchenChanges = lastKitchenPrint
      ? getKitchenChanges(order, printed ? readKitchenBaseline({
          order: printed.ticket, quantities: printed.kitchenQuantities, baseline: printed.baseline,
        }) : null)
      : undefined;
    if (order.serviceRevision == null) {
      const serviceActive = order.type === "DINE_IN" &&
        order.lifecycleStatus === "CONFIRMED" &&
        !["DELIVERED", "CANCELLED"].includes(order.operationalStatus);
      order.servicePendingSince = serviceActive && order.items.length > 0
        ? order.createdAt
        : null;
      order.servedAt = null;
      order.serviceRevision = serviceActive && order.items.length > 0 ? 1 : 0;
    } else {
      order.servicePendingSince ??= null;
      order.servedAt ??= null;
    }
    // Normalization repairs derived totals during startup/save, but must not
    // make a persisted order look newly edited. Mutation paths call
    // refreshOrder directly and own updatedAt changes.
    const updatedAt = order.updatedAt;
    const version = order.version ?? 0;
    refreshOrder(order);
    order.updatedAt = updatedAt;
    order.version = version;
  }
  state.data.tables.sort((left, right) => left.number - right.number);
  const allSessions = [...state.historicalSessions, ...(state.data.cashSession ? [state.data.cashSession] : [])];
  const paymentSessionById = resolvePaymentSessionAssignments(state);
  const confirmedOrders = new Map(state.data.orders
    .filter(order => order.lifecycleStatus === "CONFIRMED" && order.operationalStatus !== "CANCELLED")
    .map(order => [order.id, order]));
  for (const session of allSessions) {
    // Summary-only imports intentionally have no transaction lineage; preserve
    // their supplied totals instead of replacing them with an empty projection.
    if (!hasCashDetail(state, session.id)) continue;
    const salesByOrder = new Map<string, { amountMinor: number; methods: Map<string, { name: string; amountMinor: number }> }>();
    let hasPaymentSource = false;
    const addSale = (order: OrderDto, payment: OrderDto["payments"][number]) => {
      const amountMinor = Math.max(0, payment.amountMinor - (payment.refundedMinor ?? 0));
      const row = salesByOrder.get(order.id) ?? { amountMinor: 0, methods: new Map() };
      row.amountMinor += amountMinor;
      const method = row.methods.get(payment.methodCode) ?? { name: payment.methodName, amountMinor: 0 };
      method.amountMinor += amountMinor;
      row.methods.set(payment.methodCode, method);
      salesByOrder.set(order.id, row);
    };
    for (const order of confirmedOrders.values()) {
      for (const payment of order.payments) {
        if (paymentSessionById.get(payment.id) === session.id) {
          addSale(order, payment);
          hasPaymentSource = true;
        }
      }
    }
    const changeMovements = state.movements.filter((movement) => movement.sessionId === session.id &&
      movement.type === "REFUND" && movement.orderId && confirmedOrders.has(movement.orderId) &&
      movement.reason?.startsWith("Vuelto cobro pedido"));
    for (const movement of changeMovements) {
      const orderId = movement.orderId!;
      const row = salesByOrder.get(orderId) ?? { amountMinor: 0, methods: new Map() };
      row.amountMinor -= movement.amountMinor;
      if (movement.paymentMethodCode) {
        const name = methodName(state.data, movement.paymentMethodCode);
        const method = row.methods.get(movement.paymentMethodCode) ?? { name, amountMinor: 0 };
        method.amountMinor -= movement.amountMinor;
        row.methods.set(movement.paymentMethodCode, method);
      }
      salesByOrder.set(orderId, row);
      hasPaymentSource = true;
    }
    if (!hasPaymentSource && changeMovements.length === 0 && session.id !== state.data.cashSession?.id) continue;
    const projectedSales = [...salesByOrder.entries()]
      .filter(([, row]) => row.amountMinor !== 0)
      .map(([orderId, row]) => ({
        orderId,
        amountMinor: row.amountMinor,
        methodNames: [...row.methods.values()].filter((method) => method.amountMinor > 0).map((method) => method.name),
      }));
    session.salesByOrder = projectedSales;
    session.salesTotalMinor = projectedSales.reduce((sum, order) => sum + order.amountMinor, 0);
    session.salesByType = { DINE_IN: 0, TAKEAWAY: 0, DELIVERY: 0 };
    for (const sale of projectedSales) {
      const order = confirmedOrders.get(sale.orderId);
      if (order) session.salesByType[order.type] += sale.amountMinor;
    }
    const byMethod = new Map<string, { code: string; name: string; amountMinor: number }>();
    for (const row of salesByOrder.values()) {
      for (const [code, method] of row.methods) {
        const item = byMethod.get(code) ?? { code, name: method.name, amountMinor: 0 };
        item.amountMinor += method.amountMinor;
        byMethod.set(code, item);
      }
    }
    session.salesByPaymentMethod = [...byMethod.values()].filter((item) => item.amountMinor !== 0);
    session.movements = state.movements
      .filter((m) => m.sessionId === session.id)
      .map((m) => {
        const method = state.data.paymentMethods.find((p) => p.code === m.paymentMethodCode);
        return {
          id: m.id, type: m.type, amountMinor: m.amountMinor, affectsCash: m.affectsCash,
          paymentMethodCode: m.paymentMethodCode,
          paymentMethodName: method?.name ?? (m.paymentMethodCode === "CASH" ? "Efectivo" : m.paymentMethodCode),
          orderId: m.orderId, userId: m.userId, reason: m.reason, createdAt: m.createdAt,
          referenceId: (m as any).referenceId ?? null,
          reversedById: state.movements.find((other) => (other as any).referenceId === m.id)?.id ?? null,
        };
      })
      .reverse();
  }
  refreshTables(state);
  state.data.dashboard = makeDashboard(state.data);
  state.data.driverDeliveryActivity = makeDriverDeliveryActivity(
    state.data.orders,
    [
      ...(state.data.cashSession ? [state.data.cashSession] : []),
      ...state.historicalSessions,
    ],
  );
}

function audit(
  state: DemoState,
  entityType: string,
  entityId: string,
  action: string,
  reason: string | null = null,
  permissionUsed: string | null = null,
) {
  if (entityType !== "ORDER" && !SENSITIVE_DEMO_AUDIT_ACTIONS.has(action)) return;
  const id = uid("audit", state), timestamp = now();
  if (entityType === "ORDER") {
    const order = state.data.orders.find((candidate) => candidate.id === entityId);
    (state.orderEvents ??= []).push({
      id, timestamp, entityId, action, reason, operatorName: state.data.currentUser.fullName,
      authorizerName: permissionUsed ? state.data.currentUser.fullName : null,
      cashSessionId: state.data.cashSession?.id ?? null,
      status: action === "ESTADO_ACTUALIZADO" || action === "ORDER_REOPENED" ? order?.operationalStatus : undefined,
      amountMinor: action === "DESCUENTO_APLICADO" ? order?.discountMinor : undefined,
    });
  }
  if (!SENSITIVE_DEMO_AUDIT_ACTIONS.has(action)) return;
  state.audit.unshift({
    id, timestamp,
    businessDate: state.data.cashSession?.businessDate ?? today(),
    operatorName: state.data.currentUser.fullName,
    authorizerName: permissionUsed ? state.data.currentUser.fullName : null,
    permissionUsed,
    entityType,
    entityId,
    action,
    reason,
    beforeJson: null,
    afterJson: null,
  });
}

function hasCashDetail(state: DemoState, sessionId: string) {
  return !state.summaryOnlyCashSessionIds.includes(sessionId);
}

function sessionReport(
  state: DemoState,
  filters: CashSessionReportFilters,
): CashSessionReportDto {
  const session = [state.data.cashSession, ...state.historicalSessions].find(
    (candidate) => candidate?.id === filters.cashSessionId,
  );
  if (!session) throw new Error("No se encontró la caja.");
  const detailAvailable = hasCashDetail(state, session.id);
  const paymentSessions = resolvePaymentSessionAssignments(state);
  const orderSales = new Map((session.salesByOrder ?? []).map((sale) => [sale.orderId, sale.amountMinor]));
  const base = state.data.orders
    .filter((order) =>
      (session.salesByOrder
        ? orderSales.has(order.id) && orderSales.get(order.id) !== 0
        : order.cashSessionPaidId === session.id && order.paidMinor > 0) &&
      order.operationalStatus !== "CANCELLED",
    )
    .map((order) => session.salesByOrder
      ? {
          ...order,
          paidMinor: orderSales.get(order.id) ?? 0,
          payments: order.payments.filter((payment) => paymentSessions.get(payment.id) === session.id),
        }
      : order);
  const matchesFilters = (order: OrderDto) =>
    (!filters.tableId || order.tableId === filters.tableId) &&
    (!filters.waiterUserId || order.waiterUserId === filters.waiterUserId) &&
    (!filters.productId || order.items.some((item) => item.productId === filters.productId)) &&
    (!filters.categoryName || order.items.some((item) =>
      state.data.products.find((p) => p.id === item.productId)?.categoryName === filters.categoryName,
    )) &&
    (!filters.orderType || order.type === filters.orderType) &&
    (!filters.paymentMethodCode || order.payments.some((p) => p.methodCode === filters.paymentMethodCode)) &&
    (!filters.operationalStatus || order.operationalStatus === filters.operationalStatus);
  const orders = detailAvailable ? base.filter(matchesFilters) : [];
  const totals = {
    salesMinor: detailAvailable
      ? orders.reduce((n, o) => n + o.paidMinor, 0)
      : (session.salesTotalMinor ?? 0),
    orderCount: detailAvailable ? orders.length : 0,
    averageTicketMinor: 0,
    discountsMinor: 0,
    refundsMinor: detailAvailable ? 0 : (session.cashRefundMinor ?? 0),
  };
  totals.averageTicketMinor = totals.orderCount
    ? Math.round(totals.salesMinor / totals.orderCount)
    : 0;
  const grouped = <T extends string>(
    values: Array<{ key: T; name: string; amount: number; count: number }>,
  ) => {
    const map = new Map<T, { name: string; amount: number; count: number }>();
    for (const value of values) {
      const row = map.get(value.key) ?? {
        name: value.name,
        amount: 0,
        count: 0,
      };
      row.amount += value.amount;
      row.count += value.count;
      map.set(value.key, row);
    }
    return [...map].map(([key, value]) => ({
      key,
      name: value.name,
      orderCount: value.count,
      amountMinor: value.amount,
    }));
  };
  const byTable = grouped(
    orders.map((o) => ({
      key: o.tableId ?? "",
      name:
        state.data.tables.find((t) => t.id === o.tableId)?.name ??
        (o.tableId
          ? `Mesa ${state.data.tables.find((t) => t.id === o.tableId)?.number ?? ""}`
          : "Sin mesa"),
      amount: o.paidMinor,
      count: 1,
    })),
  ).map(({ key, ...v }) => ({ tableId: key || null, ...v }));
  const byWaiter = grouped(
    orders.map((o) => ({
      key: o.waiterUserId ?? "",
      name: o.waiterName ?? "Sin mozo",
      amount: o.paidMinor,
      count: 1,
    })),
  ).map(({ key, ...v }) => {
    const waiterOrders = orders.filter((o) => (o.waiterUserId ?? "") === key);
    const tables = grouped(
      waiterOrders.map((o) => ({
        key: o.tableId ?? "",
        name:
          state.data.tables.find((t) => t.id === o.tableId)?.name ??
          (o.tableId
            ? `Mesa ${state.data.tables.find((t) => t.id === o.tableId)?.number ?? ""}`
            : "Sin mesa"),
        amount: o.paidMinor,
        count: 1,
      })),
    ).map(({ key: tKey, ...tVal }) => ({
      tableId: tKey || null,
      ...tVal,
    }));
    return {
      waiterUserId: key || null,
      ...v,
      tables,
    };
  });
  const byType = (["DINE_IN", "TAKEAWAY", "DELIVERY"] as const).map((type) => ({
    type,
    orderCount: detailAvailable
      ? orders.filter((o) => o.type === type).length
      : 0,
    amountMinor: detailAvailable
      ? orders
          .filter((o) => o.type === type)
          .reduce((n, o) => n + o.paidMinor, 0)
      : (session.salesByType?.[type] ?? 0),
  }));
  const productMap = new Map<string, CashSessionReportDto["byProduct"][number]>();
  for (const o of orders)
    for (const item of o.items) {
      const key = item.productId ?? item.productNameSnapshot;
      const row = productMap.get(key) ?? {
        productId: item.productId,
        name: item.productNameSnapshot,
        quantity: 0,
        amountMinor: 0,
      };
      row.quantity += item.quantity;
      // Match the native report: rank only the share collected in this session.
      row.amountMinor += Math.round(item.lineTotalMinor * o.paidMinor / Math.max(o.totalMinor, 1));
      productMap.set(key, row);
    }
  const byProduct = [...productMap.values()];
  const categoryMap = new Map<
    string,
    { quantity: number; amountMinor: number }
  >();
  for (const row of byProduct) {
    const category =
      state.data.products.find((p) => p.id === row.productId)?.categoryName ??
      "Otros";
    const current = categoryMap.get(category) ?? {
      quantity: 0,
      amountMinor: 0,
    };
    current.quantity += row.quantity;
    current.amountMinor += row.amountMinor;
    categoryMap.set(category, current);
  }
  const byPaymentMethod = detailAvailable
    ? [
        ...new Set(orders.flatMap((o) => o.payments.map((p) => p.methodCode))),
      ].map((code) => ({
        code,
        name: methodName(state.data, code),
        amountMinor: orders
          .flatMap((o) => o.payments)
          .filter((p) => p.methodCode === code)
          .reduce((n, p) => n + p.amountMinor - p.refundedMinor, 0),
      }))
    : (session.salesByPaymentMethod ?? []);
  let restockAlerts: CashSessionReportDto["restockAlerts"];
  if (detailAvailable && state.data.settings.stockEnabled) {
    const soldIds = new Set(byProduct.filter(item => item.quantity > 0).map(item => item.productId));
    const controlled = new Set(state.data.categories
      .filter(category => category.active && category.stockControlEnabled).map(category => category.id));
    restockAlerts = cashRestockAlerts(state.data.products.filter(product =>
      soldIds.has(product.id) && product.active && controlled.has(product.categoryId),
    ));
  }
  const weeklyComparison = detailAvailable ? cashWeeklyComparison(
    session, filters, state.historicalSessions,
    (id) => {
      const candidate = state.historicalSessions.find(item => item.id === id);
      if (!candidate) return undefined;
      // The demo projects net payments (including change and refunds) onto each session.
      if (candidate.salesTotalMinor != null) return candidate.salesTotalMinor;
      if (candidate.salesByOrder) return candidate.salesByOrder.reduce((n, sale) => n + sale.amountMinor, 0);
      if (!hasCashDetail(state, id)) return undefined;
      return state.data.orders
        .filter(order => order.cashSessionPaidId === id && order.paidMinor > 0 && order.operationalStatus !== "CANCELLED")
        .reduce((sum, order) => sum + order.paidMinor, 0);
    },
  ) : undefined;
  let cancellations: CashSessionReportDto["cancellations"];
  if (detailAvailable && !filters.paymentMethodCode) {
    const start = Date.parse(session.openedAt);
    const end = session.closedAt ? Date.parse(session.closedAt) : Date.now();
    const cancelledIds = new Set((state.orderEvents ?? []).filter((event) =>
      event.action === "PEDIDO_CANCELADO" && event.cashSessionId === session.id &&
      Date.parse(event.timestamp) >= start && Date.parse(event.timestamp) <= end,
    ).map((event) => event.entityId));
    const rows = state.data.orders.filter((order) => cancelledIds.has(order.id) &&
      order.lifecycleStatus === "CONFIRMED" && order.operationalStatus === "CANCELLED" && matchesFilters(order));
    cancellations = { count: rows.length, amountMinor: rows.reduce((sum, order) => sum + order.totalMinor, 0) };
  }
  return outputReport({
    session,
    detailAvailable,
    retentionCutoff: "",
    totals,
    byTable,
    byWaiter,
    byProduct,
    byCategory: [...categoryMap].map(([name, v]) => ({ name, ...v })),
    byType,
    byPaymentMethod,
    restockAlerts,
    weeklyComparison,
    cancellations,
    orders: detailAvailable ? orders : [],
    movements: detailAvailable
      ? state.movements
          .filter((m) => m.sessionId === session.id)
          .map((m) => ({
            ...m,
            paymentMethodName:
              state.data.paymentMethods.find(
                (p) => p.code === m.paymentMethodCode,
              )?.name ??
              (m.paymentMethodCode === "CASH"
                ? "Efectivo"
                : m.paymentMethodCode),
          }))
      : [],
    filters,
  });
}

const outputReport = <T>(value: T): T => clone(value);

export function resetDemoData(storage: DemoStorage = window.localStorage) {
  storage.removeItem(DEMO_STORAGE_KEY);
}

// Match the native 90-day ranking before bootstrap narrows orders to the active shift.
function demoFrequentProducts(data: BootstrapDto): string[] {
  const since = Date.now() - 90 * 86_400_000;
  const active = new Set(data.products.filter(p => p.active).map(p => p.id));
  const units = new Map<string, number>();
  const count = (id: string | null, quantity: number) => {
    if (id && active.has(id)) units.set(id, (units.get(id) ?? 0) + quantity);
  };
  for (const order of data.orders) {
    if (order.lifecycleStatus !== "CONFIRMED" || order.operationalStatus === "CANCELLED" ||
        Date.parse(order.createdAt) < since) continue;
    for (const item of order.items) {
      if (item.halves.length) {
        for (const half of item.halves) count(half.productId, item.quantity / 2);
      } else count(item.productId, item.quantity);
    }
  }
  return [...units].sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, 12).map(([id]) => id);
}

export function createDemoApi(
  storage: DemoStorage = window.localStorage,
): DesktopApi {
  let state = loadState(storage);
  // Mirror SQLite serialization when two completion requests arrive together.
  let completionQueue = Promise.resolve();
  // Existing confirmed demo orders predate cost tracking. Keep their cost unknown
  // rather than applying a newly entered unit cost retroactively.
  const initialCosts = (state.financeItemCosts ??= {});
  for (const order of state.data.orders.filter(
    (candidate) => candidate.lifecycleStatus === "CONFIRMED",
  )) {
    for (const item of order.items)
      initialCosts[item.id] ??= {
        unitCostMinor: null,
        quantity: item.quantity,
      };
  }
  const latestPurchaseCostCorrection = (purchaseId: string, purchaseItemId: string) =>
    [...(state.purchaseItemCostCorrections ?? [])].reverse().find(
      (entry) => entry.purchaseId === purchaseId && entry.purchaseItemId === purchaseItemId,
    );
  const latestPurchaseQuantityCorrection = (purchaseId: string, purchaseItemId: string) =>
    [...(state.purchaseItemQuantityCorrections ?? [])].reverse().find(
      (entry) => entry.purchaseId === purchaseId && entry.purchaseItemId === purchaseItemId,
    );
  const latestPurchaseProductCorrection = (purchaseId: string, purchaseItemId: string) =>
    [...(state.purchaseItemProductCorrections ?? [])].reverse().find((entry) => entry.purchaseId === purchaseId && entry.purchaseItemId === purchaseItemId);
  const effectivePurchaseQuantity = (purchaseId: string, item: PurchaseDto["items"][number]) =>
    latestPurchaseQuantityCorrection(purchaseId, item.id)?.correctedQuantityMinor ?? item.quantityMinor;
  const effectivePurchaseItemCost = (purchaseId: string, item: PurchaseDto["items"][number]) =>
    latestPurchaseCostCorrection(purchaseId, item.id)?.correctedUnitCostMinor ?? item.unitCostMinor;
  const effectivePurchaseLineTotal = (purchaseId: string, item: PurchaseDto["items"][number]) => {
    const costCorrection = latestPurchaseCostCorrection(purchaseId, item.id);
    const quantityCorrection = latestPurchaseQuantityCorrection(purchaseId, item.id);
    const latestAmountCorrection = !costCorrection ? quantityCorrection : !quantityCorrection ? costCorrection
      : costCorrection.purchaseRevision > quantityCorrection.purchaseRevision ? costCorrection : quantityCorrection;
    return latestAmountCorrection?.correctedLineTotalMinor ?? item.lineTotalMinor;
  };
  const projectPurchase = (purchase: PurchaseDto): PurchaseDto => {
    const hasCorrection = (state.purchaseItemCostCorrections ?? []).some((entry) => entry.purchaseId === purchase.id) ||
      (state.purchaseItemQuantityCorrections ?? []).some((entry) => entry.purchaseId === purchase.id) ||
      (state.purchaseItemProductCorrections ?? []).some((entry) => entry.purchaseId === purchase.id);
    if (!hasCorrection) return { ...purchase, revision: purchase.revision ?? 0, cancelledAt: purchase.cancelledAt ?? null, cancellationReason: purchase.cancellationReason ?? null };
    const items = purchase.items.map((item) => {
      const costCorrection = latestPurchaseCostCorrection(purchase.id, item.id);
      const quantityCorrection = latestPurchaseQuantityCorrection(purchase.id, item.id);
      const productCorrection = latestPurchaseProductCorrection(purchase.id, item.id);
      if (!costCorrection && !quantityCorrection && !productCorrection) return item;
      return {
        ...item,
        ...(costCorrection ? { effectiveUnitCostMinor: costCorrection.correctedUnitCostMinor } : {}),
        ...(quantityCorrection ? { effectiveQuantityMinor: quantityCorrection.correctedQuantityMinor } : {}),
        ...(productCorrection ? { effectiveProductId: productCorrection.correctedProductId, effectiveProductName: productCorrection.correctedProductName } : {}),
        effectiveLineTotalMinor: effectivePurchaseLineTotal(purchase.id, item),
      };
    });
    const effectiveTotalMinor = purchase.items.reduce((sum, item) => sum + effectivePurchaseLineTotal(purchase.id, item), 0);
    return { ...purchase, revision: purchase.revision ?? 0, items, effectiveTotalMinor };
  };
  // Keep indexes local to a single read/save. A later edit or rollback can replace state.
  const createFinanceCostLookup = () => {
    let calculate: ReturnType<typeof createRecipeCostCalculator> | undefined;
    let purchases: Map<string, number> | undefined;
    return (productId: string) => {
      const recipe = state.productCostRecipes?.[productId];
      if (recipe?.enabled) {
        calculate ??= createRecipeCostCalculator(state.ingredients ?? []);
        return { unitCostMinor: calculate(recipe.items), source: "RECIPE" as const };
      }
      const manual = state.financeManualCosts?.[productId];
      if (manual != null) return { unitCostMinor: manual, source: "MANUAL" as const };

      if (!purchases) {
        purchases = new Map();
        const latestFirst = state.purchases
          .filter((entry) => !entry.cancelledAt)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        for (const entry of latestFirst) {
          for (const item of entry.items) {
            const id = latestPurchaseProductCorrection(entry.id, item.id)?.correctedProductId ?? item.productId;
            if (!purchases.has(id)) purchases.set(id, effectivePurchaseItemCost(entry.id, item));
          }
        }
      }
      const cost = purchases.get(productId);
      return cost !== undefined
        ? { unitCostMinor: cost, source: "PURCHASE" as const }
        : { unitCostMinor: null, source: "UNKNOWN" as const };
    };
  };
  const listFinanceCosts = (scope: "all" | "active") => {
    const costOf = createFinanceCostLookup();
    return state.data.products
      .filter((product) => scope === "all" || product.active)
      .map((product) => ({
        productId: product.id,
        productName: product.name,
        ...costOf(product.id),
      }));
  };
  const save = () => {
    const currentFinanceCost = createFinanceCostLookup();
    for (const order of state.data.orders.filter(
      (candidate) => candidate.lifecycleStatus === "CONFIRMED",
    )) {
      for (const item of order.items) {
        const costs = (state.financeItemCosts ??= {});
        if (!costs[item.id]) {
          const { unitCostMinor } = calculateOrderItemCost(item, currentFinanceCost);
          costs[item.id] = { unitCostMinor, quantity: item.quantity };
        } else costs[item.id]!.quantity = item.quantity;
      }
    }
    normalize(state);
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  };
  const restore = (snapshot: DemoState) => {
    state = clone(snapshot);
    // Do not normalize on rollback: normalization refreshes timestamps and can
    // turn a rejected transaction into a visible state change.
    storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  };
  const output = <T>(value: T) => clone(value);
  function requireOwnerPermission(permission: string) {
    if (!state.data.currentUser.permissions.some(p => p === "*" || p === permission))
      throw new Error("No tenés permiso para esta operación.");
  }
  const financeExpenseDto = (expense: FinanceExpenseDto): FinanceExpenseDto => {
    const returned = (state.financeExpenseReturns ?? []).find((item) => item.expenseId === expense.id);
    return {
    ...output(expense),
    returnInfo: returned ? financeExpenseReturnDto(returned) : null,
    canReceiveReturn: Boolean(
      state.financeExpenses?.some((item) => item.id === expense.id) &&
      expense.kind === "GENERAL" && expense.paidAt && !expense.cancelledAt &&
      !expense.recurringId && expense.amountMinor > 0 &&
      expense.paymentMethodCode && expense.paymentMethodCode !== "ACCOUNT" && !returned,
    ),
    canUnmarkPayment: Boolean(
      state.financeExpenses?.some((item) => item.id === expense.id) &&
      expense.paidAt && !expense.cancelledAt && !expense.recurringId &&
      !(state.financeExpenseMovements ?? {})[expense.id] && !returned,
    ),
    canRecoverMonthlyExpense: (() => {
      const rule = expense.recurringId
        ? state.financeRecurring?.find((item) => item.id === expense.recurringId)
        : undefined;
      return Boolean(
        state.financeExpenses?.some((item) => item.id === expense.id) &&
        rule && ["FIXED", "PAYROLL"].includes(expense.kind) && rule.kind === expense.kind &&
        !expense.paidAt && !expense.cancelledAt &&
        !(state.financeExpenseMovements ?? {})[expense.id] &&
        expense.incurredOn <= businessDateFromOpening(now()),
      );
    })(),
    cashPaymentCorrection: (() => {
      if (returned || !state.financeExpenses?.some((item) => item.id === expense.id) || !expense.paidAt || expense.cancelledAt || expense.recurringId) return null;
      const movementId = (state.financeExpenseMovements ?? {})[expense.id];
      const movement = movementId ? state.movements.find((item) => item.id === movementId) : undefined;
      const session = movement && state.data.cashSession;
      const method = movement?.paymentMethodCode ? state.data.paymentMethods.find((item) => item.code === movement.paymentMethodCode) : undefined;
      if (!movement || !session || session.status !== "OPEN" || movement.sessionId !== session.id || movement.type !== "EXPENSE" || movement.amountMinor !== expense.amountMinor || movement.paymentMethodCode !== expense.paymentMethodCode || !method || method.code === "ACCOUNT") return null;
      if (state.movements.some((item) => item.referenceId === movement.id) ||
          (state.financeExpensePaymentCorrections ?? []).some((item) => item.originalMovementId === movement.id)) return null;
      return { cashSessionId: session.id, cashSessionNumber: session.number, amountMinor: movement.amountMinor, paymentMethodName: method.name, affectsCash: movement.affectsCash };
    })(),
    closedCashPaymentCorrection: (() => {
      if (returned || !state.financeExpenses?.some((item) => item.id === expense.id) ||
          expense.kind !== "GENERAL" || !expense.paidAt || expense.cancelledAt || expense.recurringId) return null;
      const movementId = (state.financeExpenseMovements ?? {})[expense.id];
      const movement = movementId ? state.movements.find((item) => item.id === movementId) : undefined;
      const session = movement
        ? [state.data.cashSession, ...state.historicalSessions].find((item) => item?.id === movement.sessionId)
        : undefined;
      const method = movement?.paymentMethodCode ? state.data.paymentMethods.find((item) => item.code === movement.paymentMethodCode) : undefined;
      if (!movement || !session || session.status !== "CLOSED" || movement.type !== "EXPENSE" ||
          movement.amountMinor !== expense.amountMinor || movement.paymentMethodCode !== expense.paymentMethodCode ||
          !method || method.code === "ACCOUNT" || state.movements.some((item) => item.referenceId === movement.id) ||
          (state.financeExpensePaymentCorrections ?? []).some((item) => item.originalMovementId === movement.id) ||
          (state.financeExpenseClosedPaymentCorrections ?? []).some((item) => item.originalMovementId === movement.id)) return null;
      return { cashSessionId: session.id, cashSessionNumber: session.number, amountMinor: movement.amountMinor, paymentMethodName: method.name, affectsCash: movement.affectsCash };
    })(),
    };
  };
  const financeExpenseReturnDto = (item: FinanceExpenseReturnDto): FinanceExpenseReturnDto => ({
    id: item.id, expenseId: item.expenseId, expenseTitle: item.expenseTitle,
    expenseCategory: item.expenseCategory, amountMinor: item.amountMinor,
    receivedOn: item.receivedOn, receivedAt: item.receivedAt,
    destination: item.destination, paymentMethodCode: item.paymentMethodCode,
    paymentMethodName: item.paymentMethodName, affectsCash: item.affectsCash,
    cashSessionId: item.cashSessionId, cashSessionNumber: item.cashSessionNumber,
    cashMovementId: item.cashMovementId, originalMovementId: item.originalMovementId,
    reason: item.reason,
  });
  const requireFinanceManage = () => {
    if (!state.data.currentUser.permissions.includes("finance.manage") && !state.data.currentUser.permissions.includes("*"))
      throw new Error("No tenés permiso para modificar gastos.");
  };
  const requireFinanceAuthorizer = (pin: string) => {
    requireFinanceManage();
    requirePin(pin);
    return (
      state.data.users.find(
        (user) =>
          user.active &&
          (user.permissions.includes("finance.manage") ||
            user.permissions.includes("*")),
      )?.id ?? state.data.currentUser.id
    );
  };
  const withoutAuthorizerPin = <T extends { authorizerPin?: string }>(
    input: T,
  ) => {
    const { authorizerPin: _authorizerPin, ...request } = input;
    return request;
  };
  const requireCashExpenseAuthorizer = (pin: string) => {
    requirePin(pin);
    const authorizer = state.data.users.find((user) => user.active && (user.permissions.includes("cash.expense") || user.permissions.includes("*")));
    if (!authorizer)
      throw new Error("El usuario no tiene permiso para autorizar egresos de caja.");
    return authorizer.id;
  };
  const requireCashIncomeAuthorizer = (pin: string) => {
    requirePin(pin);
    const authorizer = state.data.users.find((user) => user.active && (user.permissions.includes("cash.income") || user.permissions.includes("*")));
    if (!authorizer) throw new Error("El usuario no tiene permiso para autorizar ingresos de caja.");
    return authorizer.id;
  };
  const recoverableMonthlyExpense = (expenseId: string, expectedRevision: number) => {
    const expense = state.financeExpenses?.find((item) => item.id === expenseId);
    if (!expense) throw new Error("El gasto no existe.");
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision !== (expense.revision ?? 0))
      throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
    const rule = expense.recurringId
      ? state.financeRecurring?.find((item) => item.id === expense.recurringId)
      : undefined;
    const businessDate = businessDateFromOpening(now());
    if (!rule || !["FIXED", "PAYROLL"].includes(expense.kind) || rule.kind !== expense.kind ||
        expense.paidAt || expense.cancelledAt || (state.financeExpenseMovements ?? {})[expense.id] ||
        !validFinanceDate(expense.incurredOn) || expense.incurredOn > businessDate)
      throw new Error("Solo se pueden recuperar ocurrencias mensuales impagas, sin caja vinculada y ya incurridas.");
    return expense;
  };
  const validFinanceDate = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
  };
  const expenseRecoveryFingerprint = (
    input: CorrectFinanceExpenseInput | CancelFinanceExpenseInput,
    operation: string,
  ) => JSON.stringify({ operation, input: withoutAuthorizerPin(input) });
  const recordFinanceExpenseRecovery = (
    expense: FinanceExpenseDto,
    action: string,
    before: FinanceExpenseDto,
    reason: string,
  ) => {
    audit(
      state,
      "FINANCE_EXPENSE",
      expense.id,
      action,
      reason,
      "finance.manage",
    );
    const entry = state.audit[0];
    if (entry?.entityId === expense.id && entry.action === action) {
      entry.beforeJson = JSON.stringify(before);
      entry.afterJson = JSON.stringify(expense);
    }
  };
  const orderById = (id: string) => {
    const order = state.data.orders.find((candidate) => candidate.id === id);
    if (!order) throw new Error("No se encontró el pedido.");
    return order;
  };
  const isServiceTrackable = (order: OrderDto) =>
    order.type === "DINE_IN" &&
    order.lifecycleStatus === "CONFIRMED" &&
    !["DELIVERED", "CANCELLED"].includes(order.operationalStatus);
  const registerServiceConsumption = (order: OrderDto) => {
    if (!isServiceTrackable(order)) return;
    order.servicePendingSince ??= now();
    order.servedAt = null;
    order.serviceRevision = (order.serviceRevision ?? 0) + 1;
  };
  const productById = (id: string) => {
    const product = state.data.products.find(
      (candidate) => candidate.id === id,
    );
    if (!product) throw new Error("No se encontró el producto.");
    return product;
  };
  const categoryById = (id: string) => {
    const category = state.data.categories.find(
      (candidate) => candidate.id === id,
    );
    if (!category) throw new Error("No se encontró la categoría.");
    return category;
  };
  const customerAccountCharge = (order: OrderDto): CustomerProfileDto["accountCharges"][number] => {
    const amountMinor = accountPaymentMinor(order);
    const adjustmentMinor = state.customerAccountAdjustments?.[order.id] ?? 0;
    const settledMinor = (state.accountReceipts ?? []).reduce(
      (sum, receipt) => sum + receipt.allocations
        .filter((allocation) => allocation.orderId === order.id)
        .reduce((total, allocation) => total + allocation.amountMinor, 0),
      0,
    );
    return {
      orderId: order.id,
      orderNumber: order.number,
      createdAt: order.createdAt,
      amountMinor,
      settledMinor,
      adjustmentMinor,
      outstandingMinor: Math.max(0, amountMinor + adjustmentMinor - settledMinor),
    };
  };
  const customerAccountCharges = (orders: OrderDto[]) => orders.map(customerAccountCharge)
    .filter((charge) => charge.amountMinor || charge.adjustmentMinor);
  const customerOutstandingDebt = (customerId: string) => customerAccountCharges(
    state.data.orders.filter((order) => order.customerId === customerId &&
      order.lifecycleStatus === "CONFIRMED" && order.operationalStatus !== "CANCELLED"),
  ).reduce((sum, charge) => sum + charge.outstandingMinor, 0);
  const recordRefund = (order: OrderDto, payment: OrderDto["payments"][number], amountMinor: number, reason: string) => {
    const cash = state.data.cashSession;
    const method = state.data.paymentMethods.find(candidate => candidate.code === payment.methodCode);
    const affectsCash = Boolean(payment.methodCode !== "ACCOUNT" && method?.affectsCash && !order.collectedByDriver);
    if (payment.methodCode === "ACCOUNT") {
      if (!cash || cash.status !== "OPEN") throw new Error("Abrí la caja antes de devolver el cargo de cuenta corriente.");
      assertAccountReversal(customerAccountCharge(order), amountMinor);
    }
    if (affectsCash && (!cash || amountMinor > cash.expectedAmountMinor))
      throw new Error("La caja no tiene efectivo suficiente para esta devolución. Registrá un ingreso de fondos antes de continuar.");
    payment.refundedMinor = (payment.refundedMinor ?? 0) + amountMinor;
    payment.refundableMinor -= amountMinor;
    payment.status = payment.refundableMinor === 0 ? "REFUNDED" : "ACTIVE";
    refreshOrder(order);
    if (cash && method) {
      if (affectsCash) {
        cash.expectedAmountMinor -= amountMinor;
        cash.cashRefundMinor = (cash.cashRefundMinor ?? 0) + amountMinor;
      }
      state.movements.push({
        id: uid("movement", state), sessionId: cash.id, type: "REFUND", amountMinor, affectsCash,
        paymentMethodCode: payment.methodCode, orderId: order.id, userId: state.data.currentUser.id,
        reason, authorizerName: state.data.currentUser.fullName, createdAt: now(),
      });
    }
    audit(state, "PAYMENT", payment.id, "PAGO_DEVUELTO", reason, "payments.refund");
  };
  const customerOrderMetrics = (customerId: string) => {
    const metricOrders = state.data.orders.filter(
      (order) =>
        order.customerId === customerId &&
        order.lifecycleStatus === "CONFIRMED" &&
        order.operationalStatus !== "CANCELLED",
    );
    const orderCount = metricOrders.length;
    const totalSpentMinor = metricOrders.reduce(
      (sum, order) => sum + order.totalMinor,
      0,
    );
    const totalPaidMinor = metricOrders.reduce(
      (sum, order) => sum + order.paidMinor,
      0,
    );
    const lastOrderAt = metricOrders.reduce<string | null>(
      (latest, order) =>
        !latest || order.createdAt > latest ? order.createdAt : latest,
      null,
    );
    const pendingCount = metricOrders.filter(
      (order) => !["DELIVERED", "CANCELLED"].includes(order.operationalStatus),
    ).length;
    return {
      orderCount,
      totalSpentMinor,
      totalPaidMinor,
      lastOrderAt,
      pendingCount,
    };
  };
  const matchingCustomers = (
    query: string,
    status: "ACTIVE" | "ARCHIVED" | "ALL" = "ACTIVE",
  ) => {
    const normalized = normalizeCustomerSearch(query.trim());
    const digits = query.replace(/\D/g, "");
    const hasPhoneQuery = digits.length > 0 && !/[a-záéíóúñü]/i.test(query);
    return state.customers
      .filter(
        (customer) =>
          (status === "ALL" ||
            (status === "ACTIVE" ? customer.active : !customer.active)) &&
          (!normalized ||
            (hasPhoneQuery &&
              customer.phone.replace(/\D/g, "").includes(digits)) ||
            normalizeCustomerSearch(`${customer.name} ${customer.phone} ${customer.addresses.map((address) => `${address.address} ${address.notes ?? ""}`).join(" ")}`)
              .includes(normalized)),
      )
      .map((customer) => {
        const metrics = customerOrderMetrics(customer.id);
        return {
          ...customer,
          outstandingMinor: customerOutstandingDebt(customer.id),
          orderCount: metrics.orderCount,
          totalSpentMinor: metrics.totalSpentMinor,
          totalPaidMinor: metrics.totalPaidMinor,
          lastOrderAt: metrics.lastOrderAt,
          pendingCount: metrics.pendingCount,
        };
      })
      .sort((left, right) => {
        if (hasPhoneQuery) {
          const leftPhone = left.phone.replace(/\D/g, "").includes(digits);
          const rightPhone = right.phone.replace(/\D/g, "").includes(digits);
          if (leftPhone !== rightPhone) return leftPhone ? -1 : 1;
        }
        const byName = left.name.localeCompare(right.name, "es-AR", {
          sensitivity: "base",
        });
        return byName || left.id.localeCompare(right.id);
      });
  };
  const stockRequirements = (order: OrderDto) => {
    const requiredByProduct = new Map<string, number>();
    const add = (productId: string, amount: number) =>
      requiredByProduct.set(
        productId,
        (requiredByProduct.get(productId) ?? 0) + amount,
      );
    for (const item of order.items) {
      if (item.comboComponents?.length) {
        for (const component of item.comboComponents)
          add(component.productId, item.quantity * component.quantity * 1000);
      } else if (item.productId) add(item.productId, item.quantity * 1000);
      else
        for (const half of item.halves)
          add(half.productId, item.quantity * 500);
    }
    return requiredByProduct;
  };
  const reserveOrderStock = (order: OrderDto) => {
    if (!state.data.settings.stockEnabled) return;
    const requirements = stockRequirements(order);
    for (const [productId, required] of requirements) {
      const product = productById(productId);
      if (product.stockMinor != null && product.stockMinor < required)
        throw new Error(`Stock insuficiente para ${product.name}.`);
    }
    for (const [productId, required] of requirements) {
      const product = productById(productId);
      if (product.stockMinor != null) product.stockMinor -= required;
    }
  };
  const consumeComboStock = (order: OrderDto) => reserveOrderStock(order);
  const releaseOrderStock = (order: OrderDto) => {
    if (!state.data.settings.stockEnabled) return;
    for (const [productId, amount] of stockRequirements(order)) {
      const product = productById(productId);
      if (product.stockMinor != null) product.stockMinor += amount;
    }
  };

  save();

  return {
    async isInitialAdminPinSetupRequired() {
      return false;
    },
    async setInitialAdminPin() {
      return { configured: true as const };
    },
    async repeatOrder(input: RepeatOrderInput) {
      if (!state.data.currentUser.permissions.includes("orders.create") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para crear pedidos.");
      const key = input.idempotencyKey?.trim();
      const fingerprint = JSON.stringify({ ...input, idempotencyKey: undefined });
      if (key && state.orderRepeatReceipts?.[key]) {
        const prior = state.orderRepeatReceipts[key]!;
        if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const original = JSON.stringify(state);
      let candidateJson: string | null = original;
      const memoryStorage: DemoStorage = { getItem: () => candidateJson, setItem: (_k, value) => { candidateJson = value; }, removeItem: () => { candidateJson = null; } };
      const candidateApi = createDemoApi(memoryStorage);
      const result = await populateRepeatedDemoOrder(candidateApi, input);
      if (JSON.stringify(state) !== original) throw new Error("Los datos de demostración cambiaron durante la repetición; reintentá.");
      if (!candidateJson) throw new Error("No se pudo preparar el pedido repetido.");
      const candidateState = JSON.parse(candidateJson) as DemoState;
      const originalState = JSON.parse(original) as DemoState;
      const originalOrders = new Map(originalState.data.orders.map((order) => [order.id, order]));
      candidateState.data.orders = candidateState.data.orders.map((order) => originalOrders.get(order.id) ?? order);
      audit(candidateState, "ORDER", result.id, "ORDER_REPEATED", undefined, "orders.create");
      if (key) (candidateState.orderRepeatReceipts ??= {})[key] = { fingerprint, result };
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(candidateState));
      state = candidateState;
      return output(result);
    },

    async bootstrap(options?: { deliveryScope?: "OPERATIONAL" }) {
      save();
      const data = output({ ...state.data, frequentProductIds: demoFrequentProducts(state.data),
        products: state.data.products.map(product =>
        product.imageDataUrl ? { ...product, imageDataUrl: null, hasImage: true } : product) });
      data.orders = data.cashSession
        ? data.orders.filter(
            (order) => order.cashSessionCreatedId === data.cashSession?.id || order.cashSessionPaidId === data.cashSession?.id || !["DELIVERED", "CANCELLED"].includes(order.operationalStatus),
          )
        : [];
      if (options?.deliveryScope === "OPERATIONAL") {
        data.deliveryLedger = data.deliveryLedger.filter((row) =>
          (row.status === "SETTLED" && row.cashSessionId === data.cashSession?.id) ||
          (row.status === "PENDING" && row.amountDueMinor > row.settledAmountMinor),
        );
        data.driverDeliveryActivity = data.driverDeliveryActivity.filter(
          (row) => row.cashSessionId === data.cashSession?.id,
        );
      }
      return data;
    },

    async getDeliveryHistory(input) {
      if (!input || (input.scope !== "ALL" && input.scope !== "DATE"))
        throw new Error("El alcance del historial no es válido.");
      if (input.scope === "DATE" && !/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? ""))
        throw new Error("Elegí una fecha válida.");
      const data = state.data;
      const ordersById = new Map(data.orders.map(order => [order.id, order]));
      const includes = (businessDate: string) =>
        input.scope === "ALL" || businessDate === input.date;
      return output({
        deliveryLedger: data.deliveryLedger.filter((row) => includes(row.businessDate) &&
          (row.status !== "PENDING" || row.amountDueMinor > row.settledAmountMinor)).map((row) => ({
          ...row,
          deliveryFeeBelongsToDriver: ordersById.get(row.orderId)?.deliveryFeeBelongsToDriver ?? true,
        })),
        driverDeliveryActivity: data.driverDeliveryActivity.filter((row) => includes(row.businessDate)),
      });
    },

    async getDeliveryShipments(input) {
      const data = state.data;
      return projectDemoShipments(data.orders, data.deliveryLedger, [...state.historicalSessions, ...(data.cashSession ? [data.cashSession] : [])], input, data.settings.deliveryFeeBelongsToDriver ?? true);
    },

    async getProductImage({ productId }) {
      const product = state.data.products.find(p => p.id === productId);
      if (!product) throw new Error("El producto no existe.");
      return product.imageDataUrl;
    },

    async getTutorialProgress() {
      return output(state.tutorialProgress?.[state.data.currentUser.id] ?? { version: 1, status: "NOT_STARTED", stepId: "welcome" });
    },
    async saveTutorialProgress(input) {
      assertTutorialProgressInput(input);
      const progress: TutorialProgressDto = { version: 1, status: input.status, stepId: input.stepId };
      const tutorialProgress = { ...state.tutorialProgress, [state.data.currentUser.id]: progress };
      // Persist before committing in-memory state. Do not normalize operational data.
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify({ ...state, tutorialProgress }));
      state.tutorialProgress = tutorialProgress;
      return output(progress);
    },

    async getPriceBooks() {
      return output({ books: state.priceBooks!, assignments: state.priceBookAssignments! });
    },

    async savePriceBook(input: SavePriceBookInput) {
      requirePin(input.authorizerPin);
      if (!state.data.currentUser.permissions.includes("prices.bulk_update") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para editar precios.");
      if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
      const name = input.name.trim();
      if (!name || name.length > 80)
        throw new Error(
          "El nombre de lista debe tener entre 1 y 80 caracteres.",
        );
      if (
        !Number.isSafeInteger(input.adjustmentBps) ||
        input.adjustmentBps < -10000 ||
        input.adjustmentBps > 100000
      )
        throw new Error("El ajuste de lista no es válido.");
      if (
        input.roundingIncrementMinor !== undefined &&
        !isPriceBookRoundingIncrementMinor(input.roundingIncrementMinor)
      )
        throw new Error("El redondeo de lista no es válido.");
      const books = clone(state.priceBooks!);
      let book = input.id ? books.find((candidate) => candidate.id === input.id) : undefined;
      if (input.id && !book) throw new Error("La lista no existe.");
      if (!book || book.isBase) {
        if (book?.isBase)
          throw new Error("La lista Principal no se puede editar.");
        if (
          books.some(
            (candidate) =>
              candidate.name.trim().toLocaleLowerCase("es-AR") ===
              name.toLocaleLowerCase("es-AR"),
          )
        )
          throw new Error("Ya existe una lista con ese nombre.");
        book = {
          id: `price-book-demo-${state.sequence + 1}`,
          name,
          adjustmentBps: input.adjustmentBps,
          isBase: false,
          roundingIncrementMinor: input.roundingIncrementMinor ?? 1,
        };
        books.push(book);
      } else {
        if (books.some((candidate) => candidate.id !== book!.id && candidate.name.trim().toLocaleLowerCase("es-AR") === name.toLocaleLowerCase("es-AR"))) throw new Error("Ya existe una lista con ese nombre.");
        book.name = name;
        book.adjustmentBps = input.adjustmentBps;
        if (input.roundingIncrementMinor !== undefined)
          book.roundingIncrementMinor = input.roundingIncrementMinor;
      }
      const products = clone(state.data.products);
      if (input.productOverrides !== undefined) {
        if (
          !input.productOverrides ||
          typeof input.productOverrides !== "object" ||
          Array.isArray(input.productOverrides)
        )
          throw new Error("Los precios propios de la lista no son válidos.");
        for (const [productId, amount] of Object.entries(
          input.productOverrides,
        )) {
          const product = products.find(
            (candidate) => candidate.id === productId,
          );
          if (
            !product ||
            book.isBase ||
            (amount !== null && (!Number.isSafeInteger(amount) || amount < 0))
          )
            throw new Error("Los precios propios de la lista no son válidos.");
          if (!product.priceBook)
            product.priceBook = {
              baseMinor:
                product.prices.find((price) => price.priceListCode === "SALON")
                  ?.amountMinor ?? 0,
              overrides: {},
            };
          if (amount === null) delete product.priceBook.overrides[book.id];
          else product.priceBook.overrides[book.id] = amount;
        }
      }
      for (const product of products)
        validateDemoProductBook(product.priceBook!, books);
      state.priceBooks = books;
      for (const product of products) refreshProductPrices(product, state);
      state.data.products = products;
      if (!input.id) state.sequence += 1;
      audit(
        state,
        "PRICE_BOOK",
        book.id,
        input.id ? "PRICE_BOOK_UPDATED" : "PRICE_BOOK_CREATED",
        input.reason.trim(),
        "prices.bulk_update",
      );
      save();
      return output({ books, assignments: state.priceBookAssignments! });
    },

    async assignPriceBooks(input: AssignPriceBooksInput) {
      requirePin(input.authorizerPin);
      if (!state.data.currentUser.permissions.includes("prices.bulk_update") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para editar precios.");
      if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
      if (Object.keys(input.assignments).length !== 3 || [input.assignments.SALON, input.assignments.TAKEAWAY, input.assignments.DELIVERY].some((id) => !state.priceBooks!.some((book) => book.id === id))) throw new Error("Una de las listas asignadas no existe.");

      const assignments = clone(input.assignments);
      for (const product of state.data.products)
        for (const channel of ["SALON", "TAKEAWAY", "DELIVERY"] as const) {
          const book = state.priceBooks!.find(
            (candidate) => candidate.id === assignments[channel],
          )!;
          calculateBookPrice(
            product.priceBook!.baseMinor,
            book.adjustmentBps,
            book.isBase ? undefined : product.priceBook!.overrides[book.id],
            book.roundingIncrementMinor,
          );
        }
      state.priceBookAssignments = assignments;
      for (const product of state.data.products)
        refreshProductPrices(product, state);
      audit(
        state,
        "PRICE_BOOK",
        "assignments",
        "PRICE_BOOKS_ASSIGNED",
        input.reason.trim(),
        "prices.bulk_update",
      );
      save();
      return output({ books: state.priceBooks!, assignments: state.priceBookAssignments });
    },

    async getOrder({ orderId }) {
      return output(orderById(orderId));
    },

    async getDeliveryProjection(input) {
      const order = orderById(input.orderId);
      const cashSessionId = order.cashSessionPaidId ?? order.cashSessionCreatedId;
      const driverIds = new Set([input.previousDriverId, order.driverUserId].filter((id): id is string => Boolean(id)));
      const projection: DeliveryProjectionDto = {
        order,
        cashSessionId,
        openCashSessionId: state.data.cashSession?.id ?? null,
        deliveryLedger: order.type !== "DELIVERY" ? [] : state.data.deliveryLedger.filter((row) => row.orderId === order.id).map((row) => ({
          ...row,
          deliveryFeeBelongsToDriver: order.deliveryFeeBelongsToDriver ?? true,
        })),
        driverDeliveryActivity: order.type !== "DELIVERY" ? [] : state.data.driverDeliveryActivity.filter((row) => row.cashSessionId === cashSessionId && driverIds.has(row.driverUserId)),
      };
      const session = state.data.cashSession;
      if (input.includeFinancials && session?.status === "OPEN")
        projection.financials = { cashSession: clone(session), dashboard: clone(state.data.dashboard) };
      return output(projection);
    },

    async getOrderPrintState({ orderId, includeConfirmation = false }): Promise<OrderPrintStateDto> {
      const order = orderById(orderId);
      const recentPrinted = new Set(state.data.printJobs.filter((job) => job.status === "PRINTED").sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)).slice(0, 100).map((job) => job.id));
      const printJobs = state.data.printJobs.filter((job) => job.orderId === orderId && (job.status !== "PRINTED" || recentPrinted.has(job.id)));
      const result: OrderPrintStateDto = { order, cashSessionId: state.data.cashSession?.id ?? null, printJobs: clone(printJobs) };
      if (!includeConfirmation && order.tableId) {
        const table = state.data.tables.find(table => table.id === order.tableId);
        if (table?.collection) result.table = clone(table);
      }
      if (includeConfirmation) {
        const ids = new Set<string>();
        for (const item of order.items) {
          if (item.comboComponents?.length) item.comboComponents.forEach((component) => ids.add(component.productId));
          else if (item.halves.length) item.halves.forEach((half) => ids.add(half.productId));
          else if (item.productId) ids.add(item.productId);
        }
        result.confirmation = {
          stocks: [...ids].map((productId) => ({ productId, stockMinor: state.data.products.find((product) => product.id === productId)?.stockMinor ?? null })),
          table: clone(state.data.tables.find((table) => table.id === order.tableId) ?? null),
          dashboard: clone(state.data.dashboard),
        };
      }
      return output(result);
    },

    async ensureTable({ number }) {
      if (!Number.isInteger(number) || number <= 0)
        throw new Error("Ingresá un número de mesa válido.");
      let table = state.data.tables.find(
        (candidate) => candidate.number === number,
      );
      if (!table) {
        const sector = state.data.tableSectors[0];
        if (!sector) throw new Error("No hay un sector disponible.");
        table = {
          id: uid("table", state),
          number,
          name: null,
          active: true,
          sortOrder: number,
          sectorId: sector.id,
          layoutX: 5 + ((number - 1) % 10) * 9.2,
          layoutY: 5 + (Math.floor((number - 1) / 10) % 10) * 9.2,
          layoutWidth: 7,
          layoutHeight: 7,
          shape: "SQUARE",
          currentOrderId: null,
          currentTotalMinor: 0,
          waiterName: null,
          openedAt: null,
        };
        state.data.tables.push(table);
        state.data.tables.sort((a, b) => a.number - b.number);
        audit(state, "TABLE", table.id, "MESA_CREADA");
        save();
      } else if (!table.active) {
        table.active = true;
        save();
      }
      return output(table);
    },

    async openCashSession(input) {
      if (state.data.cashSession?.status === "OPEN")
        throw new Error("Ya hay una caja abierta.");
      const cashSession = {
        id: uid("cash", state),
        number: 19,
        businessDate: today(),
        openedAt: now(),
        closedAt: null,
        openedByUserId: state.data.currentUser.id,
        openedByName: state.data.currentUser.fullName,
        openingAmountMinor: input.openingAmountMinor,
        expectedAmountMinor: input.openingAmountMinor,
        countedAmountMinor: null,
        differenceMinor: null,
        closingFloatAmountMinor: null,
        cashRemovedAmountMinor: null,
        floatDifferenceMinor: null,
        cashSalesMinor: 0,
        cashIncomeMinor: 0,
        cashExpenseMinor: 0,
        cashWithdrawalMinor: 0,
        cashRefundMinor: 0,
        status: "OPEN" as const,
      };
      state.data.cashSession = cashSession;
      audit(
        state,
        "CASH_SESSION",
        cashSession.id,
        "CAJA_ABIERTA",
        input.note ?? null,
      );
      save();
      return output(cashSession);
    },

    async registerCashMovement(input) {
      const cash = state.data.cashSession;
      if (!cash || cash.status !== "OPEN")
        throw new Error("Abrí una caja antes de registrar movimientos.");
      if (
        input.amountMinor === 0 ||
        (input.type !== "ADJUSTMENT" && input.amountMinor < 0)
      )
        throw new Error("El importe debe ser mayor que cero.");
      const needsCashExpenseAuthorization =
        input.type === "WITHDRAWAL" ||
        input.type === "EXPENSE" ||
        (input.type === "ADJUSTMENT" && input.amountMinor < 0);
      if (needsCashExpenseAuthorization)
        requireCashExpenseAuthorizer(input.authorizerPin ?? "");
      const methodCode = input.paymentMethodCode || "CASH";
      if (methodCode === "ACCOUNT")
        throw new Error(
          "Cuenta corriente no registra un movimiento de caja manual.",
        );
      const method = state.data.paymentMethods.find(
        (m) => m.code === methodCode && m.active,
      );
      if (!method) {
        throw new Error(`El medio de pago ${methodCode} no está disponible.`);
      }
      const affectsCash = method.affectsCash;
      if (
        affectsCash &&
        (input.type === "EXPENSE" ||
          input.type === "WITHDRAWAL" ||
          (input.type === "ADJUSTMENT" && input.amountMinor < 0)) &&
        Math.abs(input.amountMinor) > cash.expectedAmountMinor
      )
        throw new Error(
          "La caja no tiene efectivo suficiente. Registrá un ingreso o corregí el importe antes de continuar.",
        );
      if (affectsCash) {
        cash.expectedAmountMinor +=
          ["EXPENSE", "WITHDRAWAL"].includes(input.type) ||
          (input.type === "ADJUSTMENT" && input.amountMinor < 0)
            ? -Math.abs(input.amountMinor)
            : Math.abs(input.amountMinor);
        if (input.type === "INCOME")
          cash.cashIncomeMinor =
            (cash.cashIncomeMinor ?? 0) + input.amountMinor;
        if (input.type === "EXPENSE")
          cash.cashExpenseMinor =
            (cash.cashExpenseMinor ?? 0) + input.amountMinor;
        if (input.type === "WITHDRAWAL")
          cash.cashWithdrawalMinor =
            (cash.cashWithdrawalMinor ?? 0) + input.amountMinor;
      }
      state.movements.push({
        id: uid("movement", state),
        sessionId: cash.id,
        type: input.type,
        amountMinor: input.amountMinor,
        affectsCash,
        paymentMethodCode: method.code,
        orderId: null,
        userId: state.data.currentUser.id,
        reason: input.reason ?? null,
        createdAt: now(),
      });
      audit(state, "CASH_SESSION", cash.id, `CAJA_${input.type}`, input.reason);
      save();
      return output(cash);
    },

    async closeCashSession(input) {
      const cash = state.data.cashSession;
      if (!cash || cash.status !== "OPEN")
        throw new Error("No hay una caja abierta.");
      const pending = state.data.orders.some(
        (order) => !["DELIVERED", "CANCELLED"].includes(order.operationalStatus),
      );
      if (pending)
        throw new Error(
          "Hay pedidos pendientes. Finalizalos o cancelalos antes de cerrar la caja.",
        );
      const pendingSettlements = state.data.deliveryLedger.filter(
        (ledger) =>
          ledger.cashSessionId === cash.id &&
          ledger.status === "PENDING" &&
          ledger.amountDueMinor > ledger.settledAmountMinor,
      ).length;
      if (pendingSettlements > 0 && !input.force)
        throw new Error(
          `Hay ${pendingSettlements} rendición(es) de delivery pendiente(s). Liquidá los saldos o usá el cierre forzado.`,
        );
      if (input.force) {
        requirePin(input.authorizerPin ?? "");
        if (!input.reason?.trim())
          throw new Error("Indicá el motivo del cierre forzado.");
      }
      if (input.countedAmountMinor < 0)
        throw new Error("El efectivo contado no puede ser negativo.");
      const differenceMinor =
        input.countedAmountMinor - cash.expectedAmountMinor;
      if (differenceMinor !== 0 && !input.reason?.trim())
        throw new Error(
          "Explicá la diferencia entre lo esperado y lo contado.",
        );
      const closingFloatAmountMinor =
        input.closingFloatAmountMinor ?? cash.openingAmountMinor;
      if (closingFloatAmountMinor < 0)
        throw new Error("El cambio final no puede ser negativo.");
      if (closingFloatAmountMinor > input.countedAmountMinor)
        throw new Error(
          "El cambio final no puede superar el efectivo contado.",
        );
      const closed = {
        ...cash,
        salesTotalMinor: getDemoShiftAudit(state,{cashSessionId:cash.id,section:"movements",pageSize:1}).session.salesTotalMinor,
        status: "CLOSED" as const,
        closedAt: now(),
        closedByName: state.data.currentUser.fullName,
        forcedClose: Boolean(input.force), closingReason: input.reason ?? null,
        closingAuthorizedBy: input.force ? state.data.currentUser.fullName : null,
        countedAmountMinor: input.countedAmountMinor,
        differenceMinor,
        closingFloatAmountMinor,
        cashRemovedAmountMinor:
          input.countedAmountMinor - closingFloatAmountMinor,
        floatDifferenceMinor: closingFloatAmountMinor - cash.openingAmountMinor,
      };
      snapshotOrdersAtClose(state, cash.id);
      audit(
        state,
        "CASH_SESSION",
        cash.id,
        "CAJA_CERRADA",
        input.reason ?? null,
        input.force ? "cash.close" : null,
      );
      state.historicalSessions.unshift(clone(closed));
      state.data.cashSession = null;
      save();
      return output(closed);
    },

    async createOrder(input) {
      if (input.diningGuests != null && (input.type !== "DINE_IN" || !Number.isSafeInteger(input.diningGuests) || input.diningGuests < 1 || input.diningGuests > 999))
        throw new Error("Indicá entre 1 y 999 comensales para la mesa.");
      const cash = state.data.cashSession;
      if (!cash || cash.status !== "OPEN")
        throw new Error("Abrí una caja antes de crear pedidos.");
      // Contact information is required when confirming, not while building a draft.
      if (
        !Number.isSafeInteger(input.deliveryFeeMinor ?? 0) ||
        (input.deliveryFeeMinor ?? 0) < 0
      )
        throw new Error("El costo de delivery no es válido.");
      const table = input.tableId
        ? state.data.tables.find((candidate) => candidate.id === input.tableId)
        : null;
      if (input.type === "DINE_IN" && !table)
        throw new Error("Seleccioná una mesa válida.");
      if (table?.currentOrderId) return output(orderById(table.currentOrderId));
      const waiter = input.waiterUserId
        ? state.data.users.find(
            (user) => user.id === input.waiterUserId && user.active,
          )
        : null;
      if (input.waiterUserId && !waiter)
        throw new Error("El mozo seleccionado no está activo.");
      const customer = input.customerId
        ? state.customers.find((candidate) => candidate.id === input.customerId)
        : null;
      if (input.customerId && !customer)
        throw new Error("El cliente no existe.");
      const selectedAddress = input.customerAddressId
        ? customer?.addresses.find(
            (candidate) => candidate.id === input.customerAddressId,
          )
        : customer?.addresses.find(
            (candidate) => candidate.address === input.deliveryAddress?.trim(),
          );
      if (input.customerAddressId && !selectedAddress)
        throw new Error("La dirección seleccionada no pertenece al cliente.");
      if (input.type === "DELIVERY" && selectedAddress)
        selectedAddress.deliveryFeeMinor = input.deliveryFeeMinor ?? 0;
      const driver = input.driverUserId
        ? state.data.users.find(
            (user) =>
              user.id === input.driverUserId &&
              user.active &&
              user.roleCode === "DELIVERY_DRIVER",
          )
        : null;
      if (input.driverUserId && !driver)
        throw new Error(
          "El repartidor no existe, está inactivo o no tiene el rol de repartidor.",
        );
      const lastNumber = state.orderNumbersByCashSession?.[cash.id] ?? Math.max(
        0,
        ...state.data.orders
          .filter((candidate) => candidate.cashSessionCreatedId === cash.id)
          .map((candidate) => candidate.number),
      );
      const orderNumber = lastNumber + 1;
      const order: OrderDto = {
        id: uid("order", state),
        version: 0,
        number: orderNumber,
        type: input.type,
        operationalStatus: "PENDING",
        paymentStatus: "UNPAID",
        lifecycleStatus: "DRAFT",
        cashSessionCreatedId: cash.id,
        cashSessionPaidId: null,
        tableId: table?.id ?? null,
        tableNumber: table?.number ?? null,
        customerId: input.customerId ?? null,
        customerNameSnapshot:
          input.customerName?.trim() || customer?.name || null,
        customerPhoneSnapshot:
          input.customerPhone?.trim() || customer?.phone || null,
        deliveryAddressSnapshot:
          selectedAddress?.address ?? input.deliveryAddress?.trim() ?? null,
        deliveryAddressNotesSnapshot: selectedAddress?.notes ?? null,
        deliveryFeeMinor: input.deliveryFeeMinor ?? 0,
        promisedAt: input.promisedAt ?? null,
        scheduled: input.scheduled ?? false,
        waiterUserId: waiter?.id ?? null,
        waiterName: waiter?.fullName ?? null,
        driverUserId: driver?.id ?? null,
        driverName: driver?.fullName ?? null,
        collectedByDriver: false,
        notes: input.notes ?? null,
        subtotalMinor: 0,
        discountMinor: 0,
        depositMinor: 0,
        depositNotes: null,
        totalMinor: input.deliveryFeeMinor ?? 0,
        paidMinor: 0,
        servicePendingSince: null,
        servedAt: null,
        serviceRevision: 0,
        printedAt: null,
        printCount: 0,
        createdAt: now(),
        updatedAt: now(),
        items: [],
        payments: [],
      };
      (state.orderNumbersByCashSession ??= {})[cash.id] = orderNumber;
      state.data.orders.unshift(order);
      if (order.type === "DINE_IN") {
        order.diningGuests = input.diningGuests ?? null;
        beginDemoDining(state.diningVisits ??= {}, order, cash.businessDate, order.createdAt);
      }
      audit(state, "ORDER", order.id, "PEDIDO_CREADO");
      save();
      return output(order);
    },

    async updateOrderIntake(input) {
      const order = orderById(input.orderId);
      if (order.lifecycleStatus !== "DRAFT" || order.type === "DINE_IN" ||
          order.cashSessionCreatedId !== state.data.cashSession?.id ||
          input.revision !== (order.intake?.revision ?? 0))
        throw new Error("El pedido cambió. Actualizá la bandeja.");
      const owner = order.intake?.owner ?? "DESKTOP";
      if (input.action === "CLAIM" ? owner !== "FREE" : input.action === "TAKEOVER" || owner !== "DESKTOP")
        throw new Error("El pedido no está disponible.");
      if (input.fields) await this.updateDraftOrder({ ...input.fields, orderId: order.id });
      const release = input.action === "RELEASE";
      order.intake = {
        owner: release ? "FREE" : "DESKTOP", ownerName: release ? "" : state.data.currentUser.fullName,
        channel: input.channel ?? order.intake?.channel ?? "COUNTER",
        state: input.state ?? order.intake?.state ?? "EDITING",
        revision: input.revision + 1, updatedAt: new Date().toISOString(),
      };
      save();
      return output(order);
    },
    async updateDraftOrder(input) {
      const before = clone(state);
      try {
        const order = orderById(input.orderId);
        if (["DELIVERED", "CANCELLED"].includes(order.operationalStatus))
          throw new Error(
            "No se pueden editar los datos de un pedido finalizado.",
          );
        if (order.type === "DINE_IN" || input.type === "DINE_IN")
          throw new Error("Sólo se puede cambiar entre retirar y envío.");
        const changingType = input.type !== order.type;
        const isDraft = order.lifecycleStatus === "DRAFT";
        const fee =
          input.deliveryFeeMinor ??
          (input.type === order.type ? order.deliveryFeeMinor : 0);
        if (!Number.isSafeInteger(fee) || fee < 0)
          throw new Error("El costo de delivery no es válido.");
        if (order.paidMinor > 0 && !changingType && order.type === input.type)
          throw new Error("Un pedido con pagos no admite esta edición.");
        if (changingType && order.paidMinor > 0) {
          requirePin(input.authorizerPin ?? "");
          if (!input.reason?.trim())
            throw new Error("Indicá el motivo del cambio de modalidad.");
        }
        const wasCollectedByDriver = order.collectedByDriver;
        const effectiveCustomerId =
          input.customerId === undefined ? order.customerId : input.customerId;
        const customer = effectiveCustomerId
          ? state.customers.find(
              (candidate) => candidate.id === effectiveCustomerId,
            )
          : null;
        if (effectiveCustomerId && !customer)
          throw new Error("El cliente no existe.");
        if (
          changingType &&
          order.paidMinor > 0 &&
          order.customerId !== (customer?.id ?? null)
        )
          throw new Error(
            "No se puede cambiar el cliente vinculado de un pedido ya cargado.",
          );
        const selectedAddress = input.customerAddressId
          ? customer?.addresses.find(
              (candidate) => candidate.id === input.customerAddressId,
            )
          : customer?.addresses.find(
              (candidate) =>
                candidate.address === input.deliveryAddress?.trim(),
            );
        if (input.customerAddressId && !selectedAddress)
          throw new Error("La dirección seleccionada no pertenece al cliente.");
        const effectiveDriverId =
          input.driverUserId === undefined
            ? input.type === order.type
              ? order.driverUserId
              : null
            : input.driverUserId;
        const driver = effectiveDriverId
          ? state.data.users.find(
              (user) =>
                user.id === effectiveDriverId &&
                user.active &&
                user.roleCode === "DELIVERY_DRIVER",
            )
          : null;
        if (effectiveDriverId && !driver)
          throw new Error("El repartidor seleccionado no está activo.");
        if (
          order.operationalStatus === "OUT_FOR_DELIVERY" &&
          input.type === "DELIVERY" &&
          !driver
        )
          throw new Error(
            "Un pedido en reparto debe conservar un repartidor asignado.",
          );
        const newFee = input.type === "DELIVERY" ? fee : 0;
        const depositMinor = order.depositMinor ?? 0;
        const amountBeforeDeposit = Math.max(
          0,
          order.subtotalMinor + newFee - order.discountMinor,
        );
        if (changingType && depositMinor > amountBeforeDeposit)
          throw new Error(
            "La seña supera el nuevo importe del pedido. Ajustá o devolvé primero la seña externa antes de cambiar la modalidad.",
          );
        const newTotal = Math.max(
          0,
          order.subtotalMinor +
            newFee -
            order.discountMinor -
            (order.depositMinor ?? 0),
        );
        const refundSpecs = input.refunds ?? [];
        const targetRefund = Math.max(0, order.paidMinor - newTotal);
        if (
          refundSpecs.reduce((sum, refund) => sum + refund.amountMinor, 0) !==
          targetRefund
        )
          throw new Error(
            targetRefund > 0
              ? "Indicá devoluciones que sumen exactamente la diferencia a favor del cliente."
              : "No se admiten devoluciones adicionales al cambiar la modalidad.",
          );
        if (newTotal > order.paidMinor && order.paymentStatus === "PAID") {
          // Refreshing after changing the fee will leave a payable balance (PARTIALLY_PAID).
        }
        for (const refund of refundSpecs) {
          const payment = order.payments.find(
            (candidate) => candidate.id === refund.paymentId,
          );
          if (
            !payment ||
            !Number.isSafeInteger(refund.amountMinor) ||
            refund.amountMinor <= 0 ||
            refund.amountMinor > payment.refundableMinor
          )
            throw new Error(
              "La devolución indicada no corresponde a un pago vigente.",
            );
          if (payment.methodCode === "ACCOUNT") assertAccountReversal(customerAccountCharge(order), refund.amountMinor);
        }
        if (changingType) {
          const ledger = state.data.deliveryLedger.find(
            (row) => row.orderId === order.id,
          );
          if (ledger?.status === "SETTLED") {
            if (!input.reverseDeliverySettlement)
              throw new Error(
                "Revertí primero la liquidación del repartidor para cambiar la modalidad.",
              );
            if (!input.reason?.trim())
              throw new Error("Indicá el motivo para revertir la liquidación.");
            await this.reverseDeliverySettlement({
              ledgerId: ledger.id,
              reason: input.reason,
              authorizerPin: input.authorizerPin ?? "",
              idempotencyKey: uid("idem", state),
            });
          }
          const driverCashToRemit = order.payments
            .filter((payment) => payment.methodCode === "CASH")
            .reduce(
              (sum, payment) =>
                sum + payment.amountMinor - (payment.refundedMinor ?? 0),
              0,
            );
          const cashRefund = refundSpecs.reduce(
            (sum, refund) =>
              sum +
              (order.payments.find((payment) => payment.id === refund.paymentId)
                ?.methodCode === "CASH"
                ? refund.amountMinor
                : 0),
            0,
          );
          if (
            order.type === "DELIVERY" &&
            input.type === "TAKEAWAY" &&
            order.collectedByDriver &&
            driverCashToRemit > 0
          ) {
            if (input.driverCashRemitted !== true)
              throw new Error(
                "Confirmá la rendición física del efectivo cobrado por el repartidor para pasar el pedido a retiro.",
              );
            if (
              !state.data.cashSession ||
              state.data.cashSession.status !== "OPEN"
            )
              throw new Error(
                "Abrí una caja antes de registrar la rendición del repartidor.",
              );
            const netRemittance = Math.max(0, driverCashToRemit - cashRefund);
            state.data.cashSession.expectedAmountMinor += netRemittance;
            state.data.cashSession.cashIncomeMinor =
              (state.data.cashSession.cashIncomeMinor ?? 0) + netRemittance;
            if (netRemittance > 0)
              state.movements.push({
                id: uid("movement", state),
                sessionId: state.data.cashSession.id,
                type: "INCOME",
                amountMinor: netRemittance,
                affectsCash: true,
                paymentMethodCode: "CASH",
                orderId: order.id,
                userId: state.data.currentUser.id,
                reason: `Rendición de efectivo del repartidor por cambio a retiro · Pedido #${order.number}`,
                createdAt: now(),
              });
            order.collectedByDriver = false;
          }
          if (ledger?.status === "PENDING")
            state.data.deliveryLedger = state.data.deliveryLedger.filter(
              (row) => row.id !== ledger.id,
            );
        }
        order.type = input.type;
        order.deliveryFeeMinor = newFee;
        for (const refund of refundSpecs) {
          const payment = order.payments.find(
            (candidate) => candidate.id === refund.paymentId,
          )!;
          payment.refundedMinor += refund.amountMinor;
          payment.refundableMinor -= refund.amountMinor;
          payment.status =
            payment.refundableMinor === 0 ? "REFUNDED" : "ACTIVE";
          const method = state.data.paymentMethods.find(
            (candidate) => candidate.code === payment.methodCode,
          );
          if (method?.affectsCash && !wasCollectedByDriver) {
            if (
              !state.data.cashSession ||
              refund.amountMinor > state.data.cashSession.expectedAmountMinor
            )
              throw new Error(
                "La caja no tiene efectivo suficiente para devolver la diferencia.",
              );
            state.data.cashSession.expectedAmountMinor -= refund.amountMinor;
            state.data.cashSession.cashRefundMinor =
              (state.data.cashSession.cashRefundMinor ?? 0) +
              refund.amountMinor;
          }
          if (state.data.cashSession && method)
            state.movements.push({
              id: uid("movement", state),
              sessionId: state.data.cashSession.id,
              type: "REFUND",
              amountMinor: refund.amountMinor,
              affectsCash: method.affectsCash && !wasCollectedByDriver,
              paymentMethodCode: payment.methodCode,
              orderId: order.id,
              userId: state.data.currentUser.id,
              reason: input.reason ?? "Cambio de modalidad",
              createdAt: now(),
            });
        }
        Object.assign(order, {
          customerId: customer?.id ?? null,
          customerNameSnapshot:
            input.customerName?.trim() ||
            customer?.name ||
            order.customerNameSnapshot,
          customerPhoneSnapshot:
            input.customerPhone?.trim() ||
            customer?.phone ||
            order.customerPhoneSnapshot,
          deliveryAddressSnapshot:
            input.type === "DELIVERY"
              ? (selectedAddress?.address ??
                input.deliveryAddress?.trim() ??
                order.deliveryAddressSnapshot ??
                null)
              : null,
          deliveryAddressNotesSnapshot:
            input.type === "DELIVERY"
              ? (selectedAddress?.notes ??
                order.deliveryAddressNotesSnapshot ??
                null)
              : null,
          deliveryFeeMinor: newFee,
          promisedAt:
            input.promisedAt === undefined
              ? order.promisedAt
              : input.promisedAt,
          scheduled:
            input.scheduled === undefined ? order.scheduled : input.scheduled,
          driverUserId: input.type === "DELIVERY" ? (driver?.id ?? null) : null,
          driverName:
            input.type === "DELIVERY" ? (driver?.fullName ?? null) : null,
          notes:
            input.notes === undefined
              ? order.notes
              : input.notes?.trim() || null,
          updatedAt: now(),
        });
        refreshOrder(order);
        if (!isDraft)
          assertOffPremiseCustomer({
            type: order.type,
            customerName: order.customerNameSnapshot,
            customerPhone: order.customerPhoneSnapshot,
            deliveryAddress: order.deliveryAddressSnapshot,
          });
        // Ordinary delivery edits keep the existing saved-address workflow.
        // A channel conversion only updates the order's quotation.
        if (!changingType && input.type === "DELIVERY" && selectedAddress)
          selectedAddress.deliveryFeeMinor = newFee;
        audit(
          state,
          "ORDER",
          order.id,
          order.printedAt
            ? "ORDER_EDITED_AFTER_PRINT"
            : order.lifecycleStatus === "DRAFT"
              ? "ORDER_DRAFT_UPDATED"
              : "ORDER_DETAILS_UPDATED",
          order.printedAt
            ? "Datos del cliente o envío editados después de imprimir"
            : undefined,
        );
        refreshOrder(order);
        audit(
          state,
          "ORDER",
          order.id,
          changingType ? "ORDER_TYPE_CHANGED" : "ORDER_DETAILS_UPDATED",
          input.reason?.trim() || undefined,
        );
        save();
        return output(order);
      } catch (error) {
        restore(before);
        throw error;
      }
    },

    async confirmOrder({ orderId }) {
      const order = orderById(orderId);
      assertOrderAction(order, "CONFIRM");
      if (order.type !== "DINE_IN")
        assertOffPremiseCustomer({
          type: order.type,
          customerName: order.customerNameSnapshot,
          customerPhone: order.customerPhoneSnapshot,
          deliveryAddress: order.deliveryAddressSnapshot,
        });
      reserveOrderStock(order);
      if (
        order.type === "DELIVERY" &&
        order.totalMinor === 0 &&
        (order.depositMinor ?? 0) > 0
      )
        order.deliveryFeeBelongsToDriver ??=
          state.data.settings.deliveryFeeBelongsToDriver ?? true;
      order.lifecycleStatus = "CONFIRMED";
      order.operationalStatus = "IN_PREPARATION";
      order.version = (order.version ?? 0) + 1;
      order.updatedAt = now();
      if (order.type === "DINE_IN" && order.items.length > 0) {
        order.servicePendingSince ??= now();
        order.servedAt = null;
        order.serviceRevision = Math.max(1, order.serviceRevision ?? 0);
      }
      audit(state, "ORDER", order.id, "PEDIDO_CONFIRMADO");
      save();
      return output(order);
    },

    async markOrderServed(input: MarkOrderServedInput) {
      if (!state.data.currentUser.permissions.includes("orders.edit") &&
          !state.data.currentUser.permissions.includes("*"))
        throw new Error("No tenés permiso para editar pedidos.");
      const receiptKey = input.idempotencyKey?.trim() || null;
      const fingerprint = JSON.stringify({
        operation: "markOrderServed",
        input: { ...input, idempotencyKey: undefined },
      });
      const prior = receiptKey ? state.serviceReceipts?.[receiptKey] : undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }

      const order = orderById(input.orderId);
      if (!isServiceTrackable(order) || order.items.length === 0)
        throw new Error("Solo se puede marcar servido un pedido de salón confirmado con productos.");
      if (!Number.isSafeInteger(input.expectedServiceRevision) || input.expectedServiceRevision < 0 ||
          input.expectedServiceRevision !== (order.serviceRevision ?? 0))
        throw new Error("El servicio cambió. Actualizá la mesa e intentá nuevamente.");

      const before = clone(order);
      if (order.servicePendingSince) {
        order.servicePendingSince = null;
        order.servedAt = now();
        order.serviceRevision = (order.serviceRevision ?? 0) + 1;
        audit(state, "ORDER", order.id, "ORDER_SERVED", undefined, "orders.edit");
        const entry = state.audit[0];
        if (entry?.entityId === order.id && entry.action === "ORDER_SERVED") {
          entry.beforeJson = JSON.stringify(before);
          entry.afterJson = JSON.stringify(order);
        }
      } else if (!order.servedAt) {
        throw new Error("El pedido no tiene un servicio pendiente para marcar.");
      }

      const result = output(order);
      if (receiptKey)
        (state.serviceReceipts ??= {})[receiptKey] = { fingerprint, result };
      save();
      return result;
    },

    async discardDraftOrder({ orderId }) {
      const order = orderById(orderId);
      assertOrderAction(order, "DISCARD_DRAFT");
      state.data.orders = state.data.orders.filter(
        (candidate) => candidate.id !== orderId,
      );
      audit(state, "ORDER", order.id, "BORRADOR_DESCARTADO");
      trackDemoRelease(state.diningVisits, order.id, false, now());
      save();
      return { discarded: true };
    },

    async configureProductCombo(input: ConfigureProductComboInput) {
      requirePin(input.authorizerPin);
      if (!state.data.currentUser.permissions.includes("prices.bulk_update") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para editar precios.");
      const receiptKey = input.idempotencyKey?.trim();
      const fingerprint = JSON.stringify({ ...input, idempotencyKey: undefined });
      if (receiptKey && state.comboConfigReceipts?.[receiptKey]) {
        const previous = state.comboConfigReceipts[receiptKey]!;
        if (previous.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(previous.result);
      }
      if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
      const product = productById(input.productId);
      if (!state.data.categories.find((c) => c.id === product.categoryId)?.active) throw new Error("No se puede configurar un combo en una categoría inactiva.");
      if (input.definition) {
        if (product.stockMinor != null) throw new Error("Quitá el control de stock antes de configurar el combo.");
        if (product.parentProductId) throw new Error("Una variante no puede configurarse como combo.");
        assertComboDefinition(input.definition, product.id, state.data.products);
        const eligible = new Set(state.data.products.filter((p) => p.active && !p.comboDefinition && state.data.categories.find((c) => c.id === p.categoryId)?.active).map((p) => p.id));
        if (input.definition.slots.some((slot) => slot.productIds.some((id) => !eligible.has(id)))) throw new Error("Las opciones solo pueden incluir productos activos que no sean combos.");
        if (state.data.products.some((p) => p.comboDefinition?.slots.some((s) => s.productIds.includes(product.id)))) throw new Error("Un producto usado en un combo no puede convertirse en combo.");
      }
      const before = clone(product.comboDefinition ?? null);
      product.comboDefinition = clone(input.definition);
      refreshProductPrices(product, state);
      audit(state, "PRODUCT", product.id, "PRODUCT_COMBO_CONFIGURED", input.reason.trim(), "prices.bulk_update");
      if (receiptKey) (state.comboConfigReceipts ??= {})[receiptKey] = { fingerprint, result: output(product) };
      save();
      return output(product);
    },

    async addComboItem(input: AddComboItemInput) {
      if (!state.data.currentUser.permissions.includes("orders.edit") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para editar pedidos.");
      const receiptKey = input.idempotencyKey?.trim();
      const fingerprint = JSON.stringify({ ...input, idempotencyKey: undefined });
      if (receiptKey && state.comboAddReceipts?.[receiptKey]) {
        const previous = state.comboAddReceipts[receiptKey]!;
        if (previous.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(previous.result);
      }
      const order = orderById(input.orderId);
      assertDemoRound(order);
      const combo = productById(input.comboProductId);
      const definition = combo.comboDefinition;
      if (!definition?.slots?.length) throw new Error("El producto no está configurado como combo.");
      const quantity = input.quantity ?? 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new Error("La cantidad debe ser de 1 a 99.");
      if (input.selections.length !== definition.slots.length || new Set(input.selections.map((s) => s.slotId)).size !== input.selections.length) throw new Error("Seleccioná una opción válida para cada grupo del combo.");
      const components = definition.slots.map((slot) => {
        const selection = input.selections.find((s) => s.slotId === slot.id);
        if (!selection || !slot.productIds.includes(selection.productId)) throw new Error(`Selección inválida para ${slot.name}.`);
        const product = productById(selection.productId);
        if (!product.active || product.comboDefinition || !state.data.categories.find((c) => c.id === product.categoryId)?.active) throw new Error("Solo se pueden elegir productos activos de categorías activas que no sean combos.");
        if (new Set(selection.modifierIds ?? []).size !== (selection.modifierIds ?? []).length) throw new Error("No se pueden repetir adicionales.");
        const modifiers = (selection.modifierIds ?? []).map((modifierId) => {
          const modifier = state.data.modifiers.find((m) => m.id === modifierId && m.active);
          if (!modifier) throw new Error("El adicional no existe o está inactivo.");
          return { modifierId, nameSnapshot: modifier.name, unitPriceMinorSnapshot: modifier.priceMinor };
        });
        return { slotId: slot.id, slotName: slot.name, productId: product.id, nameSnapshot: product.name, quantity: slot.quantity, modifiers };
      });
      const unit = calculateComboPrice(orderPrice(combo, order.type, state), components);
      assertComboLineAmount(unit, quantity, order.subtotalMinor, order.deliveryFeeMinor);
      const item: OrderItemDto = { id: uid("item", state), productId: combo.id, productNameSnapshot: combo.name, quantity, unitPriceMinorSnapshot: unit, discountMinorSnapshot: 0, notes: input.notes?.trim() || null, halves: [], modifiers: [], comboComponents: components, lineTotalMinor: unit * quantity };
      item.kitchenOptions = snapshotKitchenOptions([combo, ...components.map(c => productById(c.productId))]);
      if (order.lifecycleStatus === "CONFIRMED" && state.data.settings.stockEnabled) consumeComboStock({ ...order, items: [item] });
      order.items.push(item);
      refreshOrder(order);
      registerServiceConsumption(order);
      audit(state, "ORDER", order.id, "COMBO_ADDED");
      if (receiptKey) (state.comboAddReceipts ??= {})[receiptKey] = { fingerprint, result: output(order) };
      save();
      return output(order);
    },

    async addOrderItem(input) {
      const order = orderById(input.orderId);
      const key = input.idempotencyKey && "line:" + input.idempotencyKey;
      // Don't put authorization PINs or a copy of the ticket in localStorage.
      const signature = JSON.stringify([input.orderId, input.productId, input.quantity ?? 1,
        input.notes ?? null, input.unitPriceMinorOverride ?? null]);
      if (key && state.lineAddReceipts?.[key]) {
        if (state.lineAddReceipts[key] !== signature)
          throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(order);
      }
      assertDemoRound(order);
      const product = productById(input.productId);
      if (product.comboDefinition) throw new Error("Los combos deben agregarse con addComboItem.");
      if (!product.active) throw new Error("El producto está inactivo.");
      const quantity = input.quantity ?? 1;
      if (quantity <= 0)
        throw new Error("La cantidad debe ser mayor que cero.");
      const catalogUnit = orderPrice(product, order.type, state);
      const unit = input.unitPriceMinorOverride ?? catalogUnit;
      if (!Number.isInteger(unit) || unit < 0)
        throw new Error("El precio manual no es válido.");
      const priceWasOverridden = unit !== catalogUnit;
      if (priceWasOverridden) requirePin(input.authorizerPin ?? "");
      if (
        order.lifecycleStatus === "CONFIRMED" &&
        state.data.settings.stockEnabled &&
        product.stockMinor != null
      ) {
        const required = quantity * 1000;
        if (product.stockMinor < required)
          throw new Error(`Stock insuficiente para ${product.name}.`);
        product.stockMinor -= required;
      }
      const normalizedNotes = input.notes?.trim() || null;
      const kitchenOptions = snapshotKitchenOptions([product]);
      const existingItem = order.items.find(
        (candidate) =>
          order.paidMinor === 0 &&
          !candidate.comboComponents?.length &&
          candidate.productId === product.id &&
          candidate.kitchenOptions?.[product.id] === kitchenOptions?.[product.id] &&
          candidate.unitPriceMinorSnapshot === unit &&
          candidate.modifiers.length === 0 &&
          candidate.halves.length === 0 &&
          ((candidate.notes == null && normalizedNotes == null) ||
            candidate.notes === normalizedNotes),
      );
      if (existingItem) {
        existingItem.quantity += quantity;
        refreshOrder(order);
      } else {
        const item: OrderItemDto = {
          id: uid("item", state),
          productId: product.id,
          productNameSnapshot: product.name,
          kitchenOptions,
          quantity,
          unitPriceMinorSnapshot: unit,
          discountMinorSnapshot: 0,
          notes: normalizedNotes,
          halves: [],
          modifiers: [],
          lineTotalMinor: unit * quantity,
        };
        order.items.push(item);
        refreshOrder(order);
      }
      registerServiceConsumption(order);
      if (priceWasOverridden) {
        audit(
          state,
          "ORDER",
          order.id,
          "ORDER_ITEM_PRICE_OVERRIDDEN",
          "Precio manual al cargar el producto en la mesa",
          "orders.override_price",
        );
      }
      audit(
        state,
        "ORDER",
        order.id,
        existingItem ? "PRODUCTO_CANTIDAD_INCREMENTADA" : "PRODUCTO_AGREGADO",
      );
      if (key) (state.lineAddReceipts ??= {})[key] = signature;
      save();
      return output(order);
    },

    async updateOrderItemQuantity(input) {
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      const item = order.items.find(
        (candidate) => candidate.id === input.itemId,
      );
      if (!item) throw new Error("No se encontró el producto del pedido.");
      const newQty = input.quantity;
      if (!Number.isInteger(newQty) || newQty <= 0) {
        throw new Error("La cantidad debe ser mayor que cero.");
      }
      const oldQty = item.quantity;
      if (item.comboComponents?.length) {
        const unit = item.unitPriceMinorSnapshot + item.modifiers.reduce((sum, extra) => sum + extra.unitPriceMinorSnapshot, 0);
        assertComboLineAmount(unit, newQty, order.subtotalMinor - item.lineTotalMinor, order.deliveryFeeMinor);
      }
      if (newQty === oldQty) return output(order);
      const delta = newQty - oldQty;

      if (
        order.lifecycleStatus === "CONFIRMED" &&
        state.data.settings.stockEnabled
      ) {
        if (item.comboComponents?.length) {
          const requirements = new Map<string, number>();
          for (const component of item.comboComponents) requirements.set(component.productId, (requirements.get(component.productId) ?? 0) + delta * component.quantity * 1000);
          for (const [productId, amount] of requirements) { const product = productById(productId); if (amount > 0 && product.stockMinor != null && product.stockMinor < amount) throw new Error(`Stock insuficiente para ${product.name}.`); }
          for (const [productId, amount] of requirements) { const product = productById(productId); if (product.stockMinor != null) product.stockMinor -= amount; }
        } else if (item.productId) {
          const product = state.data.products.find(
            (p) => p.id === item.productId,
          );
          if (product && product.stockMinor != null) {
            const required = delta * 1000;
            if (delta > 0 && product.stockMinor < required) {
              throw new Error(`Stock insuficiente para ${product.name}.`);
            }
            product.stockMinor -= required;
          }
        }
      }
      item.quantity = newQty;
      refreshOrder(order);
      if (delta > 0) registerServiceConsumption(order);
      audit(
        state,
        "ORDER_ITEM",
        item.id,
        order.printedAt
          ? "ORDER_EDITED_AFTER_PRINT"
          : "ORDER_ITEM_QUANTITY_UPDATED",
        `Cantidad modificada de ${oldQty} a ${newQty}`,
      );
      save();
      return output(order);
    },

    async updateOrderItemPrice(input) {
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      const item = order.items.find((candidate) => candidate.id === input.itemId);
      if (!item) throw new Error("No se encontró el producto del pedido.");
      assertOrderItemPrice(order, item, input.unitPriceMinor);
      if (input.unitPriceMinor === item.unitPriceMinorSnapshot) return output(order);

      requirePin(input.authorizerPin);
      item.unitPriceMinorSnapshot = input.unitPriceMinor;
      refreshOrder(order);
      audit(
        state,
        "ORDER",
        order.id,
        "ORDER_ITEM_PRICE_OVERRIDDEN",
        order.printedAt
          ? "Precio unitario modificado después de imprimir"
          : "Precio unitario modificado en una línea del pedido",
        "orders.override_price",
      );
      save();
      return output(order);
    },

    async updateOrderItemNotes(input) {
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      const item = order.items.find(
        (candidate) => candidate.id === input.itemId,
      );
      if (!item) throw new Error("No se encontró el producto del pedido.");
      const notes = input.notes?.trim() || null;
      if (notes && notes.length > 500)
        throw new Error("Las observaciones admiten hasta 500 caracteres.");
      const before = item.notes;
      item.notes = notes;
      order.updatedAt = now();
      order.version = (order.version ?? 0) + 1;
      audit(
        state,
        "ORDER_ITEM",
        item.id,
        "ORDER_ITEM_NOTES_UPDATED",
        `Pedido ${order.number}: observaciones ${before ? "actualizadas" : notes ? "agregadas" : "eliminadas"}`,
      );
      save();
      return output(order);
    },

    async addHalfAndHalfItem(input) {
      if (state.data.settings.halfAndHalfEnabled === false)
        throw new Error(
          "La opción mitad y mitad está deshabilitada en Configuración.",
        );
      const order = orderById(input.orderId);
      assertDemoRound(order);
      const first = productById(input.firstProductId);
      const second = productById(input.secondProductId);
      if (first.comboDefinition || second.comboDefinition) throw new Error("Los combos no pueden agregarse como mitad y mitad.");
      const groupFor = (product: ProductDto) => resolveHalfAndHalfGroup(
        state.data.categories.find(({ id }) => id === product.categoryId), product,
      );
      const group = groupFor(first);
      if (!group || !canCombineHalves(
        { ...first, halfAndHalfGroupId: group.id },
        { ...second, halfAndHalfGroupId: groupFor(second)?.id },
      )) throw new Error("Elegí dos variedades distintas que pertenezcan al mismo grupo de mitades.");
      const channel = order.type === "DINE_IN" ? "SALON" : order.type;
      const firstPrice = first.prices.find((price) => price.priceListCode === channel)?.amountMinor;
      const secondPrice = second.prices.find((price) => price.priceListCode === channel)?.amountMinor;
      if (firstPrice == null || secondPrice == null)
        throw new Error("Ambas variedades necesitan un precio para este canal.");
      const unit = calculateHalfAndHalfBase(firstPrice, secondPrice, group.pricingMode ?? state.data.settings.halfAndHalfPricingMode);
      const quantity = input.quantity ?? 1;
      if (!Number.isSafeInteger(quantity) || quantity < 1)
        throw new Error("La cantidad debe ser un entero positivo.");
      if (
        order.lifecycleStatus === "CONFIRMED" &&
        state.data.settings.stockEnabled
      ) {
        const requirements = new Map<string, number>();
        requirements.set(
          first.id,
          (requirements.get(first.id) ?? 0) + quantity * 500,
        );
        requirements.set(
          second.id,
          (requirements.get(second.id) ?? 0) + quantity * 500,
        );
        for (const [productId, required] of requirements) {
          const product = productById(productId);
          if (product.stockMinor != null && product.stockMinor < required)
            throw new Error(`Stock insuficiente para ${product.name}.`);
        }
        for (const [productId, required] of requirements) {
          const product = productById(productId);
          if (product.stockMinor != null) product.stockMinor -= required;
        }
      }
      order.items.push({
        id: uid("item", state),
        productId: null,
        productNameSnapshot: halfAndHalfItemName(group.name, first.name, second.name),
        kitchenOptions: snapshotKitchenOptions([first, second]),
        halfAndHalfGroupNameSnapshot: group.name,
        quantity,
        unitPriceMinorSnapshot: unit,
        discountMinorSnapshot: 0,
        notes: input.notes ?? null,
        halves: [
          {
            productId: first.id,
            nameSnapshot: first.name,
            priceMinorSnapshot: firstPrice,
            position: "FIRST",
          },
          {
            productId: second.id,
            nameSnapshot: second.name,
            priceMinorSnapshot: secondPrice,
            position: "SECOND",
          },
        ],
        modifiers: [],
        lineTotalMinor: unit * quantity,
      });
      refreshOrder(order);
      registerServiceConsumption(order);
      audit(state, "ORDER", order.id, "MITAD_Y_MITAD_AGREGADA");
      save();
      return output(order);
    },

    async removeOrderItem(input) {
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      const removed = order.items.find((item) => item.id === input.itemId);
      if (!removed) throw new Error("No se encontró el producto del pedido.");
      if (
        order.lifecycleStatus === "CONFIRMED" &&
        state.data.settings.stockEnabled
      ) {
        const removedOrder = { ...order, items: [removed] };
        releaseOrderStock(removedOrder);
      }
      order.items = order.items.filter((item) => item.id !== input.itemId);
      refreshOrder(order);
      if (isServiceTrackable(order) && order.items.length === 0) {
        order.servicePendingSince = null;
        order.servedAt = null;
        order.serviceRevision = (order.serviceRevision ?? 0) + 1;
      }
      audit(state, "ORDER", order.id, "PRODUCTO_QUITADO", `${removed.quantity} × ${removed.productNameSnapshot}`);
      save();
      return output(order);
    },

    async addOrderItemModifier(input) {
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      const item = order.items.find(
        (candidate) => candidate.id === input.itemId,
      );
      const modifier = state.data.modifiers.find(
        (candidate) => candidate.id === input.modifierId && candidate.active,
      );
      if (!item || !modifier)
        throw new Error("No se encontró el producto o modificador.");
      item.modifiers.push({
        id: uid("item-modifier", state),
        nameSnapshot: modifier.name,
        unitPriceMinorSnapshot: modifier.priceMinor,
        scope: input.scope,
      });
      refreshOrder(order);
      audit(state, "ORDER", order.id, "MODIFICADOR_AGREGADO");
      save();
      return output(order);
    },

    async removeOrderItemModifier(input) {
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      for (const item of order.items)
        item.modifiers = item.modifiers.filter(
          (modifier) => modifier.id !== input.modifierId,
        );
      refreshOrder(order);
      audit(state, "ORDER", order.id, "MODIFICADOR_QUITADO");
      save();
      return output(order);
    },

    async applyOrderDiscount(input) {
      requirePin(input.authorizerPin);
      if (!input.reason.trim())
        throw new Error("Indicá el motivo del descuento.");
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      order.discountMinor =
        input.mode === "PERCENTAGE"
          ? Math.round((order.subtotalMinor * input.value) / 100)
          : input.value;
      refreshOrder(order);
      refreshTables(state);
      audit(
        state,
        "ORDER",
        order.id,
        "DESCUENTO_APLICADO",
        input.reason,
        "orders.discount",
      );
      save();
      return output(order);
    },

    async applyOrderDeposit(input) {
      requirePin(input.authorizerPin);
      const order = orderById(input.orderId);
      assertOrderAction(order, "EDIT");
      order.depositMinor = Math.max(0, input.depositMinor);
      order.depositNotes = input.notes?.trim() || null;
      refreshOrder(order);
      if (
        order.lifecycleStatus === "CONFIRMED" &&
        order.type === "DELIVERY" &&
        order.totalMinor === 0 &&
        order.depositMinor > 0
      )
        order.deliveryFeeBelongsToDriver ??=
          state.data.settings.deliveryFeeBelongsToDriver ?? true;
      refreshTables(state);
      audit(
        state,
        "ORDER",
        order.id,
        "ORDER_DEPOSIT_APPLIED",
        input.notes ? `Seña: ${input.notes}` : "Seña descontada del pedido",
        "orders.deposit",
      );
      save();
      return output(order);
    },

    async updateOrderStatus(input) {
      const order = orderById(input.orderId);
      assertOrderTransition(order.operationalStatus, input.status);
      if (input.status === "CANCELLED")
        throw new Error(
          "Usá la acción Cancelar pedido para registrar motivo, autorización y devolver el stock.",
        );
      assertOperationalTransition(order, input.status);
      if (
        order.type === "DELIVERY" &&
        ["OUT_FOR_DELIVERY", "DELIVERED"].includes(input.status) &&
        !state.data.users.some(
          (user) =>
            user.id === order.driverUserId &&
            user.active &&
            user.roleCode === "DELIVERY_DRIVER",
        )
      )
        throw new Error(
          "El repartidor no existe, está inactivo o no tiene el rol de repartidor.",
        );
      order.operationalStatus = input.status;
      order.version = (order.version ?? 0) + 1;
      order.updatedAt = now();
      trackDemoRelease(state.diningVisits, order.id, !["CANCELLED","DELIVERED"].includes(input.status), now());
      if (
        input.status === "DELIVERED" &&
        order.type === "DELIVERY" &&
        order.paymentStatus === "PAID" &&
        order.driverUserId &&
        state.data.settings.deliverySettlementEnabled &&
        ((order.deliveryFeeBelongsToDriver ?? true) ||
          order.collectedByDriver ||
          (order.driverRemunerationMinor ?? 0) > 0) &&
        !state.data.deliveryLedger.some((row) => row.orderId === order.id)
      ) {
        const remunerationMinor = order.driverRemunerationMinor ??
          ((order.deliveryFeeBelongsToDriver ?? true) ? order.deliveryFeeMinor : 0);
        const restaurantAmount = Math.max(
          0,
          order.totalMinor - order.deliveryFeeMinor,
        );
        const balance = (order.collectedByDriver ? order.totalMinor : 0) - remunerationMinor;
        const amountDue = Math.abs(balance);
        if (amountDue > 0)
          state.data.deliveryLedger.unshift({
            id: uid("ledger", state),
            orderId: order.id,
            orderNumber: order.number,
            cashSessionId:
              order.cashSessionPaidId ?? order.cashSessionCreatedId,
            businessDate: state.data.cashSession?.businessDate ?? today(),
            driverUserId: order.driverUserId,
            driverName: order.driverName ?? "Repartidor",
            restaurantAmountMinor: restaurantAmount,
            deliveryFeeMinor: order.deliveryFeeMinor,
            direction: balance > 0
              ? "DRIVER_OWES_BUSINESS"
              : "BUSINESS_OWES_DRIVER",
            amountDueMinor: amountDue,
            settledAmountMinor: 0,
            status: "PENDING",
            createdAt: now(),
            settledAt: null,
          });
      }
      audit(state, "ORDER", order.id, "ESTADO_ACTUALIZADO");
      save();
      return output(order);
    },

    async assignDeliveryDriver(input) {
      const order = orderById(input.orderId);
      if (order.type !== "DELIVERY")
        throw new Error("Sólo los envíos admiten repartidor.");
      if (["DELIVERED", "CANCELLED"].includes(order.operationalStatus))
        throw new Error(
          "No se puede cambiar el repartidor de un pedido finalizado.",
        );
      if (!input.driverUserId && order.operationalStatus === "OUT_FOR_DELIVERY")
        throw new Error(
          "Un pedido en reparto debe conservar un repartidor asignado.",
        );
      if (input.driverUserId) {
        const driver = state.data.users.find(
          (user) =>
            user.id === input.driverUserId &&
            user.active &&
            user.roleCode === "DELIVERY_DRIVER",
        );
        if (!driver)
          throw new Error("El repartidor no existe o está inactivo.");
      }
      if (input.driverRemunerationMinor !== undefined && input.driverRemunerationMinor !== null &&
          (!Number.isSafeInteger(input.driverRemunerationMinor) || input.driverRemunerationMinor < 0))
        throw new Error("La remuneración del repartidor no es válida.");
      const ledger = state.data.deliveryLedger.find(
        (row) => row.orderId === order.id,
      );
      if (
        ledger?.status === "SETTLED" &&
        ledger.driverUserId !== input.driverUserId
      )
        throw new Error(
          "Revertí la liquidación del repartidor antes de reasignar este pedido.",
        );
      if (input.driverRemunerationMinor !== undefined && input.driverRemunerationMinor !== (order.driverRemunerationMinor ?? null) && (order.payments.length || order.depositMinor || order.paymentStatus === "PAID")) throw new Error("La remuneración sólo se puede cambiar antes del primer cobro.");
      const previousDriverName = order.driverName;
      const previousDriverUserId = order.driverUserId;
      order.driverUserId = input.driverUserId;
      order.driverName = input.driverUserId
        ? (state.data.users.find((user) => user.id === input.driverUserId)
            ?.fullName ?? null)
        : null;
      if (input.driverRemunerationMinor !== undefined)
        order.driverRemunerationMinor = input.driverRemunerationMinor;
      if (ledger?.status === "PENDING") {
        ledger.driverUserId = order.driverUserId ?? ledger.driverUserId;
        ledger.driverName = order.driverName ?? ledger.driverName;
      }
      order.updatedAt = now();
      order.version = (order.version ?? 0) + 1;
      audit(
        state,
        "ORDER",
        order.id,
        input.driverUserId ? "REPARTIDOR_ASIGNADO" : "REPARTIDOR_DESASIGNADO",
        previousDriverUserId && previousDriverUserId !== order.driverUserId
          ? `${previousDriverName ?? "No registrado"} → ${order.driverName ?? "Sin asignar"}`
          : null,
      );
      save();
      return output(order);
    },

    async reopenOrder(input) {
      const beforeState = clone(state);
      try {
        const receiptKey = input.idempotencyKey?.trim() || null;
        const fingerprint = JSON.stringify({ ...input, authorizerPin: undefined, idempotencyKey: undefined });
        const order = orderById(input.orderId);
        const cash = state.data.cashSession;
        requirePin(input.authorizerPin);
        if (!cash || cash.status !== "OPEN") throw new Error("Abrí una caja antes de reabrir el pedido.");
        if (input.cashSessionId && input.cashSessionId !== cash.id) throw new Error("La caja activa cambió. Actualizá e intentá nuevamente.");
        if (order.cashSessionCreatedId !== cash.id) throw new Error("El pedido no pertenece a la caja activa.");
        if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0)
          throw new Error("La versión del pedido no es válida.");
        const prior = receiptKey ? state.orderReopenReceipts?.[receiptKey] : undefined;
        if (prior) {
          if (prior.fingerprint !== fingerprint)
            throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
          return output(prior.result);
        }
        const reason = input.reason.trim();
        if (!reason || reason.length > 500) throw new Error("El motivo debe tener entre 1 y 500 caracteres.");
        if (!state.data.currentUser.permissions.includes("orders.edit") && !state.data.currentUser.permissions.includes("*"))
          throw new Error("No tenés permiso para editar pedidos.");
        if (!Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 || input.expectedVersion !== (order.version ?? 0))
          throw new Error("El pedido cambió. Actualizá la pantalla e intentá nuevamente.");
        if (!["DINE_IN", "TAKEAWAY"].includes(order.type) || order.lifecycleStatus !== "CONFIRMED")
          throw new Error("Solo se pueden reabrir pedidos confirmados de salón o para retirar.");
        const alreadyReopened = order.reopenedInCashSessionId === cash.id;
        if (order.operationalStatus === "CANCELLED" || (order.operationalStatus !== "DELIVERED" && (!alreadyReopened || !input.undoPayment)))
          throw new Error("El pedido no es elegible para reabrirse en esta caja.");
        if (order.tableId) {
          const table = state.data.tables.find((candidate) => candidate.id === order.tableId && candidate.active);
          if (!table) throw new Error("La mesa del pedido ya no existe o está inactiva.");
          const occupied = state.data.orders.some((candidate) => candidate.id !== order.id && candidate.tableId === order.tableId && !["DELIVERED", "CANCELLED"].includes(candidate.operationalStatus));
          if (occupied || (table.currentOrderId && table.currentOrderId !== order.id))
            throw new Error("La mesa ya está ocupada por otro pedido.");
        }
        if (input.undoPayment) {
          if ((order.depositMinor ?? 0) > 0 || (order.changeAmountMinor ?? 0) > 0 || order.payments.some((payment) => payment.refundedMinor > 0 || payment.status === "PARTIALLY_REFUNDED" || payment.status === "REFUNDED") || state.movements.some((movement) => movement.orderId === order.id && /^Vuelto cobro pedido #/.test(movement.reason ?? "")))
            throw new Error("No se puede deshacer el cobro de un pedido con seña o vuelto.");
          const paymentSessions = resolvePaymentSessionAssignments(state);
          const active = order.payments.filter((payment) => payment.status === "ACTIVE" && payment.amountMinor - payment.refundedMinor > 0);
          if (!active.length || active.some((payment) => payment.refundedMinor > 0 || paymentSessions.get(payment.id) !== cash.id))
            throw new Error("Solo se pueden deshacer cobros simples positivos de esta caja, sin devoluciones previas.");
          const accountMinor = accountPaymentMinor(order);
          if (accountMinor > 0) assertAccountReversal(customerAccountCharge(order), accountMinor);
          const usedMovementIds = new Set<string>();
          const originals = active.map((payment) => {
            const movement = state.movements.find((candidate) => candidate.type === "SALE" && candidate.orderId === order.id && candidate.sessionId === cash.id && candidate.paymentMethodCode === payment.methodCode && candidate.amountMinor === payment.amountMinor && !usedMovementIds.has(candidate.id) && !state.movements.some((voided) => voided.type === "SALE_VOID" && voided.referenceId === candidate.id));
            if (movement) usedMovementIds.add(movement.id);
            return movement;
          });
          if (originals.some((movement) => !movement || !movement.amountMinor || movement.amountMinor < 0 || movement.receivedMinor != null && movement.receivedMinor !== movement.amountMinor))
            throw new Error("No se encontraron cobros simples y verificables de esta caja para deshacer.");
          const total = active.reduce((sum, payment) => sum + payment.amountMinor, 0);
          const cashVoid = originals.reduce((sum, movement) => sum + (movement?.affectsCash ? movement.amountMinor : 0), 0);
          if (total !== order.paidMinor) throw new Error("El saldo activo de pagos no coincide con el total cobrado del pedido.");
          order.payments = order.payments.filter((payment) => !active.some((candidate) => candidate.id === payment.id));
          for (const movement of originals) {
            if (!movement) continue;
            state.movements.push({ id: uid("movement", state), sessionId: cash.id, type: "SALE_VOID", amountMinor: movement.amountMinor, affectsCash: movement.affectsCash, paymentMethodCode: movement.paymentMethodCode, orderId: order.id, referenceId: movement.id, userId: state.data.currentUser.id, reason: `Anulación contable de cobro: ${input.reason.trim()}`, createdAt: now() });
            if (movement.affectsCash) cash.expectedAmountMinor -= movement.amountMinor;
          }
          cash.cashSalesMinor = (cash.cashSalesMinor ?? 0) - cashVoid;
          (state.orderReopenEvents ??= []).push({ id: uid("reopen", state), orderId: order.id, sessionId: cash.id, paymentIds: active.map((payment) => payment.id), amountMinor: total, reason: input.reason.trim(), createdAt: now() });
          refreshOrder(order);
          order.cashSessionPaidId = null;
          order.collectedByDriver = false;
        }
        if (order.operationalStatus === "DELIVERED") order.operationalStatus = "IN_PREPARATION";
        trackDemoRelease(state.diningVisits, order.id, true, now());
        order.reopenedInCashSessionId = cash.id;
        order.version = (order.version ?? 0) + 1;
        order.updatedAt = now();
        refreshTables(state);
        audit(state, "ORDER", order.id, "ORDER_REOPENED", input.reason.trim(), "orders.edit");
        const entry = state.audit[0];
        if (entry?.entityId === order.id && entry.action === "ORDER_REOPENED") { entry.beforeJson = JSON.stringify(beforeState.data.orders.find((candidate) => candidate.id === order.id)); entry.afterJson = JSON.stringify(order); }
        const result = output(order);
        if (receiptKey) (state.orderReopenReceipts ??= {})[receiptKey] = { fingerprint, result };
        save();
        return result;
      } catch (error) { restore(beforeState); throw error; }
    },

    async payOrder(input) {
      const splitKey = input.split ? input.idempotencyKey?.trim() : undefined;
      const splitFingerprint = splitKey ? JSON.stringify({ ...input, idempotencyKey: undefined }) : "";
      if (input.split && !splitKey) throw new Error("El cobro por partes requiere una clave de idempotencia.");
      if (splitKey && state.splitPaymentReceipts?.[splitKey]) {
        const previous = state.splitPaymentReceipts[splitKey]!;
        if (previous.fingerprint !== splitFingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(orderById(previous.orderId));
      }
      const before = clone(state);
      try {
        const order = orderById(input.orderId);
        if (input.expectedOrderVersion !== undefined &&
            (!Number.isSafeInteger(input.expectedOrderVersion) || input.expectedOrderVersion < 0 ||
              (order.version ?? 0) !== input.expectedOrderVersion))
          throw new Error("El pedido cambió. Volvé a abrir el cobro antes de continuar.");
        assertOrderAction(order, "PAY");
        const splitReceipt = input.split ? validateTableSplitPayment(order, input) : undefined;
        if (splitReceipt) {
          const payment = input.payments[0];
          const method = state.data.paymentMethods.find(m => m.code === payment?.methodCode && m.active);
          if (!payment || input.payments.length !== 1 || !method || ["ACCOUNT", "MP_QR"].includes(payment.methodCode) ||
              (payment.receivedMinor ?? payment.amountMinor) !== payment.amountMinor ||
              input.change?.amountMinor || input.collectedByDriver || input.driverUserId)
            throw new Error("El cobro por partes requiere un único medio activo y el importe exacto, sin vuelto.");
        }
        const amountAlreadyPaid = order.paidMinor;
        const driverCollected = input.collectedByDriver === true;
        if (input.driverUserId && (order.type !== "DELIVERY" || !state.data.users.some((user) => user.id === input.driverUserId && user.active && user.roleCode === "DELIVERY_DRIVER")))
          throw new Error("El repartidor no existe o está inactivo.");
        if (input.driverUserId && input.driverUserId !== order.driverUserId)
          await this.assignDeliveryDriver({ orderId: order.id, driverUserId: input.driverUserId });
        if (
          amountAlreadyPaid > 0 &&
          driverCollected !== order.collectedByDriver
        )
          throw new Error(
            "No se pueden mezclar cobros recibidos por el negocio y por el repartidor. Completá con el mismo responsable o devolvé lo ya cobrado antes de cambiarlo.",
          );
        if (driverCollected) {
          if (order.type !== "DELIVERY")
            throw new Error(
              "Sólo un envío puede registrarse como cobrado por el repartidor.",
            );
          if (
            !state.data.users.some(
              (user) =>
                user.id === order.driverUserId &&
                user.active &&
                user.roleCode === "DELIVERY_DRIVER",
            )
          )
            throw new Error(
              "Asigná un repartidor activo antes de registrar un cobro a su cargo.",
            );
          if (
            !input.payments.length ||
            input.payments.some((payment) => payment.methodCode !== "CASH")
          )
            throw new Error(
              "El repartidor sólo puede rendir efectivo; los demás medios se cobran desde el negocio.",
            );
          if (
            (input.change?.amountMinor ?? 0) > 0 &&
            input.change?.methodCode !== "CASH"
          )
            throw new Error(
              "El vuelto de un cobro del repartidor debe ser en efectivo.",
            );
        }
        const accountPayment = input.payments.find(
          (payment) => payment.methodCode === "ACCOUNT",
        );
        if (accountPayment) {
          const customerId = input.customerId ?? order.customerId;
          const customer = state.customers.find(
            (candidate) => candidate.id === customerId && candidate.active,
          );
          if (!customer)
            throw new Error(
              "Seleccioná un cliente activo para usar cuenta corriente.",
            );
          if (order.customerId && order.customerId !== customer.id)
            throw new Error("El pedido ya pertenece a otro cliente.");
          if (input.change?.amountMinor)
            throw new Error(
              "No se puede entregar vuelto de una cuenta corriente.",
            );
          order.customerId = customer.id;
          order.customerNameSnapshot = customer.name;
          order.customerPhoneSnapshot = customer.phone;
        }
        if (
          !input.payments.length &&
          !(order.depositMinor > 0 && order.totalMinor === 0)
        )
          throw new Error("Agregá al menos un medio de pago.");
        const changeAmountMinor = input.change?.amountMinor ?? 0;
        const amount = input.payments.reduce(
          (sum, payment) => sum + payment.amountMinor,
          0,
        );
        const remaining = order.totalMinor - order.paidMinor;
        const netPayment = amount - changeAmountMinor;
        if (input.payments.length && netPayment !== (splitReceipt ? input.payments[0]!.amountMinor : remaining))
          throw new Error(
            "La suma de los pagos menos el vuelto debe coincidir con el saldo pendiente.",
          );
        if (changeAmountMinor > 0 && amount <= remaining) {
          throw new Error(
            "El vuelto sólo corresponde si el pago supera el saldo pendiente.",
          );
        }
        let changeMethod:
          (typeof state.data.paymentMethods)[number] | undefined;
        if (changeAmountMinor > 0) {
          if (!input.change?.methodCode)
            throw new Error("Indicá el medio de pago para el vuelto.");
          changeMethod = state.data.paymentMethods.find(
            (m) => m.code === input.change!.methodCode && m.active,
          );
          if (!changeMethod)
            throw new Error("El medio de pago para vuelto no está disponible.");
        }
        for (const payment of input.payments) {
          if (payment.amountMinor <= 0)
            throw new Error("Los importes deben ser mayores que cero.");
          if (
            payment.methodCode === "CASH" &&
            (payment.receivedMinor ?? payment.amountMinor) < payment.amountMinor
          )
            throw new Error(
              "El efectivo recibido no alcanza para cubrir el importe.",
            );
          const paymentId = uid("payment", state);
          (state.paymentCashSessionById ??= {})[paymentId] = state.data.cashSession?.id ?? null;
          order.payments.push({
            id: paymentId,
            methodCode: payment.methodCode,
            methodName: methodName(state.data, payment.methodCode),
            amountMinor: payment.amountMinor,
            receivedMinor: payment.receivedMinor ?? null,
            reference: payment.reference ?? null,
            createdAt: now(),
            refundedMinor: 0,
            refundableMinor: payment.amountMinor,
            status: "ACTIVE",
            operatorName: state.data.currentUser.fullName,
            ...(splitReceipt ? { split: splitReceipt } : {}),
          });
        }
        order.changeAmountMinor =
          changeAmountMinor > 0 ? changeAmountMinor : null;
        order.changeMethodCode =
          changeAmountMinor > 0 && input.change
            ? input.change.methodCode
            : null;
        order.changeMethodName = changeMethod ? changeMethod.name : null;
        refreshOrder(order);
        order.cashSessionPaidId = state.data.cashSession?.id ?? null;
        order.collectedByDriver = driverCollected;
        // Snapshot fee ownership when the order is first paid, not when drafted.
        order.deliveryFeeBelongsToDriver ??=
          state.data.settings.deliveryFeeBelongsToDriver ?? true;
        const cashAmount = input.payments
          .filter((payment) => payment.methodCode === "CASH")
          .reduce((sum, payment) => sum + payment.amountMinor, 0);
        const availableCash =
          (state.data.cashSession?.expectedAmountMinor ?? 0) +
          (driverCollected ? 0 : cashAmount);
        if (
          changeAmountMinor > 0 &&
          changeMethod?.affectsCash &&
          !driverCollected &&
          changeAmountMinor > availableCash
        ) {
          throw new Error(
            "La caja no tiene efectivo suficiente para entregar este vuelto.",
          );
        }
        if (state.data.cashSession) {
          if (!driverCollected) {
            state.data.cashSession.expectedAmountMinor += cashAmount;
            state.data.cashSession.cashSalesMinor =
              (state.data.cashSession.cashSalesMinor ?? 0) + cashAmount;
          }
          if (changeAmountMinor > 0 && changeMethod) {
            if (changeMethod.affectsCash && !driverCollected) {
              state.data.cashSession.expectedAmountMinor -= changeAmountMinor;
              state.data.cashSession.cashRefundMinor =
                (state.data.cashSession.cashRefundMinor ?? 0) +
                changeAmountMinor;
            }
            state.movements.push({
              id: uid("movement", state),
              sessionId: state.data.cashSession.id,
              type: "REFUND",
              amountMinor: changeAmountMinor,
              affectsCash: driverCollected
                ? false
                : changeMethod.affectsCash,
              paymentMethodCode: changeMethod.code,
              orderId: order.id,
              userId: state.data.currentUser.id,
              reason: `Vuelto cobro pedido #${order.number} (${changeMethod.name})`,
              createdAt: now(),
            });
          }
          for (const payment of input.payments) {
            const method = state.data.paymentMethods.find(
              (m) => m.code === payment.methodCode,
            );
            state.movements.push({
              id: uid("movement", state),
              sessionId: state.data.cashSession.id,
              type: "SALE",
              amountMinor: payment.amountMinor,
              affectsCash: driverCollected
                ? false
                : (method?.affectsCash ?? false),
              paymentMethodCode: payment.methodCode,
              receivedMinor: payment.receivedMinor ?? null, reference: payment.reference ?? null,
              orderId: order.id,
              userId: state.data.currentUser.id,
              reason: null,
              createdAt: now(),
            });
          }
        }
        if (
          order.type === "DELIVERY" &&
          order.driverUserId && order.paymentStatus === "PAID" &&
          state.data.settings.deliverySettlementEnabled &&
          ((order.deliveryFeeBelongsToDriver ?? true) || order.collectedByDriver || (order.driverRemunerationMinor ?? 0) > 0)
        ) {
          const remunerationMinor = order.driverRemunerationMinor ??
            (order.deliveryFeeBelongsToDriver ? order.deliveryFeeMinor : 0);
          const restaurantAmount = Math.max(
            0,
            order.totalMinor - order.deliveryFeeMinor,
          );
          const shouldPayDriverNow =
            input.payDriverNow === true &&
            ((order.deliveryFeeBelongsToDriver ?? true) || (order.driverRemunerationMinor ?? 0) > 0) &&
            !driverCollected &&
            remunerationMinor > 0;
          if (shouldPayDriverNow) {
            if (
              state.data.cashSession &&
              remunerationMinor >
                state.data.cashSession.expectedAmountMinor
            ) {
              throw new Error(
                "La caja no tiene efectivo suficiente para pagar el envío al repartidor.",
              );
            }
            if (state.data.cashSession) {
              state.data.cashSession.expectedAmountMinor -=
                remunerationMinor;
              state.data.cashSession.cashExpenseMinor =
                (state.data.cashSession.cashExpenseMinor ?? 0) +
                remunerationMinor;
              state.movements.push({
                id: uid("movement", state),
                sessionId: state.data.cashSession.id,
                type: "EXPENSE",
                amountMinor: remunerationMinor,
                affectsCash: true,
                paymentMethodCode: "CASH",
                orderId: order.id,
                userId: state.data.currentUser.id,
                reason: `Pago de envío a repartidor: Pedido #${order.number}`,
                createdAt: now(),
              });
            }
            const existingLedger = state.data.deliveryLedger.find(
              (l) => l.orderId === order.id,
            );
            if (existingLedger) {
              existingLedger.status = "SETTLED";
              existingLedger.settledAmountMinor = remunerationMinor;
              existingLedger.settledAt = now();
            } else {
              state.data.deliveryLedger.unshift({
                id: uid("ledger", state),
                orderId: order.id,
                orderNumber: order.number,
                cashSessionId:
                  order.cashSessionPaidId ?? order.cashSessionCreatedId,
                businessDate: state.data.cashSession?.businessDate ?? today(),
                driverUserId: order.driverUserId,
                driverName:
                  state.data.users.find((u) => u.id === order.driverUserId)
                    ?.fullName ?? "Repartidor",
                restaurantAmountMinor: restaurantAmount,
                deliveryFeeMinor: order.deliveryFeeMinor,
                direction: "BUSINESS_OWES_DRIVER",
                amountDueMinor: remunerationMinor,
                settledAmountMinor: remunerationMinor,
                status: "SETTLED",
                createdAt: now(),
                settledAt: now(),
              });
            }
          }
          if (!shouldPayDriverNow && order.operationalStatus === "DELIVERED" && order.paymentStatus === "PAID") {
            const existingLedger = state.data.deliveryLedger.find(
              (ledger) => ledger.orderId === order.id,
            );
            const balance = (driverCollected ? order.totalMinor : 0) - remunerationMinor;
            const amountDue = Math.abs(balance);
            if (existingLedger) {
              existingLedger.direction = balance > 0 ? "DRIVER_OWES_BUSINESS" : "BUSINESS_OWES_DRIVER";
              existingLedger.amountDueMinor = amountDue;
              existingLedger.settledAmountMinor = 0;
              existingLedger.status = "PENDING";
              existingLedger.settledAt = null;
            } else if (amountDue > 0) {
              state.data.deliveryLedger.unshift({
                id: uid("ledger", state),
                orderId: order.id,
                orderNumber: order.number,
                cashSessionId:
                  order.cashSessionPaidId ?? order.cashSessionCreatedId,
                businessDate: state.data.cashSession?.businessDate ?? today(),
                driverUserId: order.driverUserId,
                driverName: order.driverName ?? "Repartidor",
                restaurantAmountMinor: Math.max(
                  0,
                  order.totalMinor - order.deliveryFeeMinor,
                ),
                deliveryFeeMinor: order.deliveryFeeMinor,
                direction: balance > 0 ? "DRIVER_OWES_BUSINESS" : "BUSINESS_OWES_DRIVER",
                amountDueMinor: amountDue,
                settledAmountMinor: 0,
                status: "PENDING",
                createdAt: now(),
                settledAt: null,
              });
            }
          }
        }
        audit(state, "ORDER", order.id, "PEDIDO_COBRADO");
        if (splitKey) (state.splitPaymentReceipts ??= {})[splitKey] = { fingerprint: splitFingerprint, orderId: order.id };
        save();
        return output(order);
      } catch (error) {
        restore(before);
        throw error;
      }
    },

    async refundPayment(input) {
      const before = clone(state);
      try {
        requirePin(input.authorizerPin);
        if (!input.reason.trim())
          throw new Error("Indicá el motivo de la devolución.");
        const order = orderById(input.orderId);
        if (order.operationalStatus === "CANCELLED")
          throw new Error(
            "No se puede devolver un pago de un pedido cancelado.",
          );
        const ledger = state.data.deliveryLedger.find(
          (row) => row.orderId === order.id,
        );
        if (ledger?.status === "SETTLED") {
          if (!input.reverseDeliverySettlement)
            throw new Error(
              "Revertí primero la liquidación del repartidor para poder devolver el pago.",
            );
          await this.reverseDeliverySettlement({
            ledgerId: ledger.id,
            reason: input.reason,
            authorizerPin: input.authorizerPin,
            idempotencyKey: uid("idem", state),
          });
        }
        const payment = order.payments.find(
          (candidate) => candidate.id === input.paymentId,
        );
        if (!payment) throw new Error("No se encontró el pago.");
        if (payment.refundableMinor <= 0)
          throw new Error("El pago ya fue devuelto.");
        const amountMinor = input.amountMinor ?? payment.refundableMinor;
        if (payment.split && amountMinor !== payment.refundableMinor)
          throw new Error("El pago por partes debe anularse por su importe completo.");
        if (
          !Number.isSafeInteger(amountMinor) ||
          amountMinor <= 0 ||
          amountMinor > payment.refundableMinor
        )
          throw new Error("El importe de devolución no es válido.");
        recordRefund(order, payment, amountMinor, input.reason);
        if (ledger) {
          // The refund has no line allocation. Once delivered, the earned driver fee
          // survives food refunds, even when the cash balance crosses through zero.
          const remainingCash = order.payments
            .filter((candidate) => candidate.methodCode === "CASH")
            .reduce(
              (sum, candidate) =>
                sum + candidate.amountMinor - (candidate.refundedMinor ?? 0),
              0,
            );
          const feeEarned = order.driverRemunerationMinor ?? ((order.deliveryFeeBelongsToDriver ?? true) ? order.deliveryFeeMinor : 0);
          const delivered = order.operationalStatus === "DELIVERED";
          const fullyRefunded = order.paidMinor === 0;
          if (!delivered && fullyRefunded) {
            state.data.deliveryLedger = state.data.deliveryLedger.filter(
              (row) => row.id !== ledger.id,
            );
          } else if (order.collectedByDriver) {
            const signedBalance = remainingCash - feeEarned;
            if (signedBalance === 0)
              state.data.deliveryLedger = state.data.deliveryLedger.filter(
                (row) => row.id !== ledger.id,
              );
            else {
              ledger.direction =
                signedBalance > 0
                  ? "DRIVER_OWES_BUSINESS"
                  : "BUSINESS_OWES_DRIVER";
              ledger.amountDueMinor = Math.abs(signedBalance);
              ledger.settledAmountMinor = 0;
              ledger.status = "PENDING";
              ledger.settledAt = null;
            }
          } else {
            const amountDue = delivered
              ? feeEarned
              : Math.min(
                  feeEarned,
                  order.payments.reduce(
                    (sum, candidate) =>
                      sum +
                      candidate.amountMinor -
                      (candidate.refundedMinor ?? 0),
                    0,
                  ),
                );
            if (amountDue <= 0)
              state.data.deliveryLedger = state.data.deliveryLedger.filter(
                (row) => row.id !== ledger.id,
              );
            else {
              ledger.direction = "BUSINESS_OWES_DRIVER";
              ledger.amountDueMinor = amountDue;
              ledger.settledAmountMinor = 0;
              ledger.status = "PENDING";
              ledger.settledAt = null;
            }
          }
        }
        save();
        return output(order);
      } catch (error) {
        restore(before);
        throw error;
      }
    },

    async completeOrder(input) {
      if (input.split) throw new Error("El cobro por partes no completa el pedido.");
      const run = async () => {
        const key = input.idempotencyKey;
        const fingerprint = key ? JSON.stringify(input) : "";
        const receipt = key ? state.completedOrderReceipts?.[key] : undefined;
        if (receipt) {
          if (receipt.fingerprint !== fingerprint)
            throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
          return output(orderById(receipt.orderId));
        }
        const before = clone(state);
        try {
          let order = orderById(input.orderId);
          if (input.expectedOrderVersion !== undefined &&
              (!Number.isSafeInteger(input.expectedOrderVersion) || input.expectedOrderVersion < 0 ||
                (order.version ?? 0) !== input.expectedOrderVersion))
            throw new Error("El pedido cambió. Volvé a abrir el cobro antes de continuar.");
          let paymentInput = { ...input, expectedOrderVersion: undefined };
          if (input.driverUserId && (order.type !== "DELIVERY" || !state.data.users.some((user) => user.id === input.driverUserId && user.active && user.roleCode === "DELIVERY_DRIVER")))
            throw new Error("El repartidor no existe o está inactivo.");
          if (input.driverUserId && input.driverUserId !== order.driverUserId)
            order = await this.assignDeliveryDriver({ orderId: order.id, driverUserId: input.driverUserId });
          if (order.type === "DELIVERY" && order.paymentStatus !== "PAID")
            paymentInput = { ...paymentInput, collectedByDriver: input.collectedByDriver === true };
          if (order.lifecycleStatus === "DRAFT")
            order = await this.confirmOrder({ orderId: order.id });
          if (order.paymentStatus !== "PAID")
            order = await this.payOrder(paymentInput);
          assertOrderAction(order, "DELIVER");
          const delivered = await this.updateOrderStatus({
            orderId: order.id,
            status: input.finalStatus,
          });
          if (key) {
            (state.completedOrderReceipts ??= {})[key] = { fingerprint, orderId: delivered.id };
            save();
          }
          return delivered;
        } catch (error) {
          restore(before);
          throw error;
        }
      };
      const result = completionQueue.then(run);
      completionQueue = result.then(() => {}, () => {});
      return result;
    },

    async cancelOrder(input) {
      requirePin(input.authorizerPin);
      if (!input.reason.trim())
        throw new Error("Indicá el motivo de la cancelación.");
      const order = orderById(input.orderId);
      assertOrderAction(order, "CANCEL");
      const before = clone(state);
      try {
        if (order.paidMinor > 0) {
          requireOwnerPermission("payments.collect");
          if (state.data.deliveryLedger.some(row => row.orderId === order.id && row.status === "SETTLED"))
            throw new Error("Revertí primero la liquidación del repartidor para poder cancelar el pedido.");
          for (const payment of order.payments) {
            if (payment.methodCode === "ACCOUNT" && payment.refundableMinor > 0)
              recordRefund(order, payment, payment.refundableMinor, input.reason);
          }
          state.data.deliveryLedger = state.data.deliveryLedger.filter(row => row.orderId !== order.id);
        }
        releaseOrderStock(order);
        order.operationalStatus = "CANCELLED";
        trackDemoRelease(state.diningVisits, order.id, false, now());
        audit(state, "ORDER", order.id, "PEDIDO_CANCELADO", input.reason, "orders.cancel");
        save();
        return output(order);
      } catch (error) {
        restore(before);
        throw error;
      }
    },

    async changeOrderTable(input) {
      requirePin(input.authorizerPin);
      const order = orderById(input.orderId);
      if (["DELIVERED", "CANCELLED"].includes(order.operationalStatus)) {
        throw new Error("El pedido ya no admite modificaciones.");
      }
      const targetTable = state.data.tables.find(
        (t) => t.id === input.targetTableId && t.active,
      );
      if (!targetTable) {
        throw new Error("La mesa de destino no existe o está inactiva.");
      }
      if (order.tableId === input.targetTableId) {
        throw new Error("El pedido ya se encuentra en esa mesa.");
      }
      const isOccupied = state.data.orders.some(
        (o) =>
          o.id !== order.id &&
          o.tableId === input.targetTableId &&
          !["DELIVERED", "CANCELLED"].includes(o.operationalStatus),
      );
      if (isOccupied) {
        throw new Error("La mesa de destino ya está ocupada.");
      }

      const previousTableNumber = order.tableNumber;
      const justSeated = order.type !== "DINE_IN";
      order.tableId = targetTable.id;
      order.tableNumber = targetTable.number;
      order.type = "DINE_IN";
      order.updatedAt = new Date().toISOString();
      if (justSeated && state.data.cashSession)
        beginDemoDining(state.diningVisits ??= {}, order, state.data.cashSession.businessDate, order.updatedAt);

      refreshTables(state);
      audit(
        state,
        "ORDER",
        order.id,
        "ORDER_TABLE_CHANGED",
        `Cambio de mesa de ${previousTableNumber ?? "s/n"} a ${targetTable.number}. ${input.reason ?? ""}`.trim(),
        "orders.edit",
      );
      save();
      return output(order);
    },

    async printOrder(input) {
      const order = orderById(input.orderId);
      const splitPayment = input.paymentId ? order.payments.find(payment => payment.id === input.paymentId) : undefined;
      if (input.paymentId !== undefined && (input.kind !== "CUSTOMER_BILL" || !splitPayment?.split || !splitPayment.refundableMinor))
        throw new Error("No se encontró el pago por partes para imprimir.");
      assertOrderAction(
        order,
        input.kind === "KITCHEN_ORDER" ? "PRINT_KITCHEN" : "PRINT_BILL",
      );
      const kitchenScope = input.kitchenScope ?? "FULL";
      if (input.kind !== "KITCHEN_ORDER" && kitchenScope !== "FULL")
        throw new Error("La impresión parcial sólo está disponible para comandas de cocina.");
      if (input.kind === "KITCHEN_ORDER" && state.data.printJobs.some(job =>
        job.orderId === order.id && job.status === "FAILED" &&
        state.printSnapshots?.[job.id]?.ticket.kitchenPrintScope === "CHANGES",
      )) throw new Error("Hay una modificación pendiente. Reintentala antes de imprimir otra comanda.");
      const kitchen = input.kind === "KITCHEN_ORDER"
        ? captureKitchenPrint(order, kitchenScope, kitchenScope === "FULL" && order.kitchenChanges !== undefined)
        : null;
      const job = {
        id: uid("print", state),
        orderId: order.id,
        orderNumber: order.number,
        kind: input.kind,
        ...(splitPayment ? { paymentId: splitPayment.id } : {}),
        status: "PRINTED" as const,
        printerName:
          (input.kind === "KITCHEN_ORDER"
            ? state.data.settings.printing.kitchen.deviceName
            : state.data.settings.printing.bill.deviceName) || null,
        copies:
          input.kind === "KITCHEN_ORDER"
            ? state.data.settings.printing.kitchen.copies
            : state.data.settings.printing.bill.copies,
        attempts: 1,
        lastError: null,
        createdAt: now(),
        printedAt: now(),
      };
      (state.printSnapshots ??= {})[job.id] = output({
        ticket: kitchen?.order ?? { ...order, kitchenChanges: undefined, ...(splitPayment ? { receiptPaymentId: splitPayment.id } : {}) },
        kitchenQuantities: kitchen?.quantities ?? {},
        baseline: kitchen?.baseline,
      });
      state.data.printJobs.unshift(job);
      if (!splitPayment) {
        order.printCount += 1;
        order.printAttemptCount = (order.printAttemptCount ?? 0) + 1;
        order.printedAt ??= job.printedAt;
      }
      audit(state, "PRINT_JOB", job.id, "IMPRESION_SIMULADA");
      save();
      return { jobId: job.id, status: job.status };
    },

    async retryPrint(input) {
      const job = state.data.printJobs.find(
        (candidate) => candidate.id === input.jobId,
      );
      if (!job) throw new Error("No se encontró el trabajo de impresión.");
      if (!["FAILED", "QUEUED"].includes(job.status))
        throw new Error(
          "Sólo se puede reintentar una impresión fallida o pendiente.",
        );
      const order = orderById(job.orderId);
      if (!state.printSnapshots?.[job.id]) {
        const kitchen = job.kind === "KITCHEN_ORDER" ? captureKitchenPrint(order, "FULL") : null;
        (state.printSnapshots ??= {})[job.id] = output({
          ticket: kitchen?.order ?? { ...order, ...(job.paymentId ? { receiptPaymentId: job.paymentId } : {}) },
          kitchenQuantities: kitchen?.quantities ?? {},
          baseline: kitchen?.baseline,
        });
      }
      job.status = "PRINTED";
      job.attempts += 1;
      job.lastError = null;
      job.printedAt = now();
      if (!job.paymentId) {
        order.printCount += 1;
        order.printAttemptCount = (order.printAttemptCount ?? 0) + 1;
        order.printedAt ??= job.printedAt;
      }
      audit(state, "PRINT_JOB", job.id, "REIMPRESION_SIMULADA");
      save();
      return { jobId: job.id, status: job.status };
    },

    async getCashReportPaper() {
      return null;
    },

    async printCashSessionReport(input) {
      const report = sessionReport(state, input.filters);
      return {
        printed: true,
        message: `Informe de caja ${report.session.number} enviado a la impresora demo.`,
      };
    },

    async searchCustomers(query) {
      return output(matchingCustomers(query).slice(0, query.trim() ? 50 : 200));
    },

    async searchCustomersPage(input) {
      const pageSize = Number.isFinite(input.pageSize)
        ? Math.min(100, Math.max(1, Math.trunc(input.pageSize)))
        : 24;
      const matches = matchingCustomers(input.query, input.status ?? "ACTIVE");
      const total = matches.length;
      const pageCount = total ? Math.ceil(total / pageSize) : 0;
      const requestedPage = Number.isFinite(input.page)
        ? Math.max(1, Math.trunc(input.page))
        : 1;
      const page = pageCount ? Math.min(requestedPage, pageCount) : 1;
      return output({
        items: sortTableRows(matches, input.sort, {
          name: row => row.name,
          address: row => row.addresses[0]?.address ?? "",
          activity: row => row.orderCount ?? 0,
          paid: row => row.totalPaidMinor ?? 0,
          debt: row => row.outstandingMinor ?? 0,
        }).slice((page - 1) * pageSize, page * pageSize),
        total,
        page,
        pageSize,
        pageCount,
      });
    },

    async createCustomer(input) {
      validateCustomerInput(input);
      const duplicate = state.customers.find(
        (customer) =>
          normalizePhone(customer.phone) === normalizePhone(input.phone) &&
          customer.name.trim().toLocaleLowerCase("es-AR") ===
            input.name.trim().toLocaleLowerCase("es-AR"),
      );
      if (duplicate)
        throw new Error(
          `Ya existe una ficha de ${duplicate.name} con ese teléfono. Abrila en lugar de crear un duplicado exacto.`,
        );
      const addresses = input.addresses?.length
        ? input.addresses
        : input.address?.trim()
          ? [{ label: "Principal", address: input.address }]
          : [];
      const customer: CustomerDto = {
        id: uid("customer", state),
        name: input.name.trim(),
        phone: input.phone.trim(),
        notes: input.notes?.trim() || null,
        preferences: input.preferences?.trim() || null,
        tags: [...new Set((input.tags ?? []).map((tag) => tag.trim()))].filter(
          Boolean,
        ),
        preferredPaymentMethodCode:
          input.preferredPaymentMethodCode?.trim() || null,
        active: true,
        mergedIntoCustomerId: null,
        updatedAt: now(),
        outstandingMinor: 0,
        orderCount: 0,
        totalPaidMinor: 0,
        totalSpentMinor: 0,
        lastOrderAt: null,
        pendingCount: 0,
        addresses: addresses
          .filter((address) => address.address.trim())
          .map((address) => ({
            id: uid("address", state),
            label: address.label.trim() || "Dirección",
            address: address.address.trim(),
            notes: address.notes?.trim() || null,
            deliveryFeeMinor: address.deliveryFeeMinor ?? 0,
          })),
      };
      state.customers.unshift(customer);
      audit(state, "CUSTOMER", customer.id, "CUSTOMER_CREATED");
      save();
      return output(customer);
    },

    async updateCustomer(input) {
      // Otra pestaña puede haber persistido una versión más nueva. Recargar antes
      // de comparar evita que dos formularios pisen silenciosamente la ficha.
      state = loadState(storage);
      const customer = state.customers.find(
        (candidate) => candidate.id === input.customerId,
      );
      if (!customer) throw new Error("El cliente no existe.");
      validateCustomerInput(input);
      if (input.expectedUpdatedAt !== customer.updatedAt)
        throw new Error(
          "El cliente fue modificado en otra ventana. Recargá la ficha antes de guardar para no pisar cambios.",
        );
      const duplicate = state.customers.find(
        (candidate) =>
          candidate.id !== customer.id &&
          normalizePhone(candidate.phone) === normalizePhone(input.phone) &&
          candidate.name.trim().toLocaleLowerCase("es-AR") ===
            input.name.trim().toLocaleLowerCase("es-AR"),
      );
      if (duplicate)
        throw new Error(
          `Ya existe otra ficha de ${duplicate.name} con ese teléfono. Revisá o fusioná el duplicado exacto antes de guardar.`,
        );
      customer.name = input.name.trim();
      customer.phone = input.phone.trim();
      customer.notes = input.notes?.trim() || null;
      customer.preferences = input.preferences?.trim() || null;
      customer.tags = [
        ...new Set((input.tags ?? []).map((tag) => tag.trim())),
      ].filter(Boolean);
      customer.preferredPaymentMethodCode =
        input.preferredPaymentMethodCode?.trim() || null;
      const previousTimestamp = Date.parse(customer.updatedAt ?? "");
      customer.updatedAt = new Date(
        Math.max(
          Date.now(),
          Number.isFinite(previousTimestamp)
            ? previousTimestamp + 1
            : Date.now(),
        ),
      ).toISOString();
      const existingAddressIds = new Set(
        customer.addresses.map((address) => address.id),
      );
      if (
        input.addresses.some(
          (address) => address.id && !existingAddressIds.has(address.id),
        )
      )
        throw new Error(
          "Una dirección cambió desde que abriste la ficha. Recargá el cliente antes de guardar.",
        );
      customer.addresses = input.addresses
        .filter((address) => address.address.trim())
        .map((address) => ({
          id:
            address.id && existingAddressIds.has(address.id)
              ? address.id
              : uid("address", state),
          label: address.label.trim() || "Dirección",
          address: address.address.trim(),
          notes: address.notes?.trim() || null,
          deliveryFeeMinor: address.deliveryFeeMinor ?? 0,
        }));
      audit(state, "CUSTOMER", customer.id, "CUSTOMER_UPDATED");
      save();
      return output(customer);
    },

    async getCustomerProfile(input) {
      const customer = state.customers.find(
        (candidate) => candidate.id === input.customerId,
      );
      if (!customer) throw new Error("El cliente no existe.");
      const allOrders = state.data.orders
        .filter((order) => order.customerId === customer.id)
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
      const historyOrders = sortTableRows(allOrders, input.sort, {
        number: row => row.number,
        date: row => row.createdAt,
        channel: row => typeLabels[row.type],
        status: row => row.lifecycleStatus === "DRAFT" ? "Borrador" : statusLabels[row.operationalStatus],
        payment: row => paymentStatusLabels[row.paymentStatus],
        total: row => row.totalMinor,
      });
      const metricOrders = allOrders
        .filter(
          (order) =>
            order.lifecycleStatus === "CONFIRMED" &&
            order.operationalStatus !== "CANCELLED",
        )
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
      const accountCharges = customerAccountCharges(metricOrders);
      const totalSpentMinor = metricOrders.reduce(
        (total, order) => total + order.totalMinor,
        0,
      );
      const gaps = metricOrders
        .slice(1)
        .map((order, index) =>
          Math.max(
            0,
            Date.parse(order.createdAt) -
              Date.parse(metricOrders[index]!.createdAt),
          ),
        );
      const productTotals = new Map<
        string,
        {
          productId: string | null;
          name: string;
          quantity: number;
          totalMinor: number;
        }
      >();
      for (const order of metricOrders)
        for (const item of order.items) {
          const key = item.productId ?? item.productNameSnapshot;
          const current = productTotals.get(key) ?? {
            productId: item.productId,
            name: item.productNameSnapshot,
            quantity: 0,
            totalMinor: 0,
          };
          current.quantity += item.quantity;
          current.totalMinor += item.lineTotalMinor;
          productTotals.set(key, current);
        }
      const addressTotals = new Map<
        string,
        { address: string; orderCount: number; lastUsedAt: string }
      >();
      for (const order of metricOrders) {
        const address = order.deliveryAddressSnapshot?.trim();
        if (!address) continue;
        const key = address.toLocaleLowerCase("es-AR");
        const current = addressTotals.get(key) ?? {
          address,
          orderCount: 0,
          lastUsedAt: order.createdAt,
        };
        current.orderCount += 1;
        if (order.createdAt > current.lastUsedAt)
          current.lastUsedAt = order.createdAt;
        addressTotals.set(key, current);
      }
      const paymentUses = new Map<
        string,
        { code: string; name: string; uses: number; amountMinor: number }
      >();
      for (const order of allOrders)
        for (const payment of order.payments) {
          const current = paymentUses.get(payment.methodCode) ?? {
            code: payment.methodCode,
            name: payment.methodName,
            uses: 0,
            amountMinor: 0,
          };
          current.uses += 1;
          current.amountMinor += payment.amountMinor - payment.refundedMinor;
          paymentUses.set(payment.methodCode, current);
        }
      const usualPayment = [...paymentUses.values()].sort(
        (left, right) =>
          right.uses - left.uses || right.amountMinor - left.amountMinor,
      )[0];
      const pageSize = Math.min(50, Math.max(1, Math.trunc(input.pageSize)));
      const pageCount = allOrders.length
        ? Math.ceil(allOrders.length / pageSize)
        : 0;
      const page = pageCount
        ? Math.min(Math.max(1, Math.trunc(input.page)), pageCount)
        : 1;
      return output({
        customer: {
          ...customer,
          outstandingMinor: accountCharges.reduce(
            (sum, charge) => sum + charge.outstandingMinor,
            0,
          ),
          orderCount: metricOrders.length,
          totalSpentMinor,
          totalPaidMinor: metricOrders.reduce(
            (sum, order) => sum + order.paidMinor,
            0,
          ),
          lastOrderAt: metricOrders.length
            ? metricOrders[metricOrders.length - 1]!.createdAt
            : null,
          pendingCount: metricOrders.filter(
            (order) =>
              !["DELIVERED", "CANCELLED"].includes(order.operationalStatus),
          ).length,
        },
        accountCharges,
        accountReceipts: (state.accountReceipts ?? [])
          .filter((receipt) => receipt.customerId === customer.id)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        metrics: {
          orderCount: metricOrders.length,
          totalSpentMinor,
          averageTicketMinor: metricOrders.length
            ? Math.round(totalSpentMinor / metricOrders.length)
            : 0,
          outstandingMinor: accountCharges.reduce(
            (sum, charge) => sum + charge.outstandingMinor,
            0,
          ),
          frequencyDays: gaps.length
            ? Math.round(
                (gaps.reduce((total, gap) => total + gap, 0) /
                  gaps.length /
                  86_400_000) *
                  10,
              ) / 10
            : null,
          lastOrderAt: metricOrders.at(-1)?.createdAt ?? null,
          usualPaymentMethodCode: usualPayment?.code ?? null,
          usualPaymentMethodName: usualPayment?.name ?? null,
        },
        topProducts: [...productTotals.values()]
          .sort(
            (left, right) =>
              right.quantity - left.quantity ||
              right.totalMinor - left.totalMinor,
          )
          .slice(0, 8),
        topAddresses: [...addressTotals.values()]
          .sort(
            (left, right) =>
              right.orderCount - left.orderCount ||
              right.lastUsedAt.localeCompare(left.lastUsedAt),
          )
          .slice(0, 8)
          .map((address) => ({
            ...address,
            addressId:
              customer.addresses.find(
                (saved) =>
                  saved.address.trim().toLocaleLowerCase("es-AR") ===
                  address.address.trim().toLocaleLowerCase("es-AR"),
              )?.id ?? null,
          })),
        history: {
          items: historyOrders.slice((page - 1) * pageSize, page * pageSize),
          total: allOrders.length,
          page,
          pageSize,
          pageCount,
        },
      });
    },

    async settleCustomerAccount(input) {
      if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
        throw new Error("Ingresá un importe mayor que cero.");
      if (!state.data.cashSession)
        throw new Error("Abrí una caja antes de registrar el cobro.");
      const method = state.data.paymentMethods.find(
        (candidate) =>
          candidate.code === input.methodCode &&
          candidate.active &&
          candidate.code !== "ACCOUNT",
      );
      if (!method) throw new Error("Seleccioná un medio de pago válido.");
      const profile = await this.getCustomerProfile({
        customerId: input.customerId,
        page: 1,
        pageSize: 10,
      });
      const charges = profile.accountCharges.filter(
        (charge) =>
          charge.outstandingMinor > 0 &&
          (!input.orderIds || input.orderIds.includes(charge.orderId)),
      );
      if (
        input.orderIds &&
        (new Set(input.orderIds).size !== input.orderIds.length ||
          charges.length !== input.orderIds.length)
      )
        throw new Error("Seleccioná pedidos con deuda vigente.");
      if (
        input.amountMinor >
        charges.reduce((sum, charge) => sum + charge.outstandingMinor, 0)
      )
        throw new Error("El importe supera la deuda seleccionada.");
      let remaining = input.amountMinor;
      const allocations: Array<{
        orderId: string;
        orderNumber: number;
        amountMinor: number;
      }> = [];
      for (const charge of charges) {
        if (!remaining) break;
        const amountMinor = Math.min(remaining, charge.outstandingMinor);
        allocations.push({
          orderId: charge.orderId,
          orderNumber: charge.orderNumber,
          amountMinor,
        });
        remaining -= amountMinor;
      }
      const id = uid("account-receipt", state);
      const movementId = uid("movement", state);
      (state.accountReceipts ??= []).push({
        id,
        customerId: input.customerId,
        movementId,
        createdAt: now(),
        amountMinor: input.amountMinor,
        methodCode: method.code,
        methodName: method.name,
        reference: input.reference?.trim() || null,
        allocations,
      });
      state.movements.push({
        id: movementId,
        sessionId: state.data.cashSession.id,
        type: "INCOME",
        amountMinor: input.amountMinor,
        affectsCash: method.affectsCash,
        paymentMethodCode: method.code,
        orderId: null,
        userId: state.data.currentUser.id,
        reason: `Cobro cuenta corriente · recibo ${id}`,
        createdAt: now(),
      });
      if (method.affectsCash) {
        state.data.cashSession.expectedAmountMinor += input.amountMinor;
        state.data.cashSession.cashIncomeMinor =
          (state.data.cashSession.cashIncomeMinor ?? 0) + input.amountMinor;
      }
      audit(
        state,
        "CUSTOMER",
        input.customerId,
        "CUSTOMER_ACCOUNT_SETTLED",
        `Recibo ${id}`,
      );
      save();
      return this.getCustomerProfile({
        customerId: input.customerId,
        page: 1,
        pageSize: 10,
      });
    },

    async adjustCustomerAccount(input: AdjustCustomerAccountInput) {
      state = loadState(storage);
      const key = input.idempotencyKey?.trim();
      const fingerprint = JSON.stringify({ ...input, idempotencyKey: undefined, authorizerPin: undefined });
      const profileInput = { customerId: input.customerId, page: 1, pageSize: 10 };
      const prior = key && state.customerAccountAdjustmentReceipts?.[key];
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return this.getCustomerProfile(profileInput);
      }
      const customer = state.customers.find((candidate) => candidate.id === input.customerId);
      if (!customer?.active) throw new Error("No se encontró un cliente activo.");
      requirePin(input.authorizerPin);
      const orders = state.data.orders.filter((order) => order.customerId === customer.id &&
        order.lifecycleStatus === "CONFIRMED" && order.operationalStatus !== "CANCELLED");
      const { reason, adjustments } = resolveCustomerAccountAdjustments(input, customerAccountCharges(orders));
      const before = clone(state);
      try {
        const amounts = state.customerAccountAdjustments ??= {};
        for (const adjustment of adjustments)
          amounts[adjustment.orderId] = adjustment.adjustmentMinor;
        audit(state, "CUSTOMER", customer.id, "CUSTOMER_ACCOUNT_ADJUSTED", reason, "customers.manage");
        const entry = state.audit[0];
        if (entry?.action === "CUSTOMER_ACCOUNT_ADJUSTED") {
          entry.beforeJson = JSON.stringify(adjustments.map(({ orderId, beforeMinor }) => ({ orderId, outstandingMinor: beforeMinor })));
          entry.afterJson = JSON.stringify(adjustments.map(({ orderId, afterMinor }) => ({ orderId, outstandingMinor: afterMinor })));
        }
        if (key)
          (state.customerAccountAdjustmentReceipts ??= {})[key] = { fingerprint };
        save();
      } catch (error) {
        restore(before);
        throw error;
      }
      return this.getCustomerProfile(profileInput);
    },

    async setCustomerActive(input) {
      requirePin(input.authorizerPin);
      const reason = input.reason.trim();
      if (reason.length < 4)
        throw new Error("Explicá el motivo con al menos 4 caracteres.");
      const customer = state.customers.find(
        (candidate) => candidate.id === input.customerId,
      );
      if (!input.active) {
        const profile = await this.getCustomerProfile({
          customerId: input.customerId,
          page: 1,
          pageSize: 10,
        });
        if (profile.metrics.outstandingMinor > 0)
          throw new Error(
            "El cliente tiene deuda de cuenta corriente. Resolvé el saldo antes de archivar la ficha.",
          );
      }
      if (!customer) throw new Error("El cliente no existe.");
      if (input.active && customer.mergedIntoCustomerId)
        throw new Error(
          "Una ficha fusionada no se puede reactivar; abrí la ficha receptora.",
        );
      if (
        !input.active &&
        state.data.orders.some(
          (order) =>
            order.customerId === customer.id &&
            (order.lifecycleStatus === "DRAFT" ||
              !["DELIVERED", "CANCELLED"].includes(order.operationalStatus)),
        )
      )
        throw new Error(
          "El cliente tiene pedidos pendientes. Cerrarlos antes de archivar.",
        );
      customer.active = input.active;
      customer.updatedAt = now();
      audit(
        state,
        "CUSTOMER",
        customer.id,
        input.active ? "CUSTOMER_REACTIVATED" : "CUSTOMER_ARCHIVED",
        reason,
        "customers.manage",
      );
      save();
      return output(customer);
    },

    async mergeCustomers(input) {
      requirePin(input.authorizerPin);
      const reason = input.reason.trim();
      if (reason.length < 4) throw new Error("Explicá el motivo de la fusión.");
      if (input.sourceCustomerId === input.targetCustomerId)
        throw new Error("Elegí dos fichas distintas para fusionar.");
      const source = state.customers.find(
        (candidate) => candidate.id === input.sourceCustomerId,
      );
      const target = state.customers.find(
        (candidate) => candidate.id === input.targetCustomerId,
      );
      if (!source || !target)
        throw new Error("No se encontraron ambas fichas.");
      if (!source.active || !target.active)
        throw new Error("Sólo se pueden fusionar fichas activas.");
      const mergedTags = [...new Set([...target.tags, ...source.tags])];
      const mergedAddresses = target.addresses.map((address) => ({ ...address }));
      for (const address of source.addresses) {
        const duplicate = mergedAddresses.find(
          (candidate) =>
            candidate.address.trim().toLocaleLowerCase("es-AR") ===
            address.address.trim().toLocaleLowerCase("es-AR"),
        );
        if (!duplicate) mergedAddresses.push({ ...address });
        else {
          duplicate.deliveryFeeMinor = Math.max(duplicate.deliveryFeeMinor, address.deliveryFeeMinor);
          duplicate.notes ??= address.notes;
        }
      }
      const mergeValidationError = (detail: string) =>
        new Error(`No se fusionaron las fichas: ${detail} Reducí los datos combinados; no se perdió información.`);
      if (mergedTags.length > 12 || mergedTags.some((tag) => tag.length > 30))
        throw mergeValidationError("Usá hasta 12 etiquetas de 30 caracteres como máximo.");
      if (mergedAddresses.length > 20)
        throw mergeValidationError("Un cliente puede tener hasta 20 direcciones.");
      const mergedNotes = [target.notes, source.notes ? `Ficha fusionada de ${source.name}: ${source.notes}` : null].filter(Boolean).join("\n");
      const mergedPreferences = source.preferences && source.preferences !== target.preferences
        ? [target.preferences, source.preferences].filter(Boolean).join("\n")
        : target.preferences;
      if (mergedNotes.length > 1000)
        throw mergeValidationError("Las notas del cliente admiten hasta 1000 caracteres.");
      if ((mergedPreferences?.length ?? 0) > 1000)
        throw mergeValidationError("Las preferencias admiten hasta 1000 caracteres.");
      for (const address of mergedAddresses) {
        if (address.label.trim().length > 60 || address.address.trim().length > 240 || (address.notes?.trim().length ?? 0) > 500)
          throw mergeValidationError("Revisá las direcciones: etiqueta 60, dirección 240 y referencia 500 caracteres como máximo.");
      }
      for (const address of source.addresses) {
        const duplicate = target.addresses.find(
          (candidate) =>
            candidate.address
              .trim()
              .localeCompare(address.address.trim(), "es-AR", {
                sensitivity: "base",
              }) === 0,
        );
        if (duplicate) {
          duplicate.deliveryFeeMinor = Math.max(
            duplicate.deliveryFeeMinor,
            address.deliveryFeeMinor,
          );
          duplicate.notes ??= address.notes;
        } else target.addresses.push({ ...address, id: uid("address", state) });
      }
      for (const order of state.data.orders)
        if (order.customerId === source.id) order.customerId = target.id;
      for (const receipt of state.accountReceipts ?? [])
        if (receipt.customerId === source.id) receipt.customerId = target.id;
      target.tags = mergedTags;
      if (!target.preferredPaymentMethodCode)
        target.preferredPaymentMethodCode = source.preferredPaymentMethodCode;
      if (source.notes)
        target.notes = mergedNotes;
      if (source.preferences && source.preferences !== target.preferences)
        target.preferences = mergedPreferences;
      target.updatedAt = now();
      source.active = false;
      source.mergedIntoCustomerId = target.id;
      source.updatedAt = target.updatedAt;
      audit(
        state,
        "CUSTOMER",
        source.id,
        "CUSTOMER_MERGED",
        reason,
        "customers.manage",
      );
      audit(
        state,
        "CUSTOMER",
        target.id,
        "CUSTOMER_MERGE_RECEIVED",
        reason,
        "customers.manage",
      );
      save();
      return output(target);
    },

    async createCategory(input) {
      if (!input.name.trim())
        throw new Error("Ingresá un nombre de categoría.");
      const normalizedName = input.name.trim().toLocaleLowerCase("es-AR");
      if (
        state.data.categories.some(
          (category) =>
            category.name.toLocaleLowerCase("es-AR") === normalizedName,
        )
      )
        throw new Error("Ya existe una categoría con ese nombre.");
      const category: CategoryDto = {
        id: uid("category", state),
        name: input.name.trim(),
        sortOrder: state.data.categories.length + 1,
        active: true,
        stockControlEnabled: input.stockControlEnabled ?? true,
        ...normalizeHalfAndHalfConfig(input),
      };
      state.data.categories.push(category);
      audit(state, "CATEGORY", category.id, "CATEGORY_CREATED");
      save();
      return output(category);
    },

    async updateCategory(input) {
      requirePin(input.authorizerPin);
      if (!input.reason.trim())
        throw new Error("El cambio de categoría requiere un motivo.");
      const category = state.data.categories.find(
        (candidate) => candidate.id === input.categoryId,
      );
      if (!category) throw new Error("La categoría no existe.");
      if (
        state.data.categories.some(
          (candidate) =>
            candidate.id !== category.id &&
            candidate.name.localeCompare(input.name.trim(), "es-AR", {
              sensitivity: "base",
            }) === 0,
        )
      )
        throw new Error("Ya existe una categoría con ese nombre.");
      if (
        !input.active &&
        state.data.products.some(
          (product) => product.categoryId === category.id && product.active,
        )
      )
        throw new Error(
          "La categoría tiene productos activos. Reasignalos o desactivalos antes.",
        );
      const before = { ...category };
      const halfAndHalf = normalizeHalfAndHalfConfig(input, category);
      Object.assign(category, halfAndHalf);
      const previousStockControl = category.stockControlEnabled ?? true;
      category.name = input.name.trim();
      category.active = input.active;
      category.sortOrder = input.sortOrder;
      if (input.stockControlEnabled !== undefined) {
        category.stockControlEnabled = input.stockControlEnabled;
      }
      if (
        input.stockControlEnabled !== undefined &&
        input.stockControlEnabled !== previousStockControl
      ) {
        if (!input.stockControlEnabled) {
          for (const product of state.data.products) {
            if (product.categoryId === category.id) {
              product.stockMinor = null;
              product.stockTargetMinor = null;
              product.stockMinMinor = null;
              product.stockCriticalMinor = null;
            }
          }
        } else {
          for (const product of state.data.products) {
            if (
              product.categoryId === category.id &&
              product.stockMinor == null
            ) {
              product.stockMinor = 0;
            }
          }
        }
      }
      const groupIds = new Set(halfAndHalf.halfAndHalfGroups.map(({ id }) => id));
      for (const product of state.data.products) {
        if (product.categoryId !== category.id) continue;
        product.categoryName = category.name;
        if (product.halfAndHalf?.mode === "GROUP" && !groupIds.has(product.halfAndHalf.groupId))
          product.halfAndHalf = { mode: "DISABLED" };
      }
      audit(
        state,
        "CATEGORY",
        category.id,
        "CATEGORY_UPDATED",
        `${input.reason.trim()} · ${before.name} → ${category.name}`,
        "prices.bulk_update",
      );
      save();
      return output(category);
    },

    async deleteCategory(input) {
      requirePin(input.authorizerPin);
      if (!input.reason.trim())
        throw new Error("La eliminación requiere un motivo.");
      const index = state.data.categories.findIndex(
        (candidate) => candidate.id === input.categoryId,
      );
      if (index < 0) throw new Error("La categoría no existe.");
      if (
        state.data.products.some(
          (product) => product.categoryId === input.categoryId,
        )
      )
        throw new Error(
          "La categoría tiene productos o historial asociado. Podés desactivarla desde Editar.",
        );
      const category = state.data.categories[index]!;
      state.data.categories.splice(index, 1);
      audit(
        state,
        "CATEGORY",
        category.id,
        "CATEGORY_DELETED",
        input.reason.trim(),
        "prices.bulk_update",
      );
      save();
      return { deleted: true as const };
    },

    async createCombo(input: CreateComboInput) {
      requirePin(input.authorizerPin);
      if (!state.data.currentUser.permissions.includes("prices.bulk_update") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para editar precios.");
      const receiptKey = input.idempotencyKey?.trim();
      const fingerprint = JSON.stringify({ ...input, idempotencyKey: undefined });
      const previous = receiptKey ? state.comboCreateReceipts?.[receiptKey] : undefined;
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(previous.result);
      }
      if (!input.name.trim()) throw new Error("Ingresá el nombre del producto.");
      if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
      const category = categoryById(input.categoryId);
      if (!category.active) throw new Error("No se puede configurar un combo en una categoría inactiva.");
      const prices = input.priceBook ? [] : normalizeProductPrices(input.prices);
      if (prices.some((price) => !Number.isSafeInteger(price.amountMinor) || price.amountMinor < 0)) throw new Error("Ingresá precios válidos y dentro del rango permitido.");
      const proposedId = "__combo_candidate_validation__";
      const candidate: ProductDto = {
        id: proposedId,
        categoryId: category.id,
        categoryName: category.name,
        name: input.name.trim(),
        code: input.code?.trim() || null,
        parentProductId: null,
        sortOrder: state.data.products.filter((p) => p.categoryId === category.id).length + 1,
        active: true,
        printInKitchen: input.printInKitchen ?? true,
        kitchenName: normalizeKitchenName(input.kitchenName),
        stockMinor: null,
        stockTargetMinor: null,
        stockMinMinor: null,
        stockCriticalMinor: null,
        imageDataUrl: null,
      priceBook: input.priceBook ?? productBookFromPrices(prices, state.priceBookAssignments!, state.priceBooks!),
        prices: prices.map((price) => ({ priceListId: `price-${price.priceListCode.toLowerCase()}`, ...price })),
      };
      assertComboDefinition(input.definition, candidate.id, [...state.data.products, candidate]);
      const eligible = new Set(state.data.products.filter((p) => p.active && !p.comboDefinition && state.data.categories.find((c) => c.id === p.categoryId)?.active).map((p) => p.id));
      if (input.definition.slots.some((slot) => slot.productIds.some((id) => !eligible.has(id)))) throw new Error("Las opciones solo pueden incluir productos activos que no sean combos.");
      // All validations run before either product or audit state is changed.
      const product = { ...candidate, id: uid("product", state), comboDefinition: clone(input.definition) };
      product.priceBook = input.priceBook ?? candidate.priceBook;
      refreshProductPrices(product, state);
      state.data.products.push(product);
      audit(state, "PRODUCT", product.id, "PRODUCTO_CREADO");
      audit(state, "PRODUCT", product.id, "PRODUCT_COMBO_CONFIGURED", input.reason.trim(), "prices.bulk_update");
      if (receiptKey) (state.comboCreateReceipts ??= {})[receiptKey] = { fingerprint, result: output(product) };
      save();
      return output(product);
    },

    async importProducts(input) {
      if (!state.data.currentUser.permissions.some(permission => permission === "prices.bulk_update" || permission === "*")) {
        throw new Error("No tenés permiso para importar productos.");
      }
      const normalized = normalizeImportProductsInput(input);
      const fingerprint = JSON.stringify({ operation: "importProducts", rows: normalized.rows });
      const previous = state.catalogImportReceipts?.[normalized.idempotencyKey];
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(previous.result);
      }
      const codeKey = (code: string) => code.trim().normalize("NFC").toLocaleLowerCase("en-US");
      const codes = new Set(state.data.products.flatMap(product => product.code ? [codeKey(product.code)] : []));
      for (const [index, row] of normalized.rows.entries()) {
        if (!state.data.categories.some(category => category.id === row.categoryId && category.active)) {
          throw new Error(`Fila ${index + 1}: la categoría no existe o está inactiva.`);
        }
        if (codes.has(codeKey(row.code))) throw new Error(`Fila ${index + 1}: el código ${row.code} ya existe.`);
        codes.add(codeKey(row.code));
      }
      // Stage the complete batch and receipt; storage failure leaves memory
      // untouched, just as SQLite rolls back its outer transaction.
      const next = clone(state);
      const created = normalized.rows.map(row => {
        const category = next.data.categories.find(item => item.id === row.categoryId)!;
        const product: ProductDto = {
          id: uid("product", next), categoryId: category.id, categoryName: category.name,
          name: row.name, code: row.code, parentProductId: null, active: true,
          printInKitchen: true, kitchenName: null,
          sortOrder: Math.max(0, ...next.data.products.filter(item => item.categoryId === category.id).map(item => item.sortOrder)) + 1,
          stockMinor: category.stockControlEnabled ? 0 : null,
          stockTargetMinor: null, stockMinMinor: null, stockCriticalMinor: null,
          imageDataUrl: null, priceBook: { baseMinor: row.basePriceMinor, overrides: {} }, prices: [],
        };
        refreshProductPrices(product, next);
        next.data.products.push(product);
        audit(next, "PRODUCT", product.id, "PRODUCTO_CREADO");
        return product;
      });
      (next.catalogImportReceipts ??= {})[normalized.idempotencyKey] = { fingerprint, result: clone(created) };
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(next));
      state = next;
      return output(created);
    },

    async createProduct(input) {
      const category = categoryById(input.categoryId);
      const kitchenName = normalizeKitchenName(input.kitchenName);
      const halfAndHalf = input.halfAndHalf ?? { mode: "INHERIT" } as const;
      validateHalfAndHalfAssignment(halfAndHalf, category.halfAndHalfGroups ?? []);
      const prices = input.priceBook ? [] : normalizeProductPrices(input.prices);
      validateProductInventory(input);
      if (input.parentProductId) {
        const parent = state.data.products.find(
          (p) => p.id === input.parentProductId,
        );
        if (!parent) throw new Error("El producto base indicado no existe.");
        if (parent.parentProductId)
          throw new Error("Una variante no puede tener variantes.");
      }
      const product: ProductDto = {
        id: uid("product", state),
        categoryId: category.id,
        categoryName: category.name,
        name: input.name.trim(),
        code: input.code?.trim() || null,
        parentProductId: input.parentProductId ?? null,
        halfAndHalf,
        sortOrder:
          state.data.products.filter(
            (candidate) => candidate.categoryId === category.id,
          ).length + 1,
        active: true,
        printInKitchen: input.printInKitchen ?? true,
        kitchenName,
        stockMinor: input.stockMinor ?? null,
        stockTargetMinor: input.stockTargetMinor ?? null,
        stockMinMinor: input.stockMinMinor ?? null,
        stockCriticalMinor: input.stockCriticalMinor ?? null,
        imageDataUrl: input.imageDataUrl ?? null,
        priceBook: input.priceBook ?? productBookFromPrices(prices, state.priceBookAssignments!, state.priceBooks!),
        prices: prices.map((price) => ({
          priceListId: `price-${price.priceListCode.toLowerCase()}`,
          ...price,
        })),
      };
      refreshProductPrices(product, state);
      if (!product.name) throw new Error("Ingresá el nombre del producto.");
      state.data.products.push(product);
      audit(state, "PRODUCT", product.id, "PRODUCTO_CREADO");
      save();
      return output(product);
    },

    async updateProduct(input) {
      requirePin(input.authorizerPin);
      const kitchenName = input.kitchenName === undefined ? undefined : normalizeKitchenName(input.kitchenName);
      validateProductInventory(input);
      if (input.priceBook) validateDemoProductBook(input.priceBook, state.priceBooks!);
      const product = productById(input.productId);
      const category = categoryById(input.categoryId);
      if (input.stockMinor != null && product.comboDefinition) throw new Error("Un combo no puede tener stock propio; configurá el inventario de sus componentes.");
      const nextParentId =
        input.parentProductId === undefined
          ? product.parentProductId
          : input.parentProductId;
      if (nextParentId) {
        if (nextParentId === product.id)
          throw new Error("Un producto no puede ser variante de sí mismo.");
        const parent = state.data.products.find((p) => p.id === nextParentId);
        if (!parent) throw new Error("El producto base indicado no existe.");
        if (parent.parentProductId)
          throw new Error("Una variante no puede tener variantes.");
        const hasChildren = state.data.products.some(
          (p) => p.parentProductId === product.id,
        );
        if (hasChildren)
          throw new Error(
            "Un producto con variantes no puede convertirse en variante.",
          );
      }
      const previousAssignment = product.categoryId !== category.id && product.halfAndHalf?.mode === "GROUP"
        ? { mode: "DISABLED" } as const : product.halfAndHalf;
      const halfAndHalf: HalfAndHalfAssignment = input.halfAndHalf ?? previousAssignment ?? { mode: "INHERIT" };
      validateHalfAndHalfAssignment(halfAndHalf, category.halfAndHalfGroups ?? []);
      Object.assign(product, {
        categoryId: category.id,
        categoryName: category.name,
        halfAndHalf,
        name: input.name.trim(),
        code: input.code?.trim() || null,
        parentProductId: nextParentId,
        active: input.active,
        printInKitchen: input.printInKitchen ?? product.printInKitchen ?? true,
        kitchenName: kitchenName === undefined ? (product.kitchenName ?? null) : kitchenName,
        stockMinor:
          input.stockMinor === undefined
            ? product.stockMinor
            : input.stockMinor,
        stockTargetMinor:
          input.stockTargetMinor === undefined
            ? product.stockTargetMinor
            : input.stockTargetMinor,
        stockMinMinor:
          input.stockMinMinor === undefined
            ? product.stockMinMinor
            : input.stockMinMinor,
        stockCriticalMinor:
          input.stockCriticalMinor === undefined
            ? product.stockCriticalMinor
            : input.stockCriticalMinor,
        imageDataUrl:
          input.imageDataUrl === undefined
            ? product.imageDataUrl
            : input.imageDataUrl,
        priceBook: input.priceBook ?? productBookFromPrices(normalizeProductPrices(input.prices), state.priceBookAssignments!, state.priceBooks!, product.priceBook),
        prices: input.priceBook ? product.prices : normalizeProductPrices(input.prices).map((price) => ({ priceListId: `price-${price.priceListCode.toLowerCase()}`, ...price })),
      });
      refreshProductPrices(product, state);
      audit(
        state,
        "PRODUCT",
        product.id,
        "PRODUCTO_ACTUALIZADO",
        input.reason,
        "catalog.edit",
      );
      save();
      return output(product);
    },

    async deleteProduct(input) {
      requirePin(input.authorizerPin);
      if (!input.reason.trim())
        throw new Error("La eliminación requiere un motivo.");
      const index = state.data.products.findIndex(
        (candidate) => candidate.id === input.productId,
      );
      if (index < 0) throw new Error("El producto no existe.");
      const product = state.data.products[index]!;
      const hasOrder = state.data.orders.some((order) =>
        order.items.some(
          (item) =>
            item.productId === input.productId ||
            item.halves.some((half) => half.productId === input.productId),
        ),
      );
      const hasPurchase = (state.purchases ?? []).some((purchase) =>
        purchase.items.some((item) => item.productId === input.productId),
      );
      const hasChildren = state.data.products.some(
        (child) => child.parentProductId === input.productId,
      );
      if (hasOrder || hasPurchase || hasChildren) {
        throw new Error(
          "El producto tiene ventas, compras o variantes asociadas. Podés desactivarlo desde Editar.",
        );
      }
      state.data.products.splice(index, 1);
      audit(
        state,
        "PRODUCT",
        product.id,
        "PRODUCT_DELETED",
        input.reason.trim(),
        "prices.bulk_update",
      );
      save();
      return { deleted: true as const };
    },

    async bulkUpdateProducts(input) {
      requirePin(input.authorizerPin);
      const before = clone(state);
      try {
        const ids = [...new Set(input.productIds)];
        const products = ids.map(productById);
        const category = input.categoryId
          ? categoryById(input.categoryId)
          : null;
        for (const product of products) {
          if (category) {
            if (product.categoryId !== category.id && product.halfAndHalf?.mode === "GROUP")
              product.halfAndHalf = { mode: "DISABLED" };
            product.categoryId = category.id;
            product.categoryName = category.name;
          }
          if (input.active != null) product.active = input.active;
          if (input.priceAdjustment) {
            product.priceBook ??= { baseMinor: product.prices.find((p) => p.priceListCode === "SALON")?.amountMinor ?? 0, overrides: {} };
            const selectedBooks = input.priceAdjustment.bookIds?.length
              ? input.priceAdjustment.bookIds
              : input.priceAdjustment.priceListCodes.map((code) => state.priceBookAssignments![code]);
            try {
              product.priceBook = applyBookAdjustment(product.priceBook, state.priceBooks!, selectedBooks, input.priceAdjustment.mode, input.priceAdjustment.value);
            } catch (error) {
              throw new Error(`${product.name}: ${error instanceof Error ? error.message : "El ajuste no es válido."}`);
            }
            refreshProductPrices(product, state);
            continue;
          }
        }
        audit(
          state,
          "PRODUCT_BATCH",
          ids.join(","),
          "PRODUCTOS_ACTUALIZADOS_EN_LOTE",
          input.reason,
          "prices.bulk_update",
        );
        save();
        return output(products);
      } catch (error) {
        restore(before);
        throw error;
      }
    },

    async createModifier(input) {
      const modifier = {
        id: uid("modifier", state),
        groupId: `group-${input.groupName.toLocaleLowerCase("es").replace(/\s+/g, "-")}`,
        groupName: input.groupName.trim(),
        name: input.name.trim(),
        priceMinor: input.priceMinor,
        active: true,
      };
      state.data.modifiers.push(modifier);
      audit(state, "MODIFIER", modifier.id, "MODIFICADOR_CREADO");
      save();
      return output(modifier);
    },

    async listPurchases() {
      return output(state.purchases.map(projectPurchase));
    },

    async listIngredients() {
      if (!state.data.currentUser.permissions.some((p) => p === "finance.view" || p === "finance.manage" || p === "*")) throw new Error("No tenés permiso para consultar costos.");
      return output(state.ingredients ?? []);
    },

    async saveIngredient(input: SaveIngredientInput) {
      if (!state.data.currentUser.permissions.includes("finance.manage") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para gestionar costos.");
      assertIngredientValues(input);
      const ingredients=state.ingredients ??= [];
      const existing=input.ingredientId ? ingredients.find((i)=>i.id===input.ingredientId) : undefined;
      if(input.ingredientId && !existing) throw new Error("El ingrediente no existe.");
      if(existing && existing.baseUnit!==input.baseUnit && Object.values(state.productCostRecipes??{}).some((r)=>r.items.some((i)=>i.ingredientId===existing.id))) throw new Error("No se puede cambiar la unidad de un ingrediente usado en una receta.");
      const dto:IngredientDto={id:existing?.id??`ingredient-${++state.sequence}`,name:input.name.trim(),presentation:input.presentation.trim(),baseUnit:input.baseUnit,presentationQuantityMicros:input.presentationQuantityMicros,presentationCostMinor:input.presentationCostMinor};
      const candidateIngredients=ingredients.filter((i)=>i.id!==dto.id).concat(dto);
      const affected = Object.values(state.productCostRecipes ?? {}).filter(
        (recipe) => recipe.enabled && recipe.items.some((item) => item.ingredientId === dto.id),
      );
      if (affected.length) {
        const calculate = createRecipeCostCalculator(candidateIngredients);
        for (const recipe of affected) calculate(recipe.items);
      }
      if(existing) Object.assign(existing,dto); else ingredients.push(dto);
      audit(state,"INGREDIENT",dto.id,existing?"INGREDIENT_UPDATED":"INGREDIENT_CREATED",null,"finance.manage"); save(); return output(dto);
    },

    async getProductCostConfiguration(input: {productId:string}) {
      if (!state.data.currentUser.permissions.some((p) => p === "finance.view" || p === "finance.manage" || p === "*")) throw new Error("No tenés permiso para consultar costos.");
      productById(input.productId); const recipe=state.productCostRecipes?.[input.productId];
      return output({productId:input.productId,recipeEnabled:recipe?.enabled??false,recipeItems:recipe?.items??[],manualUnitCostMinor:state.financeManualCosts?.[input.productId]??null});
    },

    async setProductCostConfiguration(input: SetProductCostConfigurationInput) {
      if (!state.data.currentUser.permissions.includes("finance.manage") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para gestionar costos.");
      const product=productById(input.productId);
      if(typeof input.recipeEnabled!=="boolean"||!Array.isArray(input.recipeItems)||input.recipeItems.length>100) throw new Error("La configuración de receta no es válida.");
      if(input.recipeEnabled&&input.recipeItems.length===0) throw new Error("La receta debe incluir al menos un ingrediente.");
      if(input.manualUnitCostMinor!==null && (!Number.isSafeInteger(input.manualUnitCostMinor)||input.manualUnitCostMinor<0)) throw new Error("El costo no es válido.");
      if(input.recipeEnabled) {
        if(product.comboDefinition) throw new Error("Los combos no admiten recetas directas.");
        calculateIngredientRecipeCost(input.recipeItems,state.ingredients??[]);
      } else if(input.recipeItems.length) calculateIngredientRecipeCost(input.recipeItems,state.ingredients??[]);
      if(input.manualUnitCostMinor==null) delete (state.financeManualCosts??={})[input.productId]; else (state.financeManualCosts??={})[input.productId]=input.manualUnitCostMinor;
      (state.productCostRecipes??={})[input.productId]={enabled:input.recipeEnabled,items:structuredClone(input.recipeItems)};
      audit(state,"PRODUCT",input.productId,"PRODUCT_COST_CONFIGURATION_SET",null,"finance.manage"); save(); return output(input);
    },

    async getFinanceProductCosts() {
      if (
        !state.data.currentUser.permissions.includes("finance.view") &&
        !state.data.currentUser.permissions.includes("*")
      )
        throw new Error("No tenés permiso para consultar costos.");
      return listFinanceCosts("all");
    },

    async getFinanceReport(input) {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(input.from) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(input.to) ||
        input.from > input.to ||
        Number.isNaN(Date.parse(input.from)) ||
        Number.isNaN(Date.parse(input.to)) ||
        (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 > 1096
      )
        throw new Error("Elegí un período válido de hasta tres años.");
      const expenses = (state.financeExpenses ??= []);
      const recurring = (state.financeRecurring ??= []);
      const sessionsById = new Map(
        [state.data.cashSession, ...state.historicalSessions]
          .filter((session): session is CashSessionDto => session != null)
          .map((session) => [session.id, session]),
      );
      const orderBusinessDate = (order: OrderDto) =>
        sessionsById.get(order.cashSessionCreatedId)?.businessDate ??
        businessDateFromOpening(order.createdAt);
      let month = input.from.slice(0, 7);
      while (!input.readOnly && month <= input.to.slice(0, 7)) {
        const [year, number] = month.split("-").map(Number);
        for (const rule of recurring.filter(
          (item) =>
            item.startMonth <= month &&
            (!item.stopMonth || item.stopMonth >= month),
        )) {
          const day = Math.min(
            rule.dayOfMonth,
            new Date(Date.UTC(year!, number!, 0)).getUTCDate(),
          );
          const date = `${month}-${String(day).padStart(2, "0")}`;
          if (
            !expenses.some(
              (item) =>
                item.recurringId === rule.id && item.incurredOn === date,
            )
          )
            expenses.push({
              id: uid("finance-expense", state),
              title: rule.title,
              category: rule.category,
              kind: rule.kind,
              amountMinor: rule.amountMinor,
              incurredOn: date,
              dueOn: date,
              paidAt: null,
              paymentMethodCode: null,
              employeeId: rule.employeeId,
              employeeName:
                state.data.users.find((user) => user.id === rule.employeeId)
                  ?.fullName ?? null,
              recurringId: rule.id,
              note: null,
            });
        }
        month = new Date(Date.UTC(year!, number!, 1)).toISOString().slice(0, 7);
      }
      const periodOrders = state.data.orders.filter(
        (order) =>
          order.lifecycleStatus === "CONFIRMED" &&
          order.operationalStatus !== "CANCELLED" &&
          orderBusinessDate(order) >= input.from &&
          orderBusinessDate(order) <= input.to,
      );
      const deliveryCostForOrder = (order: OrderDto) =>
        order.type === "DELIVERY" ? (order.driverRemunerationMinor ?? ((order.deliveryFeeBelongsToDriver ?? state.data.settings.deliveryFeeBelongsToDriver ?? true) ? order.deliveryFeeMinor : 0)) : 0;
      const deliveryCostsMinor = periodOrders.reduce(
        (sum, order) => sum + deliveryCostForOrder(order),
        0,
      );
      const paidFinanceMovementIds = new Set(
        Object.values(state.financeExpenseMovements ?? {}),
      );
      const correctedClosedFinanceMovementIds = new Set(
        (state.financeExpenseClosedPaymentCorrections ?? []).map((item) => item.originalMovementId),
      );
      const cashExpenses: FinanceExpenseDto[] = state.movements
        .filter(
          (movement) =>
            movement.type === "EXPENSE" &&
            !((movement.reason?.startsWith("Pago de envío a repartidor:") ||
              movement.reason?.startsWith("Liquidación de reparto")) &&
              movement.orderId != null &&
              state.data.orders.some(
                (order) => order.id === movement.orderId && order.type === "DELIVERY",
              )) &&
            !(movement.reason?.startsWith("Anulación de liquidación:") &&
              movement.orderId != null &&
              state.data.orders.some(
                (order) => order.id === movement.orderId && order.type === "DELIVERY",
              )) &&
            (sessionsById.get(movement.sessionId)?.businessDate ??
              businessDateFromOpening(movement.createdAt)) >= input.from &&
            (sessionsById.get(movement.sessionId)?.businessDate ??
              businessDateFromOpening(movement.createdAt)) <= input.to &&
            !(movement as any).referenceId &&
            !state.movements.some(
              (other) => (other as any).referenceId === movement.id,
            ) &&
            !paidFinanceMovementIds.has(movement.id) &&
            !correctedClosedFinanceMovementIds.has(movement.id),
        )
        .map((movement) => ({
          id: `cash-${movement.id}`,
          title: movement.reason || "Gasto de caja",
          category: "Caja sin clasificar",
          kind: "GENERAL",
          amountMinor: movement.amountMinor,
          incurredOn:
            sessionsById.get(movement.sessionId)?.businessDate ??
            businessDateFromOpening(movement.createdAt),
          dueOn:
            sessionsById.get(movement.sessionId)?.businessDate ??
            businessDateFromOpening(movement.createdAt),
          paidBusinessDate:
            sessionsById.get(movement.sessionId)?.businessDate ??
            businessDateFromOpening(movement.createdAt),
          paidAt: movement.createdAt,
          paymentMethodCode: movement.paymentMethodCode,
          employeeId: null,
          employeeName: null,
          recurringId: null,
          note: "Movimiento de caja existente",
        }));
      const periodExpenses = [
        ...expenses.filter(
          (item) =>
            item.incurredOn >= input.from && item.incurredOn <= input.to,
        ),
        ...cashExpenses,
      ].sort((a, b) => b.incurredOn.localeCompare(a.incurredOn));
      const periodExpenseDtos = periodExpenses.map(financeExpenseDto);
      const activePeriodExpenses = periodExpenses.filter((item) => !item.cancelledAt);
      const paidAgenda = [
        ...expenses.filter((item) => item.paidAt && !item.cancelledAt).flatMap((item) => {
          const movementId = (state.financeExpenseMovements ?? {})[item.id];
          const movement = movementId ? state.movements.find((row) => row.id === movementId) : undefined;
          const paidBusinessDate = movement
            ? sessionsById.get(movement.sessionId)?.businessDate ?? businessDateFromOpening(movement.createdAt)
            : businessDateFromOpening(item.paidAt!);
          return paidBusinessDate >= input.from && paidBusinessDate <= input.to
            ? [{ ...financeExpenseDto(item), paidBusinessDate }]
            : [];
        }),
        ...cashExpenses,
      ].sort((a,b)=>(a.paidAt??"").localeCompare(b.paidAt??""));
      const costRows = periodOrders.flatMap((order) =>
        order.items.map((item) => ({
          month: orderBusinessDate(order).slice(0, 7),
          cost:
            state.financeItemCosts?.[item.id]?.unitCostMinor == null
              ? null
              : state.financeItemCosts[item.id]!.unitCostMinor! * item.quantity,
        })),
      );
      const refundsMinor = periodOrders.reduce(
        (sum, order) =>
          sum +
          order.payments.reduce(
            (part, payment) => part + (payment.refundedMinor ?? 0),
            0,
          ),
        0,
      );
      const usedPaymentMovements = new Set<string>();
      const orderMoneyDetails: FinanceInsightsDto["orderMoneyDetails"] =
        periodOrders.map((order) => {
          const refunds = state.movements.filter(
            (movement) =>
              movement.orderId === order.id &&
              movement.type === "REFUND" &&
              !movement.reason?.startsWith("Vuelto cobro pedido #"),
          );
          const changes = state.movements.filter(
            (movement) =>
              movement.orderId === order.id &&
              movement.type === "REFUND" &&
              movement.reason?.startsWith("Vuelto cobro pedido #"),
          );
          const events: FinanceInsightsDto["orderMoneyDetails"][number]["movements"] =
            [
              ...order.payments.map((payment) => ({
                id: payment.id,
                kind: "PAYMENT" as const,
                amountMinor: payment.amountMinor,
                businessDate: (() => {
                  const candidates = state.movements.filter((movement) =>
                    movement.orderId === order.id && movement.type === "SALE" &&
                    movement.amountMinor === payment.amountMinor && movement.paymentMethodCode === payment.methodCode &&
                    !usedPaymentMovements.has(movement.id),
                  ).sort((a,b)=>Math.abs(Date.parse(a.createdAt)-Date.parse(payment.createdAt))-Math.abs(Date.parse(b.createdAt)-Date.parse(payment.createdAt)));
                  const movement=candidates[0];
                  if(movement)usedPaymentMovements.add(movement.id);
                  return movement ? sessionsById.get(movement.sessionId)?.businessDate ?? businessDateFromOpening(movement.createdAt) : businessDateFromOpening(payment.createdAt);
                })(),
                occurredAt: payment.createdAt,
                paymentMethodCode: payment.methodCode,
                paymentMethodName: payment.methodName,
                reason: payment.reference,
              })),
              ...refunds.map((movement) => ({
                id: movement.id,
                kind: "REFUND" as const,
                amountMinor: movement.amountMinor,
                businessDate:
                  sessionsById.get(movement.sessionId)?.businessDate ??
                  businessDateFromOpening(movement.createdAt),
                occurredAt: movement.createdAt,
                paymentMethodCode: movement.paymentMethodCode,
                paymentMethodName: movement.paymentMethodCode
                  ? methodName(state.data, movement.paymentMethodCode)
                  : null,
                reason: movement.reason,
              })),
              ...changes.map((movement) => ({
                id: movement.id,
                kind: "CHANGE" as const,
                amountMinor: movement.amountMinor,
                businessDate:
                  sessionsById.get(movement.sessionId)?.businessDate ??
                  businessDateFromOpening(movement.createdAt),
                occurredAt: movement.createdAt,
                paymentMethodCode: movement.paymentMethodCode,
                paymentMethodName: movement.paymentMethodCode
                  ? methodName(state.data, movement.paymentMethodCode)
                  : null,
                reason: movement.reason,
              })),
            ].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) ||
              demoEventSequence(a.id) - demoEventSequence(b.id));
          let returnedChange = 0;
          for (const event of events)
            if (event.kind === "CHANGE") returnedChange += event.amountMinor;
          const recovery = calculateFinanceRecovery({
            totalMinor: order.totalMinor,
            depositMinor: order.depositMinor ?? 0,
            movements: events,
          });
          const refunded = recovery.refundMinor,
            recovered = recovery.recoveredMinor;
          const collected = order.payments
            .filter((payment) => payment.methodCode !== "ACCOUNT")
            .reduce((sum, payment) => sum + payment.amountMinor, 0);
          const effectiveRefund = recovery.effectiveRefundMinor;
          return {
            orderId: order.id,
            orderNumber: order.number,
            businessDate: orderBusinessDate(order),
            type: order.type,
            totalMinor: order.totalMinor,
            depositMinor: order.depositMinor ?? 0,
            discountMinor: order.discountMinor,
            collectedMinor: collected,
            refundedMinor: refunded,
            recoveredMinor: recovered,
            effectiveRefundMinor: effectiveRefund,
            netCollectedMinor: collected - refunded - returnedChange,
            netSalesMinor: recovery.netSalesMinor,
            movements: events,
            productSales: [],
          };
        });
      const commercialRefundsMinor = orderMoneyDetails.reduce(
        (sum, detail) => sum + (detail.effectiveRefundMinor ?? 0),
        0,
      );
      const salesMinor = orderMoneyDetails.reduce(
        (sum, detail) => sum + detail.netSalesMinor,
        0,
      );
      const productMap = new Map<
        string,
        FinanceInsightsDto["productMargins"][number]
      >();
      const unknownOrders = new Map<
        string,
        FinanceInsightsDto["unknownCostOrders"][number]
      >();
      let unknownCostSalesMinor = 0;
      for (const order of periodOrders) {
        const linesTotal = order.items.reduce(
          (sum, item) => sum + item.lineTotalMinor,
          0,
        );
        const detail = orderMoneyDetails.find(
          (row) => row.orderId === order.id,
        )!;
        const foodNet = Math.max(
            0,
            detail.netSalesMinor - order.deliveryFeeMinor,
          ),
          lineSales = order.items.map((item) =>
            linesTotal
              ? Math.floor((foodNet * item.lineTotalMinor) / linesTotal)
              : 0,
          );
        let cents = foodNet - lineSales.reduce((sum, n) => sum + n, 0);
        for (let i = 0; cents > 0 && i < lineSales.length; i++, cents--)
          lineSales[i]!++;
        detail.productSales = order.items.map((item, index) => ({
          productId: item.productId,
          productName: item.productNameSnapshot,
          salesMinor: lineSales[index] ?? 0,
        }));
        for (const [index, item] of order.items.entries()) {
          const key = item.productId ?? `unknown:${item.productNameSnapshot}`;
          const knownCost =
            state.financeItemCosts?.[item.id]?.unitCostMinor != null;
          const cogs = knownCost
            ? state.financeItemCosts![item.id]!.unitCostMinor! * item.quantity
            : 0;
          const sales = lineSales[index] ?? 0;
          const agg = productMap.get(key) ?? {
            productId: item.productId,
            productName: item.productNameSnapshot,
            quantity: 0,
            salesMinor: 0,
            cogsMinor: 0,
            grossMarginMinor: 0,
            unknownCostSalesMinor: 0,
            lineCount: 0,
          };
          agg.quantity += item.quantity;
          agg.salesMinor += sales;
          agg.cogsMinor += cogs;
          agg.lineCount++;
          if (!knownCost) {
            agg.unknownCostSalesMinor += sales;
            unknownCostSalesMinor += sales;
            const row = unknownOrders.get(order.id) ?? {
              orderId: order.id,
              orderNumber: order.number,
              businessDate: orderBusinessDate(order),
              unknownCostSalesMinor: 0,
              lineIds: [],
              productNames: [],
            };
            row.unknownCostSalesMinor += sales;
            row.lineIds.push(item.id);
            row.productNames.push(item.productNameSnapshot);
            unknownOrders.set(order.id, row);
          }
          productMap.set(key, agg);
        }
      }
      const productMargins = [...productMap.values()].map((item) => ({
        ...item,
        grossMarginMinor: item.salesMinor - item.cogsMinor,
      }));
      const channelMap = new Map<
        string,
        FinanceInsightsDto["channelMargins"][number]
      >();
      for (const order of periodOrders) {
        const row = channelMap.get(order.type) ?? {
          channel: order.type,
          salesMinor: 0,
          cogsMinor: 0,
          deliveryCostsMinor: 0,
          grossMarginMinor: 0,
          orderCount: 0,
        };
        row.salesMinor +=
          orderMoneyDetails.find((item) => item.orderId === order.id)
            ?.netSalesMinor ?? 0;
        row.orderCount++;
        row.deliveryCostsMinor += deliveryCostForOrder(order);
        for (const item of order.items) {
          const cost = state.financeItemCosts?.[item.id]?.unitCostMinor;
          if (cost != null) row.cogsMinor += cost * item.quantity;
        }
        channelMap.set(order.type, row);
      }
      const channelMargins = [...channelMap.values()].map((item) => ({
        ...item,
        grossMarginMinor:
          item.salesMinor - item.cogsMinor - item.deliveryCostsMinor,
      }));
      const agendaBase =
        input.to > businessDateFromOpening(now())
          ? input.to
          : businessDateFromOpening(now());
      const agendaEnd = new Date(`${agendaBase}T00:00:00Z`);
      agendaEnd.setUTCDate(agendaEnd.getUTCDate() + 60);
      const agendaTo = agendaEnd.toISOString().slice(0, 10);
      const dueAgenda = expenses
        .filter(
          (item) => !item.paidAt && !item.cancelledAt && item.dueOn <= agendaTo,
        )
        .map(financeExpenseDto);
      const firstRecurring=recurring.filter((rule)=>rule.active||rule.stopMonth).map((rule)=>rule.startMonth).sort()[0];
      const forecasts=firstRecurring?projectFinanceRecurringExpenses(recurring,expenses,`${firstRecurring}-01`,agendaTo,(id)=>state.data.users.find((user)=>user.id===id)?.fullName??null):[];
      const agendaItems=[...dueAgenda,...forecasts].sort((a,b)=>a.dueOn.localeCompare(b.dueOn));
      const cogsMinor = costRows.reduce((sum, row) => sum + (row.cost ?? 0), 0);
      const expensesMinor = activePeriodExpenses.reduce(
        (sum, item) => sum + item.amountMinor,
        0,
      );
      const expenseReturns = (state.financeExpenseReturns ?? [])
        .filter((item) => item.receivedOn >= input.from && item.receivedOn <= input.to)
        .map(financeExpenseReturnDto);
      const expenseReturnsMinor = expenseReturns.reduce((sum, item) => sum + item.amountMinor, 0);
      const monthlyMap = new Map<
        string,
        {
          month: string;
          salesMinor: number;
          cogsMinor: number;
          deliveryCostsMinor: number;
          expensesMinor: number;
          expenseReturnsMinor: number;
          netExpensesMinor: number;
        }
      >();
      const monthly = (month: string) => {
        let row = monthlyMap.get(month);
        if (!row) {
          row = { month, salesMinor: 0, cogsMinor: 0, deliveryCostsMinor: 0, expensesMinor: 0, expenseReturnsMinor: 0, netExpensesMinor: 0 };
          monthlyMap.set(month, row);
        }
        return row;
      };
      for (const detail of orderMoneyDetails)
        monthly(detail.businessDate.slice(0, 7)).salesMinor += detail.netSalesMinor;
      for (const row of costRows) monthly(row.month).cogsMinor += row.cost ?? 0;
      for (const order of periodOrders)
        monthly(orderBusinessDate(order).slice(0, 7)).deliveryCostsMinor +=
          deliveryCostForOrder(order);
      for (const item of activePeriodExpenses)
        monthly(item.incurredOn.slice(0, 7)).expensesMinor += item.amountMinor;
      for (const item of expenseReturns)
        monthly(item.receivedOn.slice(0, 7)).expenseReturnsMinor += item.amountMinor;
      for (const row of monthlyMap.values()) row.netExpensesMinor = row.expensesMinor - row.expenseReturnsMinor;
      let purchasesTotal = 0n;
      for (const purchase of state.purchases) {
        if (purchase.cancelledAt) continue;
        const businessDate = businessDateFromOpening(purchase.createdAt);
        if (businessDate < input.from || businessDate > input.to) continue;
        const amount = projectPurchase(purchase).effectiveTotalMinor ?? purchase.totalMinor;
        if (!Number.isSafeInteger(amount) || amount < 0) throw new Error("El total de compras excede el rango permitido.");
        purchasesTotal += BigInt(amount);
        if (purchasesTotal > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("El total de compras excede el rango permitido.");
      }
      if (!input.readOnly) save();
      return output(withFinanceBookResults({
        orderMoneyDetails, productMargins, channelMargins, unknownCostSalesMinor, commercialRefundsMinor, paidAgenda,
        unknownCostOrders: [...unknownOrders.values()], dueAgenda: agendaItems,
        from: input.from,
        to: input.to,
        salesMinor,
        refundsMinor,
        cogsMinor,
        deliveryCostsMinor,
        unknownCostItems: costRows.filter((row) => row.cost == null).length,
        costedItems: costRows.filter((row) => row.cost != null).length,
        expensesMinor,
        expenseReturnsMinor,
        netExpensesMinor: expensesMinor - expenseReturnsMinor,
        payrollMinor: activePeriodExpenses
          .filter((item) => item.kind === "PAYROLL")
          .reduce((sum, item) => sum + item.amountMinor, 0),
        fixedMinor: activePeriodExpenses
          .filter((item) => item.kind === "FIXED")
          .reduce((sum, item) => sum + item.amountMinor, 0),
        unpaidMinor: activePeriodExpenses
          .filter((item) => !item.paidAt)
          .reduce((sum, item) => sum + item.amountMinor, 0),
        purchasesMinor: Number(purchasesTotal),
        grossProfitMinor: salesMinor - cogsMinor - deliveryCostsMinor,
        estimatedOperatingProfitMinor:
          salesMinor - cogsMinor - deliveryCostsMinor - expensesMinor + expenseReturnsMinor,
        expenseReturns,
        expenses: periodExpenseDtos,
        recurring,
        productCosts: listFinanceCosts("active"),
        monthly: [...monthlyMap.values()].sort((a, b) =>
          a.month.localeCompare(b.month),
        ).map(({expenseReturnsMinor, netExpensesMinor, ...row}) => expenseReturnsMinor > 0
          ? {...row, expenseReturnsMinor, netExpensesMinor} : row),
      }, state.financeBookEvents ?? []));
    },

    async getFinanceBooks(input: FinanceBooksInput): Promise<FinanceBooksDto> {
      if(!state.data.currentUser.permissions.includes("finance.view")&&!state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para consultar finanzas.");
      const financeCustomers=state.customers.map((customer)=>({...customer,outstandingMinor:customerOutstandingDebt(customer.id)}));
      const sources=demoFinanceBookSources(state.data,state.purchases.map(projectPurchase),financeCustomers,state.movements,state.financeExpenses??[]);
      return output(buildFinanceBooks(state.financeBookEvents??[],input,sources));
    },

    async postFinanceEntry(input: FinanceEntryInput): Promise<FinanceBookEvent> {
      const authorizerId=requireFinanceAuthorizer(input.authorizerPin);
      const before=JSON.stringify(state);
      try {
        const events=state.financeBookEvents??=[];
        const financeCustomers=state.customers.map((customer)=>({...customer,outstandingMinor:customerOutstandingDebt(customer.id)}));
        const sources=demoFinanceBookSources(state.data,state.purchases.map(projectPurchase),financeCustomers,state.movements,state.financeExpenses??[]);
        if(input.kind==="month_close") sources.pnlByMonth={[input.month]:financeClosingSnapshot(await this.getFinanceReport(financeMonthRange(input.month)))};
        const authorizer=state.data.users.find((user)=>user.id===authorizerId)??state.data.currentUser;
        const event=validateFinanceEntry(events,input,{actorId:authorizer.id,actorName:authorizer.fullName},sources);
        if(events.some((item)=>item.id===event.id)) return output(event);
        applyDemoFinanceBookChange(state,event);
        events.push(event);
        audit(state,"FINANCE_BOOK",event.id,"FINANCE_BOOK_ENTRY",input.reason,"finance.manage");
        if(state.audit[0])state.audit[0].authorizerName=authorizer.fullName;
        save();
        return output(event);
      } catch(error){restore(JSON.parse(before) as DemoState);throw error;}
    },

    async createFinanceExpense(input) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      if (
        !input.title.trim() ||
        !input.category.trim() ||
        !["GENERAL", "FIXED", "PAYROLL"].includes(input.kind) ||
        !Number.isSafeInteger(input.amountMinor) ||
        input.amountMinor <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(input.incurredOn) ||
        Number.isNaN(Date.parse(input.incurredOn))
      )
        throw new Error("Completá un gasto válido.");
      if (input.kind === "PAYROLL" && !input.employeeId)
        throw new Error("Seleccioná un empleado para el sueldo.");
      const employee = input.employeeId
        ? state.data.users.find((user) => user.id === input.employeeId)
        : undefined;
      if (input.employeeId && !employee)
        throw new Error("El empleado no existe.");
      const expense: FinanceExpenseDto = {
        id: uid("finance-expense", state),
        title: input.title.trim(),
        category: input.category.trim(),
        kind: input.kind,
        amountMinor: input.amountMinor,
        incurredOn: input.incurredOn,
        dueOn: input.dueOn ?? input.incurredOn,
        paidAt: null,
        paymentMethodCode: null,
        employeeId: input.employeeId ?? null,
        employeeName: employee?.fullName ?? null,
        recurringId: null,
        note: input.note?.trim() || null,
        revision: 0,
        cancelledAt: null,
        cancellationReason: null,
      };
      (state.financeExpenses ??= []).push(expense);
      save();
      return financeExpenseDto(expense);
    },

    async correctFinanceMonthlyExpense(
      input: CorrectFinanceMonthlyExpenseInput,
    ) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      const receiptKey = input.idempotencyKey?.trim() || null;
      const fingerprint = JSON.stringify({
        operation: "correctFinanceMonthlyExpense",
        input: { ...withoutAuthorizerPin(input), idempotencyKey: undefined },
      });
      const prior = receiptKey ? state.financeExpenseRecoveryReceipts?.[receiptKey] : undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const expense = recoverableMonthlyExpense(input.expenseId, input.expectedRevision);
      const reason = input.reason.trim();
      const title = input.title.trim();
      const category = input.category.trim();
      const dueOn = input.dueOn ?? expense.dueOn;
      const note = input.note === undefined ? (expense.note ?? null) : input.note?.trim() || null;
      if (!reason || reason.length > 500 || !title || title.length > 160 || !category || category.length > 160 ||
          !Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || !validFinanceDate(dueOn) ||
          (note?.length ?? 0) > 1000)
        throw new Error("Completá concepto, categoría, importe, vencimiento y motivo válidos para la ocurrencia.");

      const before = output(expense);
      expense.title = title;
      expense.category = category;
      expense.amountMinor = input.amountMinor;
      expense.dueOn = dueOn;
      expense.note = note;
      expense.revision = (expense.revision ?? 0) + 1;
      (state.financeExpensePaymentRevisionRequired ??= {})[expense.id] = true;
      recordFinanceExpenseRecovery(expense, "FINANCE_MONTHLY_EXPENSE_CORRECTED", before, reason);
      const key = receiptKey ?? uid("monthly-expense-recovery", state);
      (state.financeExpenseRecoveryReceipts ??= {})[key] = {
        fingerprint,
        result: financeExpenseDto(expense),
      };
      save();
      return financeExpenseDto(expense);
    },

    async cancelFinanceMonthlyExpense(input: CancelFinanceExpenseInput) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      const receiptKey = input.idempotencyKey?.trim() || null;
      const fingerprint = JSON.stringify({
        operation: "cancelFinanceMonthlyExpense",
        input: { ...withoutAuthorizerPin(input), idempotencyKey: undefined },
      });
      const prior = receiptKey ? state.financeExpenseRecoveryReceipts?.[receiptKey] : undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const expense = recoverableMonthlyExpense(input.expenseId, input.expectedRevision);
      const reason = input.reason.trim();
      if (!reason || reason.length > 500)
        throw new Error("Ingresá un motivo de anulación válido (máximo 500 caracteres).");
      const before = output(expense);
      expense.cancelledAt = now();
      expense.cancellationReason = reason;
      expense.revision = (expense.revision ?? 0) + 1;
      recordFinanceExpenseRecovery(expense, "FINANCE_MONTHLY_EXPENSE_CANCELLED", before, reason);
      const key = receiptKey ?? uid("monthly-expense-recovery", state);
      (state.financeExpenseRecoveryReceipts ??= {})[key] = {
        fingerprint,
        result: financeExpenseDto(expense),
      };
      save();
      return financeExpenseDto(expense);
    },

    async correctFinanceExpense(input) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      const receiptKey =
        input.idempotencyKey?.trim() || uid("expense-recovery", state);
      const fingerprint = expenseRecoveryFingerprint(
        input,
        "correctFinanceExpense",
      );
      const receipts = (state.financeExpenseRecoveryReceipts ??= {});
      const prior = receipts[receiptKey];
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const expense = state.financeExpenses?.find((item) => item.id === input.expenseId);
      if (!expense) throw new Error("El gasto no existe.");
      if (expense.paidAt || expense.cancelledAt || expense.recurringId || (state.financeExpenseMovements ?? {})[expense.id]) throw new Error("Solo se pueden corregir gastos manuales pendientes.");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (expense.revision ?? 0)) throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      const title = input.title.trim();
      const category = input.category.trim();
      const note = input.note?.trim() || null;
      if (!title || title.length > 160 || !category || category.length > 160 || !Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || !["GENERAL", "FIXED", "PAYROLL"].includes(input.kind) || !validFinanceDate(input.incurredOn) || !validFinanceDate(input.dueOn ?? input.incurredOn) || (note?.length ?? 0) > 1000 || !input.reason.trim() || input.reason.trim().length > 500) throw new Error("Completá datos válidos y un motivo de corrección (máximo 500 caracteres).");
      if (input.kind === "PAYROLL" && !input.employeeId) throw new Error("Seleccioná un empleado para el sueldo.");
      const employee = input.employeeId ? state.data.users.find((user) => user.id === input.employeeId) : undefined;
      if (input.employeeId && !employee) throw new Error("El empleado no existe.");
      const before = output(expense);
      expense.title = title;
      expense.category = category;
      expense.kind = input.kind;
      expense.amountMinor = input.amountMinor;
      expense.incurredOn = input.incurredOn;
      expense.dueOn = input.dueOn ?? input.incurredOn;
      expense.employeeId = input.employeeId ?? null;
      expense.employeeName = employee?.fullName ?? null;
      expense.note = note;
      expense.revision = (expense.revision ?? 0) + 1;
      recordFinanceExpenseRecovery(expense, "FINANCE_EXPENSE_CORRECTED", before, input.reason.trim());
      receipts[receiptKey] = { fingerprint, result: financeExpenseDto(expense) };
      save();
      return financeExpenseDto(expense);
    },

    async cancelFinanceExpense(input) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      const receiptKey =
        input.idempotencyKey?.trim() || uid("expense-recovery", state);
      const fingerprint = expenseRecoveryFingerprint(
        input,
        "cancelFinanceExpense",
      );
      const receipts = (state.financeExpenseRecoveryReceipts ??= {});
      const prior = receipts[receiptKey];
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const expense = state.financeExpenses?.find((item) => item.id === input.expenseId);
      if (!expense) throw new Error("El gasto no existe.");
      if (expense.paidAt || expense.cancelledAt || expense.recurringId || (state.financeExpenseMovements ?? {})[expense.id]) throw new Error("Solo se pueden anular gastos manuales pendientes.");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (expense.revision ?? 0)) throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      const reason = input.reason.trim();
      if (!reason || reason.length > 500) throw new Error("Ingresá un motivo de anulación (máximo 500 caracteres).");
      const before = output(expense);
      expense.cancelledAt = now();
      expense.cancellationReason = reason;
      expense.revision = (expense.revision ?? 0) + 1;
      recordFinanceExpenseRecovery(expense, "FINANCE_EXPENSE_CANCELLED", before, reason);
      receipts[receiptKey] = { fingerprint, result: financeExpenseDto(expense) };
      save();
      return financeExpenseDto(expense);
    },

    async payFinanceExpense(input) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      const receiptKey = input.idempotencyKey?.trim()
        ? input.idempotencyKey.trim()
        : null;
      const fingerprint = JSON.stringify({
        operation: "payFinanceExpense",
        input: { ...withoutAuthorizerPin(input), idempotencyKey: undefined },
      });
      const receipts = state.financeExpensePaymentReceipts;
      const prior = receiptKey ? receipts?.[receiptKey] : undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const expense = state.financeExpenses?.find(
        (item) => item.id === input.expenseId,
      );
      if (!expense) throw new Error("El gasto no existe.");
      if (expense.cancelledAt) throw new Error("El gasto está anulado.");
      if (expense.paidAt) throw new Error("El gasto ya está pagado.");
      if (input.expectedRevision != null &&
        (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (expense.revision ?? 0)))
        throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      if (state.financeExpensePaymentRevisionRequired?.[expense.id] && input.expectedRevision == null)
        throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      const method = state.data.paymentMethods.find(
        (item) =>
          item.code === input.paymentMethodCode &&
          item.active &&
          item.code !== "ACCOUNT",
      );
      if (!method) throw new Error("El medio de pago no está disponible.");
      const before = financeExpenseDto(expense);
      if (input.fromCash) {
        const cash = state.data.cashSession;
        if (!cash) throw new Error("Abrí la caja antes de pagar desde caja.");
        if (
          method.affectsCash &&
          expense.amountMinor > cash.expectedAmountMinor
        )
          throw new Error("La caja no tiene efectivo suficiente.");
        const movementId = uid("movement", state);
        state.movements.push({
          id: movementId,
          sessionId: cash.id,
          type: "EXPENSE",
          amountMinor: expense.amountMinor,
          affectsCash: method.affectsCash,
          paymentMethodCode: method.code,
          orderId: null,
          userId: state.data.currentUser.id,
          reason: `Gasto finanzas: ${expense.title}`,
          createdAt: now(),
        });
        (state.financeExpenseMovements ??= {})[expense.id] = movementId;
        if (method.affectsCash) {
          cash.expectedAmountMinor -= expense.amountMinor;
          cash.cashExpenseMinor =
            (cash.cashExpenseMinor ?? 0) + expense.amountMinor;
        }
      }
      expense.paidAt = now();
      expense.paymentMethodCode = method.code;
      expense.revision = (expense.revision ?? 0) + 1;
      audit(state, "FINANCE_EXPENSE", expense.id, "FINANCE_EXPENSE_PAID", null, "finance.manage");
      const auditEntry = state.audit[0];
      if (auditEntry?.entityId === expense.id && auditEntry.action === "FINANCE_EXPENSE_PAID") {
        auditEntry.beforeJson = JSON.stringify(before);
        auditEntry.afterJson = JSON.stringify({ ...financeExpenseDto(expense), methodCode: input.paymentMethodCode, fromCash: input.fromCash });
      }
      if (receiptKey) (state.financeExpensePaymentReceipts ??= {})[receiptKey] = { fingerprint, result: financeExpenseDto(expense) };
      save();
      return financeExpenseDto(expense);
    },

    async receiveFinanceExpenseReturn(input: ReceiveFinanceExpenseReturnInput) {
      requireFinanceManage();
      if (input.destination !== "CASH_SESSION" && input.destination !== "EXTERNAL") throw new Error("Seleccioná un destino válido para la devolución.");
      const authorizerUserId = input.destination === "CASH_SESSION"
        ? requireCashIncomeAuthorizer(input.authorizerPin ?? "")
        : null;
      const receiptKey = input.idempotencyKey?.trim();
      if (!receiptKey) throw new Error("Se requiere una clave de idempotencia.");
      const fingerprint = JSON.stringify({ operation: "receiveFinanceExpenseReturn", input: { ...input, idempotencyKey: undefined } });
      const receipts = state.financeExpensePaymentReceipts;
      const prior = receipts?.[receiptKey];
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const expense = state.financeExpenses?.find((item) => item.id === input.expenseId);
      if (!expense) throw new Error("El gasto no existe.");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (expense.revision ?? 0))
        throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      const reason = input.reason.trim();
      if (!reason || reason.length > 500) throw new Error("Ingresá un motivo válido de hasta 500 caracteres.");
      if (expense.kind !== "GENERAL" || !expense.paidAt || expense.cancelledAt || expense.recurringId)
        throw new Error("Solo se admiten devoluciones totales de gastos manuales General pagados.");
      if ((state.financeExpenseReturns ?? []).some((item) => item.expenseId === expense.id))
        throw new Error("Este gasto ya tiene una devolución registrada.");
      if (!Number.isSafeInteger(expense.amountMinor) || expense.amountMinor <= 0 || !expense.paymentMethodCode || expense.paymentMethodCode === "ACCOUNT")
        throw new Error("El pago original del gasto no es coherente.");
      const originalMovementId = (state.financeExpenseMovements ?? {})[expense.id] ?? null;
      if (originalMovementId) {
        const original = state.movements.find((item) => item.id === originalMovementId);
        const originalSession = original && (state.data.cashSession?.id === original.sessionId
          ? state.data.cashSession
          : state.historicalSessions.find((item) => item.id === original.sessionId));
        const originalMethod = original?.paymentMethodCode ? state.data.paymentMethods.find((item) => item.code === original.paymentMethodCode) : undefined;
        if (!original || !originalSession || original.type !== "EXPENSE" || original.amountMinor !== expense.amountMinor || original.paymentMethodCode !== expense.paymentMethodCode || originalMethod?.code === "ACCOUNT" || !originalMethod || state.movements.some((item) => item.referenceId === originalMovementId) || (state.financeExpensePaymentCorrections ?? []).some((item) => item.originalMovementId === originalMovementId))
          throw new Error("El movimiento de pago original no es coherente o ya fue corregido.");
      }
      const method = state.data.paymentMethods.find((item) => item.code === input.paymentMethodCode && item.active && item.code !== "ACCOUNT");
      if (!method) throw new Error("El medio de pago no está disponible.");
      const cash = input.destination === "CASH_SESSION" ? state.data.cashSession : null;
      if (input.destination === "CASH_SESSION" && (!cash || cash.status !== "OPEN"))
        throw new Error("Abrí la caja para registrar la devolución recibida en caja.");
      const before = financeExpenseDto(expense);
      const receivedAt = now();
      const cashMovementId = cash ? uid("movement", state) : null;
      // Keep reversal references untouched; immutable return provenance belongs to the ledger.
      if (cash && cashMovementId) {
        state.movements.push({
          id: cashMovementId, sessionId: cash.id, type: "INCOME",
          amountMinor: expense.amountMinor, affectsCash: method.affectsCash,
          paymentMethodCode: method.code, orderId: null,
          userId: state.data.currentUser.id, reason: `Devolución gasto Finanzas: ${expense.title}`,
          createdAt: receivedAt,
        });
        if (method.affectsCash) {
          cash.expectedAmountMinor += expense.amountMinor;
          cash.cashIncomeMinor = (cash.cashIncomeMinor ?? 0) + expense.amountMinor;
        }
      }
      expense.revision = (expense.revision ?? 0) + 1;
      const returnRecord = {
        id: uid("finance-expense-return", state), expenseId: expense.id,
        expenseTitle: expense.title, expenseCategory: expense.category,
        amountMinor: expense.amountMinor,
        receivedOn: businessDateFromOpening(receivedAt),
        receivedAt,
        destination: input.destination, paymentMethodCode: method.code,
        paymentMethodName: method.name, affectsCash: cash ? method.affectsCash : false,
        cashSessionId: cash?.id ?? null, cashSessionNumber: cash?.number ?? null,
        cashMovementId, originalMovementId, reason,
        operatorUserId: state.data.currentUser.id, authorizerUserId,
        before, after: {} as FinanceExpenseDto,
      };
      (state.financeExpenseReturns ??= []).push(returnRecord);
      const after = financeExpenseDto(expense);
      returnRecord.after = output(after);
      audit(state, "FINANCE_EXPENSE", expense.id, "FINANCE_EXPENSE_RETURN_RECEIVED", reason, "finance.manage");
      const entry = state.audit[0];
      const provenance = { operatorUserId: state.data.currentUser.id, operatorPermission: "finance.manage", authorizerUserId, authorizerPermission: authorizerUserId ? "cash.income" : null, originalMovementId, returnId: returnRecord.id, reason, returnRecord: output(returnRecord) };
      if (entry?.entityId === expense.id && entry.action === "FINANCE_EXPENSE_RETURN_RECEIVED") {
        entry.beforeJson = JSON.stringify({ expense: before, ...provenance });
        entry.afterJson = JSON.stringify({ expense: after, ...provenance });
      }
      const result = financeExpenseDto(expense);
      (state.financeExpensePaymentReceipts ??= {})[receiptKey] = { fingerprint, result };
      save();
      return result;
    },

    async unmarkFinanceExpensePayment(input: UnmarkFinanceExpensePaymentInput) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      const receiptKey = input.idempotencyKey?.trim()
        ? input.idempotencyKey.trim()
        : null;
      const fingerprint = JSON.stringify({
        operation: "unmarkFinanceExpensePayment",
        input: { ...withoutAuthorizerPin(input), idempotencyKey: undefined },
      });
      const receipts = state.financeExpensePaymentReceipts;
      const prior = receiptKey ? receipts?.[receiptKey] : undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      if ((state.financeExpenseReturns ?? []).some((item) => item.expenseId === input.expenseId))
        throw new Error("No se puede desmarcar un pago después de registrar una devolución.");
      const expense = state.financeExpenses?.find((item) => item.id === input.expenseId);
      if (!expense) throw new Error("El gasto no existe.");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (expense.revision ?? 0))
        throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      const reason = input.reason.trim();
      if (!reason || reason.length > 500) throw new Error("Ingresá un motivo válido de hasta 500 caracteres.");
      if (!expense.paidAt || expense.cancelledAt || expense.recurringId || (state.financeExpenseMovements ?? {})[expense.id])
        throw new Error("Solo se pueden desmarcar pagos manuales externos sin movimientos vinculados.");
      const before = financeExpenseDto(expense);
      expense.paidAt = null;
      expense.paymentMethodCode = null;
      expense.revision = (expense.revision ?? 0) + 1;
      (state.financeExpensePaymentRevisionRequired ??= {})[expense.id] = true;
      audit(state, "FINANCE_EXPENSE", expense.id, "FINANCE_EXPENSE_PAYMENT_UNMARKED", reason, "finance.manage");
      const entry = state.audit[0];
      if (entry?.entityId === expense.id && entry.action === "FINANCE_EXPENSE_PAYMENT_UNMARKED") {
        entry.beforeJson = JSON.stringify(before);
        entry.afterJson = JSON.stringify(financeExpenseDto(expense));
      }
      if (receiptKey) (state.financeExpensePaymentReceipts ??= {})[receiptKey] = { fingerprint, result: financeExpenseDto(expense) };
      save();
      return financeExpenseDto(expense);
    },

    async correctFinanceExpenseCashPayment(input: CorrectFinanceExpenseCashPaymentInput) {
      requireFinanceManage();
      const authorizerUserId = requireCashExpenseAuthorizer(input.authorizerPin);
      const receiptKey = input.idempotencyKey?.trim();
      if (!receiptKey) throw new Error("Se requiere una clave de idempotencia.");
      const fingerprint = JSON.stringify({ operation: "correctFinanceExpenseCashPayment", input: { ...input, idempotencyKey: undefined } });
      const receipts = state.financeExpensePaymentReceipts;
      const prior = receiptKey ? receipts?.[receiptKey] : undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      if ((state.financeExpenseReturns ?? []).some((item) => item.expenseId === input.expenseId))
        throw new Error("No se puede corregir un pago después de registrar una devolución.");
      const expense = state.financeExpenses?.find((item) => item.id === input.expenseId);
      if (!expense) throw new Error("El gasto no existe.");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (expense.revision ?? 0)) throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      const reason = input.reason.trim();
      if (!reason || reason.length > 500) throw new Error("Ingresá un motivo válido de hasta 500 caracteres.");
      const movementId = (state.financeExpenseMovements ?? {})[expense.id];
      const movement = movementId ? state.movements.find((item) => item.id === movementId) : undefined;
      const cash = state.data.cashSession;
      const method = movement?.paymentMethodCode ? state.data.paymentMethods.find((item) => item.code === movement.paymentMethodCode) : undefined;
      const consistent = Boolean(
        expense.paidAt && !expense.cancelledAt && !expense.recurringId && movement && cash?.status === "OPEN" && movement.sessionId === cash.id && movement.type === "EXPENSE" && movement.amountMinor === expense.amountMinor && movement.paymentMethodCode === expense.paymentMethodCode && method && method.code !== "ACCOUNT" && !state.movements.some((item) => item.referenceId === movement.id) &&
        !(state.financeExpensePaymentCorrections ?? []).some((item) => item.originalMovementId === movement.id),
      );
      if (!consistent) throw new Error("Solo se pueden corregir pagos manuales completos vinculados a la caja abierta actual y sin corrección previa.");
      if (!movement || !cash || !method) throw new Error("El pago vinculado no es coherente.");
      const before = financeExpenseDto(expense);
      const compensationId = uid("movement", state);
      const correctedAt = now();
      const compensation = {
        id: compensationId, sessionId: cash.id, type: "INCOME" as const,
        amountMinor: movement.amountMinor, affectsCash: movement.affectsCash,
        paymentMethodCode: movement.paymentMethodCode, orderId: null,
        userId: state.data.currentUser.id, reason: `Corrección pago gasto: ${expense.title}`,
        createdAt: correctedAt, referenceId: movement.id,
      };
      state.movements.push(compensation);
      if (movement.affectsCash) {
        cash.expectedAmountMinor += movement.amountMinor;
        cash.cashIncomeMinor = (cash.cashIncomeMinor ?? 0) + movement.amountMinor;
      }
      delete (state.financeExpenseMovements ?? {})[expense.id];
      expense.paidAt = null;
      expense.paymentMethodCode = null;
      expense.revision = (expense.revision ?? 0) + 1;
      (state.financeExpensePaymentRevisionRequired ??= {})[expense.id] = true;
      const correction = {
        id: uid("finance-expense-payment-correction", state), expenseId: expense.id,
        cashSessionId: cash.id, cashSessionNumber: cash.number,
        originalMovementId: movement.id, compensationMovementId: compensation.id,
        amountMinor: movement.amountMinor, paymentMethodCode: method.code,
        paymentMethodName: method.name, affectsCash: movement.affectsCash,
        operatorUserId: state.data.currentUser.id, authorizerUserId,
        reason, correctedAt, before, after: financeExpenseDto(expense),
      };
      (state.financeExpensePaymentCorrections ??= []).push(correction);
      audit(state, "FINANCE_EXPENSE", expense.id, "FINANCE_EXPENSE_CASH_PAYMENT_CORRECTED", reason, "finance.manage");
      const entry = state.audit[0];
      if (entry?.entityId === expense.id && entry.action === "FINANCE_EXPENSE_CASH_PAYMENT_CORRECTED") {
        entry.beforeJson = JSON.stringify({ expense: before, correction, authorizerUserId, authorizerPermission: "cash.expense" });
        entry.afterJson = JSON.stringify({ expense: financeExpenseDto(expense), correction, authorizerUserId, authorizerPermission: "cash.expense" });
      }
      const result = financeExpenseDto(expense);
      (state.financeExpensePaymentReceipts ??= {})[receiptKey] = { fingerprint, result };
      save();
      return result;
    },

    async correctFinanceExpenseClosedCashPayment(input: CorrectFinanceExpenseClosedCashPaymentInput) {
      requireFinanceManage();
      const authorizerUserId = requireCashExpenseAuthorizer(input.authorizerPin);
      const receiptKey = input.idempotencyKey?.trim();
      if (!receiptKey) throw new Error("Se requiere una clave de idempotencia.");
      const fingerprint = JSON.stringify({
        operation: "correctFinanceExpenseClosedCashPayment",
        input: { ...input, idempotencyKey: undefined },
      });
      const receipts = state.financeExpensePaymentReceipts;
      const prior = receiptKey ? receipts?.[receiptKey] : undefined;
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      if (input.confirmedUnpaid !== true)
        throw new Error("Confirmá que el dinero nunca salió y que la obligación sigue pendiente.");
      if ((state.financeExpenseReturns ?? []).some((item) => item.expenseId === input.expenseId))
        throw new Error("No se puede corregir un pago después de registrar una devolución.");
      const expense = state.financeExpenses?.find((item) => item.id === input.expenseId);
      if (!expense) throw new Error("El gasto no existe.");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (expense.revision ?? 0))
        throw new Error("El gasto cambió. Actualizá y volvé a intentar.");
      const reason = input.reason.trim();
      if (!reason || reason.length > 500) throw new Error("Ingresá un motivo válido de hasta 500 caracteres.");
      const movementId = (state.financeExpenseMovements ?? {})[expense.id];
      const movement = movementId ? state.movements.find((item) => item.id === movementId) : undefined;
      const session = movement
        ? [state.data.cashSession, ...state.historicalSessions].find((item) => item?.id === movement.sessionId)
        : undefined;
      const method = movement?.paymentMethodCode ? state.data.paymentMethods.find((item) => item.code === movement.paymentMethodCode) : undefined;
      const consistent = Boolean(
        expense.kind === "GENERAL" && expense.paidAt && !expense.cancelledAt && !expense.recurringId &&
        movement && session?.status === "CLOSED" && movement.type === "EXPENSE" &&
        movement.amountMinor === expense.amountMinor && movement.paymentMethodCode === expense.paymentMethodCode &&
        method && method.code !== "ACCOUNT" &&
        !state.movements.some((item) => item.referenceId === movement.id) &&
        !(state.financeExpensePaymentCorrections ?? []).some((item) => item.originalMovementId === movement.id) &&
        !(state.financeExpenseClosedPaymentCorrections ?? []).some((item) => item.originalMovementId === movement.id),
      );
      if (!consistent) throw new Error("Solo se pueden corregir pagos completos de gastos manuales Generales vinculados a una caja cerrada, sin devolución ni corrección previa.");
      if (!movement || !session || !method) throw new Error("El pago vinculado no es coherente.");

      const before = financeExpenseDto(expense);
      const correctedAt = now();
      delete (state.financeExpenseMovements ?? {})[expense.id];
      expense.paidAt = null;
      expense.paymentMethodCode = null;
      expense.revision = (expense.revision ?? 0) + 1;
      (state.financeExpensePaymentRevisionRequired ??= {})[expense.id] = true;
      const correction = {
        id: uid("finance-expense-closed-payment-correction", state),
        expenseId: expense.id,
        cashSessionId: session.id,
        cashSessionNumber: session.number,
        originalMovementId: movement.id,
        amountMinor: movement.amountMinor,
        paymentMethodCode: method.code,
        paymentMethodName: method.name,
        affectsCash: movement.affectsCash,
        operatorUserId: state.data.currentUser.id,
        authorizerUserId,
        reason,
        correctedAt,
        before,
        after: financeExpenseDto(expense),
      };
      (state.financeExpenseClosedPaymentCorrections ??= []).push(correction);
      audit(state, "FINANCE_EXPENSE", expense.id, "FINANCE_EXPENSE_CLOSED_PAYMENT_CORRECTED", reason, "finance.manage");
      const entry = state.audit[0];
      if (entry?.entityId === expense.id && entry.action === "FINANCE_EXPENSE_CLOSED_PAYMENT_CORRECTED") {
        entry.beforeJson = JSON.stringify({ expense: before, correction, authorizerUserId, authorizerPermission: "cash.expense" });
        entry.afterJson = JSON.stringify({ expense: financeExpenseDto(expense), correction, authorizerUserId, authorizerPermission: "cash.expense" });
      }
      const result = financeExpenseDto(expense);
      (state.financeExpensePaymentReceipts ??= {})[receiptKey] = { fingerprint, result };
      save();
      return result;
    },

    async createFinanceRecurring(input) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      if (
        !input.title.trim() ||
        !input.category.trim() ||
        !["FIXED", "PAYROLL"].includes(input.kind) ||
        !Number.isSafeInteger(input.amountMinor) ||
        input.amountMinor <= 0 ||
        !Number.isInteger(input.dayOfMonth) ||
        input.dayOfMonth < 1 ||
        input.dayOfMonth > 31 ||
        !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.startMonth)
      )
        throw new Error("Completá un gasto fijo válido.");
      if (input.kind === "PAYROLL" && !input.employeeId)
        throw new Error("Seleccioná un empleado para el sueldo fijo.");
      const rule: FinanceRecurringDto = {
        id: uid("finance-recurring", state),
        title: input.title.trim(),
        category: input.category.trim(),
        kind: input.kind,
        amountMinor: input.amountMinor,
        dayOfMonth: input.dayOfMonth,
        startMonth: input.startMonth,
        employeeId: input.employeeId ?? null,
        active: true,
      };
      (state.financeRecurring ??= []).push(rule);
      save();
      return output(rule);
    },

    async stopFinanceRecurring(input) {
      requireFinanceAuthorizer(input.authorizerPin ?? "");
      const rule = state.financeRecurring?.find(
        (item) => item.id === input.recurringId && item.active,
      );
      if (!rule) throw new Error("El gasto fijo no está activo.");
      rule.active = false;
      const now = new Date();
      rule.stopMonth = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1),
      )
        .toISOString()
        .slice(0, 7);
      const today = new Date().toISOString().slice(0, 10);
      state.financeExpenses = state.financeExpenses?.filter(
        (item) =>
          item.recurringId !== rule.id ||
          item.paidAt ||
          item.incurredOn <= today,
      );
      save();
      return output(rule);
    },

    async setFinanceProductCost(input) {
      if (!state.data.currentUser.permissions.includes("finance.manage") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para gestionar costos.");
      if (
        input.unitCostMinor != null &&
        (!Number.isSafeInteger(input.unitCostMinor) || input.unitCostMinor < 0)
      )
        throw new Error("El costo no es válido.");
      productById(input.productId);
      const savedRecipe=(state.productCostRecipes??={})[input.productId];
      if(savedRecipe) savedRecipe.enabled=false;
      if (input.unitCostMinor == null)
        delete (state.financeManualCosts ??= {})[input.productId];
      else
        (state.financeManualCosts ??= {})[input.productId] =
          input.unitCostMinor;
      save();
    },

    async createPurchase(input) {
      requirePin(input.authorizerPin);
      const requestJson = JSON.stringify({
        supplierName: input.supplierName,
        invoiceNumber: input.invoiceNumber ?? null,
        notes: input.notes ?? null,
        items: input.items,
      });
      const receipt = input.idempotencyKey
        ? state.purchaseReceipts[input.idempotencyKey]
        : undefined;
      if (receipt) {
        if (receipt.requestJson !== requestJson)
          throw new Error(
            "La clave de idempotencia fue reutilizada con datos diferentes.",
          );
        const previous = receipt.result ?? state.purchases.find(
          (purchase) => purchase.id === receipt.purchaseId,
        );
        if (previous) return output(previous);
      }
      const supplierName = input.supplierName.trim();
      if (supplierName.length < 2)
        throw new Error("Ingresá el proveedor de la compra.");
      if (!input.items.length || input.items.length > 100)
        throw new Error("La compra debe tener entre 1 y 100 productos.");
      if (
        new Set(input.items.map((item) => item.productId)).size !==
        input.items.length
      )
        throw new Error(
          "Cada producto puede aparecer una sola vez por compra.",
        );
      const before = clone(state);
      try {
        let totalMinor = 0;
        const items = input.items.map((item) => {
          if (
            !Number.isSafeInteger(item.quantityMinor) ||
            item.quantityMinor <= 0 ||
            !Number.isSafeInteger(item.unitCostMinor) ||
            item.unitCostMinor < 0
          )
            throw new Error("Un ítem de la compra no es válido.");
          const product = productById(item.productId);
          if (!product.active)
            throw new Error(`El producto ${product.name} está inactivo.`);
            if (product.comboDefinition)
              throw new Error("Registrá la compra de los componentes, no del combo.");
          const stockBeforeMinor = product.stockMinor ?? 0;
          const stockAfterMinor = stockBeforeMinor + item.quantityMinor;
          const lineTotalMinor = Math.round(
            (item.quantityMinor * item.unitCostMinor) / 1000,
          );
          if (
            !Number.isSafeInteger(stockAfterMinor) ||
            !Number.isSafeInteger(lineTotalMinor) ||
            !Number.isSafeInteger(totalMinor + lineTotalMinor)
          )
            throw new Error("La compra excede el rango permitido.");
          product.stockMinor = stockAfterMinor;
          totalMinor += lineTotalMinor;
          return {
            id: uid("purchase-item", state),
            productId: product.id,
            productName: product.name,
            quantityMinor: item.quantityMinor,
            unitCostMinor: item.unitCostMinor,
            lineTotalMinor,
            stockBeforeMinor,
            stockAfterMinor,
          };
        });
        const purchase: PurchaseDto = {
          id: uid("purchase", state),
          supplierName,
          invoiceNumber: input.invoiceNumber?.trim() || null,
          notes: input.notes?.trim() || null,
          totalMinor,
          createdByUserId: state.data.currentUser.id,
          createdByUserName: state.data.currentUser.fullName,
          createdAt: now(),
          items,
        };
        state.purchases.unshift(purchase);
        if (input.idempotencyKey)
          state.purchaseReceipts[input.idempotencyKey] = {
            purchaseId: purchase.id,
            requestJson,
            result: output(purchase),
          };
        audit(
          state,
          "PURCHASE",
          purchase.id,
          "PURCHASE_CREATED",
          purchase.notes,
          "purchases.manage",
        );
        save();
        return output(purchase);
      } catch (error) {
        restore(before);
        throw error;
      }
    },

    async cancelPurchase(input: CancelPurchaseInput) {
      if (!state.data.currentUser.permissions.includes("purchases.manage") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para modificar compras.");
      requirePin(input.authorizerPin);
      const key = input.idempotencyKey?.trim() || globalThis.crypto?.randomUUID?.() || `${Date.now()}`;
      const fingerprint = JSON.stringify({ operation: "cancelPurchase", input: { ...input, idempotencyKey: undefined } });
      const prior = state.purchaseCancellationReceipts?.[key];
      if (prior) { if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes."); return output(prior.result); }
      const purchase = state.purchases.find((row) => row.id === input.purchaseId); if (!purchase) throw new Error("La compra no existe.");
      if ((purchase.revision ?? 0) !== input.expectedRevision) throw new Error("La compra cambió. Actualizá y volvé a intentar.");
      if (purchase.cancelledAt) throw new Error("La compra ya está anulada.");
      const reason = typeof input.reason === "string" ? input.reason.trim() : ""; if (!reason || reason.length > 500) throw new Error("Indicá un motivo de hasta 500 caracteres.");
      const authorized = state.data.users.find((user) => user.active && (user.permissions.includes("purchases.manage") || user.permissions.includes("*")));
      if (!authorized) throw new Error("No hay un usuario con permiso para autorizar compras.");
      const snapshot = clone(state);
      try {
        const before = projectPurchase(purchase); const nowAt = now(); purchase.cancelledAt = nowAt; purchase.cancellationReason = reason; purchase.revision = input.expectedRevision + 1;
        (state.purchaseCancellations ??= []).push({ id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`, purchaseId: purchase.id, purchaseRevision: purchase.revision, reason, createdAt: nowAt, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id });
        const result = projectPurchase(purchase); (state.purchaseCancellationReceipts ??= {})[key] = { fingerprint, result };
        audit(state, "PURCHASE", purchase.id, "PURCHASE_CANCELLED", reason, "purchases.manage");
        const entry = state.audit[0]; if (entry?.entityId === purchase.id) { entry.authorizerName = authorized.fullName; entry.beforeJson = JSON.stringify(before); entry.afterJson = JSON.stringify(result); }
        save(); return output(result);
      } catch (error) { restore(snapshot); throw error; }
    },

    async correctPurchaseItemProduct(input: CorrectPurchaseItemProductInput) {
      if (!state.data.currentUser.permissions.includes("purchases.manage") && !state.data.currentUser.permissions.includes("*")) throw new Error("No tenés permiso para modificar compras.");
      requirePin(input.authorizerPin);
      const key = input.idempotencyKey?.trim() || globalThis.crypto?.randomUUID?.() || `${Date.now()}`;
      const fingerprint = JSON.stringify({ operation: "correctPurchaseItemProduct", input: { ...input, idempotencyKey: undefined } });
      const prior = state.purchaseItemProductCorrectionReceipts?.[key]; if (prior) { if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes."); return output(prior.result); }
      const purchase = state.purchases.find((row) => row.id === input.purchaseId); if (!purchase) throw new Error("La compra no existe.");
      if ((purchase.revision ?? 0) !== input.expectedRevision) throw new Error("La compra cambió. Actualizá y volvé a intentar.");
      if (purchase.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
      const item = purchase.items.find((row) => row.id === input.purchaseItemId); if (!item) throw new Error("El producto no pertenece a esta compra.");
      const product = state.data.products.find((row) => row.id === input.productId && row.active); if (!product) throw new Error("El producto no existe o está inactivo.");
      const prev = latestPurchaseProductCorrection(purchase.id, item.id); const previousProductId = prev?.correctedProductId ?? item.productId;
      const previousProductName = prev?.correctedProductName ?? item.productName; if (previousProductId === product.id) throw new Error("El producto elegido ya es el vigente.");
      const reason = typeof input.reason === "string" ? input.reason.trim() : ""; if (!reason || reason.length > 500) throw new Error("Indicá un motivo de hasta 500 caracteres.");
      const authorized = state.data.users.find((user) => user.active && (user.permissions.includes("purchases.manage") || user.permissions.includes("*"))); if (!authorized) throw new Error("No hay un usuario con permiso para autorizar compras.");
      const snapshot = clone(state);
      try {
        const before = projectPurchase(purchase); const revision = input.expectedRevision + 1;
        (state.purchaseItemProductCorrections ??= []).push({ id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}`, purchaseId: purchase.id, purchaseItemId: item.id, previousProductId, previousProductName, correctedProductId: product.id, correctedProductName: product.name, purchaseRevision: revision, reason, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id, createdAt: now() });
        purchase.revision = revision; const result = projectPurchase(purchase); (state.purchaseItemProductCorrectionReceipts ??= {})[key] = { fingerprint, result };
        audit(state, "PURCHASE", purchase.id, "PURCHASE_ITEM_PRODUCT_CORRECTED", reason, "purchases.manage");
        const entry = state.audit[0]; if (entry?.entityId === purchase.id) { entry.authorizerName = authorized.fullName; entry.beforeJson = JSON.stringify(before); entry.afterJson = JSON.stringify(result); }
        save(); return output(result);
      } catch (error) { restore(snapshot); throw error; }
    },

    async correctPurchaseItemCost(input: CorrectPurchaseItemCostInput) {
      const canManage = state.data.currentUser.permissions.includes("purchases.manage") || state.data.currentUser.permissions.includes("*");
      if (!canManage) throw new Error("No tenés permiso para modificar compras.");
      requirePin(input.authorizerPin);
      const authorized = state.data.users.find((user) => user.active && (user.permissions.includes("purchases.manage") || user.permissions.includes("*")));
      if (!authorized) throw new Error("No hay un usuario con permiso para autorizar compras.");
      const receiptKey = input.idempotencyKey?.trim() || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const fingerprint = JSON.stringify({ operation: "correctPurchaseItemCost", input: { ...input, idempotencyKey: undefined } });
      const previousReceipt = state.purchaseItemCostCorrectionReceipts?.[receiptKey];
      if (previousReceipt) {
        if (previousReceipt.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(previousReceipt.result);
      }
      const purchase = state.purchases.find((row) => row.id === input.purchaseId);
      if (!purchase) throw new Error("La compra no existe.");
      if (purchase.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
      const revision = purchase.revision ?? 0;
      if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== revision)
        throw new Error("La compra cambió. Actualizá y volvé a intentar.");
      if (!Number.isSafeInteger(input.unitCostMinor) || input.unitCostMinor < 0)
        throw new Error("El costo unitario no es válido.");
      const reason = typeof input.reason === "string" ? input.reason.trim() : "";
      if (!reason || reason.length > 500) throw new Error("Indicá un motivo de hasta 500 caracteres.");
      const item = purchase.items.find((row) => row.id === input.purchaseItemId);
      if (!item) throw new Error("El producto no pertenece a esta compra.");
      if (purchase.items.some((row) => !Number.isSafeInteger(effectivePurchaseQuantity(purchase.id, row)) || effectivePurchaseQuantity(purchase.id, row) <= 0))
        throw new Error("La cantidad efectiva de la compra no es válida.");
      const previousUnitCostMinor = effectivePurchaseItemCost(purchase.id, item);
      if (previousUnitCostMinor === input.unitCostMinor) throw new Error("El costo unitario no cambia.");
      const quantityMinor = effectivePurchaseQuantity(purchase.id, item);
      const previousLineTotalMinor = effectivePurchaseLineTotal(purchase.id, item);
      const rounded = (BigInt(quantityMinor) * BigInt(input.unitCostMinor) + 500n) / 1000n;
      if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("La compra excede el rango permitido.");
      const correctedLineTotalMinor = Number(rounded);
      const correctedTotal = purchase.items.reduce((sum, row) => {
        const line = row.id === item.id ? correctedLineTotalMinor : effectivePurchaseLineTotal(purchase.id, row);
        return sum + BigInt(line);
      }, 0n);
      if (correctedTotal > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("La compra excede el rango permitido.");
      const snapshot = clone(state);
      try {
        const beforeCorrection = projectPurchase(purchase);
        // Keep old creation replays pinned to the immutable original purchase.
        for (const receipt of Object.values(state.purchaseReceipts))
          if (receipt.purchaseId === purchase.id && !receipt.result) receipt.result = output(purchase);
        const nextRevision = revision + 1;
        (state.purchaseItemCostCorrections ??= []).push({
          id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          purchaseId: purchase.id, purchaseItemId: item.id,
          previousUnitCostMinor, correctedUnitCostMinor: input.unitCostMinor,
          previousLineTotalMinor,
          correctedLineTotalMinor, purchaseRevision: nextRevision,
          reason, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id, createdAt: now(),
        });
        purchase.revision = nextRevision;
        const result = projectPurchase(purchase);
        (state.purchaseItemCostCorrectionReceipts ??= {})[receiptKey] = { fingerprint, result };
        audit(state, "PURCHASE", purchase.id, "PURCHASE_ITEM_COST_CORRECTED", reason, "purchases.manage");
        const entry = state.audit[0];
        if (entry?.entityId === purchase.id && entry.action === "PURCHASE_ITEM_COST_CORRECTED") {
          entry.authorizerName = authorized.fullName;
          entry.beforeJson = JSON.stringify({ ...beforeCorrection, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id });
          entry.afterJson = JSON.stringify({ ...result, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id });
        }
        save();
        return output(result);
      } catch (error) {
        restore(snapshot);
        throw error;
      }
    },

    async correctPurchaseItemQuantity(input: CorrectPurchaseItemQuantityInput) {
      const canManage = state.data.currentUser.permissions.includes("purchases.manage") || state.data.currentUser.permissions.includes("*");
      if (!canManage) throw new Error("No tenés permiso para modificar compras.");
      requirePin(input.authorizerPin);
      const authorized = state.data.users.find((user) => user.active && (user.permissions.includes("purchases.manage") || user.permissions.includes("*")));
      if (!authorized) throw new Error("No hay un usuario con permiso para autorizar compras.");
      const receiptKey = input.idempotencyKey?.trim() || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const fingerprint = JSON.stringify({ operation: "correctPurchaseItemQuantity", input: { ...input, idempotencyKey: undefined } });
      const previousReceipt = state.purchaseItemQuantityCorrectionReceipts?.[receiptKey];
      if (previousReceipt) {
        if (previousReceipt.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(previousReceipt.result);
      }
      const purchase = state.purchases.find((row) => row.id === input.purchaseId);
      if (!purchase) throw new Error("La compra no existe.");
      if (purchase.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
      if (purchase.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
      const revision = purchase.revision ?? 0;
      if (!Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== revision)
        throw new Error("La compra cambió. Actualizá y volvé a intentar.");
      if (!Number.isSafeInteger(input.quantityMinor) || input.quantityMinor <= 0)
        throw new Error("La cantidad debe ser un entero positivo dentro del rango permitido.");
      const reason = typeof input.reason === "string" ? input.reason.trim() : "";
      if (!reason || reason.length > 500) throw new Error("Indicá un motivo de hasta 500 caracteres.");
      const item = purchase.items.find((row) => row.id === input.purchaseItemId);
      if (!item) throw new Error("El producto no pertenece a esta compra.");
      const previousQuantityMinor = effectivePurchaseQuantity(purchase.id, item);
      if (!Number.isSafeInteger(previousQuantityMinor) || previousQuantityMinor <= 0)
        throw new Error("La cantidad efectiva original no es válida.");
      if (previousQuantityMinor === input.quantityMinor) throw new Error("La cantidad no cambia.");
      if (purchase.items.some((row) => !Number.isSafeInteger(effectivePurchaseQuantity(purchase.id, row)) || effectivePurchaseQuantity(purchase.id, row) <= 0))
        throw new Error("La cantidad efectiva de la compra no es válida.");
      const unitCostMinor = effectivePurchaseItemCost(purchase.id, item);
      if (!Number.isSafeInteger(unitCostMinor) || unitCostMinor < 0)
        throw new Error("El costo efectivo original no es válido.");
      const previousLineTotalMinor = effectivePurchaseLineTotal(purchase.id, item);
      const rounded = (BigInt(input.quantityMinor) * BigInt(unitCostMinor) + 500n) / 1000n;
      if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("La compra excede el rango permitido.");
      const correctedLineTotalMinor = Number(rounded);
      let correctedTotal = 0n;
      for (const row of purchase.items) {
        const line = row.id === item.id ? correctedLineTotalMinor : effectivePurchaseLineTotal(purchase.id, row);
        if (!Number.isSafeInteger(line) || line < 0) throw new Error("La compra excede el rango permitido.");
        correctedTotal += BigInt(line);
        if (correctedTotal > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("La compra excede el rango permitido.");
      }
      const snapshot = clone(state);
      try {
        const beforeCorrection = projectPurchase(purchase);
        // Keep creation replays at the immutable received-quantity snapshot.
        for (const receipt of Object.values(state.purchaseReceipts))
          if (receipt.purchaseId === purchase.id && !receipt.result) receipt.result = output(purchase);
        const nextRevision = revision + 1;
        (state.purchaseItemQuantityCorrections ??= []).push({
          id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          purchaseId: purchase.id, purchaseItemId: item.id,
          previousQuantityMinor, correctedQuantityMinor: input.quantityMinor,
          unitCostMinor, previousLineTotalMinor, correctedLineTotalMinor,
          purchaseRevision: nextRevision, reason,
          operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id, createdAt: now(),
        });
        purchase.revision = nextRevision;
        const result = projectPurchase(purchase);
        (state.purchaseItemQuantityCorrectionReceipts ??= {})[receiptKey] = { fingerprint, result };
        audit(state, "PURCHASE", purchase.id, "PURCHASE_ITEM_QUANTITY_CORRECTED", reason, "purchases.manage");
        const entry = state.audit[0];
        if (entry?.entityId === purchase.id && entry.action === "PURCHASE_ITEM_QUANTITY_CORRECTED") {
          entry.authorizerName = authorized.fullName;
          entry.beforeJson = JSON.stringify({ ...beforeCorrection, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id });
          entry.afterJson = JSON.stringify({ ...result, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id });
        }
        save();
        return output(result);
      } catch (error) {
        restore(snapshot);
        throw error;
      }
    },

    async correctPurchaseMetadata(input) {
      const requirePurchaseManager = () => {
        if (!state.data.currentUser.permissions.includes("purchases.manage") && !state.data.currentUser.permissions.includes("*"))
          throw new Error("No tenés permiso para modificar compras.");
      };
      const authorized = state.data.users.find((user) => user.active && (user.permissions.includes("purchases.manage") || user.permissions.includes("*")));
      requirePurchaseManager();
      requirePin(input.authorizerPin);
      if (!authorized) throw new Error("No hay un usuario con permiso para autorizar compras.");
      const receiptKey = input.idempotencyKey?.trim() || crypto.randomUUID();
      const fingerprint = JSON.stringify({ operation: "correctPurchaseMetadata", input: { ...input, idempotencyKey: undefined } });
      const receipts = state.purchaseMetadataCorrectionReceipts ?? {};
      const prior = receipts[receiptKey];
      if (prior) {
        if (prior.fingerprint !== fingerprint) throw new Error("La clave de idempotencia fue reutilizada con datos diferentes.");
        return output(prior.result);
      }
      const purchase = state.purchases.find((row) => row.id === input.purchaseId);
      if (!purchase) throw new Error("La compra no existe.");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || input.expectedRevision !== (purchase.revision ?? 0))
        throw new Error("La compra cambió. Actualizá y volvé a intentar.");
      if (typeof input.supplierName !== "string" || typeof input.reason !== "string" ||
          (input.invoiceNumber !== undefined && input.invoiceNumber !== null && typeof input.invoiceNumber !== "string") ||
          (input.notes !== undefined && input.notes !== null && typeof input.notes !== "string"))
        throw new Error("Completá proveedor, motivo y datos válidos para corregir la compra.");
      const supplierName = input.supplierName.trim();
      const reason = input.reason.trim();
      const invoiceNumber = input.invoiceNumber === undefined ? purchase.invoiceNumber : input.invoiceNumber?.trim() || null;
      const notes = input.notes === undefined ? purchase.notes : input.notes?.trim() || null;
      if (!supplierName || supplierName.length > 160 || (input.invoiceNumber?.length ?? 0) > 160 || (input.notes?.length ?? 0) > 1000 || !reason || reason.length > 500)
        throw new Error("Completá proveedor, motivo y datos válidos para corregir la compra.");
      const snapshot = clone(state);
      const purchaseIndex = state.purchases.indexOf(purchase);
      const before = output(projectPurchase(purchase));
      const after = { ...purchase, supplierName, invoiceNumber, notes, revision: (purchase.revision ?? 0) + 1 };
      try {
        // Preserve legacy creation receipts before replacing this purchase: older
        // receipts only point at purchaseId and otherwise would replay corrected data.
        for (const receipt of Object.values(state.purchaseReceipts)) {
          if (receipt.purchaseId === purchase.id && !receipt.result) receipt.result = output(purchase);
        }
        state.purchases[purchaseIndex] = after;
        const projectedAfter = projectPurchase(after);
        (state.purchaseMetadataCorrectionReceipts ??= {})[receiptKey] = { fingerprint, result: projectedAfter };
        audit(state, "PURCHASE", purchase.id, "PURCHASE_METADATA_CORRECTED", reason, "purchases.manage");
        const entry = state.audit[0];
        if (entry?.entityId === purchase.id && entry.action === "PURCHASE_METADATA_CORRECTED") {
          entry.authorizerName = authorized.fullName;
          entry.beforeJson = JSON.stringify({ ...before, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id });
          entry.afterJson = JSON.stringify({ ...projectedAfter, operatorUserId: state.data.currentUser.id, authorizerUserId: authorized.id });
        }
        save();
      } catch (error) {
        restore(snapshot);
        throw error;
      }
      return output(projectPurchase(after));
    },

    async adjustStock(input) {
      requirePin(input.authorizerPin);
      if (!Number.isSafeInteger(input.newStockMinor) || input.newStockMinor < 0)
        throw new Error("El stock no es válido.");
      const product = productById(input.productId);
      if (product.comboDefinition) throw new Error("Un combo no puede tener stock propio; ajustá el stock de sus componentes.");
      product.stockMinor = input.newStockMinor;
      audit(
        state,
        "PRODUCT",
        product.id,
        "STOCK_AJUSTADO",
        input.reason,
        "stock.adjust",
      );
      save();
      return output(product);
    },

    async createUser(input) {
      requirePin(input.authorizerPin);
      if (!/^\d{4,6}$/.test(input.pin))
        throw new Error("El PIN debe tener entre 4 y 6 dígitos.");
      const staffNumber =
        input.staffNumber ?? nextAvailableStaffNumber(state.data.users);
      if (
        state.data.users.some(
          (candidate) => candidate.staffNumber === staffNumber,
        )
      )
        throw new Error(`El número de usuario ${staffNumber} ya está ocupado.`);
      const user: UserDto = {
        id: uid("user", state),
        staffNumber,
        fullName: input.fullName.trim(),
        roleCode: input.roleCode,
        roleName: roleName(input.roleCode),
        permissions: [],
        active: true,
      };
      state.data.users.push(user);
      audit(state, "USER", user.id, "USUARIO_CREADO", null, "users.manage");
      save();
      return output(user);
    },

    async createDriver(input) {
      requirePin(input.authorizerPin);
      if (!input.fullName.trim())
        throw new Error("Ingresá el nombre del repartidor.");
      const staffNumber =
        input.staffNumber ?? nextAvailableStaffNumber(state.data.users);
      if (
        !Number.isInteger(staffNumber) ||
        staffNumber <= 0 ||
        staffNumber > 9999
      ) {
        throw new Error(
          "El número de usuario debe ser un entero entre 1 y 9999.",
        );
      }
      if (state.data.users.some((user) => user.staffNumber === staffNumber)) {
        throw new Error(`El número de usuario ${staffNumber} ya está ocupado.`);
      }
      const user: UserDto = {
        id: uid("driver", state),
        staffNumber,
        fullName: input.fullName.trim(),
        roleCode: "DELIVERY_DRIVER",
        roleName: "Repartidor",
        permissions: ["deliveries.view"],
        active: true,
      };
      state.data.users.push(user);
      audit(state, "USER", user.id, "DRIVER_CREATED", null, "users.manage");
      save();
      return output(user);
    },

    async updateUser(input) {
      requirePin(input.authorizerPin);
      const user = state.data.users.find(
        (candidate) => candidate.id === input.userId,
      );
      if (!user) throw new Error("No se encontró el usuario.");
      const staffNumber = input.staffNumber ?? user.staffNumber;
      if (
        state.data.users.some(
          (candidate) =>
            candidate.id !== input.userId &&
            candidate.staffNumber === staffNumber,
        )
      )
        throw new Error(`El número de usuario ${staffNumber} ya está ocupado.`);
      if (
        user.roleCode === "DELIVERY_DRIVER" &&
        (!input.active || input.roleCode !== "DELIVERY_DRIVER")
      ) {
        const activeDeliveries = state.data.orders.filter(
          (order) =>
            order.driverUserId === user.id &&
            order.type === "DELIVERY" &&
            order.lifecycleStatus === "CONFIRMED" &&
            order.cashSessionCreatedId === state.data.cashSession?.id &&
            state.data.cashSession?.status === "OPEN" &&
            !["DELIVERED", "CANCELLED"].includes(order.operationalStatus),
        );
        if (activeDeliveries.length)
          throw new Error(
            `El repartidor tiene ${activeDeliveries.length} envío(s) activo(s): ${activeDeliveries.map((order) => `#${order.number}`).join(", ")}. Reasignalos antes de desactivarlo o cambiar su rol.`,
          );
      }
      user.roleCode = input.roleCode;
      user.roleName = roleName(input.roleCode);
      user.staffNumber = staffNumber;
      user.active = input.active;
      audit(
        state,
        "USER",
        user.id,
        "USUARIO_ACTUALIZADO",
        input.reason,
        "users.manage",
      );
      save();
      return output(user);
    },

    async deleteUser(input) {
      requirePin(input.authorizerPin);
      const index = state.data.users.findIndex(
        (candidate) => candidate.id === input.userId,
      );
      if (index < 0) throw new Error("No se encontró el usuario.");
      if (state.data.users[index]?.id === "user-admin")
        throw new Error(
          "El administrador operativo inicial no puede eliminarse.",
        );
      const [deleted] = state.data.users.splice(index, 1);
      audit(
        state,
        "USER",
        input.userId,
        "USER_DELETED",
        input.reason,
        "users.manage",
      );
      save();
      return output({ deleted: Boolean(deleted) as true });
    },

    async settleDelivery(input) {
      if (!input.ledgerIds.length)
        throw new Error("Seleccioná al menos una liquidación.");
      if (new Set(input.ledgerIds).size !== input.ledgerIds.length)
        throw new Error("La selección contiene liquidaciones repetidas.");
      if (!input.reason.trim())
        throw new Error("La liquidación requiere un motivo.");
      if (!state.data.cashSession || state.data.cashSession.status !== "OPEN")
        throw new Error("Abrí una caja antes de liquidar repartos.");
      requirePin(input.authorizerPin);
      const selected = input.ledgerIds.map((id) => {
        const ledger = state.data.deliveryLedger.find(
          (candidate) => candidate.id === id && candidate.status === "PENDING",
        );
        if (!ledger) throw new Error("La liquidación ya no está pendiente.");
        return ledger;
      });
      const methodCode = input.paymentMethodCode ?? "CASH";
      if (!methodCode.trim())
        throw new Error("Seleccioná un medio de pago válido.");
      if (methodCode === "ACCOUNT")
        throw new Error("Cuenta corriente no puede usarse para liquidar repartos.");
      const method = state.data.paymentMethods.find((item) => item.code === methodCode && item.active);
      if (!method)
        throw new Error(`El medio de pago ${methodCode} no está disponible.`);
      const incomingMinor = selected
        .filter((ledger) => ledger.direction === "DRIVER_OWES_BUSINESS")
        .reduce((total, ledger) => total + ledger.amountDueMinor, 0);
      const outgoingMinor = selected
        .filter((ledger) => ledger.direction === "BUSINESS_OWES_DRIVER")
        .reduce((total, ledger) => total + ledger.amountDueMinor, 0);
      if (method.affectsCash && outgoingMinor > state.data.cashSession.expectedAmountMinor + incomingMinor)
        throw new Error(
          "La caja no tiene efectivo suficiente para pagar esta rendición.",
        );
      const timestamp = now();
      if (method.affectsCash) {
        state.data.cashSession.expectedAmountMinor += incomingMinor - outgoingMinor;
        state.data.cashSession.cashIncomeMinor = (state.data.cashSession.cashIncomeMinor ?? 0) + incomingMinor;
        state.data.cashSession.cashExpenseMinor = (state.data.cashSession.cashExpenseMinor ?? 0) + outgoingMinor;
      }
      for (const ledger of selected) {
        const movementType = ledger.direction === "DRIVER_OWES_BUSINESS" ? "INCOME" : "EXPENSE";
        const driverName = state.data.users.find((user) => user.id === ledger.driverUserId)?.fullName;
        state.movements.push({
          id: uid("movement", state), sessionId: state.data.cashSession.id,
          type: movementType, amountMinor: ledger.amountDueMinor,
          affectsCash: method.affectsCash, paymentMethodCode: method.code,
          orderId: ledger.orderId, userId: state.data.currentUser.id,
          reason: driverName ? `Liquidación de reparto (${driverName}): ${input.reason.trim()}` : `Liquidación de reparto: ${input.reason.trim()}`,
          createdAt: timestamp,
        });
        ledger.status = "SETTLED";
        ledger.settledAmountMinor = ledger.amountDueMinor;
        ledger.settledAt = timestamp;
      }
      audit(
        state,
        "DELIVERY_LEDGER",
        input.ledgerIds.join(","),
        "RENDICION_LIQUIDADA",
        input.reason.trim(),
        "delivery.settle",
      );
      save();
      return output(selected);
    },

    async configureTables({ count }) {
      if (!Number.isInteger(count) || count < 1 || count > 200)
        throw new Error("La cantidad de mesas debe estar entre 1 y 200.");
      for (let number = 1; number <= count; number += 1)
        await this.ensureTable({ number });
      for (const table of state.data.tables)
        if (table.number > count && !table.currentOrderId) table.active = false;
      audit(state, "RESTAURANT_TABLE", "configuration", "MESAS_CONFIGURADAS");
      save();
      return output(state.data.tables);
    },

    async createTableSector(input) {
      const name = input.name.trim();
      if (name.length < 2 || name.length > 60)
        throw new Error("El sector debe tener entre 2 y 60 caracteres.");
      if (
        state.data.tableSectors.some(
          (sector) =>
            sector.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
        )
      )
        throw new Error("Ya existe un sector con ese nombre.");
      const sector = {
        id: uid("sector", state),
        name,
        sortOrder:
          Math.max(
            0,
            ...state.data.tableSectors.map((item) => item.sortOrder),
          ) + 1,
      };
      state.data.tableSectors.push(sector);
      save();
      return output(sector);
    },

    async updateTableSector(input) {
      const sector = state.data.tableSectors.find(
        (candidate) => candidate.id === input.sectorId,
      );
      if (!sector) throw new Error("El sector no existe.");
      const name = input.name.trim();
      if (name.length < 2 || name.length > 60)
        throw new Error("El sector debe tener entre 2 y 60 caracteres.");
      if (
        state.data.tableSectors.some(
          (candidate) =>
            candidate.id !== sector.id &&
            candidate.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
        )
      )
        throw new Error("Ya existe un sector con ese nombre.");
      sector.name = name;
      sector.sortOrder = input.sortOrder ?? sector.sortOrder;
      save();
      return output(sector);
    },

    async deleteTableSector(input) {
      if (state.data.tableSectors.length <= 1)
        throw new Error("El salón debe conservar al menos un sector.");
      const index = state.data.tableSectors.findIndex(
        (sector) => sector.id === input.sectorId,
      );
      if (index < 0) throw new Error("El sector no existe.");
      const [removed] = state.data.tableSectors.splice(index, 1);
      const fallback = state.data.tableSectors[0]!;
      for (const table of state.data.tables)
        if (table.sectorId === input.sectorId) table.sectorId = fallback.id;
      state.data.floorPlanShapes = state.data.floorPlanShapes.filter(
        (shape) => shape.sectorId !== input.sectorId,
      );
      audit(
        state,
        "TABLE_SECTOR",
        input.sectorId,
        "SECTOR_ELIMINADO",
        `Las mesas de ${removed?.name ?? "sector"} pasaron a ${fallback.name}`,
        "tables.manage",
      );
      save();
      return { deleted: true as const, fallbackSectorId: fallback.id };
    },

    async createFloorPlanShape(input) {
      if (
        !state.data.tableSectors.some((sector) => sector.id === input.sectorId)
      )
        throw new Error("El sector seleccionado no existe.");
      validateFloorPlanShapeInput(input);
      const shape: FloorPlanShapeDto = {
        id: uid("floor-shape", state),
        sectorId: input.sectorId,
        kind: input.kind,
        label: input.label?.trim() || null,
        color: input.color.toUpperCase(),
        points: input.points ?? [],
        strokeColor: (input.strokeColor ?? input.color).toUpperCase(),
        strokeWidth: input.strokeWidth ?? 2,
        fillOpacity: input.fillOpacity ?? 1,
        layoutX: input.layoutX,
        layoutY: input.layoutY,
        layoutWidth: input.layoutWidth,
        layoutHeight: input.layoutHeight,
        sortOrder:
          Math.max(
            0,
            ...state.data.floorPlanShapes
              .filter((item) => item.sectorId === input.sectorId)
              .map((item) => item.sortOrder),
          ) + 1,
      };
      state.data.floorPlanShapes.push(shape);
      save();
      return output(shape);
    },

    async updateFloorPlanShape(input) {
      const shape = state.data.floorPlanShapes.find(
        (candidate) => candidate.id === input.shapeId,
      );
      if (!shape) throw new Error("La figura no existe.");
      if (
        !state.data.tableSectors.some((sector) => sector.id === input.sectorId)
      )
        throw new Error("El sector seleccionado no existe.");
      const next = {
        ...input,
        points: input.points ?? shape.points,
        strokeColor: input.strokeColor ?? shape.strokeColor,
        strokeWidth: input.strokeWidth ?? shape.strokeWidth,
        fillOpacity: input.fillOpacity ?? shape.fillOpacity,
      };
      validateFloorPlanShapeInput(next);
      Object.assign(shape, {
        sectorId: input.sectorId,
        kind: input.kind,
        label: input.label?.trim() || null,
        color: input.color.toUpperCase(),
        points: next.points,
        strokeColor: next.strokeColor.toUpperCase(),
        strokeWidth: next.strokeWidth,
        fillOpacity: next.fillOpacity,
        layoutX: input.layoutX,
        layoutY: input.layoutY,
        layoutWidth: input.layoutWidth,
        layoutHeight: input.layoutHeight,
        sortOrder: input.sortOrder ?? shape.sortOrder,
      });
      save();
      return output(shape);
    },

    async deleteFloorPlanShape(input) {
      const index = state.data.floorPlanShapes.findIndex(
        (shape) => shape.id === input.shapeId,
      );
      if (index < 0) throw new Error("La figura no existe.");
      state.data.floorPlanShapes.splice(index, 1);
      save();
      return { deleted: true as const };
    },

    async updateTable(input) {
      const table = state.data.tables.find(
        (candidate) => candidate.id === input.tableId,
      );
      if (!table) throw new Error("La mesa no existe.");
      if (!input.active && table.currentOrderId)
        throw new Error("No se puede desactivar una mesa ocupada.");
      if (
        state.data.tables.some(
          (candidate) =>
            candidate.id !== table.id && candidate.number === input.number,
        )
      )
        throw new Error("Ya existe otra mesa con ese número.");
      const sectorId = input.sectorId ?? table.sectorId;
      if (!state.data.tableSectors.some((sector) => sector.id === sectorId))
        throw new Error("El sector seleccionado no existe.");
      const layout = {
        x: input.layoutX ?? table.layoutX,
        y: input.layoutY ?? table.layoutY,
        width: input.layoutWidth ?? table.layoutWidth,
        height: input.layoutHeight ?? table.layoutHeight,
      };
      if (
        ![layout.x, layout.y, layout.width, layout.height].every(
          Number.isFinite,
        ) ||
        layout.x < 0 ||
        layout.y < 0 ||
        layout.width < 6 ||
        layout.width > 40 ||
        layout.height < 7 ||
        layout.height > 40 ||
        layout.x + layout.width > 100 ||
        layout.y + layout.height > 100
      )
        throw new Error("La posición o el tamaño de la mesa no es válido.");
      const shape = input.shape ?? table.shape;
      if (!["ROUND", "SQUARE", "RECTANGLE"].includes(shape))
        throw new Error("La forma de la mesa no es válida.");
      Object.assign(table, {
        number: input.number,
        name: input.name?.trim() || null,
        active: input.active,
        sortOrder: input.sortOrder ?? table.sortOrder,
        sectorId,
        layoutX: layout.x,
        layoutY: layout.y,
        layoutWidth: layout.width,
        layoutHeight: layout.height,
        shape,
      });
      state.data.tables.sort((left, right) => left.number - right.number);
      audit(state, "RESTAURANT_TABLE", table.id, "MESA_ACTUALIZADA");
      save();
      return output(table);
    },

    async deleteTable({ tableId }) {
      if (
        !state.data.currentUser.permissions.includes("tables.manage") &&
        !state.data.currentUser.permissions.includes("*")
      )
        throw new Error("El usuario no tiene permiso para esta operación.");
      const table = state.data.tables.find(
        (candidate) => candidate.id === tableId,
      );
      if (!table) throw new Error("La mesa no existe.");
      const order = table.currentOrderId
        ? orderById(table.currentOrderId)
        : null;
      if (order) {
        const hasPrintHistory = state.data.printJobs.some(
          (job) => job.orderId === order.id,
        );
        if (
          order.items.length > 0 ||
          order.payments.length > 0 ||
          order.printCount > 0 ||
          order.printAttemptCount ||
          hasPrintHistory
        )
          throw new Error(
            "No se puede eliminar una mesa con consumo, pagos o impresiones.",
          );
        order.operationalStatus = "CANCELLED";
        trackDemoRelease(state.diningVisits, order.id, false, now());
        audit(state, "ORDER", order.id, "PEDIDO_VACIO_CANCELADO");
      }
      table.active = false;
      audit(state, "RESTAURANT_TABLE", table.id, "MESA_ELIMINADA");
      save();
      return { deleted: true } as const;
    },

    async exportSalesCsv(_filters?: ReportFilters) {
      if (_filters && _filters.dateFrom > _filters.dateTo)
        throw new Error("El rango de fechas no es válido.");
      return {
        path: "Demostración: exportación simulada (no se creó ningún archivo)",
      };
    },

    async listCashSessionHistory(): Promise<CashSessionHistoryItemDto[]> {
      return output(
        state.historicalSessions.map((session) => ({
          session,
          detailAvailable: hasCashDetail(state, session.id),
        })),
      );
    },

    async listCashSessionHistoryPage(input?: CashHistoryInput): Promise<CashSessionHistoryPageDto> {
      const size = input?.pageSize ?? 20;
      const wanted = input?.page ?? 1;
      const pageSize = Number.isFinite(size) ? Math.min(100, Math.max(1, Math.floor(size))) : 20;
      const q = input?.search?.trim().replace(/^#/, "").toLowerCase();
      const sessions = sortTableRows(state.historicalSessions.filter(s => !q || [s.number,s.businessDate,s.openedByName,s.closedByName].some(v=>String(v??"").toLowerCase().includes(q))), input?.sort, {
        number: row => row.number,
        businessDate: row => row.businessDate,
        openedAt: row => row.openedAt,
        closedAt: row => row.closedAt,
        salesTotalMinor: row => row.salesTotalMinor ?? 0,
      });
      const totalCount = sessions.length;
      const page = Number.isFinite(wanted) ? Math.min(Math.max(1, Math.ceil(totalCount / pageSize)), Math.max(1, Math.floor(wanted))) : 1;
      const start = (page - 1) * pageSize;
      const items = sessions.slice(start, start + pageSize).map((session) => ({
        id: session.id,
        number: session.number,
        businessDate: session.businessDate,
        openedAt: session.openedAt,
        closedAt: session.closedAt,
        openedByName: session.openedByName,
        salesTotalMinor: session.salesTotalMinor ?? 0,
        detailAvailable: hasCashDetail(state, session.id),
        status: session.status,
      }));
      return output({ items, page, pageSize, totalCount, hasNextPage: start + items.length < totalCount });
    },

    async getCashSessionReport(
      filters: CashSessionReportFilters,
    ): Promise<CashSessionReportDto> {
      const permissions = state.data.currentUser.permissions;
      if (!permissions.includes("reports.view") && !permissions.includes("*"))
        throw new Error("El usuario no tiene permiso para esta operación.");
      if (!filters?.cashSessionId) throw new Error("La caja no es válida.");
      return sessionReport(state, filters);
    },

    async getShiftAudit(input) {
      const permissions = state.data.currentUser.permissions;
      if (!permissions.includes("reports.view") && !permissions.includes("audit.view") && !permissions.includes("*")) throw new Error("El usuario no tiene permiso para esta operación.");
      return output(getDemoShiftAudit(state, input));
    },

    async getShiftOrderAudit(input) {
      const permissions = state.data.currentUser.permissions;
      if (!permissions.includes("reports.view") && !permissions.includes("audit.view") && !permissions.includes("*")) throw new Error("El usuario no tiene permiso para esta operación.");
      return output(getDemoShiftOrderAudit(state, input));
    },

    async getDetailedReport(
      filters: ReportFilters,
    ): Promise<DetailedReportDto> {
      const permissions = state.data.currentUser.permissions;
      if (!permissions.includes("reports.view") && !permissions.includes("*"))
        throw new Error("El usuario no tiene permiso para esta operación.");
      const orders = state.data.orders.filter(
        (order) =>
          order.operationalStatus !== "CANCELLED" &&
          order.paidMinor > 0 &&
          order.createdAt.slice(0, 10) >= filters.dateFrom &&
          order.createdAt.slice(0, 10) <= filters.dateTo,
      );
      const reportCashSessions = [
        ...(state.data.cashSession ? [state.data.cashSession] : []),
        ...state.historicalSessions,
      ].filter(
        (session) =>
          session.businessDate >= filters.dateFrom &&
          session.businessDate <= filters.dateTo,
      );
      const salesTotalMinor = orders.reduce(
        (sum, order) => sum + order.paidMinor,
        0,
      );
      const byType = (["DINE_IN", "TAKEAWAY", "DELIVERY"] as const).map(
        (type) => {
          const rows = orders.filter((order) => order.type === type);
          return {
            type,
            amountMinor: rows.reduce((sum, order) => sum + order.paidMinor, 0),
            orderCount: rows.length,
          };
        },
      );
      const byPayment = new Map<string, number>();
      const byProduct = new Map<
        string,
        { quantity: number; amountMinor: number }
      >();
      const byCategory = new Map<
        string,
        { quantity: number; amountMinor: number }
      >();
      for (const order of orders) {
        for (const payment of order.payments)
          byPayment.set(
            payment.methodCode,
            (byPayment.get(payment.methodCode) ?? 0) +
              payment.amountMinor -
              payment.refundedMinor,
          );
        for (const item of order.items) {
          const paidRatio =
            order.totalMinor > 0
              ? Math.max(0, Math.min(1, order.paidMinor / order.totalMinor))
              : 0;
          const productRow = byProduct.get(item.productNameSnapshot) ?? {
            quantity: 0,
            amountMinor: 0,
          };
          productRow.quantity += item.quantity;
          productRow.amountMinor += Math.round(item.lineTotalMinor * paidRatio);
          byProduct.set(item.productNameSnapshot, productRow);
          const category =
            state.data.products.find((product) => product.id === item.productId)
              ?.categoryName ?? "Otros";
          const categoryRow = byCategory.get(category) ?? {
            quantity: 0,
            amountMinor: 0,
          };
          categoryRow.quantity += item.quantity;
          categoryRow.amountMinor += Math.round(
            item.lineTotalMinor * paidRatio,
          );
          byCategory.set(category, categoryRow);
        }
      }
      return output({
        filters,
        salesTotalMinor,
        orderCount: orders.length,
        averageTicketMinor: orders.length
          ? Math.round(salesTotalMinor / orders.length)
          : 0,
        byType,
        byPaymentMethod: [...byPayment].map(([code, amountMinor]) => ({
          code,
          name: methodName(state.data, code),
          amountMinor,
        })),
        byProduct: [...byProduct].map(([name, value]) => ({ name, ...value })),
        byCategory: [...byCategory].map(([name, value]) => ({
          name,
          ...value,
        })),
        byHour: [],
        byWaiter: state.data.users
          .filter((user) => user.roleCode === "WAITER")
          .map((user) => {
            const rows = orders.filter(
              (order) => order.waiterUserId === user.id,
            );
            return {
              name: user.fullName,
              orderCount: rows.length,
              amountMinor: rows.reduce(
                (sum, order) => sum + order.paidMinor,
                0,
              ),
            };
          }),
        cash: {
          openingMinor: state.data.cashSession?.openingAmountMinor ?? 0,
          incomeMinor: 0,
          expenseMinor: 0,
          withdrawalMinor: 0,
          refundMinor:
            state.data.cashSession &&
            state.data.cashSession.businessDate >= filters.dateFrom &&
            state.data.cashSession.businessDate <= filters.dateTo
              ? (state.data.cashSession.cashRefundMinor ?? 0)
              : 0,
          differencesMinor: reportCashSessions.reduce(
            (sum, session) => sum + (session.differenceMinor ?? 0),
            0,
          ),
          sessions: reportCashSessions,
        },
        delivery: {
          orderCount: orders.filter((order) => order.type === "DELIVERY")
            .length,
          feesMinor: orders
            .filter((order) => order.type === "DELIVERY")
            .reduce((sum, order) => sum + order.deliveryFeeMinor, 0),
          pendingDriverOwesMinor: state.data.deliveryLedger
            .filter(
              (row) =>
                row.status === "PENDING" &&
                row.direction === "DRIVER_OWES_BUSINESS",
            )
            .reduce((sum, row) => sum + row.amountDueMinor, 0),
          pendingBusinessOwesMinor: state.data.deliveryLedger
            .filter(
              (row) =>
                row.status === "PENDING" &&
                row.direction === "BUSINESS_OWES_DRIVER",
            )
            .reduce((sum, row) => sum + row.amountDueMinor, 0),
        },
      });
    },

    async askPosAssistantAi() {
      return { ok: false, code: "unavailable" } as const;
    },

    async getOwnerPace(input) {
      requireOwnerPermission("reports.view");
      return buildDemoOwnerPace(state, input);
    },
    async getOwnerExceptions(input) {
      requireOwnerPermission("reports.view");
      assertOwnerPeriod(input?.dateFrom, input?.dateTo);
      return buildDemoOwnerExceptions(state, input);
    },
    async getDiningPerformance(input) {
      requireOwnerPermission("reports.view");
      assertOwnerPeriod(input?.from, input?.to);
      return buildDemoDiningPerformance(state.diningVisits ?? {}, state.data.orders,
        [...state.historicalSessions, ...(state.data.cashSession ? [state.data.cashSession] : [])], input);
    },
    async setDiningGuests({ orderId, guests }) {
      requireOwnerPermission("orders.edit");
      const order = orderById(orderId);
      if (order.type !== "DINE_IN" || ["CANCELLED", "DELIVERED"].includes(order.operationalStatus))
        throw new Error("Solo se pueden editar los comensales de una mesa abierta.");
      if (guests !== null && (!Number.isSafeInteger(guests) || guests < 1 || guests > 999))
        throw new Error("Indicá entre 1 y 999 comensales para la mesa.");
      order.diningGuests = guests;
      order.version = (order.version ?? 0) + 1;
      order.updatedAt = now();
      save();
      return output(order);
    },
    async getAuditLog(input) {
      return output(
        sortTableRows(state.audit
          .filter(
            (entry) =>
              SENSITIVE_DEMO_AUDIT_ACTIONS.has(entry.action) &&
              (!input.dateFrom ||
                (entry.businessDate ?? "") >= input.dateFrom) &&
              (!input.dateTo || (entry.businessDate ?? "") <= input.dateTo) &&
              (!input.action || entry.action === input.action) &&
              (!input.search?.trim() || [entry.operatorName, entry.authorizerName, entry.action, entry.entityType, entry.entityId, entry.reason].some((value) => value?.toLocaleLowerCase("es-AR").includes(input.search!.trim().toLocaleLowerCase("es-AR")))),
          )
          .sort((a, b) => b.timestamp.localeCompare(a.timestamp) || b.id.localeCompare(a.id)), input.sort, {
            timestamp: row => row.timestamp,
            event: row => auditActionLabel(row.action),
            operator: row => row.operatorName ?? "",
          })
          .slice(Math.max(0, Math.floor(input.offset ?? 0)), Math.max(0, Math.floor(input.offset ?? 0)) + Math.min(Math.max(input.limit ?? 200, 1), 1000)),
      );
    },

    async createBackup() {
      return { path: "Demostración: copia simulada en memoria del navegador" };
    },
    async restoreBackup(_pin: string) {
      return { path: null, restored: false };
    },

    async listPrinters() {
      return [
        {
          name: "Impresora cocina (demo)",
          displayName: "Impresora cocina (demo)",
          isDefault: false,
        },
        {
          name: "Impresora caja (demo)",
          displayName: "Impresora caja (demo)",
          isDefault: true,
        },
      ];
    },

    async testPrinter(input) {
      const settings = input.settings ?? state.data.settings;
      assertAppSettings(settings);
      const profile =
        input.kind === "KITCHEN_ORDER"
          ? settings.printing.kitchen
          : settings.printing.bill;
      return {
        printed: false,
        message: `Modo demostración: no se envió una prueba física a ${profile.deviceName || "ninguna impresora"}.`,
      };
    },

    async saveSettings(settings) {
      assertAppSettings(settings);
      state.data.settings = clone(settings);
      audit(state, "SETTINGS", "general", "CONFIGURACION_GUARDADA");
      save();
      return output(state.data.settings);
    },
    async reverseCashMovement(input) {
      const cash = state.data.cashSession;
      if (!cash || cash.status !== "OPEN")
        throw new Error("Abrí una caja antes de anular movimientos.");
      const original = state.movements.find((m) => m.id === input.movementId);
      if (!original) throw new Error("El movimiento no existe.");
      if (
        (state.accountReceipts ?? []).some(
          (receipt) => receipt.movementId === original.id,
        )
      )
        throw new Error(
          "Este ingreso corresponde a un cobro de cuenta corriente y no puede anularse como movimiento suelto.",
        );
      if ((state.financeExpensePaymentCorrections ?? []).some((item) => item.originalMovementId === original.id || item.compensationMovementId === original.id))
        throw new Error("Este movimiento forma parte de una corrección de pago de Finanzas y no puede revertirse como movimiento suelto.");
      if ((state.financeExpenseClosedPaymentCorrections ?? []).some((item) => item.originalMovementId === original.id))
        throw new Error("Este movimiento forma parte de una corrección de pago de Finanzas con caja cerrada y no puede revertirse como movimiento suelto.");
      if ((state.financeExpenseReturns ?? []).some((item) => item.originalMovementId === original.id || item.cashMovementId === original.id))
        throw new Error("Este movimiento forma parte de una devolución de gasto de Finanzas y no puede revertirse como movimiento suelto.");
      if (
        state.movements.some((m) => (m as any).referenceId === input.movementId)
      ) {
        throw new Error("Este movimiento ya fue anulado.");
      }
      if (
        Object.values(state.financeExpenseMovements ?? {}).includes(original.id)
      )
        throw new Error(
          "Este egreso corresponde a un gasto de Finanzas y no puede anularse como movimiento suelto.",
        );
      if (["OPENING", "CLOSING", "SALE", "REFUND"].includes(original.type)) {
        throw new Error(
          "No podés anular este tipo de movimiento directamente.",
        );
      }
      const reversedType =
        original.type === "INCOME"
          ? "EXPENSE"
          : original.type === "EXPENSE"
            ? "INCOME"
            : original.type === "WITHDRAWAL"
              ? "INCOME"
              : "EXPENSE";
      const settledDelivery = state.data.deliveryLedger.find((ledger) =>
        ledger.status === "SETTLED" && ledger.orderId === original.orderId &&
        ledger.settledAmountMinor === original.amountMinor && ledger.settledAt === original.createdAt &&
        ((ledger.direction === "DRIVER_OWES_BUSINESS" && original.type === "INCOME") ||
          (ledger.direction === "BUSINESS_OWES_DRIVER" && original.type === "EXPENSE")),
      );
      if (settledDelivery)
        throw new Error("Este movimiento corresponde a una liquidación de reparto. Revertí la liquidación desde Repartidores.");
      if (original.affectsCash) {
        cash.expectedAmountMinor += ["EXPENSE", "WITHDRAWAL"].includes(
          reversedType,
        )
          ? -original.amountMinor
          : original.amountMinor;
      }
      const newMovement = {
        id: uid("movement", state),
        sessionId: cash.id,
        type: reversedType as CashMovementType,
        amountMinor: original.amountMinor,
        affectsCash: original.affectsCash,
        paymentMethodCode: original.paymentMethodCode,
        orderId: original.orderId,
        userId: state.data.currentUser.id,
        reason: `Anulación: ${input.reason.trim()}`,
        createdAt: now(),
        referenceId: input.movementId,
      };
      state.movements.push(newMovement);
      audit(
        state,
        "CASH_MOVEMENT",
        newMovement.id,
        "CASH_REVERSED",
        input.reason,
      );
      save();
      return output(cash);
    },
    async reverseDeliverySettlement(input) {
      const before = clone(state);
      try {
        const cash = state.data.cashSession;
        if (!cash || cash.status !== "OPEN")
          throw new Error("Abrí una caja antes de revertir la liquidación.");
        requirePin(input.authorizerPin);
        if (!input.reason.trim())
          throw new Error("Indicá el motivo de la reversión.");
        const ledger = state.data.deliveryLedger.find(
          (row) => row.id === input.ledgerId,
        );
        if (!ledger || ledger.status !== "SETTLED")
          throw new Error("La liquidación no está rendida.");
        const originalType = ledger.direction === "DRIVER_OWES_BUSINESS" ? "INCOME" : "EXPENSE";
        const reverseType = originalType === "INCOME" ? "EXPENSE" : "INCOME";
        const amount = ledger.settledAmountMinor;
        const original = state.movements.find((movement) => movement.orderId === ledger.orderId && movement.type === originalType && movement.amountMinor === amount && movement.createdAt === ledger.settledAt && !state.movements.some((candidate) => candidate.referenceId === movement.id));
        // Old demo settlements did not persist movements. Only those rows can use the historical CASH fallback.
        const legacy = !original && !state.movements.some((movement) => movement.orderId === ledger.orderId && movement.type === originalType && movement.amountMinor === amount && movement.createdAt === ledger.settledAt);
        const originalAffectsCash = original?.affectsCash ?? legacy;
        const originalMethodCode = original?.paymentMethodCode ?? (legacy ? "CASH" : null);
        if (!original && !legacy) throw new Error("No se encontró el movimiento original de la liquidación para anularlo.");
        if (originalAffectsCash && reverseType === "EXPENSE" && amount > cash.expectedAmountMinor)
          throw new Error(
            "La caja no tiene efectivo suficiente para revertir esta liquidación.",
          );
        if (originalAffectsCash) {
          cash.expectedAmountMinor += reverseType === "INCOME" ? amount : -amount;
          if (reverseType === "INCOME") cash.cashIncomeMinor = (cash.cashIncomeMinor ?? 0) + amount;
          else cash.cashExpenseMinor = (cash.cashExpenseMinor ?? 0) + amount;
        }
        state.movements.push({
          id: uid("movement", state),
          sessionId: cash.id,
          type: reverseType,
          amountMinor: amount,
          affectsCash: originalAffectsCash,
          paymentMethodCode: originalMethodCode,
          orderId: ledger.orderId,
          userId: state.data.currentUser.id,
          reason: `Anulación de liquidación: ${input.reason.trim()}`,
          createdAt: now(),
          ...(original ? { referenceId: original.id } : {}),
        });
        ledger.status = "PENDING";
        ledger.settledAmountMinor = 0;
        ledger.settledAt = null;
        audit(
          state,
          "DELIVERY_LEDGER",
          ledger.id,
          "DELIVERY_SETTLEMENT_REVERSED",
          input.reason.trim(),
        );
        save();
        return output(ledger);
      } catch (error) {
        restore(before);
        throw error;
      }
    },
    async getDashboard() {
      save();
      return output(state.data.dashboard);
    },
    async getLicenseStatus() {
      return { state: "DEVELOPMENT" as const, canOperate: true, installationId: "demo-local", businessName: null, paidThrough: null, graceUntil: null, lastVerifiedAt: null, verificationOverdue: false, message: "Modo demostración: no requiere licencia." };
    },
    async activateLicense() {
      return this.getLicenseStatus();
    },
    async signInLicenseAccount() {
      throw new Error("La demostración no inicia sesión en cuentas reales.");
    },
    async signOutLicenseAccount() { return this.getLicenseStatus(); },
    async requestLicenseAccess(_input) { return this.getLicenseStatus(); },
    async refreshLicense() {
      return this.getLicenseStatus();
    },
    async getWebStorePolicy() {
      return { paused: false, pauseOffline: false, weeklyHours: [], upsells: [], delivery: null };
    },
    async saveWebStorePolicy() { throw new Error("La demo no publica cambios en una tienda real."); },
    async getWebSnoozes() { return []; },
    async setWebSnooze() { throw new Error("La demo no publica cambios en una tienda real."); },
    async setWebPublication({ productId, enabled }) {
      const product = state.data.products.find((item) => item.id === productId);
      if (!product) throw new Error("No se encontró el producto.");
      product.webPublished = enabled;
      storage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
    },
    async getWebSiteStatus() {
      return {
        state: "UNCONFIGURED" as const,
        slug: null,
        url: null,
        displayName: "",
        tagline: "",
        accent: "#15803d",
        designMode: "STANDARD" as const,
        message:
          "Modo demostración: el servicio de páginas web no está conectado. No se publica ningún sitio.",
      };
    },
    async shareWebSite() {
      // Demo mode has no public site: never pretend to open, copy, or download.
      return { completed: false };
    },
    async registerWebSite() {
      return this.getWebSiteStatus();
    },
    async updateWebSiteBranding() {
      return this.getWebSiteStatus();
    },
    async getWebProductPhoto({productRef}) { return { productRef, dataUrl: null }; },
    async createWebSitePreview() { throw new Error("La vista privada en un celular requiere una tienda web activa."); },
    async listDelayedWaiterBatches() { return []; },
    async confirmDelayedWaiterBatch() { throw new Error("Disponible en la caja de escritorio."); },
    async rejectDelayedWaiterBatch() { throw new Error("Disponible en la caja de escritorio."); },
    async getWaiterDeskStatus() { return { configured: false, printerReady: false, sessions: [], connectionError: "La demostración no conecta teléfonos ni impresoras reales." }; },
    async issueWaiterQr() { throw new Error("Disponible en la caja de escritorio."); },
    async revokeWaiterDevice() { throw new Error("Disponible en la caja de escritorio."); },
    onWaiterOrderChanged() { return () => {}; },
    async getWebSyncStatus() {
      return {
        state: "UNCONFIGURED" as const,
        lastSyncedAt: null,
        message: "Modo demostración: no está conectado a una carta web.",
      };
    },
    async retryWebSync() {
      return this.getWebSyncStatus();
    },
    async getWebInboxSnapshot() {
      return null;
    },
    async listWebOrders() {
      return [];
    },
    async saveWebOrderDraft() {
      throw new Error("No hay pedidos web en la demostración.");
    },
    async rejectWebOrder() {
      throw new Error("No hay pedidos web en la demostración.");
    },
    async confirmWebOrder() {
      throw new Error("No hay pedidos web en la demostración.");
    },
    async getAppUpdateStatus() {
      return {
        state: "DISABLED" as const,
        currentVersion: "demo",
        availableVersion: null,
        progress: null,
        message: "Las actualizaciones automáticas solo están disponibles en la aplicación de escritorio instalada.",
      };
    },
    async checkAppUpdate() {
      return this.getAppUpdateStatus();
    },
    async installAppUpdate() {
      return this.getAppUpdateStatus();
    },
  };
}
