import type { CustomerProfileInput, CashHistoryInput, AuditLogInput } from "@gastronomy/contracts";
import type { DiningPerformanceDto, DiningPerformanceInput, SetDiningGuestsInput, OwnerPaceInput, OwnerPaceDto, OwnerExceptionsInput, OwnerExceptionsDto } from "@gastronomy/contracts";
import { assertOwnerPeriod } from "@gastronomy/contracts";
import type {
  ShiftAuditDto, ShiftAuditInput, ShiftOrderAuditDto, ShiftOrderAuditInput, DeliveryShipmentsInput, DeliveryShipmentsDto,
  FinanceBooksInput, FinanceBooksDto, FinanceEntryInput, FinanceBookEvent,
  AddComboItemInput,
  AssignPriceBooksInput, PriceBooksDto, ProductPriceBookDto, SavePriceBookInput,
  ConfigureProductComboInput,
  CreateComboInput,
  RepeatOrderInput,
  CancelPurchaseInput,
  CorrectPurchaseItemProductInput,
  AddHalfAndHalfItemInput,
  CreateCategoryInput,
  UpdateCategoryInput,
  CreateProductInput,
  AddOrderItemInput,
  AppSettingsDto,
  AuditEntryDto,
  BootstrapDto,
  DeliveryHistoryInput,
  DeliveryHistoryDto,
  BulkUpdateProductsInput,
  ImportProductsInput,
  BusinessDate,
  CancelOrderInput,
  ChangeOrderTableInput,
  CashMovementInput,
  CashSessionDto,
  CategoryDto,
  CloseCashSessionInput,
  CreateOrderInput,
  MarkOrderServedInput,
  CustomerSearchPageDto,
  CustomerDto,
  CustomerProfileDto,
  DashboardSummaryDto,
  DeliveryLedgerDto,
  DeliveryProjectionDto,
  DetailedReportDto,
  FloorPlanShapeDto,
  Id,
  KitchenPrintScope,
  MoneyMinor,
  OpenCashSessionInput,
  OrderDto,
  OrderOperationalStatus,
  PayOrderInput,
  ProductDto,
  RefundPaymentInput,
  ReopenOrderInput,
  ReportFilters,
  CashSessionHistoryItemDto,
  CashSessionHistoryPageDto,
  CashSessionReportDto,
  CashSessionReportFilters,
  SearchCustomersPageInput,
  UpdateProductInput,
  UpdateCustomerInput,
  UpdateDraftOrderInput,
  UpdateOrderItemNotesInput,
  UpdateOrderItemPriceInput,
  UpdateOrderItemQuantityInput,
  ConfirmOrderInput,
  CreatePurchaseInput,
  CorrectPurchaseMetadataInput,
  CorrectPurchaseItemQuantityInput,
  CorrectPurchaseItemCostInput,
  PurchaseDto,
  FinanceReportDto,
  FinanceExpenseDto,
  FinanceRecurringDto,
  IngredientDto, SaveIngredientInput, ProductCostConfigurationDto, SetProductCostConfigurationInput,
  CreateFinanceExpenseInput,
  CorrectFinanceExpenseInput,
  CancelFinanceExpenseInput,
  UnmarkFinanceExpensePaymentInput,
  CorrectFinanceExpenseCashPaymentInput,
  CorrectFinanceExpenseClosedCashPaymentInput,
  CorrectFinanceMonthlyExpenseInput,
  ReceiveFinanceExpenseReturnInput,
  PayFinanceExpenseInput,
  CreateFinanceRecurringInput,
  SettleDeliveryInput,
  SettleCustomerAccountInput,
  AdjustCustomerAccountInput,
  TableSectorDto,
} from "@gastronomy/contracts";
import { isPriceBookRoundingIncrementMinor, normalizeImportProductsInput } from "@gastronomy/contracts";
import {
  assertMoneyMinor,
  assertAppSettings,
  nonNegativeMoney,
} from "@gastronomy/domain";

type ChannelPrice = {
  priceListCode: "SALON" | "TAKEAWAY" | "DELIVERY";
  amountMinor: number;
};

function normalizeProductPrices(prices: ChannelPrice[]): ChannelPrice[] {
  const salon = prices.find((price) => price.priceListCode === "SALON");
  const offPremise =
    prices.find((price) => price.priceListCode === "TAKEAWAY") ??
    prices.find((price) => price.priceListCode === "DELIVERY");
  if (!salon || !offPremise)
    throw new Error("Completá los precios de Salón y Delivery / Para retirar.");
  return [
    { priceListCode: "SALON", amountMinor: salon.amountMinor },
    { priceListCode: "TAKEAWAY", amountMinor: offPremise.amountMinor },
    { priceListCode: "DELIVERY", amountMinor: offPremise.amountMinor },
  ];
}

type ProductInventoryInput = {
  stockMinor?: number | null;
  stockTargetMinor?: number | null;
  stockMinMinor?: number | null;
  stockCriticalMinor?: number | null;
  imageDataUrl?: string | null;
};

function validateProductInventory(input: ProductInventoryInput) {
  for (const [label, value] of [
    ["stock", input.stockMinor],
    ["stock objetivo", input.stockTargetMinor],
    ["stock mínimo", input.stockMinMinor],
    ["stock crítico", input.stockCriticalMinor],
  ] as const) {
    if (value != null && (!Number.isSafeInteger(value) || value < 0))
      throw new Error(`El ${label} no es válido.`);
  }
  const target = input.stockTargetMinor;
  const minimum = input.stockMinMinor;
  const critical = input.stockCriticalMinor;
  if (
    (critical != null && minimum != null && critical > minimum) ||
    (minimum != null && target != null && minimum > target) ||
    (critical != null && target != null && critical > target)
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

function validateBookCommand(input: { reason: string; authorizerPin: string }) {
  if (!input.reason?.trim() || input.reason.length > 500)
    throw new Error("Indicá un motivo de hasta 500 caracteres.");
  if (!/^\d{4,8}$/.test(input.authorizerPin))
    throw new Error("El PIN de autorización no es válido.");
}

function productWritePrices(input: {
  priceBook?: ProductPriceBookDto;
  prices: ChannelPrice[];
}) {
  if (!input.priceBook) return normalizeProductPrices(input.prices);
  const book = input.priceBook;
  if (
    !Number.isSafeInteger(book.baseMinor) ||
    book.baseMinor < 0 ||
    !book.overrides ||
    typeof book.overrides !== "object" ||
    Array.isArray(book.overrides) ||
    Object.entries(book.overrides).some(
      ([id, p]) => !id.trim() || !Number.isSafeInteger(p) || p < 0,
    )
  )
    throw new Error("Revisá el precio principal y los precios propios.");
  // New writes carry the book data; the repository resolves the actual channels in its transaction.
  return [];
}

export interface GastronomyRepository {
  getPriceBooks(): PriceBooksDto;
  savePriceBook(input: SavePriceBookInput): PriceBooksDto;
  assignPriceBooks(input: AssignPriceBooksInput): PriceBooksDto;
  listIngredients(): IngredientDto[];
  saveIngredient(input: SaveIngredientInput): IngredientDto;
  getProductCostConfiguration(input: { productId: Id }): ProductCostConfigurationDto;
  setProductCostConfiguration(input: SetProductCostConfigurationInput): ProductCostConfigurationDto;
  repeatOrder(input: RepeatOrderInput): OrderDto;
  addComboItem(input: AddComboItemInput): OrderDto;
  configureProductCombo(input: ConfigureProductComboInput): ProductDto;
  createCombo(input: CreateComboInput): ProductDto;
  cancelPurchase(input: CancelPurchaseInput): PurchaseDto;
  correctPurchaseItemProduct(
    input: CorrectPurchaseItemProductInput,
  ): PurchaseDto;
  bootstrap(options?: { deliveryScope?: "OPERATIONAL" }): BootstrapDto;
  canAuthorizeAsOperator?(permission: "orders.edit" | "orders.discount" | "orders.cancel"): boolean;
  getDeliveryHistory(input: DeliveryHistoryInput): DeliveryHistoryDto;
  getProductImage(input: { productId: Id }): string | null;
  getOrder(orderId: Id): OrderDto;
  getDeliveryProjection(input: { orderId: Id; previousDriverId?: Id | null; includeFinancials?: boolean }): DeliveryProjectionDto;
  getOrderPrintState(input: { orderId: Id; includeConfirmation?: boolean }): import("@gastronomy/contracts").OrderPrintStateDto;
  ensureTable(
    number: number,
  ): import("@gastronomy/contracts").RestaurantTableDto;
  openCashSession(input: OpenCashSessionInput): CashSessionDto;
  registerCashMovement(input: CashMovementInput): CashSessionDto;
  closeCashSession(input: CloseCashSessionInput): CashSessionDto;
  listCashSessionHistory(): CashSessionHistoryItemDto[];
  listCashSessionHistoryPage(input?: CashHistoryInput): CashSessionHistoryPageDto;
  getShiftAudit(input: ShiftAuditInput): ShiftAuditDto;
  getShiftOrderAudit(input: ShiftOrderAuditInput): ShiftOrderAuditDto;
  getDeliveryShipments(input: DeliveryShipmentsInput): DeliveryShipmentsDto;
  getCashSessionReport(filters: CashSessionReportFilters): CashSessionReportDto;
  markOrderServed(input: MarkOrderServedInput): OrderDto;
  createOrder(input: CreateOrderInput): OrderDto;
  updateDraftOrder(input: UpdateDraftOrderInput): OrderDto;
  confirmOrder(input: ConfirmOrderInput): OrderDto;
  discardDraftOrder(orderId: Id): { discarded: boolean };
  addOrderItem(input: AddOrderItemInput): OrderDto;
  updateOrderItemQuantity(input: UpdateOrderItemQuantityInput): OrderDto;
  updateOrderItemPrice(input: UpdateOrderItemPriceInput): OrderDto;
  updateOrderItemNotes(input: UpdateOrderItemNotesInput): OrderDto;
  addHalfAndHalfItem(input: AddHalfAndHalfItemInput): OrderDto;
  removeOrderItem(orderId: Id, itemId: Id): OrderDto;
  addOrderItemModifier(input: {
    orderId: Id;
    itemId: Id;
    modifierId: Id;
    scope: "FULL_PIZZA" | "FIRST_HALF" | "SECOND_HALF";
  }): OrderDto;
  removeOrderItemModifier(orderId: Id, modifierId: Id): OrderDto;
  applyOrderDiscount(input: {
    orderId: Id;
    mode: "PERCENTAGE" | "FIXED";
    value: number;
    reason: string;
    authorizerPin: string;
  }): OrderDto;
  applyOrderDeposit(input: {
    orderId: Id;
    depositMinor: MoneyMinor;
    notes?: string | null;
    authorizerPin: string;
  }): OrderDto;
  updateOrderStatus(orderId: Id, status: OrderOperationalStatus): OrderDto;
  assignDeliveryDriver(input: {
    orderId: Id;
    driverUserId: Id | null;
    driverRemunerationMinor?: number | null;
  }): OrderDto;
  payOrder(input: PayOrderInput): OrderDto;
  refundPayment(input: RefundPaymentInput): OrderDto;
  reopenOrder(input: ReopenOrderInput): OrderDto;
  completeOrder(input: PayOrderInput & { finalStatus: "DELIVERED" }): OrderDto;
  cancelOrder(input: CancelOrderInput): OrderDto;
  changeOrderTable(input: ChangeOrderTableInput): OrderDto;
  queuePrint(
    orderId: Id,
    kind: "KITCHEN_ORDER" | "CUSTOMER_BILL",
    kitchenScope?: KitchenPrintScope,
    paymentId?: Id,
  ): { jobId: Id; status: string };
  getPrintOrder(jobId: Id): OrderDto;
  preparePrintRetry(jobId: Id): {
    jobId: Id;
    orderId: Id;
    kind: "KITCHEN_ORDER" | "CUSTOMER_BILL";
    status: string;
    previousStatus: "FAILED" | "QUEUED";
  };
  confirmPrintReceived(jobId: Id): void;
  markPrintJob(jobId: Id, status: "PRINTED" | "FAILED", error?: string): void;
  discardPrintJob(jobId: Id): void;
  searchCustomers(query: string): CustomerDto[];
  searchCustomersPage(input: SearchCustomersPageInput): CustomerSearchPageDto;
  getCustomerProfile(input: CustomerProfileInput): CustomerProfileDto;
  settleCustomerAccount(input: SettleCustomerAccountInput): CustomerProfileDto;
  adjustCustomerAccount(input: AdjustCustomerAccountInput): CustomerProfileDto;
  createCustomer(input: {
    name: string;
    phone: string;
    notes?: string | null;
    preferences?: string | null;
    tags?: string[];
    preferredPaymentMethodCode?: string | null;
    address?: string | null;
    addresses?: UpdateCustomerInput["addresses"];
  }): CustomerDto;
  updateCustomer(input: UpdateCustomerInput): CustomerDto;
  setCustomerActive(input: {
    customerId: Id;
    active: boolean;
    reason: string;
    authorizerPin: string;
  }): CustomerDto;
  mergeCustomers(input: {
    sourceCustomerId: Id;
    targetCustomerId: Id;
    reason: string;
    authorizerPin: string;
  }): CustomerDto;
  createCategory(input: CreateCategoryInput): CategoryDto;
  updateCategory(input: UpdateCategoryInput): CategoryDto;
  deleteCategory(input: {
    categoryId: Id;
    reason: string;
    authorizerPin: string;
  }): { deleted: true };
  createProduct(input: CreateProductInput): ProductDto;
  importProducts(input: ImportProductsInput): ProductDto[];
  updateProduct(input: UpdateProductInput): ProductDto;
  deleteProduct(input: {
    productId: Id;
    reason: string;
    authorizerPin: string;
  }): { deleted: true };
  bulkUpdateProducts(input: BulkUpdateProductsInput): ProductDto[];
  createModifier(input: {
    groupName: string;
    name: string;
    priceMinor: number;
  }): import("@gastronomy/contracts").ModifierDto;
  listPurchases(): PurchaseDto[];
  createPurchase(input: CreatePurchaseInput): PurchaseDto;
  correctPurchaseMetadata(input: CorrectPurchaseMetadataInput): PurchaseDto;
  correctPurchaseItemQuantity(
    input: CorrectPurchaseItemQuantityInput,
  ): PurchaseDto;
  correctPurchaseItemCost(input: CorrectPurchaseItemCostInput): PurchaseDto;
  getFinanceReport(input: { from: string; to: string; readOnly?: boolean }): FinanceReportDto;
  getFinanceBooks(input: FinanceBooksInput): FinanceBooksDto;
  postFinanceEntry(input: FinanceEntryInput): FinanceBookEvent;
  getFinanceProductCosts(): FinanceReportDto["productCosts"];
  createFinanceExpense(input: CreateFinanceExpenseInput): FinanceExpenseDto;
  correctFinanceExpense(input: CorrectFinanceExpenseInput): FinanceExpenseDto;
  cancelFinanceExpense(input: CancelFinanceExpenseInput): FinanceExpenseDto;
  payFinanceExpense(input: PayFinanceExpenseInput): FinanceExpenseDto;
  unmarkFinanceExpensePayment(
    input: UnmarkFinanceExpensePaymentInput,
  ): FinanceExpenseDto;
  correctFinanceExpenseCashPayment(
    input: CorrectFinanceExpenseCashPaymentInput,
  ): FinanceExpenseDto;
  correctFinanceMonthlyExpense(
    input: CorrectFinanceMonthlyExpenseInput,
  ): FinanceExpenseDto;
  cancelFinanceMonthlyExpense(
    input: CancelFinanceExpenseInput,
  ): FinanceExpenseDto;
  correctFinanceExpenseClosedCashPayment(
    input: CorrectFinanceExpenseClosedCashPaymentInput,
  ): FinanceExpenseDto;
  receiveFinanceExpenseReturn(
    input: ReceiveFinanceExpenseReturnInput,
  ): FinanceExpenseDto;
  createFinanceRecurring(
    input: CreateFinanceRecurringInput,
  ): FinanceRecurringDto;
  stopFinanceRecurring(input: { recurringId: Id; authorizerPin: string }): FinanceRecurringDto;
  setFinanceProductCost(input: {
    productId: Id;
    unitCostMinor: MoneyMinor | null;
  }): void;
  adjustStock(input: {
    productId: Id;
    newStockMinor: number;
    reason: string;
    authorizerPin: string;
  }): ProductDto;
  createUser(input: {
    fiscalAccess?: import("@gastronomy/contracts").FiscalAccess[];
    staffNumber?: number;
    fullName: string;
    roleCode: "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "DELIVERY_DRIVER";
    pin: string;
    authorizerPin: string;
  }): import("@gastronomy/contracts").UserDto;
  createDriver(input: {
    staffNumber?: number;
    fullName: string;
    authorizerPin: string;
  }): import("@gastronomy/contracts").UserDto;
  updateUser(input: {
    fiscalAccess?: import("@gastronomy/contracts").FiscalAccess[];
    userId: Id;
    staffNumber?: number;
    roleCode: "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "DELIVERY_DRIVER";
    active: boolean;
    newPin?: string | null;
    reason: string;
    authorizerPin: string;
  }): import("@gastronomy/contracts").UserDto;
  deleteUser(input: { userId: Id; reason: string; authorizerPin: string }): {
    deleted: true;
  };
  settleDelivery(input: SettleDeliveryInput): DeliveryLedgerDto[];
  reverseCashMovement(
    input: import("@gastronomy/contracts").ReverseCashMovementInput,
  ): CashSessionDto;
  reverseDeliverySettlement(
    input: import("@gastronomy/contracts").ReverseDeliverySettlementInput,
  ): DeliveryLedgerDto;

  configureTables(
    count: number,
  ): import("@gastronomy/contracts").RestaurantTableDto[];
  createTableSector(input: { name: string }): TableSectorDto;
  updateTableSector(input: {
    sectorId: Id;
    name: string;
    sortOrder?: number;
  }): TableSectorDto;
  deleteTableSector(input: { sectorId: Id }): {
    deleted: true;
    fallbackSectorId: Id;
  };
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
  }): FloorPlanShapeDto;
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
  }): FloorPlanShapeDto;
  deleteFloorPlanShape(input: { shapeId: Id }): { deleted: true };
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
    shape?: import("@gastronomy/contracts").RestaurantTableDto["shape"];
  }): import("@gastronomy/contracts").RestaurantTableDto;
  deleteTable(input: { tableId: Id }): { deleted: true };
  exportSalesCsv(filters?: ReportFilters): string;
  getDetailedReport(filters: ReportFilters): DetailedReportDto;
  getOwnerExceptions(input: OwnerExceptionsInput): OwnerExceptionsDto;
  getOwnerPace(input: OwnerPaceInput): OwnerPaceDto;
  getDiningPerformance(input: DiningPerformanceInput): DiningPerformanceDto;
  setDiningGuests(input: SetDiningGuestsInput): OrderDto;
  getAuditLog(input: AuditLogInput): AuditEntryDto[];
  saveSettings(settings: AppSettingsDto): AppSettingsDto;
  getDashboard(businessDate?: BusinessDate): DashboardSummaryDto;
}

export class GastronomyApplication {
  constructor(private readonly repository: GastronomyRepository) {}

  listIngredients() { return this.repository.listIngredients(); }
  saveIngredient(input: SaveIngredientInput) { return this.repository.saveIngredient(input); }
  getProductCostConfiguration(input: { productId: Id }) { return this.repository.getProductCostConfiguration(input); }
  setProductCostConfiguration(input: SetProductCostConfigurationInput) { return this.repository.setProductCostConfiguration(input); }

  private normalizeCustomerTags(tags?: string[]) {
    const normalized = [
      ...new Set((tags ?? []).map((tag) => tag.trim()).filter(Boolean)),
    ];
    if (normalized.length > 12 || normalized.some((tag) => tag.length > 30))
      throw new Error("Usá hasta 12 etiquetas de 30 caracteres como máximo.");
    return normalized;
  }

  private assertCustomerDetails(input: {
    preferences?: string | null;
    tags?: string[];
    preferredPaymentMethodCode?: string | null;
  }) {
    if ((input.preferences?.trim().length ?? 0) > 1_000)
      throw new Error("Las preferencias admiten hasta 1000 caracteres.");
    if ((input.preferredPaymentMethodCode?.trim().length ?? 0) > 40)
      throw new Error("El medio de pago preferido no es válido.");
    this.normalizeCustomerTags(input.tags);
  }

  bootstrap(options?: { deliveryScope?: "OPERATIONAL" }) {
    return this.repository.bootstrap(options);
  }

  getDeliveryHistory(input: DeliveryHistoryInput) {
    return this.repository.getDeliveryHistory(input);
  }

  getProductImage(input: { productId: Id }) {
    if (!input || typeof input.productId !== "string" || !input.productId.trim()) throw new Error("Elegí un producto.");
    return this.repository.getProductImage(input);
  }

  getOrder(input: { orderId: Id }) {
    return this.repository.getOrder(input.orderId);
  }

  getDeliveryProjection(input: { orderId: Id; previousDriverId?: Id | null; includeFinancials?: boolean }) {
    return this.repository.getDeliveryProjection(input);
  }

  getOrderPrintState(input: { orderId: Id; includeConfirmation?: boolean }) {
    return this.repository.getOrderPrintState(input);
  }

  ensureTable(input: { number: number }) {
    if (
      !Number.isInteger(input.number) ||
      input.number <= 0 ||
      input.number > 9999
    ) {
      throw new Error("Ingresá un número de mesa válido entre 1 y 9999.");
    }
    return this.repository.ensureTable(input.number);
  }

  openCashSession(input: OpenCashSessionInput) {
    nonNegativeMoney(input.openingAmountMinor, "cambio inicial");
    return this.repository.openCashSession(input);
  }

  registerCashMovement(input: CashMovementInput) {
    if (!input.reason.trim())
      throw new Error("El movimiento requiere un motivo.");
    assertMoneyMinor(input.amountMinor);
    if (input.type !== "ADJUSTMENT") nonNegativeMoney(input.amountMinor);
    return this.repository.registerCashMovement({
      ...input,
      paymentMethodCode: input.paymentMethodCode?.trim() || undefined,
      reason: input.reason.trim(),
    });
  }

  closeCashSession(input: CloseCashSessionInput) {
    nonNegativeMoney(input.countedAmountMinor, "efectivo contado");
    if (input.closingFloatAmountMinor != null)
      nonNegativeMoney(input.closingFloatAmountMinor, "cambio final");
    if (
      input.closingFloatAmountMinor != null &&
      input.closingFloatAmountMinor > input.countedAmountMinor
    )
      throw new Error("El cambio final no puede superar el efectivo contado.");
    if (input.force && !input.reason?.trim())
      throw new Error("El cierre forzado requiere un motivo.");
    if (input.force && (!input.authorizerPin || input.authorizerPin.length < 4))
      throw new Error("El cierre forzado requiere un PIN de autorización.");
    return this.repository.closeCashSession(input);
  }

  markOrderServed(input: MarkOrderServedInput) {
    return this.repository.markOrderServed(input);
  }

  createOrder(input: CreateOrderInput) {
    if (input.type === "DINE_IN" && !input.tableId)
      throw new Error("Seleccioná una mesa.");
    // Drafts may start with products; identity is enforced when confirming.
    nonNegativeMoney(input.deliveryFeeMinor ?? 0, "costo de delivery");
    return this.repository.createOrder({
      ...input,
      customerName: input.customerName?.trim() || null,
      customerPhone: input.customerPhone?.trim() || null,
      deliveryAddress: input.deliveryAddress?.trim() || null,
    });
  }

  repeatOrder(input: RepeatOrderInput) {
    return this.repository.repeatOrder(input);
  }

  addComboItem(input: AddComboItemInput) {
    return this.repository.addComboItem(input);
  }

  configureProductCombo(input: ConfigureProductComboInput) {
    return this.repository.configureProductCombo(input);
  }

  cancelPurchase(input: CancelPurchaseInput) {
    return this.repository.cancelPurchase(input);
  }

  correctPurchaseItemProduct(input: CorrectPurchaseItemProductInput) {
    return this.repository.correctPurchaseItemProduct(input);
  }

  updateDraftOrder(input: UpdateDraftOrderInput) {
    nonNegativeMoney(input.deliveryFeeMinor ?? 0, "costo de delivery");
    if (
      input.refunds?.some(
        (refund) =>
          !Number.isSafeInteger(refund.amountMinor) || refund.amountMinor <= 0,
      )
    )
      throw new Error("Los importes a devolver deben ser mayores que cero.");
    return this.repository.updateDraftOrder({
      ...input,
      customerName: input.customerName?.trim() || null,
      customerPhone: input.customerPhone?.trim() || null,
      deliveryAddress: input.deliveryAddress?.trim() || null,
      notes: input.notes?.trim() || null,
    });
  }

  confirmOrder(input: ConfirmOrderInput) {
    return this.repository.confirmOrder(input);
  }
  discardDraftOrder(input: { orderId: Id }) {
    return this.repository.discardDraftOrder(input.orderId);
  }

  addOrderItem(input: AddOrderItemInput) {
    if (
      input.quantity != null &&
      (!Number.isInteger(input.quantity) || input.quantity <= 0)
    ) {
      throw new Error("La cantidad debe ser un entero positivo.");
    }
    if (input.unitPriceMinorOverride != null) {
      nonNegativeMoney(input.unitPriceMinorOverride, "precio manual");
      if (!/^\d{4,8}$/.test(input.authorizerPin ?? ""))
        throw new Error(
          "Ingresá un PIN válido para autorizar el precio manual.",
        );
    }
    return this.repository.addOrderItem(input);
  }

  updateOrderItemQuantity(input: UpdateOrderItemQuantityInput) {
    const quantity = Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error("La cantidad debe ser un entero mayor que cero.");
    }
    return this.repository.updateOrderItemQuantity({ ...input, quantity });
  }

  updateOrderItemPrice(input: UpdateOrderItemPriceInput) {
    return this.repository.updateOrderItemPrice(input);
  }

  updateOrderItemNotes(input: UpdateOrderItemNotesInput) {
    const notes = input.notes?.trim() || null;
    if (notes && notes.length > 500)
      throw new Error("Las observaciones admiten hasta 500 caracteres.");
    return this.repository.updateOrderItemNotes({ ...input, notes });
  }

  addHalfAndHalfItem(input: AddHalfAndHalfItemInput) {
    return this.repository.addHalfAndHalfItem(input);
  }

  removeOrderItem(input: { orderId: Id; itemId: Id }) {
    return this.repository.removeOrderItem(input.orderId, input.itemId);
  }

  addOrderItemModifier(
    input: Parameters<GastronomyRepository["addOrderItemModifier"]>[0],
  ) {
    return this.repository.addOrderItemModifier(input);
  }

  removeOrderItemModifier(input: { orderId: Id; modifierId: Id }) {
    return this.repository.removeOrderItemModifier(
      input.orderId,
      input.modifierId,
    );
  }

  applyOrderDiscount(
    input: Parameters<GastronomyRepository["applyOrderDiscount"]>[0],
  ) {
    if (!input.reason.trim())
      throw new Error("El descuento requiere un motivo.");
    if (!(input.authorizerPin === "" && this.repository.canAuthorizeAsOperator?.("orders.discount")) && !/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN no es válido.");
    return this.repository.applyOrderDiscount({
      ...input,
      reason: input.reason.trim(),
    });
  }

  applyOrderDeposit(
    input: Parameters<GastronomyRepository["applyOrderDeposit"]>[0],
  ) {
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN no es válido.");
    return this.repository.applyOrderDeposit({
      ...input,
      notes: input.notes?.trim() || null,
    });
  }

  updateOrderStatus(input: { orderId: Id; status: OrderOperationalStatus }) {
    return this.repository.updateOrderStatus(input.orderId, input.status);
  }

  assignDeliveryDriver(
    input: Parameters<GastronomyRepository["assignDeliveryDriver"]>[0],
  ) {
    return this.repository.assignDeliveryDriver(input);
  }

  payOrder(input: PayOrderInput) {
    if (!input.payments.length)
      throw new Error("Agregá al menos un medio de pago.");
    for (const payment of input.payments) {
      nonNegativeMoney(payment.amountMinor, "pago");
      if (payment.receivedMinor != null)
        nonNegativeMoney(payment.receivedMinor, "efectivo recibido");
      if (
        payment.methodCode === "CASH" &&
        payment.receivedMinor != null &&
        payment.receivedMinor < payment.amountMinor
      ) {
        throw new Error(
          "El efectivo recibido no alcanza para el importe en efectivo.",
        );
      }
      if (payment.methodCode !== "CASH" && payment.receivedMinor != null)
        throw new Error("Sólo el efectivo admite importe recibido.");
    }
    return this.repository.payOrder(input);
  }

  refundPayment(input: RefundPaymentInput) {
    if (
      input.amountMinor != null &&
      (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
    )
      throw new Error("El importe a devolver debe ser mayor que cero.");
    if (!input.reason.trim())
      throw new Error("La devolución requiere un motivo.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.refundPayment({
      ...input,
      reason: input.reason.trim(),
    });
  }

  reopenOrder(input: ReopenOrderInput) {
    if (!input || typeof input.orderId !== "string" || !input.orderId.trim() ||
      !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 0 ||
      (input.undoPayment !== undefined && typeof input.undoPayment !== "boolean"))
      throw new Error("El pedido o su versión no son válidos.");
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (!reason || reason.length > 500)
      throw new Error("Ingresá un motivo de hasta 500 caracteres.");
    if (typeof input.authorizerPin !== "string" || !/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.reopenOrder({ ...input, reason });
  }

  completeOrder(input: PayOrderInput & { finalStatus: "DELIVERED" }) {
    if (
      !input.payments.length &&
      this.repository.getOrder(input.orderId).paymentStatus !== "PAID"
    )
      throw new Error("Agregá al menos un medio de pago.");
    for (const payment of input.payments) {
      if (!Number.isInteger(payment.amountMinor) || payment.amountMinor <= 0)
        throw new Error("Cada pago debe tener un importe mayor que cero.");
      if (
        payment.methodCode === "CASH" &&
        payment.receivedMinor != null &&
        payment.receivedMinor < payment.amountMinor
      )
        throw new Error(
          "El efectivo recibido no alcanza para el importe en efectivo.",
        );
    }
    return this.repository.completeOrder(input);
  }

  cancelOrder(input: CancelOrderInput) {
    if (!input.reason.trim())
      throw new Error("La cancelación requiere un motivo.");
    if (!(input.authorizerPin === "" && this.repository.canAuthorizeAsOperator?.("orders.cancel")) && !/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN no es válido.");
    return this.repository.cancelOrder({
      ...input,
      reason: input.reason.trim(),
    });
  }

  changeOrderTable(input: ChangeOrderTableInput) {
    if (!input.targetTableId?.trim())
      throw new Error("Seleccioná la mesa de destino.");
    if (!(input.authorizerPin === "" && this.repository.canAuthorizeAsOperator?.("orders.edit")) && !/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN no es válido.");
    return this.repository.changeOrderTable({
      ...input,
      reason: input.reason?.trim() || "Cambio de mesa",
    });
  }

  queuePrint(input: {
    orderId: Id;
    kind: "KITCHEN_ORDER" | "CUSTOMER_BILL";
    kitchenScope?: KitchenPrintScope;
    paymentId?: Id;
  }) {
    return this.repository.queuePrint(
      input.orderId,
      input.kind,
      input.kitchenScope,
      input.paymentId,
    );
  }

  preparePrintRetry(input: { jobId: Id }) {
    return this.repository.preparePrintRetry(input.jobId);
  }

  confirmPrintReceived(input: { jobId: Id }) {
    return this.repository.confirmPrintReceived(input.jobId);
  }

  searchCustomers(query: string) {
    return this.repository.searchCustomers(query.trim());
  }

  searchCustomersPage(input: SearchCustomersPageInput) {
    const page = Number.isFinite(input.page)
      ? Math.max(1, Math.trunc(input.page))
      : 1;
    const pageSize = Number.isFinite(input.pageSize)
      ? Math.min(100, Math.max(1, Math.trunc(input.pageSize)))
      : 24;
    return this.repository.searchCustomersPage({
      query: input.query.trim(),
      page,
      pageSize,
      status: input.status ?? "ACTIVE",
      sort: input.sort,
    });
  }

  getCustomerProfile(input: CustomerProfileInput) {
    return this.repository.getCustomerProfile({
      sort: input.sort,
      customerId: input.customerId,
      page: Number.isFinite(input.page)
        ? Math.max(1, Math.trunc(input.page))
        : 1,
      pageSize: Number.isFinite(input.pageSize)
        ? Math.min(50, Math.max(1, Math.trunc(input.pageSize)))
        : 10,
    });
  }

  settleCustomerAccount(input: SettleCustomerAccountInput) {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0)
      throw new Error("Ingresá un importe mayor que cero.");
    if (input.methodCode === "ACCOUNT")
      throw new Error("La cuenta corriente no es un medio de cobro de deudas.");
    return this.repository.settleCustomerAccount(input);
  }

  adjustCustomerAccount(input: AdjustCustomerAccountInput) {
    return this.repository.adjustCustomerAccount(input);
  }

  createCustomer(input: {
    name: string;
    phone: string;
    notes?: string | null;
    preferences?: string | null;
    tags?: string[];
    preferredPaymentMethodCode?: string | null;
    address?: string | null;
    addresses?: UpdateCustomerInput["addresses"];
  }) {
    if (!input.name.trim()) throw new Error("Ingresá el nombre del cliente.");
    if (!input.phone.trim())
      throw new Error("Ingresá el teléfono del cliente.");
    this.assertCustomerDetails(input);
    for (const address of input.addresses ?? [])
      nonNegativeMoney(address.deliveryFeeMinor ?? 0, "valor del envío");
    return this.repository.createCustomer({
      ...input,
      name: input.name.trim(),
      phone: input.phone.trim(),
      notes: input.notes?.trim() || null,
      preferences: input.preferences?.trim() || null,
      tags: this.normalizeCustomerTags(input.tags),
      preferredPaymentMethodCode:
        input.preferredPaymentMethodCode?.trim() || null,
    });
  }

  updateCustomer(input: UpdateCustomerInput) {
    if (!input.name.trim()) throw new Error("Ingresá el nombre del cliente.");
    if (!input.phone.trim())
      throw new Error("Ingresá el teléfono del cliente.");
    this.assertCustomerDetails(input);
    const addresses = input.addresses
      .map((address) => ({
        ...address,
        label: address.label.trim(),
        address: address.address.trim(),
        notes: address.notes?.trim() || null,
        deliveryFeeMinor: address.deliveryFeeMinor ?? 0,
      }))
      .filter((address) => address.address);
    if (addresses.some((address) => !address.label))
      throw new Error("Cada dirección debe tener una etiqueta.");
    for (const address of addresses)
      nonNegativeMoney(address.deliveryFeeMinor, "valor del envío");
    return this.repository.updateCustomer({
      ...input,
      name: input.name.trim(),
      phone: input.phone.trim(),
      notes: input.notes?.trim() || null,
      preferences: input.preferences?.trim() || null,
      tags: this.normalizeCustomerTags(input.tags),
      preferredPaymentMethodCode:
        input.preferredPaymentMethodCode?.trim() || null,
      addresses,
    });
  }

  setCustomerActive(
    input: Parameters<GastronomyRepository["setCustomerActive"]>[0],
  ) {
    if (input.reason.trim().length < 4)
      throw new Error("Explicá el motivo con al menos 4 caracteres.");
    return this.repository.setCustomerActive({
      ...input,
      reason: input.reason.trim(),
    });
  }

  mergeCustomers(input: Parameters<GastronomyRepository["mergeCustomers"]>[0]) {
    if (input.sourceCustomerId === input.targetCustomerId)
      throw new Error("Elegí dos fichas distintas para fusionar.");
    if (input.reason.trim().length < 4)
      throw new Error("Explicá el motivo de la fusión.");
    return this.repository.mergeCustomers({
      ...input,
      reason: input.reason.trim(),
    });
  }

  createCategory(input: CreateCategoryInput) {
    if (!input.name.trim())
      throw new Error("Ingresá el nombre de la categoría.");
    return this.repository.createCategory({ ...input, name: input.name.trim() });
  }

  updateCategory(input: Parameters<GastronomyRepository["updateCategory"]>[0]) {
    if (!input.name.trim())
      throw new Error("Ingresá el nombre de la categoría.");
    if (!Number.isInteger(input.sortOrder) || input.sortOrder < 0)
      throw new Error("El orden de la categoría no es válido.");
    if (!input.reason.trim())
      throw new Error("El cambio de categoría requiere un motivo.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.updateCategory({
      ...input,
      name: input.name.trim(),
      reason: input.reason.trim(),
    });
  }

  deleteCategory(input: Parameters<GastronomyRepository["deleteCategory"]>[0]) {
    if (!input.reason.trim())
      throw new Error("La eliminación requiere un motivo.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.deleteCategory({
      ...input,
      reason: input.reason.trim(),
    });
  }

  getPriceBooks() {
    return this.repository.getPriceBooks();
  }
  savePriceBook(input: SavePriceBookInput) {
    validateBookCommand(input);
    if (!input.name?.trim() || input.name.trim().length > 80)
      throw new Error("Ingresá un nombre de hasta 80 caracteres.");
    if (
      !Number.isInteger(input.adjustmentBps) ||
      input.adjustmentBps < -10000 ||
      input.adjustmentBps > 100000
    )
      throw new Error("La variación debe estar entre -100% y 1000%.");
    if (input.roundingIncrementMinor !== undefined &&
      !isPriceBookRoundingIncrementMinor(input.roundingIncrementMinor))
      throw new Error("El redondeo de lista no es válido.");
    if (input.productOverrides !== undefined &&
      (!input.productOverrides || typeof input.productOverrides !== "object" || Array.isArray(input.productOverrides) ||
       Object.values(input.productOverrides).some((price) => price !== null && (!Number.isSafeInteger(price) || price < 0))))
      throw new Error("Los precios propios de la lista no son válidos.");
    return this.repository.savePriceBook({
      ...input,
      name: input.name.trim(),
      reason: input.reason.trim(),
    });
  }
  assignPriceBooks(input: AssignPriceBooksInput) {
    validateBookCommand(input);
    if (
      !input.assignments ||
      !(["SALON", "TAKEAWAY", "DELIVERY"] as const).every(
        (k) =>
          typeof input.assignments[k] === "string" &&
          input.assignments[k].trim(),
      )
    )
      throw new Error("Elegí una lista para cada modo de venta.");
    return this.repository.assignPriceBooks(input);
  }

  createProduct(input: Parameters<GastronomyRepository["createProduct"]>[0]) {
    if (!input.name.trim()) throw new Error("Ingresá el nombre del producto.");
    validateProductInventory(input);
    const prices = productWritePrices(input);
    for (const price of prices) nonNegativeMoney(price.amountMinor, "precio");
    return this.repository.createProduct({ ...input, prices });
  }

  async importProducts(input: ImportProductsInput): Promise<ProductDto[]> {
    return this.repository.importProducts(normalizeImportProductsInput(input));
  }

  createCombo(input: CreateComboInput) {
    if (!input.name.trim()) throw new Error("Ingresá el nombre del producto.");
    if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    const prices = productWritePrices(input);
    for (const price of prices) nonNegativeMoney(price.amountMinor, "precio");
    return this.repository.createCombo({ ...input, prices });
  }

  updateProduct(input: UpdateProductInput) {
    if (!input.name.trim()) throw new Error("Ingresá el nombre del producto.");
    if (!input.reason.trim())
      throw new Error("El cambio de producto requiere un motivo.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    validateProductInventory(input);
    const prices = productWritePrices(input);
    for (const price of prices) nonNegativeMoney(price.amountMinor, "precio");
    return this.repository.updateProduct({
      ...input,
      name: input.name.trim(),
      prices,
      reason: input.reason.trim(),
    });
  }

  deleteProduct(input: Parameters<GastronomyRepository["deleteProduct"]>[0]) {
    if (!input.reason.trim())
      throw new Error("La eliminación requiere un motivo.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.deleteProduct({
      ...input,
      reason: input.reason.trim(),
    });
  }

  bulkUpdateProducts(input: BulkUpdateProductsInput) {
    const productIds = [...new Set(input.productIds)];
    if (!productIds.length) throw new Error("Seleccioná al menos un producto.");
    if (productIds.length > 500)
      throw new Error("Podés modificar hasta 500 productos por operación.");
    if (!input.reason.trim())
      throw new Error("La operación masiva requiere un motivo.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    if (
      input.categoryId == null &&
      input.active == null &&
      input.priceAdjustment == null
    ) {
      throw new Error("Elegí al menos un cambio para aplicar.");
    }
    const adjustment = input.priceAdjustment;
    if (adjustment) {
      if (!Array.isArray(adjustment.priceListCodes) ||
          adjustment.bookIds != null && !Array.isArray(adjustment.bookIds) ||
          adjustment.bookIds?.length && adjustment.priceListCodes.length ||
          adjustment.mode !== "FIXED" && adjustment.mode !== "PERCENTAGE")
        throw new Error("Elegí un tipo de ajuste y un solo sistema de listas.");
      if (!(adjustment.bookIds?.length || adjustment.priceListCodes.length))
        throw new Error("Elegí al menos una lista de precios.");
      if (!Number.isFinite(adjustment.value))
        throw new Error("El ajuste de precio no es válido.");
      if (
        adjustment.mode === "PERCENTAGE" &&
        (adjustment.value < -100 || adjustment.value > 1000)
      ) {
        throw new Error("El porcentaje debe estar entre -100% y 1000%.");
      }
      if (
        adjustment.mode === "FIXED" &&
        !Number.isSafeInteger(adjustment.value)
      ) {
        throw new Error("El importe fijo debe expresarse en centavos.");
      }
    }
    const normalizedAdjustment = adjustment
      ? {
          ...adjustment,
          priceListCodes: [
            ...(adjustment.priceListCodes.includes("SALON")
              ? (["SALON"] as const)
              : []),
            ...(adjustment.priceListCodes.some((code) =>
              ["TAKEAWAY", "DELIVERY"].includes(code),
            )
              ? (["TAKEAWAY", "DELIVERY"] as const)
              : []),
          ],
        }
      : null;
    return this.repository.bulkUpdateProducts({
      ...input,
      productIds,
      priceAdjustment: normalizedAdjustment,
      reason: input.reason.trim(),
    });
  }

  listPurchases() {
    return this.repository.listPurchases();
  }

  createPurchase(input: CreatePurchaseInput) {
    if (input.supplierName.trim().length < 2)
      throw new Error("Ingresá el proveedor de la compra.");
    if (input.supplierName.trim().length > 160)
      throw new Error("El proveedor admite hasta 160 caracteres.");
    if ((input.invoiceNumber?.trim().length ?? 0) > 80)
      throw new Error("El comprobante admite hasta 80 caracteres.");
    if ((input.notes?.trim().length ?? 0) > 1_000)
      throw new Error("Las notas admiten hasta 1000 caracteres.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    if (!input.items.length || input.items.length > 100)
      throw new Error("La compra debe tener entre 1 y 100 productos.");
    if (
      new Set(input.items.map((item) => item.productId)).size !==
      input.items.length
    )
      throw new Error("Cada producto puede aparecer una sola vez por compra.");
    for (const item of input.items) {
      if (!Number.isSafeInteger(item.quantityMinor) || item.quantityMinor <= 0)
        throw new Error("La cantidad ingresada no es válida.");
      nonNegativeMoney(item.unitCostMinor, "costo unitario");
      const lineTotal = Math.round(
        (item.quantityMinor * item.unitCostMinor) / 1000,
      );
      if (!Number.isSafeInteger(lineTotal))
        throw new Error("El total de una línea excede el rango permitido.");
    }
    return this.repository.createPurchase({
      ...input,
      supplierName: input.supplierName.trim(),
      invoiceNumber: input.invoiceNumber?.trim() || null,
      notes: input.notes?.trim() || null,
    });
  }

  getFinanceReport(input: { from: string; to: string; readOnly?: boolean }) {
    return this.repository.getFinanceReport(input);
  }

  getFinanceBooks(input: FinanceBooksInput) {
    return this.repository.getFinanceBooks(input);
  }

  postFinanceEntry(input: FinanceEntryInput) {
    return this.repository.postFinanceEntry(input);
  }

  getFinanceProductCosts() {
    return this.repository.getFinanceProductCosts();
  }

  createFinanceExpense(input: CreateFinanceExpenseInput) {
    return this.repository.createFinanceExpense(input);
  }

  payFinanceExpense(
    input: Parameters<GastronomyRepository["payFinanceExpense"]>[0],
  ) {
    return this.repository.payFinanceExpense(input);
  }

  correctFinanceExpense(input: CorrectFinanceExpenseInput) {
    return this.repository.correctFinanceExpense(input);
  }

  cancelFinanceExpense(input: CancelFinanceExpenseInput) {
    return this.repository.cancelFinanceExpense(input);
  }

  unmarkFinanceExpensePayment(input: UnmarkFinanceExpensePaymentInput) {
    return this.repository.unmarkFinanceExpensePayment(input);
  }

  correctFinanceExpenseCashPayment(
    input: CorrectFinanceExpenseCashPaymentInput,
  ) {
    return this.repository.correctFinanceExpenseCashPayment(input);
  }

  correctPurchaseItemQuantity(input: CorrectPurchaseItemQuantityInput) {
    return this.repository.correctPurchaseItemQuantity(input);
  }

  correctPurchaseItemCost(input: CorrectPurchaseItemCostInput) {
    return this.repository.correctPurchaseItemCost(input);
  }

  correctPurchaseMetadata(input: CorrectPurchaseMetadataInput) {
    return this.repository.correctPurchaseMetadata(input);
  }

  correctFinanceMonthlyExpense(input: CorrectFinanceMonthlyExpenseInput) {
    return this.repository.correctFinanceMonthlyExpense(input);
  }

  cancelFinanceMonthlyExpense(input: CancelFinanceExpenseInput) {
    return this.repository.cancelFinanceMonthlyExpense(input);
  }

  correctFinanceExpenseClosedCashPayment(
    input: CorrectFinanceExpenseClosedCashPaymentInput,
  ) {
    return this.repository.correctFinanceExpenseClosedCashPayment(input);
  }

  receiveFinanceExpenseReturn(input: ReceiveFinanceExpenseReturnInput) {
    return this.repository.receiveFinanceExpenseReturn(input);
  }

  createFinanceRecurring(input: CreateFinanceRecurringInput) {
    return this.repository.createFinanceRecurring(input);
  }

  stopFinanceRecurring(input: { recurringId: Id; authorizerPin: string }) {
    return this.repository.stopFinanceRecurring(input);
  }

  setFinanceProductCost(input: {
    productId: Id;
    unitCostMinor: MoneyMinor | null;
  }) {
    return this.repository.setFinanceProductCost(input);
  }

  createModifier(input: Parameters<GastronomyRepository["createModifier"]>[0]) {
    if (!input.groupName.trim() || !input.name.trim())
      throw new Error("Completá grupo y nombre del modificador.");
    nonNegativeMoney(input.priceMinor, "precio del modificador");
    return this.repository.createModifier(input);
  }

  adjustStock(input: Parameters<GastronomyRepository["adjustStock"]>[0]) {
    if (!input.reason.trim()) throw new Error("El ajuste requiere un motivo.");
    if (!Number.isInteger(input.newStockMinor) || input.newStockMinor < 0)
      throw new Error("El stock no es válido.");
    return this.repository.adjustStock(input);
  }

  createUser(input: Parameters<GastronomyRepository["createUser"]>[0]) {
    if (
      input.staffNumber !== undefined &&
      (!Number.isSafeInteger(input.staffNumber) || input.staffNumber <= 0)
    )
      throw new Error(
        "El número de usuario debe ser un entero mayor que cero.",
      );
    if (!input.fullName.trim())
      throw new Error("Ingresá el nombre del usuario.");
    if (!/^\d{4,8}$/.test(input.pin))
      throw new Error("El PIN debe tener entre 4 y 8 dígitos.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.createUser(input);
  }

  createDriver(input: Parameters<GastronomyRepository["createDriver"]>[0]) {
    if (!input.fullName.trim())
      throw new Error("Ingresá el nombre del repartidor.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.createDriver(input);
  }

  updateUser(input: Parameters<GastronomyRepository["updateUser"]>[0]) {
    if (
      input.staffNumber !== undefined &&
      (!Number.isSafeInteger(input.staffNumber) || input.staffNumber <= 0)
    )
      throw new Error(
        "El número de usuario debe ser un entero mayor que cero.",
      );
    if (!input.reason.trim()) throw new Error("El cambio requiere un motivo.");
    if (input.newPin && !/^\d{4,8}$/.test(input.newPin))
      throw new Error("El nuevo PIN debe tener entre 4 y 8 dígitos.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.updateUser({
      ...input,
      reason: input.reason.trim(),
    });
  }

  deleteUser(input: Parameters<GastronomyRepository["deleteUser"]>[0]) {
    if (!input?.userId) throw new Error("El usuario no es válido.");
    if (!input.reason.trim())
      throw new Error("La eliminación requiere un motivo.");
    if (!/^\d{4,8}$/.test(input.authorizerPin))
      throw new Error("El PIN de autorización no es válido.");
    return this.repository.deleteUser({
      ...input,
      reason: input.reason.trim(),
    });
  }

  settleDelivery(input: SettleDeliveryInput) {
    if (input.ledgerIds.length === 0)
      throw new Error("Seleccioná al menos un saldo pendiente para rendir.");
    if (input.reason.length < 5 || input.reason.length > 200)
      throw new Error(
        "Agregá un motivo de rendición (entre 5 y 200 caracteres).",
      );
    return this.repository.settleDelivery(input);
  }

  reverseCashMovement(
    input: import("@gastronomy/contracts").ReverseCashMovementInput,
  ) {
    if (input.reason.length < 5 || input.reason.length > 200)
      throw new Error(
        "Agregá un motivo de anulación (entre 5 y 200 caracteres).",
      );
    return this.repository.reverseCashMovement(input);
  }

  reverseDeliverySettlement(
    input: import("@gastronomy/contracts").ReverseDeliverySettlementInput,
  ) {
    if (input.reason.length < 5 || input.reason.length > 200)
      throw new Error(
        "Agregá un motivo de anulación (entre 5 y 200 caracteres).",
      );
    return this.repository.reverseDeliverySettlement(input);
  }

  configureTables(input: { count: number }) {
    return this.repository.configureTables(input.count);
  }
  createTableSector(input: { name: string }) {
    return this.repository.createTableSector(input);
  }
  updateTableSector(
    input: Parameters<GastronomyRepository["updateTableSector"]>[0],
  ) {
    return this.repository.updateTableSector(input);
  }
  deleteTableSector(input: { sectorId: Id }) {
    if (!input?.sectorId) throw new Error("El sector no es válido.");
    return this.repository.deleteTableSector(input);
  }
  createFloorPlanShape(
    input: Parameters<GastronomyRepository["createFloorPlanShape"]>[0],
  ) {
    return this.repository.createFloorPlanShape(input);
  }
  updateFloorPlanShape(
    input: Parameters<GastronomyRepository["updateFloorPlanShape"]>[0],
  ) {
    return this.repository.updateFloorPlanShape(input);
  }
  deleteFloorPlanShape(input: { shapeId: Id }) {
    if (!input?.shapeId) throw new Error("La figura no es válida.");
    return this.repository.deleteFloorPlanShape(input);
  }
  updateTable(input: Parameters<GastronomyRepository["updateTable"]>[0]) {
    return this.repository.updateTable(input);
  }
  deleteTable(input: { tableId: Id }) {
    if (!input?.tableId) throw new Error("La mesa no es válida.");
    return this.repository.deleteTable(input);
  }

  exportSalesCsv(filters?: ReportFilters) {
    if (filters) this.assertReportDateRange(filters);
    return this.repository.exportSalesCsv(filters);
  }

  private assertReportDateRange(filters: ReportFilters) {
    if (filters.dateFrom > filters.dateTo)
      throw new Error("El rango de fechas no es válido.");
  }

  listCashSessionHistory() {
    return this.repository.listCashSessionHistory();
  }

  listCashSessionHistoryPage(input?: CashHistoryInput) {
    return this.repository.listCashSessionHistoryPage(input);
  }

  getShiftAudit(input: ShiftAuditInput) {
    return this.repository.getShiftAudit(input);
  }

  getShiftOrderAudit(input: ShiftOrderAuditInput) {
    return this.repository.getShiftOrderAudit(input);
  }

  getDeliveryShipments(input: DeliveryShipmentsInput) {
    return this.repository.getDeliveryShipments(input);
  }

  getCashSessionReport(filters: CashSessionReportFilters) {
    if (!filters?.cashSessionId) throw new Error("La caja no es válida.");
    return this.repository.getCashSessionReport(filters);
  }

  getDetailedReport(filters: ReportFilters) {
    this.assertReportDateRange(filters);
    return this.repository.getDetailedReport(filters);
  }

  getOwnerExceptions(input: OwnerExceptionsInput) {
    assertOwnerPeriod(input?.dateFrom, input?.dateTo);
    return this.repository.getOwnerExceptions(input);
  }
  getOwnerPace(input: OwnerPaceInput) { return this.repository.getOwnerPace(input); }
  getDiningPerformance(input: DiningPerformanceInput) {
    assertOwnerPeriod(input?.from, input?.to);
    return this.repository.getDiningPerformance(input);
  }
  setDiningGuests(input: SetDiningGuestsInput) { return this.repository.setDiningGuests(input); }

  getAuditLog(input: AuditLogInput) {
    const requestedLimit = input.limit ?? 200;
    const requestedOffset = input.offset ?? 0;
    if (!Number.isFinite(requestedLimit) || !Number.isFinite(requestedOffset))
      throw new Error("La paginación de auditoría no es válida.");
    return this.repository.getAuditLog({
      ...input,
      limit: Math.min(Math.max(Math.floor(requestedLimit), 1), 1000),
      offset: Math.max(Math.floor(requestedOffset), 0),
    });
  }

  saveSettings(settings: AppSettingsDto) {
    assertAppSettings(settings);
    return this.repository.saveSettings(settings);
  }

  getDashboard(businessDate?: BusinessDate) {
    return this.repository.getDashboard(businessDate);
  }
}
