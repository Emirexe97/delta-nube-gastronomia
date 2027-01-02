import { driverRemuneration, isDirectKitchenPrinterConfigured, normalizeKitchenName } from "@gastronomy/domain";
import { cashRestockAlerts, cashWeeklyComparison, canCompareCashSession } from "@gastronomy/domain";
import { priorOwnerPaceDates } from "@gastronomy/contracts";
import { reconcileLegacyPrices } from "./legacy-product-prices";
import type { AuditLogInput, CashHistoryInput, CustomerProfileInput, OwnerPaceInput, OwnerExceptionsInput } from "@gastronomy/contracts";
import { tableOrderBy, tableSortKey } from "./table-order";
import { checkIntake, guardOrderIntake, readIntake, updateDesktopIntake, validateIntake, writeIntake } from "./order-intake";
import { executeCashierCommand, readCashierTableBatch, readCashierTablePrint, searchCashierCustomers } from "./cashier-commands";
import { cashierRefundRequest, cashierRefunds, cashierTender } from "./cashier-payments";
import type { OrderIntake, UpdateOrderIntakeInput } from "@gastronomy/contracts";
import { readOwnerPace } from "./owner-pace";
import { kitchenAction, readKitchenCircuit } from "./kitchen-circuit";
import { QrLedger } from "./qr-payments";
import type { FiscalProfile, FiscalReviewInput, FiscalVatChange, FiscalSimulationRequest } from "@gastronomy/contracts";
import { bindFiscalPreview, findPriorDeposit, simulateFiscal } from "./fiscal-simulation";
import type { FiscalAccess, FiscalCreditInput, FiscalHistoryInput } from "@gastronomy/contracts";
import { effectivePermissionsSql, setFiscalAccess } from "./fiscal-access";
import { beginFiscalCopy, finishFiscalCopy, fiscalCredit, fiscalHistory } from "./fiscal-documents";
import { applyVatChanges, readVatSnapshots, sharedVat, vatRules } from "./fiscal-vat";
import { sharedPriceParts } from "@gastronomy/domain";
import { billContent, tableCollection, canAddTableRound, hasActiveTableSplit, tableSplitView, validateTableSplitPayment } from "@gastronomy/domain";
import { normalizeFiscalProfile, reviewFiscalOrder } from "@gastronomy/domain";
import type { KitchenMarkInput } from "@gastronomy/contracts";
import { readOwnerExceptions } from "./owner-exceptions";
import { applyFinanceScheduleChange, readFinanceBookEvents, readFinanceBookSources, saveFinanceBookEvent } from "./finance-book-storage";
import { buildFinanceBooks, validateFinanceEntry, financeClosingSnapshot, financeMonthRange, withFinanceBookResults, calculateFinanceRecovery, projectFinanceRecurringExpenses } from "@gastronomy/domain";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { mkdirSync } from "node:fs";
import Database from "better-sqlite3-multiple-ciphers";
import bcrypt from "bcryptjs";
import type { GastronomyRepository } from "@gastronomy/application";
import { AUDIT_FILTER_ACTIONS, assertTutorialProgressInput, isPriceBookRoundingIncrementMinor, normalizeImportProductsInput, validateWebSchedule } from "@gastronomy/contracts";
import type {
  AddHalfAndHalfItemInput,
  BackupContents,
  CreateCategoryInput,
  UpdateCategoryInput,
  CreateProductInput,
  HalfAndHalfAssignment,
  HalfAndHalfGroupDto,
  HalfAndHalfPricingMode,
  AddComboItemInput,
  ConfigureProductComboInput,
  CreateComboInput,
  AddOrderItemInput,
  AppSettingsDto,
  AuditEntryDto,
  BootstrapDto,
  OperatorSessionDto,
  DeliveryHistoryInput,
  DeliveryHistoryDto,
  BulkUpdateProductsInput,
  ImportProductsInput,
  BusinessDate,
  CancelOrderInput,
  ChangeOrderTableInput,
  CashMovementInput,
  CashMovementDto,
  CashSessionDto,
  CashMovementType,
  CashSessionHistoryItemDto,
  CashSessionHistoryPageDto,
  CashSessionReportDto,
  CashSessionReportFilters,
  CategoryDto,
  CloseCashSessionInput,
  CreateOrderInput,
  CustomerDto,
  CustomerProfileDto,
  SearchCustomersPageInput,
  DashboardSummaryDto,
  DeliveryLedgerDto,
  DriverDeliveryActivityDto,
  DeliveryProjectionDto,
  DetailedReportDto,
  FloorPlanShapeDto,
  Id,
  MoneyMinor,
  OpenCashSessionInput,
  OrderDto,
  OrderPrintStateDto,
  KitchenPrintScope,
  OrderType,
  OrderOperationalStatus,
  PayOrderInput,
  PaymentMethodDto,
  PrintJobDto,
  ModifierDto,
  MarkOrderServedInput,
  ProductDto,
  PriceChannel,
  PriceBookRoundingIncrementMinor,
  PriceBooksDto,
  SavePriceBookInput,
  AssignPriceBooksInput,
  RefundPaymentInput,
  ReopenOrderInput,
  RepeatOrderInput,
  CreatePurchaseInput,
  CorrectPurchaseItemCostInput,
  CorrectPurchaseItemQuantityInput,
  CorrectPurchaseMetadataInput,
  CancelPurchaseInput,
  CorrectPurchaseItemProductInput,
  PurchaseDto,
  FinanceReportDto,
  FinanceInsightsDto,
  FinanceBooksDto,
  FinanceBooksInput,
  FinanceEntryInput,
  FinanceBookEvent,
  IngredientDto, SaveIngredientInput, ProductCostConfigurationDto, SetProductCostConfigurationInput,
  FinanceExpenseDto,
  FinanceExpenseReturnDto,
  FinanceRecurringDto,
  CreateFinanceExpenseInput,
  CorrectFinanceExpenseInput,
  CorrectFinanceMonthlyExpenseInput,
  CancelFinanceExpenseInput,
  CorrectFinanceExpenseCashPaymentInput,
  CorrectFinanceExpenseClosedCashPaymentInput,
  UnmarkFinanceExpensePaymentInput,
  PayFinanceExpenseInput,
  ReceiveFinanceExpenseReturnInput,
  CreateFinanceRecurringInput,
  RestaurantTableDto,
  TableCollectionDto,
  ReportFilters,
  UpdateProductInput,
  UpdateDraftOrderInput,
  UpdateOrderItemPriceInput,
  UpdateOrderItemQuantityInput,
  ConfirmOrderInput,
  SettleDeliveryInput,
  SettleCustomerAccountInput,
  AdjustCustomerAccountInput,
  TableSectorDto,
  ReverseCashMovementInput,
  ReverseDeliverySettlementInput,
  UserDto,
  WebOrderRecord,
  WebOrderDraft,
  WebInboxEntry,
  WebPendingReference,
  WebCatalogSnapshot,
  WebStorePolicy,
  SaveTutorialProgressInput,
  TutorialProgressDto,
  ShiftAuditInput,
  ShiftAuditDto,
  ShiftOrderAuditInput,
  ShiftOrderAuditDto,
  SetDiningGuestsInput,
  DiningPerformanceInput,
  DiningPerformanceDto,
} from "@gastronomy/contracts";
import {
  csvCell,
  DEFAULT_ROLE_PERMISSIONS,
  SYSTEM_PERMISSIONS,
  assertOperationalTransition,
  assertAppSettings,
  assertMoneyMinor,
  accountPaymentMinor,
  assertAccountReversal,
  assertOrderAction,
  formatMoney,
  stockShortages,
  assertOrderItemPrice,
  assertOrderTransition,
  assertPaymentAllocation,
  businessDateFromOpening,
  calculateCashClosing,
  calculateExpectedCash,
  calculateHalfAndHalfBase,
  canCombineHalves,
  halfAndHalfItemName,
  legacyPizzaGroups,
  normalizeHalfAndHalfConfig,
  validateHalfAndHalfAssignment,
  calculateModifierCharge,
  calculateDiscountMinor,
  calculateLineTotal,
  paymentStatusFor,
  nonNegativeMoney,
  assertPermission,
  assertComboDefinition,
  calculateComboPrice,
  assertComboLineAmount,
  assertIngredientValues, calculateIngredientRecipeCost,
  captureKitchenPrint,
  getKitchenChanges,
  kitchenItems,
  snapshotKitchenOptions,
  readKitchenBaseline,
  sameKitchenPreparation,
  type KitchenSnapshot,
  applyBookAdjustment,
  calculateBookPrice,
  planLegacyChannelPrices,
  resolveCustomerAccountAdjustments,
} from "@gastronomy/domain";
import { migrations } from "./migrations";
import { readIngredients, readProductCosts, validateAffectedRecipes } from "./product-costs";
import { snapshotOrderCosts } from "./order-costs";
import { populateRepeatedOrder } from "./repeat-order";
import { captureShiftOrders, readShiftAudit, readShiftOrderAudit } from "./shift-audit";
import { getDeliveryShipments } from "./delivery-shipments";
import { attachDiningOrder, releaseDiningTableIfEmpty } from "./owner-dining";
import { summarizeDiningPerformance } from "@gastronomy/contracts";

type SqliteDatabase = InstanceType<typeof Database>;
type Row = Record<string, unknown>;

// Challenges, pairing and active sessions must enforce the same two cashier permissions.
const cashierRoleSql = `r.code IN ('CASHIER','MANAGER','ADMIN') AND u.archived=0 AND u.must_change_pin=0
  AND EXISTS (SELECT 1 FROM role_permissions rp WHERE rp.role_id=r.id GROUP BY rp.role_id
    HAVING MAX(rp.permission_code='*') OR
      (MAX(rp.permission_code='orders.create') AND MAX(rp.permission_code='orders.edit')))`;

const halfAndHalfGroupJoin = `LEFT JOIN json_each(c.half_and_half_groups_json) AS hg
  ON json_extract(hg.value, '$.id') = COALESCE(p.half_and_half_group_override, c.default_half_and_half_group_id)`;
const waiterMenuSql = `SELECT p.id,p.category_id,p.name,p.print_destination,pp.amount_minor,hg.value AS half_and_half_group
  FROM products p JOIN product_prices pp ON pp.product_id=p.id JOIN price_lists pl ON pl.id=pp.price_list_id
  JOIN categories c ON c.id=p.category_id ${halfAndHalfGroupJoin}
  WHERE p.active=1 AND p.combo_definition_json IS NULL AND c.active=1 AND pl.code='SALON' AND pl.active=1`;

function waiterSessionError(message: string) {
  return Object.assign(new Error(message), { code: "waiter_session_invalid" });
}

function halfAndHalfGroup(row: Row): HalfAndHalfGroupDto | undefined {
  return row.half_and_half_group == null ? undefined : JSON.parse(String(row.half_and_half_group));
}

function halfAndHalfCandidate(row: Row) {
  return { id: String(row.id), categoryId: String(row.category_id), halfAndHalfGroupId: halfAndHalfGroup(row)?.id ?? null };
}

function waiterMenuProduct(row: Row, defaultPricingMode: HalfAndHalfPricingMode) {
  const group = halfAndHalfGroup(row);
  return {
    ...halfAndHalfCandidate(row),
    name: String(row.name),
    priceMinor: Number(row.amount_minor),
    printDestination: row.print_destination == null ? null : String(row.print_destination),
    ...(group ? { halfAndHalfPricingMode: group.pricingMode ?? defaultPricingMode } : {}),
  };
}

// NULL inherits the category default. The empty string is an explicit opt-out.
function halfAndHalfAssignment(row: Row): HalfAndHalfAssignment {
  const override = row.half_and_half_group_override;
  if (override == null) return { mode: "INHERIT" };
  return override === "" ? { mode: "DISABLED" } : { mode: "GROUP", groupId: String(override) };
}

function halfAndHalfOverride(assignment: HalfAndHalfAssignment) {
  if (assignment.mode === "GROUP") return assignment.groupId;
  return assignment.mode === "DISABLED" ? "" : null;
}
function webInboxEntry(row: Row): WebInboxEntry {
  return {
    original: JSON.parse(String(row.original_json)),
    draft: JSON.parse(String(row.draft_json)),
    revision: Number(row.revision),
    status: row.status as WebInboxEntry["status"],
    orderId: row.order_id == null ? null : String(row.order_id),
  };
}

const SENSITIVE_AUDIT_ACTIONS = new Set<string>([...AUDIT_FILTER_ACTIONS, "WAITER_BATCH_CONFIRMED", "WAITER_BATCH_REJECTED"]);
const ACTIVE_ORDER_STATES_SQL = "'PENDING','IN_PREPARATION','READY','OUT_FOR_DELIVERY'";

// History sorting and the displayed net total must use the same closing cutoff.
const SHIFT_NET_SALES = "SUM(CASE cm.type WHEN 'SALE' THEN cm.amount_minor ELSE -cm.amount_minor END)";
const SHIFT_SALES_WHERE = `cm.type IN ('SALE','REFUND','SALE_VOID')
  AND NOT (o.cash_session_created_id = cs.id AND o.cancelled_at IS NOT NULL
    AND (cs.closed_at IS NULL OR o.cancelled_at <= cs.closed_at))`;

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administrador",
  MANAGER: "Supervisor",
  CASHIER: "Cajero",
  WAITER: "Mozo",
  DELIVERY_DRIVER: "Repartidor",
};

const DEFAULT_SETTINGS: AppSettingsDto = {
  businessName: "Delta Nube Gastronomía",
  currency: "ARS",
  halfAndHalfPricingMode: "HALF_PLUS_HALF",
  stockEnabled: false,
  maxConcurrentCashSessions: 1,
  allowCloseWithPendingOrders: false,
  touchProductPanelEnabled: false,
  deliverySettlementEnabled: false,
  deliveryFeeBelongsToDriver: true,
  halfAndHalfEnabled: true,
  deliveryDriverPaymentMode: "ACCUMULATED",
  enabledOrderStatuses: ["IN_PREPARATION", "DELIVERED"],
  quickDelayMinutes: [20, 30, 40, 45, 60],
  modules: {
    diningRoom: true,
    takeaway: true,
    delivery: true,
    modifiers: true,
    discounts: true,
    advancedStatuses: false,
  },
  printing: {
    terminalLabel: "Caja principal",
    kitchen: {
      profileName: "Comanda cocina",
      deviceName: "",
      mode: "SYSTEM_DIALOG",
      autoPaper: true,
      paperWidth: "80mm",
      charsPerLine: 42,
      copies: 1,
      cutter: true,
      cutMode: "PARTIAL",
      feedLinesBeforeCut: 4,
    },
    bill: {
      profileName: "Cuenta cliente",
      deviceName: "",
      mode: "SYSTEM_DIALOG",
      autoPaper: true,
      paperWidth: "80mm",
      charsPerLine: 42,
      copies: 1,
      cutter: true,
      cutMode: "PARTIAL",
      feedLinesBeforeCut: 4,
    },
    receiptTemplate: {
      kitchenHeader: "COMANDA",
      kitchenFooter: "",
      title: "Delta Nube Gastronomía",
      subtitle: "",
      footer: "Gracias por su compra",
      nonFiscalLegend: "Documento no fiscal",
      showOrderNumber: true,
      showDate: true,
      showTable: true,
      showWaiter: true,
      showCustomer: true,
      showItemQuantity: true,
      showItemUnitPrice: true,
      showItemTotal: true,
      showPaymentSummary: true,
    },
  },
};

const nowIso = () => new Date().toISOString();
const billHash = (order: OrderDto) => createHash("sha256").update(billContent(order)).digest("hex");
const validIsoDate = (value: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};
const boundedText = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
const flag = (value: unknown) => Number(value) === 1;
function kitchenOptionsJson(products: Row[]): string | null {
  const options = snapshotKitchenOptions(products.map(row => ({
    id: String(row.id),
    printInKitchen: flag(row.print_in_kitchen ?? 1),
    kitchenName: row.kitchen_name == null ? null : String(row.kitchen_name),
  })));
  return options ? JSON.stringify(options) : null;
}
const json = (value: unknown) => JSON.stringify(value);
const parseShapePoints = (value: unknown): Array<{ x: number; y: number }> => {
  try {
    const parsed = JSON.parse(String(value ?? "[]"));
    if (!Array.isArray(parsed)) return [];
    const points = parsed.filter(
      (point): point is { x: number; y: number } =>
        point != null &&
        typeof point === "object" &&
        Number.isFinite((point as { x?: unknown }).x) &&
        Number.isFinite((point as { y?: unknown }).y),
    );
    return points.map((point) => ({ x: Number(point.x), y: Number(point.y) }));
  } catch {
    return [];
  }
};
const jsonStringArray = (value: unknown): string[] => {
  try {
    const parsed = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
};
const normalizePhone = (value: string) => value.replace(/\D/g, "");
const normalizeCustomerSearch = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-AR");

function requireRow<T>(value: T | undefined | null, message: string): T {
  if (!value) throw new Error(message);
  return value;
}

export interface SqliteRepositoryOptions {
  adminPin?: string;
  seedStarterCatalog?: boolean;
  /** Reopening after an authorized restore must invalidate every paired phone. */
  restoringBackup?: boolean;
}

/** Never include the human credential in receipts, events or audit snapshots. */
function withoutAuthorizerPin<T extends { authorizerPin?: string }>({authorizerPin: _pin, ...businessData}: T) {
  return businessData;
}

export class SqliteGastronomyRepository implements GastronomyRepository {
  // Operational telemetry only: never persist bearer tokens or free-form diagnostics.
  private readonly waiterContacts = new Map<string, import("@gastronomy/contracts").WaiterContact>();
  readonly db: SqliteDatabase;
  readonly qrPayments: QrLedger;
  private readonly adminUserId = "user-admin";
  // The legacy single-operator desktop is NOT a verified PIN session.
  // Only the shared-mode marker survives a process restart.
  private operator: { id: string; credential: string } | null = null;
  private locked = false;
  private operatorGeneration = 0;
  private identifying = false;
  private failedLogins = 0;
  private nextLoginAt = 0;
  private lastSigner?: { id: string; roster: string };
  private mobileActorId?: string;
  private activeCashierHash: string | null = null;
  private frequentProductsCache?: { expiresAt: number; ids: string[] };

  private get actorUserId() { return this.operator?.id ?? this.adminUserId; }

  private operatorCredential(id: string) {
    const row = this.db.prepare(`SELECT u.pin_hash, u.role_id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.id=? AND u.active=1 AND u.archived=0 AND u.must_change_pin=0
        AND u.pin_hash LIKE '$2%' AND r.code <> 'DELIVERY_DRIVER'`).get(id) as
      { pin_hash: string; role_id: string } | undefined;
    if (!row) return null;
    return { hash: row.pin_hash, credential: createHash("sha256").update(JSON.stringify(row)).digest("hex") };
  }

  private forgetOperator() {
    this.operator = null;
    this.locked = true;
    this.lastSigner = undefined;
    this.operatorGeneration++;
  }

  private checkOperator() {
    if (this.operator && this.operatorCredential(this.operator.id)?.credential !== this.operator.credential)
      this.forgetOperator();
  }

  assertOperatorAvailable(version = this.operatorGeneration) {
    this.checkOperator();
    if (this.locked) throw new Error("Puesto bloqueado. Elegí un operador e ingresá su PIN.");
    if (version !== this.operatorGeneration) throw new Error("Cambió el operador. Revisá la operación antes de continuar.");
  }

  getOperatorSession(): OperatorSessionDto {
    this.checkOperator();
    const operators = this.db.prepare(`SELECT u.id, u.staff_number, u.full_name, r.code FROM users u
      JOIN roles r ON r.id=u.role_id WHERE u.active=1 AND u.archived=0 AND u.must_change_pin=0
      AND u.pin_hash LIKE '$2%' AND r.code <> 'DELIVERY_DRIVER' ORDER BY u.full_name, u.staff_number`).all() as Row[];
    return {
      locked: this.locked, identified: !!this.operator,
      operators: operators.map(row => ({
        id: String(row.id), fullName: String(row.full_name), staffNumber: Number(row.staff_number),
        roleName: ROLE_LABELS[String(row.code)] ?? String(row.code),
      })),
    };
  }

  private rememberSharedMode() {
    this.db.prepare("INSERT OR IGNORE INTO settings(key,value_json,updated_at) VALUES ('operator_lock_on_start','true',?)").run(nowIso());
  }

  lockOperator() {
    if (this.locked) return;
    this.db.transaction(() => {
      this.rememberSharedMode();
      this.audit({ entityType: "USER", entityId: this.actorUserId, action: "OPERATOR_LOCKED" });
    })();
    this.forgetOperator();
  }

  async switchOperator(input: { userId: string; pin: string }) {
    if (this.identifying) throw new Error("Ya se está verificando un operador.");
    if (Date.now() < this.nextLoginAt) throw new Error("Demasiados intentos. Esperá unos segundos y volvé a intentar.");
    const { userId, pin } = input ?? {};
    const candidate = typeof userId === "string" ? this.operatorCredential(userId) : null;
    const version = this.operatorGeneration;
    this.identifying = true;
    try {
      if (!candidate || typeof pin !== "string" || !/^\d{4,8}$/.test(pin) || !await bcrypt.compare(pin, candidate.hash)) {
        if (++this.failedLogins >= 5) this.nextLoginAt = Date.now() + 15_000;
        throw new Error("Operador o PIN incorrecto.");
      }
      this.db.transaction(() => {
        if (this.operatorGeneration !== version || this.operatorCredential(userId)?.credential !== candidate.credential)
          throw new Error("Cambió el operador durante la verificación. Volvé a ingresar.");
        this.rememberSharedMode();
        this.audit({ entityType: "USER", entityId: userId, action: "OPERATOR_IDENTIFIED",
          operatorUserId: userId, before: { operatorId: this.locked ? null : this.actorUserId } });
      })();
      this.operator = { id: userId, credential: candidate.credential };
      this.locked = false;
      this.operatorGeneration++;
      this.lastSigner = undefined;
      this.failedLogins = this.nextLoginAt = 0;
    } finally { this.identifying = false; }
  }

  canAuthorizeAsOperator(permission: "orders.edit" | "orders.discount" | "orders.cancel") {
    this.assertOperatorAvailable();
    return !!this.operator && this.currentUser().permissions.includes(permission);
  }

  private orderAuthorizer(pin: string, permission: "orders.edit" | "orders.discount" | "orders.cancel") {
    if (pin === "" && this.canAuthorizeAsOperator(permission)) return { id: this.actorUserId };
    return this.authorizePin(pin, permission);
  }
  private preparedUserPins: {
    comparisons: Map<string, Map<string, boolean>>;
    hashes: Map<string, string>;
    soleSigner?: string;
  } | null = null;
  private waiterMenuCache?: {
    changeStamp: string; version: string; inline: boolean; products: ReturnType<typeof waiterMenuProduct>[];
  };

  private waiterMenuSnapshot() {
    // waiter_menu_revision tracks catalog/pricing/modifier/settings writes on
    // this connection without invalidating on orders or payments; data_version
    // sees commits on other connections.
    const { stamp } = this.db
      .prepare(
        `SELECT (SELECT revision FROM waiter_menu_revision WHERE id = 1) || ':' || (SELECT data_version FROM pragma_data_version) AS stamp`,
      )
      .get() as { stamp: string };
    if (!this.db.inTransaction && this.waiterMenuCache?.changeStamp === stamp) return this.waiterMenuCache;
    const defaultPricingMode = this.getSettings().halfAndHalfPricingMode;
    const products = (this.db.prepare(waiterMenuSql + " ORDER BY c.sort_order,p.sort_order,p.name,p.id").all() as Row[])
      .map((row) => waiterMenuProduct(row, defaultPricingMode));
    const serialized = JSON.stringify(products);
    const snapshot = { changeStamp: stamp, products, inline: Buffer.byteLength(serialized) < 48 * 1024,
      version: createHash("sha256").update(serialized).digest("hex") };
    if (!this.db.inTransaction) this.waiterMenuCache = snapshot;
    return snapshot;
  }

  /** Yield during expensive bcrypt work once per PIN/hash for this command,
   * then recheck the credential snapshot and run authorization/write/audit in
   * one synchronous transaction. Permission and identity checks still run on
   * each call; only cryptographic comparisons are reused within this command.
   * Never hold a SQLite transaction across an await or reuse this work later. */
  async withPreparedUserPins<T>(input: unknown, operation: () => T): Promise<T> {
    const fields = input && typeof input === "object" ? input as Record<string, unknown> : {};
    const isPin = (value: unknown): value is string => typeof value === "string" && /^\d{4,8}$/.test(value);
    const pins = [...new Set([fields.authorizerPin, fields.currentPin, fields.pin, fields.newPin].filter(isPin))];
    const readCredentials = () => this.db.prepare(
      "SELECT u.id, u.pin_hash FROM users u JOIN roles r ON r.id = u.role_id WHERE u.active = 1 AND r.code <> 'DELIVERY_DRIVER' AND u.pin_hash LIKE '$2%' ORDER BY u.id",
    ).all() as { id: string; pin_hash: string }[];
    const snapshot = readCredentials();
    const operatorVersion = this.operatorGeneration;
    const cashSessionId = this.getOpenCashSessionRow()?.id ?? null;
    // The previous signer is only a search hint. Proving that a matching hash
    // was unique is valid only for the exact same roster. Always run bcrypt
    // again, never retain a PIN, and never shortcut PIN creation/uniqueness.
    const singleSigner = this.operator && isPin(fields.authorizerPin) &&
      fields.pin === undefined && fields.newPin === undefined && fields.currentPin === undefined;
    const roster = singleSigner ? createHash("sha256").update(JSON.stringify(snapshot)).digest("hex") : "";
    const hint = roster && this.lastSigner?.roster === roster
      ? snapshot.find(user => user.id === this.lastSigner?.id) : undefined;
    let soleSigner: string | undefined;
    const comparisons = new Map<string, Map<string, boolean>>();
    const hashes = new Map<string, string>();
    try {
      for (const pin of pins) {
        const results = new Map<string, boolean>();
        comparisons.set(pin, results);
        if (hint) {
          const verified = await bcrypt.compare(pin, hint.pin_hash);
          results.set(hint.pin_hash, verified);
          if (verified) { soleSigner = hint.id; continue; }
        }
        for (const hash of new Set(snapshot.map(user => user.pin_hash)))
          if (!results.has(hash)) results.set(hash, await bcrypt.compare(pin, hash));
      }
      for (const pin of new Set([fields.pin, fields.newPin].filter(isPin)))
        hashes.set(pin, await bcrypt.hash(pin, 12));
      return this.db.transaction(() => {
        this.assertOperatorAvailable(operatorVersion);
        if (JSON.stringify(readCredentials()) !== JSON.stringify(snapshot))
          throw new Error("Los usuarios cambiaron mientras se verificaba el PIN. Volvé a guardar.");
        if ((this.getOpenCashSessionRow()?.id ?? null) !== cashSessionId)
          throw new Error("Cambió el turno de caja mientras se verificaba el PIN. Revisá el movimiento y volvé a intentar.");
        if (this.preparedUserPins) throw new Error("Ya hay un cambio de usuario en curso.");
        this.preparedUserPins = { comparisons, hashes, soleSigner };
        try {
          const result = operation();
          if (result && typeof (result as { then?: unknown }).then === "function")
            throw new Error("El guardado autorizado debe ser una operación sincrónica.");
          if (roster && !soleSigner) {
            const matches = snapshot.filter(user => comparisons.get(fields.authorizerPin as string)?.get(user.pin_hash));
            if (matches.length === 1) this.lastSigner = { id: matches[0]!.id, roster };
          }
          return result;
        } finally { this.preparedUserPins = null; }
      })();
    } finally {
      for (const results of comparisons.values()) results.clear();
      comparisons.clear();
      hashes.clear();
    }
  }

  private compareUserPin(pin: string, hash: string): boolean {
    if (!this.preparedUserPins) return bcrypt.compareSync(pin, hash);
    if (!/^\d{4,8}$/.test(pin)) return false;
    const result = this.preparedUserPins.comparisons.get(pin)?.get(hash);
    if (result === undefined) throw new Error("El PIN cambió durante la verificación. Volvé a guardar.");
    return result;
  }

  private hashUserPin(pin: string): string {
    if (!this.preparedUserPins) return bcrypt.hashSync(pin, 12);
    const hash = this.preparedUserPins.hashes.get(pin);
    if (!hash) throw new Error("No se pudo preparar el PIN. Volvé a guardar.");
    return hash;
  }

  private assertPinIsUnique(pin: string, exceptUserId?: string) {
    const rows = this.db.prepare(
      "SELECT u.id, u.pin_hash FROM users u JOIN roles r ON r.id = u.role_id WHERE u.active = 1 AND r.code <> 'DELIVERY_DRIVER' AND u.pin_hash LIKE '$2%' AND u.id <> COALESCE(?, '')",
    )
      .all(exceptUserId ?? "") as { id: string; pin_hash: string }[];
    if (rows.some((row) => this.compareUserPin(pin, row.pin_hash)))
      throw new Error("Ese PIN ya está asignado a otro usuario activo.");
  }

  isInitialAdminPinSetupRequired(): boolean {
    const row = this.db.prepare("SELECT must_change_pin FROM users WHERE id=? AND active=1")
      .get(this.adminUserId) as { must_change_pin: number } | undefined;
    if (!row) throw new Error("No se pudo verificar al administrador activo de esta caja. Contactá a soporte.");
    return Boolean(row.must_change_pin);
  }

  setInitialAdminPin(input: { currentPin: string; newPin: string }): { configured: true } {
    if (typeof input?.newPin !== "string" || !/^\d{4,8}$/.test(input.newPin) || /^(\d)\1+$/.test(input.newPin) ||
        /^(0123|1234|2345|3456|4567|5678|6789|9876|8765|7654|6543|5432|4321|3210)$/.test(input.newPin) || input.newPin === "1234")
      throw new Error("Elegí un PIN de 4 a 8 dígitos que no sea fácil de adivinar.");
    const update = this.db.transaction(() => {
      const row = this.db.prepare("SELECT pin_hash,must_change_pin FROM users WHERE id=? AND active=1")
        .get(this.adminUserId) as { pin_hash: string; must_change_pin: number } | undefined;
      if (!row || !row.must_change_pin) throw new Error("La configuración inicial del PIN ya fue completada.");
      if (typeof input.currentPin !== "string" || !this.compareUserPin(input.currentPin, row.pin_hash))
        throw new Error("El PIN actual es incorrecto.");
      if (this.compareUserPin(input.newPin, row.pin_hash)) throw new Error("El nuevo PIN debe ser distinto del PIN actual.");
      this.assertPinIsUnique(input.newPin, this.adminUserId);
      this.db.prepare("UPDATE users SET pin_hash=?,must_change_pin=0,updated_at=? WHERE id=? AND must_change_pin=1")
        .run(this.hashUserPin(input.newPin), nowIso(), this.adminUserId);
      return { configured: true as const };
    });
    return update();
  }

  private cashierHasPermission(userId: string, permission: "payments.collect" | "orders.reprint") {
    const permissions = this.db.prepare(effectivePermissionsSql).all(userId, userId) as Row[];
    return permissions.some(row => row.permission_code === "*" || row.permission_code === permission);
  }

  /** Create a short-lived, single-use QR pairing challenge on the POS. */
  createWaiterChallenge(waiterUserId: string, mode: "WAITER" | "CASHIER" = "WAITER", allowTablePayments = false, allowCashierPayments = false) {
    if (mode !== "WAITER" && mode !== "CASHIER") throw new Error("Modo de acceso inválido.");
    const actor = this.currentUser();
    assertPermission(actor.permissions, "settings.manage");
    if (allowTablePayments) {
      if (mode !== "WAITER") throw new Error("La autorización de mesa es exclusiva de Modo Mozo.");
      assertPermission(actor.permissions, "payments.collect");
    }
    if (allowCashierPayments) {
      assertPermission(actor.permissions, "payments.collect");
      if (mode !== "CASHIER" || !this.cashierHasPermission(waiterUserId, "payments.collect"))
        throw new Error("Elegí un usuario de caja con permiso para cobrar.");
    }
    if (mode === "WAITER") {
      if (!this.getSettings().modules.diningRoom) throw new Error("El módulo Salón está desactivado.");
    } else if (!["CASHIER", "MANAGER", "ADMIN"].includes(actor.roleCode)) throw new Error("No tenés autorización para vincular el Modo Cajero.");
    const cashSession = this.requireOpenCashSessionRow();
    const waiter = requireRow(this.db.prepare(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.id=? AND u.active=1 AND u.must_change_pin=0 AND ${mode === "WAITER" ? "r.code='WAITER'" : cashierRoleSql}`).get(waiterUserId) as Row | undefined,
      mode === "WAITER" ? "Elegí un mozo activo con PIN propio antes de generar el QR." : "Elegí un usuario activo autorizado para pedidos y con PIN propio.");
    const challengeId = randomBytes(32).toString("base64url");
    const createdAt = nowIso();
    const expiresAt = new Date(Date.now() + 2 * 60_000).toISOString();
    this.db.prepare("DELETE FROM waiter_challenges WHERE expires_at <= ?").run(createdAt);
    this.db.prepare("INSERT INTO waiter_challenges(id,waiter_user_id,cash_session_id,expires_at,created_at,mode,allow_table_payments,allow_cashier_payments) VALUES(?,?,?,?,?,?,?,?)")
      .run(createHash("sha256").update(challengeId).digest("hex"), waiter.id, cashSession.id, expiresAt, createdAt, mode, allowTablePayments ? 1 : 0, allowCashierPayments ? 1 : 0);
    return { challengeId, expiresAt, qrPayload: JSON.stringify({ type: "waiter-pair", challengeId }) };
  }

  /** Pair an active waiter by their own PIN; only a hash of the bearer token is persisted. */
  pairWaiterSession(input: { challengeId: string; pin: string }, resume?: { pairNonce: string; requestId: string }) {
    // The relay supplies this separately from public pairing input. Never store
    // the nonce or bearer token: only the existing session token hash is stored.
    if (resume && (typeof resume.pairNonce !== "string" || !/^[a-fA-F0-9]{64}$/.test(resume.pairNonce) ||
        typeof resume.requestId !== "string" || !/^[a-zA-Z0-9_-]{8,128}$/.test(resume.requestId)))
      throw new Error("El QR venció o fue bloqueado. Generá uno nuevo en la caja.");
    const candidate = resume
      ? createHmac("sha256", Buffer.from(resume.pairNonce, "hex"))
          .update(JSON.stringify(["waiter-pair-v1", resume.requestId, input.challengeId])).digest("hex")
      : undefined;
    const run = this.db.transaction(() => {
      const challengeHash = createHash("sha256").update(input.challengeId).digest("hex");
      const challenge = this.db.prepare("SELECT * FROM waiter_challenges WHERE id=?")
        .get(challengeHash) as Row | undefined;
      if (!challenge && candidate) {
        // A consumed challenge can only recover the exact already-approved
        // session. Revocation, role changes and cash closure remain effective.
        let session: Row;
        try { session = this.requireWaiterSession(candidate); }
        catch { throw new Error("El QR venció o fue bloqueado. Generá uno nuevo en la caja."); }
        const waiter = this.db.prepare("SELECT pin_hash FROM users WHERE id=? AND active=1 AND must_change_pin=0")
          .get(session.user_id) as Row | undefined;
        if (!waiter || !bcrypt.compareSync(input.pin, String(waiter.pin_hash)))
          throw new Error("PIN de mozo incorrecto.");
        return { sessionToken: candidate, expiresAt: null, validUntil: "CASH_CLOSE" as const,
          cashSessionId: String(session.cash_session_id),
          waiter: { id: String(session.user_id), name: String(session.full_name) } };
      }
      if (!challenge || String(challenge.expires_at) <= nowIso() || Number(challenge.attempts) >= 5)
        throw new Error("El QR venció o fue bloqueado. Generá uno nuevo en la caja.");
      const openShift = this.requireOpenCashSessionRow();
      if (String(openShift.id) !== String(challenge.cash_session_id)) throw new Error("El QR pertenece a otro turno.");
      const mode = String(challenge.mode ?? "WAITER");
      const waiter = this.db.prepare(`SELECT u.id,u.full_name,u.pin_hash FROM users u JOIN roles r ON r.id=u.role_id
        WHERE u.id=? AND u.active=1 AND u.must_change_pin=0 AND ${mode === "WAITER" ? "r.code='WAITER'" : cashierRoleSql}`).get(challenge.waiter_user_id) as Row | undefined;
      if (!waiter || !bcrypt.compareSync(input.pin, String(waiter.pin_hash))) {
        throw new Error("PIN de mozo incorrecto.");
      }
      const cashSession = this.requireOpenCashSessionRow();
      const token = mode === "WAITER" && candidate ? candidate : randomUUID() + randomUUID();
      const createdAt = nowIso();
      this.db.prepare("DELETE FROM waiter_challenges WHERE id=?").run(challengeHash);
      // Keep the legacy NOT NULL column for FK-compatible migrations. An old
      // binary fails closed rather than granting an unbounded timed session.
      if (flag(challenge.allow_cashier_payments) && !this.cashierHasPermission(String(waiter.id), "payments.collect"))
        throw new Error("El usuario ya no tiene permiso para cobrar.");
      this.db.prepare("INSERT INTO waiter_sessions(token_hash,user_id,cash_session_id,expires_at,created_at,expires_on_cash_close,mode,allow_table_payments,allow_cashier_payments) VALUES(?,?,?,?,?,1,?,?,?)")
        .run(createHash("sha256").update(token).digest("hex"), waiter.id, cashSession.id, createdAt, createdAt, mode, challenge.allow_table_payments, challenge.allow_cashier_payments);
      return { sessionToken: token, expiresAt: null, validUntil: "CASH_CLOSE" as const, cashSessionId: String(cashSession.id), waiter: { id: String(waiter.id), name: String(waiter.full_name) } };
    });
    try { return run(); } catch (error) {
      if (error instanceof Error && error.message === "PIN de mozo incorrecto.")
        this.db.prepare("UPDATE waiter_challenges SET attempts=attempts+1 WHERE id=?")
          .run(createHash("sha256").update(input.challengeId).digest("hex"));
      throw error;
    }
  }

  private requireWaiterSession(token: string) {
    if (!token || token.length > 256) throw waiterSessionError("Sesión de mozo inválida.");
    const hash = createHash("sha256").update(token).digest("hex");
    const row = this.db.prepare(`SELECT s.*,u.full_name,u.active,r.code AS role_code FROM waiter_sessions s
      JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id WHERE s.token_hash=?`).get(hash) as Row | undefined;
    if (!row || row.mode !== "WAITER" || row.revoked_at || (!flag(row.expires_on_cash_close) && String(row.expires_at) <= nowIso()) || !Number(row.active) || row.role_code !== "WAITER")
      throw waiterSessionError("La sesión de mozo venció o fue revocada.");
    const openShift = this.getOpenCashSessionRow();
    if (!openShift) throw waiterSessionError("Abrí una caja antes de operar.");
    if (String(openShift.id) !== String(row.cash_session_id)) throw waiterSessionError("La sesión de mozo pertenece a otro turno.");
    return { ...row, tokenHash: hash } as Row & { tokenHash: string };
  }

  /** Validate a cashier-mode token independently from waiter sessions. */
  requireCashierSession(token: string): { userId: string; name: string; cashSessionId: string; sessionId: string; canCollect?: true } {
    if (!token || token.length > 256) throw waiterSessionError("Sesión de caja inválida.");
    const hash = createHash("sha256").update(token).digest("hex");
    const row = this.db.prepare(`SELECT s.*,u.full_name,u.active,r.code AS role_code FROM waiter_sessions s
      JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id WHERE s.token_hash=?`).get(hash) as Row | undefined;
    if (!row || row.mode !== "CASHIER" || row.revoked_at || (!flag(row.expires_on_cash_close) && String(row.expires_at) <= nowIso()) || !Number(row.active) || !["CASHIER","MANAGER","ADMIN"].includes(String(row.role_code)))
      throw waiterSessionError("La sesión de caja venció o fue revocada.");
    const openShift = this.getOpenCashSessionRow();
    if (!openShift || String(openShift.id) !== String(row.cash_session_id)) throw waiterSessionError("La sesión de caja pertenece a otro turno.");
    const allowed = this.db.prepare(`SELECT u.id FROM users u JOIN roles r ON r.id=u.role_id
      WHERE u.id=? AND ${cashierRoleSql}`).get(row.user_id);
    if (!allowed) throw waiterSessionError("El usuario no tiene permiso para operar pedidos.");
    return { userId: String(row.user_id), name: String(row.full_name), cashSessionId: String(row.cash_session_id), sessionId: hash,
      ...(flag(row.allow_cashier_payments) && this.cashierHasPermission(String(row.user_id), "payments.collect") ? { canCollect: true } : {}) };
  }

  getWaiterSessionState(token: string, paged = false) {
    const state = this.getWaiterTableState(token);
    const categories = this.db.prepare("SELECT id,name,sort_order FROM categories WHERE active=1 ORDER BY sort_order,name").all() as Row[];
    const snapshot = this.waiterMenuSnapshot();
    return {
      ...state,
      menu: { halfAndHalfEnabled: this.getSettings().halfAndHalfEnabled ?? true,
        categories: categories.map((c) => ({ id: String(c.id), name: String(c.name), sortOrder: Number(c.sort_order) })),
        products: paged && !snapshot.inline ? [] : snapshot.products,
        ...(paged ? {version: snapshot.version, productCount: snapshot.products.length} : {}) },
    };
  }

  /** Lightweight, shift-bound presence report; no menu, orders or customer data. */
  recordWaiterHeartbeat(token: string, input: { pendingCount: number; lastIssue?: string; lastIssueAt?: string }) {
    const issues = ["network", "box", "busy", "timeout", "session", "storage"];
    if (!Number.isSafeInteger(input.pendingCount) || input.pendingCount < 0 || input.pendingCount > 10000 ||
        (input.lastIssue !== undefined && !issues.includes(input.lastIssue)) ||
        (input.lastIssueAt !== undefined && (!input.lastIssue || typeof input.lastIssueAt !== "string" ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input.lastIssueAt) ||
          !Number.isFinite(Date.parse(input.lastIssueAt)) || Date.parse(input.lastIssueAt) > Date.now() + 300000 ||
          Date.parse(input.lastIssueAt) < Date.now() - 7 * 86400000)))
      throw Object.assign(new Error("Informe de contacto inválido."), { code: "invalid_heartbeat" });
    const session = this.requireWaiterSession(token);
    const serverNow = nowIso();
    const key = String(session.tokenHash);
    const previous = this.waiterContacts.get(key);
    const issueAt = input.lastIssue ? input.lastIssueAt ?? serverNow : undefined;
    const latest = issueAt && (!previous?.lastIssueAt || Date.parse(issueAt) >= Date.parse(previous.lastIssueAt));
    this.waiterContacts.set(key, {
      lastContactAt: serverNow, pendingCount: input.pendingCount,
      ...(latest ? { lastIssue: input.lastIssue as import("@gastronomy/contracts").WaiterIssue, lastIssueAt: issueAt }
        : previous?.lastIssue ? { lastIssue: previous.lastIssue, lastIssueAt: previous.lastIssueAt } : {}),
    });
    return { cashSessionId: String(session.cash_session_id), waiterId: String(session.user_id), serverNow };
  }

  /** The live table selector does not need a fresh copy of the menu. */
  getWaiterTableState(token: string) {
    const session = this.requireWaiterSession(token);
    const tables = this.db.prepare(`SELECT t.id,t.number,t.name,
      CASE WHEN o.id IS NULL THEN 'AVAILABLE' ELSE 'OCCUPIED' END AS status,o.id AS open_order_id,
      CASE WHEN o.waiter_user_id=? AND o.cash_session_created_id=? THEN 1 ELSE 0 END AS served_by_me
      FROM restaurant_tables t LEFT JOIN orders o ON o.table_id=t.id AND o.operational_status NOT IN ('DELIVERED','CANCELLED')
      WHERE t.active=1 ORDER BY t.number`).all(session.user_id, session.cash_session_id) as Row[];
    const collections = this.tableCollections(tables.map(t => t.open_order_id));
    return {
      waiterTableWorkflow: true,
      waiterHeartbeat: true,
      collectionTracking: true,
      serverNow: nowIso(),
      waiter: { id: String(session.user_id), name: String(session.full_name) },
      expiresAt: flag(session.expires_on_cash_close) ? null : String(session.expires_at),
      validUntil: flag(session.expires_on_cash_close) ? "CASH_CLOSE" as const : "TIME" as const,
      cashSessionId: String(session.cash_session_id),
      tables: tables.map((t) => ({
        id: String(t.id), number: Number(t.number),
        name: t.name == null ? `Mesa ${Number(t.number)}` : String(t.name),
        status: String(t.status), servedByMe: flag(t.served_by_me),
        ...(t.open_order_id ? {
          openOrderId: String(t.open_order_id),
          collection: collections.get(String(t.open_order_id)),
        } : {}),
      })),
    };
  }

  getWaiterMenuPage(token: string, input: { offset: number; version: string }) {
    this.requireWaiterSession(token);
    const { offset, version: expected } = input;
    if (!Number.isSafeInteger(offset) || offset < 0 || typeof expected !== "string" || !/^[a-f0-9]{64}$/.test(expected))
      throw new Error("Página de menú inválida.");
    const { version, products } = this.waiterMenuSnapshot();
    const page: typeof products = [];
    if (version !== expected) return { version, products: page, nextOffset: null };
    if (offset > products.length) throw new Error("Página de menú inválida.");
    // Bound serialized UTF-8 bytes, not just row count. Reserve space for both relay envelopes.
    let bytes = 0;
    for (let i = offset; i < products.length && page.length < 1000; i++) {
      const product = products[i]!;
      const size = Buffer.byteLength(JSON.stringify(product)) + 1;
      if (bytes + size > 400 * 1024) {
        if (!page.length) throw new Error("Un producto excede el tamaño admitido para el menú.");
        break;
      }
      bytes += size;
      page.push(product);
    }
    const next = offset + page.length;
    return { version, products: page, nextOffset: next < products.length ? next : null };
  }

  revokeWaiterSession(token: string) {
    const hash = createHash("sha256").update(token).digest("hex");
    this.db.prepare("UPDATE waiter_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL")
      .run(nowIso(), hash);
    this.waiterContacts.delete(hash);
  }

  listWaiterDevices(mode: "WAITER" | "CASHIER" = "WAITER") {
    assertPermission(this.currentUser().permissions, "settings.manage");
    if (mode !== "WAITER" && mode !== "CASHIER") throw new Error("Modo de acceso inválido.");
    return (this.db.prepare(`SELECT s.token_hash AS id,u.id AS user_id,u.full_name AS name,s.expires_at AS expiresAt,s.expires_on_cash_close,s.allow_table_payments,s.allow_cashier_payments FROM waiter_sessions s
      JOIN users u ON u.id=s.user_id JOIN roles r ON r.id=u.role_id JOIN cash_sessions cs ON cs.id=s.cash_session_id
      WHERE s.revoked_at IS NULL AND (s.expires_on_cash_close=1 OR s.expires_at>?) AND u.active=1 AND s.mode=? AND ${mode === "WAITER" ? "r.code='WAITER'" : cashierRoleSql} AND cs.status='OPEN' ORDER BY s.created_at DESC`).all(nowIso(), mode) as Row[])
      .map((row) => ({ id: String(row.id), name: String(row.name), ...(mode === "WAITER" && this.waiterContacts.has(String(row.id)) ? { contact: this.waiterContacts.get(String(row.id))! } : {}),
        ...(flag(row.allow_table_payments) ? { allowTablePayments: true } : {}),
        ...(mode === "CASHIER" && flag(row.allow_cashier_payments) && this.cashierHasPermission(String(row.user_id), "payments.collect") ? { allowCashierPayments: true } : {}),
        expiresAt: flag(row.expires_on_cash_close) ? null : String(row.expiresAt) }));
  }

  /** Lightweight authoritative scope for the outbound waiter worker. */
  getWaiterCashSessionId(): string | null {
    const cash = this.getOpenCashSessionRow();
    return cash ? String(cash.id) : null;
  }

  revokeWaiterDevice(sessionId: string) {
    assertPermission(this.currentUser().permissions, "settings.manage");
    this.db.prepare("UPDATE waiter_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL").run(nowIso(), sessionId);
    this.waiterContacts.delete(sessionId);
  }

  resetWaiterAccess() {
    assertPermission(this.currentUser().permissions, "settings.manage");
    const timestamp = nowIso();
    this.waiterContacts.clear();
    this.db.transaction(() => {
      this.db.prepare("UPDATE waiter_sessions SET revoked_at=? WHERE revoked_at IS NULL").run(timestamp);
      this.db.prepare("DELETE FROM waiter_challenges").run();
    })();
  }

  isWaiterPrintJob(jobId: string) {
    return Boolean(this.db.prepare("SELECT 1 FROM waiter_batches WHERE print_job_id=? UNION ALL SELECT 1 FROM waiter_table_payment_requests WHERE print_job_id=?").get(jobId,jobId));
  }

  private assertWaiterBatchReviewAccess() {
    const actor = this.currentUser();
    if (!("ADMIN|MANAGER|CASHIER".split("|").includes(actor.roleCode))) throw new Error("Sólo administración o caja puede revisar tandas tardías.");
    assertPermission(actor.permissions, "orders.create");
    return actor;
  }

  listDelayedWaiterBatches() {
    this.assertWaiterBatchReviewAccess();
    const rows = this.db.prepare("SELECT * FROM waiter_pending_batches WHERE status='PENDING_REVIEW' ORDER BY received_at,request_id").all() as Row[];
    return rows.map((row) => ({ requestId: String(row.request_id), tableId: String(row.table_id), tableNumber: Number(row.table_number), waiterName: String(row.waiter_name), submittedAt: row.submitted_at == null ? null : String(row.submitted_at), receivedAt: String(row.received_at), status: String(row.status), lines: (JSON.parse(String(row.lines_json)) as Array<{ productId: string; secondProductId?: string; name: string; quantity: number; note?: string; lineId: string }>).map(({productId,secondProductId,name,quantity,note})=>({productId,...(secondProductId ? {secondProductId} : {}),name,quantity,...(note ? {note} : {})})) }));
  }

  confirmDelayedWaiterBatch(input: { requestId: string }) {
    const actor = this.assertWaiterBatchReviewAccess();
    const run = this.db.transaction(() => {
      const cashier = this.requireOpenCashSessionRow();
      const prior = this.db.prepare(`SELECT b.*,s.user_id,s.cash_session_id FROM waiter_batches b JOIN waiter_sessions s ON s.token_hash=b.session_token_hash WHERE b.request_id=?`).get(input.requestId) as Row | undefined;
      if (prior) {
        if (String(prior.cash_session_id) !== String(cashier.id)) throw new Error("La tanda pertenece a otro turno de caja.");
        return { requestId: String(prior.request_id), orderId: prior.order_id == null ? null : String(prior.order_id), acceptedLineIds: JSON.parse(String(prior.accepted_line_ids_json)) as string[], printJobId: prior.print_job_id == null ? null : String(prior.print_job_id), status: String(prior.status), created: false };
      }
      const pending = requireRow(this.db.prepare("SELECT * FROM waiter_pending_batches WHERE request_id=?").get(input.requestId) as Row | undefined, "La tanda pendiente ya no existe.");
      if (String(pending.status) === "REJECTED") throw new Error("La tanda fue rechazada.");
      if (String(pending.cash_session_id) !== String(cashier.id)) throw new Error("La tanda pertenece a otro turno de caja.");
      const waiter = this.db.prepare(`SELECT 1 FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? AND u.active=1 AND r.code='WAITER'`).get(pending.user_id);
      requireRow(waiter, "El mozo asociado ya no está activo.");
      const lines = (JSON.parse(String(pending.lines_json)) as Array<{lineId:string;productId:string;secondProductId?:string;quantity:number;note?:string|null}>).map((line) => ({...line, ...(line.note ? {note:line.note} : {note:undefined})}));
      this.db.prepare("DELETE FROM waiter_pending_batch_lines WHERE request_id=?").run(input.requestId);
      this.db.prepare("DELETE FROM waiter_pending_batches WHERE request_id=?").run(input.requestId);
      const token = randomUUID() + randomUUID();
      const tokenHash = createHash("sha256").update(token).digest("hex");
      this.db.prepare("INSERT INTO waiter_sessions(token_hash,user_id,cash_session_id,expires_at,created_at) VALUES(?,?,?,?,?)").run(tokenHash,pending.user_id,cashier.id,new Date(Date.now()+60_000).toISOString(),nowIso());
      try {
        const result = this.submitWaiterBatch(token, { requestId: String(pending.request_id), tableId: String(pending.table_id), expectedOrderId: pending.expected_order_id == null ? null : String(pending.expected_order_id), submittedAt: nowIso(), ...(pending.print_mode == null ? {} : { printMode: String(pending.print_mode) as "FULL"|"ADDED"|"NONE" }), lines });
        // The mobile retry's payload hash is the original receipt hash; confirmation must not
        // mutate expectedCashSessionId (or otherwise make a lost-ACK retry look like a conflict).
        this.db.prepare("UPDATE waiter_batches SET payload_hash=? WHERE request_id=?").run(pending.payload_hash,input.requestId);
        this.audit({ entityType:"WAITER_BATCH", entityId:input.requestId, action:"WAITER_BATCH_CONFIRMED", permission:"orders.create", before:pending, after:{...result, reviewedBy:actor.id, reviewedAt:nowIso()} });
        return result;
      } finally { this.db.prepare("UPDATE waiter_sessions SET revoked_at=? WHERE token_hash=?").run(nowIso(),tokenHash); }
    });
    return run();
  }

  rejectDelayedWaiterBatch(input: { requestId: string }) {
    const actor = this.assertWaiterBatchReviewAccess();
    this.db.transaction(() => {
      const pending = requireRow(this.db.prepare("SELECT * FROM waiter_pending_batches WHERE request_id=?").get(input.requestId) as Row | undefined, "La tanda pendiente ya no existe.");
      const changed = this.db.prepare("UPDATE waiter_pending_batches SET status='REJECTED' WHERE request_id=? AND status='PENDING_REVIEW'").run(input.requestId);
      if (Number(changed.changes)) this.audit({ entityType:"WAITER_BATCH", entityId:input.requestId, action:"WAITER_BATCH_REJECTED", permission:"orders.create", before:pending, after:{status:"REJECTED",reviewedBy:actor.id,reviewedAt:nowIso()} });
    })();
  }

  getWaiterBatch(token: string, requestId: string) {
    const session = this.requireWaiterSession(token);
    const pending = this.db.prepare(`SELECT * FROM waiter_pending_batches WHERE request_id=? AND user_id=?`)
      .get(requestId, session.user_id) as Row | undefined;
    if (pending) return { requestId: String(pending.request_id), orderId: null, status: String(pending.status), acceptedLineIds: [], printJobId: null };
    const row = this.db.prepare(`SELECT b.* FROM waiter_batches b JOIN waiter_sessions owner ON owner.token_hash=b.session_token_hash
      WHERE b.request_id=? AND owner.user_id=?`)
      .get(requestId, session.user_id) as Row | undefined;
    if (!row) return null;
    const printJob = row.print_job_id ? this.db.prepare("SELECT status,last_error FROM print_jobs WHERE id=?").get(row.print_job_id) as Row | undefined : undefined;
    return { requestId: String(row.request_id), orderId: row.order_id == null ? null : String(row.order_id), status: String(printJob?.status ?? row.status),
      acceptedLineIds: JSON.parse(String(row.accepted_line_ids_json)) as string[],
      printJobId: row.print_job_id == null ? null : String(row.print_job_id), ...((printJob?.last_error ?? row.error) ? { error: String(printJob?.last_error ?? row.error) } : {}) };
  }

  private waiterSplitView(order: OrderDto) {
    return {
      ...tableSplitView(order),
      methods: this.listPaymentMethods().filter(m => m.active && !["ACCOUNT", "MP_QR"].includes(m.code))
        .map(({ code, name }) => ({ code, name })),
      canPrint: isDirectKitchenPrinterConfigured(this.getSettings().printing.bill),
    };
  }

  submitWaiterTablePayment(token: string, p: Record<string, unknown>) {
    const { requestId, tableId, orderId, action } = p;
    if (typeof requestId !== "string" || requestId.length < 16 || requestId.length > 128 ||
        typeof tableId !== "string" || typeof orderId !== "string" ||
        (action !== "PAY" && action !== "PRINT" && action !== "REQUEST_VOID"))
      throw new Error("Solicitud de cobro de mesa inválida.");
    const run = this.db.transaction(() => {
      const session = this.requireWaiterSession(token);
      if (!flag(session.allow_table_payments) || !this.getSettings().modules.diningRoom)
        throw new Error("El dispositivo no está habilitado para cobrar mesas.");
      // Re-check ownership, current order and cash shift for every operation, including retries.
      const table = this.getWaiterTable(token, { tableId });
      if (table.orderId !== orderId || !table.split) throw new Error("La mesa cambió. Actualizala antes de cobrar.");
      const actorId = String(session.user_id);
      const payload = JSON.stringify([action, tableId, p.methodCode, p.amountMinor, p.split, p.paymentId]);
      const prior = this.db.prepare("SELECT * FROM waiter_table_payment_requests WHERE request_id=?").get(requestId) as Row | undefined;
      if (prior) {
        if (prior.user_id !== actorId || prior.order_id !== orderId || prior.payload !== payload)
          throw new Error("Solicitud de cobro de mesa repetida con datos diferentes.");
        return { created: false, paymentId: String(prior.payment_id), split: table.split, printJobId: null };
      }
      const previousActor = this.mobileActorId;
      this.mobileActorId = actorId;
      try {
        let paymentId: string;
        let printJobId: string | null = null;
        if (action === "PAY") {
          if (!p.split || typeof p.split !== "object" || typeof p.amountMinor !== "number" ||
              typeof p.methodCode !== "string" || !table.split.methods.some(m => m.code === p.methodCode))
            throw new Error("Elegí una modalidad y un medio de pago habilitado para la mesa.");
          const paid = this.postOrderPayment({
            orderId, split: p.split as NonNullable<PayOrderInput["split"]>,
            payments: [{ methodCode: p.methodCode, amountMinor: p.amountMinor }],
          }, false, actorId);
          const existingIds = new Set(table.split.history.map(h => h.paymentId));
          const added = paid.payments.find(payment => !existingIds.has(payment.id));
          if (!added?.split) throw new Error("No se pudo registrar el pago de la mesa.");
          paymentId = added.id;
        } else {
          const payment = this.getOrder(orderId).payments.find(payment => payment.id === p.paymentId);
          if (!payment?.split || payment.refundableMinor <= 0) throw new Error("No hay un cobro vigente en esta mesa.");
          paymentId = payment.id;
          if (action === "PRINT") {
            if (!table.split.canPrint) throw new Error("Configurá la impresora directa de cuentas en la caja.");
            printJobId = this.queuePrint(orderId, "CUSTOMER_BILL", "FULL", paymentId).jobId;
          } else if (!payment.split.voidRequested) {
            this.db.prepare("UPDATE payments SET table_split_json=? WHERE id=?")
              .run(JSON.stringify({ ...payment.split, voidRequested: true }), paymentId);
            this.db.prepare("UPDATE orders SET version=version+1,updated_at=? WHERE id=?").run(nowIso(), orderId);
            this.audit({ entityType: "ORDER", entityId: orderId, action: "TABLE_PAYMENT_VOID_REQUESTED", after: { paymentId } });
          }
        }
        this.db.prepare(`INSERT INTO waiter_table_payment_requests(request_id,user_id,order_id,payload,payment_id,print_job_id)
          VALUES(?,?,?,?,?,?)`).run(requestId, actorId, orderId, payload, paymentId, printJobId);
        return { created: true, paymentId, split: this.waiterSplitView(this.getOrder(orderId)), printJobId };
      } finally { this.mobileActorId = previousActor; }
    });
    return run();
  }

  getWaiterTable(token: string, input: { tableId: string }) {
    const session = this.requireWaiterSession(token);
    requireRow(this.db.prepare("SELECT id FROM restaurant_tables WHERE id=? AND active=1").get(input.tableId) as Row | undefined, "La mesa no existe o está inactiva.");
    const orders = this.db.prepare("SELECT id,waiter_user_id,cash_session_created_id FROM orders WHERE table_id=? AND operational_status NOT IN ('DELIVERED','CANCELLED') ORDER BY created_at").all(input.tableId) as Row[];
    if (orders.length > 1) throw new Error("La mesa tiene varios pedidos abiertos; consultá en caja.");
    const order = orders[0];
    if (order && String(order.waiter_user_id) !== String(session.user_id)) throw new Error("La mesa está asignada a otro mozo.");
    if (order && String(order.cash_session_created_id) !== String(session.cash_session_id)) throw new Error("El pedido pertenece a otro turno de caja.");
    const kitchen = this.getSettings().printing.kitchen;
    const canPrint = isDirectKitchenPrinterConfigured(kitchen);
    if (!order) return { tableId: input.tableId, orderId: null, items: [], canPrint, canReprint: false, canPrintLast: false, hasPrinted: false };
    const dto = this.getOrder(String(order.id));
    if (dto.lifecycleStatus !== "CONFIRMED") throw new Error("El pedido de la mesa todavía no está confirmado en caja.");
    const hasPrinted = Boolean(this.db.prepare("SELECT 1 FROM print_jobs WHERE order_id=? AND kind='KITCHEN_ORDER' AND status='PRINTED' LIMIT 1").get(order.id));
    const last = this.db.prepare("SELECT json_array_length(kitchen_snapshot_json, '$.order.items') AS count FROM waiter_batches WHERE order_id=? AND kitchen_snapshot_json IS NOT NULL ORDER BY rowid DESC LIMIT 1").get(order.id) as Row | undefined;
    const canPrintLast = Number(last?.count) > 0;
    return { tableId: input.tableId, orderId: String(order.id), ...(flag(session.allow_table_payments) && this.getSettings().modules.diningRoom ? { split: this.waiterSplitView(dto) } : {}), items: dto.items.map(i => ({ name: i.productNameSnapshot, quantity: i.quantity, note: i.notes ?? "" })), canPrint, canReprint: kitchenItems(dto.items).length > 0, canPrintLast, hasPrinted };
  }

  reprintWaiterTable(token: string, input: { tableId: string; orderId: string; requestId: string; scope: "FULL" | "ADDED" }) {
    const session = this.requireWaiterSession(token);
    if (!input.requestId || !["FULL", "ADDED"].includes(input.scope)) throw new Error("La solicitud de reimpresión no es válida.");
    return this.db.transaction(() => {
      this.requireOpenCashSessionRow();
      requireRow(this.db.prepare("SELECT id FROM restaurant_tables WHERE id=? AND active=1").get(input.tableId) as Row | undefined, "La mesa no existe o está inactiva.");
      const order = requireRow(this.db.prepare("SELECT * FROM orders WHERE id=? AND table_id=? AND operational_status NOT IN ('DELIVERED','CANCELLED')").get(input.orderId,input.tableId) as Row | undefined, "El pedido ya no está abierto en esa mesa.");
      if (String(order.waiter_user_id) !== String(session.user_id)) throw new Error("El pedido pertenece a otro mozo.");
      if (String(order.cash_session_created_id) !== String(session.cash_session_id)) throw new Error("El pedido pertenece a otro turno de caja.");
      const prior = this.db.prepare("SELECT r.*,j.status AS job_status FROM waiter_reprints r JOIN print_jobs j ON j.id=r.print_job_id WHERE r.request_id=?").get(input.requestId) as Row | undefined;
      if (prior) {
        if (String(prior.order_id) !== input.orderId || String(prior.table_id) !== input.tableId || String(prior.scope) !== input.scope) throw new Error("El identificador de reimpresión ya existe con otro contenido.");
        return { requestId: input.requestId, orderId: input.orderId, printJobId: String(prior.print_job_id), status: String(prior.job_status), created: false };
      }
      if (this.db.prepare("SELECT 1 FROM print_jobs WHERE order_id=? AND kind='KITCHEN_ORDER' AND status IN ('QUEUED','RECOVERING','FAILED') LIMIT 1").get(input.orderId)) throw new Error("Hay una comanda pendiente o fallida; resolvela antes de reimprimir.");
      const kitchen = this.getSettings().printing.kitchen;
      if (!isDirectKitchenPrinterConfigured(kitchen)) throw new Error("La impresión directa de cocina no está configurada.");
      if (order.lifecycle_status !== "CONFIRMED") throw new Error("El pedido de la mesa todavía no está confirmado.");
      const current = this.getOrder(input.orderId);
      let dto = current;
      let quantities: Record<string, number> = Object.fromEntries(current.items.map(i => [i.id, i.quantity]));
      let isReprint = Boolean(this.db.prepare("SELECT 1 FROM print_jobs WHERE order_id=? AND kind='KITCHEN_ORDER' AND status='PRINTED' LIMIT 1").get(input.orderId));
      if (input.scope === "ADDED") {
        const latest = this.db.prepare("SELECT kitchen_snapshot_json,created_at FROM waiter_batches WHERE order_id=? AND kitchen_snapshot_json IS NOT NULL ORDER BY rowid DESC LIMIT 1").get(input.orderId) as Row | undefined;
        if (!latest) throw new Error("No hay una tanda móvil disponible para imprimir.");
        const last = JSON.parse(String(latest.kitchen_snapshot_json)) as {order: OrderDto; quantities: Record<string,number>};
        dto = last.order;
        if (!dto.items.length) throw new Error("La última tanda no tiene productos para imprimir en cocina.");
        quantities = { ...current.kitchenPrintedQuantities };
        for (const item of dto.items)
          quantities[item.id] = Math.max(quantities[item.id] ?? 0, last.quantities[item.id] ?? item.quantity);
        isReprint = Boolean(this.db.prepare("SELECT 1 FROM print_jobs WHERE order_id=? AND kind='KITCHEN_ORDER' AND status='PRINTED' AND created_at>=? LIMIT 1").get(input.orderId,latest.created_at));
      }
      const snapshot = JSON.stringify(input.scope === "FULL"
        ? captureKitchenPrint(current, "FULL", isReprint)
        : this.waiterAdditionSnapshot(dto, quantities, isReprint));
      const jobId=randomUUID();
      this.db.prepare("INSERT INTO print_jobs(id,order_id,kind,status,printer_name,copies,created_at,kitchen_snapshot_json) VALUES(?,?,'KITCHEN_ORDER','QUEUED',?,?,?,?)").run(jobId,input.orderId,kitchen.deviceName,kitchen.copies,nowIso(),snapshot);
      this.db.prepare("INSERT INTO waiter_reprints(request_id,order_id,table_id,scope,print_job_id,status,created_at) VALUES(?,?,?,?,?,'QUEUED',?)").run(input.requestId,input.orderId,input.tableId,input.scope,jobId,nowIso());
      return {requestId:input.requestId,orderId:input.orderId,printJobId:jobId,status:"QUEUED",created:true};
    })();
  }

  submitWaiterBatch(token: string, input: { requestId: string; tableId: string; expectedOrderId?: string | null; expectedCashSessionId?: string; submittedAt?: number | string; printMode?: "FULL" | "ADDED" | "NONE"; lines: Array<{ lineId: string; productId: string; secondProductId?: string; quantity: number; note?: string }> }) {
    const session = this.requireWaiterSession(token);
    if (input.expectedCashSessionId && input.expectedCashSessionId !== String(session.cash_session_id)) throw new Error("El turno cambió. Actualizá la aplicación antes de enviar.");
    if (!input.requestId || input.requestId.length > 128 || !input.lines.length || input.lines.length > 80)
      throw new Error("La tanda no es válida.");
    const submittedRaw = input.submittedAt;
    const submittedDate = typeof submittedRaw === "number" ? new Date(submittedRaw) : typeof submittedRaw === "string" ? new Date(submittedRaw) : null;
    const validSubmittedAt = submittedDate && Number.isFinite(submittedDate.getTime()) && submittedDate.getTime() <= Date.now() ? submittedDate.toISOString() : null;
    const submittedAt = validSubmittedAt;
    // Keep the established receipt hash stable: submittedAt is a transport safety signal,
    // not part of the order content, so changing it cannot bypass requestId idempotency.
    const hashPayload = { tableId: input.tableId, expectedOrderId: input.expectedOrderId ?? null, expectedCashSessionId: input.expectedCashSessionId ?? null, ...(input.printMode !== undefined ? { printMode: input.printMode } : {}), lines: input.lines.map((line) => ({ lineId: line.lineId, productId: line.productId, ...(line.secondProductId ? { secondProductId: line.secondProductId } : {}), quantity: line.quantity, note: line.note?.trim() || null })) };
    const payloadHash = createHash("sha256").update(JSON.stringify(hashPayload)).digest("hex");
    const printMode = input.printMode ?? (input.expectedOrderId ? "ADDED" : "FULL");
    if (!["FULL","ADDED","NONE"].includes(printMode)) throw new Error("El modo de impresión no es válido.");
    const run = this.db.transaction(() => {
      const existing = this.db.prepare("SELECT * FROM waiter_batches WHERE request_id=?").get(input.requestId) as Row | undefined;
      if (existing) {
        const owner = this.db.prepare("SELECT user_id,cash_session_id FROM waiter_sessions WHERE token_hash=?").get(existing.session_token_hash) as Row | undefined;
        if (!owner || String(owner.user_id) !== String(session.user_id) || String(owner.cash_session_id) !== String(session.cash_session_id)) throw new Error("El identificador de tanda ya fue usado.");
        if (String(existing.payload_hash) !== payloadHash) throw new Error("El identificador de tanda ya existe con otro contenido.");
        return { requestId: String(existing.request_id), orderId: existing.order_id == null ? null : String(existing.order_id), acceptedLineIds: JSON.parse(String(existing.accepted_line_ids_json)) as string[], printJobId: existing.print_job_id == null ? null : String(existing.print_job_id), status: String(existing.status), created: false };
      }
      const pendingExisting = this.db.prepare("SELECT * FROM waiter_pending_batches WHERE request_id=?").get(input.requestId) as Row | undefined;
      if (pendingExisting) {
        if (String(pendingExisting.user_id) !== String(session.user_id) || String(pendingExisting.cash_session_id) !== String(session.cash_session_id) || String(pendingExisting.payload_hash) !== payloadHash)
          throw new Error("El identificador de tanda ya existe con otro contenido.");
        return { requestId: String(pendingExisting.request_id), orderId: null, acceptedLineIds: [], printJobId: null, status: String(pendingExisting.status), created: false };
      }
      const delayMs = submittedAt ? Date.now() - new Date(submittedAt).getTime() : Number.POSITIVE_INFINITY;
      if (delayMs > 60_000) {
        const tableSnapshot = requireRow(this.db.prepare("SELECT number,name FROM restaurant_tables WHERE id=? AND active=1").get(input.tableId) as Row | undefined, "La mesa no existe o está inactiva.");
        const lineIds = [...new Set(input.lines.map((line) => line.lineId))];
        if (lineIds.length !== input.lines.length || input.lines.some((line) => !line.lineId || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99)) throw new Error("Hay líneas repetidas o cantidades inválidas.");
        if (this.db.prepare(`SELECT 1 FROM waiter_batch_lines WHERE line_id IN (${lineIds.map(() => "?").join(",")})`).get(...lineIds) || this.db.prepare(`SELECT 1 FROM waiter_pending_batch_lines WHERE line_id IN (${lineIds.map(() => "?").join(",")})`).get(...lineIds)) throw new Error("Una o más líneas ya fueron recibidas.");
        const lines = input.lines.map((line) => {
          const product = this.db.prepare("SELECT name FROM products WHERE id=?").get(line.productId) as Row | undefined;
          const second = line.secondProductId ? this.db.prepare("SELECT name FROM products WHERE id=?").get(line.secondProductId) as Row | undefined : undefined;
          const firstName = String(product?.name ?? line.productId);
          const name = line.secondProductId ? `Mitad y mitad · ${firstName} / ${String(second?.name ?? line.secondProductId)}` : firstName;
          return { ...line, name, note: line.note?.trim() || null };
        });
        this.db.prepare(`INSERT INTO waiter_pending_batches(request_id,user_id,cash_session_id,table_id,table_number,waiter_name,expected_order_id,submitted_at,received_at,payload_hash,status,lines_json,print_mode)
          VALUES(?,?,?,?,?,?,?,?,?,?,'PENDING_REVIEW',?,?)`).run(input.requestId, session.user_id, session.cash_session_id, input.tableId, tableSnapshot.number, session.full_name, input.expectedOrderId ?? null, submittedAt, nowIso(), payloadHash, JSON.stringify(lines),input.printMode ?? null);
        for (const line of lines) this.db.prepare("INSERT INTO waiter_pending_batch_lines(line_id,request_id,product_id,name,quantity,note) VALUES(?,?,?,?,?,?)").run(line.lineId,input.requestId,line.productId,line.name,line.quantity,line.note);
        return { requestId: input.requestId, orderId: null, acceptedLineIds: [], printJobId: null, status: "PENDING_REVIEW", created: true };
      }
      const table = this.db.prepare("SELECT id FROM restaurant_tables WHERE id=? AND active=1").get(input.tableId);
      requireRow(table, "La mesa no existe o está inactiva.");
      if (!this.getSettings().modules.diningRoom) throw new Error("El módulo Salón está desactivado.");
      const lineIds = [...new Set(input.lines.map((line) => line.lineId))];
      if (lineIds.length !== input.lines.length || input.lines.some((line) => !line.lineId || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 99))
        throw new Error("Hay líneas repetidas o cantidades inválidas.");
      const duplicate = this.db.prepare(`SELECT line_id FROM waiter_batch_lines WHERE line_id IN (${lineIds.map(() => "?").join(",")})
        UNION ALL SELECT line_id FROM waiter_pending_batch_lines WHERE line_id IN (${lineIds.map(() => "?").join(",")}) LIMIT 1`).get(...lineIds, ...lineIds);
      if (duplicate) throw new Error("Una o más líneas ya fueron recibidas.");
      const lookupProduct = this.db.prepare(waiterMenuSql + " AND p.id=?");
      const halfEnabled = this.getSettings().halfAndHalfEnabled ?? true;
      for (const line of input.lines) {
        const first = requireRow(lookupProduct.get(line.productId) as Row | undefined, "Un producto ya no está disponible en el menú del salón. Actualizá y revisá la tanda.");
        if (!line.secondProductId) continue;
        if (!halfEnabled) throw new Error("La opción mitad y mitad está deshabilitada.");
        const second = requireRow(lookupProduct.get(line.secondProductId) as Row | undefined, "La otra mitad ya no está disponible en el menú del salón.");
        if (!canCombineHalves(halfAndHalfCandidate(first), halfAndHalfCandidate(second)))
          throw new Error("Elegí dos variedades distintas que pertenezcan al mismo grupo de mitades.");
      }
      const openOrders = this.db.prepare("SELECT id,waiter_user_id,lifecycle_status,operational_status FROM orders WHERE table_id=? AND operational_status NOT IN ('DELIVERED','CANCELLED') ORDER BY created_at")
        .all(input.tableId) as Row[];
      if (openOrders.length > 1) throw new Error("La mesa tiene varios pedidos abiertos; resolvelo desde la caja.");
      const existingOrder = openOrders[0];
      if (existingOrder && (String(existingOrder.id) !== String(input.expectedOrderId ?? "") || String(existingOrder.waiter_user_id) !== String(session.user_id)))
        throw new Error("La mesa cambió desde que la abriste. Actualizá las mesas antes de enviar.");
      if (!existingOrder && input.expectedOrderId) throw new Error("El pedido de la mesa ya se cerró o cambió. Actualizá las mesas.");
      if (existingOrder && String(existingOrder.lifecycle_status) !== "CONFIRMED") throw new Error("El pedido de la mesa todavía no está confirmado en la caja.");
      if (existingOrder) this.checkMobileKitchenQueue(String(existingOrder.id), printMode !== "NONE");
      this.db.prepare(`INSERT INTO waiter_batches(request_id,session_token_hash,expected_order_id,payload_hash,accepted_line_ids_json,status,created_at,print_mode) VALUES(?,?,?,?,?,'RECEIVING',?,?)`)
        .run(input.requestId, session.tokenHash, input.expectedOrderId ?? null, payloadHash, JSON.stringify(lineIds), nowIso(),printMode);
      const orderId = existingOrder ? String(existingOrder.id) : this.createOrder({ idempotencyKey: input.requestId, terminalId: `waiter-session:${String(session.user_id)}`, type: "DINE_IN", tableId: input.tableId, waiterUserId: String(session.user_id) }).id;
      const kitchen = this.getSettings().printing.kitchen;
      const canPrint = isDirectKitchenPrinterConfigured(kitchen);
      const before = existingOrder ? this.getOrder(orderId) : null;
      for (const line of input.lines) {
        if (line.secondProductId) this.addHalfAndHalfItem({ orderId, firstProductId: line.productId, secondProductId: line.secondProductId, quantity: line.quantity, notes: line.note ?? null });
        else this.addOrderItem({ orderId, productId: line.productId, quantity: line.quantity, notes: line.note ?? null });
        this.db.prepare("INSERT INTO waiter_batch_lines(line_id,request_id,product_id,quantity,note) VALUES(?,?,?,?,?)")
          .run(line.lineId, input.requestId, line.productId, line.quantity, line.note?.trim() || null);
      }
      if (!existingOrder) this.confirmOrder({ orderId, idempotencyKey: `${input.requestId}:confirm`, terminalId: `waiter-session:${String(session.user_id)}` });
      // Snapshot is immutable and scoped to this batch, not the whole table's prior kitchen history.
      const orderNow = this.getOrder(orderId);
      const { batchOrder, quantities } = this.mobileKitchenBatch(before, orderNow, printMode === "FULL");
      const batchSnapshot = JSON.stringify({ order: { ...batchOrder, kitchenPrintScope: "ADDED", isReprint: false }, quantities });
      this.db.prepare("UPDATE waiter_batches SET kitchen_snapshot_json=? WHERE request_id=?").run(batchSnapshot,input.requestId);
      const hasProducts = (printMode === "FULL" ? kitchenItems(orderNow.items) : batchOrder.items).length > 0;
      if (hasProducts && input.printMode && input.printMode !== "NONE" && !canPrint)
        throw new Error("La impresora de cocina no está configurada. Actualizá la mesa y usá Confirmar para guardar el pedido.");
      if (!hasProducts || !canPrint || printMode === "NONE") {
        this.db.prepare("UPDATE waiter_batches SET order_id=?,status='RECORDED' WHERE request_id=?").run(orderId, input.requestId);
        return { requestId: input.requestId, orderId, acceptedLineIds: lineIds, printJobId: null, status: "RECORDED", created: true };
      }
      const jobId = this.queueMobileKitchenPrint(printMode === "FULL"
        ? captureKitchenPrint(orderNow, "FULL")
        : this.waiterAdditionSnapshot(batchOrder, quantities, false));
      this.db.prepare("UPDATE waiter_batches SET order_id=?,print_job_id=?,status='QUEUED' WHERE request_id=?").run(orderId, jobId, input.requestId);
      return { requestId: input.requestId, orderId, acceptedLineIds: lineIds, printJobId: jobId, status: "QUEUED", created: true };
    });
    // The relay has its own verified identity. Never attribute a mobile
    // command to the cashier (or the implicit admin on a locked desktop).
    const previousActor = this.mobileActorId;
    this.mobileActorId = String(session.user_id);
    try { return run(); }
    finally { this.mobileActorId = previousActor; }
  }

  updateOrderIntake(input: UpdateOrderIntakeInput) {
    const actor = this.currentUser();
    if (!actor.permissions.includes("*")) assertPermission(actor.permissions, "orders.edit");
    return this.db.transaction(() => {
      const updated = updateDesktopIntake(this, input, String(this.requireOpenCashSessionRow().id), actor.fullName);
      if (input.action !== "EDIT") this.audit({
        entityType: "ORDER", entityId: input.orderId, action: "INTAKE_" + input.action, after: updated.intake,
      });
      return updated;
    })();
  }

  getCashierState(token: string, offset = 0, onlyOrderId?: string) {
    const session = this.requireCashierSession(token);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Página de pedidos inválida.");
    const rows = this.db.prepare(this.orderRowsSql(`o.cash_session_created_id=? AND o.type!='DINE_IN'
      AND o.operational_status NOT IN ('DELIVERED','CANCELLED')${onlyOrderId ? " AND o.id=?" : ""}`) +
      " ORDER BY (o.lifecycle_status='DRAFT') DESC, o.created_at DESC, o.number DESC LIMIT 81 OFFSET ?")
      .all(session.cashSessionId, ...(onlyOrderId ? [onlyOrderId] : []), offset) as Row[];
    const page = rows.slice(0, 80);
    const details = new Map(this.loadOrderDtos(page.filter(row => row.intake_session === session.sessionId && row.lifecycle_status === "DRAFT"))
      .map(order => [order.id, order]));
    const orders = [];
    let bytes = 0;
    for (const row of page) {
      const id = String(row.id);
      const own = details.get(id);
      const intake = readIntake(row) ?? {
        channel: "COUNTER", state: "EDITING", owner: "DESKTOP", ownerName: "Caja",
        revision: 0, updatedAt: String(row.updated_at),
      };
      const summary = {
        id, number: Number(row.shift_number ?? row.number), type: String(row.type), version: Number(row.version),
        operationalStatus: String(row.operational_status), lifecycleStatus: String(row.lifecycle_status),
        ...(session.canCollect ? { balanceMinor: Math.max(0, Number(row.total_minor) - Number(row.paid_minor)) } : {}),
        customerNameSnapshot: row.customer_name_snapshot as string | null,
        customerPhoneSnapshot: row.customer_phone_snapshot as string | null,
        customerId: own?.customerId ?? null, deliveryAddressSnapshot: own?.deliveryAddressSnapshot ?? null,
        deliveryFeeMinor: own?.deliveryFeeMinor ?? 0, promisedAt: row.promised_at as string | null,
        scheduled: flag(row.scheduled), notes: own?.notes ?? null,
        totalMinor: Number(row.total_minor), createdAt: String(row.created_at),
        intake: { ...intake, mine: !!own },
        items: (own?.items ?? []).map(item => ({
          id: item.id, quantity: item.quantity, lineTotalMinor: item.lineTotalMinor, notes: item.notes,
          productNameSnapshot: [item.productNameSnapshot,
            ...(item.comboComponents ?? []).map(c => [c.nameSnapshot, ...c.modifiers.map(m => m.nameSnapshot)].join(" + ")),
            ...item.modifiers.map(m => m.nameSnapshot)].join(" + "),
        })),
      };
      bytes += Buffer.byteLength(JSON.stringify(summary));
      if (orders.length && bytes > 420 * 1024) break;
      orders.push(summary);
    }
    return {
      expiresAt: null, validUntil: "CASH_CLOSE" as const, cashSessionId: session.cashSessionId,
      cashier: { id: session.userId, name: session.name }, orders,
      canCollect: !!session.canCollect,
      canPrintBill: this.cashierHasPermission(session.userId, "orders.reprint") &&
        isDirectKitchenPrinterConfigured(this.getSettings().printing.bill),
      diningRoom: this.getSettings().modules.diningRoom,
      nextOffset: rows.length > orders.length ? offset + orders.length : null,
    };
  }

  getCashierTables(token: string) {
    const session = this.requireCashierSession(token);
    return this.cashierDiningRoom(session.cashSessionId, undefined, {
      canCollect: session.canCollect,
      canPrintDocuments: this.cashierHasPermission(session.userId, "orders.reprint"),
    });
  }

  private cashierDiningRoom(shift: string, tableId?: string, access: { canCollect?: boolean; canPrintDocuments?: boolean } = {}) {
    const settings = this.getSettings();
    if (!settings.modules.diningRoom) throw new Error("Activá Salón en caja para cargar mesas.");
    const waiters = (this.db.prepare(`SELECT u.id, u.full_name, u.staff_number FROM users u
      JOIN roles r ON r.id=u.role_id WHERE r.code='WAITER' AND u.active=1 AND u.archived=0
      ORDER BY u.full_name, u.staff_number`).all() as Row[])
      .map(w => ({ id: String(w.id), name: String(w.full_name), staffNumber: Number(w.staff_number) }));
    const waiterIds = new Set(waiters.map(w => w.id));
    const rows = this.db.prepare(`SELECT t.id, t.number, t.name, o.id AS order_id, o.version, o.type, o.waiter_user_id,
      o.lifecycle_status, o.cash_session_created_id, o.payment_status, o.total_minor,
      count(o.id) OVER (PARTITION BY t.id) AS open_count,
      k.id AS kitchen_job, k.status AS kitchen_status, b.id AS bill_job, b.status AS bill_status
      FROM restaurant_tables t LEFT JOIN orders o ON o.table_id=t.id AND o.operational_status NOT IN ('DELIVERED','CANCELLED')
      LEFT JOIN print_jobs k ON k.rowid=(SELECT rowid FROM print_jobs WHERE order_id=o.id AND kind='KITCHEN_ORDER'
        ORDER BY rowid DESC LIMIT 1)
      LEFT JOIN print_jobs b ON b.rowid=(SELECT rowid FROM print_jobs WHERE order_id=o.id AND kind='CUSTOMER_BILL'
        AND payment_id IS NULL ORDER BY rowid DESC LIMIT 1)
      WHERE t.active=1 ${tableId ? "AND t.id=?" : ""} ORDER BY t.number`).all(...(tableId ? [tableId] : [])) as Row[];
    const tables = rows.map(row => {
      const occupied = row.order_id != null;
      const confirmed = occupied && Number(row.open_count) === 1 && row.type === "DINE_IN" &&
        row.cash_session_created_id === shift && row.lifecycle_status === "CONFIRMED";
      const unpaid = confirmed && row.payment_status !== "PAID";
      const available = !occupied || (unpaid && waiterIds.has(String(row.waiter_user_id)));
      // A paid table can remain open. Printing is independent of editing and collecting.
      const printable = confirmed && access.canPrintDocuments;
      return {
        id: String(row.id), number: Number(row.number), name: String(row.name ?? ""), available,
        ...(access.canCollect && confirmed ? { chargeOrderId: unpaid ? String(row.order_id) : null, paid: !unpaid } : {}),
        ...(printable ? {
          printOrderId: String(row.order_id),
          kitchenJob: row.kitchen_job ? { id: String(row.kitchen_job), status: row.kitchen_status as PrintJobDto["status"] } : null,
          billJob: row.bill_job ? { id: String(row.bill_job), status: row.bill_status as PrintJobDto["status"] } : null,
        } : {}),
        orderId: occupied && available ? String(row.order_id) : null,
        waiterUserId: occupied && available ? String(row.waiter_user_id) : null,
        version: (occupied && available) || printable ? Number(row.version) : null,
        totalMinor: occupied && available ? Number(row.total_minor) : 0,
      };
    });
    return {
      tables, waiters, canPrint: isDirectKitchenPrinterConfigured(settings.printing.kitchen),
      canPrintBill: isDirectKitchenPrinterConfigured(settings.printing.bill),
    };
  }

  private submitCashierTablePrint(shift: string, userId: string, input: Record<string, unknown>) {
    const { tableId, orderId, version, kind } = readCashierTablePrint(input);
    if (!this.cashierHasPermission(userId, "orders.reprint"))
      throw new Error("No tenés permiso para imprimir documentos de la mesa.");
    const room = this.cashierDiningRoom(shift, tableId, { canPrintDocuments: true });
    const table = room.tables[0];
    if (table?.printOrderId !== orderId || table.version !== version)
      throw new Error("La mesa cambió o ya no está abierta. Actualizá y volvé a elegirla antes de imprimir.");
    if (kind === "KITCHEN_ORDER" && !room.canPrint)
      throw new Error("Configurá una impresora directa de cocina en la caja principal.");
    if (kind === "CUSTOMER_BILL" && !room.canPrintBill)
      throw new Error("Configurá una impresora directa de cuentas en la caja principal.");
    const { jobId } = this.queuePrint(orderId, kind, "FULL");
    return { orderId, printJobId: jobId, printKind: kind };
  }

  private submitCashierOrderPrint(shift: string, userId: string, input: Record<string, unknown>) {
    if (Object.keys(input).some(key => !["action", "requestId", "orderId", "expectedVersion", "kind"].includes(key)) ||
        typeof input.orderId !== "string" || !input.orderId || input.orderId.length > 128 ||
        !Number.isSafeInteger(input.expectedVersion) || input.kind !== "CUSTOMER_BILL")
      throw new Error("Revisá los datos de impresión de la cuenta.");
    if (!this.cashierHasPermission(userId, "orders.reprint"))
      throw new Error("No tenés permiso para imprimir cuentas.");
    if (!isDirectKitchenPrinterConfigured(this.getSettings().printing.bill))
      throw new Error("Configurá una impresora directa de cuentas en la caja principal.");
    const order = this.getOrder(input.orderId);
    if (order.cashSessionCreatedId !== shift || order.type === "DINE_IN" ||
        order.lifecycleStatus !== "CONFIRMED" || ["DELIVERED", "CANCELLED"].includes(order.operationalStatus) ||
        order.version !== input.expectedVersion)
      throw new Error("El pedido cambió o ya no está disponible para imprimir en este turno.");
    const { jobId } = this.queuePrint(order.id, "CUSTOMER_BILL", "FULL");
    return { orderId: order.id, printJobId: jobId, printKind: "CUSTOMER_BILL" as const };
  }

  // Never put a dining order into the transferable takeaway/delivery inbox.
  // Check the exact table snapshot inside the same transaction as all lines.
  private submitCashierTableBatch(shift: string, input: Record<string, unknown>) {
    const batch = readCashierTableBatch(input);
    const { tables, waiters, canPrint } = this.cashierDiningRoom(shift, batch.tableId);
    const table = tables[0];
    if (!waiters.some(w => w.id === batch.waiterUserId))
      throw new Error("Elegí un mozo activo para la mesa.");
    if (!table?.available || table.orderId !== batch.orderId || table.version !== batch.version ||
        (table.orderId && table.waiterUserId !== batch.waiterUserId))
      throw new Error("La mesa cambió o no está disponible. Actualizá y revisá el pedido antes de enviar.");
    const before = table.orderId ? this.getOrder(table.orderId) : null;
    if (before) this.checkMobileKitchenQueue(before.id, batch.print);
    const orderId = before?.id ?? this.createOrder({
      type: "DINE_IN", tableId: table.id, waiterUserId: batch.waiterUserId, terminalId: "cashier-mobile",
    }).id;
    const listed = this.db.prepare(`SELECT 1 FROM products p JOIN categories c ON c.id=p.category_id
      JOIN product_prices pp ON pp.product_id=p.id JOIN price_lists pl ON pl.id=pp.price_list_id
      WHERE p.id=? AND p.active=1 AND c.active=1 AND pl.code='SALON' AND pl.active=1`);
    for (const line of batch.lines) {
      if (!listed.get(line.productId)) throw new Error("Un producto ya no está disponible en la carta de salón.");
      executeCashierCommand(this, { ...line, action: "ADD", orderId });
    }
    const order = before ? this.getOrder(orderId) : this.confirmOrder({ orderId, terminalId: "cashier-mobile" });
    if (!batch.print) return { orderId };
    const { batchOrder, quantities } = this.mobileKitchenBatch(before, order, !before);
    if (!batchOrder.items.length) return { orderId };
    if (!canPrint) throw new Error("Configurá la impresora de cocina o confirmá la mesa sin imprimir.");
    const printJobId = this.queueMobileKitchenPrint(before
      ? this.waiterAdditionSnapshot(batchOrder, quantities, false)
      : captureKitchenPrint(order, "FULL"));
    return { orderId, printJobId };
  }

  /** Rolling 90-day window. A half-and-half contributes half a unit per half;
   * never join halves into the ordinary line aggregate (that would multiply sales).
   * Only confirmed, non-cancelled orders and currently active products count. */
  private frequentProductIds(): string[] {
    const now = Date.now();
    if (this.frequentProductsCache && this.frequentProductsCache.expiresAt > now)
      return [...this.frequentProductsCache.ids];
    const since = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();
    const rows = this.db.prepare(`WITH eligible AS (
        SELECT id FROM orders
        WHERE created_at >= ? AND lifecycle_status = 'CONFIRMED'
          AND operational_status <> 'CANCELLED'
      ), units AS (
        SELECT i.product_id, i.quantity * 2 AS half_units
        FROM eligible e JOIN order_items i ON i.order_id = e.id
        WHERE i.product_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM order_item_halves h WHERE h.order_item_id = i.id)
        UNION ALL
        SELECT h.product_id, i.quantity AS half_units
        FROM eligible e JOIN order_items i ON i.order_id = e.id
        JOIN order_item_halves h ON h.order_item_id = i.id
      )
      SELECT u.product_id FROM units u JOIN products p ON p.id = u.product_id
      WHERE p.active = 1 GROUP BY u.product_id
      ORDER BY SUM(u.half_units) DESC, u.product_id ASC LIMIT 12`).all(since) as Row[];
    const ids = rows.map(row => String(row.product_id));
    this.frequentProductsCache = { expiresAt: now + 60_000, ids };
    return [...ids];
  }

  getCashierMenu(token: string, offset: number) {
    this.requireCashierSession(token);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Página de productos inválida.");
    const settings = this.getSettings();
    const rows = this.db.prepare(`SELECT p.id,p.name,p.code,c.name AS category_name,p.category_id,p.combo_definition_json,
        hg.value AS half_and_half_group,
        MAX(CASE WHEN pl.code='SALON' THEN pp.amount_minor END) AS salon,
        MAX(CASE WHEN pl.code='TAKEAWAY' THEN pp.amount_minor END) AS takeaway,
        MAX(CASE WHEN pl.code='DELIVERY' THEN pp.amount_minor END) AS delivery
      FROM products p JOIN categories c ON c.id=p.category_id ${halfAndHalfGroupJoin}
      JOIN product_prices pp ON pp.product_id=p.id JOIN price_lists pl ON pl.id=pp.price_list_id
      WHERE p.active=1 AND c.active=1 AND pl.active=1 AND (pl.code IN ('TAKEAWAY','DELIVERY') OR (? AND pl.code='SALON'))
      GROUP BY p.id ORDER BY c.sort_order,p.sort_order,p.name,p.id LIMIT 151 OFFSET ?`).all(settings.modules.diningRoom ? 1 : 0, offset) as Row[];
    const halfEnabled = settings.halfAndHalfEnabled !== false;
    const modifiers = offset ? [] : this.listModifiers().filter(m => m.active)
      .map(({id, name, priceMinor}) => ({id, name, priceMinor}));
    const products = [];
    let bytes = Buffer.byteLength(JSON.stringify(modifiers));
    for (const row of rows.slice(0,150)) {
      const group = halfEnabled && halfAndHalfGroup(row);
      const product = {
        id: String(row.id), name: String(row.name), categoryName: String(row.category_name), code: row.code as string | null,
        priceMinor: row.takeaway as number | null, deliveryPriceMinor: row.delivery as number | null,
        salonPriceMinor: row.salon as number | null,
        halfGroup: group ? String(row.category_id) + ":" + group.id : null,
        halfPricing: group ? group.pricingMode ?? settings.halfAndHalfPricingMode : null,
        comboDefinition: row.combo_definition_json ? JSON.parse(String(row.combo_definition_json)) : null,
      };
      bytes += Buffer.byteLength(JSON.stringify(product));
      if (products.length && bytes > 420 * 1024) break;
      products.push(product);
    }
    return { products, modifiers, ...(offset === 0 ? { frequentProductIds: this.frequentProductIds() } : {}),
      nextOffset: rows.length > products.length ? offset + products.length : null };
  }

  getCashierCustomers(token: string, phone: string) {
    this.requireCashierSession(token);
    if (typeof phone !== "string" || phone.length > 64) throw new Error("Teléfono de pedido inválido.");
    return searchCashierCustomers(this, phone);
  }

  private requireCashierPayments(token: string) {
    const session = this.requireCashierSession(token);
    if (!session.canCollect) throw new Error("Este dispositivo no está autorizado para cobrar pedidos.");
    return session;
  }

  getCashierRefunds(token: string, offset = 0) {
    return cashierRefunds(this.db, this.requireCashierPayments(token).cashSessionId, offset);
  }

  getCashierCheckout(token: string, orderId: string) {
    const session = this.requireCashierPayments(token);
    return { ...this.cashierCheckout(session.cashSessionId, orderId),
      canPrintBill: this.cashierHasPermission(session.userId, "orders.reprint") &&
        isDirectKitchenPrinterConfigured(this.getSettings().printing.bill) };
  }

  // A provider round trip can outlive the foreground operator or the browser
  // session. Keep authorization scoped to this request, never across an await
  // in a mutable repository field. The underlying ledger and locks are shared.
  cashierQrLedger(token: string, orderId: string, intentId?: string) {
    const session = this.requireCashierPayments(token);
    if (intentId) {
      if (!this.db.prepare(`SELECT 1 FROM mp_qr_intents
        WHERE id=? AND order_id=? AND cash_session_id=?`).get(intentId, orderId, session.cashSessionId))
        throw new Error("El QR no corresponde a este pedido y turno.");
    } else {
      const checkout = this.cashierCheckout(session.cashSessionId, orderId);
      if (!checkout.qrMode || checkout.activeQrId)
        throw new Error("Revisá la disponibilidad del QR de este pedido.");
    }
    return new QrLedger(this.db, () => {
      const actor = this.requireCashierPayments(token);
      return { id: actor.userId, permissions: ["payments.collect"] };
    }, (input, actorId) => this.postOrderPayment(input, true, actorId));
  }

  private cashierCheckout(shift: string, orderId: string) {
    const order = this.getOrder(orderId);
    if (order.cashSessionCreatedId !== shift || order.lifecycleStatus !== "CONFIRMED" ||
        ["DELIVERED", "CANCELLED"].includes(order.operationalStatus) ||
        (order.type === "DINE_IN" && (!order.tableId || !this.getSettings().modules.diningRoom)))
      throw new Error("El pedido no está disponible para cobrar en este turno.");
    if (order.collectedByDriver || order.payments.some(p => p.split?.voidRequested && p.refundableMinor > 0))
      throw new Error("Este pedido requiere revisión en la caja principal.");
    const activeQr = this.db.prepare("SELECT id FROM mp_qr_intents WHERE order_id=? AND cash_session_id=? AND state IN ('CREATING','PENDING')")
      .get(orderId, shift) as { id: string } | undefined;
    const balanceMinor = order.totalMinor - order.paidMinor;
    if (balanceMinor <= 0 || order.paymentStatus === "PAID")
      throw new Error("El pedido ya no tiene saldo pendiente. No vuelvas a cobrarlo.");
    assertOrderAction(order, "PAY");
    return {
      orderId, number: order.number, version: order.version, type: order.type,
      qrMode: this.qrPayments.mode(), activeQrId: activeQr?.id,
      tableNumber: order.tableNumber, waiterName: order.waiterName,
      customerName: order.customerNameSnapshot, totalMinor: order.totalMinor, paidMinor: order.paidMinor, balanceMinor,
      items: order.items.map(i => ({ name: i.productNameSnapshot, quantity: i.quantity, amountMinor: i.lineTotalMinor })),
      methods: this.listPaymentMethods().filter(m => m.active && !["ACCOUNT", "MP_QR"].includes(m.code))
        .map(({ code, name }) => ({ code, name })),
    };
  }

  // The browser can only settle the current balance. The POS chooses the shift,
  // collector, amount and change and posts the same ledger entries as the desktop.
  private collectFromCashier(shift: string, actorId: string, input: Record<string, unknown>) {
    const allowed = ["action", "requestId", "orderId", "expectedVersion", "expectedBalanceMinor", "methodCode", "receivedMinor", "parts"];
    if (Object.keys(input).some(key => !allowed.includes(key)) || typeof input.orderId !== "string" ||
        !input.orderId || input.orderId.length > 128 || !Number.isSafeInteger(input.expectedVersion) ||
        !Number.isSafeInteger(input.expectedBalanceMinor))
      throw new Error("Revisá los datos de cobro del pedido.");
    const checkout = this.cashierCheckout(shift, input.orderId);
    if (checkout.activeQrId) throw new Error("El pedido tiene un QR pendiente. Consultalo antes de cobrar.");
    if (checkout.version !== input.expectedVersion || checkout.balanceMinor !== input.expectedBalanceMinor)
      throw new Error("El pedido cambió en otro puesto. Revisá el saldo antes de cobrar.");
    const { payments, changeMinor, method } = cashierTender(input, checkout.balanceMinor, checkout.methods);
    this.postOrderPayment({
      orderId: checkout.orderId, terminalId: "cashier-mobile", payments,
      ...(changeMinor ? { change: { methodCode: "CASH", amountMinor: changeMinor } } : {}),
    }, false, actorId);
    return {
      orderId: checkout.orderId,
      payment: { number: checkout.number, amountMinor: checkout.balanceMinor, method, changeMinor },
    };
  }

  submitCashierCommand(token: string, input: Record<string, unknown>): {
    orderId: string; created: boolean; printJobId?: string; printKind?: PrintJobDto["kind"];
    payment?: { number: number; amountMinor: number; method: string; changeMinor: number };
    refund?: { number: number; amountMinor: number; method: string };
  } {
    const session = input.action === "COLLECT" || input.action === "REFUND"
      ? this.requireCashierPayments(token) : this.requireCashierSession(token);
    if (typeof input.requestId !== "string" || !/^[\w-]{16,128}$/.test(input.requestId))
      throw new Error("Identificador de pedido inválido.");
    const requestKey = "cashier:" + createHash("sha256").update(session.sessionId + ":" + input.requestId).digest("hex");
    let created = false;
    const previousActor = this.mobileActorId;
    const previousSession = this.activeCashierHash;
    this.activeCashierHash = session.sessionId;
    this.mobileActorId = session.userId;
    try {
      // A retry without a PIN may retrieve the exact same receipt, but cannot
      // create a refund. Never put even a PIN-derived hash in the journal.
      const { authorizerPin, ...withoutPin } = input;
      const payload = input.action === "REFUND" ? withoutPin : input;
      const receipt = this.idempotentTransaction(requestKey, "cashier-mobile", "cashier.command", session.cashSessionId, payload, () => {
        if (input.action === "REFUND") {
          if (typeof authorizerPin !== "string" || !/^\d{4,8}$/.test(authorizerPin))
            throw new Error("No hay una devolución confirmada para este pedido. Revisá los cobros antes de reintentar con PIN.");
          const { payment, amountMinor, reason } = cashierRefundRequest(this.db, session.cashSessionId, input);
          const authorizer = this.authorizePin(authorizerPin, "payments.refund");
          this.refundPaymentInTransaction({
            orderId: payment.orderId, paymentId: payment.paymentId, amountMinor, reason, authorizer,
          });
          created = true;
          return { orderId: payment.orderId, refund: { number: payment.number, amountMinor, method: payment.method } };
        }
        if (input.action === "COLLECT") {
          const result = this.collectFromCashier(session.cashSessionId, session.userId, input);
          created = true;
          return result;
        }
        if (input.action === "TABLE_PRINT") {
          const result = this.submitCashierTablePrint(session.cashSessionId, session.userId, input);
          created = true;
          return result;
        }
        if (input.action === "ORDER_PRINT") {
          const result = this.submitCashierOrderPrint(session.cashSessionId, session.userId, input);
          created = true;
          return result;
        }
        if (input.action === "TABLE_BATCH") {
          const result = this.submitCashierTableBatch(session.cashSessionId, input);
          created = true;
          return result;
        }
        validateIntake(input);
        const isNew = input.action === "CREATE" || input.action === "REPEAT";
        const transfer = input.action === "RELEASE" || input.action === "CLAIM";
        let before: OrderDto | undefined;
        if (!isNew) {
          if (typeof input.orderId !== "string" || !input.orderId || input.orderId.length > 128)
            throw new Error("Identificador de pedido inválido.");
          before = this.getOrder(input.orderId);
          checkIntake(this.db, before, session.cashSessionId, input.revision, input.action, session);
        }
        const metadataOnly = transfer || input.action === "EDIT";
        if (metadataOnly && Object.keys(input).some(key => !["action","orderId","requestId","revision","channel","state"].includes(key)))
          throw new Error("Acción de pedido inválida.");
        const { order, printJobId } = metadataOnly ? { order: before, printJobId: undefined } : executeCashierCommand(this, input);
        const orderId = order?.id ?? before!.id;
        if (order) {
          const release = input.action === "RELEASE";
          writeIntake(this.db, orderId, {
            owner: release ? "FREE" : "MOBILE", ownerName: release ? "" : session.name,
            channel: (input.channel as OrderIntake["channel"] | undefined) ?? before?.intake?.channel ?? "MOBILE",
            state: (input.state as OrderIntake["state"] | undefined) ?? before?.intake?.state ?? "EDITING",
            revision: (before?.intake?.revision ?? 0) + 1, updatedAt: nowIso(),
          }, release ? null : session.sessionId);
        }
        if (transfer) this.audit({entityType: "ORDER", entityId: orderId, action: "INTAKE_" + input.action});
        created = true;
        return { orderId, ...(printJobId ? {printJobId} : {}) };
      });
      return { ...receipt, created };
    } finally {
      this.activeCashierHash = previousSession;
      this.mobileActorId = previousActor;
    }
  }

  constructor(path: string, options: SqliteRepositoryOptions = {}) {
    mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.qrPayments = new QrLedger(this.db, () => this.currentUser(),
      (input, actorId) => this.postOrderPayment(input, true, actorId));
    try {
      this.db.pragma("journal_mode = WAL");
      this.db.pragma("foreign_keys = ON");
      this.db.pragma("busy_timeout = 5000");
      // A confirmed order or payment must not wait for the next checkpoint
      // to be synced. Reapply on each connection, including after restore.
      this.db.pragma("synchronous = FULL");
      this.db.pragma("cache_size = -24000");
      this.db.pragma("temp_store = MEMORY");
      this.db.pragma("mmap_size = 67108864");
      this.db.function("table_sort_key", { deterministic: true }, tableSortKey);
      this.db.function(
        "customer_search_text",
        { deterministic: true },
        (value: unknown) => normalizeCustomerSearch(String(value ?? "")),
      );
      this.db.function(
        "business_date",
        { deterministic: true },
        (value: unknown) => businessDateFromOpening(String(value)),
      );
      let lastAuditQueryRaw: unknown = Symbol();
      let lastAuditQueryLower = "";
      this.db.function(
        "audit_contains",
        { deterministic: true },
        (value: unknown, query: unknown) => {
          if (query !== lastAuditQueryRaw) {
            lastAuditQueryRaw = query;
            lastAuditQueryLower = String(query ?? "").toLocaleLowerCase("es-AR");
          }
          return Number(
            String(value ?? "")
              .toLocaleLowerCase("es-AR")
              .includes(lastAuditQueryLower),
          );
        },
      );
      this.migrate();
      guardOrderIntake(this.db, () => this.activeCashierHash);
      this.backfillCustomerSearchColumns();
      // Only a normal restart may preserve devices paired to the open shift.
      // On restore no operator is signed in yet; keep shared terminals locked.
      this.db.transaction(() => {
        this.db.prepare(`UPDATE waiter_sessions SET revoked_at=? WHERE revoked_at IS NULL
          AND (?=1 OR expires_on_cash_close=0 OR cash_session_id NOT IN (SELECT id FROM cash_sessions WHERE status='OPEN'))`)
          .run(nowIso(), options.restoringBackup ? 1 : 0);
        this.db.prepare("DELETE FROM waiter_challenges").run();
      })();
      this.recoverInterruptedPrintClaims();
      // Distinguish a real legacy catalog from the optional development seed.
      const hasExistingCatalog = Boolean(this.db.prepare("SELECT 1 FROM products LIMIT 1").get());
      this.db.transaction(() => {
        this.seed(options);
        this.initializePriceBooks(hasExistingCatalog);
      })();
      this.locked = !!this.db.prepare("SELECT 1 FROM settings WHERE key='operator_lock_on_start'").get();
    } catch (error) {
      // Failed construction never reaches the caller's repository reference.
      // Release its SQLite handle so restoration can remove sidecars and roll back.
      try {
        this.db.close();
      } catch (closeError) {
        console.warn(
          "No se pudo cerrar la base tras fallar su apertura.",
          closeError,
        );
      }
      throw error;
    }
  }

  private backfillCustomerSearchColumns() {
    const hasPendingCustomers = Boolean(
      this.db
        .prepare(
          "SELECT 1 FROM customers WHERE (name_search = '' AND name <> '') OR (notes_search = '' AND COALESCE(notes, '') <> '') LIMIT 1",
        )
        .get(),
    );
    const hasPendingAddresses = Boolean(
      this.db
        .prepare(
          "SELECT 1 FROM customer_addresses WHERE (address_search = '' AND address <> '') OR (notes_search = '' AND COALESCE(notes, '') <> '') LIMIT 1",
        )
        .get(),
    );
    if (!hasPendingCustomers && !hasPendingAddresses) return;
    this.db.transaction(() => {
      if (hasPendingCustomers) {
        const rows = this.db
          .prepare(
            "SELECT id, name, notes FROM customers WHERE (name_search = '' AND name <> '') OR (notes_search = '' AND COALESCE(notes, '') <> '')",
          )
          .all() as Row[];
        const update = this.db.prepare(
          "UPDATE customers SET name_search = ?, notes_search = ? WHERE id = ?",
        );
        for (const row of rows) {
          update.run(
            normalizeCustomerSearch(String(row.name)),
            normalizeCustomerSearch(row.notes == null ? "" : String(row.notes)),
            row.id,
          );
        }
      }
      if (hasPendingAddresses) {
        const rows = this.db
          .prepare(
            "SELECT id, address, notes FROM customer_addresses WHERE (address_search = '' AND address <> '') OR (notes_search = '' AND COALESCE(notes, '') <> '')",
          )
          .all() as Row[];
        const update = this.db.prepare(
          "UPDATE customer_addresses SET address_search = ?, notes_search = ? WHERE id = ?",
        );
        for (const row of rows) {
          update.run(
            normalizeCustomerSearch(String(row.address)),
            normalizeCustomerSearch(row.notes == null ? "" : String(row.notes)),
            row.id,
          );
        }
      }
    })();
  }

  private recoverInterruptedPrintClaims() {
    this.db
      .prepare(
        `UPDATE print_jobs SET status = 'QUEUED',
          last_error = COALESCE(last_error, 'La aplicación se cerró durante el reintento')
         WHERE status = 'RECOVERING'`,
      )
      .run();
  }

  close() {
    try {
      if (!this.db.readonly && !this.db.memory) {
        this.db.pragma("wal_checkpoint(TRUNCATE)");
      }
    } catch {
      // Ignore checkpoint failures on closing or locked connections.
    }
    this.db.close();
  }

  backupTo(path: string) {
    return this.db.backup(path);
  }

  /** Verify restore prerequisites against the live database immediately before any file selection. */
  authorizeBackupRestore(pin: string) {
    if (typeof pin !== "string" || !/^\d{4,8}$/.test(pin))
      throw new Error("Ingresá el PIN de un ADMIN activo.");
    if (this.db.prepare("SELECT 1 FROM cash_sessions WHERE status='OPEN' LIMIT 1").get())
      throw new Error("Cerrá la caja antes de restaurar una copia de seguridad.");
    if (this.isInitialAdminPinSetupRequired())
      throw new Error("ADMIN sin PIN activo confirmado: completá primero el cambio del PIN inicial.");
    const user = this.confirmedPinHolder(pin);
    if (!user || user.role_code !== "ADMIN")
      throw new Error("PIN incorrecto o ADMIN sin PIN activo confirmado.");
    return true;
  }

  static validateDatabase(path: string) {
    const candidate = new Database(path, { readonly: true });
    try {
      const integrity = candidate.pragma("integrity_check", { simple: true });
      if (integrity !== "ok")
        throw new Error(
          `La copia no superó integrity_check: ${String(integrity)}`,
        );
      const tables = candidate
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Row[];
      const names = new Set(tables.map((row) => String(row.name)));
      for (const required of [
        "schema_migrations",
        "orders",
        "users",
        "audit_log",
      ]) {
        if (!names.has(required))
          throw new Error("El archivo no es una copia válida de Gastronomía.");
      }
    } finally {
      candidate.close();
    }
  }

  /** Only called on a private, integrity-checked staging file. Never seed or migrate it. */
  static readBackupContents(path: string): BackupContents {
    const candidate = new Database(path, { readonly: true, fileMustExist: true });
    try {
      const version = candidate.prepare("SELECT MAX(version) FROM schema_migrations").pluck().get();
      if (typeof version !== "number" || !Number.isInteger(version) || version < 1)
        throw new Error("La copia no tiene una versión de datos válida.");
      if (version > Math.max(...migrations.map((migration) => migration.version)))
        throw new Error("Esta copia requiere una versión más reciente del POS. Actualizá el programa antes de restaurar.");
      if (candidate.prepare("PRAGMA foreign_key_check").get())
        throw new Error("La copia contiene registros sin sus datos relacionados. Elegí otra copia.");

      const date = (value: unknown) => {
        if (value === null) return null;
        if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
          throw new Error("No se pudieron verificar las fechas de la copia.");
        return new Date(value).toISOString();
      };
      return {
        cashOpen: !!candidate.prepare("SELECT 1 FROM cash_sessions WHERE status = 'OPEN' LIMIT 1").get(),
        lastClosedAt: date(candidate.prepare("SELECT MAX(closed_at) FROM cash_sessions WHERE status = 'CLOSED'").pluck().get()),
        lastPaymentAt: date(candidate.prepare("SELECT MAX(created_at) FROM payments").pluck().get()),
      };
    } finally {
      candidate.close();
    }
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      )
    `);
    const applied = new Set(
      (
        this.db
          .prepare("SELECT version FROM schema_migrations")
          .all() as Array<{ version: number }>
      ).map((row) => row.version),
    );
    const apply = this.db.transaction(() => {
      for (const migration of migrations) {
        if (applied.has(migration.version)) continue;
        this.db.exec(migration.sql);
        if (migration.name === "catalog_half_and_half_groups") this.migrateLegacyPizzaGroups();
        this.db
          .prepare(
            "INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)",
          )
          .run(migration.version, migration.name, nowIso());
      }
    });
    apply();
  }

  private migrateLegacyPizzaGroups() {
    const categories = this.db.prepare("SELECT id, name FROM categories").all() as { id: string; name: string }[];
    const products = this.db.prepare(`SELECT id, name, parent_product_id AS parentProductId FROM products
      WHERE category_id = ? AND combo_definition_json IS NULL ORDER BY sort_order, id`);
    const updateCategory = this.db.prepare("UPDATE categories SET half_and_half_groups_json = ? WHERE id = ?");
    const assignProduct = this.db.prepare("UPDATE products SET half_and_half_group_override = ? WHERE id = ?");
    for (const category of categories) {
      const plans = legacyPizzaGroups(category.name, products.all(category.id) as Parameters<typeof legacyPizzaGroups>[1]);
      if (!plans.length) continue;
      updateCategory.run(JSON.stringify(plans.map(({ group }) => group)), category.id);
      for (const { group, productIds } of plans)
        for (const id of productIds) assignProduct.run(group.id, id);
    }
  }

  private seed(options: SqliteRepositoryOptions) {
    const seed = this.db.transaction(() => {
      const timestamp = nowIso();
      this.db
        .prepare(
          "INSERT OR IGNORE INTO settings(key, value_json, updated_at) VALUES ('app', ?, ?)",
        )
        .run(json(DEFAULT_SETTINGS), timestamp);
      for (const sequence of ["cash_session", "order"]) {
        this.db
          .prepare("INSERT OR IGNORE INTO sequences(name, value) VALUES (?, 0)")
          .run(sequence);
      }
      const orderSequences = this.db
        .prepare(
          `SELECT cs.id, COALESCE(MAX(COALESCE(o.shift_number, o.number)), 0) AS last_shift_number
           FROM cash_sessions cs LEFT JOIN orders o ON o.cash_session_created_id = cs.id
           GROUP BY cs.id`,
        )
        .all() as Row[];
      const insertOrderSequence = this.db.prepare(
        "INSERT OR IGNORE INTO sequences(name, value) VALUES (?, ?)",
      );
      for (const session of orderSequences)
        insertOrderSequence.run(
          `order:${String(session.id)}`,
          Number(session.last_shift_number),
        );

      for (const permission of SYSTEM_PERMISSIONS) {
        this.db
          .prepare(
            "INSERT OR IGNORE INTO permissions(code, description) VALUES (?, ?)",
          )
          .run(permission, permission);
      }
      for (const [code, permissions] of Object.entries(
        DEFAULT_ROLE_PERMISSIONS,
      )) {
        const roleId = `role-${code.toLowerCase()}`;
        this.db
          .prepare(
            "INSERT OR IGNORE INTO roles(id, code, name) VALUES (?, ?, ?)",
          )
          .run(roleId, code, code);
        for (const permission of permissions) {
          this.db
            .prepare(
              "INSERT OR IGNORE INTO role_permissions(role_id, permission_code) VALUES (?, ?)",
            )
            .run(roleId, permission);
        }
      }
      const existingAdmin = this.db
        .prepare("SELECT 1 FROM users WHERE id = ?")
        .get(this.adminUserId);
      if (!existingAdmin) {
        const adminPin =
          options.adminPin ?? process.env.GASTRONOMY_ADMIN_PIN ?? "1234";
        const pinHash = bcrypt.hashSync(adminPin, 12);
        this.db
          .prepare(
            `INSERT OR IGNORE INTO users(id, staff_number, full_name, role_id, pin_hash, must_change_pin, active, created_at, updated_at)
             VALUES (?, 1, 'Administrador', 'role-admin', ?, 1, 1, ?, ?)`,
          )
          .run(this.adminUserId, pinHash, timestamp, timestamp);
      }

      const priceLists = [
        ["price-salon", "SALON", "Salón", 1],
        ["price-takeaway", "TAKEAWAY", "Takeaway", 2],
        ["price-delivery", "DELIVERY", "Delivery", 3],
      ] as const;
      for (const priceList of priceLists) {
        this.db
          .prepare(
            "INSERT OR IGNORE INTO price_lists(id, code, name, sort_order) VALUES (?, ?, ?, ?)",
          )
          .run(...priceList);
      }
      const methods = [
        ["payment-cash", "CASH", "Efectivo", 1, 1],
        ["payment-transfer", "TRANSFER", "Transferencia", 0, 2],
        ["payment-debit", "DEBIT", "Débito", 0, 3],
        ["payment-credit", "CREDIT", "Crédito", 0, 4],
        ["payment-account", "ACCOUNT", "Cuenta corriente", 0, 5],
      ] as const;
      for (const method of methods) {
        this.db
          .prepare(
            "INSERT OR IGNORE INTO payment_methods(id, code, name, affects_cash, sort_order) VALUES (?, ?, ?, ?, ?)",
          )
          .run(...method);
      }
      const categoryCount = Number(
        (
          this.db
            .prepare("SELECT COUNT(*) AS count FROM categories")
            .get() as Row
        ).count,
      );
      if (categoryCount === 0) {
        const categories = ["Pizzas", "Empanadas", "Bebidas", "Otros"];
        categories.forEach((name, index) => {
          this.db
            .prepare(
              "INSERT OR IGNORE INTO categories(id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
            )
            .run(
              `category-${index + 1}`,
              name,
              index + 1,
              timestamp,
              timestamp,
            );
        });
      }
      for (let number = 1; number <= 10; number += 1) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO restaurant_tables(
              id, number, sort_order, sector_id, layout_x, layout_y, layout_width, layout_height, shape
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            `table-${number}`,
            number,
            number,
            "sector-main",
            4 + ((number - 1) % 5) * 19,
            6 + Math.floor((number - 1) / 5) * 23,
            14,
            17,
            "SQUARE",
          );
      }
      this.db
        .prepare(
          "INSERT OR IGNORE INTO modifier_groups(id, name, sort_order) VALUES ('modifier-group-extras', 'Extras', 1)",
        )
        .run();
      if (options.seedStarterCatalog) this.seedStarterCatalog(timestamp);
    });
    seed();
  }

  private seedStarterCatalog(timestamp: string) {
    const products = [
      [
        "starter-muzza-grande",
        "category-1",
        "Muzzarella grande",
        "MUZG",
        1_500_000,
      ],
      [
        "starter-napo-grande",
        "category-1",
        "Napolitana grande",
        "NAPG",
        1_800_000,
      ],
      [
        "starter-especial-grande",
        "category-1",
        "Especial grande",
        "ESPG",
        2_000_000,
      ],
      ["starter-emp-carne", "category-2", "Empanada de carne", "EMPC", 180_000],
      ["starter-gaseosa", "category-3", "Gaseosa 1,5 L", "GAS15", 450_000],
    ] as const;
    const starterGroup = { id: "legacy-pizza-1", name: "Pizza grande" };
    if (!this.db.prepare("SELECT id FROM products WHERE id = ?").get(products[0][0])) {
      this.db.prepare("UPDATE categories SET half_and_half_groups_json = ? WHERE id = 'category-1' AND half_and_half_groups_json = '[]'")
        .run(JSON.stringify([starterGroup]));
    }
    const starterCategory = this.listCategories().find((category) => category.id === "category-1");
    const starterGroupId = starterCategory?.halfAndHalfGroups?.some((group) => group.id === starterGroup.id) ? starterGroup.id : null;
    for (const [id, categoryId, name, code, salonPrice] of products) {
      const inserted = this.db
        .prepare(
          `INSERT OR IGNORE INTO products(id, category_id, name, code, sort_order, created_at, updated_at, half_and_half_group_override)
           VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
        )
        .run(id, categoryId, name, code, timestamp, timestamp, categoryId === "category-1" ? starterGroupId : null);
      // Existing products may legitimately lack one legacy channel; let the
      // conversion copy its counterpart instead of filling it with demo prices.
      if (!inserted.changes) continue;
      for (const [priceListId, multiplier] of [
        ["price-salon", 1],
        ["price-takeaway", 1],
        ["price-delivery", 1],
      ] as const) {
        this.db
          .prepare(
            "INSERT OR IGNORE INTO product_prices(product_id, price_list_id, amount_minor, updated_at) VALUES (?, ?, ?, ?)",
          )
          .run(id, priceListId, Math.round(salonPrice * multiplier), timestamp);
      }
    }
  }

  private idempotentTransaction<T>(
    idempotencyKey: string | undefined,
    terminalId: string | undefined,
    operation: string,
    cashSessionId: string | undefined,
    requestPayload: any,
    fn: () => T,
  ): T {
    // Para simplificar tests, generamos UUIDs locales si no se proveen.
    const key = idempotencyKey || randomUUID();
    const term = terminalId || "TEST_TERMINAL";
    const requestHash = createHash("sha256")
      .update(JSON.stringify(requestPayload))
      .digest("hex");
    const run = this.db.transaction(() => {
      const receipt = this.db
        .prepare("SELECT * FROM command_receipts WHERE idempotency_key = ?")
        .get(key) as Record<string, unknown> | undefined;
      if (receipt) {
        if (receipt.request_hash !== requestHash) {
          throw new Error(
            "Petición rechazada: La clave de idempotencia fue reutilizada con datos diferentes.",
          );
        }
        if (receipt.status === "FAILED") {
          throw new Error(
            "La petición previa falló: " + String(receipt.error_reason),
          );
        }
        return JSON.parse(String(receipt.persisted_result_json)) as T;
      }
      const result = fn();
      this.db
        .prepare(
          `INSERT INTO command_receipts (idempotency_key, terminal_id, cash_session_id, operation, request_hash, status, persisted_result_json, created_at)
         VALUES (?, ?, ?, ?, ?, 'SUCCESS', ?, ?)`,
        )
        .run(
          key,
          term,
          cashSessionId || null,
          operation,
          requestHash,
          JSON.stringify(result),
          new Date().toISOString(),
        );
      return result;
    });
    return run();
  }

  private nextSequence(name: string) {
    this.db
      .prepare("UPDATE sequences SET value = value + 1 WHERE name = ?")
      .run(name);
    return Number(
      (
        this.db
          .prepare("SELECT value FROM sequences WHERE name = ?")
          .get(name) as Row
      ).value,
    );
  }

  // Online queries retain separate staff verification even on shared desktops.
  verifyPosAiOperator(staffNumber: number, pin: string): { id: string; permissions: string[] } | null {
    if (!Number.isSafeInteger(staffNumber) || staffNumber <= 0 ||
        typeof pin !== "string" || !/^\d{4,8}$/.test(pin)) return null;
    const user = this.db.prepare(
      "SELECT id, role_id, pin_hash FROM users WHERE staff_number=? AND active=1 AND must_change_pin=0 AND pin_hash LIKE '$2%'",
    ).get(staffNumber) as { id: string; role_id: string; pin_hash: string } | undefined;
    if (!user || !bcrypt.compareSync(pin, user.pin_hash)) return null;
    const permissions = this.db.prepare(
      effectivePermissionsSql,
    ).all(user.id, user.id) as { permission_code: string }[];
    return { id: user.id, permissions: permissions.map((row) => row.permission_code) };
  }

  currentUser(): UserDto {
    this.assertOperatorAvailable();
    const row = requireRow(
      this.db
        .prepare(
          `SELECT u.id, u.staff_number, u.full_name, u.active, r.code AS role_code, r.name AS role_name
           FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.active=1 AND u.archived=0`,
        )
        .get(this.actorUserId) as Row | undefined,
      "No existe el usuario operativo.",
    );
    const permissions = (
      this.db
        .prepare(effectivePermissionsSql)
        .all(this.actorUserId, this.actorUserId) as Row[]
    ).map((permission) => String(permission.permission_code));
    return {
      id: String(row.id),
      staffNumber: Number(row.staff_number),
      fullName: String(row.full_name),
      roleCode: String(row.role_code) as UserDto["roleCode"],
      roleName: ROLE_LABELS[String(row.role_code)] ?? String(row.role_name),
      permissions,
      active: flag(row.active),
    };
  }

  getSettings(): AppSettingsDto {
    const row = requireRow(
      this.db
        .prepare("SELECT value_json FROM settings WHERE key = 'app'")
        .get() as Row | undefined,
      "No existe la configuración principal.",
    );
    const stored = JSON.parse(
      String(row.value_json),
    ) as Partial<AppSettingsDto>;
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      // Multiple open sessions are unsafe until every command is explicitly
      // scoped to a terminal/cash-session identifier.
      maxConcurrentCashSessions: 1,
      modules: {
        ...DEFAULT_SETTINGS.modules,
        ...stored.modules,
      },
      printing: {
        ...DEFAULT_SETTINGS.printing,
        ...stored.printing,
        kitchen: {
          ...DEFAULT_SETTINGS.printing.kitchen,
          ...stored.printing?.kitchen,
          // The seed enables detection for new installations; keep legacy JSON fixed.
          autoPaper: stored.printing?.kitchen?.autoPaper === true,
        },
        bill: {
          ...DEFAULT_SETTINGS.printing.bill,
          ...stored.printing?.bill,
          autoPaper: stored.printing?.bill?.autoPaper === true,
        },
        receiptTemplate: {
          ...DEFAULT_SETTINGS.printing.receiptTemplate,
          ...stored.printing?.receiptTemplate,
        },
      },
    };
  }

  getTutorialProgress(accountKey = "local"): TutorialProgressDto {
    const account = this.normalizeTutorialAccountKey(accountKey);
    const userId = this.currentUser().id;
    const row = this.db.prepare(
      "SELECT version,status,step_id FROM tutorial_progress WHERE account_key=? AND user_id=? AND version=1",
    ).get(account, userId) as Row | undefined;
    return row ? {
      version: 1,
      status: String(row.status) as TutorialProgressDto["status"],
      stepId: String(row.step_id) as TutorialProgressDto["stepId"],
    } : { version: 1, status: "NOT_STARTED", stepId: "welcome" };
  }

  saveTutorialProgress(input: SaveTutorialProgressInput, accountKey = "local"): TutorialProgressDto {
    assertTutorialProgressInput(input);
    const account = this.normalizeTutorialAccountKey(accountKey);
    const userId = this.currentUser().id;
    this.db.prepare(`INSERT INTO tutorial_progress(account_key,user_id,version,status,step_id,updated_at)
      VALUES (?,?,1,?,?,?) ON CONFLICT(account_key,user_id,version) DO UPDATE SET
      status=excluded.status,step_id=excluded.step_id,updated_at=excluded.updated_at`)
      .run(account, userId, input.status, input.stepId, nowIso());
    return this.getTutorialProgress(account);
  }

  private normalizeTutorialAccountKey(accountKey: string): string {
    if (typeof accountKey !== "string" || !accountKey.trim() || accountKey.length > 320)
      throw new Error("La cuenta del tutorial no es válida.");
    return accountKey.trim().toLocaleLowerCase("en-US");
  }

  private getOpenCashSessionRow() {
    return this.db
      .prepare(
        "SELECT * FROM cash_sessions WHERE status = 'OPEN' ORDER BY opened_at DESC LIMIT 1",
      )
      .get() as Row | undefined;
  }

  private requireOpenCashSessionRow() {
    return requireRow(
      this.getOpenCashSessionRow(),
      "Abrí una caja antes de operar.",
    );
  }

  /** Money attributed to a report period belongs to the payment session, not
   * the order's mutable last-payment session. Tendered change is recovered
   * from the immutable cash movement written at collection time. */
  // Read-only attribution: refunds remain attached to the original payment;
  // change is an immutable movement, including when its method differs from tender.
  private reportOrderPaymentsSql(
    sessionId?: string,
    dateFrom?: string,
    dateTo?: string,
  ): { sql: string; params: string[] } {
    const hasDate = Boolean(dateFrom || dateTo);
    const pWhere: string[] = [];
    const pParams: string[] = [];
    const cmWhere: string[] = [
      "cm.type = 'REFUND'",
      "cm.reason LIKE 'Vuelto cobro pedido #%'",
    ];
    const cmParams: string[] = [];
    if (sessionId) {
      pWhere.push("p.cash_session_id = ?");
      pParams.push(sessionId);
      cmWhere.push("cm.cash_session_id = ?");
      cmParams.push(sessionId);
    }
    if (dateFrom) {
      pWhere.push("cs_p.business_date >= ?");
      pParams.push(dateFrom);
      cmWhere.push("cs_cm.business_date >= ?");
      cmParams.push(dateFrom);
    }
    if (dateTo) {
      pWhere.push("cs_p.business_date <= ?");
      pParams.push(dateTo);
      cmWhere.push("cs_cm.business_date <= ?");
      cmParams.push(dateTo);
    }
    const sql = `SELECT o.id AS order_id, o.type, o.total_minor, o.discount_minor, o.deposit_minor,
      e.cash_session_id, cs.business_date, e.payment_method_id,
      pm.code AS method_code, pm.name AS method_name, pm.sort_order AS method_sort_order,
      SUM(e.net_minor) AS net_minor, SUM(e.refunded_minor) AS refunded_minor,
      (SELECT COUNT(DISTINCT p.cash_session_id) FROM payments p WHERE p.order_id = o.id AND p.voided_at IS NULL) AS payment_session_count
      FROM (
        SELECT p.order_id, p.cash_session_id, p.payment_method_id,
          p.amount_minor - p.refunded_minor AS net_minor,
          p.refunded_minor
        FROM (
          SELECT p.order_id, p.cash_session_id, p.payment_method_id, p.amount_minor,
            COALESCE((SELECT SUM(pr.amount_minor) FROM payment_refunds pr WHERE pr.payment_id = p.id), 0) AS refunded_minor
          FROM payments p
          ${hasDate ? "JOIN cash_sessions cs_p ON cs_p.id = p.cash_session_id" : ""}
          WHERE p.voided_at IS NULL${pWhere.length ? " AND " + pWhere.join(" AND ") : ""}
        ) p
        UNION ALL
        SELECT cm.order_id, cm.cash_session_id, cm.payment_method_id, -cm.amount_minor, 0
        FROM cash_movements cm
        ${hasDate ? "JOIN cash_sessions cs_cm ON cs_cm.id = cm.cash_session_id" : ""}
        WHERE ${cmWhere.join(" AND ")}
      ) e JOIN orders o ON o.id = e.order_id JOIN cash_sessions cs ON cs.id = e.cash_session_id
      JOIN payment_methods pm ON pm.id = e.payment_method_id
      WHERE o.lifecycle_status = 'CONFIRMED' AND o.operational_status <> 'CANCELLED'
      GROUP BY o.id, e.cash_session_id, e.payment_method_id`;
    return { sql, params: [...pParams, ...cmParams] };
  }

  private reportOrderPaymentsQuery(): string {
    return this.reportOrderPaymentsSql().sql;
  }

  private reportOrderPayments(
    sessionId?: string,
    dateFrom?: string,
    dateTo?: string,
  ): Row[] {
    const { sql, params } = this.reportOrderPaymentsSql(sessionId, dateFrom, dateTo);
    return this.db.prepare(sql).all(...params) as Row[];
  }

  private cashSessionDto(row: Row, scopedPayments?: Row[]): CashSessionDto {
    const movements = this.db
      .prepare(
        `SELECT cm.*, pm.code AS payment_method_code, pm.name AS payment_method_name,
           (SELECT id FROM cash_movements WHERE reference_id = cm.id) AS reversed_by_id
         FROM cash_movements cm
         LEFT JOIN payment_methods pm ON pm.id = cm.payment_method_id
         WHERE cm.cash_session_id = ?
         ORDER BY cm.created_at DESC`,
      )
      .all(row.id) as Row[];
    const expected =
      row.expected_amount_minor == null
        ? calculateExpectedCash(
            Number(row.opening_amount_minor),
            movements.map((movement) => ({
              type: String(movement.type) as never,
              amountMinor: Number(movement.amount_minor),
              affectsCash: flag(movement.affects_cash),
            })),
          )
        : Number(row.expected_amount_minor);
    const movementTotal = (type: string) =>
      movements
        .filter(
          (movement) =>
            String(movement.type) === type && flag(movement.affects_cash),
        )
        .reduce((sum, movement) => sum + Number(movement.amount_minor), 0);
    const user = this.db
      .prepare("SELECT full_name FROM users WHERE id = ?")
      .get(row.opened_by_user_id) as Row;
    const closedBy = row.closed_by_user_id == null ? null : this.db
      .prepare("SELECT full_name FROM users WHERE id = ?")
      .get(row.closed_by_user_id) as Row | undefined;
    const sessionPayments = scopedPayments ?? this.reportOrderPayments(String(row.id));
    const sales = new Map<string, { type: string; amount: number; methodNames: string[] }>();
    for (const payment of sessionPayments) {
      const entry = sales.get(String(payment.order_id)) ?? {
        type: String(payment.type),
        amount: 0,
        methodNames: [],
      };
      entry.amount += Number(payment.net_minor);
      // Rows are already grouped by order, drawer and method. A change-only
      // or fully refunded tender is not a collection method in this drawer.
      if (Number(payment.net_minor) > 0) entry.methodNames.push(String(payment.method_name));
      sales.set(String(payment.order_id), entry);
    }
    const salesByType: Record<OrderType, number> = {
      DINE_IN: 0,
      TAKEAWAY: 0,
      DELIVERY: 0,
    };
    for (const sale of sales.values())
      salesByType[String(sale.type) as keyof typeof salesByType] += sale.amount;
    const methodTotals = new Map<string, Row>();
    for (const payment of sessionPayments) {
      const key = String(payment.method_code);
      const entry = methodTotals.get(key) ?? {
        code: key,
        name: payment.method_name,
        amount_minor: 0,
        sort_order: payment.method_sort_order,
      };
      entry.amount_minor =
        Number(entry.amount_minor) + Number(payment.net_minor);
      methodTotals.set(key, entry);
    }
    const salesByPaymentMethod = [...methodTotals.values()]
      .filter((p) => Number(p.amount_minor) !== 0)
      .sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
    return {
      id: String(row.id),
      number: Number(row.number),
      businessDate: String(row.business_date),
      openedAt: String(row.opened_at),
      closedAt: row.closed_at == null ? null : String(row.closed_at),
      openedByUserId: String(row.opened_by_user_id),
      openedByName: String(user.full_name),
      closedByName: closedBy?.full_name == null ? null : String(closedBy.full_name),
      openingAmountMinor: Number(row.opening_amount_minor),
      expectedAmountMinor: expected,
      countedAmountMinor:
        row.counted_amount_minor == null
          ? null
          : Number(row.counted_amount_minor),
      differenceMinor:
        row.difference_minor == null ? null : Number(row.difference_minor),
      closingFloatAmountMinor:
        row.closing_float_amount_minor == null
          ? null
          : Number(row.closing_float_amount_minor),
      cashRemovedAmountMinor:
        row.cash_removed_amount_minor == null
          ? null
          : Number(row.cash_removed_amount_minor),
      floatDifferenceMinor:
        row.float_difference_minor == null
          ? null
          : Number(row.float_difference_minor),
      cashSalesMinor: movementTotal("SALE") - movementTotal("SALE_VOID"),
      cashIncomeMinor: movementTotal("INCOME"),
      cashExpenseMinor: movementTotal("EXPENSE"),
      cashWithdrawalMinor: movementTotal("WITHDRAWAL"),
      cashRefundMinor: movementTotal("REFUND"),
      salesTotalMinor: [...sales.values()].reduce(
        (sum, sale) => sum + sale.amount,
        0,
      ),
      salesByType,
      ...(row.status === "OPEN" ? {
        salesByOrder: Array.from(sales, ([orderId, sale]) => ({
          orderId, amountMinor: sale.amount, methodNames: sale.methodNames,
        })).filter((sale) => sale.amountMinor !== 0),
      } : {}),
      salesByPaymentMethod: salesByPaymentMethod.map((sale) => ({
        code: String(sale.code),
        name: String(sale.name),
        amountMinor: Number(sale.amount_minor),
      })),
      movements: movements.map((m) => ({
        id: String(m.id),
        type: String(m.type) as CashMovementType,
        amountMinor: Number(m.amount_minor),
        affectsCash: flag(m.affects_cash),
        paymentMethodCode:
          m.payment_method_code == null ? null : String(m.payment_method_code),
        paymentMethodName:
          m.payment_method_name == null ? null : String(m.payment_method_name),
        orderId: m.order_id == null ? null : String(m.order_id),
        userId: String(m.user_id),
        reason: m.reason == null ? null : String(m.reason),
        createdAt: String(m.created_at),
        referenceId: m.reference_id == null ? null : String(m.reference_id),
        reversedById:
          m.reversed_by_id == null ? null : String(m.reversed_by_id),
      })),
      status: String(row.status) as CashSessionDto["status"],
    };
  }

  /** A historical drawer shows the transactions of that shift, not subsequent refunds.
   * An order opened and cancelled within that same shift is not a sale (its
   * change remains in the drawer movements / counted cash, not in net sales). */
  private shiftLedgerSales(ids: string[]): Map<string, number> {
    if (!ids.length) return new Map();
    const rows = this.db.prepare(`
      SELECT cm.cash_session_id AS session_id,
        ${SHIFT_NET_SALES} AS amount
      FROM cash_movements cm
      JOIN cash_sessions cs ON cs.id = cm.cash_session_id
      JOIN orders o ON o.id = cm.order_id
      WHERE cm.cash_session_id IN (${ids.map(() => "?").join(",")})
        AND ${SHIFT_SALES_WHERE}
      GROUP BY cm.cash_session_id
    `).all(...ids) as Row[];
    return new Map(rows.map(row => [String(row.session_id), Number(row.amount)]));
  }

  private cashSessionAsOfClose(row: Row): CashSessionDto {
    const dto = this.cashSessionDto(row);
    const net = this.shiftLedgerSales([dto.id]).get(dto.id) ?? 0;
    const closing = dto.status === "CLOSED" ? this.db.prepare(`SELECT a.action,a.reason,u.full_name
      FROM audit_log a LEFT JOIN users u ON u.id=a.authorizer_user_id
      WHERE a.entity_type='CASH_SESSION' AND a.entity_id=? AND a.action IN ('CASH_FORCE_CLOSED','CASH_CLOSED')
      ORDER BY a.timestamp DESC LIMIT 1`).get(dto.id) as Row | undefined : undefined;
    return { ...dto, salesTotalMinor: net, forcedClose: closing?.action === "CASH_FORCE_CLOSED",
      closingReason: closing?.reason == null ? null : String(closing.reason),
      closingAuthorizedBy: closing?.full_name == null ? null : String(closing.full_name) };
  }

  private audit(input: {
    operatorUserId?: string;
    entityType: string;
    entityId: string;
    action: string;
    businessDate?: BusinessDate;
    permission?: string;
    reason?: string;
    before?: unknown;
    after?: unknown;
    authorizerUserId?: string;
  }) {
    if (!SENSITIVE_AUDIT_ACTIONS.has(input.action)) return;
    const session = this.getOpenCashSessionRow();
    this.db
      .prepare(
        `INSERT INTO audit_log(id, timestamp, business_date, operator_user_id, authorizer_user_id,
          permission_used, entity_type, entity_id, action, before_json, after_json, reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        nowIso(),
        session?.business_date ?? input.businessDate ?? null,
        input.operatorUserId ?? this.mobileActorId ?? this.actorUserId,
        input.authorizerUserId ?? null,
        input.permission ?? null,
        input.entityType,
        input.entityId,
        input.action,
        input.before == null ? null : json(input.before),
        input.after == null ? null : json(input.after),
        input.reason ?? null,
      );
  }

  private event(
    aggregateType: string,
    aggregateId: string,
    eventType: string,
    payload: unknown,
    operatorId?: string,
  ) {
    // Recompute on the next read after a sale/cancellation or line edit. The
    // one-minute TTL also bounds staleness for writes from another connection.
    if ((aggregateType === "Order" && ["OrderConfirmed", "OrderCancelled", "OrderUpdated", "ComboAdded"].includes(eventType)) ||
        aggregateType === "Product")
      this.frequentProductsCache = undefined;
    const relatedSessionId = aggregateType === "CashSession" ? aggregateId : this.getOpenCashSessionRow()?.id;
    this.db
      .prepare(
        `INSERT INTO domain_events(id, aggregate_type, aggregate_id, event_type, payload_json, occurred_at, cash_session_id, actor_user_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        aggregateType,
        aggregateId,
        eventType,
        json(payload),
        nowIso(),
        relatedSessionId ?? null,
        operatorId ?? this.mobileActorId ?? this.actorUserId,
      );
  }

  canOfferFirstRunRestore(): boolean {
    // A PIN alone isn't business data. Never prompt a configured POS to replace its database.
    return !!this.db.prepare(`SELECT 1 WHERE
      NOT EXISTS (SELECT 1 FROM cash_sessions) AND NOT EXISTS (SELECT 1 FROM orders)
      AND NOT EXISTS (SELECT 1 FROM products) AND NOT EXISTS (SELECT 1 FROM customers)
      AND NOT EXISTS (SELECT 1 FROM users WHERE id <> ?)
      AND NOT EXISTS (SELECT 1 FROM tutorial_progress) AND NOT EXISTS (SELECT 1 FROM audit_log)`).get(this.adminUserId);
  }

  bootstrap(options?: { deliveryScope?: "OPERATIONAL" }): BootstrapDto {
    const currentUser = this.currentUser();
    const currentCash = this.getOpenCashSessionRow();
    const seesRegister = currentUser.permissions.includes("cash.open") || currentUser.permissions.includes("cash.close");
    // Order entry needs the shift identity, never the register's balance,
    // movements or the delivery reconciliation for the whole business.
    const register: CashSessionDto | null = !currentCash ? null : seesRegister
      ? this.cashSessionDto(currentCash)
      : {
          id: String(currentCash.id), number: Number(currentCash.number), status: "OPEN",
          businessDate: String(currentCash.business_date), openedAt: String(currentCash.opened_at),
          openedByName: "", openedByUserId: "", closedAt: null, openingAmountMinor: 0,
          expectedAmountMinor: 0, countedAmountMinor: null, differenceMinor: null,
        };
    const operationalDelivery = options?.deliveryScope === "OPERATIONAL";
    const canViewHistory = currentUser.permissions.includes("fiscal.history");
    const canCollect = currentUser.permissions.includes("payments.collect");
    const fiscalEnabled = (canViewHistory || canCollect) && this.fiscalProfile()?.enabled;
    const orders = currentCash ? this.listBootstrapOrders(String(currentCash.id)) : [];
    return {
      hasRecordedSale: Boolean(this.db.prepare("SELECT 1 FROM payments LIMIT 1").get()),
      canOfferFirstRunRestore: this.canOfferFirstRunRestore(),
      qrMode: this.qrPayments.mode(),
      ...(canViewHistory && (fiscalEnabled || this.db.prepare("SELECT 1 FROM fiscal_sim_attempts LIMIT 1").get())
        ? { fiscalHistoryAvailable: true } : {}),
      ...(canCollect && fiscalEnabled
        ? { fiscalPreviewEnabled: true } : {}),
      settings: this.getSettings(),
      currentUser,
      operatorIdentified: !!this.operator,
      cashSession: register,
      categories: this.listCategories(),
      products: this.listProducts(),
      frequentProductIds: this.frequentProductIds(),
      modifiers: this.listModifiers(),
      tableSectors: this.listTableSectors(),
      floorPlanShapes: this.listFloorPlanShapes(),
      tables: this.listTables(undefined, orders),
      orders,
      users: this.listUsers().filter(user => user.active || currentUser.permissions.includes("users.manage")),
      deliveryLedger: !seesRegister ? [] : operationalDelivery
        ? this.queryDeliveryLedger({
            ...(currentCash ? { cashSessionId: String(currentCash.id) } : {}),
            includeAllPending: true,
            ...(!currentCash ? { pendingOnly: true } : {}),
          })
        : this.listDeliveryLedger(),
      driverDeliveryActivity: !seesRegister ? [] : operationalDelivery
        ? currentCash
          ? this.queryDriverDeliveryActivity({ cashSessionId: String(currentCash.id) })
          : []
        : this.listDriverDeliveryActivity(),
      paymentMethods: this.listPaymentMethods(),
      printJobs: this.listPrintJobs(),
      dashboard: this.getDashboard(
        currentCash ? String(currentCash.business_date) : undefined,
      ),
    };
  }

  getDeliveryHistory(input: DeliveryHistoryInput): DeliveryHistoryDto {
    if (!input || (input.scope !== "ALL" && input.scope !== "DATE"))
      throw new Error("El alcance del historial no es válido.");
    if (input.scope === "DATE" && !/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? ""))
      throw new Error("Elegí una fecha válida.");
    const filters = input.scope === "DATE"
      ? { businessDateFrom: input.date!, businessDateTo: input.date! }
      : {};
    return {
      deliveryLedger: this.queryDeliveryLedger(filters),
      driverDeliveryActivity: this.queryDriverDeliveryActivity(filters),
    };
  }

  setWebPublication(input: { productId: string; enabled: boolean }): void {
    assertPermission(this.currentUser().permissions, "prices.bulk_update");
    if (typeof input.enabled !== "boolean" || typeof input.productId !== "string" || !input.productId.trim()) throw new Error("La publicación no es válida.");
    const result = this.db.prepare("UPDATE products SET web_published=?, updated_at=? WHERE id=?")
      .run(input.enabled ? 1 : 0, nowIso(), input.productId);
    if (!result.changes) throw new Error("El producto no existe.");
  }

  getWebCommerceCatalogRevision(): number {
    // Expiration is evaluated lazily with local wall-clock time; the DELETE
    // trigger advances the revision so storefront caches see the re-enabled items.
    this.db.prepare("DELETE FROM web_product_snoozes WHERE expires_at <= ?").run(nowIso());
    const row = this.db.prepare("SELECT revision FROM web_catalog_revision WHERE id = 1").get() as Row | undefined;
    return Number(requireRow(row, "Falta la revisión del catálogo web.").revision);
  }

  getWebStorePolicy(): WebStorePolicy {
    assertPermission(this.currentUser().permissions, "settings.manage");
    const row = this.db.prepare("SELECT policy_json FROM web_store_policy WHERE id=1").get() as Row | undefined;
    return row ? JSON.parse(String(row.policy_json)) as WebStorePolicy : {
      paused: false, weeklyHours: [], pauseOffline: false, upsells: [], delivery: null,
    };
  }

  saveWebStorePolicy(policy: WebStorePolicy): void {
    assertPermission(this.currentUser().permissions, "settings.manage");
    if (!policy || typeof policy !== "object") throw new Error("La configuración de la tienda no es válida.");
    const scheduleError = validateWebSchedule(policy);
    if (scheduleError) throw new Error(scheduleError);
    this.db.prepare(`INSERT INTO web_store_policy(id,policy_json,updated_at) VALUES (1,?,?)
      ON CONFLICT(id) DO UPDATE SET policy_json=excluded.policy_json,updated_at=excluded.updated_at`)
      .run(json(policy), nowIso());
  }

  setWebSnooze(input: { productId: string; paused: boolean }): void {
    assertPermission(this.currentUser().permissions, "prices.bulk_update");
    if (!input || typeof input.productId !== "string" || !input.productId.trim() || typeof input.paused !== "boolean") throw new Error("La pausa del producto no es válida.");
    if (!this.db.prepare("SELECT 1 FROM products WHERE id=? AND web_published=1 AND active=1").get(input.productId)) throw new Error("El producto publicado no existe.");
    if (!input.paused) {
      this.db.prepare("DELETE FROM web_product_snoozes WHERE product_id=?").run(input.productId);
      return;
    }
    const expires = new Date();
    if (expires.getHours() >= 6) expires.setDate(expires.getDate() + 1);
    expires.setHours(6, 0, 0, 0);
    this.db.prepare(`INSERT INTO web_product_snoozes(product_id,expires_at) VALUES (?,?)
      ON CONFLICT(product_id) DO UPDATE SET expires_at=excluded.expires_at`)
      .run(input.productId, expires.toISOString());
  }

  getWebSnoozes(): string[] {
    return (this.db.prepare("SELECT product_id FROM web_product_snoozes WHERE expires_at>? ORDER BY product_id").all(nowIso()) as Row[]).map(row => String(row.product_id));
  }

  getWebCommerceCatalogSnapshot(): WebCatalogSnapshot {
    this.getWebCommerceCatalogRevision();
    const rows = this.db.prepare(`SELECT p.id,p.name,p.category_id,p.parent_product_id,p.web_published,p.half_and_half_group_override,
      c.id AS category_ref,c.name AS category_name,c.active AS category_active,c.stock_control_enabled,
      c.default_half_and_half_group_id,c.half_and_half_groups_json,
      MAX(hg.value) AS half_and_half_group,
      MAX(CASE WHEN pl.code='TAKEAWAY' THEN pp.amount_minor END) AS takeaway,
      MAX(CASE WHEN pl.code='DELIVERY' THEN pp.amount_minor END) AS delivery,
      p.combo_definition_json,p.parent_product_id,p.stock_minor
      FROM products p JOIN categories c ON c.id=p.category_id
      LEFT JOIN product_prices pp ON pp.product_id=p.id
      LEFT JOIN price_lists pl ON pl.id=pp.price_list_id
      LEFT JOIN json_each(c.half_and_half_groups_json) hg
        ON json_extract(hg.value,'$.id')=COALESCE(p.half_and_half_group_override,c.default_half_and_half_group_id)
      WHERE p.active=1 AND c.active=1 AND p.web_published=1
      GROUP BY p.id ORDER BY c.sort_order, p.sort_order, p.name, p.id`).all() as Row[];
    const settings = this.getSettings();
    const { stockEnabled } = settings;
    const snoozes = new Set(this.getWebSnoozes());
    const result = [] as WebCatalogSnapshot["products"];
    const publishedSellable = new Set<string>();
    const comboRows: Row[] = [];
    for (const row of rows) {
      if (row.combo_definition_json != null) { comboRows.push(row); continue; }
      if (snoozes.has(String(row.id))) continue;
      const stockTracked = stockEnabled && flag(row.stock_control_enabled) && row.stock_minor != null;
      const availableQuantity = stockTracked ? Math.min(100, Math.floor(Number(row.stock_minor) / 1000)) : undefined;
      if (stockTracked && availableQuantity! <= 0) continue;
      if (row.takeaway == null || row.delivery == null) continue;
      const id = String(row.id);
      publishedSellable.add(id);
      let half: { groupRef: string; pricing: HalfAndHalfPricingMode } | undefined;
      if (settings.halfAndHalfEnabled !== false && row.half_and_half_group != null) {
        const group = JSON.parse(String(row.half_and_half_group)) as HalfAndHalfGroupDto;
        half = {
          groupRef: `half-${createHash("sha256").update(`${String(row.category_ref)}\0${group.id}`).digest("hex").slice(0, 40)}`,
          pricing: group.pricingMode ?? settings.halfAndHalfPricingMode,
        };
      }
      result.push({ productRef: id, name: String(row.name), category: String(row.category_name), takeawayPriceMinor: Number(row.takeaway), deliveryPriceMinor: Number(row.delivery), ...(availableQuantity === undefined ? {} : { availableQuantity }), ...(half ? { half } : {}) } as WebCatalogSnapshot["products"][number]);
    }
    // Only public, active, priced and currently sellable variants may be offered
    // as combo choices. A combo with even one empty slot is not published.
    for (const row of comboRows) {
      if (snoozes.has(String(row.id)) || row.takeaway == null || row.delivery == null || row.parent_product_id != null) continue;
      let definition: import("@gastronomy/contracts").ComboDefinitionDto;
      try { definition = JSON.parse(String(row.combo_definition_json)); }
      catch { continue; }
      if (!Array.isArray(definition.slots) || !definition.slots.length) continue;
      const comboSlots = definition.slots.map(slot => ({
        id: slot.id, name: slot.name, quantity: slot.quantity,
        productRefs: [...new Set(slot.productIds)].filter(ref => publishedSellable.has(ref)).sort(),
      }));
      if (comboSlots.some(slot => !slot.productRefs.length)) continue;
      result.push({ productRef: String(row.id), name: String(row.name), category: String(row.category_name), takeawayPriceMinor: Number(row.takeaway), deliveryPriceMinor: Number(row.delivery), comboSlots } as WebCatalogSnapshot["products"][number]);
    }
    const policyRow = this.db.prepare("SELECT policy_json FROM web_store_policy WHERE id=1").get() as Row | undefined;
    if (!policyRow) return { products: result };
    const policy = JSON.parse(String(policyRow.policy_json)) as WebStorePolicy;
    const publishedRefs = new Set(result.map(product => product.productRef));
    return { products: result, policy: { ...policy, upsells: policy.upsells.map(group => ({
      ...group, productRefs: group.productRefs.filter(productRef => publishedRefs.has(productRef)),
    })).filter(group => group.productRefs.length > 0) } };
  }

  /** Photo selection is frequent; don't rebuild a 3,000-item bootstrap just to authorize it. */
  assertCanManageWebMedia(productRef?: string): void {
    assertPermission(this.currentUser().permissions, "settings.manage");
    if (productRef !== undefined && (typeof productRef !== "string" || productRef.length > 128 ||
      !this.db.prepare("SELECT 1 FROM products WHERE id=? AND combo_definition_json IS NULL").get(productRef))) {
      throw new Error("Elegí un producto válido de este POS.");
    }
  }

  private webSellableProduct(productRef: string, priceCode: string, requirePublished = true): Row | undefined {
    return this.db.prepare(`SELECT p.id,p.name,p.category_id,p.stock_minor,c.name AS category_name,
        c.stock_control_enabled,pp.amount_minor,pp.price_list_id,hg.value AS half_and_half_group
      FROM products p JOIN categories c ON c.id=p.category_id
      JOIN product_prices pp ON pp.product_id=p.id
      JOIN price_lists pl ON pl.id=pp.price_list_id
      LEFT JOIN json_each(c.half_and_half_groups_json) hg
        ON json_extract(hg.value,'$.id')=COALESCE(p.half_and_half_group_override,c.default_half_and_half_group_id)
      WHERE p.id=? AND p.active=1 AND c.active=1 AND ${requirePublished ? "p.web_published=1" : "1=1"}
        AND p.combo_definition_json IS NULL AND pl.code=? AND pl.active=1
        AND EXISTS (SELECT 1 FROM product_prices pta JOIN price_lists lta ON lta.id=pta.price_list_id
          WHERE pta.product_id=p.id AND lta.code='TAKEAWAY' AND lta.active=1)
        AND EXISTS (SELECT 1 FROM product_prices pde JOIN price_lists lde ON lde.id=pde.price_list_id
          WHERE pde.product_id=p.id AND lde.code='DELIVERY' AND lde.active=1)
        AND (${requirePublished ? "NOT EXISTS (SELECT 1 FROM web_product_snoozes ws WHERE ws.product_id=p.id AND ws.expires_at>?)" : "1=1"})`)
      .get(...(requirePublished ? [productRef, priceCode, nowIso()] : [productRef, priceCode])) as Row | undefined;
  }

  private assertWebStockAvailable(product: Row, requiredMilliUnits: number): void {
    if (this.getSettings().stockEnabled && flag(product.stock_control_enabled) && product.stock_minor != null &&
      Number(product.stock_minor) < requiredMilliUnits) {
      throw new Error(`Stock insuficiente para ${String(product.name)}.`);
    }
  }

  /** Re-resolves all choices and prices from SQLite; storefront quotes are never authority. */
  private webOrderLinePrice(item: WebOrderDraft["items"][number], priceCode: string): number {
    const secondHalfRef = item.secondHalfRef;
    const selections = item.selections;
    if (secondHalfRef !== undefined && selections !== undefined) throw new Error("El artículo no puede mezclar mitades y opciones de combo.");
    if (secondHalfRef !== undefined) {
      if (item.quantity > 99 || typeof secondHalfRef !== "string" || !secondHalfRef || secondHalfRef === item.productRef) throw new Error("La selección de mitades no es válida.");
      const first = this.webSellableProduct(item.productRef, priceCode);
      const second = this.webSellableProduct(secondHalfRef, priceCode);
      if (!first || !second || first.half_and_half_group == null || second.half_and_half_group == null ||
        this.getSettings().halfAndHalfEnabled === false ||
        !canCombineHalves(halfAndHalfCandidate(first), halfAndHalfCandidate(second))) {
        throw new Error("Las dos mitades deben estar publicadas, disponibles y pertenecer al mismo grupo.");
      }
      const group = halfAndHalfGroup(first)!;
      const secondGroup = halfAndHalfGroup(second)!;
      if (String(first.category_id) !== String(second.category_id) || group.id !== secondGroup.id) throw new Error("No se pueden mezclar categorías o grupos de mitades.");
      this.assertWebStockAvailable(first, item.quantity * 500);
      this.assertWebStockAvailable(second, item.quantity * 500);
      return calculateHalfAndHalfBase(Number(first.amount_minor), Number(second.amount_minor), group.pricingMode ?? this.getSettings().halfAndHalfPricingMode);
    }
    if (selections !== undefined) {
      if (item.quantity > 99 || !Array.isArray(selections) || !selections.length || selections.length > 20) throw new Error("Las opciones del combo no son válidas.");
      const combo = this.db.prepare(`SELECT p.*,c.active AS category_active,pp.amount_minor
        FROM products p JOIN categories c ON c.id=p.category_id
        JOIN product_prices pp ON pp.product_id=p.id JOIN price_lists pl ON pl.id=pp.price_list_id
        WHERE p.id=? AND p.active=1 AND p.web_published=1 AND c.active=1 AND p.combo_definition_json IS NOT NULL
          AND p.parent_product_id IS NULL AND pl.code=? AND pl.active=1
          AND EXISTS (SELECT 1 FROM product_prices x JOIN price_lists lx ON lx.id=x.price_list_id WHERE x.product_id=p.id AND lx.code='TAKEAWAY' AND lx.active=1)
          AND EXISTS (SELECT 1 FROM product_prices x JOIN price_lists lx ON lx.id=x.price_list_id WHERE x.product_id=p.id AND lx.code='DELIVERY' AND lx.active=1)
          AND NOT EXISTS (SELECT 1 FROM web_product_snoozes ws WHERE ws.product_id=p.id AND ws.expires_at>?)`)
        .get(item.productRef, priceCode, nowIso()) as Row | undefined;
      if (!combo) throw new Error("El combo ya no está publicado o disponible.");
      let definition: import("@gastronomy/contracts").ComboDefinitionDto;
      try { definition = JSON.parse(String(combo.combo_definition_json)); }
      catch { throw new Error("La configuración del combo no es válida."); }
      if (!Array.isArray(definition.slots) || !definition.slots.length || selections.length !== definition.slots.length ||
        new Set(selections.map(selection => selection.slotId)).size !== selections.length) throw new Error("Seleccioná una opción válida para cada grupo del combo.");
      for (const slot of definition.slots) {
        const selection = selections.find(value => value.slotId === slot.id);
        if (!selection || !slot.productIds.includes(selection.productId)) throw new Error(`Selección inválida para ${slot.name}.`);
        const product = this.webSellableProduct(selection.productId, priceCode);
        if (!product) throw new Error("Una alternativa del combo ya no está publicada o disponible.");
        this.assertWebStockAvailable(product, item.quantity * slot.quantity * 1000);
      }
      return Number(combo.amount_minor);
    }
    // Preserve reconciliation of already-received orders from a storefront
    // cache during republishing; composition choices still require publication.
    const product = this.webSellableProduct(item.productRef, priceCode, false);
    if (!product) throw new Error("Un producto fue desactivado o no tiene precio vigente.");
    this.assertWebStockAvailable(product, item.quantity * 1000);
    return Number(product.amount_minor);
  }

  private validateWebOrderDraftItems(draft: WebOrderDraft, allowUnresolved: boolean): void {
    const priceCode = draft.type === "DELIVERY" ? "DELIVERY" : "TAKEAWAY";
    for (const item of draft.items) {
      if (typeof item.productRef !== "string" || !item.productRef.trim()) {
        if (allowUnresolved && item.secondHalfRef === undefined && item.selections === undefined) continue;
        throw new Error("Resolvé todas las opciones del pedido antes de guardarlo.");
      }
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100 ||
        ((item.secondHalfRef !== undefined || item.selections !== undefined) && item.quantity > 99)) throw new Error("La cantidad web no es válida.");
      this.webOrderLinePrice(item, priceCode);
    }
  }

  getWebOrderCursor(storeId: string): number {
    return Number((this.db.prepare("SELECT cursor FROM web_order_cursors WHERE store_id=?").get(storeId) as Row | undefined)?.cursor ?? 0);
  }

  getWebOrderUpdates(storeId: string): Array<{ id: string; status: "CONFIRMED" | "REJECTED"; totalMinor?: number }> {
    if (typeof storeId !== "string" || !storeId) return [];
    return (this.db.prepare(`SELECT id,status,total_minor FROM web_order_updates
      WHERE store_id=? AND sent_at IS NULL ORDER BY created_at,id LIMIT 40`).all(storeId) as Row[])
      .map(row => ({ id: String(row.id), status: String(row.status) as "CONFIRMED" | "REJECTED", ...(row.total_minor == null ? {} : { totalMinor: Number(row.total_minor) }) }));
  }

  markWebOrderUpdatesSent(storeId: string, ids: string[]): void {
    if (typeof storeId !== "string" || !storeId || !Array.isArray(ids) || ids.length > 40 || ids.some(id => typeof id !== "string" || !id)) throw new Error("El lote de actualizaciones web no es válido.");
    const mark = this.db.prepare("UPDATE web_order_updates SET sent_at=? WHERE store_id=? AND id=? AND sent_at IS NULL");
    const now = nowIso();
    this.db.transaction(() => { for (const id of new Set(ids)) mark.run(now, storeId, id); })();
  }

  ingestWebOrder(storeId: string, record: WebOrderRecord): void {
    if (!storeId || record.storeId !== storeId || typeof record.id !== "string" || !record.id || !Number.isSafeInteger(record.sequence) || record.sequence < 1 || record.paymentStatus !== "UNVERIFIED" || record.status !== "PENDING_CONFIRMATION" || !Array.isArray(record.submission?.items) || record.submission.items.length < 1 || record.submission.items.some(item => !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100 || ((item.secondHalfRef !== undefined || item.selections !== undefined) && item.quantity > 99) || !Number.isSafeInteger(item.unitPriceMinor) || item.unitPriceMinor < 0)) throw new Error("El pedido web recibido no es válido o pertenece a otra tienda.");
    const run = this.db.transaction(() => {
      const current = this.db.prepare("SELECT id FROM web_order_inbox WHERE store_id=? AND id=?").get(storeId, record.id);
      const cursor = Math.max(this.getWebOrderCursor(storeId), record.sequence);
      this.db.prepare("INSERT INTO web_order_cursors(store_id,cursor) VALUES (?,?) ON CONFLICT(store_id) DO UPDATE SET cursor=MAX(cursor,excluded.cursor)").run(storeId, cursor);
      if (current) return; // Never replace the immutable original or an operator's draft.
      // A restored backup may lack already processed requests. Preserve the
      // evidence for reconciliation; never offer these as new work to confirm.
      const status = record.receivedAt === null ? "PENDING" : "REVIEW_RESTORE";
      const draft: WebOrderDraft = {
        customerName: record.submission.customer.name,
        customerPhone: record.submission.customer.phone,
        type: record.submission.fulfillment.type,
        deliveryAddress: record.submission.fulfillment.address ?? "",
        deliveryFeeMinor: record.submission.deliveryFeeMinor,
        notes: record.submission.notes ?? "",
        items: record.submission.items.map(item => ({
          productRef: item.options?.length && item.secondHalfRef === undefined && item.selections === undefined ? "" : item.productRef,
          quantity: item.quantity,
          notes: [item.notes, ...(item.options ?? []).map(option => `${option.group}: ${option.name}`)].filter(Boolean).join("; "),
          ...(item.secondHalfRef === undefined ? {} : { secondHalfRef: item.secondHalfRef }),
          ...(item.selections === undefined ? {} : { selections: item.selections }),
        })),
      };
      this.db.prepare(`INSERT INTO web_order_inbox(store_id,id,sequence,original_json,draft_json,received_at,status)
        VALUES (?,?,?,?,?,?,?)`).run(storeId, record.id, record.sequence, json(record), json(draft), nowIso(), status);
      if (status === "PENDING") this.db.prepare("INSERT OR IGNORE INTO web_order_acks(store_id,id) VALUES (?,?)").run(storeId, record.id);
    });
    run();
  }

  listWebPendingAcks(storeId: string): string[] {
    return (this.db.prepare("SELECT id FROM web_order_acks WHERE store_id=? AND acked_at IS NULL ORDER BY id LIMIT 50").all(storeId) as Row[]).map(row => String(row.id));
  }
  markWebOrderAcked(storeId: string, id: string): void {
    this.db.prepare("UPDATE web_order_acks SET acked_at=? WHERE store_id=? AND id=?").run(nowIso(), storeId, id);
  }
  listWebOrders(storeId: string): WebInboxEntry[] {
    assertPermission(this.currentUser().permissions, "orders.edit");
    return (this.db.prepare(`SELECT * FROM web_order_inbox WHERE store_id=? AND status='PENDING'
      UNION ALL SELECT * FROM (SELECT * FROM web_order_inbox WHERE store_id=? AND status!='PENDING' ORDER BY sequence DESC LIMIT 100)
      ORDER BY sequence DESC`).all(storeId, storeId) as Row[]).map(webInboxEntry);
  }
  countPendingWebOrders(storeId: string): number {
    assertPermission(this.currentUser().permissions, "orders.edit");
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM web_order_inbox WHERE store_id=? AND status='PENDING'").get(storeId) as Row;
    return Number(row.count);
  }
  pendingWebReferences(storeId: string): WebPendingReference[] {
    const actor = this.currentUser();
    assertPermission(actor.permissions, "orders.edit");
    if (!["ADMIN", "MANAGER", "CASHIER"].includes(actor.roleCode))
      throw new Error("No tenés permiso para revisar pendientes web de caja.");
    // The customer's original submission time includes time spent waiting while the POS was offline.
    return this.db.prepare(`SELECT id, json_extract(original_json, '$.reference') AS reference,
      json_extract(original_json, '$.createdAt') AS createdAt
      FROM web_order_inbox WHERE store_id=? AND status='PENDING' ORDER BY sequence`)
      .all(storeId) as WebPendingReference[];
  }
  saveWebOrderDraft(storeId: string, input: { id: string; revision: number; draft: WebOrderDraft }): WebInboxEntry {
    assertPermission(this.currentUser().permissions, "orders.edit");
    const draft = input.draft;
    if (!Number.isSafeInteger(input.revision) || input.revision < 1 || typeof draft.customerName !== "string" || !draft.customerName.trim() || draft.customerName.length > 120 || typeof draft.customerPhone !== "string" || !/^\+?[\d ()-]{8,30}$/.test(draft.customerPhone) || !["TAKEAWAY", "DELIVERY"].includes(draft.type) || typeof draft.deliveryAddress !== "string" || draft.deliveryAddress.length > 500 || (draft.type === "DELIVERY" && !draft.deliveryAddress.trim()) || !Number.isSafeInteger(draft.deliveryFeeMinor) || draft.deliveryFeeMinor < 0 || typeof draft.notes !== "string" || draft.notes.length > 1000 || !Array.isArray(draft.items) || draft.items.length < 1 || draft.items.length > 50 || draft.items.some(item => typeof item.productRef !== "string" || item.productRef.length > 128 || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100 || typeof item.notes !== "string" || item.notes.length > 500 || (item.secondHalfRef !== undefined && (typeof item.secondHalfRef !== "string" || item.secondHalfRef.length < 1 || item.secondHalfRef.length > 128)) || (item.selections !== undefined && (!Array.isArray(item.selections) || item.selections.length > 20 || item.selections.some(selection => !selection || typeof selection.slotId !== "string" || selection.slotId.length < 1 || selection.slotId.length > 128 || typeof selection.productId !== "string" || selection.productId.length < 1 || selection.productId.length > 128))))) throw new Error("El borrador del pedido no es válido.");
    this.validateWebOrderDraftItems(draft, true);
    const run = this.db.transaction(() => {
      const changed = this.db.prepare("UPDATE web_order_inbox SET draft_json=?,revision=revision+1 WHERE store_id=? AND id=? AND status='PENDING' AND revision=?")
        .run(json(input.draft), storeId, input.id, input.revision);
      if (!changed.changes) throw new Error("El pedido cambió o ya fue procesado; actualizá la bandeja.");
      return webInboxEntry(this.db.prepare("SELECT * FROM web_order_inbox WHERE store_id=? AND id=?").get(storeId, input.id) as Row);
    });
    return run();
  }
  rejectWebOrder(storeId: string, input: { id: string; revision: number; reason: string }): void {
    assertPermission(this.currentUser().permissions, "orders.edit");
    if (!Number.isSafeInteger(input.revision) || input.revision < 1 || typeof input.reason !== "string" || !input.reason.trim() || input.reason.length > 500) throw new Error("Indicá un motivo válido para rechazar el pedido.");
    this.db.transaction(() => {
      const changed = this.db.prepare("UPDATE web_order_inbox SET status='REJECTED',rejection_reason=?,revision=revision+1 WHERE store_id=? AND id=? AND status='PENDING' AND revision=?")
        .run(input.reason.trim(), storeId, input.id, input.revision);
      if (!changed.changes) throw new Error("El pedido cambió o ya fue procesado.");
      this.db.prepare("INSERT INTO web_order_updates(store_id,id,status,total_minor,created_at) VALUES (?,?,'REJECTED',NULL,?)").run(storeId, input.id, nowIso());
    })();
  }

  confirmWebOrder(storeId: string, input: { id: string; revision: number; expectedTotalMinor: number }): { created: boolean; order: OrderDto } {
    assertPermission(this.currentUser().permissions, "orders.create");
    if (!Number.isSafeInteger(input.revision) || input.revision < 1 || !Number.isSafeInteger(input.expectedTotalMinor) || input.expectedTotalMinor < 0) throw new Error("La confirmación no es válida.");
    const run = this.db.transaction(() => {
      const row = this.db.prepare("SELECT * FROM web_order_inbox WHERE store_id=? AND id=?").get(storeId, input.id) as Row | undefined;
      if (!row) throw new Error("No se encontró el pedido web.");
      if (row.status === "CONFIRMED" && row.order_id) return { created: false, order: this.getOrder(String(row.order_id)) };
      if (row.status !== "PENDING" || Number(row.revision) !== input.revision) throw new Error("El pedido cambió o ya fue procesado.");
      const draft = JSON.parse(String(row.draft_json)) as WebOrderDraft;
      if (!draft.items.length || draft.items.some(item => !item.productRef)) throw new Error("Resolvé todas las opciones del pedido antes de confirmarlo.");
      if (draft.type === "DELIVERY" && !draft.deliveryAddress.trim()) throw new Error("El pedido necesita una dirección de entrega.");
      const priceCode = draft.type === "DELIVERY" ? "DELIVERY" : "TAKEAWAY";
      let total = draft.type === "DELIVERY" ? draft.deliveryFeeMinor : 0;
      for (const item of draft.items) total += this.webOrderLinePrice(item, priceCode) * item.quantity;
      if (!Number.isSafeInteger(total) || total !== input.expectedTotalMinor) throw new Error("El total cambió; revisá el importe actualizado antes de confirmar.");
      const original = JSON.parse(String(row.original_json)) as WebOrderRecord;
      const order = this.createOrder({ type: draft.type, customerName: draft.customerName, customerPhone: draft.customerPhone,
        deliveryAddress: draft.type === "DELIVERY" ? draft.deliveryAddress : undefined,
        deliveryFeeMinor: draft.deliveryFeeMinor, notes: draft.notes, promisedAt: original.submission.requestedFor ?? null,
        idempotencyKey: `web-${input.id}`, terminalId: "web-inbox" });
      for (const item of draft.items) {
        if (item.secondHalfRef !== undefined) {
          this.addHalfAndHalfItem({ orderId: order.id, firstProductId: item.productRef, secondProductId: item.secondHalfRef, quantity: item.quantity, notes: item.notes });
        } else if (item.selections !== undefined) {
          this.addComboItem({ orderId: order.id, comboProductId: item.productRef, quantity: item.quantity, notes: item.notes,
            selections: item.selections.map(selection => ({ ...selection, modifierIds: [] })) });
        } else {
          this.addOrderItem({ orderId: order.id, productId: item.productRef, quantity: item.quantity, notes: item.notes });
        }
      }
      const confirmed = this.confirmOrder({ orderId: order.id, idempotencyKey: `web-confirm-${input.id}`, terminalId: "web-inbox" });
      if (confirmed.totalMinor !== input.expectedTotalMinor) throw new Error("El total final del POS no coincide con el importe revisado; no se confirmó el pedido.");
      const changed = this.db.prepare("UPDATE web_order_inbox SET status='CONFIRMED',order_id=?,revision=revision+1 WHERE store_id=? AND id=? AND status='PENDING' AND revision=?")
        .run(order.id, storeId, input.id, input.revision);
      if (!changed.changes) throw new Error("El pedido fue procesado en paralelo; actualizá la bandeja.");
      this.db.prepare("INSERT INTO web_order_updates(store_id,id,status,total_minor,created_at) VALUES (?,?,'CONFIRMED',?,?)")
        .run(storeId, input.id, confirmed.totalMinor, nowIso());
      return { created: true, order: confirmed };
    });
    return run();
  }

  ensureTable(number: number): RestaurantTableDto {
    const run = this.db.transaction(() => {
      if (!Number.isSafeInteger(number) || number < 1 || number > 9999)
        throw new Error("Ingresá un número de mesa válido.");
      const existing = this.db.prepare(
        "SELECT id, active FROM restaurant_tables WHERE number = ?",
      ).get(number) as Row | undefined;
      if (existing) {
        const tableId = String(existing.id);
        if (!flag(existing.active)) {
          this.db
            .prepare("UPDATE restaurant_tables SET active = 1 WHERE id = ?")
            .run(tableId);
          this.audit({
            entityType: "RESTAURANT_TABLE",
            entityId: tableId,
            action: "TABLE_REACTIVATED",
            after: { number },
          });
        }
        return requireRow(this.listTables(tableId)[0], "No se pudo leer la mesa.");
      }
      const id = randomUUID();
      const defaultSector = requireRow(
        this.listTableSectors()[0],
        "No hay un sector disponible para la mesa.",
      );
      const layoutX = 5 + ((number - 1) % 10) * 9.2;
      const layoutY = 5 + (Math.floor((number - 1) / 10) % 10) * 9.2;
      this.db
        .prepare(
          `INSERT INTO restaurant_tables(
             id, number, active, sort_order, sector_id, layout_x, layout_y,
             layout_width, layout_height, shape
           ) VALUES (
             ?, ?, 1,
             (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM restaurant_tables),
             ?, ?, ?, 7, 7, 'SQUARE'
           )`,
        )
        .run(id, number, defaultSector.id, layoutX, layoutY);
      this.audit({
        entityType: "RESTAURANT_TABLE",
        entityId: id,
        action: "TABLE_CREATED",
        after: { number },
      });
      this.event("RestaurantTable", id, "RestaurantTableCreated", { number });
      return requireRow(this.listTables(id)[0], "No se pudo leer la mesa creada.");
    });
    return run();
  }

  openCashSession(input: OpenCashSessionInput): CashSessionDto {
    assertPermission(this.currentUser().permissions, "cash.open");
    nonNegativeMoney(input.openingAmountMinor, "cambio inicial");
    const run = this.db.transaction(() => {
      const openCount = Number(
        (
          this.db
            .prepare(
              "SELECT COUNT(*) AS count FROM cash_sessions WHERE status = 'OPEN'",
            )
            .get() as Row
        ).count,
      );
      if (openCount >= 1) {
        throw new Error(
          "La versión local admite una sola caja abierta a la vez.",
        );
      }
      const id = randomUUID();
      const openedAt = nowIso();
      const number = this.nextSequence("cash_session");
      const businessDate = businessDateFromOpening(openedAt);
      this.db
        .prepare(
          `INSERT INTO cash_sessions(id, number, business_date, opened_at, opened_by_user_id,
            opening_amount_minor, status, note) VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
        )
        .run(
          id,
          number,
          businessDate,
          openedAt,
          this.actorUserId,
          input.openingAmountMinor,
          input.note ?? null,
        );
      this.db
        .prepare(
          `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash, user_id, reason, created_at)
           VALUES (?, ?, 'OPENING', ?, 0, ?, ?, ?)`,
        )
        .run(
          randomUUID(),
          id,
          input.openingAmountMinor,
          this.actorUserId,
          input.note ?? "Apertura",
          openedAt,
        );
      this.audit({
        entityType: "CASH_SESSION",
        entityId: id,
        action: "CASH_OPENED",
        after: { number, businessDate },
      });
      this.event("CashSession", id, "CashOpened", { number, businessDate });
      return this.cashSessionDto(
        this.db
          .prepare("SELECT * FROM cash_sessions WHERE id = ?")
          .get(id) as Row,
      );
    });
    return run();
  }

  registerCashMovement(input: CashMovementInput): CashSessionDto {
    if (!["INCOME", "EXPENSE", "WITHDRAWAL", "ADJUSTMENT"].includes(input.type))
      throw new Error("El tipo de movimiento de caja no es válido.");
    assertMoneyMinor(input.amountMinor);
    if (input.amountMinor === 0)
      throw new Error("El movimiento debe tener un importe distinto de cero.");
    if (input.type !== "ADJUSTMENT") nonNegativeMoney(input.amountMinor);
    const protectedPermission = input.type === "WITHDRAWAL"
      ? "cash.withdraw"
      : input.type === "EXPENSE" || (input.type === "ADJUSTMENT" && input.amountMinor < 0)
        ? "cash.expense" : null;
    const reason = input.reason.trim();
    if (!reason) throw new Error("El movimiento requiere un motivo.");
    const authorizer = protectedPermission
      ? this.authorizePin(input.authorizerPin ?? "", protectedPermission)
      : null;
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "registerCashMovement",
      undefined,
      withoutAuthorizerPin(input),
      () => {
        const run = this.db.transaction(() => {
          const session = this.requireOpenCashSessionRow();
          const currentCash = this.cashSessionDto(session);
          const methodCode = input.paymentMethodCode || "CASH";
          if (methodCode === "ACCOUNT")
            throw new Error(
              "Cuenta corriente no registra un movimiento de caja manual.",
            );
          const method = requireRow(
            this.db
              .prepare(
                "SELECT * FROM payment_methods WHERE code = ? AND active = 1",
              )
              .get(methodCode) as Row | undefined,
            `El medio de pago ${methodCode} no está disponible.`,
          );
          const affectsCash = flag(method.affects_cash);
          if (
            affectsCash &&
            ((["EXPENSE", "WITHDRAWAL"].includes(input.type) &&
              input.amountMinor > currentCash.expectedAmountMinor) ||
              (input.type === "ADJUSTMENT" &&
                currentCash.expectedAmountMinor + input.amountMinor < 0))
          )
            throw new Error(
              "La caja no tiene efectivo suficiente. Registrá un ingreso o corregí el importe antes de continuar.",
            );
          this.db
            .prepare(
              `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash, payment_method_id, user_id, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              randomUUID(),
              session.id,
              input.type,
              input.amountMinor,
              affectsCash ? 1 : 0,
              method.id,
              authorizer ? String(authorizer.id) : this.actorUserId,
              reason,
              nowIso(),
            );
          this.audit({
            entityType: "CASH_SESSION",
            entityId: String(session.id),
            action: `CASH_${input.type}`,
            permission: protectedPermission ?? "cash.expense",
            reason,
            authorizerUserId: authorizer ? String(authorizer.id) : undefined,
            after: {
              amountMinor: input.amountMinor,
              paymentMethodCode: String(method.code),
              affectsCash,
            },
          });
          this.event(
            "CashSession",
            String(session.id),
            "CashMovementRecorded",
            {
              ...withoutAuthorizerPin(input),
              paymentMethodCode: String(method.code),
              affectsCash,
              reason,
            },
          );
          return this.cashSessionDto(session);
        });
        return run();
      },
    );
  }

  closeCashSession(input: CloseCashSessionInput): CashSessionDto {
    assertPermission(this.currentUser().permissions, "cash.close");
    nonNegativeMoney(input.countedAmountMinor, "efectivo contado");
    if (input.closingFloatAmountMinor != null)
      nonNegativeMoney(input.closingFloatAmountMinor, "cambio final");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "closeCashSession",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          if (
            input.closingFloatAmountMinor != null &&
            input.closingFloatAmountMinor > input.countedAmountMinor
          )
            throw new Error(
              "El cambio final no puede superar el efectivo contado.",
            );
          const session = this.requireOpenCashSessionRow();
          // The same active orders are visible in the POS bootstrap, including
          // legacy orders left open by a previous shift. Forcing an unsettled
          // delivery balance is not permission to close with open orders.
          const pending = this.db
            .prepare(
              `SELECT COALESCE(o.shift_number, o.number) AS display_number,
                t.number AS table_number, COUNT(*) OVER() AS total
              FROM orders o LEFT JOIN restaurant_tables t ON t.id = o.table_id
              WHERE o.operational_status IN (${ACTIVE_ORDER_STATES_SQL})
              ORDER BY o.number LIMIT 10`,
            )
            .all() as Row[];
          if (pending.length) {
            const examples = pending.map((order) => order.table_number == null
              ? `#${order.display_number}`
              : `mesa ${order.table_number} (#${order.display_number})`).join(", ");
            const total = Number(pending[0]!.total);
            throw new Error(
              `No se puede cerrar la caja: hay ${total} pedido(s) pendiente(s). Cerrá o cancelá todas las mesas y pedidos abiertos. Revisá ${examples}${total > pending.length ? "…" : ""}.`,
            );
          }
          if (input.force && !input.reason?.trim())
            throw new Error("El cierre forzado requiere un motivo.");
          const authorizer = input.force
            ? this.authorizePin(input.authorizerPin ?? "", "cash.close")
            : null;
          const pendingDeliveryLedger = this.db
            .prepare(
              `SELECT COUNT(*) AS count,
             COALESCE(SUM(amount_due_minor - settled_amount_minor), 0) AS balance_minor,
             COALESCE(SUM(CASE WHEN direction = 'DRIVER_OWES_BUSINESS' THEN amount_due_minor - settled_amount_minor ELSE 0 END), 0) AS driver_owes_minor,
             COALESCE(SUM(CASE WHEN direction = 'BUSINESS_OWES_DRIVER' THEN amount_due_minor - settled_amount_minor ELSE 0 END), 0) AS business_owes_minor
           FROM delivery_ledger
           WHERE status = 'PENDING' AND amount_due_minor > settled_amount_minor
             AND order_id IN (
               SELECT id FROM orders
               WHERE COALESCE(cash_session_paid_id, cash_session_created_id) = ?
             )`,
            )
            .get(session.id) as Row;
          const pendingDeliveryDetails = this.db
            .prepare(
              `SELECT dl.id,
             dl.order_id,
             COALESCE(o.shift_number, o.number) AS order_number,
             dl.driver_user_id,
             u.full_name AS driver_name,
             dl.direction,
             dl.amount_due_minor - dl.settled_amount_minor AS outstanding_minor
           FROM delivery_ledger dl
           JOIN orders o ON o.id = dl.order_id
           JOIN users u ON u.id = dl.driver_user_id
           WHERE dl.status = 'PENDING'
             AND dl.amount_due_minor > dl.settled_amount_minor
             AND COALESCE(o.cash_session_paid_id, o.cash_session_created_id) = ?
           ORDER BY dl.created_at, dl.id`,
            )
            .all(session.id) as Row[];
          if (Number(pendingDeliveryLedger.count) > 0 && !input.force) {
            throw new Error(
              `No se puede cerrar la caja: hay ${Number(pendingDeliveryLedger.count)} rendición(es) de delivery pendiente(s) del turno actual. Liquidá los saldos o usá un cierre forzado.`,
            );
          }
          const dtoBefore = this.cashSessionDto(session);
          const closingFloatAmountMinor =
            input.closingFloatAmountMinor ?? dtoBefore.openingAmountMinor;
          const reconciliation = calculateCashClosing(
            dtoBefore.expectedAmountMinor,
            input.countedAmountMinor,
            dtoBefore.openingAmountMinor,
            closingFloatAmountMinor,
          );
          const difference = reconciliation.differenceMinor;
          if (difference !== 0 && !input.reason?.trim())
            throw new Error(
              "Explicá la diferencia entre lo esperado y lo contado.",
            );
          const cashRemovedAmountMinor = reconciliation.cashRemovedAmountMinor;
          const floatDifferenceMinor = reconciliation.floatDifferenceMinor;
          const closedAt = nowIso();
          // Preserve the exact order projection before mutating the session. Legacy
          // sessions without this row intentionally remain unavailable as-of-close.
          captureShiftOrders(this.db, String(session.id), (ids) =>
            this.loadOrderDtos(this.orderRowsByIds(ids), new Map()),
          );
          // Revoke in the same transaction as closing: failed closure rolls back
          // both operations, and a future shift cannot revive these credentials.
          this.db.prepare("UPDATE waiter_sessions SET revoked_at=? WHERE cash_session_id=? AND revoked_at IS NULL").run(closedAt, session.id);
          this.waiterContacts.clear();
          this.db.prepare("DELETE FROM waiter_challenges WHERE cash_session_id=?").run(session.id);
          this.db
            .prepare(
              `UPDATE cash_sessions SET closed_at = ?, closed_by_user_id = ?, expected_amount_minor = ?,
           counted_amount_minor = ?, difference_minor = ?, closing_float_amount_minor = ?,
           cash_removed_amount_minor = ?, float_difference_minor = ?, status = 'CLOSED' WHERE id = ?`,
            )
            .run(
              closedAt,
              this.actorUserId,
              dtoBefore.expectedAmountMinor,
              input.countedAmountMinor,
              difference,
              closingFloatAmountMinor,
              cashRemovedAmountMinor,
              floatDifferenceMinor,
              session.id,
            );
          this.db
            .prepare(
              `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash, user_id, reason, created_at)
           VALUES (?, ?, 'CLOSING', ?, 0, ?, ?, ?)`,
            )
            .run(
              randomUUID(),
              session.id,
              input.countedAmountMinor,
              this.actorUserId,
              input.reason ?? null,
              closedAt,
            );
          this.audit({
            entityType: "CASH_SESSION",
            entityId: String(session.id),
            action: input.force ? "CASH_FORCE_CLOSED" : "CASH_CLOSED",
            permission: "cash.close",
            reason: input.reason,
            authorizerUserId: authorizer ? String(authorizer.id) : undefined,
            before: dtoBefore,
            after: {
              countedAmountMinor: input.countedAmountMinor,
              differenceMinor: difference,
              closingFloatAmountMinor,
              cashRemovedAmountMinor,
              floatDifferenceMinor,
              pending: 0,
              pendingOrders: [],
              pendingDeliverySettlements: Number(pendingDeliveryLedger.count),
              pendingDeliveryDetails: pendingDeliveryDetails.map((entry) => ({
                id: String(entry.id),
                orderId: String(entry.order_id),
                orderNumber: Number(entry.order_number),
                driverUserId: String(entry.driver_user_id),
                driverName: String(entry.driver_name),
                direction: String(entry.direction),
                outstandingMinor: Number(entry.outstanding_minor),
              })),
              pendingDeliveryBalanceMinor: Number(
                pendingDeliveryLedger.balance_minor,
              ),
              pendingDriverOwesMinor: Number(
                pendingDeliveryLedger.driver_owes_minor,
              ),
              pendingBusinessOwesMinor: Number(
                pendingDeliveryLedger.business_owes_minor,
              ),
            },
          });
          this.event("CashSession", String(session.id), "CashClosed", {
            differenceMinor: difference,
            closingFloatAmountMinor,
            cashRemovedAmountMinor,
            floatDifferenceMinor,
          });
          return this.cashSessionDto(
            this.db
              .prepare("SELECT * FROM cash_sessions WHERE id = ?")
              .get(session.id) as Row,
          );
        });
        return run();
      },
    );
  }

  private listCategories(): CategoryDto[] {
    return (
      this.db
        .prepare("SELECT * FROM categories ORDER BY sort_order, name")
        .all() as Row[]
    ).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      sortOrder: Number(row.sort_order),
      active: flag(row.active),
      halfAndHalfGroups: JSON.parse(String(row.half_and_half_groups_json)),
      defaultHalfAndHalfGroupId: row.default_half_and_half_group_id == null ? null : String(row.default_half_and_half_group_id),
      stockControlEnabled:
        row.stock_control_enabled == null
          ? true
          : flag(row.stock_control_enabled),
    }));
  }

  /** Called inside the seed transaction. Existing book configurations are never re-imported. */
  private initializePriceBooks(hasExistingCatalog: boolean): void {
    if (this.db.prepare("SELECT 1 FROM price_book_assignments LIMIT 1").get()) return;
    const readCatalog = this.db.prepare(`
      SELECT p.id,
        MAX(CASE WHEN pl.code='SALON' THEN pp.amount_minor END) AS SALON,
        MAX(CASE WHEN pl.code='TAKEAWAY' THEN pp.amount_minor END) AS TAKEAWAY,
        MAX(CASE WHEN pl.code='DELIVERY' THEN pp.amount_minor END) AS DELIVERY
      FROM products p LEFT JOIN product_prices pp ON pp.product_id=p.id
      LEFT JOIN price_lists pl ON pl.id=pp.price_list_id GROUP BY p.id ORDER BY p.id`);
    type ChannelRow = { id: string } & Record<PriceChannel, number | null>;
    const snapshot = readCatalog.all() as ChannelRow[];
    const plan = planLegacyChannelPrices(snapshot.map(({ id, SALON, DELIVERY, TAKEAWAY }) =>
      ({ id, prices: { SALON: SALON ?? undefined, DELIVERY: DELIVERY ?? undefined, TAKEAWAY: TAKEAWAY ?? undefined } })));
    const baseId = "price-book-base";
    const deliveryId = hasExistingCatalog ? "price-book-delivery" : baseId;
    const takeawayId = hasExistingCatalog && plan.separateTakeaway ? "price-book-takeaway" : deliveryId;
    const book = this.db.prepare("INSERT INTO price_books(id,name,adjustment_bps,is_base,sort_order) VALUES(?,?,0,?,?)");
    book.run(baseId, "Principal", 1, 0);
    if (deliveryId !== baseId) book.run(deliveryId, "Delivery", 0, 1);
    if (takeawayId !== deliveryId) book.run(takeawayId, "Retiro", 0, 2);
    const assign = this.db.prepare("INSERT INTO price_book_assignments(channel,book_id) VALUES(?,?)");
    assign.run("SALON", baseId);
    assign.run("DELIVERY", deliveryId);
    assign.run("TAKEAWAY", takeawayId);
    const base = this.db.prepare("INSERT INTO product_price_book_bases(product_id,amount_minor) VALUES(?,?)");
    const fixed = this.db.prepare("INSERT INTO product_price_book_overrides(product_id,book_id,amount_minor) VALUES(?,?,?)");
    for (const product of plan.products) {
      base.run(product.id, product.salon);
      // Two historical tariffs are independent even when today's amounts coincide.
      if (deliveryId !== baseId) fixed.run(product.id, deliveryId, product.delivery);
      if (takeawayId !== deliveryId) fixed.run(product.id, takeawayId, product.takeaway);
    }
    this.materializePriceBooks();
    if (hasExistingCatalog) {
      // Verify what the POS actually charges, not just the newly written rules.
      const actual = new Map((readCatalog.all() as ChannelRow[]).map(row => [row.id, row]));
      for (const { id, salon, delivery, takeaway } of plan.products) {
        const row = actual.get(id);
        if (!row || row.SALON !== salon || row.DELIVERY !== delivery || row.TAKEAWAY !== takeaway)
          throw new Error("No se pudieron conservar todos los precios anteriores. Se canceló la conversión de listas.");
      }
    }
  }

  /** Keep existing channel consumers in sync without touching orders or rewriting unchanged prices. */
  private materializePriceBooks(productIds?: readonly string[]): void {
    if (productIds && productIds.length === 0) return;
    const scope = productIds ? `WHERE base.product_id IN (${productIds.map(() => "?").join(",")})` : "";
    const effective = this.db.prepare(`
      SELECT base.product_id, base.amount_minor AS base_minor, list.id AS list_id,
             book.adjustment_bps, book.rounding_increment_minor, override.amount_minor AS fixed_minor
      FROM product_price_book_bases base
      CROSS JOIN price_book_assignments assignment
      JOIN price_books book ON book.id=assignment.book_id
      JOIN price_lists list ON list.code=assignment.channel
      LEFT JOIN product_price_book_overrides override
        ON override.product_id=base.product_id AND override.book_id=book.id
      ${scope}`).all(...(productIds ?? [])) as Row[];
    const write = this.db.prepare(`INSERT INTO product_prices(product_id,price_list_id,amount_minor,updated_at)
      VALUES(?,?,?,?) ON CONFLICT(product_id,price_list_id) DO UPDATE
      SET amount_minor=excluded.amount_minor, updated_at=excluded.updated_at
      WHERE product_prices.amount_minor <> excluded.amount_minor`);
    const timestamp = nowIso();
    for (const row of effective) {
      const amount = calculateBookPrice(Number(row.base_minor), Number(row.adjustment_bps),
        row.fixed_minor == null ? undefined : Number(row.fixed_minor), Number(row.rounding_increment_minor ?? 1) as PriceBookRoundingIncrementMinor);
      write.run(row.product_id, row.list_id, amount, timestamp);
    }
  }

  private validateProductPriceBook(
    productId: string,
    value: { baseMinor: number; overrides: Record<string, number> },
  ): void {
    if (!Number.isSafeInteger(value.baseMinor) || value.baseMinor < 0)
      throw new Error("El precio base no es válido.");
    const books = this.getPriceBooks().books;
    for (const [id, amount] of Object.entries(value.overrides)) {
      const book = books.find((b) => b.id === id);
      if (!book || book.isBase || !Number.isSafeInteger(amount) || amount < 0)
        throw new Error("Hay un precio propio o una lista inválida.");
    }
    for (const book of books)
      calculateBookPrice(
        value.baseMinor,
        book.adjustmentBps,
        value.overrides[book.id],
        book.roundingIncrementMinor,
      );
  }

  private validateAllPriceBookProducts(): void {
    const rows = this.db
      .prepare("SELECT product_id,amount_minor FROM product_price_book_bases")
      .all() as Row[];
    const books = this.getPriceBooks().books;
    const overrideMap = new Map<string, Record<string, number>>();
    for (const o of this.db
      .prepare(
        "SELECT product_id,book_id,amount_minor FROM product_price_book_overrides",
      )
      .all() as Row[]) {
      const id = String(o.product_id);
      const row = overrideMap.get(id) ?? {};
      row[String(o.book_id)] = Number(o.amount_minor);
      overrideMap.set(id, row);
    }
    for (const row of rows) {
      const id = String(row.product_id);
      const base = Number(row.amount_minor);
      if (!Number.isSafeInteger(base) || base < 0)
        throw new Error("El precio base no es válido.");
      const overrides = overrideMap.get(id) ?? {};
      for (const [bookId, amount] of Object.entries(overrides)) {
        const book = books.find((b) => b.id === bookId);
        if (!book || book.isBase || !Number.isSafeInteger(amount) || amount < 0)
          throw new Error("Hay un precio propio o una lista inválida.");
      }
      for (const book of books)
        calculateBookPrice(base, book.adjustmentBps, overrides[book.id], book.roundingIncrementMinor);
    }
  }

  getPriceBooks(): PriceBooksDto {
    const books = (
      this.db
        .prepare(
          "SELECT id,name,adjustment_bps,is_base,rounding_increment_minor FROM price_books ORDER BY sort_order,name",
        )
        .all() as Row[]
    ).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      adjustmentBps: Number(r.adjustment_bps),
      isBase: flag(r.is_base),
      roundingIncrementMinor: Number(r.rounding_increment_minor ?? 1) as PriceBookRoundingIncrementMinor,
    }));
    const assignments = Object.fromEntries(
      (
        this.db
          .prepare("SELECT channel,book_id FROM price_book_assignments")
          .all() as Row[]
      ).map((r) => [String(r.channel), String(r.book_id)]),
    ) as Record<PriceChannel, string>;
    return { books, assignments };
  }

  savePriceBook(input: SavePriceBookInput): PriceBooksDto {
    assertPermission(this.currentUser().permissions, "prices.bulk_update");
    if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
    if (
      !Number.isInteger(input.adjustmentBps) ||
      input.adjustmentBps < -10000 ||
      input.adjustmentBps > 100000
    )
      throw new Error(
        "El ajuste debe estar entre -10000 y 100000 puntos base.",
      );
    if (!input.name.trim())
      throw new Error("El nombre de la lista es obligatorio.");
    return this.db.transaction(() => {
      const auth = this.authorizePin(input.authorizerPin, "prices.bulk_update");
      const existing = input.id
        ? (this.db
            .prepare("SELECT * FROM price_books WHERE id=? AND is_base=0")
            .get(input.id) as Row | undefined)
        : undefined;
      if (input.id && !existing)
        throw new Error("La lista no existe o es Principal.");
      const before = existing
        ? {
            id: String(existing.id),
            name: String(existing.name),
            adjustmentBps: Number(existing.adjustment_bps),
            isBase: flag(existing.is_base),
            roundingIncrementMinor: Number(existing.rounding_increment_minor ?? 1),
          }
        : null;
      const duplicate = this.db
        .prepare(
          "SELECT id FROM price_books WHERE lower(name)=lower(?) AND id<>COALESCE(?, '')",
        )
        .get(input.name.trim(), input.id ?? "");
      if (duplicate) throw new Error("Ya existe una lista con ese nombre.");
      const id = input.id ?? randomUUID();
      const requestedRounding = input.roundingIncrementMinor;
      if (requestedRounding !== undefined && !isPriceBookRoundingIncrementMinor(requestedRounding))
        throw new Error("El redondeo de la lista no es válido.");
      const roundingIncrementMinor = requestedRounding ?? Number(existing?.rounding_increment_minor ?? 1);
      if (existing)
        this.db
          .prepare("UPDATE price_books SET name=?,adjustment_bps=?,rounding_increment_minor=? WHERE id=?")
          .run(input.name.trim(), input.adjustmentBps, roundingIncrementMinor, id);
      else
        this.db
          .prepare(
            "INSERT INTO price_books(id,name,adjustment_bps,is_base,sort_order,rounding_increment_minor) VALUES(?,?,?,0,COALESCE((SELECT MAX(sort_order)+1 FROM price_books),1),?)",
          )
          .run(id, input.name.trim(), input.adjustmentBps, roundingIncrementMinor);
      const patchValue = (input as unknown as Record<string, unknown>).productOverrides;
      if (patchValue !== undefined && (!patchValue || typeof patchValue !== "object" || Array.isArray(patchValue) || ![Object.prototype, null].includes(Object.getPrototypeOf(patchValue))))
        throw new Error("Los precios propios no son válidos.");
      const patch = (patchValue ?? {}) as Record<string, unknown>;
      const entries = Object.entries(patch);
      const overrideAudit: Record<string, { before: number | null; after: number | null }> = Object.create(null);
      if (entries.length) {
        const productExists = this.db.prepare("SELECT 1 FROM products WHERE id=?");
        const getPrevious = this.db.prepare("SELECT amount_minor FROM product_price_book_overrides WHERE product_id=? AND book_id=?");
        const updateOverride = this.db.prepare(`INSERT INTO product_price_book_overrides(product_id,book_id,amount_minor)
          VALUES(?,?,?) ON CONFLICT(product_id,book_id) DO UPDATE SET amount_minor=excluded.amount_minor`);
        const clearOverride = this.db.prepare("DELETE FROM product_price_book_overrides WHERE product_id=? AND book_id=?");
        for (const [productId, amount] of entries) {
          if (!productId || productId === "__proto__" || ["constructor", "prototype"].includes(productId) || productId.trim() !== productId || !productExists.get(productId))
            throw new Error("Hay un producto inválido en los precios propios.");
          if (amount !== null && (!Number.isSafeInteger(amount) || Number(amount) < 0))
            throw new Error("El precio propio no es válido.");
          const previous = getPrevious.get(productId, id) as Row | undefined;
          overrideAudit[productId] = { before: previous ? Number(previous.amount_minor) : null, after: amount as number | null };
          if (amount === null) clearOverride.run(productId, id);
          else updateOverride.run(productId, id, amount);
        }
      }
      this.validateAllPriceBookProducts();
      this.materializePriceBooks();
      this.audit({
        entityType: "PRICE_BOOK",
        entityId: id,
        action: existing ? "PRICE_BOOK_UPDATED" : "PRICE_BOOK_CREATED",
        permission: "prices.bulk_update",
        reason: input.reason.trim(),
        before,
        after: {
          id,
          name: input.name.trim(),
          adjustmentBps: input.adjustmentBps,
          isBase: false,
          roundingIncrementMinor,
          productOverrides: overrideAudit,
        },
        authorizerUserId: String(auth.id),
      });
      return this.getPriceBooks();
    })();
  }

  assignPriceBooks(input: AssignPriceBooksInput): PriceBooksDto {
    assertPermission(this.currentUser().permissions, "prices.bulk_update");
    if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
    return this.db.transaction(() => {
      const auth = this.authorizePin(input.authorizerPin, "prices.bulk_update");
      const before = this.getPriceBooks().assignments;
      for (const channel of ["SALON", "TAKEAWAY", "DELIVERY"] as const) {
        const book = this.db
          .prepare("SELECT id FROM price_books WHERE id=?")
          .get(input.assignments[channel]);
        if (!book) throw new Error(`La lista asignada a ${channel} no existe.`);
        this.db
          .prepare(
            "INSERT INTO price_book_assignments(channel,book_id) VALUES(?,?) ON CONFLICT(channel) DO UPDATE SET book_id=excluded.book_id",
          )
          .run(channel, input.assignments[channel]);
      }
      this.materializePriceBooks();
      this.audit({
        entityType: "PRICE_BOOK",
        entityId: "assignments",
        action: "PRICE_BOOKS_ASSIGNED",
        permission: "prices.bulk_update",
        reason: input.reason.trim(),
        before,
        after: input.assignments,
        authorizerUserId: String(auth.id),
      });
      return this.getPriceBooks();
    })();
  }

  getProductImage({ productId }: { productId: Id }): string | null {
    const row = requireRow(this.db.prepare("SELECT image_data_url FROM products WHERE id = ?").get(productId) as Row | undefined, "El producto no existe.");
    return row.image_data_url == null ? null : String(row.image_data_url);
  }

  private listProducts(ids?: string[], includeImage = false): ProductDto[] {
    // One bind works for both a single edit and a whole import/selection.
    const args = ids ? [JSON.stringify(ids)] : [];
    const where = (column: string) => ids ? `WHERE ${column} IN (SELECT value FROM json_each(?))` : "";
    const rows = this.db
      .prepare(
        `SELECT p.id,p.category_id,p.name,p.code,p.parent_product_id,p.sort_order,p.active,
           p.web_published,p.half_and_half_group_override,p.stock_minor,p.stock_target_minor,p.stock_min_minor,p.stock_critical_minor,
           p.print_in_kitchen,p.kitchen_name,
           p.combo_definition_json, p.image_data_url IS NOT NULL AS has_image,
           ${includeImage ? "p.image_data_url" : "NULL"} AS image_data_url, c.name AS category_name
         FROM products p JOIN categories c ON c.id = p.category_id ${where("p.id")}
         ORDER BY c.sort_order, p.sort_order, p.name`,
      )
      .all(...args) as Row[];
    const pricesByProduct = new Map<string, Row[]>();
    for (const price of this.db.prepare(
      `SELECT pp.product_id, pp.price_list_id, pl.code AS price_list_code, pp.amount_minor
       FROM product_prices pp JOIN price_lists pl ON pl.id = pp.price_list_id
       ${where("pp.product_id")} ORDER BY pp.product_id, pl.sort_order`,
    ).all(...args) as Row[]) {
      const productId = String(price.product_id);
      const prices = pricesByProduct.get(productId) ?? [];
      prices.push(price);
      pricesByProduct.set(productId, prices);
    }
    const bookBases = new Map(
      (
        this.db
          .prepare(
            `SELECT product_id,amount_minor FROM product_price_book_bases ${where("product_id")}`,
          )
          .all(...args) as Row[]
      ).map((r) => [String(r.product_id), Number(r.amount_minor)]),
    );
    const bookOverrides = new Map<string, Record<string, number>>();
    for (const row of this.db
      .prepare(
        `SELECT product_id,book_id,amount_minor FROM product_price_book_overrides ${where("product_id")}`,
      )
      .all(...args) as Row[]) {
      const id = String(row.product_id);
      const entries = bookOverrides.get(id) ?? {};
      entries[String(row.book_id)] = Number(row.amount_minor);
      bookOverrides.set(id, entries);
    }
    return rows.map((row) => ({
      id: String(row.id),
      categoryId: String(row.category_id),
      categoryName: String(row.category_name),
      name: String(row.name),
      code: row.code == null ? null : String(row.code),
      parentProductId:
        row.parent_product_id == null ? null : String(row.parent_product_id),
      sortOrder: Number(row.sort_order),
      active: flag(row.active),
      printInKitchen: flag(row.print_in_kitchen ?? 1),
      kitchenName: row.kitchen_name == null ? null : String(row.kitchen_name),
      webPublished: flag(row.web_published ?? 0),
      halfAndHalf: halfAndHalfAssignment(row),
      stockMinor: row.stock_minor == null ? null : Number(row.stock_minor),
      stockTargetMinor:
        row.stock_target_minor == null ? null : Number(row.stock_target_minor),
      stockMinMinor:
        row.stock_min_minor == null ? null : Number(row.stock_min_minor),
      stockCriticalMinor:
        row.stock_critical_minor == null
          ? null
          : Number(row.stock_critical_minor),
      imageDataUrl:
        row.image_data_url == null ? null : String(row.image_data_url),
      ...(!includeImage && flag(row.has_image) ? { hasImage: true } : {}),
      comboDefinition:
        row.combo_definition_json == null
          ? null
          : JSON.parse(String(row.combo_definition_json)),
      priceBook: bookBases.has(String(row.id))
        ? {
            baseMinor: bookBases.get(String(row.id))!,
            overrides: bookOverrides.get(String(row.id)) ?? {},
          }
        : undefined,
      prices: (pricesByProduct.get(String(row.id)) ?? []).map((price) => ({
        priceListId: String(price.price_list_id),
        priceListCode: String(price.price_list_code),
        amountMinor: Number(price.amount_minor),
      })),
    }));
  }

  private listPaymentMethods(): PaymentMethodDto[] {
    return (
      this.db
        .prepare("SELECT * FROM payment_methods WHERE code<>'MP_QR' ORDER BY sort_order, name")
        .all() as Row[]
    ).map((row) => ({
      id: String(row.id),
      code: String(row.code),
      name: String(row.name),
      affectsCash: flag(row.affects_cash),
      active: flag(row.active),
    }));
  }

  private listModifiers(): ModifierDto[] {
    return (
      this.db
        .prepare(
          `SELECT m.*, g.name AS group_name FROM modifiers m
      JOIN modifier_groups g ON g.id = m.group_id ORDER BY g.sort_order, m.sort_order, m.name`,
        )
        .all() as Row[]
    ).map((row) => ({
      id: String(row.id),
      groupId: String(row.group_id),
      groupName: String(row.group_name),
      name: String(row.name),
      priceMinor: Number(row.price_minor),
      active: flag(row.active),
    }));
  }

  private listUsers(): UserDto[] {
    const rows = this.db
      .prepare(
        `SELECT u.id, u.staff_number, u.full_name, u.active, r.code AS role_code, r.name AS role_name
      FROM users u JOIN roles r ON r.id = u.role_id
      WHERE u.archived = 0
      ORDER BY u.full_name`,
      )
      .all() as Row[];
    const permissions = this.db
      .prepare(effectivePermissionsSql);
    return rows.map((row) => ({
      id: String(row.id),
      staffNumber: Number(row.staff_number),
      fullName: String(row.full_name),
      roleCode: String(row.role_code) as UserDto["roleCode"],
      roleName: ROLE_LABELS[String(row.role_code)] ?? String(row.role_name),
      permissions: (permissions.all(row.id, row.id) as Row[]).map((value) =>
        String(value.permission_code),
      ),
      active: flag(row.active),
    }));
  }

  private nextAvailableStaffNumber(): number {
    const used = this.db
      .prepare(
        "SELECT staff_number FROM users WHERE staff_number > 0 ORDER BY staff_number",
      )
      .all() as Row[];
    let candidate = 1;
    for (const row of used) {
      const value = Number(row.staff_number);
      if (value === candidate) candidate += 1;
      else if (value > candidate) break;
    }
    return candidate;
  }

  private assertStaffNumberAvailable(staffNumber: number, userId?: Id) {
    const duplicate = this.db
      .prepare(
        "SELECT id FROM users WHERE staff_number = ? AND (? IS NULL OR id <> ?)",
      )
      .get(staffNumber, userId ?? null, userId ?? null) as Row | undefined;
    if (duplicate)
      throw new Error(`El número de usuario ${staffNumber} ya está ocupado.`);
  }

  queryDeliveryLedger(filters: { orderId?: Id; cashSessionId?: Id; businessDateFrom?: BusinessDate; businessDateTo?: BusinessDate; includeAllPending?: boolean; pendingOnly?: boolean } = {}): DeliveryLedgerDto[] {
    const where: string[] = [];
    const params: unknown[] = [];
    where.push("(dl.status <> 'PENDING' OR dl.amount_due_minor > dl.settled_amount_minor)");
    if (filters.pendingOnly) where.push("(dl.status = 'PENDING' AND dl.amount_due_minor > dl.settled_amount_minor)");
    if (filters.orderId) { where.push("dl.order_id = ?"); params.push(filters.orderId); }
    if (filters.cashSessionId && filters.includeAllPending) {
      // Enumerate this shift and outstanding balances via indexes. An OR
      // across the joined tables would scan the entire settled history.
      where.push(`dl.order_id IN (
        SELECT id FROM orders WHERE type = 'DELIVERY' AND COALESCE(cash_session_paid_id, cash_session_created_id) = ?
        UNION SELECT order_id FROM delivery_ledger WHERE status = 'PENDING' AND amount_due_minor > settled_amount_minor)`);
      params.push(filters.cashSessionId);
    } else if (filters.cashSessionId) { where.push("COALESCE(o.cash_session_paid_id, o.cash_session_created_id) = ?"); params.push(filters.cashSessionId); }
    if (filters.businessDateFrom) { where.push("cs.business_date >= ?"); params.push(filters.businessDateFrom); }
    if (filters.businessDateTo) { where.push("cs.business_date <= ?"); params.push(filters.businessDateTo); }
    const rows = this.db.prepare(
      `SELECT dl.*, o.delivery_fee_belongs_to_driver, COALESCE(o.shift_number, o.number) AS order_number,
              COALESCE(o.cash_session_paid_id, o.cash_session_created_id) AS cash_session_id,
              cs.business_date, u.full_name AS driver_name
       FROM delivery_ledger dl JOIN orders o ON o.id = dl.order_id
       JOIN cash_sessions cs ON cs.id = COALESCE(o.cash_session_paid_id, o.cash_session_created_id)
       JOIN users u ON u.id = dl.driver_user_id
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY dl.created_at DESC, dl.id DESC`,
    ).all(...params) as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      orderNumber: Number(row.order_number),
      cashSessionId: String(row.cash_session_id),
      businessDate: String(row.business_date),
      driverUserId: String(row.driver_user_id),
      driverName: String(row.driver_name),
      restaurantAmountMinor: Number(row.restaurant_amount_minor),
      deliveryFeeMinor: Number(row.delivery_fee_minor),
      deliveryFeeBelongsToDriver: flag(row.delivery_fee_belongs_to_driver),
      direction: String(row.direction) as DeliveryLedgerDto["direction"],
      amountDueMinor: Number(row.amount_due_minor),
      settledAmountMinor: Number(row.settled_amount_minor),
      status: String(row.status) as DeliveryLedgerDto["status"],
      createdAt: String(row.created_at),
      settledAt: row.settled_at == null ? null : String(row.settled_at),
    }));
  }

  private listDeliveryLedger(): DeliveryLedgerDto[] { return this.queryDeliveryLedger(); }

  queryDriverDeliveryActivity(filters: { cashSessionId?: Id; driverUserIds?: Id[]; businessDateFrom?: BusinessDate; businessDateTo?: BusinessDate } = {}): DriverDeliveryActivityDto[] {
    if (filters.driverUserIds && filters.driverUserIds.length === 0) return [];
    const where = ["o.type = 'DELIVERY'", "o.operational_status = 'DELIVERED'", "o.driver_user_id IS NOT NULL"];
    const params: unknown[] = [];
    if (filters.cashSessionId) { where.push("COALESCE(o.cash_session_paid_id, o.cash_session_created_id) = ?"); params.push(filters.cashSessionId); }
    if (filters.driverUserIds) { where.push(`o.driver_user_id IN (${filters.driverUserIds.map(() => "?").join(",")})`); params.push(...filters.driverUserIds); }
    if (filters.businessDateFrom) { where.push("cs.business_date >= ?"); params.push(filters.businessDateFrom); }
    if (filters.businessDateTo) { where.push("cs.business_date <= ?"); params.push(filters.businessDateTo); }
    const rows = this.db.prepare(
      `SELECT o.driver_user_id,
                  COALESCE(o.cash_session_paid_id, o.cash_session_created_id) AS cash_session_id,
                  cs.business_date, COUNT(*) AS delivery_count,
                  COALESCE(SUM(COALESCE(o.driver_remuneration_minor, CASE WHEN COALESCE(o.delivery_fee_belongs_to_driver, 1) = 1
                    THEN o.delivery_fee_minor ELSE 0 END)), 0) AS earnings_minor,
                  MAX(o.updated_at) AS last_delivery_at
           FROM orders o
           JOIN cash_sessions cs ON cs.id = COALESCE(o.cash_session_paid_id, o.cash_session_created_id)
           WHERE ${where.join(" AND ")}
           GROUP BY o.driver_user_id, cash_session_id, cs.business_date
           ORDER BY last_delivery_at DESC, o.driver_user_id ASC, cash_session_id ASC`,
    ).all(...params) as Row[];
    return rows.map((row) => ({
      driverUserId: String(row.driver_user_id),
      cashSessionId: String(row.cash_session_id),
      businessDate: String(row.business_date),
      deliveryCount: Number(row.delivery_count),
      earningsMinor: Number(row.earnings_minor),
      lastDeliveryAt: String(row.last_delivery_at),
    }));
  }

  private listDriverDeliveryActivity(): DriverDeliveryActivityDto[] { return this.queryDriverDeliveryActivity(); }

  private listPrintJobs(orderId?: Id): PrintJobDto[] {
    const rows = (
      orderId === undefined
        ? this.db
            .prepare(
              `SELECT pj.id, pj.order_id, pj.payment_id, pj.kind, pj.status, pj.printer_name, pj.copies,
                      pj.attempts, pj.last_error, pj.created_at, pj.printed_at,
                      COALESCE(o.shift_number, o.number) AS order_number
               FROM (
                 SELECT id, order_id, payment_id, kind, status, printer_name, copies, attempts, last_error, created_at, printed_at
                 FROM print_jobs
                 WHERE status IN ('QUEUED', 'RECOVERING', 'FAILED')
                 UNION ALL
                 SELECT * FROM (
                   SELECT id, order_id, payment_id, kind, status, printer_name, copies, attempts, last_error, created_at, printed_at
                   FROM print_jobs
                   WHERE status = 'PRINTED'
                   ORDER BY created_at DESC, id DESC
                   LIMIT 100
                 )
               ) pj
               JOIN orders o ON o.id = pj.order_id
               ORDER BY pj.created_at DESC, pj.id DESC`,
            )
            .all()
        : this.db
            .prepare(
              `WITH recent_printed AS (
                 SELECT id FROM print_jobs
                 WHERE status = 'PRINTED'
                 ORDER BY created_at DESC, id DESC LIMIT 100
               )
               SELECT pj.id, pj.order_id, pj.payment_id, pj.kind, pj.status, pj.printer_name, pj.copies,
                      pj.attempts, pj.last_error, pj.created_at, pj.printed_at,
                      COALESCE(o.shift_number, o.number) AS order_number FROM print_jobs pj
               JOIN orders o ON o.id = pj.order_id
               WHERE pj.order_id = ? AND
                 (pj.status IN ('QUEUED', 'RECOVERING', 'FAILED') OR pj.id IN (SELECT id FROM recent_printed))
               ORDER BY pj.created_at DESC, pj.id DESC`,
            )
            .all(orderId)
    ) as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      orderId: String(row.order_id),
      orderNumber: Number(row.order_number),
      ...(row.payment_id ? { paymentId: String(row.payment_id) } : {}),
      kind: String(row.kind) as PrintJobDto["kind"],
      status: String(row.status) as PrintJobDto["status"],
      printerName: row.printer_name == null ? null : String(row.printer_name),
      copies: Number(row.copies),
      attempts: Number(row.attempts),
      lastError: row.last_error == null ? null : String(row.last_error),
      createdAt: String(row.created_at),
      printedAt: row.printed_at == null ? null : String(row.printed_at),
    }));
  }

  // Resolve identity before permissions. Older databases may contain the same
  // PIN on two active people, even if only one of them holds this permission.
  private confirmedPinHolder(pin: string): Row | undefined {
    if (typeof pin !== "string" || !/^\d{4,8}$/.test(pin)) return undefined;
    const users = this.db.prepare(
      "SELECT u.*, r.code AS role_code FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1 AND r.code <> 'DELIVERY_DRIVER' AND u.pin_hash LIKE '$2%'",
    ).all() as Row[];
    const soleSigner = this.preparedUserPins?.soleSigner;
    const matches = users.filter(user => (!soleSigner || user.id === soleSigner) && this.compareUserPin(pin, String(user.pin_hash)));
    if (matches.length > 1) throw new Error("PIN ambiguo: asigná un PIN único a cada usuario autorizante.");
    return matches[0] && !flag(matches[0].must_change_pin) ? matches[0] : undefined;
  }

  private authorizePin(pin: string, permission: string | readonly string[]) {
    const user = this.confirmedPinHolder(pin);
    const permissions = typeof permission === "string" ? [permission] : permission;
    if (user && this.db.prepare(
      `SELECT 1 FROM role_permissions WHERE role_id=? AND permission_code IN (${permissions.map(() => "?").join(",")}) LIMIT 1`,
    ).get(user.role_id, ...permissions)) return user;
    throw new Error("PIN incorrecto o usuario sin permiso.");
  }

  /** Not based on the 100 recent jobs in bootstrap: an older bill can still
   * be outstanding. Read by active order, so a table move follows the bill. */
  private tableCollections(orderIds: unknown[], loaded: OrderDto[] = []) {
    const result = new Map<string, TableCollectionDto>();
    const ids = orderIds.filter((id): id is string => typeof id === "string");
    if (!ids.length) return result;
    const rows = this.db.prepare(`
      SELECT o.id, o.total_minor, o.paid_minor, o.payment_status, j.printed_at, j.bill_content_hash
      FROM orders o LEFT JOIN print_jobs j ON j.rowid = (
        SELECT p.rowid FROM print_jobs p
        WHERE p.order_id=o.id AND p.kind='CUSTOMER_BILL' AND p.payment_id IS NULL AND p.status='PRINTED'
        ORDER BY p.printed_at DESC, p.rowid DESC LIMIT 1
      )
      WHERE o.id IN (SELECT value FROM json_each(?))
        AND (o.payment_status='PAID' OR j.printed_at IS NOT NULL OR o.paid_minor>0)
    `).all(JSON.stringify(ids)) as Row[];
    if (!rows.length) return result;
    const known = new Map(loaded.map(order => [order.id, order]));
    // Only fetch unprovided orders with a comparable bill, in batches.
    const missing = rows.filter(row => (row.bill_content_hash || Number(row.paid_minor) > 0) && row.payment_status !== "PAID" && !known.has(String(row.id)));
    if (missing.length) {
      const orders = this.loadOrderDtos(this.orderRowsByIds(missing.map(row => String(row.id))));
      for (const order of orders) known.set(order.id, order);
    }
    for (const row of rows) {
      const id = String(row.id);
      const order = known.get(id);
      const collection = tableCollection({
        totalMinor: Number(row.total_minor), paidMinor: Number(row.paid_minor),
        paymentStatus: row.payment_status as OrderDto["paymentStatus"],
      }, row.printed_at == null ? null : String(row.printed_at),
      Boolean(row.bill_content_hash && order && row.bill_content_hash !== billHash(order)), Boolean(order && hasActiveTableSplit(order)));
      if (collection) result.set(id, collection);
    }
    return result;
  }

  private listTables(tableId?: Id, loaded?: OrderDto[]): RestaurantTableDto[] {
    const rows = this.db
      .prepare(
        `SELECT t.*, o.id AS current_order_id, o.total_minor AS current_total_minor,
          o.created_at AS order_opened_at, u.full_name AS waiter_name
         FROM restaurant_tables t
         LEFT JOIN orders o ON o.table_id = t.id AND o.operational_status NOT IN ('DELIVERED','CANCELLED')
         LEFT JOIN users u ON u.id = o.waiter_user_id
         ${tableId === undefined ? "" : "WHERE t.id = ?"} ORDER BY t.number`,
      )
      .all(...(tableId === undefined ? [] : [tableId])) as Row[];
    const collections = this.tableCollections(rows.map(row => row.current_order_id), loaded);
    return rows.map((row) => ({
      id: String(row.id),
      number: Number(row.number),
      name: row.name == null ? null : String(row.name),
      active: flag(row.active),
      sortOrder: Number(row.sort_order),
      sectorId: String(row.sector_id ?? "sector-main"),
      layoutX: Number(
        row.layout_x ?? 5 + ((Number(row.number) - 1) % 10) * 9.2,
      ),
      layoutY: Number(
        row.layout_y ??
          5 + (Math.floor((Number(row.number) - 1) / 10) % 10) * 9.2,
      ),
      layoutWidth: Number(row.layout_width ?? 7),
      layoutHeight: Number(row.layout_height ?? 7),
      shape: ["ROUND", "SQUARE", "RECTANGLE"].includes(String(row.shape))
        ? (String(row.shape) as RestaurantTableDto["shape"])
        : "SQUARE",
      currentOrderId:
        row.current_order_id == null ? null : String(row.current_order_id),
      currentTotalMinor: Number(row.current_total_minor ?? 0),
      collection: collections.get(String(row.current_order_id)),
      waiterName: row.waiter_name == null ? null : String(row.waiter_name),
      openedAt:
        row.order_opened_at == null ? null : String(row.order_opened_at),
    }));
  }

  private listTableSectors(): TableSectorDto[] {
    return (
      this.db
        .prepare(
          "SELECT id, name, sort_order FROM table_sectors ORDER BY sort_order, name",
        )
        .all() as Row[]
    ).map((row) => ({
      id: String(row.id),
      name: String(row.name),
      sortOrder: Number(row.sort_order),
    }));
  }

  private listFloorPlanShapes(): FloorPlanShapeDto[] {
    return (
      this.db
        .prepare(
          `SELECT id, sector_id, kind, label, color, layout_x, layout_y,
                  layout_width, layout_height, sort_order, points_json,
                  stroke_color, stroke_width, fill_opacity
           FROM floor_plan_shapes
           ORDER BY sort_order, created_at, id`,
        )
        .all() as Row[]
    ).map((row) => ({
      id: String(row.id),
      sectorId: String(row.sector_id),
      kind: String(row.kind) as FloorPlanShapeDto["kind"],
      label: row.label == null ? null : String(row.label),
      color: String(row.color),
      points: parseShapePoints(row.points_json),
      strokeColor: String(row.stroke_color ?? row.color),
      strokeWidth: Number(row.stroke_width ?? 2),
      fillOpacity: Number(row.fill_opacity ?? 0),
      layoutX: Number(row.layout_x),
      layoutY: Number(row.layout_y),
      layoutWidth: Number(row.layout_width),
      layoutHeight: Number(row.layout_height),
      sortOrder: Number(row.sort_order),
    }));
  }

  private listBootstrapOrders(cashSessionId: string): OrderDto[] {
    return this.loadOrderDtos(this.db.prepare(
      this.orderRowsSql(`o.id IN (
        SELECT id FROM orders WHERE cash_session_created_id = ?
        UNION SELECT id FROM orders WHERE cash_session_paid_id = ?
        UNION SELECT id FROM orders WHERE operational_status IN (${ACTIVE_ORDER_STATES_SQL})
      )`) +
      " ORDER BY o.created_at DESC",
    ).all(cashSessionId, cashSessionId) as Row[]);
  }

  private orderRowsByIds(ids: string[]): Row[] {
    const rows: Row[] = [];
    for (let offset = 0; offset < ids.length; offset += 400) {
      const chunk = ids.slice(offset, offset + 400);
      const placeholders = chunk.map(() => "?").join(",");
      rows.push(...this.db
        .prepare(this.orderRowsSql(`o.id IN (${placeholders})`))
        .all(...chunk) as Row[]);
    }
    return rows;
  }

  private orderRowsSql(where: string): string {
    return `SELECT o.*, t.number AS table_number, waiter.full_name AS waiter_name, driver.full_name AS driver_name,
                   pm.name AS change_method_name,
                   intake.owner AS intake_owner, intake.owner_name AS intake_name, intake.session_hash AS intake_session,
                   intake.channel AS intake_channel, intake.state AS intake_state,
                   intake.revision AS intake_revision, intake.updated_at AS intake_updated
            FROM orders o
            LEFT JOIN order_intakes intake ON intake.order_id=o.id
            LEFT JOIN restaurant_tables t ON t.id = o.table_id
            LEFT JOIN users waiter ON waiter.id = o.waiter_user_id
            LEFT JOIN users driver ON driver.id = o.driver_user_id
            LEFT JOIN payment_methods pm ON pm.code = o.change_method_code
            WHERE ${where}`;
  }

  setDiningGuests(input: SetDiningGuestsInput): OrderDto {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*")) assertPermission(permissions,"orders.edit");
    if (input.guests !== null && (!Number.isSafeInteger(input.guests) || input.guests < 1 || input.guests > 999))
      throw new Error("La cantidad de comensales debe ser un entero entre 1 y 999.");
    return this.db.transaction(() => {
      const row = requireRow(this.db.prepare("SELECT * FROM orders WHERE id=?").get(input.orderId) as Row | undefined,"No se encontró el pedido.");
      if (row.type !== "DINE_IN") throw new Error("Sólo los pedidos de salón admiten comensales.");
      if (["DELIVERED","CANCELLED"].includes(String(row.operational_status))) throw new Error("No se pueden cambiar los comensales de un pedido finalizado.");
      this.db.prepare("UPDATE orders SET dining_guests=?,version=version+1,updated_at=? WHERE id=?").run(input.guests,nowIso(),input.orderId);
      const serviceId = (row.dining_service_id == null ? null : String(row.dining_service_id));
      if (serviceId) this.db.prepare("UPDATE dining_services SET guests=? WHERE group_id=(SELECT group_id FROM dining_services WHERE id=?)").run(input.guests,serviceId);
      return this.getOrder(input.orderId);
    })();
  }

  getOrder(id: string): OrderDto {
    const row = requireRow(
      this.db.prepare(this.orderRowsSql("o.id = ?")).get(id) as Row | undefined,
      "El pedido no existe.",
    );
    return this.loadOrderDtos([row])[0]!;
  }

  getDeliveryProjection(input: { orderId: Id; previousDriverId?: Id | null; includeFinancials?: boolean }): DeliveryProjectionDto {
    return this.db.transaction(() => {
      const order = this.getOrder(input.orderId);
      const cashSessionId = order.cashSessionPaidId ?? order.cashSessionCreatedId;
      const driverIds = [...new Set([input.previousDriverId, order.driverUserId].filter((id): id is Id => Boolean(id)))];
      const session = this.getOpenCashSessionRow();
      const projection: DeliveryProjectionDto = {
        order,
        cashSessionId,
        openCashSessionId: session ? String(session.id) : null,
        deliveryLedger: order.type === "DELIVERY" ? this.queryDeliveryLedger({ orderId: order.id }) : [],
        driverDeliveryActivity: order.type === "DELIVERY" && cashSessionId && driverIds.length
          ? this.queryDriverDeliveryActivity({ cashSessionId, driverUserIds: driverIds })
          : [],
      };
      if (input.includeFinancials && this.currentUser().permissions.includes("reports.view")) {
        if (session) {
          const cashSession = this.cashSessionDto(session);
          projection.financials = {
            cashSession,
            dashboard: this.getDashboard(String(session.business_date)),
          };
        }
      }
      return projection;
    })();
  }

  getOrderPrintState(input: { orderId: Id; includeConfirmation?: boolean }): OrderPrintStateDto {
    // Keep this read coherent with confirm/print mutations and deliberately avoid bootstrap-sized lists.
    return this.db.transaction(() => {
      const order = this.getOrder(input.orderId);
      const cash = this.getOpenCashSessionRow();
      const result: OrderPrintStateDto = { order, cashSessionId: cash ? String(cash.id) : null, printJobs: this.listPrintJobs(order.id) };
      const table = order.tableId ? this.listTables(order.tableId, [order])[0] ?? null : null;
      if (!input.includeConfirmation && table?.collection) result.table = table;
      if (!input.includeConfirmation) return result;
      const ids = new Set<Id>();
      for (const item of order.items) {
        if (item.comboComponents?.length) for (const c of item.comboComponents) ids.add(c.productId);
        else if (item.productId) ids.add(item.productId);
        else for (const h of item.halves) ids.add(h.productId);
      }
      const stocks = (this.db.prepare("SELECT id, stock_minor FROM products WHERE id IN (SELECT value FROM json_each(?))")
        .all(JSON.stringify([...ids])) as Row[]).map(row => ({ productId: String(row.id), stockMinor: row.stock_minor == null ? null : Number(row.stock_minor) }));
      result.confirmation = { stocks, table,
        dashboard: this.getDashboard(cash ? String(cash.business_date) : undefined) };
      return result;
    })();
  }


  /** Read-only, call-local batches also work inside mutation transactions.
   * Bound IDs (not item count) keep SQLite below even its legacy 999-variable limit.
   */
  private loadOrderDtos(rows: Row[], categoryByItem?: Map<string, string>): OrderDto[] {
    const itemsByOrder = new Map<string, Row[]>();
    const halvesByItem = new Map<string, Row[]>();
    const modifiersByItem = new Map<string, Row[]>();
    const paymentsByOrder = new Map<string, Row[]>();
    const kitchenByOrder = new Map<string, Row>();
    const group = (target: Map<string, Row[]>, values: Row[], key: string) => {
      for (const value of values) {
        const id = String(value[key]);
        const existing = target.get(id);
        if (existing) existing.push(value);
        else target.set(id, [value]);
      }
    };
    for (let offset = 0; offset < rows.length; offset += 400) {
      const ids = rows.slice(offset, offset + 400).map((row) => String(row.id));
      const placeholders = ids.map(() => "?").join(",");
      const items = this.db.prepare(
        `SELECT * FROM order_items WHERE order_id IN (${placeholders}) ORDER BY sort_order, created_at`,
      ).all(...ids) as Row[];
      group(itemsByOrder, items, "order_id");
      if (categoryByItem) for (const item of items)
        categoryByItem.set(String(item.id), String(item.category_name_snapshot ?? "Sin categoría"));
      group(halvesByItem, this.db.prepare(
        `SELECT h.* FROM order_item_halves h JOIN order_items i ON i.id = h.order_item_id
         WHERE i.order_id IN (${placeholders}) ORDER BY h.position`,
      ).all(...ids) as Row[], "order_item_id");
      group(modifiersByItem, this.db.prepare(
        `SELECT m.* FROM order_item_modifiers m JOIN order_items i ON i.id = m.order_item_id
         WHERE i.order_id IN (${placeholders}) ORDER BY m.rowid`,
      ).all(...ids) as Row[], "order_item_id");
      group(paymentsByOrder, this.db.prepare(
        `SELECT p.*, pm.code AS method_code, pm.name AS method_name,
           COALESCE((SELECT SUM(pr.amount_minor) FROM payment_refunds pr WHERE pr.payment_id = p.id), 0) AS refunded_minor
         FROM payments p JOIN payment_methods pm ON pm.id = p.payment_method_id
         WHERE p.order_id IN (${placeholders}) AND p.voided_at IS NULL ORDER BY p.created_at`,
      ).all(...ids) as Row[], "order_id");
      for (const job of this.db.prepare(
        `SELECT order_id, kitchen_snapshot_json FROM print_jobs WHERE rowid IN (
           SELECT MAX(rowid) FROM print_jobs WHERE order_id IN (${placeholders})
           AND kind = 'KITCHEN_ORDER' AND status = 'PRINTED' GROUP BY order_id
         )`,
      ).all(...ids) as Row[]) kitchenByOrder.set(String(job.order_id), job);
    }
    return rows.map((row) => {
      const itemRows = itemsByOrder.get(String(row.id)) ?? [];
      const items = itemRows.map((item) => {
        const halves = (halvesByItem.get(String(item.id)) ?? []).map((half) => ({
          productId: String(half.product_id),
          nameSnapshot: String(half.product_name_snapshot),
          priceMinorSnapshot: Number(half.price_minor_snapshot),
          position: String(half.position) as "FIRST" | "SECOND",
        }));
        const modifiers = (modifiersByItem.get(String(item.id)) ?? []).map(
          (modifier) => ({
            id: String(modifier.id),
            modifierId: String(modifier.modifier_id),
            nameSnapshot: String(modifier.name_snapshot),
            unitPriceMinorSnapshot: Number(modifier.unit_price_minor_snapshot),
            scope: String(modifier.scope) as never,
          }),
        );
        const comboComponents = item.combo_components_json == null ? undefined : JSON.parse(String(item.combo_components_json));
        const lineTotalMinor = calculateLineTotal({
          unitPriceMinor: Number(item.unit_price_minor_snapshot),
          quantity: Number(item.quantity),
          discountMinor: Number(item.discount_minor_snapshot),
          modifierChargesMinor: modifiers.map(
            (modifier) => modifier.unitPriceMinorSnapshot,
          ),
        });
        return {
          id: String(item.id),
          productId: item.product_id == null ? null : String(item.product_id),
          productNameSnapshot: String(item.product_name_snapshot),
          ...(item.kitchen_options_json == null ? {} : { kitchenOptions: JSON.parse(String(item.kitchen_options_json)) }),
          quantity: Number(item.quantity),
          unitPriceMinorSnapshot: Number(item.unit_price_minor_snapshot),
          discountMinorSnapshot: Number(item.discount_minor_snapshot),
          notes: item.notes == null ? null : String(item.notes),
          halves,
          modifiers,
          ...(comboComponents ? { comboComponents } : {}),
          ...(item.half_and_half_group_name_snapshot == null ? {} : { halfAndHalfGroupNameSnapshot: String(item.half_and_half_group_name_snapshot) }),
          lineTotalMinor,
        };
      });
      const payments = (paymentsByOrder.get(String(row.id)) ?? []).map((payment) => {
        const amountMinor = Number(payment.amount_minor);
        const refundedMinor = Number(payment.refunded_minor);
        const refundableMinor = Math.max(0, amountMinor - Number(payment.change_given_minor) - refundedMinor);
        return {
          id: String(payment.id),
          methodCode: String(payment.method_code),
          methodName: String(payment.method_name),
          ...(payment.operator_name_snapshot ? { operatorName: String(payment.operator_name_snapshot) } : {}),
          ...(payment.table_split_json ? { split: JSON.parse(String(payment.table_split_json)) as import("@gastronomy/contracts").TableSplitReceipt } : {}),
          amountMinor,
          receivedMinor:
            payment.received_minor == null
              ? null
              : Number(payment.received_minor),
          reference: payment.reference == null ? null : String(payment.reference),
          createdAt: String(payment.created_at),
          refundedMinor,
          // This field drives LOCAL refund actions. A QR refund would also
          // require a confirmed operation at the provider.
          refundableMinor: payment.method_code === "MP_QR" ? 0 : refundableMinor,
          status:
            refundableMinor === 0
              ? ("REFUNDED" as const)
              : refundedMinor > 0
                ? ("PARTIALLY_REFUNDED" as const)
                : ("ACTIVE" as const),
        };
      });
      const kitchenBaseline = kitchenByOrder.get(String(row.id));
      const snapshot = kitchenBaseline?.kitchen_snapshot_json == null
        ? null : JSON.parse(String(kitchenBaseline.kitchen_snapshot_json)) as KitchenSnapshot;
      const kitchenPrintedQuantities = kitchenBaseline ? snapshot?.quantities ?? null : {};
      const notes = row.notes == null ? null : String(row.notes);
      const kitchenChanges = kitchenBaseline
        ? getKitchenChanges({ items, notes }, snapshot && readKitchenBaseline(snapshot))
        : undefined;
      return {
        id: String(row.id),
        number: Number(row.shift_number ?? row.number),
        type: String(row.type) as OrderDto["type"],
        ...(row.intake_owner ? { intake: readIntake(row) } : {}),
        operationalStatus: String(
          row.operational_status,
        ) as OrderDto["operationalStatus"],
        paymentStatus: String(row.payment_status) as OrderDto["paymentStatus"],
        lifecycleStatus: String(
          row.lifecycle_status ?? "CONFIRMED",
        ) as OrderDto["lifecycleStatus"],
        cashSessionCreatedId: String(row.cash_session_created_id),
        ...(row.reopened_in_cash_session_id == null ? {} : {
          reopenedInCashSessionId: String(row.reopened_in_cash_session_id),
        }),
        cashSessionPaidId:
          row.cash_session_paid_id == null
            ? null
            : String(row.cash_session_paid_id),
        tableId: row.table_id == null ? null : String(row.table_id),
        tableNumber: row.table_number == null ? null : Number(row.table_number),
        diningGuests: row.dining_guests == null ? null : Number(row.dining_guests),
        customerId: row.customer_id == null ? null : String(row.customer_id),
        customerNameSnapshot:
          row.customer_name_snapshot == null
            ? null
            : String(row.customer_name_snapshot),
        customerPhoneSnapshot:
          row.customer_phone_snapshot == null
            ? null
            : String(row.customer_phone_snapshot),
        deliveryAddressSnapshot:
          row.delivery_address_snapshot == null
            ? null
            : String(row.delivery_address_snapshot),
        deliveryAddressNotesSnapshot:
          row.delivery_address_notes_snapshot == null
            ? null
            : String(row.delivery_address_notes_snapshot),
        deliveryFeeMinor: Number(row.delivery_fee_minor),
        driverRemunerationMinor: row.driver_remuneration_minor == null ? null : Number(row.driver_remuneration_minor),
        ...(row.delivery_fee_belongs_to_driver == null
          ? {}
          : {
              deliveryFeeBelongsToDriver: flag(
                row.delivery_fee_belongs_to_driver,
              ),
            }),
        promisedAt: row.promised_at == null ? null : String(row.promised_at),
        scheduled: flag(row.scheduled),
        waiterUserId:
          row.waiter_user_id == null ? null : String(row.waiter_user_id),
        waiterName: row.waiter_name == null ? null : String(row.waiter_name),
        driverUserId:
          row.driver_user_id == null ? null : String(row.driver_user_id),
        driverName: row.driver_name == null ? null : String(row.driver_name),
        collectedByDriver: flag(row.collected_by_driver),
        notes,
        subtotalMinor: Number(row.subtotal_minor),
        discountMinor: Number(row.discount_minor),
        depositMinor: Number(row.deposit_minor ?? 0),
        depositNotes:
          row.deposit_notes == null ? null : String(row.deposit_notes),
        totalMinor: Number(row.total_minor),
        paidMinor: Number(row.paid_minor),
        changeAmountMinor:
          row.change_amount_minor == null
            ? null
            : Number(row.change_amount_minor),
        changeMethodCode:
          row.change_method_code == null ? null : String(row.change_method_code),
        changeMethodName:
          row.change_method_name == null ? null : String(row.change_method_name),
        printedAt: row.printed_at == null ? null : String(row.printed_at),
        printCount: Number(row.print_count),
        printAttemptCount: Number(row.print_attempt_count ?? 0),
        kitchenPrintedQuantities,
        ...(kitchenBaseline ? { kitchenChanges } : {}),
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
        servicePendingSince:
          row.service_pending_since == null ? null : String(row.service_pending_since),
        servedAt: row.served_at == null ? null : String(row.served_at),
        serviceRevision: Number(row.service_revision ?? 0),
        version: Number(row.version),
        items,
        payments,
      };
    });
  }

  markOrderServed(input: MarkOrderServedInput): OrderDto {
    assertPermission(this.currentUser().permissions, "orders.edit");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "markOrderServed",
      undefined,
      input,
      () => {
        const order = requireRow(
          this.db.prepare("SELECT * FROM orders WHERE id = ?").get(input.orderId) as Row | undefined,
          "El pedido no existe.",
        );
        if (!Number.isSafeInteger(input.expectedServiceRevision) || input.expectedServiceRevision < 0)
          throw new Error("La revisión de servicio no es válida.");
        const revision = Number(order.service_revision ?? 0);
        if (revision !== input.expectedServiceRevision)
          throw new Error("El pedido cambió desde que se cargó. Actualizá la lista de salón.");
        if (String(order.type) !== "DINE_IN" || String(order.lifecycle_status) !== "CONFIRMED" ||
            ["DELIVERED", "CANCELLED"].includes(String(order.operational_status)) ||
            Number((this.db.prepare("SELECT COUNT(*) AS count FROM order_items WHERE order_id = ?").get(input.orderId) as Row).count) === 0)
          throw new Error("Sólo se puede marcar servido un pedido de salón activo con productos.");
        if (order.served_at != null && order.service_pending_since == null)
          return this.getOrder(input.orderId);
        const before = {
          servicePendingSince: order.service_pending_since == null ? null : String(order.service_pending_since),
          servedAt: order.served_at == null ? null : String(order.served_at),
          serviceRevision: revision,
        };
        const servedAt = nowIso();
        const result = this.db.prepare(
          `UPDATE orders SET service_pending_since = NULL, served_at = ?, service_revision = service_revision + 1
           WHERE id = ? AND service_revision = ? AND service_pending_since IS NOT NULL`,
        ).run(servedAt, input.orderId, revision);
        if (result.changes !== 1)
          throw new Error("El estado de servicio cambió. Actualizá la lista de salón.");
        const updated = this.getOrder(input.orderId);
        this.audit({ entityType: "ORDER", entityId: input.orderId, action: "ORDER_SERVED", permission: "orders.edit", before, after: {
          servicePendingSince: updated.servicePendingSince, servedAt: updated.servedAt, serviceRevision: updated.serviceRevision,
        } });
        this.event("Order", input.orderId, "OrderServed", {
          serviceRevision: updated.serviceRevision,
          servedAt: updated.servedAt,
        });
        return updated;
      },
    );
  }

  private priceListCodeForOrder(type: OrderDto["type"]) {
    return type === "DINE_IN" ? "SALON" : type;
  }

  private ensureDeliveryLedger(order: OrderDto) {
    if (
      order.type !== "DELIVERY" ||
      order.paymentStatus !== "PAID" ||
      !order.driverUserId ||
      !this.getSettings().deliverySettlementEnabled
    )
      return;
    const restaurantAmount = Math.max(
      0,
      order.totalMinor - order.deliveryFeeMinor,
    );
    const feeBelongsToDriver = order.deliveryFeeBelongsToDriver ?? true;
    const pay = driverRemuneration(order.deliveryFeeMinor, feeBelongsToDriver, order.driverRemunerationMinor);
    const balance = (order.collectedByDriver ? order.totalMinor : 0) - pay;
    const direction = balance > 0 ? "DRIVER_OWES_BUSINESS" : "BUSINESS_OWES_DRIVER";
    const amountDue = Math.abs(balance);
    if (amountDue <= 0) return;
    this.db
      .prepare(
        `INSERT OR IGNORE INTO delivery_ledger(id, order_id, driver_user_id, restaurant_amount_minor, delivery_fee_minor, direction, amount_due_minor, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        order.id,
        order.driverUserId,
        restaurantAmount,
        order.deliveryFeeMinor,
        direction,
        amountDue,
        nowIso(),
      );
  }

  private recalculateOrder(orderId: string) {
    const itemRows = this.db
      .prepare("SELECT * FROM order_items WHERE order_id = ?")
      .all(orderId) as Row[];
    const modifierStatement = this.db.prepare(
      "SELECT unit_price_minor_snapshot FROM order_item_modifiers WHERE order_item_id = ?",
    );
    const subtotal = itemRows.reduce((total, item) => {
      const modifierCharges = (modifierStatement.all(item.id) as Row[]).map(
        (row) => Number(row.unit_price_minor_snapshot),
      );
      return (
        total +
        calculateLineTotal({
          unitPriceMinor: Number(item.unit_price_minor_snapshot),
          quantity: Number(item.quantity),
          discountMinor: Number(item.discount_minor_snapshot),
          modifierChargesMinor: modifierCharges,
        })
      );
    }, 0);
    const order = this.db
      .prepare(
        "SELECT delivery_fee_minor, discount_minor, deposit_minor, paid_minor, lifecycle_status FROM orders WHERE id = ?",
      )
      .get(orderId) as Row;
    const total = Math.max(
      0,
      subtotal +
        Number(order.delivery_fee_minor) -
        Number(order.discount_minor) -
        Number(order.deposit_minor ?? 0),
    );
    this.db
      .prepare(
        "UPDATE orders SET subtotal_minor = ?, total_minor = ?, payment_status = ?, version = version + 1, updated_at = ? WHERE id = ?",
      )
      .run(
        subtotal,
        total,
        paymentStatusFor(
          total,
          Number(order.paid_minor ?? 0),
          Number(order.deposit_minor ?? 0),
        ),
        nowIso(),
        orderId,
      );
    if (String(order.lifecycle_status) === "CONFIRMED")
      snapshotOrderCosts(this.db, orderId, nowIso());
  }

  listIngredients(): IngredientDto[] {
    const permissions=this.currentUser().permissions;
    if(!permissions.includes("finance.view")&&!permissions.includes("finance.manage")&&!permissions.includes("*")) throw new Error("No tenés permiso para consultar costos.");
    return readIngredients(this.db);
  }

  saveIngredient(input: SaveIngredientInput): IngredientDto {
    assertPermission(this.currentUser().permissions, "finance.manage"); assertIngredientValues(input);
    const run = this.db.transaction(() => {
      const id = input.ingredientId ?? randomUUID();
      const existing = this.db.prepare("SELECT id,base_unit FROM ingredients WHERE id=?").get(id) as Row | undefined;
      if (input.ingredientId && !existing) throw new Error("El ingrediente no existe.");
      if (existing && existing.base_unit !== input.baseUnit) {
        const used = this.db.prepare("SELECT 1 FROM product_cost_recipes WHERE EXISTS (SELECT 1 FROM json_each(items_json) WHERE json_extract(value,'$.ingredientId')=?) LIMIT 1").get(id);
        if (used) throw new Error("No se puede cambiar la unidad de un ingrediente usado en una receta.");
      }
      const now = nowIso();
      this.db.prepare(`INSERT INTO ingredients(id,name,presentation,base_unit,presentation_quantity_micros,presentation_cost_minor,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=excluded.name,presentation=excluded.presentation,base_unit=excluded.base_unit,presentation_quantity_micros=excluded.presentation_quantity_micros,presentation_cost_minor=excluded.presentation_cost_minor,updated_at=excluded.updated_at`)
        .run(id,input.name.trim(),input.presentation.trim(),input.baseUnit,input.presentationQuantityMicros,input.presentationCostMinor,now,now);
      validateAffectedRecipes(this.db, id);
      const after = { ...input, ingredientId:id, name:input.name.trim(), presentation:input.presentation.trim() };
      this.audit({ entityType:"INGREDIENT",entityId:id,action:existing?"INGREDIENT_UPDATED":"INGREDIENT_CREATED",permission:"finance.manage",after });
      return { id,name:after.name,presentation:after.presentation,baseUnit:input.baseUnit,presentationQuantityMicros:input.presentationQuantityMicros,presentationCostMinor:input.presentationCostMinor };
    });
    return run();
  }

  getProductCostConfiguration(input: { productId: Id }): ProductCostConfigurationDto {
    const permissions=this.currentUser().permissions;
    if(!permissions.includes("finance.view")&&!permissions.includes("finance.manage")&&!permissions.includes("*")) throw new Error("No tenés permiso para consultar costos.");
    requireRow(this.db.prepare("SELECT id FROM products WHERE id=?").get(input.productId) as Row|undefined,"El producto no existe.");
    const manual=this.db.prepare("SELECT unit_cost_minor FROM finance_product_costs WHERE product_id=?").get(input.productId) as Row|undefined;
    const row=this.db.prepare("SELECT enabled,items_json FROM product_cost_recipes WHERE product_id=?").get(input.productId) as Row|undefined;
    return { productId:input.productId,recipeEnabled:Boolean(row?.enabled),recipeItems:row?JSON.parse(String(row.items_json)):[],manualUnitCostMinor:manual?Number(manual.unit_cost_minor):null };
  }

  setProductCostConfiguration(input: SetProductCostConfigurationInput): ProductCostConfigurationDto {
    assertPermission(this.currentUser().permissions,"finance.manage");
    const row = requireRow(this.db.prepare("SELECT combo_definition_json FROM products WHERE id=?").get(input.productId) as Row|undefined,"El producto no existe.");
    if (input.manualUnitCostMinor!==null) nonNegativeMoney(input.manualUnitCostMinor,"costo unitario");
    if (typeof input.recipeEnabled !== "boolean" || !Array.isArray(input.recipeItems) || input.recipeItems.length>100) throw new Error("La configuración de receta no es válida.");
    if (input.recipeEnabled && input.recipeItems.length===0) throw new Error("La receta debe incluir al menos un ingrediente.");
    if (input.recipeItems.length>0) {
      const ingredients = readIngredients(this.db, input.recipeItems.map((i) => i.ingredientId));
      calculateIngredientRecipeCost(input.recipeItems,ingredients);
    }
    if (input.recipeEnabled && row.combo_definition_json != null) throw new Error("Los combos no admiten recetas directas.");
    const run=this.db.transaction(()=>{
      const now=nowIso();
      if(input.manualUnitCostMinor===null) this.db.prepare("DELETE FROM finance_product_costs WHERE product_id=?").run(input.productId);
      else this.db.prepare(`INSERT INTO finance_product_costs(product_id,unit_cost_minor,updated_at) VALUES (?,?,?) ON CONFLICT(product_id) DO UPDATE SET unit_cost_minor=excluded.unit_cost_minor,updated_at=excluded.updated_at`).run(input.productId,input.manualUnitCostMinor,now);
      this.db.prepare(`INSERT INTO product_cost_recipes(product_id,enabled,items_json,updated_at) VALUES (?,?,?,?) ON CONFLICT(product_id) DO UPDATE SET enabled=excluded.enabled,items_json=excluded.items_json,updated_at=excluded.updated_at`).run(input.productId,input.recipeEnabled?1:0,JSON.stringify(input.recipeItems),now);
      this.audit({entityType:"PRODUCT",entityId:input.productId,action:"PRODUCT_COST_CONFIGURATION_SET",permission:"finance.manage",after:input});
      return input;
    }); return run();
  }

  private latestPurchaseItemQuantity(itemId: string, fallback: number): number {
    const row = this.db.prepare(`SELECT effective_quantity_minor FROM purchase_item_quantity_corrections
      WHERE purchase_item_id=? ORDER BY purchase_revision DESC LIMIT 1`).get(itemId) as Row | undefined;
    return Number(row?.effective_quantity_minor ?? fallback);
  }

  private latestPurchaseItemCost(itemId: string, fallback: number): number {
    const row = this.db.prepare(`SELECT corrected_unit_cost_minor FROM purchase_item_cost_corrections
      WHERE purchase_item_id=? ORDER BY purchase_revision DESC LIMIT 1`).get(itemId) as Row | undefined;
    return Number(row?.corrected_unit_cost_minor ?? fallback);
  }

  private latestPurchaseItemLine(itemId: string, fallback: number): number {
    const row = this.db.prepare(`SELECT line_total_minor FROM (
      SELECT purchase_item_id,corrected_line_total_minor AS line_total_minor,purchase_revision FROM purchase_item_cost_corrections
      UNION ALL
      SELECT purchase_item_id,effective_line_total_minor AS line_total_minor,purchase_revision FROM purchase_item_quantity_corrections
    ) WHERE purchase_item_id=? ORDER BY purchase_revision DESC LIMIT 1`).get(itemId) as Row | undefined;
    return Number(row?.line_total_minor ?? fallback);
  }

  private resolveOrderCustomer(input: CreateOrderInput, updateSavedFee = true) {
    let customerName = input.customerName ?? null;
    let customerPhone = input.customerPhone ?? null;
    let deliveryAddress = input.deliveryAddress ?? null;
    let deliveryAddressNotes: string | null = null;
    if (input.customerId) {
      const customer = requireRow(
        this.db
          .prepare("SELECT name, phone FROM customers WHERE id = ?")
          .get(input.customerId) as Row | undefined,
        "El cliente no existe.",
      );
      customerName = input.customerName?.trim() || String(customer.name);
      customerPhone = input.customerPhone?.trim() || String(customer.phone);
    }
    let address: Row | undefined;
    if (input.customerAddressId) {
      if (!input.customerId)
        throw new Error("La dirección seleccionada requiere un cliente.");
      address = this.db
        .prepare(
          "SELECT id, address, notes FROM customer_addresses WHERE id = ? AND customer_id = ?",
        )
        .get(input.customerAddressId, input.customerId) as Row | undefined;
      if (!address)
        throw new Error("La dirección seleccionada no pertenece al cliente.");
    } else if (input.customerId && input.deliveryAddress?.trim()) {
      address = this.db
        .prepare(
          "SELECT id, address, notes FROM customer_addresses WHERE customer_id = ? AND address = ?",
        )
        .get(input.customerId, input.deliveryAddress.trim()) as Row | undefined;
    }
    if (address) {
      deliveryAddress = String(address.address);
      deliveryAddressNotes =
        address.notes == null ? null : String(address.notes);
      if (input.type === "DELIVERY" && updateSavedFee) {
        this.db
          .prepare(
            "UPDATE customer_addresses SET delivery_fee_minor = ?, updated_at = ? WHERE id = ?",
          )
          .run(input.deliveryFeeMinor ?? 0, nowIso(), address.id);
      }
    }
    return {
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryAddressNotes,
    };
  }

  private requireActiveDriver(driverUserId: Id) {
    return requireRow(
      this.db
        .prepare(
          `SELECT u.id, u.full_name FROM users u
           JOIN roles r ON r.id = u.role_id
           WHERE u.id = ? AND u.active = 1 AND r.code = 'DELIVERY_DRIVER'`,
        )
        .get(driverUserId) as Row | undefined,
      "El repartidor no existe, está inactivo o no tiene el rol de repartidor.",
    );
  }

  createOrder(input: CreateOrderInput): OrderDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "createOrder",
      undefined,
      input,
      () => {
        if (input.diningGuests != null && (!Number.isSafeInteger(input.diningGuests) || input.diningGuests < 1 || input.diningGuests > 999))
          throw new Error("La cantidad de comensales debe ser un entero entre 1 y 999.");
        if (input.diningGuests != null && input.type !== "DINE_IN")
          throw new Error("Sólo los pedidos de salón admiten comensales.");
        const run = this.db.transaction(() => {
          if (
            !Number.isSafeInteger(input.deliveryFeeMinor ?? 0) ||
            (input.deliveryFeeMinor ?? 0) < 0
          )
            throw new Error("El costo de delivery no es válido.");
          const session = this.requireOpenCashSessionRow();
          if (input.tableId) {
            const occupied = this.db
              .prepare(
                "SELECT id FROM orders WHERE table_id = ? AND operational_status NOT IN ('DELIVERED','CANCELLED')",
              )
              .get(input.tableId);
            if (occupied)
              throw new Error("La mesa ya tiene un pedido abierto.");
          }
          const {
            customerName,
            customerPhone,
            deliveryAddress,
            deliveryAddressNotes,
          } = this.resolveOrderCustomer(input);
          const id = randomUUID();
          const timestamp = nowIso();
          const number = this.nextSequence("order");
          const orderSequenceName = `order:${String(session.id)}`;
          const hasShiftSequence = this.db
            .prepare("SELECT 1 FROM sequences WHERE name = ?")
            .get(orderSequenceName);
          if (!hasShiftSequence) {
            const existingShiftNumber = this.db
              .prepare(
                `SELECT COALESCE(MAX(COALESCE(shift_number, number)), 0) AS last_shift_number
                 FROM orders WHERE cash_session_created_id = ?`,
              )
              .get(session.id) as Row;
            this.db
              .prepare("INSERT OR IGNORE INTO sequences(name, value) VALUES (?, ?)")
              .run(orderSequenceName, Number(existingShiftNumber.last_shift_number));
          }
          const shiftNumber = this.nextSequence(orderSequenceName);
          let waiterUserId: string | null = null;
          let driverUserId: string | null = null;
          if (input.type === "DINE_IN") {
            const waiter = requireRow(
              this.db
                .prepare(
                  `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
            WHERE u.id = ? AND u.active = 1 AND (r.code IN ('WAITER','MANAGER','ADMIN') OR (r.code='CASHIER' AND u.id=?))`,
                )
                .get(input.waiterUserId ?? this.actorUserId, this.actorUserId) as Row | undefined,
              "El mozo seleccionado no está activo o no puede atender mesas.",
            );
            waiterUserId = String(waiter.id);
          }
          if (input.driverUserId) {
            if (input.type !== "DELIVERY")
              throw new Error("Sólo los envíos admiten repartidor.");
            driverUserId = String(
              this.requireActiveDriver(input.driverUserId).id,
            );
          }
          this.db
            .prepare(
              `INSERT INTO orders(id, number, shift_number, type, operational_status, payment_status, lifecycle_status, cash_session_created_id,
            table_id, customer_id, customer_name_snapshot, customer_phone_snapshot, delivery_address_snapshot, delivery_address_notes_snapshot,
            delivery_fee_minor, promised_at, scheduled, waiter_user_id, driver_user_id, notes, created_at, updated_at, delivery_vat_snapshot)
           VALUES (?, ?, ?, ?, 'PENDING', 'UNPAID', 'DRAFT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            CASE WHEN ? > 0 THEN (SELECT code FROM fiscal_vat_rules WHERE kind='DELIVERY' AND subject_id='store') END)`,
            )
            .run(
              id,
              number,
              shiftNumber,
              input.type,
              session.id,
              input.tableId ?? null,
              input.customerId ?? null,
              customerName,
              customerPhone,
              deliveryAddress,
              deliveryAddressNotes,
              input.deliveryFeeMinor ?? 0,
              input.promisedAt ?? null,
              input.scheduled ? 1 : 0,
              waiterUserId,
              driverUserId,
              input.notes ?? null,
              timestamp,
              timestamp,
              input.deliveryFeeMinor ?? 0,
            );
          if (input.type !== "DINE_IN") {
            const name = this.db.prepare("SELECT full_name FROM users WHERE id=?").get(this.mobileActorId ?? this.actorUserId) as Row;
            writeIntake(this.db, id, {
              owner: "DESKTOP", ownerName: String(name.full_name), channel: "COUNTER",
              state: "EDITING", revision: 0, updatedAt: timestamp,
            }, null);
          }
          if (input.type === "DINE_IN" && input.tableId) {
            attachDiningOrder(this.db, id, input.tableId, String(session.business_date), timestamp);
            if (input.diningGuests != null) {
              this.db.prepare("UPDATE orders SET dining_guests=? WHERE id=?").run(input.diningGuests,id);
              this.db.prepare("UPDATE dining_services SET guests=? WHERE id=(SELECT dining_service_id FROM orders WHERE id=?)").run(input.diningGuests,id);
            }
          }
          this.audit({
            entityType: "ORDER",
            entityId: id,
            action: "ORDER_DRAFT_CREATED",
            after: { number: shiftNumber, type: input.type, waiterUserId },
          });
          this.event("Order", id, "OrderCreated", {
            number: shiftNumber, type: input.type, ...(driverUserId ? { driverUserId } : {}),
          });
          return this.getOrder(id);
        });
        return run();
      },
    );
  }

  updateDraftOrder(input: UpdateDraftOrderInput, preserveAddressFee = false): OrderDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "updateDraftOrder",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          if (
            !Number.isSafeInteger(input.deliveryFeeMinor ?? 0) ||
            (input.deliveryFeeMinor ?? 0) < 0
          )
            throw new Error("El costo de delivery no es válido.");
          const before = this.getOrder(input.orderId);
          if (["DELIVERED", "CANCELLED"].includes(before.operationalStatus))
            throw new Error(
              "No se pueden editar los datos de un pedido finalizado.",
            );
          if (
            before.type === "DINE_IN" ||
            !["TAKEAWAY", "DELIVERY"].includes(input.type)
          )
            throw new Error("Sólo se puede cambiar entre retiro y envío.");
          const changingType = before.type !== input.type;
          if (before.paidMinor > 0 && !changingType)
            throw new Error(
              "Un pedido con pagos sólo admite el cambio de modalidad con autorización.",
            );
          const newDeliveryFee =
            input.type === "DELIVERY"
              ? (input.deliveryFeeMinor ?? before.deliveryFeeMinor)
              : 0;
          const grossAfterChange = Math.max(
            0,
            before.subtotalMinor + newDeliveryFee - before.discountMinor,
          );
          if (changingType && before.depositMinor > grossAfterChange)
            throw new Error(
              "La seña supera el nuevo importe. Ajustá o devolvé primero la seña recibida fuera de caja antes de cambiar la modalidad.",
            );
          const newTotal = Math.max(0, grossAfterChange - before.depositMinor);
          const refundRequired = Math.max(0, before.paidMinor - newTotal);
          const suppliedRefunds = input.refunds ?? [];
          if (
            before.paidMinor > 0 &&
            before.customerId &&
            input.customerId &&
            before.customerId !== input.customerId
          )
            throw new Error(
              "No se puede reemplazar el cliente ya vinculado al pedido.",
            );
          if (before.paidMinor > 0 && changingType) {
            if (!input.authorizerPin || !input.reason?.trim())
              throw new Error(
                "Para cambiar un pedido cobrado se requiere autorización y motivo.",
              );
            if (
              suppliedRefunds.reduce((sum, r) => sum + r.amountMinor, 0) !==
              refundRequired
            )
              throw new Error(
                refundRequired
                  ? `La diferencia a devolver es ${refundRequired} minor.`
                  : "No corresponde devolver dinero por este cambio.",
              );
          } else if (suppliedRefunds.length) {
            throw new Error(
              "No hay pagos que deban devolverse por este cambio.",
            );
          }
          if (
            input.type === "DELIVERY" &&
            before.lifecycleStatus !== "DRAFT" &&
            !(input.deliveryAddress ?? before.deliveryAddressSnapshot)?.trim()
          )
            throw new Error(
              "Indicá una dirección antes de confirmar el envío.",
            );
          const ledger = this.db
            .prepare("SELECT * FROM delivery_ledger WHERE order_id = ?")
            .get(input.orderId) as Row | undefined;
          if (
            changingType &&
            ledger &&
            String(ledger.status) === "SETTLED" &&
            !input.reverseDeliverySettlement
          )
            throw new Error(
              "El envío tiene una liquidación rendida; anulala antes de cambiar la modalidad.",
            );
          let authorizer: Row | null = null;
          if (before.paidMinor > 0 && changingType) {
            authorizer = this.authorizePin(
              input.authorizerPin!,
              "payments.refund",
            );
            if (refundRequired > 0 && suppliedRefunds.length === 0)
              throw new Error(
                "Seleccioná el pago y el importe exacto que se devolverá.",
              );
            for (const refund of suppliedRefunds) {
              if (
                !Number.isSafeInteger(refund.amountMinor) ||
                refund.amountMinor <= 0
              )
                throw new Error("El importe de devolución no es válido.");
            }
          }
          // On an unpaid draft, "Cambiar cliente" followed by manual details
          // explicitly sends null. Omission must still preserve the account.
          const unlinkDraftCustomer =
            before.lifecycleStatus === "DRAFT" && !before.paidMinor && !before.depositMinor &&
            before.customerId != null && input.customerId === null;
          const effectiveCustomerId = unlinkDraftCustomer ? null :
            before.paidMinor > 0
              ? (before.customerId ?? input.customerId)
              : (input.customerId ?? before.customerId);
          const effectiveInput = {
            ...input,
            customerId: effectiveCustomerId,
            customerName: input.customerName ?? (unlinkDraftCustomer ? null : before.customerNameSnapshot),
            customerPhone: input.customerPhone ?? (unlinkDraftCustomer ? null : before.customerPhoneSnapshot),
            deliveryAddress:
              input.deliveryAddress ?? (unlinkDraftCustomer ? null : before.deliveryAddressSnapshot),
            deliveryFeeMinor: newDeliveryFee,
            promisedAt:
              input.promisedAt === undefined
                ? before.promisedAt
                : input.promisedAt,
            scheduled: input.scheduled ?? before.scheduled,
          };
          const {
            customerName,
            customerPhone,
            deliveryAddress,
            deliveryAddressNotes,
          } = this.resolveOrderCustomer(effectiveInput, !changingType && !preserveAddressFee);
          if (
            before.lifecycleStatus !== "DRAFT" &&
            input.type !== "DINE_IN" &&
            (!customerName?.trim() || !customerPhone?.trim())
          )
            throw new Error(
              "Completá nombre y teléfono del cliente antes de confirmar el pedido.",
            );
          if (
            before.lifecycleStatus !== "DRAFT" &&
            input.type === "DELIVERY" &&
            !deliveryAddress?.trim()
          )
            throw new Error(
              "Completá la dirección de entrega antes de confirmar el pedido.",
            );
          const requestedDriver =
            input.type === "DELIVERY"
              ? input.driverUserId === undefined
                ? before.driverUserId
                : input.driverUserId
              : null;
          if (
            input.type === "DELIVERY" &&
            before.operationalStatus === "OUT_FOR_DELIVERY" &&
            !requestedDriver
          )
            throw new Error(
              "Un pedido en reparto debe conservar su repartidor.",
            );
          const driverUserId =
            input.type === "DELIVERY" && requestedDriver
              ? String(this.requireActiveDriver(requestedDriver).id)
              : null;
          if (changingType && ledger && String(ledger.status) === "SETTLED")
            this.reverseDeliverySettlementInTransaction(
              String(ledger.id),
              input.reason!.trim(),
              input.authorizerPin!,
            );
          if (refundRequired > 0) {
            const refundedTotal = suppliedRefunds.reduce(
              (sum, r) => sum + r.amountMinor,
              0,
            );
            if (refundedTotal !== refundRequired)
              throw new Error(
                "Las devoluciones deben coincidir exactamente con la diferencia del pedido.",
              );
            for (const refund of suppliedRefunds)
              this.refundPaymentInTransaction({
                orderId: input.orderId,
                paymentId: refund.paymentId,
                amountMinor: refund.amountMinor,
                reason: input.reason!.trim(),
                authorizer,
              });
          }
          if (
            changingType &&
            input.type === "TAKEAWAY" &&
            before.collectedByDriver
          ) {
            const retainedDriverCash = this.db
              .prepare(
                `SELECT COALESCE(SUM(p.amount_minor - COALESCE(r.refunded_minor,0)),0) AS amount
          FROM payments p JOIN payment_methods pm ON pm.id = p.payment_method_id AND pm.code = 'CASH'
          LEFT JOIN (SELECT payment_id, SUM(amount_minor) refunded_minor FROM payment_refunds GROUP BY payment_id) r ON r.payment_id = p.id
          WHERE p.order_id = ? AND p.voided_at IS NULL`,
              )
              .get(input.orderId) as Row;
            const amount = Number(retainedDriverCash.amount);
            if (amount > 0 && !input.driverCashRemitted)
              throw new Error(
                "Confirmá que el repartidor rindió el efectivo retenido antes de cambiar a retiro.",
              );
            if (amount > 0 && input.driverCashRemitted) {
              const session = this.requireOpenCashSessionRow();
              const cashMethod = this.db
                .prepare("SELECT id FROM payment_methods WHERE code = 'CASH'")
                .get() as Row;
              this.db
                .prepare(
                  `INSERT INTO cash_movements(id,cash_session_id,type,amount_minor,affects_cash,payment_method_id,order_id,user_id,reason,created_at)
            VALUES (?,?,'INCOME',?,1,?,?,?, ?,?)`,
                )
                .run(
                  randomUUID(),
                  session.id,
                  amount,
                  cashMethod.id,
                  input.orderId,
                  this.actorUserId,
                  `Rendición de efectivo del repartidor por cambio a retiro: ${input.reason!.trim()}`,
                  nowIso(),
                );
            }
          }
          this.db
            .prepare(
              `UPDATE orders SET customer_id = ?, customer_name_snapshot = ?, customer_phone_snapshot = ?,
             type = ?, delivery_address_snapshot = ?, delivery_address_notes_snapshot = ?, delivery_fee_minor = ?,
             delivery_vat_snapshot = CASE WHEN delivery_fee_minor = ? THEN delivery_vat_snapshot
               WHEN ? > 0 THEN (SELECT code FROM fiscal_vat_rules WHERE kind='DELIVERY' AND subject_id='store') END,
             promised_at = ?, scheduled = ?,
             driver_user_id = ?, driver_remuneration_minor = CASE WHEN ? = 'TAKEAWAY' THEN NULL ELSE driver_remuneration_minor END, collected_by_driver = CASE WHEN ? = 'TAKEAWAY' THEN 0 ELSE collected_by_driver END,
             delivery_fee_belongs_to_driver = CASE WHEN ? = 'DELIVERY' AND (paid_minor > 0 OR (total_minor = 0 AND deposit_minor > 0)) THEN COALESCE(delivery_fee_belongs_to_driver, ?) ELSE delivery_fee_belongs_to_driver END,
             notes = ?, operational_status = CASE WHEN type = 'DELIVERY' AND ? = 'TAKEAWAY' AND operational_status = 'OUT_FOR_DELIVERY' THEN 'READY' ELSE operational_status END,
             total_minor = ?, paid_minor = MIN(paid_minor, ?), payment_status = ?, version = version + 1, updated_at = ?
           WHERE id = ?`,
            )
            .run(
              effectiveCustomerId ?? null,
              customerName,
              customerPhone,
              input.type,
              input.type === "DELIVERY" ? deliveryAddress : null,
              input.type === "DELIVERY" ? deliveryAddressNotes : null,
              newDeliveryFee,
              newDeliveryFee,
              newDeliveryFee,
              effectiveInput.promisedAt ?? null,
              effectiveInput.scheduled ? 1 : 0,
              driverUserId,
              input.type,
              input.type,
              input.type,
              (this.getSettings().deliveryFeeBelongsToDriver ?? true) ? 1 : 0,
              input.notes ?? before.notes,
              input.type,
              newTotal,
              newTotal,
              paymentStatusFor(
                newTotal,
                Math.min(before.paidMinor, newTotal),
                before.depositMinor,
              ),
              nowIso(),
              input.orderId,
            );
          const currentLedger = this.db
            .prepare("SELECT status FROM delivery_ledger WHERE order_id = ?")
            .get(input.orderId) as Row | undefined;
          if (currentLedger && String(currentLedger.status) === "PENDING") {
            const pay = driverRemuneration(newDeliveryFee, before.deliveryFeeBelongsToDriver ?? this.getSettings().deliveryFeeBelongsToDriver ?? true, before.driverRemunerationMinor);
            const balance = (before.collectedByDriver ? newTotal : 0) - pay;
            if (input.type === "TAKEAWAY" || balance === 0) {
              this.db.prepare("DELETE FROM delivery_ledger WHERE order_id=? AND status='PENDING'").run(input.orderId);
            } else if (driverUserId) {
              this.db.prepare("UPDATE delivery_ledger SET driver_user_id=?, delivery_fee_minor=?, restaurant_amount_minor=?, direction=?, amount_due_minor=? WHERE order_id=? AND status='PENDING'")
                .run(driverUserId, newDeliveryFee, Math.max(0,newTotal-newDeliveryFee), balance>0 ? "DRIVER_OWES_BUSINESS" : "BUSINESS_OWES_DRIVER", Math.abs(balance), input.orderId);
            }
          }
          this.recalculateOrder(input.orderId);
          const after = this.getOrder(input.orderId);
          this.audit({
            entityType: "ORDER",
            entityId: input.orderId,
            action: changingType
              ? "ORDER_FULFILLMENT_TYPE_CHANGED"
              : before.printedAt
                ? "ORDER_EDITED_AFTER_PRINT"
                : before.lifecycleStatus === "DRAFT"
                  ? "ORDER_DRAFT_UPDATED"
                  : "ORDER_DETAILS_UPDATED",
            reason: changingType
              ? input.reason?.trim() || "Cambio de modalidad solicitado"
              : before.printedAt
                ? input.reason?.trim() ||
                  "Datos del cliente o envío editados después de imprimir"
                : undefined,
            permission:
              before.paidMinor > 0 && changingType
                ? "payments.refund"
                : undefined,
            before: {
              customerId: before.customerId,
              customerName: before.customerNameSnapshot,
              customerPhone: before.customerPhoneSnapshot,
              address: before.deliveryAddressSnapshot,
              deliveryFeeMinor: before.deliveryFeeMinor,
              type: before.type,
              promisedAt: before.promisedAt,
              driverUserId: before.driverUserId,
            },
            after: {
              customerId: after.customerId,
              customerName: after.customerNameSnapshot,
              customerPhone: after.customerPhoneSnapshot,
              address: after.deliveryAddressSnapshot,
              deliveryFeeMinor: after.deliveryFeeMinor,
              type: after.type,
              promisedAt: after.promisedAt,
              driverUserId: after.driverUserId,
            },
            authorizerUserId: authorizer ? String(authorizer.id) : undefined,
          });
          this.event("Order", input.orderId, "OrderUpdated", {
            customerId: after.customerId,
            deliveryFeeMinor: after.deliveryFeeMinor,
            previousType: before.type,
            type: after.type,
            ...(before.driverUserId !== after.driverUserId
              ? { driverUserId: after.driverUserId, previousDriverUserId: before.driverUserId }
              : {}),
            editedAfterPrint: Boolean(before.printedAt),
          });
          return after;
        });
        return run();
      },
    );
  }

  private stockShortageMessage(order: OrderDto, productId: string, name: string): string {
    const message = `Stock insuficiente para ${name}.`;
    // Mobile receives a short rejection, not the desktop catalog. Only advise
    // for a single simple line: earlier deductions in this transaction may
    // otherwise distort the alternatives until the transaction rolls back.
    if (!this.mobileActorId || order.items.length !== 1) return message;
    const ids = this.db.prepare(`
      SELECT p.id FROM products p JOIN categories c ON c.id=p.category_id
      WHERE p.category_id=(SELECT category_id FROM products WHERE id=?)
        AND p.active=1 AND c.active=1 AND p.combo_definition_json IS NULL AND p.stock_minor IS NOT NULL
    `).pluck().all(productId) as string[];
    const suggestion = stockShortages(order, this.listProducts(ids))[0]?.options[0];
    if (!suggestion) return message;
    const label = `${suggestion.product.name} (${formatMoney(suggestion.unitPriceMinor)} por unidad)`;
    const detail = `${message} Podés ofrecer ${label}. Consultá antes de cambiar.`;
    return detail.length <= 160 ? detail : message;
  }

  confirmOrder(input: ConfirmOrderInput): OrderDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "confirmOrder",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          const orderId = input.orderId;
          const order = this.getOrder(orderId);
          assertOrderAction(order, "CONFIRM");
          if (
            order.type !== "DINE_IN" &&
            (!order.customerNameSnapshot?.trim() ||
              !order.customerPhoneSnapshot?.trim())
          )
            throw new Error(
              "Completá nombre y teléfono del cliente antes de confirmar el pedido.",
            );
          if (
            order.type === "DELIVERY" &&
            !order.deliveryAddressSnapshot?.trim()
          )
            throw new Error(
              "Completá la dirección de entrega antes de confirmar el pedido.",
            );
          if (this.getSettings().stockEnabled) {
            const timestamp = nowIso();
            const rows = this.db
              .prepare("SELECT * FROM order_items WHERE order_id = ?")
              .all(orderId) as Row[];
            for (const item of rows) {
              if (item.product_id && item.combo_components_json) {
                const components = JSON.parse(String(item.combo_components_json)) as Array<{ productId: string; nameSnapshot: string; quantity: number }>;
                for (const component of components) {
                  const required = Number(item.quantity) * component.quantity * 1000;
                  const p = this.db.prepare("SELECT stock_minor FROM products WHERE id=?").get(component.productId) as Row;
                  if (p.stock_minor != null && Number(p.stock_minor) < required) throw new Error(`Stock insuficiente para ${component.nameSnapshot}.`);
                  this.db.prepare("UPDATE products SET stock_minor=stock_minor-?,updated_at=? WHERE id=? AND stock_minor IS NOT NULL").run(required,timestamp,component.productId);
                }
              } else if (item.product_id) {
                const product = this.db
                  .prepare(
                    "SELECT name, stock_minor FROM products WHERE id = ?",
                  )
                  .get(item.product_id) as Row;
                const required = Number(item.quantity) * 1000;
                if (
                  product.stock_minor != null &&
                  Number(product.stock_minor) < required
                )
                  throw new Error(
                    this.stockShortageMessage(order, String(item.product_id), String(product.name)),
                  );
                this.db
                  .prepare(
                    "UPDATE products SET stock_minor = stock_minor - ?, updated_at = ? WHERE id = ? AND stock_minor IS NOT NULL",
                  )
                  .run(required, timestamp, item.product_id);
              } else {
                const halves = this.db
                  .prepare(
                    `SELECT h.product_id, p.name, p.stock_minor FROM order_item_halves h JOIN products p ON p.id = h.product_id WHERE h.order_item_id = ?`,
                  )
                  .all(item.id) as Row[];
                for (const half of halves) {
                  const required = Number(item.quantity) * 500;
                  if (
                    half.stock_minor != null &&
                    Number(half.stock_minor) < required
                  )
                    throw new Error(
                      `Stock insuficiente para ${String(half.name)}.`,
                    );
                  this.db
                    .prepare(
                      "UPDATE products SET stock_minor = stock_minor - ?, updated_at = ? WHERE id = ? AND stock_minor IS NOT NULL",
                    )
                    .run(required, timestamp, half.product_id);
                }
              }
            }
          }
          const timestamp = nowIso();
          this.db
            .prepare(
              `UPDATE orders SET lifecycle_status = 'CONFIRMED', operational_status = 'IN_PREPARATION',
               delivery_fee_belongs_to_driver = CASE WHEN type = 'DELIVERY' AND total_minor = 0 AND deposit_minor > 0 THEN COALESCE(delivery_fee_belongs_to_driver, ?) ELSE delivery_fee_belongs_to_driver END,
               confirmed_at = ?, version = version + 1, updated_at = ? WHERE id = ?`,
            )
            .run(
              (this.getSettings().deliveryFeeBelongsToDriver ?? true) ? 1 : 0,
              timestamp,
              timestamp,
              orderId,
            );
          snapshotOrderCosts(this.db, orderId, timestamp);
          this.audit({
            entityType: "ORDER",
            entityId: orderId,
            action: "ORDER_CONFIRMED",
            before: { lifecycleStatus: "DRAFT" },
            after: {
              lifecycleStatus: "CONFIRMED",
              operationalStatus: "IN_PREPARATION",
            },
          });
          this.event("Order", orderId, "OrderConfirmed", {
            number: order.number,
          });
          return this.getOrder(orderId);
        });
        return run();
      },
    );
  }

  discardDraftOrder(orderId: Id): { discarded: boolean } {
    const run = this.db.transaction(() => {
      const order = this.getOrder(orderId);
      assertOrderAction(order, "DISCARD_DRAFT");
      if (order.tableId) {
        this.db.prepare("UPDATE orders SET operational_status='CANCELLED' WHERE id=?").run(orderId);
        releaseDiningTableIfEmpty(this.db,order.tableId,nowIso());
      }
      this.db.prepare("DELETE FROM dining_service_orders WHERE order_id=?").run(orderId);
      this.db.prepare("DELETE FROM orders WHERE id = ?").run(orderId);
      this.audit({
        entityType: "ORDER",
        entityId: orderId,
        action: "ORDER_DRAFT_DISCARDED",
        before: { number: order.number, itemCount: order.items.length },
      });
      return { discarded: true };
    });
    return run();
  }

  private editableOrder(orderId: string, append = false) {
    const row = requireRow(
      this.db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as
        Row | undefined,
      "El pedido no existe.",
    );
    if (["CANCELLED", "DELIVERED"].includes(String(row.operational_status))) {
      throw new Error("El pedido ya no admite modificaciones.");
    }
    if (Number(row.paid_minor) > 0 && !(append && canAddTableRound(this.getOrder(orderId))))
      throw new Error("Un pedido con pagos no admite edición normal.");
    return row;
  }

  configureProductCombo(input: ConfigureProductComboInput): ProductDto {
    assertPermission(this.currentUser().permissions, "prices.bulk_update");
    const authorizer = this.authorizePin(input.authorizerPin, "prices.bulk_update");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "configureProductCombo", undefined, input, () => {
      const product = requireRow(this.db.prepare("SELECT p.*,c.active AS category_active FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id = ?").get(input.productId) as Row | undefined, "El producto no existe.");
      if (!product.category_active) throw new Error("No se puede configurar un combo en una categoría inactiva.");
      if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
      if (input.definition) {
        const activeRecipe = this.db.prepare("SELECT enabled FROM product_cost_recipes WHERE product_id=? AND enabled=1").get(input.productId);
        if (activeRecipe) throw new Error("Desactivá el costo por ingredientes antes de configurar un combo.");
        if (product.stock_minor != null) throw new Error("Quitá el control de stock antes de configurar el combo.");
        const all = this.db.prepare("SELECT id, parent_product_id, combo_definition_json FROM products").all() as Row[];
        const productDtos = all.map((p) => ({ id: String(p.id), parentProductId: p.parent_product_id == null ? null : String(p.parent_product_id), comboDefinition: p.combo_definition_json ? JSON.parse(String(p.combo_definition_json)) : null }));
        assertComboDefinition(input.definition, input.productId, productDtos);
        const configuredIds = input.definition.slots.flatMap((slot) => slot.productIds);
        const activeIds = new Set((this.db.prepare("SELECT p.id FROM products p JOIN categories c ON c.id=p.category_id WHERE p.active=1 AND c.active=1 AND p.combo_definition_json IS NULL").all() as Row[]).map((row) => String(row.id)));
        if (configuredIds.some((id) => !activeIds.has(id))) throw new Error("Las opciones solo pueden incluir productos activos que no sean combos.");
        if (product.parent_product_id) throw new Error("Una variante no puede configurarse como combo.");
        const used = all.some((p) => p.combo_definition_json && (JSON.parse(String(p.combo_definition_json)).slots as Array<{ productIds: string[] }>).some((s) => s.productIds.includes(input.productId)));
        if (used) throw new Error("Un producto usado en un combo no puede convertirse en combo.");
      }
      const webPublished = input.definition && product.combo_definition_json == null ? 0 : Number(product.web_published);
      this.db.prepare("UPDATE products SET combo_definition_json = ?, web_published=?, updated_at = ? WHERE id = ?")
        .run(input.definition ? JSON.stringify(input.definition) : null, webPublished, nowIso(), input.productId);
      this.audit({ entityType: "PRODUCT", entityId: input.productId, action: "PRODUCT_COMBO_CONFIGURED", permission: "prices.bulk_update", reason: input.reason.trim(), before: { comboDefinition: product.combo_definition_json ? JSON.parse(String(product.combo_definition_json)) : null }, after: { comboDefinition: input.definition }, authorizerUserId: String(authorizer.id) });
      return this.listProducts([input.productId], true)[0]!;
    });
  }

  createCombo(input: CreateComboInput): ProductDto {
    assertPermission(this.currentUser().permissions, "prices.bulk_update");
    if (!input.name.trim()) throw new Error("Ingresá el nombre del producto.");
    if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
    if (
      input.prices.some(
        (price) =>
          !Number.isSafeInteger(price.amountMinor) || price.amountMinor < 0,
      )
    )
      throw new Error("Ingresá precios válidos y dentro del rango permitido.");
    // Validate the authorizer before opening the transaction; all writes below
    // still share the outer transaction and roll back together on any failure.
    this.authorizePin(input.authorizerPin, "prices.bulk_update");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "createCombo",
      undefined,
      input,
      () => {
        const product = this.createProduct({
          categoryId: input.categoryId,
          name: input.name,
          code: input.code,
          stockMinor: null,
          prices: input.prices,
          priceBook: input.priceBook,
          printInKitchen: input.printInKitchen,
          kitchenName: input.kitchenName,
        });
        return this.configureProductCombo({
          productId: product.id,
          definition: input.definition,
          reason: input.reason,
          authorizerPin: input.authorizerPin,
        });
      },
    );
  }

  repeatOrder(input: RepeatOrderInput): OrderDto {
    assertPermission(this.currentUser().permissions, "orders.create");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "repeatOrder", undefined, input, () => {
      const order = populateRepeatedOrder(this, input);
      this.audit({ entityType: "ORDER", entityId: order.id, action: "ORDER_REPEATED", after: { sourceOrderId: input.sourceOrderId } });
      return order;
    });
  }

  addComboItem(input: AddComboItemInput): OrderDto {
    assertPermission(this.currentUser().permissions, "orders.edit");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "addComboItem", undefined, input, () => {
      const order = this.editableOrder(input.orderId, true);
      const combo = requireRow(this.db.prepare("SELECT p.*, c.name AS category_name, c.active AS category_active FROM products p JOIN categories c ON c.id=p.category_id WHERE p.id=? AND p.active=1 AND c.active=1").get(input.comboProductId) as Row | undefined, "El combo no existe, está inactivo o su categoría está inactiva.");
      if (!combo.combo_definition_json) throw new Error("El producto no está configurado como combo.");
      if (combo.parent_product_id) throw new Error("Una variante no puede ser combo.");
      const definition = JSON.parse(String(combo.combo_definition_json)) as import("@gastronomy/contracts").ComboDefinitionDto;
      const quantity = input.quantity ?? 1;
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new Error("La cantidad debe ser de 1 a 99.");
      if (input.selections.length !== definition.slots.length || new Set(input.selections.map((s) => s.slotId)).size !== input.selections.length) throw new Error("Seleccioná una opción válida para cada grupo del combo.");
      const priceCode = this.priceListCodeForOrder(String(order.type) as OrderDto["type"]);
      const price = requireRow(this.db.prepare("SELECT pp.amount_minor, pp.price_list_id FROM product_prices pp JOIN price_lists pl ON pl.id=pp.price_list_id WHERE pp.product_id=? AND pl.code=?").get(input.comboProductId, priceCode) as Row | undefined, "El combo no tiene precio para esta lista.");
      const components: import("@gastronomy/contracts").OrderComboComponentDto[] = [];
      const kitchenProducts = [combo];
      const componentVat: unknown[] = [];
      const bases: Parameters<typeof sharedPriceParts>[1] = [];
      const extras: NonNullable<Parameters<typeof sharedPriceParts>[2]> = [];
      for (const slot of definition.slots) {
        const selection = input.selections.find((s) => s.slotId === slot.id);
        if (!selection || !slot.productIds.includes(selection.productId)) throw new Error(`Selección inválida para ${slot.name}.`);
        const p = requireRow(this.db.prepare(`SELECT id,name,active,parent_product_id,combo_definition_json,print_in_kitchen,kitchen_name,
          (SELECT amount_minor FROM product_prices pp WHERE pp.product_id=products.id AND pp.price_list_id=?) AS reference_price,
          (SELECT code FROM fiscal_vat_rules WHERE kind='PRODUCT' AND subject_id=products.id) AS vat
          FROM products WHERE id=?`).get(price.price_list_id,selection.productId) as Row | undefined, "El componente no existe.");
        kitchenProducts.push(p);
        componentVat.push(p.vat);
        bases.push({name:String(p.name),code:p.vat,weight:Number(p.reference_price)*slot.quantity});
        if (!p.active || p.combo_definition_json) throw new Error("Solo se pueden elegir productos activos que no sean combos.");
        const modifiers: import("@gastronomy/contracts").OrderComboComponentDto["modifiers"] = [];
        for (const modId of selection.modifierIds ?? []) {
          if (new Set(selection.modifierIds ?? []).size !== (selection.modifierIds ?? []).length) throw new Error("No se pueden repetir adicionales.");
          const mod = requireRow(this.db.prepare(`SELECT m.id,m.name,m.price_minor,
            (SELECT code FROM fiscal_vat_rules WHERE kind='MODIFIER' AND subject_id=m.id) AS vat
            FROM modifiers m WHERE m.id=? AND m.active=1`).get(modId) as Row | undefined, "El adicional no existe o está inactivo.");
          if (Number(mod.price_minor) > 0) {
            componentVat.push(mod.vat);
            extras.push({name:p.name+" · "+mod.name,code:mod.vat,amountMinor:Number(mod.price_minor)*slot.quantity});
          }
          modifiers.push({ modifierId: String(mod.id), nameSnapshot: String(mod.name), unitPriceMinorSnapshot: Number(mod.price_minor) });
        }
        components.push({ slotId: slot.id, slotName: slot.name, productId: String(p.id), nameSnapshot: String(p.name), quantity: slot.quantity, modifiers });
      }
      const unitPrice = calculateComboPrice(Number(price.amount_minor), components);
      const vat = sharedVat(componentVat);
      const parts = vat==="MIXED" ? sharedPriceParts(Number(price.amount_minor),bases,extras) : null;
      assertComboLineAmount(unitPrice, quantity, Number(order.subtotal_minor), Number(order.delivery_fee_minor));
      if (String(order.lifecycle_status) === "CONFIRMED" && this.getSettings().stockEnabled) {
        for (const component of components) {
          const required = quantity * component.quantity * 1000;
          const stock = this.db.prepare("SELECT stock_minor FROM products WHERE id=?").get(component.productId) as Row;
          if (stock.stock_minor != null && Number(stock.stock_minor) < required) throw new Error(`Stock insuficiente para ${component.nameSnapshot}.`);
          this.db.prepare("UPDATE products SET stock_minor=stock_minor-?,updated_at=? WHERE id=? AND stock_minor IS NOT NULL").run(required,nowIso(),component.productId);
        }
      }
      const timestamp=nowIso(), itemId=randomUUID();
      const sortOrder=Number((this.db.prepare("SELECT COALESCE(MAX(sort_order),0)+1 AS next FROM order_items WHERE order_id=?").get(input.orderId) as Row).next);
      this.db.prepare(`INSERT INTO order_items(id,order_id,product_id,product_name_snapshot,category_name_snapshot,quantity,unit_price_minor_snapshot,price_list_id,notes,sort_order,combo_components_json,created_at,updated_at,fiscal_vat_snapshot,fiscal_parts_json,kitchen_options_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(itemId,input.orderId,input.comboProductId,combo.name,combo.category_name,quantity,unitPrice,price.price_list_id,input.notes?.trim()||null,sortOrder,JSON.stringify(components),timestamp,timestamp,vat,parts ? JSON.stringify(parts) : null,kitchenOptionsJson(kitchenProducts));
      this.recalculateOrder(input.orderId);
      this.audit({ entityType: "ORDER", entityId: input.orderId, action: "ORDER_COMBO_ADDED", after: { itemId, comboProductId: input.comboProductId, quantity } });
      this.event("Order", input.orderId, "ComboAdded", { itemId, productId: input.comboProductId, quantity });
      return this.getOrder(input.orderId);
    });
  }

  addOrderItem(input: AddOrderItemInput, separateLine = false): OrderDto {
    const append = () => {
      const order = this.editableOrder(input.orderId, true);
      const product = requireRow(
        this.db
          .prepare(
            `SELECT p.*, c.name AS category_name,
             (SELECT code FROM fiscal_vat_rules WHERE kind='PRODUCT' AND subject_id=p.id) AS vat
             FROM products p JOIN categories c ON c.id = p.category_id
          WHERE p.id = ? AND p.active = 1`,
          )
          .get(input.productId) as Row | undefined,
        "El producto no existe o está inactivo.",
      );
      if (product.combo_definition_json) throw new Error("Los combos deben agregarse con addComboItem.");
      const code = this.priceListCodeForOrder(
        String(order.type) as OrderDto["type"],
      );
      const price = requireRow(
        this.db
          .prepare(
            `SELECT pp.amount_minor, pp.price_list_id FROM product_prices pp
             JOIN price_lists pl ON pl.id = pp.price_list_id WHERE pp.product_id = ? AND pl.code = ?`,
          )
          .get(input.productId, code) as Row | undefined,
        `El producto no tiene precio para ${code}.`,
      );
      const catalogPriceMinor = Number(price.amount_minor);
      const unitPriceMinor = input.unitPriceMinorOverride ?? catalogPriceMinor;
      if (!Number.isSafeInteger(unitPriceMinor) || unitPriceMinor < 0)
        throw new Error("El precio manual no es válido.");
      const priceWasOverridden = unitPriceMinor !== catalogPriceMinor;
      const authorizer = priceWasOverridden
        ? this.authorizePin(input.authorizerPin ?? "", "orders.override_price")
        : null;
      const quantityToAdd = input.quantity ?? 1;
      if (!Number.isInteger(quantityToAdd) || quantityToAdd <= 0) {
        throw new Error("La cantidad debe ser mayor que cero.");
      }
      const timestamp = nowIso();
      const normalizedNotes = input.notes?.trim() || null;

      // Check for existing identical item in the order to aggregate quantity
      const kitchenOptions = kitchenOptionsJson([product]);
      const existingItem = separateLine || Number(order.paid_minor) > 0 ? undefined : this.db
        .prepare(
          `SELECT id, quantity, notes FROM order_items
           WHERE order_id = ?
             AND product_id = ?
             AND unit_price_minor_snapshot = ?
             AND fiscal_vat_snapshot IS ? AND combo_components_json IS NULL
             AND kitchen_options_json IS ?
             AND (SELECT COUNT(*) FROM order_item_modifiers WHERE order_item_id = order_items.id) = 0
             AND (SELECT COUNT(*) FROM order_item_halves WHERE order_item_id = order_items.id) = 0
             AND ((notes IS NULL AND ? IS NULL) OR notes = ?)
           ORDER BY sort_order ASC
           LIMIT 1`,
        )
        .get(
          input.orderId,
          input.productId,
          unitPriceMinor,
          product.vat,
          kitchenOptions,
          normalizedNotes,
          normalizedNotes,
        ) as Row | undefined;

      if (
        String(order.lifecycle_status) === "CONFIRMED" &&
        this.getSettings().stockEnabled &&
        product.stock_minor != null
      ) {
        const required = quantityToAdd * 1000;
        if (Number(product.stock_minor) < required)
          throw new Error(`Stock insuficiente para ${String(product.name)}.`);
        this.db
          .prepare(
            "UPDATE products SET stock_minor = stock_minor - ?, updated_at = ? WHERE id = ?",
          )
          .run(required, timestamp, input.productId);
      }

      let itemId: string;
      if (existingItem) {
        itemId = String(existingItem.id);
        const oldQty = Number(existingItem.quantity);
        const newQty = oldQty + quantityToAdd;
        this.db
          .prepare(
            "UPDATE order_items SET quantity = ?, updated_at = ? WHERE id = ?",
          )
          .run(newQty, timestamp, itemId);
      } else {
        itemId = randomUUID();
        const nextSort = Number(
          (
            this.db
              .prepare(
                "SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM order_items WHERE order_id = ?",
              )
              .get(input.orderId) as Row
          ).next,
        );
        this.db
          .prepare(
            `INSERT INTO order_items(id, order_id, product_id, product_name_snapshot, category_name_snapshot, quantity,
              unit_price_minor_snapshot, price_list_id, notes, sort_order, created_at, updated_at, fiscal_vat_snapshot, kitchen_options_json)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            itemId,
            input.orderId,
            input.productId,
            product.name,
            product.category_name,
            quantityToAdd,
            unitPriceMinor,
            price.price_list_id,
            normalizedNotes,
            nextSort,
            timestamp,
            timestamp,
            product.vat,
            kitchenOptions,
          );
      }

      this.recalculateOrder(input.orderId);
      if (priceWasOverridden) {
        this.audit({
          entityType: "ORDER",
          entityId: input.orderId,
          action: "ORDER_ITEM_PRICE_OVERRIDDEN",
          permission: "orders.override_price",
          reason: "Precio manual al cargar el producto en la mesa",
          before: {
            itemId,
            productId: input.productId,
            unitPriceMinor: catalogPriceMinor,
          },
          after: { itemId, unitPriceMinor },
          authorizerUserId: String(authorizer!.id),
        });
      }
      if (order.printed_at) {
        this.audit({
          entityType: "ORDER",
          entityId: input.orderId,
          action: "ORDER_EDITED_AFTER_PRINT",
          reason: "Producto agregado después de imprimir",
          after: { itemId, productId: input.productId },
        });
      }
      this.event("Order", input.orderId, "OrderUpdated", {
        itemId,
        action: existingItem ? "ITEM_QUANTITY_UPDATED" : "ITEM_ADDED",
        priceWasOverridden,
      });
      return input.orderId;
    };
    return this.db.transaction(() => {
      // A retransmission of the same gesture must not reserve stock twice.
      // Persist just the order id, not a growing copy of the whole ticket.
      const orderId = input.idempotencyKey
        ? this.idempotentTransaction(input.idempotencyKey, input.terminalId, "addOrderItem",
            input.cashSessionId, { operation: "addOrderItem", ...input }, append)
        : append();
      return this.getOrder(orderId);
    })();
  }

  updateOrderItemQuantity(input: UpdateOrderItemQuantityInput): OrderDto {
    const run = this.db.transaction(() => {
      const order = this.editableOrder(input.orderId);
      const item = requireRow(
        this.db
          .prepare("SELECT * FROM order_items WHERE id = ? AND order_id = ?")
          .get(input.itemId, input.orderId) as Row | undefined,
        "No se encontró el producto del pedido.",
      );
      const newQty = input.quantity;
      if (!Number.isInteger(newQty) || newQty <= 0) {
        throw new Error("La cantidad debe ser mayor que cero.");
      }
      const oldQty = Number(item.quantity);
      if (item.combo_components_json) {
        const before = this.getOrder(input.orderId);
        const current = before.items.find((row) => row.id === input.itemId)!;
        const unit = current.unitPriceMinorSnapshot + current.modifiers.reduce((sum, extra) => sum + extra.unitPriceMinorSnapshot, 0);
        assertComboLineAmount(unit, newQty, before.subtotalMinor - current.lineTotalMinor, before.deliveryFeeMinor);
      }
      if (newQty === oldQty) {
        return this.getOrder(input.orderId);
      }
      const delta = newQty - oldQty;
      const timestamp = nowIso();

      if (
        String(order.lifecycle_status) === "CONFIRMED" &&
        this.getSettings().stockEnabled
      ) {
        if (item.product_id && item.combo_components_json) {
          for (const component of JSON.parse(String(item.combo_components_json)) as Array<{productId:string;nameSnapshot:string;quantity:number}>) {
            const product = requireRow(this.db.prepare("SELECT stock_minor FROM products WHERE id=?").get(component.productId) as Row | undefined, "El componente no existe.");
            const amount = delta * component.quantity * 1000;
            if (amount > 0 && product.stock_minor != null && Number(product.stock_minor) < amount) throw new Error(`Stock insuficiente para ${component.nameSnapshot}.`);
            if (product.stock_minor != null) this.db.prepare("UPDATE products SET stock_minor=stock_minor-?,updated_at=? WHERE id=?").run(amount,timestamp,component.productId);
          }
        } else if (item.product_id) {
          const product = requireRow(
            this.db
              .prepare("SELECT stock_minor, name FROM products WHERE id = ?")
              .get(item.product_id) as Row | undefined,
            "El producto no existe.",
          );
          if (delta > 0 && product.stock_minor != null) {
            const required = delta * 1000;
            if (Number(product.stock_minor) < required) {
              throw new Error(
                `Stock insuficiente para ${String(product.name)}.`,
              );
            }
          }
          if (product.stock_minor != null) {
            this.db
              .prepare(
                "UPDATE products SET stock_minor = stock_minor - ?, updated_at = ? WHERE id = ?",
              )
              .run(delta * 1000, timestamp, item.product_id);
          }
        } else {
          const halves = this.db
            .prepare(
              "SELECT product_id FROM order_item_halves WHERE order_item_id = ?",
            )
            .all(input.itemId) as Row[];
          for (const half of halves) {
            const product = requireRow(
              this.db
                .prepare("SELECT stock_minor, name FROM products WHERE id = ?")
                .get(half.product_id) as Row | undefined,
              "El producto no existe.",
            );
            if (delta > 0 && product.stock_minor != null) {
              const required = delta * 500;
              if (Number(product.stock_minor) < required) {
                throw new Error(
                  `Stock insuficiente para ${String(product.name)}.`,
                );
              }
            }
            if (product.stock_minor != null) {
              this.db
                .prepare(
                  "UPDATE products SET stock_minor = stock_minor - ?, updated_at = ? WHERE id = ?",
                )
                .run(delta * 500, timestamp, half.product_id);
            }
          }
        }
      }

      this.db
        .prepare(
          "UPDATE order_items SET quantity = ?, updated_at = ? WHERE id = ? AND order_id = ?",
        )
        .run(newQty, timestamp, input.itemId, input.orderId);

      this.recalculateOrder(input.orderId);

      this.audit({
        entityType: "ORDER_ITEM",
        entityId: input.itemId,
        action: order.printed_at
          ? "ORDER_EDITED_AFTER_PRINT"
          : "ORDER_ITEM_QUANTITY_UPDATED",
        reason: order.printed_at
          ? "Cantidad modificada después de imprimir"
          : undefined,
        before: { orderId: input.orderId, quantity: oldQty },
        after: { orderId: input.orderId, quantity: newQty },
      });

      this.event("Order", input.orderId, "OrderUpdated", {
        itemId: input.itemId,
        action: "ITEM_QUANTITY_UPDATED",
      });

      return this.getOrder(input.orderId);
    });
    return run();
  }

  updateOrderItemPrice(input: UpdateOrderItemPriceInput): OrderDto {
    return this.db.transaction(() => {
      const order = this.getOrder(input.orderId);
      assertOrderAction(order, "EDIT");
      const item = requireRow(
        order.items.find((candidate) => candidate.id === input.itemId),
        "No se encontró el producto del pedido.",
      );
      const { unitPriceMinor } = input;
      assertOrderItemPrice(order, item, unitPriceMinor);
      if (unitPriceMinor === item.unitPriceMinorSnapshot) return order;

      const authorizer = this.authorizePin(
        input.authorizerPin,
        "orders.override_price",
      );
      this.db
        .prepare(
          "UPDATE order_items SET unit_price_minor_snapshot = ?, updated_at = ? WHERE id = ? AND order_id = ?",
        )
        .run(unitPriceMinor, nowIso(), input.itemId, input.orderId);
      this.recalculateOrder(input.orderId);
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: "ORDER_ITEM_PRICE_OVERRIDDEN",
        permission: "orders.override_price",
        reason: order.printedAt
          ? "Precio unitario modificado después de imprimir"
          : "Precio unitario modificado en una línea del pedido",
        before: {
          itemId: input.itemId,
          unitPriceMinor: item.unitPriceMinorSnapshot,
        },
        after: { itemId: input.itemId, unitPriceMinor },
        authorizerUserId: String(authorizer.id),
      });
      this.event("Order", input.orderId, "OrderUpdated", {
        itemId: input.itemId,
        action: "ITEM_PRICE_UPDATED",
      });
      return this.getOrder(input.orderId);
    })();
  }

  updateOrderItemNotes(input: {
    orderId: Id;
    itemId: Id;
    notes: string | null;
  }): OrderDto {
    const run = this.db.transaction(() => {
      this.editableOrder(input.orderId);
      const item = requireRow(
        this.db
          .prepare(
            "SELECT id, notes FROM order_items WHERE id = ? AND order_id = ?",
          )
          .get(input.itemId, input.orderId) as Row | undefined,
        "No se encontró el producto del pedido.",
      );
      const notes = input.notes?.trim() || null;
      if (notes && notes.length > 500)
        throw new Error("Las observaciones admiten hasta 500 caracteres.");
      const before = item.notes == null ? null : String(item.notes);
      this.db
        .prepare(
          "UPDATE order_items SET notes = ?, updated_at = ? WHERE id = ? AND order_id = ?",
        )
        .run(notes, nowIso(), input.itemId, input.orderId);
      this.db
        .prepare(
          "UPDATE orders SET version = version + 1, updated_at = ? WHERE id = ?",
        )
        .run(nowIso(), input.orderId);
      this.audit({
        entityType: "ORDER_ITEM",
        entityId: input.itemId,
        action: "ORDER_ITEM_NOTES_UPDATED",
        before: { orderId: input.orderId, notes: before },
        after: { orderId: input.orderId, notes },
      });
      this.event("Order", input.orderId, "OrderItemNotesUpdated", {
        itemId: input.itemId,
        notes,
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  addHalfAndHalfItem(input: AddHalfAndHalfItemInput): OrderDto {
    const run = this.db.transaction(() => {
      const settings = this.getSettings();
      if (settings.halfAndHalfEnabled === false)
        throw new Error("La opción mitad y mitad está deshabilitada.");
      const quantity = input.quantity ?? 1;
      if (!Number.isSafeInteger(quantity) || quantity < 1)
        throw new Error("La cantidad debe ser un entero positivo.");
      const order = this.editableOrder(input.orderId, true);
      const code = this.priceListCodeForOrder(
        String(order.type) as OrderDto["type"],
      );
      const comboFlags = this.db.prepare("SELECT combo_definition_json FROM products WHERE id IN (?,?)").all(input.firstProductId, input.secondProductId) as Row[];
      if (comboFlags.some((row) => row.combo_definition_json != null)) throw new Error("Los combos no pueden agregarse como mitad y mitad.");
      const productStatement = this.db.prepare(
        `SELECT p.id, p.category_id, p.name, p.print_in_kitchen, p.kitchen_name, c.name AS category_name, pp.amount_minor, pp.price_list_id,
                hg.value AS half_and_half_group,
                (SELECT code FROM fiscal_vat_rules WHERE kind='PRODUCT' AND subject_id=p.id) AS vat
         FROM products p
         JOIN categories c ON c.id = p.category_id
         JOIN product_prices pp ON pp.product_id = p.id
         JOIN price_lists pl ON pl.id = pp.price_list_id
         ${halfAndHalfGroupJoin}
         WHERE p.id = ? AND p.active = 1 AND c.active = 1 AND pl.code = ? AND pl.active = 1`,
      );
      const first = requireRow(
        productStatement.get(input.firstProductId, code) as Row | undefined,
        "La primera variedad no tiene un precio válido.",
      );
      const second = requireRow(
        productStatement.get(input.secondProductId, code) as Row | undefined,
        "La segunda variedad no tiene un precio válido.",
      );
      const group = halfAndHalfGroup(first);
      if (!group || !canCombineHalves(halfAndHalfCandidate(first), halfAndHalfCandidate(second)))
        throw new Error("Elegí dos variedades distintas que pertenezcan al mismo grupo de mitades.");
      const mode = group.pricingMode ?? settings.halfAndHalfPricingMode;
      const basePrice = calculateHalfAndHalfBase(Number(first.amount_minor), Number(second.amount_minor), mode);
      const vat = sharedVat([first.vat, second.vat]);
      const parts = vat==="MIXED" ? sharedPriceParts(basePrice,[first,second].map(p=>({
        name:String(p.name),code:p.vat,weight:Number(p.amount_minor),
      }))) : null;
      const itemId = randomUUID();
      const timestamp = nowIso();
      const nextSort = Number(
        (
          this.db
            .prepare(
              "SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM order_items WHERE order_id = ?",
            )
            .get(input.orderId) as Row
        ).next,
      );
      this.db
        .prepare(
          `INSERT INTO order_items(id, order_id, product_id, product_name_snapshot, category_name_snapshot, quantity,
            unit_price_minor_snapshot, price_list_id, notes, sort_order, created_at, updated_at, half_and_half_group_name_snapshot, fiscal_vat_snapshot, fiscal_parts_json, kitchen_options_json)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          itemId,
          input.orderId,
          halfAndHalfItemName(group.name, String(first.name), String(second.name)),
          first.category_name,
          quantity,
          basePrice,
          first.price_list_id,
          input.notes ?? null,
          nextSort,
          timestamp,
          timestamp,
          group.name,
          vat,
          parts ? JSON.stringify(parts) : null,
          kitchenOptionsJson([first, second]),
        );
      const insertHalf = this.db.prepare(
        `INSERT INTO order_item_halves(id, order_item_id, product_id, position, product_name_snapshot, price_minor_snapshot)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      insertHalf.run(
        randomUUID(),
        itemId,
        first.id,
        "FIRST",
        first.name,
        first.amount_minor,
      );
      insertHalf.run(
        randomUUID(),
        itemId,
        second.id,
        "SECOND",
        second.name,
        second.amount_minor,
      );
      if (
        String(order.lifecycle_status) === "CONFIRMED" &&
        this.getSettings().stockEnabled
      ) {
        const requiredPerHalf = quantity * 500;
        for (const half of [first, second]) {
          const stock = (
            this.db
              .prepare("SELECT stock_minor FROM products WHERE id = ?")
              .get(half.id) as Row
          ).stock_minor;
          if (stock != null) {
            if (Number(stock) < requiredPerHalf)
              throw new Error(`Stock insuficiente para ${String(half.name)}.`);
            this.db
              .prepare(
                "UPDATE products SET stock_minor = stock_minor - ?, updated_at = ? WHERE id = ?",
              )
              .run(requiredPerHalf, timestamp, half.id);
          }
        }
      }
      this.recalculateOrder(input.orderId);
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: order.printed_at
          ? "ORDER_EDITED_AFTER_PRINT"
          : "HALF_AND_HALF_ADDED",
        after: { itemId, groupId: group.id, mode, basePrice },
      });
      this.event("Order", input.orderId, "OrderUpdated", {
        itemId,
        action: "HALF_AND_HALF_ADDED",
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  removeOrderItem(orderId: Id, itemId: Id): OrderDto {
    const run = this.db.transaction(() => {
      const order = this.editableOrder(orderId);
      const item = this.db
        .prepare("SELECT * FROM order_items WHERE id = ? AND order_id = ?")
        .get(itemId, orderId) as Row | undefined;
      if (String(order.lifecycle_status) === "CONFIRMED") {
        const count = Number(
          (
            this.db
              .prepare(
                "SELECT COUNT(*) AS count FROM order_items WHERE order_id = ?",
              )
              .get(orderId) as Row
          ).count,
        );
        if (count <= 1)
          throw new Error(
            "Un pedido confirmado no puede quedar vacío. Cancelalo si ya no corresponde.",
          );
      }
      if (
        item &&
        String(order.lifecycle_status) === "CONFIRMED" &&
        this.getSettings().stockEnabled
      ) {
        if (item.product_id && item.combo_components_json) {
          for (const component of JSON.parse(String(item.combo_components_json)) as Array<{productId:string;quantity:number}>) this.db.prepare("UPDATE products SET stock_minor=stock_minor+?,updated_at=? WHERE id=? AND stock_minor IS NOT NULL").run(Number(item.quantity)*component.quantity*1000,nowIso(),component.productId);
        } else if (item.product_id) {
          this.db
            .prepare(
              "UPDATE products SET stock_minor = stock_minor + ?, updated_at = ? WHERE id = ? AND stock_minor IS NOT NULL",
            )
            .run(Number(item.quantity) * 1000, nowIso(), item.product_id);
        } else {
          const halves = this.db
            .prepare(
              "SELECT product_id FROM order_item_halves WHERE order_item_id = ?",
            )
            .all(itemId) as Row[];
          for (const half of halves)
            this.db
              .prepare(
                "UPDATE products SET stock_minor = stock_minor + ?, updated_at = ? WHERE id = ? AND stock_minor IS NOT NULL",
              )
              .run(Number(item.quantity) * 500, nowIso(), half.product_id);
        }
      }
      // After the DELETE the product and its priced modifiers are no longer recoverable.
      const removed = this.getOrder(orderId).items.find((line) => line.id === itemId);
      const result = this.db
        .prepare("DELETE FROM order_items WHERE id = ? AND order_id = ?")
        .run(itemId, orderId);
      if (!result.changes) throw new Error("La línea del pedido no existe.");
      this.recalculateOrder(orderId);
      this.audit({
        entityType: "ORDER",
        entityId: orderId,
        action: order.printed_at
          ? "ORDER_EDITED_AFTER_PRINT"
          : "ORDER_ITEM_REMOVED",
        reason: order.printed_at
          ? "Producto eliminado después de imprimir"
          : undefined,
        before: {
          itemId, productNameSnapshot: removed?.productNameSnapshot,
          quantity: removed?.quantity, lineTotalMinor: removed?.lineTotalMinor,
        },
      });
      this.event("Order", orderId, "OrderUpdated", {
        itemId,
        action: "ITEM_REMOVED",
      });
      return this.getOrder(orderId);
    });
    return run();
  }

  addOrderItemModifier(input: {
    orderId: Id;
    itemId: Id;
    modifierId: Id;
    scope: "FULL_PIZZA" | "FIRST_HALF" | "SECOND_HALF";
  }): OrderDto {
    const run = this.db.transaction(() => {
      const order = this.editableOrder(input.orderId);
      requireRow(
        this.db
          .prepare("SELECT id FROM order_items WHERE id = ? AND order_id = ?")
          .get(input.itemId, input.orderId),
        "La línea no existe.",
      );
      const modifier = requireRow(
        this.db
          .prepare(`SELECT * FROM modifiers WHERE id = ? AND active = 1`)
          .get(input.modifierId) as Row | undefined,
        "El modificador no existe.",
      );
      const charged = calculateModifierCharge(
        Number(modifier.price_minor),
        input.scope,
      );
      const id = randomUUID();
      this.db
        .prepare(
          `INSERT INTO order_item_modifiers(id, order_item_id, modifier_id, name_snapshot, unit_price_minor_snapshot, scope, fiscal_vat_snapshot)
        VALUES (?, ?, ?, ?, ?, ?, (SELECT code FROM fiscal_vat_rules WHERE kind='MODIFIER' AND subject_id=?))`,
        )
        .run(
          id,
          input.itemId,
          input.modifierId,
          modifier.name,
          charged,
          input.scope,
          input.modifierId,
        );
      this.recalculateOrder(input.orderId);
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: order.printed_at
          ? "ORDER_EDITED_AFTER_PRINT"
          : "ORDER_MODIFIER_ADDED",
        after: { modifierId: id, scope: input.scope, charged },
      });
      this.event("Order", input.orderId, "OrderUpdated", {
        action: "MODIFIER_ADDED",
        modifierId: id,
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  removeOrderItemModifier(orderId: Id, modifierId: Id): OrderDto {
    const run = this.db.transaction(() => {
      this.editableOrder(orderId);
      const result = this.db
        .prepare(
          `DELETE FROM order_item_modifiers WHERE id = ? AND order_item_id IN (SELECT id FROM order_items WHERE order_id = ?)`,
        )
        .run(modifierId, orderId);
      if (!result.changes) throw new Error("El modificador no existe.");
      this.recalculateOrder(orderId);
      this.audit({
        entityType: "ORDER",
        entityId: orderId,
        action: "ORDER_MODIFIER_REMOVED",
        before: { modifierId },
      });
      return this.getOrder(orderId);
    });
    return run();
  }

  applyOrderDiscount(input: {
    orderId: Id;
    mode: "PERCENTAGE" | "FIXED";
    value: number;
    reason: string;
    authorizerPin: string;
  }): OrderDto {
    const run = this.db.transaction(() => {
      const order = this.editableOrder(input.orderId);
      const authorizer = this.orderAuthorizer(
        input.authorizerPin,
        "orders.discount",
      );
      const base =
        Number(order.subtotal_minor) + Number(order.delivery_fee_minor);
      const valueMinor =
        input.mode === "FIXED" ? Math.round(input.value) : input.value;
      const discount = calculateDiscountMinor(base, input.mode, valueMinor);
      const deposit = Number(order.deposit_minor ?? 0);
      const total = Math.max(0, base - discount - deposit);
      this.db
        .prepare(
          `UPDATE orders SET discount_minor = ?, total_minor = ?, payment_status = ?, version = version + 1, updated_at = ? WHERE id = ?`,
        )
        .run(
          discount,
          total,
          paymentStatusFor(total, Number(order.paid_minor), deposit),
          nowIso(),
          input.orderId,
        );
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: "ORDER_DISCOUNT_APPLIED",
        permission: "orders.discount",
        reason: input.reason,
        before: { discountMinor: order.discount_minor },
        after: {
          discountMinor: discount,
          mode: input.mode,
          value: input.value,
        },
        authorizerUserId: String(authorizer.id),
      });
      this.event("Order", input.orderId, "OrderUpdated", {
        action: "DISCOUNT_APPLIED",
        discountMinor: discount,
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  applyOrderDeposit(
    input: Parameters<GastronomyRepository["applyOrderDeposit"]>[0],
  ): OrderDto {
    const run = this.db.transaction(() => {
      const order = this.editableOrder(input.orderId);
      const authorizer = this.authorizePin(input.authorizerPin, [
        "orders.deposit",
        "orders.discount",
      ]);
      const deposit = nonNegativeMoney(input.depositMinor, "seña");
      const base =
        Number(order.subtotal_minor) +
        Number(order.delivery_fee_minor) -
        Number(order.discount_minor);
      const total = Math.max(0, base - deposit);
      const notes = input.notes?.trim() || null;
      this.db
        .prepare(
          `UPDATE orders SET deposit_minor = ?, deposit_notes = ?, total_minor = ?, payment_status = ?,
           delivery_fee_belongs_to_driver = CASE WHEN type = 'DELIVERY' AND ? = 1 THEN COALESCE(delivery_fee_belongs_to_driver, ?) ELSE delivery_fee_belongs_to_driver END,
           version = version + 1, updated_at = ? WHERE id = ?`,
        )
        .run(
          deposit,
          notes,
          total,
          paymentStatusFor(total, Number(order.paid_minor), deposit),
          total === 0 && deposit > 0 ? 1 : 0,
          (this.getSettings().deliveryFeeBelongsToDriver ?? true) ? 1 : 0,
          nowIso(),
          input.orderId,
        );
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: "ORDER_DEPOSIT_APPLIED",
        permission: "orders.deposit",
        reason: notes ? `Seña: ${notes}` : "Seña descontada del pedido",
        before: {
          depositMinor: Number(order.deposit_minor ?? 0),
          depositNotes:
            order.deposit_notes == null ? null : String(order.deposit_notes),
        },
        after: {
          depositMinor: deposit,
          depositNotes: notes,
        },
        authorizerUserId: String(authorizer.id),
      });
      this.event("Order", input.orderId, "OrderUpdated", {
        action: "DEPOSIT_APPLIED",
        depositMinor: deposit,
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  updateOrderStatus(orderId: Id, status: OrderOperationalStatus): OrderDto {
    const run = this.db.transaction(() => {
      const order = this.getOrder(orderId);
      if (status === "CANCELLED")
        throw new Error(
          "Para cancelar un pedido usá la acción Cancelar pedido, que valida pagos, permisos y stock.",
        );
      assertOperationalTransition(order, status);
      if (
        order.type === "DELIVERY" &&
        ["OUT_FOR_DELIVERY", "DELIVERED"].includes(status)
      )
        this.requireActiveDriver(order.driverUserId ?? "");
      assertOrderTransition(order.operationalStatus, status);
      this.db
        .prepare(
          "UPDATE orders SET operational_status = ?, version = version + 1, updated_at = ? WHERE id = ?",
        )
        .run(status, nowIso(), orderId);
      if (status === "DELIVERED" && order.tableId) releaseDiningTableIfEmpty(this.db,order.tableId,nowIso());
      if (status === "DELIVERED")
        this.ensureDeliveryLedger(this.getOrder(orderId));
      this.audit({
        entityType: "ORDER",
        entityId: orderId,
        action: "ORDER_STATUS_CHANGED",
        before: { status: order.operationalStatus },
        after: { status },
      });
      this.event("Order", orderId, "OrderUpdated", {
        operationalStatus: status,
      });
      return this.getOrder(orderId);
    });
    return run();
  }

  assignDeliveryDriver(input: {
    orderId: Id;
    driverUserId: Id | null;
    driverRemunerationMinor?: number | null;
  }): OrderDto {
    const run = this.db.transaction(() => {
      const before = this.getOrder(input.orderId);
      if (before.type !== "DELIVERY")
        throw new Error("Sólo los envíos admiten repartidor.");
      if (["DELIVERED", "CANCELLED"].includes(before.operationalStatus))
        throw new Error(
          "No se puede cambiar el repartidor de un pedido finalizado.",
        );
      if (
        !input.driverUserId &&
        before.operationalStatus === "OUT_FOR_DELIVERY"
      )
        throw new Error(
          "Un pedido en reparto debe conservar un repartidor asignado.",
        );
      if (input.driverUserId) {
        this.requireActiveDriver(input.driverUserId);
      }
      const remuneration = input.driverRemunerationMinor === undefined ? (before.driverRemunerationMinor ?? null) : input.driverRemunerationMinor;
      if (remuneration !== null && (!Number.isSafeInteger(remuneration) || remuneration < 0))
        throw new Error("La remuneración del repartidor debe ser un importe válido.");
      const payChanged = remuneration !== (before.driverRemunerationMinor ?? null);
      if (payChanged && (before.payments.length || before.paidMinor > 0 || before.paymentStatus === "PAID" || before.depositMinor > 0))
        throw new Error("La remuneración sólo se puede cambiar antes del primer cobro.");
      if (before.driverUserId === input.driverUserId && !payChanged) return before;
      const ledger = this.db
        .prepare("SELECT status FROM delivery_ledger WHERE order_id = ?")
        .get(input.orderId) as Row | undefined;
      if (ledger && String(ledger.status) === "SETTLED")
        throw new Error(
          "El envío ya tiene una liquidación rendida. Anulá la liquidación antes de cambiar el repartidor.",
        );
      this.db
        .prepare(
          "UPDATE orders SET driver_user_id = ?, driver_remuneration_minor = ?, version = version + 1, updated_at = ? WHERE id = ?",
        )
        .run(input.driverUserId, remuneration, nowIso(), input.orderId);
      if (ledger)
        this.db
          .prepare(
            "UPDATE delivery_ledger SET driver_user_id = ? WHERE order_id = ?",
          )
          .run(input.driverUserId, input.orderId);
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: input.driverUserId
          ? "DELIVERY_DRIVER_ASSIGNED"
          : "DELIVERY_DRIVER_UNASSIGNED",
        before: { driverUserId: before.driverUserId, driverRemunerationMinor: before.driverRemunerationMinor ?? null },
        after: { driverUserId: input.driverUserId, driverRemunerationMinor: remuneration },
      });
      this.event("Order", input.orderId, "OrderUpdated", {
        driverUserId: input.driverUserId,
        previousDriverUserId: before.driverUserId,
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  payOrder(input: PayOrderInput): OrderDto {
    return this.postOrderPayment(input, false);
  }

  private postOrderPayment(input: PayOrderInput, verifiedQr: boolean, authorizedActorId?: string): OrderDto {
    if (!authorizedActorId) assertPermission(this.currentUser().permissions, "payments.collect");
    const actorId = authorizedActorId ?? this.actorUserId;
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "payOrder",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          const session = this.requireOpenCashSessionRow();
          let order = requireRow(
            this.db
              .prepare("SELECT * FROM orders WHERE id = ?")
              .get(input.orderId) as Row | undefined,
            "El pedido no existe.",
          );
          if (input.expectedOrderVersion !== undefined &&
              (!Number.isSafeInteger(input.expectedOrderVersion) || input.expectedOrderVersion < 0 ||
                Number(order.version) !== input.expectedOrderVersion))
            throw new Error("El pedido cambió. Volvé a abrir el cobro antes de continuar.");
          const splitReceipt = input.split ? validateTableSplitPayment(this.getOrder(input.orderId), input) : undefined;
          const requestedDriverUserId = input.driverUserId;
          if (requestedDriverUserId !== undefined) {
            if (!requestedDriverUserId)
              throw new Error("Seleccioná un repartidor activo.");
            this.assignDeliveryDriver({
              orderId: input.orderId,
              driverUserId: requestedDriverUserId,
            });
            order = requireRow(
              this.db
                .prepare("SELECT * FROM orders WHERE id = ?")
                .get(input.orderId) as Row | undefined,
              "El pedido no existe.",
            );
          }
          assertOrderAction(this.getOrder(input.orderId), "PAY");
          const collectedByDriver = input.collectedByDriver === true;
          if (
            Number(order.paid_minor) > 0 &&
            collectedByDriver !== flag(order.collected_by_driver)
          )
            throw new Error(
              "El pedido ya tiene pagos con otro responsable de cobro; completá con el mismo responsable o devolvé/liquidá esos pagos antes de cambiarlo.",
            );
          if (collectedByDriver) {
            if (String(order.type) !== "DELIVERY")
              throw new Error(
                "Sólo un envío asignado puede marcarse como cobrado por el repartidor.",
              );
            this.requireActiveDriver(String(order.driver_user_id ?? ""));
            if (input.payments.some((payment) => payment.methodCode !== "CASH"))
              throw new Error(
                "El repartidor sólo puede registrar efectivo como cobro contra entrega.",
              );
            if (
              (input.change?.amountMinor ?? 0) > 0 &&
              input.change?.methodCode !== "CASH"
            )
              throw new Error(
                "El vuelto del cobro del repartidor también debe ser en efectivo.",
              );
          }
          const accountPayments = input.payments.filter(
            (payment) => payment.methodCode === "ACCOUNT",
          );
          const customerId =
            input.customerId ??
            (order.customer_id == null ? null : String(order.customer_id));
          if (accountPayments.length) {
            if (!customerId)
              throw new Error(
                "Seleccioná un cliente para usar cuenta corriente.",
              );
            if (order.customer_id && String(order.customer_id) !== customerId)
              throw new Error("El pedido ya está vinculado a otro cliente.");
            const customer = requireRow(
              this.db
                .prepare(
                  "SELECT id, name, phone, active FROM customers WHERE id = ?",
                )
                .get(customerId) as Row | undefined,
              "El cliente no existe.",
            );
            if (!flag(customer.active))
              throw new Error("El cliente está archivado.");
            if (!order.customer_id) {
              this.db
                .prepare(
                  "UPDATE orders SET customer_id = ?, customer_name_snapshot = ?, customer_phone_snapshot = ?, version = version + 1, updated_at = ? WHERE id = ?",
                )
                .run(
                  customerId,
                  customer.name,
                  customer.phone,
                  nowIso(),
                  input.orderId,
                );
            }
            if (accountPayments.length !== 1)
              throw new Error("Usá una sola línea de cuenta corriente.");
          }
          if (!input.payments.length)
            throw new Error("Agregá al menos un medio de pago.");
          for (const payment of input.payments) {
            nonNegativeMoney(payment.amountMinor, "pago");
            if (payment.amountMinor === 0)
              throw new Error(
                "Cada pago debe tener un importe mayor que cero.",
              );
            if (payment.receivedMinor != null)
              nonNegativeMoney(payment.receivedMinor, "efectivo recibido");
          }
          const changeAmountMinor = input.change?.amountMinor ?? 0;
          nonNegativeMoney(changeAmountMinor, "vuelto");
          const allocation = input.payments.reduce(
            (total, payment) => total + payment.amountMinor,
            0,
          );
          if (!splitReceipt) assertPaymentAllocation(
            Number(order.total_minor),
            Number(order.paid_minor),
            allocation,
            changeAmountMinor,
          );
          const methodStatement = this.db.prepare(verifiedQr
            ? "SELECT * FROM payment_methods WHERE code = ? AND code='MP_QR' AND active=0 AND affects_cash=0"
            : "SELECT * FROM payment_methods WHERE code = ? AND active=1 AND code<>'MP_QR'");
          let changeMethod: Row | null = null;
          let incomingCash = 0;
          for (const payment of input.payments) {
            if (payment.methodCode === "CASH") {
              incomingCash += payment.amountMinor;
            }
          }
          // Only change and immediate driver payouts use this balance. Capture it
          // before posting payments so that incoming cash is not counted twice.
          const availableCash = changeAmountMinor > 0 || input.payDriverNow === true
            ? this.cashSessionDto(session).expectedAmountMinor + (input.collectedByDriver ? 0 : incomingCash)
            : 0;
          if (changeAmountMinor > 0) {
            if (accountPayments.length)
              throw new Error(
                "No se puede entregar vuelto de una cuenta corriente.",
              );
            if (!input.change?.methodCode) {
              throw new Error("Indicá el medio de pago para el vuelto.");
            }
            changeMethod = requireRow(
              methodStatement.get(input.change.methodCode) as Row | undefined,
              `El medio de pago para vuelto ${input.change.methodCode} no está disponible.`,
            );
            if (
              flag(changeMethod.affects_cash) &&
              !input.collectedByDriver &&
              changeAmountMinor > availableCash
            ) {
              throw new Error(
                "La caja no tiene efectivo suficiente para entregar este vuelto.",
              );
            }
          }
          const insertPayment = this.db.prepare(
            `INSERT INTO payments(id, order_id, cash_session_id, payment_method_id, amount_minor,
          received_minor, reference, created_by_user_id, created_at, table_split_json, operator_name_snapshot, change_given_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT full_name FROM users WHERE id=?), ?)`,
          );
          const insertMovement = this.db.prepare(
            `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash,
          payment_method_id, order_id, user_id, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          );
          const timestamp = nowIso();
          // Keep the original gross sale and change movements for reconciliation,
          // but never offer the change back as a second refund. Prefer the same
          // tender, even if cash was entered last in a mixed payment.
          let unallocated = changeAmountMinor;
          const changeByLine = input.payments.map(() => 0);
          if (unallocated) {
            for (const sameMethod of [true, false]) {
              for (const [i, part] of input.payments.entries()) {
                if ((part.methodCode === input.change?.methodCode) !== sameMethod) continue;
                changeByLine[i] = Math.min(part.amountMinor, unallocated);
                unallocated -= changeByLine[i]!;
              }
            }
          }
          for (const [index, payment] of input.payments.entries()) {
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
            const method = requireRow(
              methodStatement.get(payment.methodCode) as Row | undefined,
              `El medio de pago ${payment.methodCode} no está disponible.`,
            );
            const paymentId = randomUUID();
            insertPayment.run(
              paymentId,
              input.orderId,
              session.id,
              method.id,
              payment.amountMinor,
              payment.receivedMinor ?? null,
              payment.reference ?? null,
              actorId,
              timestamp,
              splitReceipt ? JSON.stringify(splitReceipt) : null,
              actorId,
              changeByLine[index],
            );
            if (payment.methodCode === "ACCOUNT") {
              this.db
                .prepare(
                  `INSERT INTO customer_account_charges(order_id, customer_id, amount_minor, created_at) VALUES (?, ?, ?, ?)
                ON CONFLICT(order_id) DO UPDATE SET amount_minor = customer_account_charges.amount_minor + excluded.amount_minor`,
                )
                .run(input.orderId, customerId, payment.amountMinor, timestamp);
            }
            insertMovement.run(
              randomUUID(),
              session.id,
              "SALE",
              payment.amountMinor,
              payment.methodCode === "ACCOUNT" || input.collectedByDriver
                ? 0
                : method.affects_cash,
              method.id,
              input.orderId,
              actorId,
              payment.methodCode === "ACCOUNT"
                ? `Venta a cuenta corriente pedido #${String(order.shift_number ?? order.number)}`
                : `Cobro pedido #${String(order.shift_number ?? order.number)}`,
              timestamp,
            );
          }
          if (changeAmountMinor > 0 && changeMethod) {
            insertMovement.run(
              randomUUID(),
              session.id,
              "REFUND",
              changeAmountMinor,
              input.collectedByDriver ? 0 : changeMethod.affects_cash,
              changeMethod.id,
              input.orderId,
              actorId,
              `Vuelto cobro pedido #${String(order.shift_number ?? order.number)} (${String(changeMethod.name)})`,
              timestamp,
            );
          }
          const netPayment = allocation - changeAmountMinor;
          const paidMinor = Number(order.paid_minor) + netPayment;
          const paymentStatus = paymentStatusFor(
            Number(order.total_minor),
            paidMinor,
            Number(order.deposit_minor ?? 0),
          );
          const feeBelongsToDriver =
            order.delivery_fee_belongs_to_driver == null
              ? (this.getSettings().deliveryFeeBelongsToDriver ?? true)
              : flag(order.delivery_fee_belongs_to_driver);
          this.db
            .prepare(
              `UPDATE orders SET paid_minor = ?, payment_status = ?, cash_session_paid_id = ?, collected_by_driver = ?,
           delivery_fee_belongs_to_driver = CASE WHEN type = 'DELIVERY' THEN COALESCE(delivery_fee_belongs_to_driver, ?) ELSE delivery_fee_belongs_to_driver END,
           change_amount_minor = ?, change_method_code = ?,
           version = version + 1, updated_at = ? WHERE id = ?`,
            )
            .run(
              paidMinor,
              paymentStatus,
              session.id,
              input.collectedByDriver ? 1 : 0,
              feeBelongsToDriver ? 1 : 0,
              changeAmountMinor > 0 ? changeAmountMinor : 0,
              changeAmountMinor > 0 && input.change
                ? input.change.methodCode
                : null,
              timestamp,
              input.orderId,
            );
          if (
            paymentStatus === "PAID" &&
            String(order.type) === "DELIVERY" &&
            order.driver_user_id &&
            this.getSettings().deliverySettlementEnabled
          ) {
            const driverCollected = input.collectedByDriver === true;
            const restaurantAmount = Math.max(
              0,
              Number(order.total_minor) - Number(order.delivery_fee_minor),
            );
            const driverPay = driverRemuneration(Number(order.delivery_fee_minor), feeBelongsToDriver, order.driver_remuneration_minor == null ? null : Number(order.driver_remuneration_minor));
            const shouldPayDriverNow =
              input.payDriverNow === true &&
              !driverCollected && driverPay > 0;
            if (shouldPayDriverNow) {
              const cashAfterChange =
                availableCash -
                (changeMethod && flag(changeMethod.affects_cash)
                  ? changeAmountMinor
                  : 0);
              if (driverPay > cashAfterChange) {
                throw new Error(
                  "La caja no tiene efectivo suficiente para pagar el envío al repartidor.",
                );
              }
              insertMovement.run(
                randomUUID(),
                session.id,
                "EXPENSE",
                driverPay,
                1,
                null,
                input.orderId,
                actorId,
                `Pago de envío a repartidor: Pedido #${String(order.shift_number ?? order.number)}`,
                timestamp,
              );
              const ledgerId = randomUUID();
              this.db
                .prepare(
                  `INSERT INTO delivery_ledger(
            id, order_id, driver_user_id, restaurant_amount_minor, delivery_fee_minor,
            direction, amount_due_minor, settled_amount_minor, status, created_at,
            settled_at, settled_by_user_id, settlement_reason
          ) VALUES (?, ?, ?, ?, ?, 'BUSINESS_OWES_DRIVER', ?, ?, 'SETTLED', ?, ?, ?, ?)
          ON CONFLICT(order_id) DO UPDATE SET
            status = 'SETTLED',
            settled_amount_minor = excluded.amount_due_minor,
            settled_at = excluded.settled_at,
            settled_by_user_id = excluded.settled_by_user_id,
            settlement_reason = excluded.settlement_reason`,
                )
                .run(
                  ledgerId,
                  input.orderId,
                  order.driver_user_id,
                  restaurantAmount,
                  order.delivery_fee_minor,
                  driverPay,
                  driverPay,
                  timestamp,
                  timestamp,
                  actorId,
                  `Pagado al cobrar pedido #${String(order.shift_number ?? order.number)}`,
                );
              this.audit({
                entityType: "DELIVERY_LEDGER",
                entityId: ledgerId,
                action: "DELIVERY_SETTLED_ON_PAYMENT",
                reason: `Pagado al cobrar pedido #${String(order.shift_number ?? order.number)}`,
                after: { amountMinor: driverPay },
              });
              this.event("DeliveryLedger", ledgerId, "DeliverySettled", {
                amountMinor: driverPay,
              });
            } else if (String(order.operational_status) === "DELIVERED") {
              const balance = (driverCollected ? Number(order.total_minor) : 0) - driverPay;
              const direction = balance > 0 ? "DRIVER_OWES_BUSINESS" : "BUSINESS_OWES_DRIVER";
              const amountDue = Math.abs(balance);
              if (amountDue > 0)
                this.db
                  .prepare(
                    `INSERT OR IGNORE INTO delivery_ledger(
            id, order_id, driver_user_id, restaurant_amount_minor, delivery_fee_minor,
            direction, amount_due_minor, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                  )
                  .run(
                    randomUUID(),
                    input.orderId,
                    order.driver_user_id,
                    restaurantAmount,
                    order.delivery_fee_minor,
                    direction,
                    amountDue,
                    timestamp,
                  );
            }
          }
          this.audit({
            entityType: "ORDER",
            entityId: input.orderId,
            action: "ORDER_PAID",
            operatorUserId: actorId,
            after: {
              ...(splitReceipt ? { split: splitReceipt, amountMinor: allocation } : {}),
              paidMinor,
              paymentStatus,
              payments: input.payments.map((payment) => payment.methodCode),
            },
          });
          this.event("Order", input.orderId, "OrderPaid", {
            paidMinor,
            paymentStatus,
          }, actorId);
          return this.getOrder(input.orderId);
        });
        return run();
      },
    );
  }

  private reverseDeliverySettlementInTransaction(
    ledgerId: string,
    reason: string,
    authorizerPin: string,
  ) {
    if (!reason.trim())
      throw new Error("La anulación de liquidación requiere un motivo.");
    const session = this.requireOpenCashSessionRow();
    const row = requireRow(
      this.db
        .prepare("SELECT * FROM delivery_ledger WHERE id = ?")
        .get(ledgerId) as Row | undefined,
      "La liquidación no existe.",
    );
    if (String(row.status) !== "SETTLED") return;
    const authorizer = this.authorizePin(authorizerPin, "cash.expense");
    const movementType =
      String(row.direction) === "DRIVER_OWES_BUSINESS" ? "EXPENSE" : "INCOME";
    const timestamp = nowIso();
    const reversalId = randomUUID();
    const originalType = movementType === "EXPENSE" ? "INCOME" : "EXPENSE";
    let originalMovement = this.db
      .prepare(
        `SELECT cm.id, cm.affects_cash, cm.payment_method_id FROM cash_movements cm WHERE cm.order_id = ? AND cm.type = ?
      AND cm.amount_minor = ? AND cm.created_at = ? AND COALESCE(cm.reason,'') NOT LIKE 'Anulación:%'
      AND NOT EXISTS (SELECT 1 FROM cash_movements reversal WHERE reversal.reference_id = cm.id)
      ORDER BY created_at DESC LIMIT 1`,
      )
      .get(
        row.order_id,
        originalType,
        row.settled_amount_minor,
        row.settled_at,
      ) as Row | undefined;
    if (!originalMovement && row.settlement_reason) {
      const driver = this.db
        .prepare("SELECT full_name FROM users WHERE id = ?")
        .get(row.driver_user_id) as Row | undefined;
      const expectedReason = driver
        ? `Liquidación de reparto (${String(driver.full_name)}): ${String(row.settlement_reason)}`
        : `Liquidación de reparto: ${String(row.settlement_reason)}`;
      const legacyCandidates = this.db
        .prepare(
          `SELECT cm.id, cm.affects_cash, cm.payment_method_id FROM cash_movements cm WHERE cm.order_id IS NULL AND cm.type = ?
        AND cm.amount_minor = ? AND cm.created_at = ? AND cm.reason = ?
        AND NOT EXISTS (SELECT 1 FROM cash_movements reversal WHERE reversal.reference_id = cm.id)`,
        )
        .all(
          originalType,
          row.settled_amount_minor,
          row.settled_at,
          expectedReason,
        ) as Row[];
      // A legacy batch may contain indistinguishable movements without order links; fail closed rather than reverse the wrong one.
      if (legacyCandidates.length === 1) originalMovement = legacyCandidates[0];
    }
    if (!originalMovement)
      throw new Error(
        "No se encontró el movimiento original de la liquidación para anularlo.",
      );
    const affectsCash = flag(originalMovement.affects_cash);
    if (
      movementType === "EXPENSE" &&
      affectsCash &&
      Number(row.settled_amount_minor) >
        this.cashSessionDto(session).expectedAmountMinor
    )
      throw new Error(
        "La caja no tiene efectivo suficiente para revertir esta liquidación.",
      );
    this.db
      .prepare(
        `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash, payment_method_id, order_id, user_id, reason, created_at, reference_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        reversalId,
        session.id,
        movementType,
        row.settled_amount_minor,
        affectsCash ? 1 : 0,
        originalMovement.payment_method_id ?? null,
        row.order_id,
        authorizer.id,
        `Anulación de liquidación: ${reason}`,
        timestamp,
        originalMovement.id,
      );
    this.db
      .prepare(
        "UPDATE delivery_ledger SET status = 'PENDING', settled_amount_minor = 0, settled_at = NULL, settled_by_user_id = NULL, settlement_reason = NULL WHERE id = ?",
      )
      .run(ledgerId);
    this.audit({
      entityType: "DELIVERY_LEDGER",
      entityId: ledgerId,
      action: "DELIVERY_SETTLEMENT_REVERSED",
      permission: "cash.expense",
      reason,
      before: { status: "SETTLED" },
      after: { status: "PENDING", reversalMovementId: reversalId },
      authorizerUserId: String(authorizer.id),
    });
  }

  private reduceAccountCharge(orderId: string, amountMinor: number) {
    const charge = requireRow(this.db.prepare(`
      SELECT c.amount_minor, c.adjustment_minor, COALESCE(SUM(a.amount_minor), 0) AS settled_minor
      FROM customer_account_charges c
      JOIN orders o ON o.id = c.order_id AND o.customer_id = c.customer_id
      LEFT JOIN customer_account_allocations a ON a.order_id = c.order_id
      WHERE c.order_id = ? GROUP BY c.order_id
    `).get(orderId) as Row | undefined, "No se encontró el cargo de cuenta corriente asociado.");
    const originalMinor = Number(charge.amount_minor);
    if (originalMinor !== accountPaymentMinor(this.getOrder(orderId)))
      throw new Error("El cargo de cuenta corriente no coincide con los pagos del pedido. Revisá la ficha del cliente.");
    assertAccountReversal({
      amountMinor: originalMinor,
      adjustmentMinor: Number(charge.adjustment_minor),
      settledMinor: Number(charge.settled_minor),
    }, amountMinor);
    // Charges are positive by schema. Payments and their refund/void retain the history.
    if (originalMinor === amountMinor)
      this.db.prepare("DELETE FROM customer_account_charges WHERE order_id = ?").run(orderId);
    else
      this.db.prepare("UPDATE customer_account_charges SET amount_minor = amount_minor - ? WHERE order_id = ?")
        .run(amountMinor, orderId);
  }

  private refundPaymentInTransaction(input: {
    orderId: string;
    paymentId: string;
    amountMinor?: number;
    reason: string;
    authorizer: Row | null;
    authorizerPin?: string;
    skipLedger?: boolean;
  }) {
    const session = this.requireOpenCashSessionRow();
    const order = requireRow(
      this.db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(input.orderId) as Row | undefined,
      "El pedido no existe.",
    );
    if (String(order.operational_status) === "CANCELLED")
      throw new Error("No se puede devolver un pago de un pedido cancelado.");
    const payment = requireRow(
      this.db
        .prepare(
          `SELECT p.*, pm.code AS method_code, pm.affects_cash,
      COALESCE((SELECT SUM(pr.amount_minor) FROM payment_refunds pr WHERE pr.payment_id = p.id), 0) AS refunded_minor
      FROM payments p JOIN payment_methods pm ON pm.id = p.payment_method_id
      WHERE p.id = ? AND p.order_id = ? AND p.voided_at IS NULL`,
        )
        .get(input.paymentId, input.orderId) as Row | undefined,
      "El pago no existe o no pertenece al pedido.",
    );
    const available =
      Number(payment.amount_minor) - Number(payment.change_given_minor) - Number(payment.refunded_minor);
    if (available <= 0) throw new Error("El pago ya fue devuelto.");
    const amountMinor = input.amountMinor ?? available;
    if (payment.table_split_json && amountMinor !== available)
      throw new Error("Anulá el cobro individual completo para liberar sus consumos.");
    if (
      !Number.isSafeInteger(amountMinor) ||
      amountMinor <= 0 ||
      amountMinor > available || amountMinor > Number(order.paid_minor)
    )
      throw new Error(
        "El importe de devolución supera el saldo disponible del pago.",
      );
    if (payment.method_code === "ACCOUNT")
      this.reduceAccountCharge(input.orderId, amountMinor);
    const affectsCash = payment.method_code !== "ACCOUNT" && flag(payment.affects_cash) && !flag(order.collected_by_driver);
    if (affectsCash && amountMinor > this.cashSessionDto(session).expectedAmountMinor)
      throw new Error(
        "La caja no tiene efectivo suficiente para esta devolución. Registrá un ingreso de fondos antes de continuar.",
      );
    const authorizer =
      input.authorizer ??
      this.authorizePin(input.authorizerPin ?? "", "payments.refund");
    const timestamp = nowIso();
    const refundId = randomUUID();
    this.db
      .prepare(
        `INSERT INTO payment_refunds(id, payment_id, order_id, cash_session_id, amount_minor, reason, created_by_user_id, authorized_by_user_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        refundId,
        input.paymentId,
        input.orderId,
        session.id,
        amountMinor,
        input.reason,
        this.mobileActorId ?? this.actorUserId,
        authorizer.id,
        timestamp,
      );
    this.db
      .prepare(
        `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash, payment_method_id, order_id, user_id, reason, created_at)
      VALUES (?, ?, 'REFUND', ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        randomUUID(),
        session.id,
        amountMinor,
        affectsCash ? 1 : 0,
        payment.payment_method_id,
        input.orderId,
        this.mobileActorId ?? this.actorUserId,
        `Devolución pedido #${String(order.shift_number ?? order.number)}: ${input.reason}`,
        timestamp,
      );
    const paidMinor = Math.max(0, Number(order.paid_minor) - amountMinor);
    const paymentStatus = paymentStatusFor(
      Number(order.total_minor),
      paidMinor,
      Number(order.deposit_minor ?? 0),
    );
    this.db
      .prepare(
        "UPDATE orders SET paid_minor = ?, payment_status = ?, version = version + 1, updated_at = ? WHERE id = ?",
      )
      .run(paidMinor, paymentStatus, timestamp, input.orderId);
    const pendingLedger = this.db
      .prepare(
        "SELECT * FROM delivery_ledger WHERE order_id = ? AND status = 'PENDING'",
      )
      .get(input.orderId) as Row | undefined;
    if (pendingLedger) {
      const depositKeepsOrderFunded =
        paymentStatus === "PAID" && Number(order.deposit_minor ?? 0) > 0;
      const delivered = String(order.operational_status) === "DELIVERED";
      if (paidMinor <= 0 && !depositKeepsOrderFunded && !delivered) {
        this.db
          .prepare(
            "DELETE FROM delivery_ledger WHERE order_id = ? AND status = 'PENDING'",
          )
          .run(input.orderId);
      } else {
        const cashRow = this.db
          .prepare(
            `SELECT COALESCE(SUM(p.amount_minor - COALESCE(r.refunded_minor,0)),0) AS amount
          FROM payments p JOIN payment_methods pm ON pm.id = p.payment_method_id AND pm.code = 'CASH'
          LEFT JOIN (SELECT payment_id, SUM(amount_minor) refunded_minor FROM payment_refunds GROUP BY payment_id) r ON r.payment_id = p.id
          WHERE p.order_id = ? AND p.voided_at IS NULL`,
          )
          .get(input.orderId) as Row;
        const cashRemaining = Math.max(0, Number(cashRow.amount));
        const driverOwnsFee =
          order.delivery_fee_belongs_to_driver == null
            ? (this.getSettings().deliveryFeeBelongsToDriver ?? true)
            : flag(order.delivery_fee_belongs_to_driver);
        const fee = Number(order.delivery_fee_minor);
        const driverPay = driverRemuneration(fee, driverOwnsFee, order.driver_remuneration_minor == null ? null : Number(order.driver_remuneration_minor));
        let direction: "DRIVER_OWES_BUSINESS" | "BUSINESS_OWES_DRIVER";
        let amountDue: number;
        if (flag(order.collected_by_driver)) {
          if (delivered) {
            const signedBalance = cashRemaining - driverPay;
            direction =
              signedBalance >= 0
                ? "DRIVER_OWES_BUSINESS"
                : "BUSINESS_OWES_DRIVER";
            amountDue = Math.abs(signedBalance);
          } else {
            direction = "DRIVER_OWES_BUSINESS";
            amountDue = cashRemaining;
          }
        } else {
          direction = "BUSINESS_OWES_DRIVER";
          amountDue = delivered ? driverPay : Math.min(driverPay, Math.max(0, paidMinor));
        }
        if (amountDue <= 0) {
          this.db
            .prepare(
              "DELETE FROM delivery_ledger WHERE order_id = ? AND status = 'PENDING'",
            )
            .run(input.orderId);
        } else {
          this.db
            .prepare(
              "UPDATE delivery_ledger SET direction = ?, restaurant_amount_minor = ?, delivery_fee_minor = ?, amount_due_minor = ? WHERE order_id = ? AND status = 'PENDING'",
            )
            .run(
              direction,
              Math.max(0, Number(order.total_minor) - fee),
              fee,
              amountDue,
              input.orderId,
            );
        }
      }
    }
    this.audit({
      entityType: "PAYMENT",
      entityId: input.paymentId,
      action: "PAYMENT_REFUNDED",
      permission: "payments.refund",
      reason: input.reason,
      before: {
        amountMinor: Number(payment.amount_minor),
        refundedMinor: Number(payment.refunded_minor),
        orderPaidMinor: Number(order.paid_minor),
      },
      after: {
        refundId,
        refundedMinor: Number(payment.refunded_minor) + amountMinor,
        orderPaidMinor: paidMinor,
        paymentStatus,
      },
      authorizerUserId: String(authorizer.id),
    });
    this.event("Payment", input.paymentId, "PaymentRefunded", {
      refundId,
      orderId: input.orderId,
      amountMinor,
    });
  }

  refundPayment(input: RefundPaymentInput): OrderDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "refundPayment",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          const ledger = this.db
            .prepare("SELECT * FROM delivery_ledger WHERE order_id = ?")
            .get(input.orderId) as Row | undefined;
          if (ledger && String(ledger.status) === "SETTLED") {
            if (!input.reverseDeliverySettlement)
              throw new Error(
                "El envío tiene una liquidación rendida; marcá su anulación para continuar.",
              );
            this.reverseDeliverySettlementInTransaction(
              String(ledger.id),
              input.reason.trim(),
              input.authorizerPin,
            );
          }
          const authorizer = this.authorizePin(
            input.authorizerPin,
            "payments.refund",
          );
          this.refundPaymentInTransaction({
            orderId: input.orderId,
            paymentId: input.paymentId,
            amountMinor: input.amountMinor,
            reason: input.reason,
            authorizer,
          });
          return this.getOrder(input.orderId);
        });
        return run();
      },
    );
  }

  reopenOrder(input: ReopenOrderInput): OrderDto {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*")) assertPermission(permissions, "orders.edit");
    const sessionId = String(this.requireOpenCashSessionRow().id);
    if (input.cashSessionId !== undefined && input.cashSessionId !== sessionId)
      throw new Error("El turno de caja cambió. Actualizá el pedido antes de corregirlo.");
    const initial = this.getOrder(input.orderId);
    if (initial.cashSessionCreatedId !== sessionId)
      throw new Error("Sólo podés deshacer el cierre o el cobro en el turno original abierto.");
    // Use the existing sensitive-payments authorization; never persist the PIN
    // in the command receipt or in the audit trail.
    const authorizerId = String(this.authorizePin(input.authorizerPin, "payments.refund").id);
    const undoPayment = input.undoPayment === true;
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "reopenOrder",
      sessionId,
      { operation: "reopenOrder", sessionId, authorizerId, orderId: input.orderId,
        expectedVersion: input.expectedVersion, undoPayment, reason: input.reason },
      () => {
        if (String(this.requireOpenCashSessionRow().id) !== sessionId)
          throw new Error("El turno original ya no está abierto.");
        const order = this.getOrder(input.orderId);
        if (order.version !== input.expectedVersion)
          throw new Error("El pedido cambió. Volvé a abrirlo antes de confirmar.");
        const closed = order.operationalStatus === "DELIVERED";
        if (
          !["DINE_IN", "TAKEAWAY"].includes(order.type) ||
          order.lifecycleStatus !== "CONFIRMED" ||
          order.operationalStatus === "CANCELLED" ||
          (!closed && !(undoPayment && order.reopenedInCashSessionId === sessionId))
        ) throw new Error("Sólo se puede reabrir una mesa o un retiro finalizado, o deshacer el cobro de un pedido ya reabierto.");
        if (order.type === "DINE_IN") {
          const table = this.db.prepare("SELECT active FROM restaurant_tables WHERE id=?").get(order.tableId) as Row | undefined;
          if (!table || !flag(table.active)) throw new Error("La mesa original ya no está disponible.");
          if (this.db.prepare(`SELECT 1 FROM orders WHERE table_id=? AND id<>?
            AND operational_status NOT IN ('DELIVERED','CANCELLED')`).get(order.tableId, order.id))
            throw new Error("La mesa ya tiene otro pedido abierto. No se puede reabrir el anterior.");
        }

        const timestamp = nowIso();
        if (undoPayment) this.voidReopenedOrderPayments(order, sessionId, authorizerId, input.reason, timestamp);
        const status = closed ? "IN_PREPARATION" : order.operationalStatus;
        const edited = this.db.prepare(`UPDATE orders SET operational_status=?, reopened_in_cash_session_id=?,
          paid_minor=?, payment_status=?, cash_session_paid_id=?,
          version=version+1, updated_at=? WHERE id=? AND version=?`)
          .run(status, sessionId, undoPayment ? 0 : order.paidMinor,
            undoPayment ? "UNPAID" : order.paymentStatus, undoPayment ? null : order.cashSessionPaidId,
            timestamp, order.id, input.expectedVersion);
        if (!edited.changes) throw new Error("El pedido cambió. Volvé a abrirlo antes de confirmar.");
        // A legacy ticket has no observed first visit. Reopening it for a
        // correction must not label all its old consumption as a new party.
        if (closed && order.type === "DINE_IN" && order.tableId &&
            this.db.prepare("SELECT 1 FROM dining_service_orders WHERE order_id=? LIMIT 1").get(order.id)) {
          const activeSession = this.requireOpenCashSessionRow();
          attachDiningOrder(this.db,order.id,order.tableId,String(activeSession.business_date),timestamp);
        }
        if (closed) {
          this.audit({
            entityType: "ORDER", entityId: order.id, action: "ORDER_REOPENED",
            permission: "payments.refund", reason: input.reason, authorizerUserId: authorizerId,
            before: { operationalStatus: order.operationalStatus, paidMinor: order.paidMinor },
            after: { operationalStatus: status, paidMinor: undoPayment ? 0 : order.paidMinor, cashSessionId: sessionId },
          });
          this.event("Order", order.id, "OrderReopened", { operationalStatus: status, reason: input.reason });
        }
        return this.getOrder(order.id);
      },
    );
  }

  private voidReopenedOrderPayments(
    order: OrderDto, sessionId: string, authorizerId: string, reason: string, timestamp: string,
  ) {
    if (order.paidMinor <= 0)
      throw new Error("El pedido no tiene cobros vigentes para deshacer.");
    if (order.depositMinor > 0 || (order.changeAmountMinor ?? 0) > 0 ||
      this.db.prepare(`SELECT 1 FROM cash_movements WHERE order_id=? AND type='REFUND'
        AND reason LIKE 'Vuelto cobro pedido #%'`).get(order.id))
      throw new Error("No se puede deshacer desde acá un cobro con seña o vuelto registrado.");
    if (this.db.prepare("SELECT 1 FROM payment_refunds WHERE order_id=?").get(order.id))
      throw new Error("No se puede deshacer desde acá un cobro con devoluciones registradas.");
    const payments = this.db.prepare(`SELECT p.*, pm.code AS method_code FROM payments p
      JOIN payment_methods pm ON pm.id=p.payment_method_id
      WHERE p.order_id=? AND p.voided_at IS NULL ORDER BY p.rowid`).all(order.id) as Row[];
    if (payments.some((p) => p.received_minor != null && Number(p.received_minor) !== Number(p.amount_minor)))
      throw new Error("No se puede deshacer desde acá un cobro con vuelto registrado.");
    if (payments.some((p) => p.cash_session_id !== sessionId) ||
      payments.reduce((sum, p) => sum + Number(p.amount_minor), 0) !== order.paidMinor)
      throw new Error("Este cobro incluye pagos de otro turno o importes que no coinciden.");
    const accountMinor = accountPaymentMinor(order);
    if (accountMinor > 0) this.reduceAccountCharge(order.id, accountMinor);
    const findSale = this.db.prepare(`SELECT cm.id, cm.affects_cash FROM cash_movements cm
      WHERE cm.type='SALE' AND cm.cash_session_id=? AND cm.order_id=?
        AND cm.payment_method_id=? AND cm.amount_minor=? AND cm.created_at=?
        AND NOT EXISTS (SELECT 1 FROM cash_movements rev WHERE rev.reference_id=cm.id)
      ORDER BY cm.rowid LIMIT 1`);
    const insertVoid = this.db.prepare(`INSERT INTO cash_movements
      (id, cash_session_id, type, amount_minor, affects_cash, payment_method_id,
       order_id, user_id, reason, created_at, reference_id)
      VALUES (?, ?, 'SALE_VOID', ?, ?, ?, ?, ?, ?, ?, ?)`);
    const markVoided = this.db.prepare("UPDATE payments SET voided_at=? WHERE id=? AND voided_at IS NULL");
    const register = payments.map((payment) => {
      const original = requireRow(findSale.get(sessionId, order.id, payment.payment_method_id,
        payment.amount_minor, payment.created_at) as Row | undefined,
        "No se pudo identificar el movimiento original. No se deshizo ningún cobro.");
      const movementId = randomUUID();
      insertVoid.run(movementId, sessionId, payment.amount_minor, original.affects_cash,
        payment.payment_method_id, order.id, this.actorUserId, reason, timestamp, original.id);
      markVoided.run(timestamp, payment.id);
      return { paymentId: String(payment.id), amountMinor: Number(payment.amount_minor),
        methodCode: String(payment.method_code), movementId, originalMovementId: String(original.id) };
    });
    this.audit({
      entityType: "ORDER", entityId: order.id, action: "ORDER_PAYMENT_VOIDED",
      permission: "payments.refund", reason, authorizerUserId: authorizerId,
      before: { paidMinor: order.paidMinor, paymentStatus: order.paymentStatus },
      after: { paidMinor: 0, cashSessionId: sessionId, payments: register },
    });
    this.event("Order", order.id, "OrderPaymentVoided", { amountMinor: order.paidMinor, reason, payments: register });
  }

  completeOrder(input: PayOrderInput & { finalStatus: "DELIVERED" }): OrderDto {
    if (input.split) throw new Error("Registrá el cobro individual sin finalizar la mesa.");
    const run = this.db.transaction(() => {
      let order = this.getOrder(input.orderId);
      if (input.expectedOrderVersion !== undefined &&
          (!Number.isSafeInteger(input.expectedOrderVersion) || input.expectedOrderVersion < 0 ||
            order.version !== input.expectedOrderVersion))
        throw new Error("El pedido cambió. Volvé a abrir el cobro antes de continuar.");
      const requestedDriverUserId = input.driverUserId;
      if (requestedDriverUserId !== undefined) {
        if (!requestedDriverUserId)
          throw new Error("Seleccioná un repartidor activo.");
        order = this.assignDeliveryDriver({
          orderId: input.orderId,
          driverUserId: requestedDriverUserId,
        });
      }
      if (order.type === "DELIVERY" && !order.driverUserId)
        throw new Error(
          "Asigná un repartidor al envío antes de completar la entrega.",
        );
      // Assignment has already been validated under this same transaction.
      // The payment command and the entire completion must not share a receipt key.
      const paymentInput = {
        ...input, driverUserId: undefined, expectedOrderVersion: undefined,
        idempotencyKey: input.idempotencyKey ? `complete-pay:${input.idempotencyKey}` : undefined,
      };
      if (order.type === "DELIVERY" && order.paymentStatus !== "PAID") {
        const cashMinor = input.payments
          .filter((payment) => payment.methodCode === "CASH")
          .reduce((sum, payment) => sum + payment.amountMinor, 0);
        const hasNonAccountPrepayment = input.payments.some(
          (payment) =>
            payment.methodCode !== "CASH" && payment.methodCode !== "ACCOUNT",
        );
        if (
          input.collectedByDriver === true &&
          cashMinor > 0 &&
          hasNonAccountPrepayment
        ) {
          throw new Error(
            "Para cobrar y entregar un envío, elegí efectivo contra entrega o un medio anticipado, sin combinarlos.",
          );
        }
        // Cash collection by the driver is explicit. Missing/false means the
        // business receives each tender and records cash normally.
      }
      if (order.lifecycleStatus === "DRAFT")
        order = this.confirmOrder({ orderId: input.orderId });
      if (order.paymentStatus !== "PAID") order = this.payOrder(paymentInput);
      assertOrderAction(order, "DELIVER");
      return this.updateOrderStatus(input.orderId, input.finalStatus);
    });
    if (!input.idempotencyKey) return run();
    // Check the complete command *before* testing whether the order is still
    // assignable: after a lost IPC response the order is already delivered.
    let result: OrderDto | undefined;
    const orderId = this.idempotentTransaction(
      input.idempotencyKey, input.terminalId, "completeOrder", input.cashSessionId,
      { operation: "completeOrder", input }, () => {
        result = run();
        return result.id;
      },
    );
    return result ?? this.getOrder(orderId);
  }

  cancelOrder(input: CancelOrderInput): OrderDto {
    const run = this.db.transaction(() => {
      const order = requireRow(
        this.db
          .prepare("SELECT * FROM orders WHERE id = ?")
          .get(input.orderId) as Row | undefined,
        "El pedido no existe.",
      );
      const current = this.getOrder(input.orderId);
      assertOrderAction(current, "CANCEL");
      const authorizer = this.orderAuthorizer(
        input.authorizerPin,
        "orders.cancel",
      );
      if (current.paidMinor > 0) {
        const permissions = this.currentUser().permissions;
        if (!permissions.includes("*")) assertPermission(permissions, "payments.collect");
        const refundAuthorizer = this.authorizePin(input.authorizerPin, "payments.refund");
        if (this.db.prepare("SELECT 1 FROM delivery_ledger WHERE order_id = ? AND status = 'SETTLED'").get(current.id))
          throw new Error("Revertí primero la liquidación del repartidor para poder cancelar el pedido.");
        for (const payment of current.payments) {
          if (payment.methodCode !== "ACCOUNT" || !payment.refundableMinor) continue;
          this.refundPaymentInTransaction({
            orderId: current.id,
            paymentId: payment.id,
            reason: input.reason,
            authorizer: refundAuthorizer,
          });
        }
      }
      if (
        this.getSettings().stockEnabled &&
        String(order.lifecycle_status) === "CONFIRMED"
      ) {
        const items = this.db
          .prepare("SELECT * FROM order_items WHERE order_id = ?")
          .all(input.orderId) as Row[];
        for (const item of items) {
          if (item.product_id && item.combo_components_json) {
            for (const component of JSON.parse(String(item.combo_components_json)) as Array<{productId:string;quantity:number}>) this.db.prepare("UPDATE products SET stock_minor=stock_minor+?,updated_at=? WHERE id=? AND stock_minor IS NOT NULL").run(Number(item.quantity)*component.quantity*1000,nowIso(),component.productId);
          } else if (item.product_id) {
            this.db
              .prepare(
                "UPDATE products SET stock_minor = stock_minor + ?, updated_at = ? WHERE id = ? AND stock_minor IS NOT NULL",
              )
              .run(Number(item.quantity) * 1000, nowIso(), item.product_id);
          } else {
            const halves = this.db
              .prepare(
                "SELECT product_id FROM order_item_halves WHERE order_item_id = ?",
              )
              .all(item.id) as Row[];
            for (const half of halves)
              this.db
                .prepare(
                  "UPDATE products SET stock_minor = stock_minor + ?, updated_at = ? WHERE id = ? AND stock_minor IS NOT NULL",
                )
                .run(Number(item.quantity) * 500, nowIso(), half.product_id);
          }
        }
      }
      this.db
        .prepare(
          `UPDATE orders SET operational_status = 'CANCELLED', cancelled_at = ?, cancellation_reason = ?,
           version = version + 1, updated_at = ? WHERE id = ?`,
        )
        .run(nowIso(), input.reason, nowIso(), input.orderId);
      if (order.table_id != null) releaseDiningTableIfEmpty(this.db,String(order.table_id),nowIso());
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: "ORDER_CANCELLED",
        permission: "orders.cancel",
        reason: input.reason,
        before: { status: order.operational_status },
        after: { status: "CANCELLED" },
        authorizerUserId: String(authorizer.id),
      });
      this.event("Order", input.orderId, "OrderCancelled", {
        reason: input.reason,
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  changeOrderTable(input: ChangeOrderTableInput): OrderDto {
    const run = this.db.transaction(() => {
      const order = requireRow(
        this.db
          .prepare("SELECT * FROM orders WHERE id = ?")
          .get(input.orderId) as Row | undefined,
        "El pedido no existe.",
      );
      if (
        ["DELIVERED", "CANCELLED"].includes(String(order.operational_status))
      ) {
        throw new Error("El pedido ya no admite modificaciones.");
      }
      const targetTable = requireRow(
        this.db
          .prepare(
            "SELECT * FROM restaurant_tables WHERE id = ? AND active = 1",
          )
          .get(input.targetTableId) as Row | undefined,
        "La mesa de destino no existe o está inactiva.",
      );
      if (String(order.table_id) === String(input.targetTableId)) {
        throw new Error("El pedido ya se encuentra en esa mesa.");
      }
      const occupied = this.db
        .prepare(
          "SELECT id FROM orders WHERE table_id = ? AND operational_status NOT IN ('DELIVERED','CANCELLED')",
        )
        .get(input.targetTableId) as Row | undefined;
      if (occupied) {
        throw new Error("La mesa de destino ya está ocupada.");
      }
      const authorizer = this.orderAuthorizer(input.authorizerPin, "orders.edit");

      const previousTableId =
        order.table_id == null ? null : String(order.table_id);
      let previousTableNumber: number | null = null;
      if (previousTableId) {
        const prevTableRow = this.db
          .prepare("SELECT number FROM restaurant_tables WHERE id = ?")
          .get(previousTableId) as Row | undefined;
        if (prevTableRow) {
          previousTableNumber = Number(prevTableRow.number);
        }
      }

      const timestamp = nowIso();
      this.db
        .prepare(
          `UPDATE orders SET table_id = ?, type = 'DINE_IN', version = version + 1, updated_at = ? WHERE id = ?`,
        )
        .run(input.targetTableId, timestamp, input.orderId);
      const oldStillOccupied = previousTableId ? this.db.prepare(`SELECT 1 FROM orders WHERE table_id=? AND id<>?
        AND operational_status NOT IN ('DELIVERED','CANCELLED') LIMIT 1`).get(previousTableId,input.orderId) : null;
      const sourceService = previousTableId ? this.db.prepare("SELECT id FROM dining_services WHERE table_id=? AND status='OPEN'").get(previousTableId) as Row | undefined : undefined;
      if (sourceService && !oldStillOccupied) {
        if (order.type === "DINE_IN") {
          this.db.prepare("UPDATE dining_services SET table_id=? WHERE id=?").run(input.targetTableId,sourceService.id);
          this.db.prepare("UPDATE orders SET dining_service_id=? WHERE id=?").run(sourceService.id,input.orderId);
        } else {
          const activeSession = requireRow(this.getOpenCashSessionRow(),"No hay una caja abierta para registrar la ocupación.");
          attachDiningOrder(this.db,input.orderId,input.targetTableId,String(activeSession.business_date),timestamp);
        }
      } else if (sourceService || order.type !== "DINE_IN") {
        if (previousTableId && sourceService) releaseDiningTableIfEmpty(this.db,previousTableId,timestamp);
        const activeSession = requireRow(this.getOpenCashSessionRow(),"No hay una caja abierta para registrar la ocupación.");
        attachDiningOrder(this.db,input.orderId,input.targetTableId,String(activeSession.business_date),timestamp);
      }

      const reason = input.reason?.trim() || "Cambio de mesa";
      this.audit({
        entityType: "ORDER",
        entityId: input.orderId,
        action: "ORDER_TABLE_CHANGED",
        permission: "orders.edit",
        reason,
        before: {
          tableId: previousTableId,
          tableNumber: previousTableNumber,
        },
        after: {
          tableId: String(targetTable.id),
          tableNumber: Number(targetTable.number),
        },
        authorizerUserId: String(authorizer.id),
      });
      this.event("Order", input.orderId, "OrderTableChanged", {
        fromTableId: previousTableId,
        fromTableNumber: previousTableNumber,
        toTableId: String(targetTable.id),
        toTableNumber: Number(targetTable.number),
        reason,
      });
      return this.getOrder(input.orderId);
    });
    return run();
  }

  private hasPrintedDocument(orderId: string, kind: string, paymentId?: string) {
    return !!this.db.prepare(
      "SELECT 1 FROM print_jobs WHERE order_id=? AND kind=? AND payment_id IS ? AND status='PRINTED' LIMIT 1",
    ).get(orderId, kind, paymentId ?? null);
  }

  private assertNoFailedKitchenChanges(orderId: string) {
    const failed = this.db.prepare(`
      SELECT 1 FROM print_jobs
      WHERE order_id=? AND kind='KITCHEN_ORDER' AND status='FAILED'
        AND json_extract(kitchen_snapshot_json, '$.order.kitchenPrintScope')='CHANGES'
      LIMIT 1`).get(orderId);
    if (failed)
      throw new Error("Hay una modificación pendiente. Reintentala o confirmá que salió desde caja antes de imprimir otra comanda.");
  }

  private checkMobileKitchenQueue(orderId: string, print: boolean) {
    const unresolved = this.db.prepare(`SELECT 1 FROM waiter_batches b JOIN print_jobs j ON j.id=b.print_job_id
      WHERE b.order_id=? AND j.status='FAILED' LIMIT 1`).get(orderId);
    if (unresolved) throw new Error("Hay una comanda móvil fallida. Reintentala o resolvela desde la caja antes de enviar otra tanda.");
    if (print) this.assertNoFailedKitchenChanges(orderId);
    if (this.db.prepare("SELECT id FROM print_jobs WHERE order_id=? AND kind='KITCHEN_ORDER' AND status IN ('QUEUED','RECOVERING') LIMIT 1").get(orderId))
      throw new Error("La comanda anterior todavía se está imprimiendo. Esperá y volvé a enviar la tanda.");
  }

  private mobileKitchenBatch(before: OrderDto | null, order: OrderDto, complete: boolean) {
    const oldItems = new Map((before?.items ?? []).map(item => [item.id, item]));
    const additions = order.items.flatMap(item => {
      const quantity = item.quantity - (oldItems.get(item.id)?.quantity ?? 0);
      if (quantity <= 0) return [];
      return [{ ...item, quantity, lineTotalMinor: Math.round(item.lineTotalMinor * quantity / item.quantity) }];
    });
    if (!additions.length) throw new Error("No se detectaron líneas nuevas para imprimir.");
    const printable = kitchenItems(additions);
    const quantities = complete ? Object.fromEntries(kitchenItems(order.items).map(item => [item.id, item.quantity]))
      : { ...(order.kitchenPrintedQuantities ?? {}) };
    if (!complete) for (const item of printable) quantities[item.id] = (quantities[item.id] ?? 0) + item.quantity;
    return { batchOrder: { ...order, items: printable, kitchenChanges: undefined }, quantities };
  }

  private queueMobileKitchenPrint(snapshot: KitchenSnapshot) {
    const kitchen = this.getSettings().printing.kitchen;
    const jobId = randomUUID();
    this.db.prepare(`INSERT INTO print_jobs(id,order_id,kind,status,printer_name,copies,created_at,kitchen_snapshot_json)
      VALUES(?,?,'KITCHEN_ORDER','QUEUED',?,?,?,?)`).run(jobId, snapshot.order.id, kitchen.deviceName, kitchen.copies, nowIso(), JSON.stringify(snapshot));
    return jobId;
  }

  // A mobile batch sends only its own lines. Preserve other preparations, even
  // if the cashier has since removed or edited them without notifying kitchen.
  private waiterAdditionSnapshot(
    batch: OrderDto, quantities: Record<string, number>, isReprint: boolean,
  ): KitchenSnapshot {
    const prior = this.db.prepare(
      "SELECT kitchen_snapshot_json FROM print_jobs WHERE order_id=? AND kind='KITCHEN_ORDER' AND status='PRINTED' ORDER BY rowid DESC LIMIT 1",
    ).get(batch.id) as Row | undefined;
    const snapshot = prior?.kitchen_snapshot_json == null
      ? null : JSON.parse(String(prior.kitchen_snapshot_json)) as KitchenSnapshot;
    const previous = snapshot && readKitchenBaseline(snapshot);
    const order = { ...batch, kitchenChanges: undefined, kitchenPrintScope: "ADDED" as const, isReprint };
    if (prior && !previous) return { order, quantities, baseline: null };
    if (isReprint && previous && snapshot)
      return { order, quantities: snapshot.quantities, baseline: previous };
    const items = new Map(previous?.items.map(item => [item.id, item]));
    for (const item of batch.items) {
      const old = items.get(item.id);
      const quantity = quantities[item.id] ?? item.quantity;
      if (old && quantity > old.quantity && !sameKitchenPreparation(old, item))
        throw new Error("Hay una preparación pendiente de modificación. Imprimila desde caja antes de sumar otra tanda.");
      items.set(item.id, { ...(old ?? item), quantity });
    }
    return { order, quantities, baseline: {
      revision: previous?.revision ?? 0, items: [...items.values()], notes: previous ? previous.notes : batch.notes,
    } };
  }

  queuePrint(
    orderId: Id,
    kind: "KITCHEN_ORDER" | "CUSTOMER_BILL",
    kitchenScope: KitchenPrintScope = "FULL",
    paymentId?: Id,
  ) {
    const run = this.db.transaction(() => {
      const order = this.getOrder(orderId);
      if (paymentId !== undefined && (kind !== "CUSTOMER_BILL" || order.type !== "DINE_IN" ||
          !order.payments.some(p => p.id === paymentId && p.split && p.refundableMinor > 0)))
        throw new Error("El comprobante individual requiere un cobro vigente de la mesa.");
      assertOrderAction(
        order,
        kind === "KITCHEN_ORDER" ? "PRINT_KITCHEN" : "PRINT_BILL",
      );
      const activeJob = this.db
        .prepare(
          `SELECT id FROM print_jobs
           WHERE order_id = ? AND kind = ? AND status IN ('QUEUED','RECOVERING')
           LIMIT 1`,
        )
        .get(orderId, kind) as Row | undefined;
      if (activeJob)
        throw new Error(
          "Ya hay una impresión de este tipo en curso. Esperá el resultado o reanudá el trabajo pendiente.",
        );
      if (kind === "KITCHEN_ORDER" && this.db.prepare(`SELECT 1 FROM waiter_batches b JOIN print_jobs j ON j.id=b.print_job_id
        WHERE b.order_id=? AND j.status='FAILED' LIMIT 1`).get(orderId))
        throw new Error("Hay una comanda móvil fallida. Reintentala o resolvela antes de emitir otra impresión.");
      const jobId = randomUUID();
      if (kind === "CUSTOMER_BILL" && kitchenScope !== "FULL")
        throw new Error("La cuenta del cliente sólo admite impresión completa.");
      if (kind === "KITCHEN_ORDER") this.assertNoFailedKitchenChanges(orderId);
      const isReprint = kitchenScope === "FULL" && this.hasPrintedDocument(orderId, kind, paymentId);
      const kitchenSnapshot = kind === "KITCHEN_ORDER"
        ? JSON.stringify(captureKitchenPrint(order, kitchenScope, isReprint))
        : null;
      const settings = this.getSettings();
      const profile =
        kind === "KITCHEN_ORDER"
          ? settings.printing.kitchen
          : settings.printing.bill;
      this.db
        .prepare(
          `INSERT INTO print_jobs(id, order_id, kind, status, printer_name, copies, created_at, kitchen_snapshot_json, bill_content_hash, payment_id)
           VALUES (?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          jobId,
          orderId,
          kind,
          profile.deviceName || null,
          profile.copies,
          nowIso(),
          kitchenSnapshot,
          kind === "CUSTOMER_BILL" && !paymentId && order.tableId ? billHash(order) : null,
          paymentId ?? null,
        );
      this.audit({
        entityType: "ORDER",
        entityId: orderId,
        action: isReprint ? "ORDER_REPRINT_QUEUED" : "ORDER_PRINT_QUEUED",
        permission: isReprint ? "orders.reprint" : undefined,
        after: {
          jobId,
          kind,
          ...(paymentId ? { paymentId } : {}),
          ...(kind === "KITCHEN_ORDER" ? { kitchenScope } : {}),
          ...(kitchenScope === "CHANGES" ? { kitchenRevision: order.kitchenChanges?.revision } : {}),
          successfulPrintsBefore: order.printCount,
          attemptNumber: (order.printAttemptCount ?? 0) + 1,
          printerName: profile.deviceName || null,
          copies: profile.copies,
        },
      });
      return { jobId, status: "QUEUED" };
    });
    return run();
  }

  getPrintOrder(jobId: Id): OrderDto {
    const job = requireRow(
      this.db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as Row | undefined,
      "El trabajo de impresión no existe.",
    );
    if (job.kitchen_snapshot_json == null) return {
      ...this.getOrder(String(job.order_id)),
      ...(job.payment_id ? { receiptPaymentId: String(job.payment_id) } : {}),
      isReprint: this.hasPrintedDocument(String(job.order_id), String(job.kind), job.payment_id ? String(job.payment_id) : undefined),
    };
    const snapshot = JSON.parse(String(job.kitchen_snapshot_json)) as {
      order: OrderDto;
      quantities: Record<string, number>;
    };
    return snapshot.order;
  }

  markPrintJob(jobId: Id, status: "PRINTED" | "FAILED", error?: string, ticket?: OrderDto) {
    this.resolvePrintJob(jobId, status, error, false, ticket);
  }

  confirmPrintReceived(jobId: Id) {
    assertPermission(this.currentUser().permissions, "orders.reprint");
    this.resolvePrintJob(jobId, "PRINTED", undefined, true);
  }

  private resolvePrintJob(jobId: Id, status: "PRINTED" | "FAILED", error: string | undefined, manual: boolean, ticket?: OrderDto) {
    const run = this.db.transaction(() => {
      const job = requireRow(
        this.db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as
          Row | undefined,
        "El trabajo de impresión no existe.",
      );
      const allowed = manual ? ["QUEUED", "FAILED"] : ["QUEUED", "RECOVERING"];
      if (!allowed.includes(String(job.status)))
        throw new Error("El intento de impresión ya fue resuelto o está en curso.");
      // A negative driver result has already counted the attempt. A crash
      // before the callback has not. Neither case sends anything again.
      const increment = manual && job.status === "FAILED" ? 0 : 1;
      const attempt = Number(job.attempts) + increment;
      const timestamp = nowIso();
      // A retry may use newer items. Use what the driver received, not a
      // second read after an asynchronous print or a cancelled preview.
      const hash = job.kind === "CUSTOMER_BILL" && !job.payment_id && ticket?.tableId && ticket.id === job.order_id
        ? billHash(ticket) : job.bill_content_hash;
      this.db
        .prepare(
          `UPDATE print_jobs SET status = ?, attempts = ?, last_error = ?, bill_content_hash = ?,
           printed_at = CASE WHEN ? = 'PRINTED' THEN ? ELSE NULL END WHERE id = ?`,
        )
        .run(status, attempt, error ?? null, hash, status, timestamp, jobId);
      // A guest receipt has its own print job. It is not a print of the order.
      if (!job.payment_id) this.db
        .prepare(
          `UPDATE orders
           SET print_attempt_count = print_attempt_count + ?,
               print_count = print_count + CASE WHEN ? = 'PRINTED' THEN 1 ELSE 0 END,
               printed_at = CASE
                 WHEN ? = 'PRINTED' THEN COALESCE(printed_at, ?)
                 ELSE printed_at
               END
           WHERE id = ?`,
        )
        .run(increment, status, status, timestamp, job.order_id);
      this.audit({
        entityType: "PRINT_JOB",
        entityId: jobId,
        action: manual ? "PRINT_RECEIPT_CONFIRMED" : status === "PRINTED" ? "PRINT_SUCCEEDED" : "PRINT_FAILED",
        ...(manual ? { permission: "orders.reprint", before: { status: job.status, error: job.last_error } } : {}),
        after: {
          orderId: job.order_id,
          kind: job.kind,
          attempt,
          error: error ?? null,
        },
      });
      this.event("PrintJob", jobId, "PrintAttemptResolved", {
        orderId: job.order_id,
        status,
        attempt,
        ...(job.status === "RECOVERING" ? { recovered: true } : {}),
        ...(manual ? { confirmedByOperator: true } : {}),
      });
    });
    run();
  }

  discardPrintJob(jobId: Id, previousStatus?: "FAILED" | "QUEUED") {
    // Closing a retry preview is not proof that the original ticket was never sent.
    if (previousStatus) {
      const restored = this.db.prepare("UPDATE print_jobs SET status=? WHERE id=? AND status='RECOVERING'")
        .run(previousStatus, jobId);
      if (restored.changes !== 1) throw new Error("El intento de impresión ya fue resuelto.");
      return;
    }
    const result = this.db
      .prepare(
        `DELETE FROM print_jobs
         WHERE id = ? AND status = 'QUEUED'`,
      )
      .run(jobId);
    if (result.changes !== 1)
      throw new Error("El intento de impresión ya fue resuelto.");
  }

  preparePrintRetry(jobId: Id) {
    const run = this.db.transaction(() => {
      const job = requireRow(
        this.db.prepare("SELECT * FROM print_jobs WHERE id = ?").get(jobId) as
          Row | undefined,
        "El trabajo de impresión no existe.",
      );
      if (!["FAILED", "QUEUED"].includes(String(job.status)))
        throw new Error(
          "Sólo se puede reintentar una impresión fallida o pendiente.",
        );
      if (job.kind === "KITCHEN_ORDER" && job.kitchen_snapshot_json == null) {
        const order = this.getOrder(String(job.order_id));
        this.db.prepare("UPDATE print_jobs SET kitchen_snapshot_json = ? WHERE id = ?")
          .run(JSON.stringify(captureKitchenPrint(order, "FULL", this.hasPrintedDocument(order.id, "KITCHEN_ORDER"))), jobId);
      }
      const claimed = this.db
        .prepare(
          `UPDATE print_jobs SET status = 'RECOVERING'
           WHERE id = ? AND status IN ('FAILED','QUEUED')`,
        )
        .run(jobId);
      if (claimed.changes !== 1)
        throw new Error(
          "Otro proceso ya está reanudando esta impresión. Esperá su resultado.",
        );
      this.audit({
        entityType: "PRINT_JOB",
        entityId: jobId,
        action:
          String(job.status) === "QUEUED"
            ? "PRINT_QUEUED_RECOVERED"
            : "PRINT_RETRY_QUEUED",
        permission: "orders.reprint",
        after: {
          orderId: job.order_id,
          kind: job.kind,
          attempt: Number(job.attempts) + 1,
        },
      });
      return {
        jobId,
        orderId: String(job.order_id),
        kind: String(job.kind) as PrintJobDto["kind"],
        status: "RECOVERING",
        previousStatus: job.status as "FAILED" | "QUEUED",
      };
    });
    return run();
  }

  private customerDtos(rows: Row[]): CustomerDto[] {
    if (!rows.length) return [];
    const ids = rows.map((row) => String(row.id));
    const addresses = this.db
      .prepare(
        `SELECT * FROM customer_addresses
         WHERE customer_id IN (${ids.map(() => "?").join(",")})
         ORDER BY is_default DESC, created_at`,
      )
      .all(...ids) as Row[];
    const addressesByCustomer = new Map<string, Row[]>();
    for (const address of addresses) {
      const customerId = String(address.customer_id);
      const current = addressesByCustomer.get(customerId) ?? [];
      current.push(address);
      addressesByCustomer.set(customerId, current);
    }
    const debts = this.db
      .prepare(
        `SELECT c.customer_id,
                COALESCE(SUM(c.amount_minor + c.adjustment_minor - COALESCE((
                  SELECT SUM(a.amount_minor)
                  FROM customer_account_allocations a
                  WHERE a.order_id = c.order_id
                ), 0)), 0) AS outstanding_minor
         FROM customer_account_charges c
         WHERE c.customer_id IN (${ids.map(() => "?").join(",")})
         GROUP BY c.customer_id`,
      )
      .all(...ids) as Row[];
    const debtByCustomer = new Map<string, number>();
    for (const debt of debts) {
      debtByCustomer.set(
        String(debt.customer_id),
        Math.max(0, Number(debt.outstanding_minor)),
      );
    }
    const statsRows = this.db
      .prepare(
        `SELECT customer_id,
                COUNT(*) AS order_count,
                COALESCE(SUM(total_minor), 0) AS total_spent_minor,
                COALESCE(SUM(paid_minor), 0) AS total_paid_minor,
                MAX(created_at) AS last_order_at,
                SUM(CASE WHEN operational_status NOT IN ('DELIVERED', 'CANCELLED') THEN 1 ELSE 0 END) AS pending_count
         FROM orders
         WHERE customer_id IN (${ids.map(() => "?").join(",")})
           AND lifecycle_status = 'CONFIRMED'
           AND operational_status <> 'CANCELLED'
         GROUP BY customer_id`,
      )
      .all(...ids) as Row[];
    const statsByCustomer = new Map<
      string,
      {
        orderCount: number;
        totalSpentMinor: number;
        totalPaidMinor: number;
        lastOrderAt: string | null;
        pendingCount: number;
      }
    >();
    for (const row of statsRows) {
      statsByCustomer.set(String(row.customer_id), {
        orderCount: Number(row.order_count),
        totalSpentMinor: Number(row.total_spent_minor),
        totalPaidMinor: Number(row.total_paid_minor),
        lastOrderAt:
          row.last_order_at == null ? null : String(row.last_order_at),
        pendingCount: Number(row.pending_count),
      });
    }
    return rows.map((row) => {
      const stats = statsByCustomer.get(String(row.id));
      return {
        id: String(row.id),
        name: String(row.name),
        phone: String(row.phone),
        notes: row.notes == null ? null : String(row.notes),
        preferences: row.preferences == null ? null : String(row.preferences),
        tags: jsonStringArray(row.tags_json),
        preferredPaymentMethodCode:
          row.preferred_payment_method_code == null
            ? null
            : String(row.preferred_payment_method_code),
        active: row.active == null ? true : flag(row.active),
        mergedIntoCustomerId:
          row.merged_into_customer_id == null
            ? null
            : String(row.merged_into_customer_id),
        updatedAt: String(row.updated_at),
        outstandingMinor: debtByCustomer.get(String(row.id)) ?? 0,
        orderCount: stats?.orderCount ?? 0,
        totalPaidMinor: stats?.totalPaidMinor ?? 0,
        totalSpentMinor: stats?.totalSpentMinor ?? 0,
        lastOrderAt: stats?.lastOrderAt ?? null,
        pendingCount: stats?.pendingCount ?? 0,
        addresses: (addressesByCustomer.get(String(row.id)) ?? []).map(
          (address) => ({
            id: String(address.id),
            label: String(address.label),
            isDefault: flag(address.is_default),
            address: String(address.address),
            notes: address.notes == null ? null : String(address.notes),
            deliveryFeeMinor: Number(address.delivery_fee_minor),
          }),
        ),
      };
    });
  }

  private customerDto(row: Row): CustomerDto {
    return this.customerDtos([row])[0]!;
  }

  private validateCustomerInput(input: {
    name: string;
    phone: string;
    notes?: string | null;
    preferences?: string | null;
    tags?: string[];
    preferredPaymentMethodCode?: string | null;
    expectedUpdatedAt?: string;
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
    if (phone.length > 40 || normalizePhone(phone).length < 6)
      throw new Error("Ingresá un teléfono válido de hasta 40 caracteres.");
    if ((input.notes?.trim().length ?? 0) > 1_000)
      throw new Error("Las notas del cliente admiten hasta 1000 caracteres.");
    if ((input.preferences?.trim().length ?? 0) > 1_000)
      throw new Error("Las preferencias admiten hasta 1000 caracteres.");
    const tags = [
      ...new Set((input.tags ?? []).map((tag) => tag.trim())),
    ].filter(Boolean);
    if (tags.length > 12 || tags.some((tag) => tag.length > 30))
      throw new Error("Usá hasta 12 etiquetas de 30 caracteres como máximo.");
    if (input.preferredPaymentMethodCode) {
      const method = this.db
        .prepare("SELECT 1 FROM payment_methods WHERE code = ? AND active = 1")
        .get(input.preferredPaymentMethodCode);
      if (!method)
        throw new Error("El medio de pago preferido no está activo.");
    }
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

  searchCustomers(query: string): CustomerDto[] {
    return this.searchCustomersPage({
      query,
      page: 1,
      pageSize: query.trim() ? 50 : 200,
    }).items;
  }

  searchCustomersPage(
    input: SearchCustomersPageInput,
    options?: { cashierSearch?: boolean },
  ): import("@gastronomy/contracts").CustomerSearchPageDto {
    const query = input.query.trim();
    const requestedPage = Number.isFinite(input.page)
      ? Math.max(1, Math.trunc(input.page))
      : 1;
    const pageSize = Number.isFinite(input.pageSize)
      ? Math.min(200, Math.max(1, Math.trunc(input.pageSize)))
      : 24;
    const normalizedQuery = normalizeCustomerSearch(query);
    const normalizedDigits = normalizePhone(query);
    const hasPhoneQuery =
      normalizedDigits.length > 0 && !/[a-záéíóúñü]/i.test(query);
    const digits = `%${normalizedDigits}%`;
    const clauses: string[] = [];
    const filterArguments: unknown[] = [];
    const status = input.status ?? "ACTIVE";
    if (status === "ACTIVE") clauses.push("c.active = 1");
    if (status === "ARCHIVED") clauses.push("c.active = 0");
    if (normalizedQuery && options?.cashierSearch) {
      // Cashier lookup must not match private notes or return the entire directory.
      if (hasPhoneQuery && normalizedDigits.length >= 4) {
        clauses.push("c.phone_normalized LIKE ?");
        filterArguments.push(digits);
      } else if ((query.match(/\p{L}/gu) ?? []).length >= 3) {
        clauses.push(`(INSTR(c.name_search, ?) > 0 OR EXISTS (
          SELECT 1 FROM customer_addresses ca WHERE ca.customer_id = c.id
            AND INSTR(ca.address_search, ?) > 0))`);
        filterArguments.push(normalizedQuery, normalizedQuery);
      } else {
        clauses.push("0 = 1");
      }
    } else if (options?.cashierSearch) {
      clauses.push("0 = 1");
    } else if (normalizedQuery) {
      clauses.push(`(INSTR(c.name_search, ?) > 0
           OR INSTR(c.notes_search, ?) > 0
           OR (? = 1 AND c.phone_normalized LIKE ?)
           OR EXISTS (
             SELECT 1 FROM customer_addresses ca
             WHERE ca.customer_id = c.id
               AND (INSTR(ca.address_search, ?) > 0 OR INSTR(ca.notes_search, ?) > 0)
           ))`);
      filterArguments.push(
        normalizedQuery,
        normalizedQuery,
        hasPhoneQuery ? 1 : 0,
        digits,
        normalizedQuery,
        normalizedQuery,
      );
    }
    const whereSql = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const countRow = this.db
      .prepare(`SELECT COUNT(*) AS total FROM customers c ${whereSql}`)
      .get(...filterArguments) as Row;
    const total = Number(countRow.total ?? 0);
    const pageCount = total ? Math.ceil(total / pageSize) : 0;
    const page = pageCount ? Math.min(requestedPage, pageCount) : 1;
    const defaultOrder = normalizedQuery
      ? `CASE WHEN ? = 1 AND c.phone_normalized LIKE ? THEN 0 ELSE 1 END,
           c.name COLLATE NOCASE, c.id`
      : "c.name COLLATE NOCASE, c.id";
    const visibleOrders = "o.customer_id = c.id AND o.lifecycle_status = 'CONFIRMED' AND o.operational_status <> 'CANCELLED'";
    const orderSql = tableOrderBy(input.sort, {
      name: "table_sort_key('text', c.name)",
      address: `(SELECT table_sort_key('text', ca.address) FROM customer_addresses ca
        WHERE ca.customer_id = c.id ORDER BY ca.is_default DESC, ca.created_at LIMIT 1)`,
      activity: `(SELECT COUNT(*) FROM orders o WHERE ${visibleOrders})`,
      paid: `(SELECT COALESCE(SUM(o.paid_minor), 0) FROM orders o WHERE ${visibleOrders})`,
      debt: `(SELECT MAX(0, COALESCE(SUM(ch.amount_minor + ch.adjustment_minor -
        COALESCE((SELECT SUM(a.amount_minor) FROM customer_account_allocations a WHERE a.order_id = ch.order_id), 0)), 0))
        FROM customer_account_charges ch WHERE ch.customer_id = c.id)`,
    }, defaultOrder);
    const orderArguments = normalizedQuery
      ? [hasPhoneQuery ? 1 : 0, digits]
      : [];
    const rows = this.db
      .prepare(
        `SELECT c.* FROM customers c
         ${whereSql}
         ORDER BY ${orderSql}
         LIMIT ? OFFSET ?`,
      )
      .all(
        ...filterArguments,
        ...orderArguments,
        pageSize,
        (page - 1) * pageSize,
      ) as Row[];
    return {
      items: this.customerDtos(rows),
      total,
      page,
      pageSize,
      pageCount,
    };
  }

  createCustomer(input: {
    name: string;
    phone: string;
    notes?: string | null;
    preferences?: string | null;
    tags?: string[];
    preferredPaymentMethodCode?: string | null;
    address?: string | null;
    addresses?: Array<{
      id?: string;
      label: string;
      address: string;
      notes?: string | null;
      deliveryFeeMinor?: number;
    }>;
  }): CustomerDto {
    const run = this.db.transaction(() => {
      this.validateCustomerInput(input);
      const duplicate = this.db
        .prepare(
          `SELECT name FROM customers
           WHERE phone_normalized = ? AND lower(trim(name)) = lower(trim(?))
           LIMIT 1`,
        )
        .get(normalizePhone(input.phone), input.name) as Row | undefined;
      if (duplicate)
        throw new Error(
          `Ya existe una ficha de ${String(duplicate.name)} con ese teléfono. Abrila en lugar de crear un duplicado exacto.`,
        );
      const id = randomUUID();
      const timestamp = nowIso();
      const trimmedName = input.name.trim();
      const trimmedNotes = input.notes?.trim() || null;
      this.db
        .prepare(
          `INSERT INTO customers(id, name, phone, phone_normalized, notes, preferences,
             tags_json, preferred_payment_method_code, name_search, notes_search, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          trimmedName,
          input.phone.trim(),
          normalizePhone(input.phone),
          trimmedNotes,
          input.preferences?.trim() || null,
          json(
            [...new Set((input.tags ?? []).map((tag) => tag.trim()))].filter(
              Boolean,
            ),
          ),
          input.preferredPaymentMethodCode ?? null,
          normalizeCustomerSearch(trimmedName),
          normalizeCustomerSearch(trimmedNotes ?? ""),
          timestamp,
          timestamp,
        );
      const addresses = input.addresses?.length
        ? input.addresses
        : input.address?.trim()
          ? [{ label: "Principal", address: input.address }]
          : [];
      const insertAddress = this.db.prepare(
        `INSERT INTO customer_addresses(id, customer_id, label, address, notes, address_search, notes_search, delivery_fee_minor, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      addresses.forEach((address, index) => {
        const trimmedAddress = address.address.trim();
        if (!trimmedAddress) return;
        if (!address.label.trim())
          throw new Error("Cada dirección debe tener una etiqueta.");
        const trimmedAddressNotes = address.notes?.trim() || null;
        insertAddress.run(
          randomUUID(),
          id,
          address.label.trim(),
          trimmedAddress,
          trimmedAddressNotes,
          normalizeCustomerSearch(trimmedAddress),
          normalizeCustomerSearch(trimmedAddressNotes ?? ""),
          address.deliveryFeeMinor ?? 0,
          index === 0 ? 1 : 0,
          timestamp,
          timestamp,
        );
      });
      this.audit({
        entityType: "CUSTOMER",
        entityId: id,
        action: "CUSTOMER_CREATED",
      });
      return this.customerDto(
        this.db.prepare("SELECT * FROM customers WHERE id = ?").get(id) as Row,
      );
    });
    return run();
  }

  updateCustomer(input: {
    customerId: string;
    name: string;
    phone: string;
    notes?: string | null;
    preferences?: string | null;
    tags?: string[];
    preferredPaymentMethodCode?: string | null;
    expectedUpdatedAt: string;
    addresses: Array<{
      id?: string;
      label: string;
      address: string;
      notes?: string | null;
      deliveryFeeMinor?: number;
    }>;
  }): CustomerDto {
    const run = this.db.transaction(() => {
      this.validateCustomerInput(input);
      const row = requireRow(
        this.db
          .prepare("SELECT * FROM customers WHERE id = ?")
          .get(input.customerId) as Row | undefined,
        "El cliente no existe.",
      );
      if (input.expectedUpdatedAt !== String(row.updated_at))
        throw new Error(
          "El cliente fue modificado en otra ventana. Recargá la ficha antes de guardar para no pisar cambios.",
        );
      const before = this.customerDto(row);
      const duplicate = this.db
        .prepare(
          `SELECT name FROM customers
           WHERE phone_normalized = ? AND lower(trim(name)) = lower(trim(?))
             AND id <> ? LIMIT 1`,
        )
        .get(normalizePhone(input.phone), input.name, input.customerId) as
        Row | undefined;
      if (duplicate)
        throw new Error(
          `Ya existe otra ficha de ${String(duplicate.name)} con ese teléfono. Revisá o fusioná el duplicado exacto antes de guardar.`,
        );
      const timestamp = new Date(
        Math.max(Date.now(), Date.parse(String(row.updated_at)) + 1),
      ).toISOString();
      const trimmedName = input.name.trim();
      const trimmedNotes = input.notes?.trim() || null;
      this.db
        .prepare(
          `UPDATE customers SET name = ?, phone = ?, phone_normalized = ?, notes = ?,
             preferences = ?, tags_json = ?, preferred_payment_method_code = ?,
             name_search = ?, notes_search = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(
          trimmedName,
          input.phone.trim(),
          normalizePhone(input.phone),
          trimmedNotes,
          input.preferences?.trim() || null,
          json(
            [...new Set((input.tags ?? []).map((tag) => tag.trim()))].filter(
              Boolean,
            ),
          ),
          input.preferredPaymentMethodCode ?? null,
          normalizeCustomerSearch(trimmedName),
          normalizeCustomerSearch(trimmedNotes ?? ""),
          timestamp,
          input.customerId,
        );
      const existingAddresses = this.db
        .prepare("SELECT id FROM customer_addresses WHERE customer_id = ?")
        .all(input.customerId) as Row[];
      const existingAddressIds = new Set(
        existingAddresses.map((address) => String(address.id)),
      );
      const retainedAddressIds = new Set<string>();
      const insertAddress = this.db.prepare(
        `INSERT INTO customer_addresses(id, customer_id, label, address, notes, address_search, notes_search, delivery_fee_minor, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const updateAddress = this.db.prepare(
        `UPDATE customer_addresses
         SET label = ?, address = ?, notes = ?, address_search = ?, notes_search = ?, delivery_fee_minor = ?, is_default = ?, updated_at = ?
         WHERE id = ? AND customer_id = ?`,
      );
      input.addresses.forEach((address, index) => {
        const trimmedAddress = address.address.trim();
        if (!trimmedAddress) return;
        if (!address.label.trim())
          throw new Error("Cada dirección debe tener una etiqueta.");
        if (address.id && !existingAddressIds.has(address.id))
          throw new Error(
            "Una dirección cambió desde que abriste la ficha. Recargá el cliente antes de guardar.",
          );
        const addressId = address.id ?? randomUUID();
        retainedAddressIds.add(addressId);
        const trimmedAddressNotes = address.notes?.trim() || null;
        const addressSearch = normalizeCustomerSearch(trimmedAddress);
        const addressNotesSearch = normalizeCustomerSearch(
          trimmedAddressNotes ?? "",
        );
        if (address.id) {
          updateAddress.run(
            address.label.trim(),
            trimmedAddress,
            trimmedAddressNotes,
            addressSearch,
            addressNotesSearch,
            address.deliveryFeeMinor ?? 0,
            index === 0 ? 1 : 0,
            timestamp,
            addressId,
            input.customerId,
          );
          return;
        }
        insertAddress.run(
          addressId,
          input.customerId,
          address.label.trim(),
          trimmedAddress,
          trimmedAddressNotes,
          addressSearch,
          addressNotesSearch,
          address.deliveryFeeMinor ?? 0,
          index === 0 ? 1 : 0,
          timestamp,
          timestamp,
        );
      });
      const deleteAddress = this.db.prepare(
        "DELETE FROM customer_addresses WHERE id = ? AND customer_id = ?",
      );
      for (const addressId of existingAddressIds)
        if (!retainedAddressIds.has(addressId))
          deleteAddress.run(addressId, input.customerId);
      const after = this.customerDto(
        this.db
          .prepare("SELECT * FROM customers WHERE id = ?")
          .get(input.customerId) as Row,
      );
      this.audit({
        entityType: "CUSTOMER",
        entityId: input.customerId,
        action: "CUSTOMER_UPDATED",
        before,
        after,
      });
      return after;
    });
    return run();
  }

  private customerAccountCharges(customerId: Id): CustomerProfileDto["accountCharges"] {
    const rows = this.db.prepare(
      `SELECT c.order_id, COALESCE(o.shift_number, o.number) AS order_number,
              c.created_at, c.amount_minor, c.adjustment_minor,
              COALESCE(SUM(a.amount_minor), 0) AS settled_minor
       FROM customer_account_charges c JOIN orders o ON o.id = c.order_id
       LEFT JOIN customer_account_allocations a ON a.order_id = c.order_id
       WHERE c.customer_id = ? GROUP BY c.order_id ORDER BY c.created_at, o.number`,
    ).all(customerId) as Row[];
    return rows.map((row) => {
      const amountMinor = Number(row.amount_minor);
      const settledMinor = Number(row.settled_minor);
      const adjustmentMinor = Number(row.adjustment_minor);
      return {
        orderId: String(row.order_id),
        orderNumber: Number(row.order_number),
        createdAt: String(row.created_at),
        amountMinor,
        settledMinor,
        adjustmentMinor,
        outstandingMinor: amountMinor + adjustmentMinor - settledMinor,
      };
    });
  }

  adjustCustomerAccount(input: AdjustCustomerAccountInput): CustomerProfileDto {
    const { authorizerPin, ...payload } = input;
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "adjustCustomerAccount",
      undefined,
      { ...payload, operation: "adjustCustomerAccount" },
      () => {
        const authorizer = this.authorizePin(authorizerPin, "customers.manage");
        requireRow(
          this.db.prepare("SELECT id FROM customers WHERE id = ? AND active = 1")
            .get(input.customerId) as Row | undefined,
          "No se encontró un cliente activo.",
        );
        const { reason, adjustments } = resolveCustomerAccountAdjustments(
          input,
          this.customerAccountCharges(input.customerId),
        );
        const update = this.db.prepare(
          "UPDATE customer_account_charges SET adjustment_minor = ? WHERE order_id = ?",
        );
        for (const adjustment of adjustments)
          update.run(adjustment.adjustmentMinor, adjustment.orderId);
        this.audit({
          entityType: "CUSTOMER",
          entityId: input.customerId,
          action: "CUSTOMER_ACCOUNT_ADJUSTED",
          businessDate: businessDateFromOpening(nowIso()),
          permission: "customers.manage",
          reason,
          authorizerUserId: String(authorizer.id),
          before: adjustments.map(({ orderId, beforeMinor }) => ({ orderId, outstandingMinor: beforeMinor })),
          after: adjustments.map(({ orderId, afterMinor }) => ({ orderId, outstandingMinor: afterMinor })),
        });
        return this.getCustomerProfile({ customerId: input.customerId, page: 1, pageSize: 10 });
      },
    );
  }

  settleCustomerAccount(input: SettleCustomerAccountInput): CustomerProfileDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "settleCustomerAccount",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          if (
            !Number.isSafeInteger(input.amountMinor) ||
            input.amountMinor <= 0
          )
            throw new Error("Ingresá un importe mayor que cero.");
          const session = this.requireOpenCashSessionRow();
          requireRow(
            this.db
              .prepare("SELECT id FROM customers WHERE id = ?")
              .get(input.customerId) as Row | undefined,
            "El cliente no existe.",
          );
          const method = requireRow(
            this.db
              .prepare(
                "SELECT * FROM payment_methods WHERE code = ? AND active = 1",
              )
              .get(input.methodCode) as Row | undefined,
            "El medio de pago no está disponible.",
          );
          if (input.methodCode === "ACCOUNT")
            throw new Error("La cuenta corriente no es un medio de cobro.");
          const charges = this.customerAccountCharges(input.customerId)
            .filter((charge) => charge.outstandingMinor > 0);
          const orderIds = input.orderIds;
          const selected = orderIds
            ? charges.filter((charge) => orderIds.includes(charge.orderId))
            : charges;
          if (
            input.orderIds &&
            (new Set(input.orderIds).size !== input.orderIds.length ||
              selected.length !== input.orderIds.length)
          )
            throw new Error(
              "Seleccioná pedidos con deuda vigente del cliente.",
            );
          const available = selected.reduce(
            (sum, charge) => sum + charge.outstandingMinor,
            0,
          );
          if (input.amountMinor > available)
            throw new Error("El importe supera la deuda seleccionada.");
          const id = randomUUID();
          const timestamp = nowIso();
          const movementId = randomUUID();
          this.db
            .prepare(
              `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash,
          payment_method_id, order_id, user_id, reason, created_at) VALUES (?, ?, 'INCOME', ?, ?, ?, NULL, ?, ?, ?)`,
            )
            .run(
              movementId,
              session.id,
              input.amountMinor,
              method.affects_cash,
              method.id,
              this.actorUserId,
              `Cobro cuenta corriente cliente ${input.customerId} · recibo ${id}`,
              timestamp,
            );
          this.db
            .prepare(
              `INSERT INTO customer_account_receipts(id, customer_id, cash_session_id, cash_movement_id, payment_method_id, amount_minor, reference, created_by_user_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              id,
              input.customerId,
              session.id,
              movementId,
              method.id,
              input.amountMinor,
              input.reference?.trim() || null,
              this.actorUserId,
              timestamp,
            );
          let remaining = input.amountMinor;
          const allocations: Array<{ orderId: string; amountMinor: number }> =
            [];
          for (const charge of selected) {
            if (!remaining) break;
            const amount = Math.min(remaining, charge.outstandingMinor);
            this.db
              .prepare(
                "INSERT INTO customer_account_allocations(receipt_id, order_id, amount_minor) VALUES (?, ?, ?)",
              )
              .run(id, charge.orderId, amount);
            allocations.push({
              orderId: charge.orderId,
              amountMinor: amount,
            });
            remaining -= amount;
          }
          this.audit({
            entityType: "CUSTOMER",
            entityId: input.customerId,
            action: "CUSTOMER_ACCOUNT_SETTLED",
            after: {
              receiptId: id,
              amountMinor: input.amountMinor,
              allocations,
            },
          });
          this.event("Customer", input.customerId, "CustomerAccountSettled", {
            receiptId: id,
            amountMinor: input.amountMinor,
          });
          return this.getCustomerProfile({
            customerId: input.customerId,
            page: 1,
            pageSize: 10,
          });
        });
        return run();
      },
    );
  }

  getCustomerProfile(input: CustomerProfileInput): CustomerProfileDto {
    const customerRow = requireRow(
      this.db
        .prepare("SELECT * FROM customers WHERE id = ?")
        .get(input.customerId) as Row | undefined,
      "El cliente no existe.",
    );
    const metricRows = this.db
      .prepare(
        `SELECT created_at, total_minor, paid_minor
         FROM orders
         WHERE customer_id = ? AND lifecycle_status = 'CONFIRMED'
           AND operational_status <> 'CANCELLED'
         ORDER BY created_at`,
      )
      .all(input.customerId) as Row[];
    const orderCount = metricRows.length;
    const totalSpentMinor = metricRows.reduce(
      (total, row) => total + Number(row.total_minor),
      0,
    );
    const accountCharges = this.customerAccountCharges(input.customerId);
    const outstandingMinor = accountCharges.reduce(
      (sum, charge) => sum + charge.outstandingMinor,
      0,
    );
    const accountReceipts = this.db
      .prepare(
        `SELECT r.id, r.created_at, r.amount_minor, r.reference, pm.code AS method_code, pm.name AS method_name
      FROM customer_account_receipts r JOIN payment_methods pm ON pm.id = r.payment_method_id
      WHERE r.customer_id = ? ORDER BY r.created_at DESC, r.id DESC`,
      )
      .all(input.customerId) as Row[];
    const allocationsByReceipt = new Map<
      string,
      Array<{ orderId: string; orderNumber: number; amountMinor: number }>
    >();
    const receiptIds = accountReceipts.map((receipt) => String(receipt.id));
    for (let offset = 0; offset < receiptIds.length; offset += 400) {
      const chunk = receiptIds.slice(offset, offset + 400);
      const allocationRows = this.db
        .prepare(
          `SELECT a.receipt_id, a.order_id, COALESCE(o.shift_number, o.number) AS order_number, a.amount_minor
           FROM customer_account_allocations a
           JOIN orders o ON o.id = a.order_id
           WHERE a.receipt_id IN (${chunk.map(() => "?").join(",")})
           ORDER BY o.number`,
        )
        .all(...chunk) as Row[];
      for (const allocation of allocationRows) {
        const receiptId = String(allocation.receipt_id);
        const list = allocationsByReceipt.get(receiptId) ?? [];
        list.push({
          orderId: String(allocation.order_id),
          orderNumber: Number(allocation.order_number),
          amountMinor: Number(allocation.amount_minor),
        });
        allocationsByReceipt.set(receiptId, list);
      }
    }
    const gaps = metricRows
      .slice(1)
      .map((row, index) =>
        Math.max(
          0,
          Date.parse(String(row.created_at)) -
            Date.parse(String(metricRows[index]!.created_at)),
        ),
      );
    const frequencyDays = gaps.length
      ? Math.round(
          (gaps.reduce((total, gap) => total + gap, 0) /
            gaps.length /
            86_400_000) *
            10,
        ) / 10
      : null;
    const payment = this.db
      .prepare(
        `SELECT pm.code, pm.name, COUNT(*) AS uses,
           SUM(p.amount_minor - COALESCE((
             SELECT SUM(pr.amount_minor) FROM payment_refunds pr WHERE pr.payment_id = p.id
           ), 0)) AS net_minor
         FROM payments p
         JOIN payment_methods pm ON pm.id = p.payment_method_id
         JOIN orders o ON o.id = p.order_id
         WHERE o.customer_id = ? AND p.voided_at IS NULL
         GROUP BY pm.id, pm.code, pm.name
         ORDER BY uses DESC, net_minor DESC, pm.name COLLATE NOCASE
         LIMIT 1`,
      )
      .get(input.customerId) as Row | undefined;
    const products = this.db
      .prepare(
        `SELECT oi.product_id, oi.product_name_snapshot AS name,
           SUM(oi.quantity) AS quantity,
           SUM(oi.unit_price_minor_snapshot * oi.quantity - oi.discount_minor_snapshot) AS total_minor
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         WHERE o.customer_id = ? AND o.lifecycle_status = 'CONFIRMED'
           AND o.operational_status <> 'CANCELLED'
         GROUP BY oi.product_id, oi.product_name_snapshot
         ORDER BY quantity DESC, total_minor DESC, name COLLATE NOCASE
         LIMIT 8`,
      )
      .all(input.customerId) as Row[];
    const addresses = this.db
      .prepare(
        `SELECT o.delivery_address_snapshot AS address,
           (SELECT ca.id FROM customer_addresses ca
            WHERE ca.customer_id = o.customer_id
              AND lower(trim(ca.address)) = lower(trim(o.delivery_address_snapshot))
            LIMIT 1) AS address_id,
           COUNT(*) AS order_count, MAX(o.created_at) AS last_used_at
         FROM orders o
         WHERE o.customer_id = ? AND o.delivery_address_snapshot IS NOT NULL
           AND trim(o.delivery_address_snapshot) <> ''
           AND o.operational_status <> 'CANCELLED'
         GROUP BY lower(trim(o.delivery_address_snapshot))
         ORDER BY order_count DESC, last_used_at DESC
         LIMIT 8`,
      )
      .all(input.customerId) as Row[];
    const historyTotal = Number(
      (
        this.db
          .prepare("SELECT COUNT(*) AS total FROM orders WHERE customer_id = ?")
          .get(input.customerId) as Row
      ).total,
    );
    const pageSize = Math.min(50, Math.max(1, Math.trunc(input.pageSize)));
    const pageCount = historyTotal ? Math.ceil(historyTotal / pageSize) : 0;
    const page = pageCount
      ? Math.min(Math.max(1, Math.trunc(input.page)), pageCount)
      : 1;
    const historyOrder = tableOrderBy(input.sort, {
      number: "COALESCE(shift_number, number)",
      date: "created_at",
      channel: "table_sort_key('channel', type)",
      status: "CASE WHEN lifecycle_status='DRAFT' THEN 'borrador' ELSE table_sort_key('status', operational_status) END",
      payment: "table_sort_key('payment', payment_status)",
      total: "total_minor",
    }, "created_at DESC, id DESC");
    const orderIds = (
      this.db
        .prepare(
          `SELECT id FROM orders WHERE customer_id = ?
           ORDER BY ${historyOrder} LIMIT ? OFFSET ?`,
        )
        .all(input.customerId, pageSize, (page - 1) * pageSize) as Row[]
    ).map((row) => String(row.id));
    const ordersById = new Map(
      this.loadOrderDtos(this.orderRowsByIds(orderIds)).map((order) => [
        order.id,
        order,
      ]),
    );
    const historyOrders = orderIds
      .map((id) => ordersById.get(id)!)
      .filter(Boolean);
    return {
      customer: this.customerDto(customerRow),
      accountCharges,
      accountReceipts: accountReceipts.map((receipt) => ({
        id: String(receipt.id),
        createdAt: String(receipt.created_at),
        amountMinor: Number(receipt.amount_minor),
        methodCode: String(receipt.method_code),
        methodName: String(receipt.method_name),
        reference: receipt.reference == null ? null : String(receipt.reference),
        allocations: allocationsByReceipt.get(String(receipt.id)) ?? [],
      })),
      metrics: {
        orderCount,
        totalSpentMinor,
        averageTicketMinor: orderCount
          ? Math.round(totalSpentMinor / orderCount)
          : 0,
        outstandingMinor,
        frequencyDays,
        lastOrderAt: metricRows.length
          ? String(metricRows[metricRows.length - 1]!.created_at)
          : null,
        usualPaymentMethodCode: payment ? String(payment.code) : null,
        usualPaymentMethodName: payment ? String(payment.name) : null,
      },
      topProducts: products.map((row) => ({
        productId: row.product_id == null ? null : String(row.product_id),
        name: String(row.name),
        quantity: Number(row.quantity),
        totalMinor: Number(row.total_minor),
      })),
      topAddresses: addresses.map((row) => ({
        addressId: row.address_id == null ? null : String(row.address_id),
        address: String(row.address),
        orderCount: Number(row.order_count),
        lastUsedAt: String(row.last_used_at),
      })),
      history: {
        items: historyOrders,
        total: historyTotal,
        page,
        pageSize,
        pageCount,
      },
    };
  }

  setCustomerActive(input: {
    customerId: string;
    active: boolean;
    reason: string;
    authorizerPin: string;
  }): CustomerDto {
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(
        input.authorizerPin,
        "customers.manage",
      );
      const row = requireRow(
        this.db
          .prepare("SELECT * FROM customers WHERE id = ?")
          .get(input.customerId) as Row | undefined,
        "El cliente no existe.",
      );
      if (input.active && row.merged_into_customer_id != null)
        throw new Error(
          "Una ficha fusionada no se puede reactivar; abrí la ficha receptora.",
        );
      if (!input.active) {
        const debt = this.db
          .prepare(
            `SELECT 1 FROM customer_account_charges c
          LEFT JOIN customer_account_allocations a ON a.order_id = c.order_id
          WHERE c.customer_id = ? GROUP BY c.order_id
          HAVING c.amount_minor + c.adjustment_minor > COALESCE(SUM(a.amount_minor), 0) LIMIT 1`,
          )
          .get(input.customerId);
        if (debt)
          throw new Error(
            "El cliente tiene deuda de cuenta corriente. Resolvé el saldo antes de archivar la ficha.",
          );
        const pending = this.db
          .prepare(
            `SELECT COALESCE(shift_number, number) AS display_number FROM orders WHERE customer_id = ?
             AND (lifecycle_status = 'DRAFT' OR operational_status NOT IN ('DELIVERED','CANCELLED'))
             LIMIT 1`,
          )
          .get(input.customerId) as Row | undefined;
        if (pending)
          throw new Error(
            `El cliente tiene el pedido #${Number(pending.display_number)} pendiente. Cerralo antes de archivar.`,
          );
      }
      const before = this.customerDto(row);
      const timestamp = nowIso();
      this.db
        .prepare("UPDATE customers SET active = ?, updated_at = ? WHERE id = ?")
        .run(input.active ? 1 : 0, timestamp, input.customerId);
      const after = this.customerDto(
        this.db
          .prepare("SELECT * FROM customers WHERE id = ?")
          .get(input.customerId) as Row,
      );
      this.audit({
        entityType: "CUSTOMER",
        entityId: input.customerId,
        action: input.active ? "CUSTOMER_REACTIVATED" : "CUSTOMER_ARCHIVED",
        permission: "customers.manage",
        reason: input.reason,
        authorizerUserId: String(authorizer.id),
        before,
        after,
      });
      return after;
    });
    return run();
  }

  mergeCustomers(input: {
    sourceCustomerId: string;
    targetCustomerId: string;
    reason: string;
    authorizerPin: string;
  }): CustomerDto {
    const run = this.db.transaction(() => {
      if (input.sourceCustomerId === input.targetCustomerId)
        throw new Error("Elegí dos fichas distintas para fusionar.");
      const authorizer = this.authorizePin(
        input.authorizerPin,
        "customers.manage",
      );
      const sourceRow = requireRow(
        this.db
          .prepare("SELECT * FROM customers WHERE id = ?")
          .get(input.sourceCustomerId) as Row | undefined,
        "La ficha de origen no existe.",
      );
      const targetRow = requireRow(
        this.db
          .prepare("SELECT * FROM customers WHERE id = ?")
          .get(input.targetCustomerId) as Row | undefined,
        "La ficha receptora no existe.",
      );
      if (!flag(sourceRow.active) || !flag(targetRow.active))
        throw new Error("Sólo se pueden fusionar fichas activas.");
      const source = this.customerDto(sourceRow);
      const target = this.customerDto(targetRow);
      const timestamp = nowIso();
      const combinedTags = [...new Set([...target.tags, ...source.tags])];
      const combinedNotes =
        [
          target.notes,
          source.notes
            ? `Ficha fusionada de ${source.name}: ${source.notes}`
            : null,
        ]
          .filter(Boolean)
          .join("\n") || null;
      const combinedPreferences =
        [target.preferences, source.preferences]
          .filter(Boolean)
          .filter((value, index, values) => values.indexOf(value) === index)
          .join("\n") || null;
      const combinedAddresses = target.addresses.map((address) => ({
        ...address,
      }));
      for (const address of source.addresses) {
        const duplicate = combinedAddresses.find(
          (candidate) =>
            candidate.address.trim().toLocaleLowerCase("es-AR") ===
            address.address.trim().toLocaleLowerCase("es-AR"),
        );
        if (duplicate) {
          duplicate.deliveryFeeMinor = Math.max(
            duplicate.deliveryFeeMinor,
            address.deliveryFeeMinor,
          );
          duplicate.notes ??= address.notes;
        } else combinedAddresses.push({ ...address });
      }
      try {
        this.validateCustomerInput({
          name: target.name,
          phone: target.phone,
          notes: combinedNotes,
          preferences: combinedPreferences,
          tags: combinedTags,
          preferredPaymentMethodCode:
            target.preferredPaymentMethodCode ??
            source.preferredPaymentMethodCode,
          addresses: combinedAddresses,
        });
      } catch (error) {
        const detail =
          error instanceof Error ? error.message : "Revisá los datos.";
        throw new Error(
          `No se fusionaron las fichas: ${detail} Reducí los datos combinados; no se perdió información.`,
        );
      }
      const targetAddresses = new Map(
        target.addresses.map((address) => [
          address.address.trim().toLocaleLowerCase("es-AR"),
          address,
        ]),
      );
      const insertAddress = this.db.prepare(
        `INSERT INTO customer_addresses(id, customer_id, label, address, notes,
           address_search, notes_search, delivery_fee_minor, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      );
      const updateDuplicate = this.db.prepare(
        `UPDATE customer_addresses SET delivery_fee_minor = MAX(delivery_fee_minor, ?),
           notes = COALESCE(notes, ?),
           notes_search = CASE WHEN notes IS NULL THEN ? ELSE notes_search END,
           updated_at = ? WHERE id = ?`,
      );
      for (const address of source.addresses) {
        const key = address.address.trim().toLocaleLowerCase("es-AR");
        const duplicate = targetAddresses.get(key);
        if (duplicate) {
          updateDuplicate.run(
            address.deliveryFeeMinor,
            address.notes,
            normalizeCustomerSearch(address.notes ?? ""),
            timestamp,
            duplicate.id,
          );
          continue;
        }
        const addressId = randomUUID();
        insertAddress.run(
          addressId,
          target.id,
          address.label,
          address.address,
          address.notes,
          normalizeCustomerSearch(address.address),
          normalizeCustomerSearch(address.notes ?? ""),
          address.deliveryFeeMinor,
          timestamp,
          timestamp,
        );
        targetAddresses.set(key, { ...address, id: addressId });
      }
      this.db
        .prepare(
          "UPDATE orders SET customer_id = ?, updated_at = ? WHERE customer_id = ?",
        )
        .run(target.id, timestamp, source.id);
      this.db
        .prepare(
          "UPDATE customer_account_charges SET customer_id = ? WHERE customer_id = ?",
        )
        .run(target.id, source.id);
      this.db
        .prepare(
          "UPDATE customer_account_receipts SET customer_id = ? WHERE customer_id = ?",
        )
        .run(target.id, source.id);
      this.db
        .prepare(
          `UPDATE customers SET notes = ?, notes_search = ?, preferences = ?, tags_json = ?,
             preferred_payment_method_code = COALESCE(preferred_payment_method_code, ?),
             updated_at = ? WHERE id = ?`,
        )
        .run(
          combinedNotes,
          normalizeCustomerSearch(combinedNotes ?? ""),
          combinedPreferences,
          json(combinedTags),
          source.preferredPaymentMethodCode,
          timestamp,
          target.id,
        );
      this.db
        .prepare(
          `UPDATE customers SET active = 0, merged_into_customer_id = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(target.id, timestamp, source.id);
      const mergedTarget = this.customerDto(
        this.db
          .prepare("SELECT * FROM customers WHERE id = ?")
          .get(target.id) as Row,
      );
      this.audit({
        entityType: "CUSTOMER",
        entityId: source.id,
        action: "CUSTOMER_MERGED",
        permission: "customers.manage",
        reason: input.reason,
        authorizerUserId: String(authorizer.id),
        before: source,
        after: { mergedIntoCustomerId: target.id },
      });
      this.audit({
        entityType: "CUSTOMER",
        entityId: target.id,
        action: "CUSTOMER_MERGE_RECEIVED",
        permission: "customers.manage",
        reason: input.reason,
        authorizerUserId: String(authorizer.id),
        before: target,
        after: mergedTarget,
      });
      return mergedTarget;
    });
    return run();
  }

  createCategory(input: CreateCategoryInput): CategoryDto {
    const run = this.db.transaction(() => {
      const name = input.name.trim();
      const existing = this.db
        .prepare("SELECT id FROM categories WHERE name = ? COLLATE NOCASE")
        .get(name);
      if (existing) throw new Error("Ya existe una categoría con ese nombre.");
      const id = randomUUID();
      const timestamp = nowIso();
      const stockControlEnabled = input.stockControlEnabled ?? true;
      const halfAndHalf = normalizeHalfAndHalfConfig(input);
      const sortOrder = Number(
        (
          this.db
            .prepare(
              "SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM categories",
            )
            .get() as Row
        ).next,
      );
      this.db
        .prepare(
          "INSERT INTO categories(id, name, sort_order, stock_control_enabled, created_at, updated_at, half_and_half_groups_json, default_half_and_half_group_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          id,
          name,
          sortOrder,
          stockControlEnabled ? 1 : 0,
          timestamp,
          timestamp,
          JSON.stringify(halfAndHalf.halfAndHalfGroups),
          halfAndHalf.defaultHalfAndHalfGroupId,
        );
      this.audit({
        entityType: "CATEGORY",
        entityId: id,
        action: "CATEGORY_CREATED",
      });
      return { id, name, sortOrder, active: true, stockControlEnabled, ...halfAndHalf };
    });
    return run();
  }

  updateCategory(input: UpdateCategoryInput): CategoryDto {
    const run = this.db.transaction(() => {
      const before = requireRow(
        this.listCategories().find(
          (category) => category.id === input.categoryId,
        ),
        "La categoría no existe.",
      );
      const duplicate = this.db
        .prepare(
          "SELECT id FROM categories WHERE name = ? COLLATE NOCASE AND id <> ?",
        )
        .get(input.name.trim(), input.categoryId);
      if (duplicate) throw new Error("Ya existe una categoría con ese nombre.");
      if (!input.active) {
        const activeProducts = this.db
          .prepare(
            "SELECT COUNT(*) AS count FROM products WHERE category_id = ? AND active = 1",
          )
          .get(input.categoryId) as Row;
        if (Number(activeProducts.count) > 0)
          throw new Error(
            `La categoría tiene ${Number(activeProducts.count)} producto(s) activo(s). Reasignalos o desactivalos antes.`,
          );
      }
      const authorizer = this.authorizePin(
        input.authorizerPin,
        "prices.bulk_update",
      );
      const stockControlEnabled =
        input.stockControlEnabled ?? before.stockControlEnabled;
      const halfAndHalf = normalizeHalfAndHalfConfig(input, before);
      const timestamp = nowIso();
      this.db
        .prepare(
          "UPDATE categories SET name = ?, active = ?, sort_order = ?, stock_control_enabled = ?, updated_at = ?, half_and_half_groups_json = ?, default_half_and_half_group_id = ? WHERE id = ?",
        )
        .run(
          input.name.trim(),
          input.active ? 1 : 0,
          input.sortOrder,
          stockControlEnabled ? 1 : 0,
          timestamp,
          JSON.stringify(halfAndHalf.halfAndHalfGroups),
          halfAndHalf.defaultHalfAndHalfGroupId,
          input.categoryId,
        );
      if (input.halfAndHalfGroups !== undefined) {
        this.db.prepare(`UPDATE products SET half_and_half_group_override = '', updated_at = ?
          WHERE category_id = ? AND half_and_half_group_override <> ''
          AND half_and_half_group_override NOT IN (SELECT value FROM json_each(?))`)
          .run(timestamp, input.categoryId, JSON.stringify(halfAndHalf.halfAndHalfGroups.map(({ id }) => id)));
      }
      if (
        input.stockControlEnabled !== undefined &&
        input.stockControlEnabled !== before.stockControlEnabled
      ) {
        if (!input.stockControlEnabled) {
          this.db
            .prepare(
              `UPDATE products
               SET stock_minor = NULL,
                   stock_target_minor = NULL,
                   stock_min_minor = NULL,
                   stock_critical_minor = NULL,
                   updated_at = ?
               WHERE category_id = ?`,
            )
            .run(timestamp, input.categoryId);
        } else {
          this.db
            .prepare(
              `UPDATE products
               SET stock_minor = COALESCE(stock_minor, 0),
                   updated_at = ?
               WHERE category_id = ? AND stock_minor IS NULL`,
            )
            .run(timestamp, input.categoryId);
        }
      }
      const after = requireRow(
        this.listCategories().find(
          (category) => category.id === input.categoryId,
        ),
        "No se pudo leer la categoría actualizada.",
      );
      this.audit({
        entityType: "CATEGORY",
        entityId: input.categoryId,
        action: "CATEGORY_UPDATED",
        permission: "prices.bulk_update",
        reason: input.reason.trim(),
        before,
        after,
        authorizerUserId: String(authorizer.id),
      });
      this.event("Category", input.categoryId, "CategoryUpdated", after);
      return after;
    });
    return run();
  }

  deleteCategory(input: {
    categoryId: Id;
    reason: string;
    authorizerPin: string;
  }): { deleted: true } {
    const run = this.db.transaction(() => {
      const before = requireRow(
        this.listCategories().find(
          (category) => category.id === input.categoryId,
        ),
        "La categoría no existe.",
      );
      const references = this.db
        .prepare("SELECT COUNT(*) AS count FROM products WHERE category_id = ?")
        .get(input.categoryId) as Row;
      if (Number(references.count) > 0)
        throw new Error(
          "La categoría tiene productos o historial asociado. Podés desactivarla desde Editar.",
        );
      const authorizer = this.authorizePin(
        input.authorizerPin,
        "prices.bulk_update",
      );
      const result = this.db
        .prepare("DELETE FROM categories WHERE id = ?")
        .run(input.categoryId);
      if (!result.changes) throw new Error("La categoría no existe.");
      this.audit({
        entityType: "CATEGORY",
        entityId: input.categoryId,
        action: "CATEGORY_DELETED",
        permission: "prices.bulk_update",
        reason: input.reason.trim(),
        before,
        authorizerUserId: String(authorizer.id),
      });
      return { deleted: true as const };
    });
    return run();
  }

  createProduct(input: CreateProductInput): ProductDto {
    return this.db.transaction(() => {
      const id = this.insertProductRecord(input);
      return requireRow(
        this.listProducts([id], true)[0],
        "No se pudo leer el producto creado.",
      );
    })();
  }

  private insertProductRecord(
    input: Parameters<GastronomyRepository["createProduct"]>[0],
    deferMaterialization = false,
  ): string {
    if (input.priceBook) this.validateProductPriceBook("", input.priceBook);
    const run = this.db.transaction(() => {
      const assignment = this.catalogHalfAndHalfAssignment(input.categoryId, input.halfAndHalf ?? { mode: "INHERIT" });
      if (input.parentProductId) {
        const parentRow = this.db
          .prepare("SELECT id, parent_product_id FROM products WHERE id = ?")
          .get(input.parentProductId) as
          { id: string; parent_product_id: string | null } | undefined;
        if (!parentRow) {
          throw new Error("El producto base indicado no existe.");
        }
        if (parentRow.parent_product_id) {
          throw new Error("Una variante no puede tener variantes.");
        }
      }
      const id = randomUUID();
      const timestamp = nowIso();
      const sortOrder = Number(
        (
          this.db
            .prepare(
              "SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM products WHERE category_id = ?",
            )
            .get(input.categoryId) as Row
        ).next,
      );
      this.db
        .prepare(
          `INSERT INTO products(id, category_id, name, code, parent_product_id, sort_order, stock_minor, stock_target_minor, stock_min_minor, stock_critical_minor, image_data_url, created_at, updated_at, half_and_half_group_override, print_in_kitchen, kitchen_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.categoryId,
          input.name.trim(),
          input.code?.trim() || null,
          input.parentProductId ?? null,
          sortOrder,
          input.stockMinor ?? null,
          input.stockTargetMinor ?? null,
          input.stockMinMinor ?? null,
          input.stockCriticalMinor ?? null,
          input.imageDataUrl ?? null,
          timestamp,
          timestamp,
          halfAndHalfOverride(assignment),
          input.printInKitchen == null || input.printInKitchen ? 1 : 0,
          normalizeKitchenName(input.kitchenName),
        );
      const insertPrice = this.db.prepare(
        `INSERT INTO product_prices(product_id, price_list_id, amount_minor, updated_at)
         SELECT ?, id, ?, ? FROM price_lists WHERE code = ?`,
      );
      for (const price of input.prices) {
        const result = insertPrice.run(
          id,
          price.amountMinor,
          timestamp,
          price.priceListCode,
        );
        if (!result.changes)
          throw new Error(`No existe la lista ${price.priceListCode}.`);
      }
      const baseMinor =
        input.priceBook?.baseMinor ??
        input.prices.find((p) => p.priceListCode === "SALON")?.amountMinor ??
        input.prices[0]?.amountMinor ??
        0;
      this.db
        .prepare(
          "INSERT INTO product_price_book_bases(product_id,amount_minor) VALUES(?,?)",
        )
        .run(id, baseMinor);
      if (input.priceBook)
        for (const [bookId, amount] of Object.entries(
          input.priceBook.overrides,
        )) {
          this.db
            .prepare(
              "INSERT INTO product_price_book_overrides(product_id,book_id,amount_minor) VALUES(?,?,?)",
            )
            .run(id, bookId, amount);
        }
      if (!input.priceBook) reconcileLegacyPrices(this.db, id, input.prices);
      if (!deferMaterialization) this.materializePriceBooks([id]);
      this.audit({
        entityType: "PRODUCT",
        entityId: id,
        action: "PRODUCT_CREATED",
      });
      return id;
    });
    return run();
  }

  importProducts(input: ImportProductsInput): ProductDto[] {
    assertPermission(this.currentUser().permissions, "prices.bulk_update");
    const normalized = normalizeImportProductsInput(input);
    return this.idempotentTransaction(
      `catalog-import:${normalized.idempotencyKey}`,
      undefined,
      "importProducts",
      undefined,
      { operation: "importProducts", rows: normalized.rows },
      () => {
        const transaction = this.db.transaction(() => {
          const categoryIds = [...new Set(normalized.rows.map((row) => row.categoryId))];
          const categories = this.db.prepare(
            `SELECT id, stock_control_enabled FROM categories WHERE active = 1 AND id IN (${categoryIds.map(() => "?").join(",")})`,
          ).all(...categoryIds) as Row[];
          const categoryById = new Map(categories.map((row) => [String(row.id), row]));
          for (const row of normalized.rows) {
            if (!categoryById.has(row.categoryId))
              throw new Error(`La categoría ${row.categoryId} no existe o está inactiva.`);
          }
          const existingCodes = this.db.prepare("SELECT code FROM products WHERE code IS NOT NULL").all() as Row[];
          const codeSet = new Set(existingCodes.map((row) => String(row.code).trim().normalize("NFC").toLocaleLowerCase("en-US")));
          for (const row of normalized.rows) {
            const code = row.code.normalize("NFC").toLocaleLowerCase("en-US");
            if (codeSet.has(code)) throw new Error(`El código ${row.code} ya existe.`);
            codeSet.add(code);
          }
          const productIds = normalized.rows.map((row) => {
            const category = categoryById.get(row.categoryId)!;
            const stock = flag(category.stock_control_enabled) ? 0 : null;
            return this.insertProductRecord({
              categoryId: row.categoryId,
              code: row.code,
              name: row.name,
              stockMinor: stock,
              stockTargetMinor: null,
              stockMinMinor: null,
              stockCriticalMinor: null,
              prices: [],
              priceBook: { baseMinor: row.basePriceMinor, overrides: {} },
            }, true);
          });
          this.materializePriceBooks(productIds);
          const productsById = new Map(this.listProducts(productIds).map((product) => [product.id, product]));
          return productIds.map((id) => requireRow(productsById.get(id), "No se pudo leer un producto importado."));
        });
        return transaction();
      },
    );
  }

  private catalogHalfAndHalfAssignment(categoryId: Id, assignment: HalfAndHalfAssignment) {
    const category = requireRow(
      this.db.prepare("SELECT half_and_half_groups_json FROM categories WHERE id = ? AND active = 1").get(categoryId) as Row | undefined,
      "La categoría no existe.",
    );
    validateHalfAndHalfAssignment(assignment, JSON.parse(String(category.half_and_half_groups_json)));
    return assignment;
  }

  updateProduct(input: UpdateProductInput): ProductDto {
    if (!input.reason.trim()) throw new Error("Indicá el motivo del cambio.");
    if (input.priceBook)
      this.validateProductPriceBook(input.productId, input.priceBook);
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(
        input.authorizerPin,
        "prices.bulk_update",
      );
      const before = requireRow(
        this.listProducts([input.productId], true)[0],
        "El producto no existe.",
      );
      if (input.stockMinor != null && before.comboDefinition)
        throw new Error(
          "Un combo no puede tener stock propio; configurá el inventario de sus componentes.",
        );
      const previousAssignment = before.categoryId !== input.categoryId && before.halfAndHalf?.mode === "GROUP"
        ? { mode: "DISABLED" } as const : before.halfAndHalf;
      const assignment = this.catalogHalfAndHalfAssignment(
        input.categoryId, input.halfAndHalf ?? previousAssignment ?? { mode: "INHERIT" },
      );
      const timestamp = nowIso();
      const stockMinor =
        input.stockMinor === undefined ? before.stockMinor : input.stockMinor;
      const stockTargetMinor =
        input.stockTargetMinor === undefined
          ? before.stockTargetMinor
          : input.stockTargetMinor;
      const stockMinMinor =
        input.stockMinMinor === undefined
          ? before.stockMinMinor
          : input.stockMinMinor;
      const stockCriticalMinor =
        input.stockCriticalMinor === undefined
          ? before.stockCriticalMinor
          : input.stockCriticalMinor;
      const imageDataUrl =
        input.imageDataUrl === undefined
          ? before.imageDataUrl
          : input.imageDataUrl;
      const parentProductId =
        input.parentProductId === undefined
          ? (before.parentProductId ?? null)
          : input.parentProductId;
      if (parentProductId) {
        if (parentProductId === input.productId) {
          throw new Error("Un producto no puede ser variante de sí mismo.");
        }
        const parentRow = this.db
          .prepare("SELECT id, parent_product_id FROM products WHERE id = ?")
          .get(parentProductId) as
          { id: string; parent_product_id: string | null } | undefined;
        if (!parentRow) {
          throw new Error("El producto base indicado no existe.");
        }
        if (parentRow.parent_product_id) {
          throw new Error("Una variante no puede tener variantes.");
        }
        const childCount = Number(
          (
            this.db
              .prepare(
                "SELECT COUNT(*) as count FROM products WHERE parent_product_id = ?",
              )
              .get(input.productId) as { count: number }
          )?.count ?? 0,
        );
        if (childCount > 0) {
          throw new Error(
            "Un producto con variantes no puede convertirse en variante.",
          );
        }
      }
      if (stockMinor !== before.stockMinor)
        this.authorizePin(input.authorizerPin, "stock.adjust");
      this.db
        .prepare(
          `UPDATE products
           SET category_id = ?, name = ?, code = ?, parent_product_id = ?, active = ?, stock_minor = ?,
               stock_target_minor = ?, stock_min_minor = ?, stock_critical_minor = ?,
               image_data_url = ?, updated_at = ?, half_and_half_group_override = ?,
               print_in_kitchen = ?, kitchen_name = ?
           WHERE id = ?`,
        )
        .run(
          input.categoryId,
          input.name.trim(),
          input.code?.trim() || null,
          parentProductId,
          input.active ? 1 : 0,
          stockMinor,
          stockTargetMinor,
          stockMinMinor,
          stockCriticalMinor,
          imageDataUrl,
          timestamp,
          halfAndHalfOverride(assignment),
          input.printInKitchen === undefined ? (before.printInKitchen === false ? 0 : 1) : (input.printInKitchen ? 1 : 0),
          input.kitchenName === undefined ? (before.kitchenName ?? null) : normalizeKitchenName(input.kitchenName),
          input.productId,
        );
      const upsertPrice = this.db
        .prepare(`INSERT INTO product_prices(product_id, price_list_id, amount_minor, updated_at)
        SELECT ?, id, ?, ? FROM price_lists WHERE code = ?
        ON CONFLICT(product_id, price_list_id) DO UPDATE SET amount_minor = excluded.amount_minor, updated_at = excluded.updated_at`);
      for (const price of input.prices) {
        const result = upsertPrice.run(
          input.productId,
          price.amountMinor,
          timestamp,
          price.priceListCode,
        );
        if (!result.changes)
          throw new Error(`No existe la lista ${price.priceListCode}.`);
      }
      if (input.priceBook) {
        this.db
          .prepare(
            "INSERT INTO product_price_book_bases(product_id,amount_minor) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET amount_minor=excluded.amount_minor",
          )
          .run(input.productId, input.priceBook.baseMinor);
        this.db
          .prepare(
            "DELETE FROM product_price_book_overrides WHERE product_id=?",
          )
          .run(input.productId);
        for (const [bookId, amount] of Object.entries(
          input.priceBook.overrides,
        ))
          this.db
            .prepare(
              "INSERT INTO product_price_book_overrides(product_id,book_id,amount_minor) VALUES(?,?,?)",
            )
            .run(input.productId, bookId, amount);
      } else reconcileLegacyPrices(this.db, input.productId, input.prices);
      this.materializePriceBooks([input.productId]);
      const after = requireRow(
        this.listProducts([input.productId], true)[0],
        "No se pudo leer el producto actualizado.",
      );
      this.audit({
        entityType: "PRODUCT",
        entityId: input.productId,
        action: "PRODUCT_UPDATED",
        permission: "prices.bulk_update",
        reason: input.reason.trim(),
        before,
        after,
        authorizerUserId: String(authorizer.id),
      });
      this.event("Product", input.productId, "ProductUpdated", {
        prices: after.prices,
        stockMinor: after.stockMinor,
        stockTargetMinor: after.stockTargetMinor,
        stockMinMinor: after.stockMinMinor,
        stockCriticalMinor: after.stockCriticalMinor,
      });
      return after;
    });
    return run();
  }

  deleteProduct(input: {
    productId: Id;
    reason: string;
    authorizerPin: string;
  }): { deleted: true } {
    const run = this.db.transaction(() => {
      const before = requireRow(
        this.listProducts([input.productId], true)[0],
        "El producto no existe.",
      );
      if (!input.reason.trim())
        throw new Error("La eliminación requiere un motivo.");
      const orderCount = Number(
        (
          this.db
            .prepare(
              "SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?",
            )
            .get(input.productId) as Row
        )?.count ?? 0,
      );
      const halfCount = Number(
        (
          this.db
            .prepare(
              "SELECT COUNT(*) AS count FROM order_item_halves WHERE product_id = ?",
            )
            .get(input.productId) as Row
        )?.count ?? 0,
      );
      const purchaseCount = Number(
        (
          this.db
            .prepare(
              "SELECT COUNT(*) AS count FROM purchase_items WHERE product_id = ?",
            )
            .get(input.productId) as Row
        )?.count ?? 0,
      );
      const variantCount = Number(
        (
          this.db
            .prepare(
              "SELECT COUNT(*) AS count FROM products WHERE parent_product_id = ?",
            )
            .get(input.productId) as Row
        )?.count ?? 0,
      );
      if (
        orderCount > 0 ||
        halfCount > 0 ||
        purchaseCount > 0 ||
        variantCount > 0
      ) {
        throw new Error(
          "El producto tiene ventas, compras o variantes asociadas. Podés desactivarlo desde Editar.",
        );
      }
      const authorizer = this.authorizePin(
        input.authorizerPin,
        "prices.bulk_update",
      );
      this.db
        .prepare("DELETE FROM product_prices WHERE product_id = ?")
        .run(input.productId);
      const result = this.db
        .prepare("DELETE FROM products WHERE id = ?")
        .run(input.productId);
      if (!result.changes) throw new Error("El producto no existe.");
      this.audit({
        entityType: "PRODUCT",
        entityId: input.productId,
        action: "PRODUCT_DELETED",
        permission: "prices.bulk_update",
        reason: input.reason.trim(),
        before,
        authorizerUserId: String(authorizer.id),
      });
      this.event("Product", input.productId, "ProductDeleted", {
        name: before.name,
      });
      return { deleted: true as const };
    });
    return run();
  }

  bulkUpdateProducts(input: BulkUpdateProductsInput): ProductDto[] {
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(
        input.authorizerPin,
        "prices.bulk_update",
      );
      const requestedIds = [...new Set(input.productIds)];
      const before = this.listProducts(requestedIds);
      if (before.length !== requestedIds.length)
        throw new Error("Uno o más productos seleccionados ya no existen.");
      if (input.categoryId != null) {
        requireRow(
          this.db
            .prepare("SELECT id FROM categories WHERE id = ? AND active = 1")
            .get(input.categoryId),
          "La categoría elegida no existe o está inactiva.",
        );
      }
      const timestamp = nowIso();
      const updateCategory = this.db.prepare(
        `UPDATE products SET category_id = ?, updated_at = ?, half_and_half_group_override =
          CASE WHEN category_id <> ? AND half_and_half_group_override <> '' THEN '' ELSE half_and_half_group_override END WHERE id = ?`,
      );
      const updateActive = this.db.prepare(
        "UPDATE products SET active = ?, updated_at = ? WHERE id = ?",
      );
      for (const productId of requestedIds) {
        if (input.categoryId != null)
          updateCategory.run(input.categoryId, timestamp, input.categoryId, productId);
        if (input.active != null)
          updateActive.run(input.active ? 1 : 0, timestamp, productId);
      }

      let changedPrices = 0;
      if (input.priceAdjustment) {
        const selectedBooks = input.priceAdjustment.bookIds;
        if (selectedBooks?.length) {
          const catalog = this.getPriceBooks();
          for (const product of before) {
            const current = product.priceBook ?? {
              baseMinor:
                product.prices.find((p) => p.priceListCode === "SALON")
                  ?.amountMinor ?? 0,
              overrides: {},
            };
            const next = applyBookAdjustment(
              current,
              catalog.books,
              [...new Set(selectedBooks)],
              input.priceAdjustment.mode,
              input.priceAdjustment.value,
            );
            this.db
              .prepare(
                "INSERT INTO product_price_book_bases(product_id,amount_minor) VALUES(?,?) ON CONFLICT(product_id) DO UPDATE SET amount_minor=excluded.amount_minor",
              )
              .run(product.id, next.baseMinor);
            this.db
              .prepare(
                "DELETE FROM product_price_book_overrides WHERE product_id=?",
              )
              .run(product.id);
            for (const [bookId, amount] of Object.entries(next.overrides))
              this.db
                .prepare(
                  "INSERT INTO product_price_book_overrides(product_id,book_id,amount_minor) VALUES(?,?,?)",
                )
                .run(product.id, bookId, amount);
            changedPrices += selectedBooks.length;
          }
          this.materializePriceBooks(requestedIds);
        } else {
          const { mode, value, priceListCodes } = input.priceAdjustment;
          for (const product of before) {
            const prices = product.prices.map((price) => {
              const code = price.priceListCode as PriceChannel;
              if (!priceListCodes.includes(code))
                return { priceListCode: code, amountMinor: price.amountMinor };
              const next =
                mode === "PERCENTAGE"
                  ? Math.round(price.amountMinor * (1 + value / 100))
                  : price.amountMinor + value;
              if (!Number.isSafeInteger(next) || next < 0)
                throw new Error(
                  `El ajuste deja un precio negativo o fuera del rango válido en ${product.name}.`,
                );
              changedPrices++;
              return { priceListCode: code, amountMinor: next };
            });
            reconcileLegacyPrices(this.db, product.id, prices);
          }
          this.materializePriceBooks(requestedIds);
        }
      }

      const after = this.listProducts(requestedIds);
      const batchId = randomUUID();
      this.audit({
        entityType: "PRODUCT_BATCH",
        entityId: batchId,
        action: "PRODUCTS_BULK_UPDATED",
        permission: "prices.bulk_update",
        reason: input.reason,
        before: {
          productIds: requestedIds,
          count: before.length,
          categories: [...new Set(before.map((product) => product.categoryId))],
          activeCount: before.filter((product) => product.active).length,
        },
        after: {
          categoryId: input.categoryId ?? null,
          active: input.active ?? null,
          priceAdjustment: input.priceAdjustment ?? null,
          changedPrices,
        },
        authorizerUserId: String(authorizer.id),
      });
      this.event("ProductBatch", batchId, "ProductsBulkUpdated", {
        productIds: requestedIds,
        categoryId: input.categoryId ?? null,
        active: input.active ?? null,
        priceAdjustment: input.priceAdjustment ?? null,
      });
      return after;
    });
    return run();
  }

  createModifier(input: {
    groupName: string;
    name: string;
    priceMinor: number;
  }): ModifierDto {
    const run = this.db.transaction(() => {
      const timestamp = nowIso();
      let group = this.db
        .prepare("SELECT id FROM modifier_groups WHERE name = ? COLLATE NOCASE")
        .get(input.groupName.trim()) as Row | undefined;
      if (!group) {
        group = { id: randomUUID() };
        this.db
          .prepare(
            `INSERT INTO modifier_groups(id, name, sort_order) VALUES (?, ?, (SELECT COALESCE(MAX(sort_order),0)+1 FROM modifier_groups))`,
          )
          .run(group.id, input.groupName.trim());
      }
      const id = randomUUID();
      this.db
        .prepare(
          `INSERT INTO modifiers(id, group_id, name, price_minor, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort_order),0)+1 FROM modifiers WHERE group_id = ?), ?, ?)`,
        )
        .run(
          id,
          group.id,
          input.name.trim(),
          input.priceMinor,
          group.id,
          timestamp,
          timestamp,
        );
      this.audit({
        entityType: "MODIFIER",
        entityId: id,
        action: "MODIFIER_CREATED",
      });
      return requireRow(
        this.listModifiers().find((modifier) => modifier.id === id),
        "No se pudo leer el modificador.",
      );
    });
    return run();
  }

  private financeExpenseDto(row: Row): FinanceExpenseDto {
    const hasReturn = Boolean(this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE expense_id=?").get(String(row.id)));
    const canUnmarkPayment = !hasReturn && row.paid_at != null && row.cancelled_at == null &&
      row.recurring_id == null && row.cash_movement_id == null;
    return {
      canRecoverMonthlyExpense: this.canRecoverFinanceMonthlyExpense(row),
      cashPaymentCorrection: hasReturn ? null : this.financeCashPaymentCorrectionInfo(String(row.id)),
      closedCashPaymentCorrection: hasReturn ? null : this.financeClosedCashPaymentCorrectionInfo(String(row.id)),
      returnInfo: this.financeExpenseReturnInfo(String(row.id)),
      canReceiveReturn: this.canReceiveFinanceExpenseReturn(row),
      revision: Number(row.revision ?? 0),
      canUnmarkPayment,
      cancelledAt: row.cancelled_at == null ? null : String(row.cancelled_at),
      cancellationReason: row.cancellation_reason == null ? null : String(row.cancellation_reason),
      id: String(row.id),
      title: String(row.title),
      category: String(row.category),
      kind: String(row.kind) as FinanceExpenseDto["kind"],
      amountMinor: Number(row.amount_minor),
      incurredOn: String(row.incurred_on),
      dueOn: String(row.due_on),
      paidAt: row.paid_at == null ? null : String(row.paid_at),
      paymentMethodCode:
        row.payment_method_code == null
          ? null
          : String(row.payment_method_code),
      employeeId: row.employee_id == null ? null : String(row.employee_id),
      employeeName:
        row.employee_name == null ? null : String(row.employee_name),
      recurringId: row.recurring_id == null ? null : String(row.recurring_id),
      note: row.note == null ? null : String(row.note),
    };
  }

  private canRecoverFinanceMonthlyExpense(row: Row): boolean {
    if (row.recurring_id == null || (row.kind !== "FIXED" && row.kind !== "PAYROLL") ||
        row.paid_at != null || row.cancelled_at != null || row.cash_movement_id != null ||
        !validIsoDate(String(row.incurred_on))) return false;
    const rule = this.db.prepare("SELECT id FROM finance_recurring WHERE id=?")
      .get(row.recurring_id) as Row | undefined;
    if (!rule) return false;
    return String(row.incurred_on) <= businessDateFromOpening(nowIso());
  }

  private financeExpenseReturnInfo(expenseId: string): FinanceExpenseDto["returnInfo"] {
    const row = this.db.prepare(`SELECT r.*,pm.code AS method_code,pm.name AS method_name,cs.number AS session_number
      FROM finance_expense_returns r JOIN payment_methods pm ON pm.id=r.payment_method_id
      LEFT JOIN cash_sessions cs ON cs.id=r.cash_session_id WHERE r.expense_id=?`).get(expenseId) as Row | undefined;
    if (!row) return null;
    return { id:String(row.id), expenseId:String(row.expense_id), expenseTitle:String(row.title_snapshot),
      expenseCategory:String(row.category_snapshot), amountMinor:Number(row.amount_minor), receivedOn:String(row.received_on),
      receivedAt:String(row.received_at), destination:String(row.destination) as "CASH_SESSION"|"EXTERNAL",
      paymentMethodCode:String(row.payment_method_code), paymentMethodName:String(row.payment_method_name),
      affectsCash:flag(row.affects_cash), cashSessionId:row.cash_session_id==null?null:String(row.cash_session_id),
      cashSessionNumber:row.cash_session_number==null?null:Number(row.cash_session_number),
      cashMovementId:row.cash_movement_id==null?null:String(row.cash_movement_id),
      originalMovementId:row.original_movement_id==null?null:String(row.original_movement_id), reason:String(row.reason) };
  }

  private canReceiveFinanceExpenseReturn(row: Row): boolean {
    if (row.kind !== "GENERAL" || row.paid_at == null || row.cancelled_at != null || row.recurring_id != null ||
        this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE expense_id=?").get(String(row.id))) return false;
    if (row.payment_method_id == null) return false;
    const method = this.db.prepare("SELECT code FROM payment_methods WHERE id=?").get(row.payment_method_id) as Row | undefined;
    if (!method || method.code === "ACCOUNT") return false;
    if (row.cash_movement_id == null) return true;
    const movement = this.db.prepare("SELECT * FROM cash_movements WHERE id=?").get(row.cash_movement_id) as Row | undefined;
    return !!movement && movement.type === "EXPENSE" && Number(movement.amount_minor) === Number(row.amount_minor) &&
      String(movement.payment_method_id ?? "") === String(row.payment_method_id) &&
      !this.db.prepare("SELECT 1 FROM cash_movements WHERE reference_id=?").get(row.cash_movement_id) &&
      !this.db.prepare("SELECT 1 FROM finance_expense_payment_corrections WHERE original_movement_id=?").get(row.cash_movement_id);
  }

  private financeCashPaymentCorrectionInfo(expenseId: string): FinanceExpenseDto["cashPaymentCorrection"] {
    const row = this.db.prepare(`SELECT e.paid_at,e.cancelled_at,e.recurring_id,e.amount_minor,
        e.payment_method_id,e.cash_movement_id,cm.id AS movement_id,cm.type AS movement_type,
        cm.cash_session_id,cm.amount_minor AS movement_amount,cm.payment_method_id AS movement_method_id,
        cm.affects_cash,cs.number AS cash_session_number,pm.name AS payment_method_name,
        EXISTS(SELECT 1 FROM finance_expense_payment_corrections c WHERE c.original_movement_id=cm.id) AS corrected,
        EXISTS(SELECT 1 FROM cash_movements rev WHERE rev.reference_id=cm.id) AS reversed
      FROM finance_expenses e
      LEFT JOIN cash_movements cm ON cm.id=e.cash_movement_id
      LEFT JOIN cash_sessions cs ON cs.id=cm.cash_session_id AND cs.status='OPEN'
      LEFT JOIN payment_methods pm ON pm.id=cm.payment_method_id
      WHERE e.id=?`).get(expenseId) as Row | undefined;
    if (!row || row.paid_at == null || row.cancelled_at != null || row.recurring_id != null ||
        row.cash_movement_id == null || row.movement_id == null || row.cash_session_number == null ||
        row.movement_type !== "EXPENSE" || row.corrected || row.reversed ||
        String(row.payment_method_id ?? "") !== String(row.movement_method_id ?? "") ||
        Number(row.amount_minor) !== Number(row.movement_amount) || row.payment_method_name == null)
      return null;
    return {
      cashSessionId: String(row.cash_session_id),
      cashSessionNumber: Number(row.cash_session_number),
      amountMinor: Number(row.movement_amount),
      paymentMethodName: String(row.payment_method_name),
      affectsCash: flag(row.affects_cash),
    };
  }

  private financeClosedCashPaymentCorrectionInfo(expenseId: string): FinanceExpenseDto["closedCashPaymentCorrection"] {
    const row = this.db.prepare(`SELECT e.paid_at,e.cancelled_at,e.recurring_id,e.kind,e.amount_minor,
        e.payment_method_id,e.cash_movement_id,cm.id AS movement_id,cm.type AS movement_type,cm.reference_id,
        cm.cash_session_id,cm.amount_minor AS movement_amount,cm.payment_method_id AS movement_method_id,
        cm.affects_cash,cs.number AS cash_session_number,cs.status AS session_status,pm.name AS payment_method_name,
        EXISTS(SELECT 1 FROM finance_expense_payment_corrections c WHERE c.original_movement_id=cm.id) AS corrected,
        EXISTS(SELECT 1 FROM finance_expense_closed_payment_corrections c WHERE c.original_movement_id=cm.id) AS closed_corrected,
        EXISTS(SELECT 1 FROM cash_movements rev WHERE rev.reference_id=cm.id) AS reversed
      FROM finance_expenses e LEFT JOIN cash_movements cm ON cm.id=e.cash_movement_id
      LEFT JOIN cash_sessions cs ON cs.id=cm.cash_session_id
      LEFT JOIN payment_methods pm ON pm.id=cm.payment_method_id WHERE e.id=?`).get(expenseId) as Row | undefined;
    if (!row || row.kind !== "GENERAL" || row.paid_at == null || row.cancelled_at != null || row.recurring_id != null ||
        row.cash_movement_id == null || row.movement_id == null || row.session_status !== "CLOSED" ||
        row.movement_type !== "EXPENSE" || row.reference_id != null || row.corrected || row.closed_corrected || row.reversed ||
        String(row.payment_method_id ?? "") !== String(row.movement_method_id ?? "") ||
        Number(row.amount_minor) !== Number(row.movement_amount) || row.payment_method_name == null ||
        this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE expense_id=?").get(expenseId)) return null;
    return { cashSessionId: String(row.cash_session_id), cashSessionNumber: Number(row.cash_session_number),
      amountMinor: Number(row.movement_amount), paymentMethodName: String(row.payment_method_name), affectsCash: flag(row.affects_cash) };
  }

  private batchFinanceExpenseDtos(rows: Row[]): FinanceExpenseDto[] {
    if (rows.length === 0) return [];
    const todayBusinessDate = businessDateFromOpening(nowIso());
    const paymentMethods = new Map<string, { code: string; name: string }>(
      (this.db.prepare("SELECT id, code, name FROM payment_methods").all() as Row[]).map((r) => [
        String(r.id),
        { code: String(r.code), name: String(r.name) },
      ]),
    );
    const recurringIds = new Set<string>(
      (this.db.prepare("SELECT id FROM finance_recurring").all() as Row[]).map((r) => String(r.id)),
    );

    const expenseIds = [...new Set(rows.map((r) => String(r.id)))];
    const movementIds = [
      ...new Set(
        rows
          .map((r) => r.cash_movement_id)
          .filter((id): id is string => id != null)
          .map(String),
      ),
    ];

    const returnsByExpenseId = new Map<string, Row>();
    const movementsById = new Map<string, Row>();
    const reversedMovementIds = new Set<string>();
    const correctedMovementIds = new Set<string>();
    const closedCorrectedMovementIds = new Set<string>();

    const CHUNK_SIZE = 400;
    for (let i = 0; i < expenseIds.length; i += CHUNK_SIZE) {
      const chunk = expenseIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(",");
      const returnRows = this.db
        .prepare(
          `SELECT r.*, pm.id AS pm_matched, cs.number AS session_number
           FROM finance_expense_returns r
           LEFT JOIN payment_methods pm ON pm.id = r.payment_method_id
           LEFT JOIN cash_sessions cs ON cs.id = r.cash_session_id
           WHERE r.expense_id IN (${placeholders})`,
        )
        .all(...chunk) as Row[];
      for (const ret of returnRows) returnsByExpenseId.set(String(ret.expense_id), ret);
    }

    for (let i = 0; i < movementIds.length; i += CHUNK_SIZE) {
      const chunk = movementIds.slice(i, i + CHUNK_SIZE);
      const placeholders = chunk.map(() => "?").join(",");
      const movementRows = this.db
        .prepare(
          `SELECT cm.id, cm.type, cm.reference_id, cm.cash_session_id, cm.amount_minor,
                  cm.payment_method_id, cm.affects_cash,
                  cs.number AS cash_session_number, cs.status AS session_status
           FROM cash_movements cm
           LEFT JOIN cash_sessions cs ON cs.id = cm.cash_session_id
           WHERE cm.id IN (${placeholders})`,
        )
        .all(...chunk) as Row[];
      for (const m of movementRows) movementsById.set(String(m.id), m);

      const reversedRows = this.db
        .prepare(`SELECT DISTINCT reference_id FROM cash_movements WHERE reference_id IN (${placeholders})`)
        .all(...chunk) as Row[];
      for (const r of reversedRows) reversedMovementIds.add(String(r.reference_id));

      const correctedRows = this.db
        .prepare(
          `SELECT original_movement_id FROM finance_expense_payment_corrections WHERE original_movement_id IN (${placeholders})`,
        )
        .all(...chunk) as Row[];
      for (const r of correctedRows) correctedMovementIds.add(String(r.original_movement_id));

      const closedCorrectedRows = this.db
        .prepare(
          `SELECT original_movement_id FROM finance_expense_closed_payment_corrections WHERE original_movement_id IN (${placeholders})`,
        )
        .all(...chunk) as Row[];
      for (const r of closedCorrectedRows) closedCorrectedMovementIds.add(String(r.original_movement_id));
    }

    return rows.map((row) => {
      const expenseId = String(row.id);
      const returnRow = returnsByExpenseId.get(expenseId);
      const hasReturn = returnRow !== undefined;
      const canUnmarkPayment =
        !hasReturn &&
        row.paid_at != null &&
        row.cancelled_at == null &&
        row.recurring_id == null &&
        row.cash_movement_id == null;

      const canRecoverMonthlyExpense =
        row.recurring_id != null &&
        (row.kind === "FIXED" || row.kind === "PAYROLL") &&
        row.paid_at == null &&
        row.cancelled_at == null &&
        row.cash_movement_id == null &&
        validIsoDate(String(row.incurred_on)) &&
        recurringIds.has(String(row.recurring_id)) &&
        String(row.incurred_on) <= todayBusinessDate;

      const returnInfo: FinanceExpenseDto["returnInfo"] =
        returnRow && returnRow.pm_matched != null
          ? {
              id: String(returnRow.id),
              expenseId: String(returnRow.expense_id),
              expenseTitle: String(returnRow.title_snapshot),
              expenseCategory: String(returnRow.category_snapshot),
              amountMinor: Number(returnRow.amount_minor),
              receivedOn: String(returnRow.received_on),
              receivedAt: String(returnRow.received_at),
              destination: String(returnRow.destination) as "CASH_SESSION" | "EXTERNAL",
              paymentMethodCode: String(returnRow.payment_method_code),
              paymentMethodName: String(returnRow.payment_method_name),
              affectsCash: flag(returnRow.affects_cash),
              cashSessionId: returnRow.cash_session_id == null ? null : String(returnRow.cash_session_id),
              cashSessionNumber: returnRow.cash_session_number == null ? null : Number(returnRow.cash_session_number),
              cashMovementId: returnRow.cash_movement_id == null ? null : String(returnRow.cash_movement_id),
              originalMovementId:
                returnRow.original_movement_id == null ? null : String(returnRow.original_movement_id),
              reason: String(returnRow.reason),
            }
          : null;

      const movement = row.cash_movement_id == null ? undefined : movementsById.get(String(row.cash_movement_id));
      const movementId = movement ? String(movement.id) : null;
      const movementMethodName =
        movement?.payment_method_id == null
          ? null
          : (paymentMethods.get(String(movement.payment_method_id))?.name ?? null);
      const corrected = movementId != null && correctedMovementIds.has(movementId);
      const closedCorrected = movementId != null && closedCorrectedMovementIds.has(movementId);
      const reversed = movementId != null && reversedMovementIds.has(movementId);

      const commonCorrectionValid =
        !hasReturn &&
        row.paid_at != null &&
        row.cancelled_at == null &&
        row.recurring_id == null &&
        row.cash_movement_id != null &&
        movement != null &&
        movement.type === "EXPENSE" &&
        !corrected &&
        !reversed &&
        String(row.payment_method_id ?? "") === String(movement.payment_method_id ?? "") &&
        Number(row.amount_minor) === Number(movement.amount_minor) &&
        movementMethodName != null;

      const cashPaymentCorrection: FinanceExpenseDto["cashPaymentCorrection"] =
        commonCorrectionValid && movement.session_status === "OPEN" && movement.cash_session_number != null
          ? {
              cashSessionId: String(movement.cash_session_id),
              cashSessionNumber: Number(movement.cash_session_number),
              amountMinor: Number(movement.amount_minor),
              paymentMethodName: movementMethodName,
              affectsCash: flag(movement.affects_cash),
            }
          : null;

      const closedCashPaymentCorrection: FinanceExpenseDto["closedCashPaymentCorrection"] =
        commonCorrectionValid &&
        row.kind === "GENERAL" &&
        movement.session_status === "CLOSED" &&
        movement.reference_id == null &&
        !closedCorrected
          ? {
              cashSessionId: String(movement.cash_session_id),
              cashSessionNumber: Number(movement.cash_session_number),
              amountMinor: Number(movement.amount_minor),
              paymentMethodName: movementMethodName,
              affectsCash: flag(movement.affects_cash),
            }
          : null;

      const expenseMethod =
        row.payment_method_id == null ? undefined : paymentMethods.get(String(row.payment_method_id));
      const canReceiveReturn =
        row.kind === "GENERAL" &&
        row.paid_at != null &&
        row.cancelled_at == null &&
        row.recurring_id == null &&
        !hasReturn &&
        expenseMethod != null &&
        expenseMethod.code !== "ACCOUNT" &&
        (row.cash_movement_id == null ||
          (!!movement &&
            movement.type === "EXPENSE" &&
            Number(movement.amount_minor) === Number(row.amount_minor) &&
            String(movement.payment_method_id ?? "") === String(row.payment_method_id) &&
            !reversed &&
            !corrected));

      return {
        canRecoverMonthlyExpense,
        cashPaymentCorrection,
        closedCashPaymentCorrection,
        returnInfo,
        canReceiveReturn,
        revision: Number(row.revision ?? 0),
        canUnmarkPayment,
        cancelledAt: row.cancelled_at == null ? null : String(row.cancelled_at),
        cancellationReason: row.cancellation_reason == null ? null : String(row.cancellation_reason),
        id: expenseId,
        title: String(row.title),
        category: String(row.category),
        kind: String(row.kind) as FinanceExpenseDto["kind"],
        amountMinor: Number(row.amount_minor),
        incurredOn: String(row.incurred_on),
        dueOn: String(row.due_on),
        paidAt: row.paid_at == null ? null : String(row.paid_at),
        paymentMethodCode: row.payment_method_code == null ? null : String(row.payment_method_code),
        employeeId: row.employee_id == null ? null : String(row.employee_id),
        employeeName: row.employee_name == null ? null : String(row.employee_name),
        recurringId: row.recurring_id == null ? null : String(row.recurring_id),
        note: row.note == null ? null : String(row.note),
      };
    });
  }

  private financeRecurringDto(row: Row): FinanceRecurringDto {
    return {
      id: String(row.id),
      title: String(row.title),
      category: String(row.category),
      kind: String(row.kind) as FinanceRecurringDto["kind"],
      amountMinor: Number(row.amount_minor),
      dayOfMonth: Number(row.day_of_month),
      startMonth: String(row.start_month),
      employeeId: row.employee_id == null ? null : String(row.employee_id),
      active: flag(row.active),
      stopMonth: row.stop_month == null ? null : String(row.stop_month),
    };
  }

  private financeExpense(id: string): FinanceExpenseDto {
    const row = requireRow(
      this.db
        .prepare(
          `SELECT e.*, u.full_name AS employee_name, pm.code AS payment_method_code
      FROM finance_expenses e LEFT JOIN users u ON u.id = e.employee_id
      LEFT JOIN payment_methods pm ON pm.id = e.payment_method_id WHERE e.id = ?`,
        )
        .get(id) as Row | undefined,
      "El gasto no existe.",
    );
    return this.financeExpenseDto(row);
  }

  private materializeRecurring(from: string, to: string) {
    const rules = this.db
      .prepare(
        "SELECT * FROM finance_recurring WHERE start_month <= ? AND (stop_month IS NULL OR stop_month >= ?)",
      )
      .all(to.slice(0, 7), from.slice(0, 7)) as Row[];
    const insert = this.db
      .prepare(`INSERT OR IGNORE INTO finance_expenses(id,title,category,kind,amount_minor,incurred_on,due_on,employee_id,recurring_id,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`);
    let month = from.slice(0, 7);
    while (month <= to.slice(0, 7)) {
      const [year, number] = month.split("-").map(Number);
      for (const rule of rules) {
        if (
          String(rule.start_month) > month ||
          (rule.stop_month && String(rule.stop_month) < month)
        )
          continue;
        const lastDay = new Date(Date.UTC(year!, number!, 0)).getUTCDate();
        const day = Math.min(Number(rule.day_of_month), lastDay);
        const date = `${month}-${String(day).padStart(2, "0")}`;
        insert.run(
          randomUUID(),
          rule.title,
          rule.category,
          rule.kind,
          rule.amount_minor,
          date,
          date,
          rule.employee_id,
          rule.id,
          nowIso(),
        );
      }
      month = new Date(Date.UTC(year!, number!, 1)).toISOString().slice(0, 7);
    }
  }

  getFinanceProductCosts(): FinanceReportDto["productCosts"] {
    assertPermission(this.currentUser().permissions, "finance.view");
    return readProductCosts(this.db, "all");
  }

  getFinanceReport(input: { from: string; to: string; readOnly?: boolean }): FinanceReportDto {
    assertPermission(this.currentUser().permissions, "finance.view");
    const valid = /^\d{4}-\d{2}-\d{2}$/;
    if (
      !valid.test(input.from) ||
      !valid.test(input.to) ||
      input.from > input.to ||
      Number.isNaN(Date.parse(input.from)) ||
      Number.isNaN(Date.parse(input.to)) ||
      (Date.parse(input.to) - Date.parse(input.from)) / 86_400_000 > 1096
    )
      throw new Error("Elegí un período válido de hasta tres años.");
    if (!input.readOnly)
      this.db.transaction(() =>
        this.materializeRecurring(input.from, input.to),
      )();
    const financeExpenses = this.batchFinanceExpenseDtos(
      this.db
        .prepare(
          `SELECT e.*, u.full_name AS employee_name, pm.code AS payment_method_code
      FROM finance_expenses e LEFT JOIN users u ON u.id = e.employee_id
      LEFT JOIN payment_methods pm ON pm.id = e.payment_method_id
      WHERE e.incurred_on BETWEEN ? AND ? ORDER BY e.incurred_on DESC, e.created_at DESC`,
        )
        .all(input.from, input.to) as Row[],
    );
    const cashExpenses = (
      this.db
        .prepare(
          `SELECT cm.id, cm.amount_minor, cm.reason, cm.created_at, cs.business_date, pm.code AS payment_method_code
      FROM cash_movements cm JOIN cash_sessions cs ON cs.id = cm.cash_session_id
      LEFT JOIN payment_methods pm ON pm.id = cm.payment_method_id
      WHERE cm.type = 'EXPENSE' AND cs.business_date BETWEEN ? AND ?
        AND cm.reference_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM cash_movements reversal WHERE reversal.reference_id = cm.id)
        AND NOT EXISTS (SELECT 1 FROM finance_expenses e WHERE e.cash_movement_id = cm.id)
        AND NOT EXISTS (SELECT 1 FROM finance_expense_closed_payment_corrections c WHERE c.original_movement_id = cm.id)
        AND NOT (
          (EXISTS (SELECT 1 FROM orders delivery WHERE delivery.id = cm.order_id AND delivery.type = 'DELIVERY') AND (
            cm.reason LIKE 'Pago de envío a repartidor: Pedido #%'
            OR cm.reason LIKE 'Liquidación de reparto%'
          ))
          OR (cm.order_id IS NULL AND EXISTS (
            SELECT 1 FROM delivery_ledger dl LEFT JOIN users driver ON driver.id = dl.driver_user_id
            WHERE dl.direction = 'BUSINESS_OWES_DRIVER' AND dl.status = 'SETTLED'
              AND dl.settled_at = cm.created_at AND dl.settled_amount_minor = cm.amount_minor
              AND cm.reason = CASE WHEN driver.full_name IS NOT NULL
                THEN 'Liquidación de reparto (' || driver.full_name || '): ' || dl.settlement_reason
                ELSE 'Liquidación de reparto: ' || dl.settlement_reason END
          ))
        )
      ORDER BY cm.created_at DESC`,
        )
        .all(input.from, input.to) as Row[]
    ).map((row): FinanceExpenseDto => ({
      id: `cash-${String(row.id)}`,
      title: String(row.reason || "Gasto de caja"),
      category: "Caja sin clasificar",
      kind: "GENERAL",
      amountMinor: Number(row.amount_minor),
      incurredOn: String(row.business_date),
      dueOn: String(row.business_date),
      paidBusinessDate: String(row.business_date),
      paidAt: String(row.created_at),
      paymentMethodCode:
        row.payment_method_code == null
          ? null
          : String(row.payment_method_code),
      employeeId: null,
      employeeName: null,
      recurringId: null,
      note: "Movimiento de caja existente",
    }));
    const expenses = [...financeExpenses, ...cashExpenses].sort((a, b) =>
      b.incurredOn.localeCompare(a.incurredOn),
    );
    const activeExpenses = expenses.filter((item) => !item.cancelledAt);
    const recurring = (
      this.db
        .prepare(
          "SELECT * FROM finance_recurring ORDER BY active DESC, title COLLATE NOCASE",
        )
        .all() as Row[]
    ).map((row) => this.financeRecurringDto(row));
    const financeInsights: FinanceInsightsDto = {
      orderMoneyDetails: [],
      productMargins: [],
      channelMargins: [],
      unknownCostSalesMinor: 0,
      commercialRefundsMinor: 0,
      unknownCostOrders: [],
      dueAgenda: [],
      paidAgenda: [],
    };
    const paidFinanceRows = this.db
      .prepare(
        `SELECT e.*,u.full_name AS employee_name,pm.code AS payment_method_code,
          COALESCE(cs.business_date,business_date(e.paid_at)) AS paid_business_date FROM finance_expenses e
          LEFT JOIN users u ON u.id=e.employee_id LEFT JOIN payment_methods pm ON pm.id=e.payment_method_id
          LEFT JOIN cash_movements cm ON cm.id=e.cash_movement_id LEFT JOIN cash_sessions cs ON cs.id=cm.cash_session_id
          WHERE e.paid_at IS NOT NULL AND e.cancelled_at IS NULL
            AND COALESCE(cs.business_date,business_date(e.paid_at)) BETWEEN ? AND ?`,
      )
      .all(input.from, input.to) as Row[];
    const paidFinanceDtos = this.batchFinanceExpenseDtos(paidFinanceRows);
    financeInsights.paidAgenda = [
      ...paidFinanceRows.map((row, index) => ({
        ...paidFinanceDtos[index]!,
        paidBusinessDate: String(row.paid_business_date),
      })),
      ...cashExpenses,
    ].sort((a, b) => (a.paidAt ?? "").localeCompare(b.paidAt ?? ""));
    const agendaBase =
      input.to > businessDateFromOpening(nowIso())
        ? input.to
        : businessDateFromOpening(nowIso());
    const agendaEnd = new Date(`${agendaBase}T00:00:00Z`);
    agendaEnd.setUTCDate(agendaEnd.getUTCDate() + 60);
    const agendaTo = agendaEnd.toISOString().slice(0, 10);
    const earliestRecurring = recurring
      .filter((item) => item.active || item.stopMonth)
      .reduce<string | null>(
        (earliest, item) =>
          !earliest || item.startMonth < earliest ? item.startMonth : earliest,
        null,
      );
    const actualDue = this.batchFinanceExpenseDtos(
      this.db
        .prepare(
          `SELECT e.*,u.full_name AS employee_name,pm.code AS payment_method_code
      FROM finance_expenses e LEFT JOIN users u ON u.id=e.employee_id LEFT JOIN payment_methods pm ON pm.id=e.payment_method_id
      WHERE e.paid_at IS NULL AND e.cancelled_at IS NULL AND e.due_on <= ? ORDER BY e.due_on,e.incurred_on,e.title COLLATE NOCASE`,
        )
        .all(agendaTo) as Row[],
    );
    const employeeNames = new Map(
      (this.db.prepare("SELECT id,full_name FROM users").all() as Row[]).map((row) => [String(row.id), String(row.full_name)]),
    );
    const existingRecurring = this.db.prepare("SELECT recurring_id AS recurringId, incurred_on AS incurredOn FROM finance_expenses WHERE recurring_id IS NOT NULL").all() as Array<{recurringId:string;incurredOn:string}>;
    const forecasts = earliestRecurring
      ? projectFinanceRecurringExpenses(recurring,existingRecurring,`${earliestRecurring}-01`,agendaTo,(id)=>employeeNames.get(id)??null)
      : [];
    financeInsights.dueAgenda = [...actualDue, ...forecasts].sort((a, b) => a.dueOn.localeCompare(b.dueOn));
    const orderRows = this.db
      .prepare(
        `SELECT o.id, COALESCE(o.shift_number,o.number) AS number, o.total_minor, o.deposit_minor, o.discount_minor, o.type, o.delivery_fee_minor,
      o.delivery_fee_belongs_to_driver, o.driver_remuneration_minor, cs.business_date,
      COALESCE((SELECT SUM(pr.amount_minor) FROM payment_refunds pr WHERE pr.order_id = o.id),0) AS refunds_minor
      FROM orders o JOIN cash_sessions cs ON cs.id = o.cash_session_created_id
      WHERE o.lifecycle_status = 'CONFIRMED' AND o.operational_status <> 'CANCELLED'
      AND cs.business_date BETWEEN ? AND ?`,
      )
      .all(input.from, input.to) as Row[];
    const defaultDriverOwnership = this.getSettings().deliveryFeeBelongsToDriver ?? true;
    const deliveryCost = (row: Row) => row.type === "DELIVERY"
      ? driverRemuneration(Number(row.delivery_fee_minor), row.delivery_fee_belongs_to_driver == null ? defaultDriverOwnership : flag(row.delivery_fee_belongs_to_driver), row.driver_remuneration_minor == null ? null : Number(row.driver_remuneration_minor)) : 0;
    const channelByOrder = new Map(orderRows.map((row) => [String(row.id), String(row.type)]));
    const orderIds = orderRows.map((row) => String(row.id));
    const moneyDetailsByOrder = new Map<
      string,
      FinanceInsightsDto["orderMoneyDetails"][number]
    >();
    if (orderIds.length) {
      const movements = this.db
        .prepare(
          `SELECT * FROM (
        SELECT p.id, p.order_id, 'PAYMENT' AS kind, p.amount_minor, p.created_at,
          cs.business_date, pm.code AS method_code, pm.name AS method_name, p.reference AS reason
        FROM payments p JOIN cash_sessions cs ON cs.id=p.cash_session_id
          JOIN payment_methods pm ON pm.id=p.payment_method_id
        WHERE p.order_id IN (SELECT value FROM json_each(?)) AND p.voided_at IS NULL
        UNION ALL
        SELECT r.id, r.order_id, 'REFUND', r.amount_minor, r.created_at,
          cs.business_date, pm.code, pm.name, r.reason
        FROM payment_refunds r JOIN cash_sessions cs ON cs.id=r.cash_session_id
          JOIN payments p ON p.id=r.payment_id JOIN payment_methods pm ON pm.id=p.payment_method_id
        WHERE r.order_id IN (SELECT value FROM json_each(?))
        UNION ALL
        SELECT cm.id, cm.order_id, 'CHANGE', cm.amount_minor, cm.created_at,
          cs.business_date, pm.code, pm.name, cm.reason
        FROM cash_movements cm JOIN cash_sessions cs ON cs.id=cm.cash_session_id
          JOIN payment_methods pm ON pm.id=cm.payment_method_id
        WHERE cm.order_id IN (SELECT value FROM json_each(?)) AND cm.type='REFUND' AND cm.reason LIKE 'Vuelto cobro pedido #%'
      ) events ORDER BY events.created_at, events.id`,
        )
        .all(
          JSON.stringify(orderIds),
          JSON.stringify(orderIds),
          JSON.stringify(orderIds),
        ) as Row[];
      const byOrder = new Map<string, Row[]>();
      for (const movement of movements) {
        const key = String(movement.order_id),
          rows = byOrder.get(key) ?? [];
        rows.push(movement);
        byOrder.set(key, rows);
      }
      for (const row of orderRows) {
        const orderId = String(row.id),
          events = byOrder.get(orderId) ?? [];
        let collected = 0,
          returnedChange = 0;
        const details = events.map((event) => {
          const amount = Number(event.amount_minor);
          if (event.kind === "PAYMENT" && event.method_code !== "ACCOUNT")
            collected += amount;
          else if (event.kind === "CHANGE") returnedChange += amount;
          return {
            id: String(event.id),
            kind: String(event.kind) as "PAYMENT" | "REFUND" | "CHANGE",
            amountMinor: amount,
            businessDate: String(event.business_date),
            occurredAt: String(event.created_at),
            paymentMethodCode:
              event.method_code == null ? null : String(event.method_code),
            paymentMethodName:
              event.method_name == null ? null : String(event.method_name),
            reason: event.reason == null ? null : String(event.reason),
          };
        });
        const recovery = calculateFinanceRecovery({
          totalMinor: Number(row.total_minor),
          depositMinor: Number(row.deposit_minor ?? 0),
          movements: details,
        });
        const refunded = recovery.refundMinor,
          recovered = recovery.recoveredMinor,
          effectiveRefund = recovery.effectiveRefundMinor,
          netSales = recovery.netSalesMinor;
        financeInsights.commercialRefundsMinor! += effectiveRefund;
        financeInsights.orderMoneyDetails.push({
          orderId,
          orderNumber: Number(row.number ?? 0),
          businessDate: String(row.business_date),
          type: String(row.type),
          totalMinor: Number(row.total_minor),
          depositMinor: Number(row.deposit_minor ?? 0),
          discountMinor: Number(row.discount_minor ?? 0),
          collectedMinor: collected,
          refundedMinor: refunded,
          recoveredMinor: recovered,
          effectiveRefundMinor: effectiveRefund,
          netCollectedMinor: collected - refunded - returnedChange,
          netSalesMinor: netSales,
          movements: details,
          productSales: [],
        });
        moneyDetailsByOrder.set(
          orderId,
          financeInsights.orderMoneyDetails[
            financeInsights.orderMoneyDetails.length - 1
          ]!,
        );
      }
      const lines = this.db
        .prepare(
          `SELECT oi.id,oi.order_id,oi.product_id,oi.product_name_snapshot,oi.quantity,
        oi.unit_price_minor_snapshot,oi.discount_minor_snapshot,oc.total_cost_minor,o.subtotal_minor,o.total_minor,o.deposit_minor,
        o.discount_minor,COALESCE((SELECT SUM(m.unit_price_minor_snapshot) FROM order_item_modifiers m WHERE m.order_item_id=oi.id),0) AS modifiers_minor,
        cs.business_date,o.number FROM order_items oi JOIN orders o ON o.id=oi.order_id
        JOIN cash_sessions cs ON cs.id=o.cash_session_created_id LEFT JOIN finance_order_item_costs oc ON oc.order_item_id=oi.id
        WHERE oi.order_id IN (SELECT value FROM json_each(?))`,
        )
        .all(JSON.stringify(orderIds)) as Row[];
      const productMap = new Map<
        string,
        FinanceInsightsDto["productMargins"][number]
      >();
      const unknownByOrder = new Map<
        string,
        FinanceInsightsDto["unknownCostOrders"][number]
      >();
      const lineGross = new Map<string, number>();
      const salesByLineId = new Map<string, number>();
      const linesByOrder = new Map<string, Row[]>();
      const grossByOrder = new Map<string, number>();
      for (const line of lines) {
        const orderId = String(line.order_id),
          group = linesByOrder.get(orderId) ?? [];
        group.push(line);
        linesByOrder.set(orderId, group);
      }
      for (const line of lines) {
        const gross = Math.max(
          0,
          Number(line.unit_price_minor_snapshot) * Number(line.quantity) -
            Number(line.discount_minor_snapshot ?? 0) +
            Number(line.modifiers_minor ?? 0),
        );
        lineGross.set(String(line.id), gross);
        grossByOrder.set(
          String(line.order_id),
          (grossByOrder.get(String(line.order_id)) ?? 0) + gross,
        );
      }
      for (const row of orderRows) {
        const orderId = String(row.id),
          orderLines = linesByOrder.get(orderId) ?? [],
          weights = orderLines.map(
            (line) => lineGross.get(String(line.id)) ?? 0,
          ),
          weightTotal = grossByOrder.get(orderId) ?? 0;
        const detail = moneyDetailsByOrder.get(orderId);
        if (!detail) continue;
        const target = Math.max(
          0,
          detail.netSalesMinor - Number(row.delivery_fee_minor ?? 0),
        );
        const allocations = weights.map((weight) =>
          weightTotal ? Math.floor((target * weight) / weightTotal) : 0,
        );
        let remainder = target - allocations.reduce((sum, n) => sum + n, 0);
        for (
          let index = 0;
          remainder > 0 && index < allocations.length;
          index++, remainder--
        )
          allocations[index]!++;
        detail.productSales = orderLines.map((line, index) => {
          salesByLineId.set(String(line.id), allocations[index] ?? 0);
          return {
            productId: line.product_id == null ? null : String(line.product_id),
            productName: String(line.product_name_snapshot),
            salesMinor: allocations[index] ?? 0,
          };
        });
      }
      for (const line of lines) {
        const id = String(
            line.product_id ?? "unknown:" + line.product_name_snapshot,
          ),
          name = String(line.product_name_snapshot),
          orderId = String(line.order_id);
        const agg = productMap.get(id) ?? {
          productId: line.product_id == null ? null : String(line.product_id),
          productName: name,
          quantity: 0,
          salesMinor: 0,
          cogsMinor: 0,
          grossMarginMinor: 0,
          unknownCostSalesMinor: 0,
          lineCount: 0,
        };
        const sales = salesByLineId.get(String(line.id)) ?? 0;
        agg.quantity += Number(line.quantity);
        agg.salesMinor += sales;
        agg.lineCount++;
        if (line.total_cost_minor == null) {
          agg.unknownCostSalesMinor += sales;
          financeInsights.unknownCostSalesMinor += sales;
          const unknown = unknownByOrder.get(orderId) ?? {
            orderId,
            orderNumber: Number(line.number),
            businessDate: String(line.business_date),
            unknownCostSalesMinor: 0,
            lineIds: [],
            productNames: [],
          };
          unknown.unknownCostSalesMinor += sales;
          unknown.lineIds.push(String(line.id));
          unknown.productNames.push(name);
          unknownByOrder.set(orderId, unknown);
        } else agg.cogsMinor += Number(line.total_cost_minor);
        productMap.set(id, agg);
      }
      financeInsights.productMargins = [...productMap.values()]
        .map((p) => ({ ...p, grossMarginMinor: p.salesMinor - p.cogsMinor }))
        .sort((a, b) => b.salesMinor - a.salesMinor);
      financeInsights.unknownCostOrders = [...unknownByOrder.values()];
      const channels = new Map<
        string,
        FinanceInsightsDto["channelMargins"][number]
      >();
      for (const row of orderRows) {
        const channel = String(row.type),
          a = channels.get(channel) ?? {
            channel,
            salesMinor: 0,
            cogsMinor: 0,
            deliveryCostsMinor: 0,
            grossMarginMinor: 0,
            orderCount: 0,
          };
        a.salesMinor +=
          moneyDetailsByOrder.get(String(row.id))?.netSalesMinor ??
          Number(row.total_minor) + Number(row.deposit_minor ?? 0);
        a.orderCount++;
        a.deliveryCostsMinor += deliveryCost(row);
        channels.set(channel, a);
      }
      for (const line of lines) {
        const channel = channelByOrder.get(String(line.order_id)) ?? "UNKNOWN";
        const a = channels.get(channel);
        if (a && line.total_cost_minor != null)
          a.cogsMinor += Number(line.total_cost_minor);
      }
      financeInsights.channelMargins = [...channels.values()].map((a) => ({
        ...a,
        grossMarginMinor: a.salesMinor - a.cogsMinor - a.deliveryCostsMinor,
      }));
    }
    const costRows = this.db
      .prepare(
        `SELECT o.id AS order_id, oc.total_cost_minor
      FROM orders o JOIN order_items oi ON oi.order_id = o.id
      JOIN cash_sessions cs ON cs.id = o.cash_session_created_id
      LEFT JOIN finance_order_item_costs oc ON oc.order_item_id = oi.id
      WHERE o.lifecycle_status = 'CONFIRMED' AND o.operational_status <> 'CANCELLED'
      AND cs.business_date BETWEEN ? AND ?`,
      )
      .all(input.from, input.to) as Row[];
    const purchasesInPeriod = this.db.prepare(
      "SELECT id,total_minor FROM purchases WHERE cancelled_at IS NULL AND business_date(created_at) BETWEEN ? AND ?",
    ).all(input.from, input.to) as Row[];
    let purchasesTotal = 0n;
    const lineCorrections = this.db.prepare(`SELECT purchase_item_id,line_total_minor FROM (
      SELECT c.purchase_item_id,c.corrected_line_total_minor AS line_total_minor,c.purchase_revision FROM purchase_item_cost_corrections c
      UNION ALL SELECT q.purchase_item_id,q.effective_line_total_minor AS line_total_minor,q.purchase_revision FROM purchase_item_quantity_corrections q
    ) WHERE purchase_item_id IN (SELECT id FROM purchase_items WHERE purchase_id=?) ORDER BY purchase_revision DESC`);
    const originalLines = this.db.prepare("SELECT id,line_total_minor FROM purchase_items WHERE purchase_id=?");
    for (const purchase of purchasesInPeriod) {
      const lines = new Map<string, bigint>();
      for (const correction of lineCorrections.all(purchase.id) as Row[])
        if (!lines.has(String(correction.purchase_item_id))) lines.set(String(correction.purchase_item_id), BigInt(correction.line_total_minor as number));
      if (!lines.size) purchasesTotal += BigInt(purchase.total_minor as number);
      else {
        for (const line of originalLines.all(purchase.id) as Row[])
          purchasesTotal += lines.get(String(line.id)) ?? BigInt(line.line_total_minor as number);
      }
      if (purchasesTotal > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("El total de compras excede el límite seguro permitido.");
    }
    const purchasesMinor = Number(purchasesTotal);
    const salesMinor = financeInsights.orderMoneyDetails.reduce((sum, row) => sum + row.netSalesMinor, 0);
    const refundsMinor = orderRows.reduce(
      (sum, row) => sum + Number(row.refunds_minor),
      0,
    );
    const cogsMinor = costRows.reduce(
      (sum, row) => sum + Number(row.total_cost_minor ?? 0),
      0,
    );
    // The fee is a cost of the order, not an additional expense when cash is settled.
    const deliveryCostsMinor = orderRows.reduce(
      (sum, row) => sum + deliveryCost(row),
      0,
    );
    const expensesMinor = activeExpenses.reduce(
      (sum, item) => sum + item.amountMinor,
      0,
    );
    const returns = this.db.prepare(`SELECT r.*, r.title_snapshot AS title, r.category_snapshot AS category,
      pm.code AS payment_method_code,pm.name AS payment_method_name FROM finance_expense_returns r
      JOIN payment_methods pm ON pm.id=r.payment_method_id WHERE r.received_on BETWEEN ? AND ? ORDER BY r.received_on DESC,r.received_at DESC`).all(input.from,input.to) as Row[];
    const expenseReturnsMinor = returns.reduce((sum,row)=>sum+Number(row.amount_minor),0);
    const payrollMinor = activeExpenses
      .filter((item) => item.kind === "PAYROLL")
      .reduce((sum, item) => sum + item.amountMinor, 0);
    const fixedMinor = activeExpenses
      .filter((item) => item.kind === "FIXED")
      .reduce((sum, item) => sum + item.amountMinor, 0);
    const monthlyMap = new Map<
      string,
      {
        month: string;
        salesMinor: number;
        cogsMinor: number;
        deliveryCostsMinor: number;
        expensesMinor: number;
        expenseReturnsMinor: number;
      }
    >();
    const monthRow = (month: string) => {
      let entry = monthlyMap.get(month);
      if (!entry) {
        entry = {
          month,
          salesMinor: 0,
          cogsMinor: 0,
          deliveryCostsMinor: 0,
          expensesMinor: 0,
          expenseReturnsMinor: 0,
        };
        monthlyMap.set(month, entry);
      }
      return entry;
    };
    const orderMonths = new Map(
      orderRows.map((row) => [
        String(row.id),
        String(row.business_date).slice(0, 7),
      ]),
    );
    for (const row of orderRows) {
      monthRow(orderMonths.get(String(row.id))!).salesMinor += moneyDetailsByOrder.get(String(row.id))?.netSalesMinor ?? Number(row.total_minor)+Number(row.deposit_minor??0)-Number(row.refunds_minor);
      monthRow(orderMonths.get(String(row.id))!).deliveryCostsMinor +=
        deliveryCost(row);
    }
    for (const row of costRows)
      monthRow(orderMonths.get(String(row.order_id))!).cogsMinor += Number(
        row.total_cost_minor ?? 0,
      );
    for (const item of activeExpenses)
      monthRow(item.incurredOn.slice(0, 7)).expensesMinor += item.amountMinor;
    for (const item of returns) monthRow(String(item.received_on).slice(0,7)).expenseReturnsMinor += Number(item.amount_minor);
    const report: FinanceReportDto = {
      ...financeInsights,
      from: input.from,
      to: input.to,
      salesMinor,
      refundsMinor,
      cogsMinor,
      deliveryCostsMinor,
      unknownCostItems: costRows.filter((row) => row.total_cost_minor == null)
        .length,
      costedItems: costRows.filter((row) => row.total_cost_minor != null)
        .length,
      expensesMinor,
      expenseReturnsMinor,
      netExpensesMinor: expensesMinor - expenseReturnsMinor,
      expenseReturns: returns.map((row): FinanceExpenseReturnDto => ({
        id:String(row.id), expenseId:String(row.expense_id), expenseTitle:String(row.title_snapshot), expenseCategory:String(row.category_snapshot),
        amountMinor:Number(row.amount_minor), receivedOn:String(row.received_on), receivedAt:String(row.received_at),
        destination:String(row.destination) as "CASH_SESSION"|"EXTERNAL", paymentMethodCode:String(row.payment_method_code), paymentMethodName:String(row.payment_method_name),
        affectsCash:flag(row.affects_cash), cashSessionId:row.cash_session_id==null?null:String(row.cash_session_id), cashSessionNumber:row.cash_session_number==null?null:Number(row.cash_session_number),
        cashMovementId:row.cash_movement_id==null?null:String(row.cash_movement_id), originalMovementId:row.original_movement_id==null?null:String(row.original_movement_id),reason:String(row.reason),
      })),
      payrollMinor,
      fixedMinor,
      unpaidMinor: activeExpenses
        .filter((item) => !item.paidAt)
        .reduce((sum, item) => sum + item.amountMinor, 0),
      purchasesMinor,
      grossProfitMinor: salesMinor - cogsMinor - deliveryCostsMinor,
      estimatedOperatingProfitMinor:
        salesMinor - cogsMinor - deliveryCostsMinor - expensesMinor + expenseReturnsMinor,
      expenses,
      recurring,
      productCosts: readProductCosts(this.db, "active"),
      monthly: [...monthlyMap.values()].sort((a, b) =>
        a.month.localeCompare(b.month),
      ).map(({expenseReturnsMinor, ...row}) => expenseReturnsMinor > 0
        ? {...row, expenseReturnsMinor, netExpensesMinor:row.expensesMinor-expenseReturnsMinor} : row),
    };
    return withFinanceBookResults(report, readFinanceBookEvents(this.db));
  }

  getFinanceBooks(input: FinanceBooksInput): FinanceBooksDto {
    assertPermission(this.currentUser().permissions, "finance.view");
    return buildFinanceBooks(readFinanceBookEvents(this.db), input, readFinanceBookSources(this.db, this.financeSourcePurchases()));
  }

  postFinanceEntry(input: FinanceEntryInput): FinanceBookEvent {
    assertPermission(this.currentUser().permissions, "finance.manage");
    const authorizer = this.authorizePin(input.authorizerPin, "finance.manage");
    return this.idempotentTransaction(input.idempotencyKey, undefined, "postFinanceEntry", undefined, withoutAuthorizerPin(input), () => {
      const events = readFinanceBookEvents(this.db);
      const sources = readFinanceBookSources(this.db, this.financeSourcePurchases());
      if (input.kind === "month_close") sources.pnlByMonth = {
        [input.month]: financeClosingSnapshot(this.getFinanceReport(financeMonthRange(input.month))),
      };
      const event = validateFinanceEntry(events, input, {actorId:String(authorizer.id),actorName:String(authorizer.full_name)}, sources);
      applyFinanceScheduleChange(this.db, event);
      saveFinanceBookEvent(this.db, event);
      this.audit({entityType:"FINANCE_BOOK",entityId:event.id,action:"FINANCE_BOOK_ENTRY",permission:"finance.manage",reason:input.reason,after:event,authorizerUserId:String(authorizer.id)});
      return event;
    });
  }

  createFinanceExpense(input: CreateFinanceExpenseInput): FinanceExpenseDto {
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "createFinanceExpense",
      undefined,
      withoutAuthorizerPin(input),
      () => {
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
        if (input.employeeId)
          requireRow(
            this.db
              .prepare("SELECT id FROM users WHERE id = ?")
              .get(input.employeeId) as Row | undefined,
            "El empleado no existe.",
          );
        const dueOn = input.dueOn ?? input.incurredOn;
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(dueOn) ||
          Number.isNaN(Date.parse(dueOn))
        )
          throw new Error("La fecha de vencimiento no es válida.");
        const id = randomUUID();
        this.db
          .prepare(
            `INSERT INTO finance_expenses(id,title,category,kind,amount_minor,incurred_on,due_on,employee_id,note,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            id,
            input.title.trim(),
            input.category.trim(),
            input.kind,
            input.amountMinor,
            input.incurredOn,
            dueOn,
            input.employeeId ?? null,
            input.note?.trim() || null,
            nowIso(),
          );
        this.audit({
          entityType: "FINANCE_EXPENSE",
          entityId: id,
          action: "FINANCE_EXPENSE_CREATED",
          permission: "finance.manage",
          authorizerUserId: String(authorizer.id),
          after: withoutAuthorizerPin(input),
        });
        return this.financeExpense(id);
      },
    );
  }

  correctFinanceExpense(input: CorrectFinanceExpenseInput): FinanceExpenseDto {
    assertPermission(this.currentUser().permissions, "finance.manage");
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "correctFinanceExpense", undefined, { operation: "correctFinanceExpense", input: withoutAuthorizerPin(input) }, () => {
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error("La revisión esperada no es válida.");
      if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
      if (!boundedText(input.title, 160) || !boundedText(input.category, 160) || (input.note != null && input.note.length > 1000) || !["GENERAL", "FIXED", "PAYROLL"].includes(input.kind) || !Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || !validIsoDate(input.incurredOn)) throw new Error("Completá un gasto válido.");
      const dueOn = input.dueOn ?? input.incurredOn;
      if (!validIsoDate(dueOn)) throw new Error("La fecha de vencimiento no es válida.");
      if (input.kind === "PAYROLL" && !input.employeeId) throw new Error("Seleccioná un empleado para el sueldo.");
      if (input.employeeId) requireRow(this.db.prepare("SELECT id FROM users WHERE id = ?").get(input.employeeId) as Row | undefined, "El empleado no existe.");
      const before = this.financeExpense(input.expenseId);
      if (before.cancelledAt) throw new Error("No se puede corregir un gasto cancelado.");
      if (before.paidAt) throw new Error("No se puede corregir un gasto pagado.");
      if (before.recurringId) throw new Error("No se puede corregir un gasto recurrente.");
      if ((this.db.prepare("SELECT cash_movement_id FROM finance_expenses WHERE id=?").get(input.expenseId) as Row).cash_movement_id != null) throw new Error("No se puede corregir un gasto vinculado a caja.");
      const result = this.db.prepare(`UPDATE finance_expenses SET title=?,category=?,kind=?,amount_minor=?,incurred_on=?,due_on=?,employee_id=?,note=?,revision=revision+1 WHERE id=? AND revision=? AND paid_at IS NULL AND recurring_id IS NULL AND cancelled_at IS NULL AND cash_movement_id IS NULL`).run(input.title.trim(), input.category.trim(), input.kind, input.amountMinor, input.incurredOn, dueOn, input.employeeId ?? null, input.note?.trim() || null, input.expenseId, input.expectedRevision);
      if (result.changes !== 1) throw new Error("El gasto fue modificado; actualizá la información antes de corregirlo.");
      const after = this.financeExpense(input.expenseId);
      this.audit({ entityType: "FINANCE_EXPENSE", entityId: input.expenseId, action: "FINANCE_EXPENSE_CORRECTED", permission: "finance.manage", reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
      return after;
    });
  }

  cancelFinanceExpense(input: CancelFinanceExpenseInput): FinanceExpenseDto {
    assertPermission(this.currentUser().permissions, "finance.manage");
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "cancelFinanceExpense", undefined, { operation: "cancelFinanceExpense", input: withoutAuthorizerPin(input) }, () => {
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error("La revisión esperada no es válida.");
      if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
      const before = this.financeExpense(input.expenseId);
      if (before.cancelledAt) throw new Error("El gasto ya está cancelado.");
      if (before.paidAt) throw new Error("No se puede cancelar un gasto pagado.");
      if (before.recurringId) throw new Error("No se puede cancelar un gasto recurrente.");
      if ((this.db.prepare("SELECT cash_movement_id FROM finance_expenses WHERE id=?").get(input.expenseId) as Row).cash_movement_id != null) throw new Error("No se puede anular un gasto vinculado a caja.");
      const cancelledAt = nowIso();
      const result = this.db.prepare(`UPDATE finance_expenses SET cancelled_at=?, cancellation_reason=?, cancelled_by_user_id=?, revision=revision+1 WHERE id=? AND revision=? AND paid_at IS NULL AND recurring_id IS NULL AND cancelled_at IS NULL AND cash_movement_id IS NULL`).run(cancelledAt, input.reason.trim(), authorizer.id, input.expenseId, input.expectedRevision);
      if (result.changes !== 1) throw new Error("El gasto fue modificado; actualizá la información antes de cancelarlo.");
      const after = this.financeExpense(input.expenseId);
      this.audit({ entityType: "FINANCE_EXPENSE", entityId: input.expenseId, action: "FINANCE_EXPENSE_CANCELLED", permission: "finance.manage", reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
      return after;
    });
  }

  correctFinanceMonthlyExpense(input: CorrectFinanceMonthlyExpenseInput): FinanceExpenseDto {
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId,
      "correctFinanceMonthlyExpense", undefined,
      { operation: "correctFinanceMonthlyExpense", input: withoutAuthorizerPin(input) }, () => {
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          throw new Error("La revisión esperada no es válida.");
        if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        if (!boundedText(input.title, 160) || !boundedText(input.category, 160) ||
            !Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 ||
            (input.note != null && (typeof input.note !== "string" || input.note.length > 1000)))
          throw new Error("Completá un gasto mensual válido.");
        const before = this.financeExpense(input.expenseId);
        const row = requireRow(this.db.prepare("SELECT * FROM finance_expenses WHERE id=?")
          .get(input.expenseId) as Row | undefined, "El gasto no existe.");
        if (Number(row.revision ?? 0) !== input.expectedRevision)
          throw new Error("El gasto fue modificado; actualizá la información antes de corregirlo.");
        if (!this.canRecoverFinanceMonthlyExpense(row))
          throw new Error("Solo se puede corregir una ocurrencia mensual impaga cuya fecha de gasto ya llegó.");
        const dueOn = input.dueOn ?? String(row.due_on);
        if (!validIsoDate(dueOn)) throw new Error("La fecha de vencimiento no es válida.");
        const note = input.note === undefined ? (row.note == null ? null : String(row.note)) : input.note?.trim() || null;
        const result = this.db.prepare(`UPDATE finance_expenses SET title=?,category=?,amount_minor=?,due_on=?,note=?,
          revision=revision+1,payment_revision_required=1
          WHERE id=? AND revision=? AND recurring_id IS NOT NULL AND kind IN ('FIXED','PAYROLL')
            AND paid_at IS NULL AND cancelled_at IS NULL AND cash_movement_id IS NULL AND incurred_on<=?`)
          .run(input.title.trim(), input.category.trim(), input.amountMinor, dueOn, note,
            input.expenseId, input.expectedRevision, businessDateFromOpening(nowIso()));
        if (result.changes !== 1)
          throw new Error("El gasto fue modificado o dejó de ser elegible; actualizá la información antes de corregirlo.");
        const after = this.financeExpense(input.expenseId);
        this.audit({ entityType: "FINANCE_EXPENSE", entityId: input.expenseId,
          action: "FINANCE_MONTHLY_EXPENSE_CORRECTED", permission: "finance.manage",
          reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
        return after;
      });
  }

  cancelFinanceMonthlyExpense(input: CancelFinanceExpenseInput): FinanceExpenseDto {
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId,
      "cancelFinanceMonthlyExpense", undefined,
      { operation: "cancelFinanceMonthlyExpense", input: withoutAuthorizerPin(input) }, () => {
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          throw new Error("La revisión esperada no es válida.");
        if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        const before = this.financeExpense(input.expenseId);
        const row = requireRow(this.db.prepare("SELECT * FROM finance_expenses WHERE id=?")
          .get(input.expenseId) as Row | undefined, "El gasto no existe.");
        if (Number(row.revision ?? 0) !== input.expectedRevision)
          throw new Error("El gasto fue modificado; actualizá la información antes de anularlo.");
        if (!this.canRecoverFinanceMonthlyExpense(row))
          throw new Error("Solo se puede anular una ocurrencia mensual impaga cuya fecha de gasto ya llegó.");
        const cancelledAt = nowIso();
        const result = this.db.prepare(`UPDATE finance_expenses SET cancelled_at=?,cancellation_reason=?,cancelled_by_user_id=?,revision=revision+1
          WHERE id=? AND revision=? AND recurring_id IS NOT NULL AND kind IN ('FIXED','PAYROLL')
            AND paid_at IS NULL AND cancelled_at IS NULL AND cash_movement_id IS NULL AND incurred_on<=?`)
          .run(cancelledAt, input.reason.trim(), authorizer.id, input.expenseId, input.expectedRevision,
            businessDateFromOpening(cancelledAt));
        if (result.changes !== 1)
          throw new Error("El gasto fue modificado o dejó de ser elegible; actualizá la información antes de anularlo.");
        const after = this.financeExpense(input.expenseId);
        this.audit({ entityType: "FINANCE_EXPENSE", entityId: input.expenseId,
          action: "FINANCE_MONTHLY_EXPENSE_CANCELLED", permission: "finance.manage",
          reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
        return after;
      });
  }

  payFinanceExpense(input: PayFinanceExpenseInput): FinanceExpenseDto {
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "payFinanceExpense",
      undefined,
      withoutAuthorizerPin(input),
      () => {
        const expense = this.financeExpense(input.expenseId);
        if (expense.cancelledAt) throw new Error("No se puede pagar un gasto cancelado.");
        if (expense.paidAt) throw new Error("El gasto ya está pagado.");
        const revisionGuard = this.db.prepare("SELECT revision,payment_revision_required FROM finance_expenses WHERE id=?").get(input.expenseId) as Row;
        const currentRevision = Number(revisionGuard.revision ?? 0);
        if (input.expectedRevision != null && (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)) throw new Error("La revisión esperada no es válida.");
        if (flag(revisionGuard.payment_revision_required) && input.expectedRevision == null) throw new Error("La revisión esperada es obligatoria para volver a pagar este gasto.");
        if (input.expectedRevision != null && input.expectedRevision !== currentRevision) throw new Error("El gasto fue modificado; actualizá la información antes de pagar.");
        const method = requireRow(
          this.db
            .prepare(
              "SELECT * FROM payment_methods WHERE code = ? AND active = 1",
            )
            .get(input.paymentMethodCode) as Row | undefined,
          "El medio de pago no está disponible.",
        );
        if (input.paymentMethodCode === "ACCOUNT")
          throw new Error("Cuenta corriente no es un medio para pagar gastos.");
        let movementId: string | null = null;
        if (input.fromCash) {
          const session = this.requireOpenCashSessionRow();
          if (
            flag(method.affects_cash) &&
            expense.amountMinor >
              this.cashSessionDto(session).expectedAmountMinor
          )
            throw new Error(
              "La caja no tiene efectivo suficiente para pagar este gasto.",
            );
          movementId = randomUUID();
          this.db
            .prepare(
              `INSERT INTO cash_movements(id,cash_session_id,type,amount_minor,affects_cash,payment_method_id,order_id,user_id,reason,created_at)
          VALUES (?,?,'EXPENSE',?,?,?,NULL,?,?,?)`,
            )
            .run(
              movementId,
              session.id,
              expense.amountMinor,
              method.affects_cash,
              method.id,
              String(authorizer.id),
              `Gasto finanzas: ${expense.title}`,
              nowIso(),
            );
        }
        const updated = this.db
          .prepare(
            "UPDATE finance_expenses SET paid_at = ?, payment_method_id = ?, cash_movement_id = ?, revision = revision + 1 WHERE id = ? AND revision = ? AND paid_at IS NULL AND cancelled_at IS NULL",
          )
          .run(nowIso(), method.id, movementId, expense.id, currentRevision);
        if (updated.changes !== 1) throw new Error("El gasto fue modificado; actualizá la información antes de pagar.");
        const after = this.financeExpense(expense.id);
        this.audit({
          entityType: "FINANCE_EXPENSE",
          entityId: expense.id,
          action: "FINANCE_EXPENSE_PAID",
          permission: "finance.manage",
          authorizerUserId: String(authorizer.id),
          before: expense,
          after: {
            ...after,
            methodCode: input.paymentMethodCode,
            fromCash: input.fromCash,
          },
        });
        return after;
      },
    );
  }

  receiveFinanceExpenseReturn(input: ReceiveFinanceExpenseReturnInput): FinanceExpenseDto {
    assertPermission(this.currentUser().permissions, "finance.manage");
    if (input.destination === "CASH_SESSION") this.authorizePin(input.authorizerPin ?? "", "cash.income");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "receiveFinanceExpenseReturn", undefined, input, () => {
      assertPermission(this.currentUser().permissions, "finance.manage");
      if (input.destination === "CASH_SESSION") this.authorizePin(input.authorizerPin ?? "", "cash.income");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error("La revisión esperada no es válida.");
      if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
      if (input.destination !== "CASH_SESSION" && input.destination !== "EXTERNAL") throw new Error("El destino de devolución no es válido.");
      const method = requireRow(this.db.prepare("SELECT * FROM payment_methods WHERE code=? AND active=1").get(input.paymentMethodCode) as Row|undefined, "El medio de pago no está disponible.");
      if (input.paymentMethodCode === "ACCOUNT") throw new Error("Cuenta corriente no es un medio de pago válido para una devolución.");
      const before = this.financeExpense(input.expenseId);
      const expense = requireRow(this.db.prepare("SELECT * FROM finance_expenses WHERE id=?").get(input.expenseId) as Row|undefined, "El gasto no existe.");
      if (Number(expense.revision ?? 0) !== input.expectedRevision) throw new Error("El gasto fue modificado; actualizá la información antes de devolverlo.");
      if (expense.cancelled_at != null) throw new Error("No se puede devolver un gasto cancelado.");
      if (expense.kind !== "GENERAL" || expense.recurring_id != null) throw new Error("Solo se puede devolver un gasto manual General.");
      if (expense.paid_at == null) throw new Error("Solo se puede devolver un gasto completamente pagado.");
      if (this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE expense_id=?").get(input.expenseId)) throw new Error("Este gasto ya tiene una devolución recibida.");
      if (!this.canReceiveFinanceExpenseReturn(expense)) throw new Error("El pago original no coincide o ya tiene una corrección o reversión.");
      const operator = this.currentUser();
      const authorizer = input.destination === "CASH_SESSION" ? this.authorizePin(input.authorizerPin ?? "", "cash.income") : null;
      const original = expense.cash_movement_id == null ? null : requireRow(this.db.prepare("SELECT * FROM cash_movements WHERE id=?").get(expense.cash_movement_id) as Row|undefined, "El movimiento de caja original no existe.");
      const session = input.destination === "CASH_SESSION" ? this.requireOpenCashSessionRow() : null;
      const receivedAt = nowIso();
      const receivedOn = businessDateFromOpening(receivedAt);
      const returnId = randomUUID();
      const movementId = session ? randomUUID() : null;
      // A real receipt is not a reversal: the return ledger links both movements without changing historical reversedById.
      if (session) this.db.prepare(`INSERT INTO cash_movements(id,cash_session_id,type,amount_minor,affects_cash,payment_method_id,order_id,user_id,reason,created_at,reference_id)
        VALUES (?,?,'INCOME',?,?,?,NULL,?,?,?,?)`).run(movementId, session.id, expense.amount_minor, method.affects_cash, method.id,
          String(authorizer!.id), `Devolución de gasto: ${expense.title}`, receivedAt, null);
      const updated = this.db.prepare("UPDATE finance_expenses SET revision=revision+1 WHERE id=? AND revision=? AND paid_at IS NOT NULL AND cancelled_at IS NULL AND kind='GENERAL' AND recurring_id IS NULL")
        .run(input.expenseId, input.expectedRevision);
      if (updated.changes !== 1) throw new Error("El gasto fue modificado; actualizá la información antes de devolverlo.");
      const afterBase = this.financeExpense(input.expenseId);
      const originalMethod = expense.payment_method_id == null ? null : this.db.prepare("SELECT code,name FROM payment_methods WHERE id=?").get(expense.payment_method_id) as Row;
      const returnSnapshot: FinanceExpenseReturnDto = { id:returnId, expenseId:String(expense.id), expenseTitle:String(expense.title), expenseCategory:String(expense.category),
        amountMinor:Number(expense.amount_minor), receivedOn, receivedAt, destination:input.destination, paymentMethodCode:String(method.code), paymentMethodName:String(method.name),
        affectsCash:session ? flag(method.affects_cash) : false, cashSessionId:session ? String(session.id) : null, cashSessionNumber:session ? Number(session.number) : null,
        cashMovementId:movementId, originalMovementId:original ? String(original.id) : null, reason:input.reason.trim() };
      const beforeSnapshot = { expense:before, originalMovement:original, paidAt:expense.paid_at, originalPaymentMethod:originalMethod };
      const after: FinanceExpenseDto = { ...afterBase, returnInfo:returnSnapshot, canReceiveReturn:false, canUnmarkPayment:false, cashPaymentCorrection:null };
      const afterSnapshot = { expense:after, return:returnSnapshot, receiptMovement:movementId ? this.db.prepare("SELECT * FROM cash_movements WHERE id=?").get(movementId) : null };
      this.db.prepare(`INSERT INTO finance_expense_returns(id,expense_id,cash_movement_id,original_movement_id,operator_user_id,authorizer_user_id,
        amount_minor,title_snapshot,category_snapshot,paid_at_snapshot,original_payment_method_id,original_payment_method_code,original_payment_method_name,
        destination,payment_method_id,payment_method_code,payment_method_name,affects_cash,cash_session_id,cash_session_number,reason,received_on,received_at,before_json,after_json)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(returnId, expense.id, movementId, original?.id ?? null, operator.id, authorizer ? String(authorizer.id) : null,
          expense.amount_minor, expense.title, expense.category, expense.paid_at, expense.payment_method_id,
          before.paymentMethodCode, originalMethod?.name ?? null, input.destination, method.id, method.code, method.name, session ? Number(method.affects_cash) : 0,
          session?.id ?? null, session?.number ?? null, input.reason.trim(), receivedOn, receivedAt, JSON.stringify(beforeSnapshot), JSON.stringify(afterSnapshot));
      const afterWithLedger = this.financeExpense(input.expenseId);
      this.audit({ entityType:"FINANCE_EXPENSE", entityId:input.expenseId, action:"FINANCE_EXPENSE_RETURN_RECEIVED", permission:"finance.manage",
        reason:input.reason.trim(), before:beforeSnapshot, after:{expense:afterWithLedger,return:returnSnapshot,receiptMovement:afterSnapshot.receiptMovement}, authorizerUserId:authorizer?.id == null ? undefined : String(authorizer.id) });
      return afterWithLedger;
    });
  }

  correctFinanceExpenseCashPayment(input: CorrectFinanceExpenseCashPaymentInput): FinanceExpenseDto {
    assertPermission(this.currentUser().permissions, "finance.manage");
    // Authorization is intentionally checked before receipt lookup as well as inside
    // the transaction: an old successful receipt must not bypass a revoked PIN.
    this.authorizePin(input.authorizerPin, "cash.expense");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "correctFinanceExpenseCashPayment",
      undefined,
      { operation: "correctFinanceExpenseCashPayment", input },
      () => {
        assertPermission(this.currentUser().permissions, "finance.manage");
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          throw new Error("La revisión esperada no es válida.");
        if (!boundedText(input.reason, 500))
          throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        const authorizer = this.authorizePin(input.authorizerPin, "cash.expense");
        const operator = this.currentUser();
        const before = this.financeExpense(input.expenseId);
        const expense = requireRow(this.db.prepare("SELECT * FROM finance_expenses WHERE id=?")
          .get(input.expenseId) as Row | undefined, "El gasto no existe.");
        if (Number(expense.revision ?? 0) !== input.expectedRevision)
          throw new Error("El gasto fue modificado; actualizá la información antes de corregirlo.");
        if (expense.cancelled_at != null) throw new Error("No se puede corregir un gasto cancelado.");
        if (this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE expense_id=?").get(input.expenseId)) throw new Error("No se puede corregir un gasto con devolución recibida.");
        if (expense.recurring_id != null) throw new Error("No se puede corregir un gasto recurrente.");
        if (expense.paid_at == null || expense.cash_movement_id == null)
          throw new Error("Solo se puede corregir un pago manual vinculado a caja.");
        const session = this.requireOpenCashSessionRow();
        const original = requireRow(this.db.prepare("SELECT * FROM cash_movements WHERE id=?")
          .get(expense.cash_movement_id) as Row | undefined, "El movimiento de caja original no existe.");
        if (String(original.cash_session_id) !== String(session.id))
          throw new Error("El pago pertenece a otra sesión de caja, no a la caja abierta.");
        if (original.type !== "EXPENSE" || original.reference_id != null ||
            String(original.payment_method_id ?? "") !== String(expense.payment_method_id ?? "") ||
            Number(original.amount_minor) !== Number(expense.amount_minor))
          throw new Error("El movimiento de caja no coincide con el pago del gasto.");
        if (this.db.prepare("SELECT 1 FROM cash_movements WHERE reference_id=?").get(original.id))
          throw new Error("El movimiento original ya tiene una reversión.");
        if (this.db.prepare("SELECT 1 FROM finance_expense_payment_corrections WHERE original_movement_id=?").get(original.id))
          throw new Error("Este pago ya fue corregido.");
        const method = requireRow(this.db.prepare("SELECT name FROM payment_methods WHERE id=?")
          .get(original.payment_method_id) as Row | undefined, "El medio de pago original no existe.");
        const createdAt = nowIso();
        const compensationId = randomUUID();
        const compensationSnapshot = {
          id: compensationId,
          cashSessionId: String(session.id),
          cashSessionNumber: Number(session.number),
          type: "INCOME",
          amountMinor: Number(original.amount_minor),
          paymentMethodId: String(original.payment_method_id),
          paymentMethodName: String(method.name),
          affectsCash: flag(original.affects_cash),
          referenceId: String(original.id),
        };
        const beforeSnapshot = {
          expense: before,
          movement: {
            id: String(original.id), cashSessionId: String(original.cash_session_id),
            cashSessionNumber: Number(session.number),
            type: String(original.type), amountMinor: Number(original.amount_minor),
            paymentMethodId: String(original.payment_method_id), affectsCash: flag(original.affects_cash),
          },
        };
        this.db.prepare(`INSERT INTO cash_movements(id,cash_session_id,type,amount_minor,affects_cash,payment_method_id,
          order_id,user_id,reason,created_at,reference_id) VALUES (?,?,'INCOME',?,?,?,NULL,?,?,?,?)`)
          .run(compensationId, session.id, original.amount_minor, original.affects_cash,
            original.payment_method_id, authorizer.id, `Corrección de pago de gasto: ${input.reason.trim()}`,
            createdAt, original.id);
        const updated = this.db.prepare(`UPDATE finance_expenses SET paid_at=NULL,payment_method_id=NULL,cash_movement_id=NULL,
          revision=revision+1,payment_revision_required=1 WHERE id=? AND revision=? AND paid_at IS NOT NULL
          AND recurring_id IS NULL AND cancelled_at IS NULL AND cash_movement_id=?`)
          .run(input.expenseId, input.expectedRevision, original.id);
        if (updated.changes !== 1) throw new Error("El gasto fue modificado; actualizá la información antes de corregirlo.");
        const after = this.financeExpense(input.expenseId);
        const afterSnapshot = { expense: after, compensation: compensationSnapshot };
        this.db.prepare(`INSERT INTO finance_expense_payment_corrections(id,expense_id,original_movement_id,
          compensation_movement_id,operator_user_id,authorizer_user_id,reason,created_at,before_json,after_json)
          VALUES (?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), input.expenseId, original.id, compensationId,
          operator.id, authorizer.id, input.reason.trim(), createdAt, JSON.stringify(beforeSnapshot), JSON.stringify(afterSnapshot));
        this.audit({ entityType: "FINANCE_EXPENSE", entityId: input.expenseId,
          action: "FINANCE_EXPENSE_CASH_PAYMENT_CORRECTED", permission: "finance.manage",
          reason: input.reason.trim(), before: beforeSnapshot, after: afterSnapshot,
          authorizerUserId: String(authorizer.id) });
        return after;
      },
    );
  }

  correctFinanceExpenseClosedCashPayment(input: CorrectFinanceExpenseClosedCashPaymentInput): FinanceExpenseDto {
    assertPermission(this.currentUser().permissions, "finance.manage");
    this.authorizePin(input.authorizerPin, "cash.expense");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "correctFinanceExpenseClosedCashPayment",
      undefined,
      { operation: "correctFinanceExpenseClosedCashPayment", input },
      () => {
        assertPermission(this.currentUser().permissions, "finance.manage");
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          throw new Error("La revisión esperada no es válida.");
        if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        if (input.confirmedUnpaid !== true)
          throw new Error("Confirmá expresamente que el dinero nunca salió y que el gasto sigue adeudado.");
        const authorizer = this.authorizePin(input.authorizerPin, "cash.expense");
        const operator = this.currentUser();
        const before = this.financeExpense(input.expenseId);
        const expense = requireRow(this.db.prepare("SELECT * FROM finance_expenses WHERE id=?").get(input.expenseId) as Row | undefined, "El gasto no existe.");
        if (Number(expense.revision ?? 0) !== input.expectedRevision)
          throw new Error("El gasto fue modificado; actualizá la información antes de corregirlo.");
        if (expense.kind !== "GENERAL") throw new Error("Solo se puede corregir un gasto manual General.");
        if (expense.cancelled_at != null) throw new Error("No se puede corregir un gasto cancelado.");
        if (expense.recurring_id != null) throw new Error("No se puede corregir un gasto recurrente.");
        if (this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE expense_id=?").get(input.expenseId))
          throw new Error("No se puede corregir un gasto con devolución recibida.");
        if (expense.paid_at == null || expense.cash_movement_id == null)
          throw new Error("Solo se puede corregir un pago completo vinculado a caja.");
        const original = requireRow(this.db.prepare("SELECT * FROM cash_movements WHERE id=?").get(expense.cash_movement_id) as Row | undefined, "El movimiento de caja original no existe.");
        const session = requireRow(this.db.prepare("SELECT * FROM cash_sessions WHERE id=?").get(original.cash_session_id) as Row | undefined, "La caja original no existe.");
        if (session.status !== "CLOSED") throw new Error("La corrección especial requiere que la caja original esté cerrada.");
        if (original.type !== "EXPENSE" || original.reference_id != null ||
            String(original.payment_method_id ?? "") !== String(expense.payment_method_id ?? "") ||
            Number(original.amount_minor) !== Number(expense.amount_minor))
          throw new Error("El movimiento original no coincide con el pago completo del gasto.");
        if (this.db.prepare("SELECT 1 FROM cash_movements WHERE reference_id=?").get(original.id))
          throw new Error("El movimiento original ya fue revertido.");
        if (this.db.prepare("SELECT 1 FROM finance_expense_payment_corrections WHERE original_movement_id=?").get(original.id) ||
            this.db.prepare("SELECT 1 FROM finance_expense_closed_payment_corrections WHERE original_movement_id=?").get(original.id))
          throw new Error("Este pago ya fue corregido.");
        const createdAt = nowIso();
        const beforeSnapshot = { expense: before, movement: { id: String(original.id), cashSessionId: String(session.id),
          cashSessionNumber: Number(session.number), type: String(original.type), amountMinor: Number(original.amount_minor),
          paymentMethodId: String(original.payment_method_id), affectsCash: flag(original.affects_cash) },
          cashSession: this.cashSessionDto(session) };
        const updated = this.db.prepare(`UPDATE finance_expenses SET paid_at=NULL,payment_method_id=NULL,cash_movement_id=NULL,
          revision=revision+1,payment_revision_required=1 WHERE id=? AND revision=? AND kind='GENERAL' AND paid_at IS NOT NULL
          AND recurring_id IS NULL AND cancelled_at IS NULL AND cash_movement_id=?`).run(input.expenseId, input.expectedRevision, original.id);
        if (updated.changes !== 1) throw new Error("El gasto fue modificado; actualizá la información antes de corregirlo.");
        const after = this.financeExpense(input.expenseId);
        const afterSnapshot = { expense: after, cashMovement: null, cashSessionUnchanged: true };
        this.db.prepare(`INSERT INTO finance_expense_closed_payment_corrections(id,expense_id,original_movement_id,cash_session_id,
          operator_user_id,authorizer_user_id,reason,created_at,before_json,after_json) VALUES (?,?,?,?,?,?,?,?,?,?)`)
          .run(randomUUID(), input.expenseId, original.id, session.id, operator.id, authorizer.id,
            input.reason.trim(), createdAt, JSON.stringify(beforeSnapshot), JSON.stringify(afterSnapshot));
        this.audit({ entityType: "FINANCE_EXPENSE", entityId: input.expenseId,
          action: "FINANCE_EXPENSE_CLOSED_PAYMENT_CORRECTED", permission: "finance.manage",
          reason: input.reason.trim(), before: beforeSnapshot, after: afterSnapshot, authorizerUserId: String(authorizer.id) });
        return after;
      },
    );
  }

  unmarkFinanceExpensePayment(input: UnmarkFinanceExpensePaymentInput): FinanceExpenseDto {
    assertPermission(this.currentUser().permissions, "finance.manage");
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "unmarkFinanceExpensePayment",
      undefined,
      { operation: "unmarkFinanceExpensePayment", input: withoutAuthorizerPin(input) },
      () => {
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) throw new Error("La revisión esperada no es válida.");
        if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        const before = this.financeExpense(input.expenseId);
        const row = requireRow(this.db.prepare("SELECT * FROM finance_expenses WHERE id=?").get(input.expenseId) as Row | undefined, "El gasto no existe.");
        if (this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE expense_id=?").get(input.expenseId)) throw new Error("No se puede deshacer un pago con devolución recibida.");
        if (before.cancelledAt) throw new Error("No se puede deshacer el pago de un gasto cancelado.");
        if (before.recurringId) throw new Error("No se puede deshacer el pago de un gasto recurrente.");
        if (!before.paidAt) throw new Error("El gasto no está pagado.");
        if (row.cash_movement_id != null) throw new Error("No se puede deshacer un pago vinculado a caja.");
        const result = this.db.prepare(`UPDATE finance_expenses SET paid_at=NULL,payment_method_id=NULL,revision=revision+1,payment_revision_required=1 WHERE id=? AND revision=? AND paid_at IS NOT NULL AND recurring_id IS NULL AND cancelled_at IS NULL AND cash_movement_id IS NULL`).run(input.expenseId, input.expectedRevision);
        if (result.changes !== 1) throw new Error("El gasto fue modificado; actualizá la información antes de deshacer el pago.");
        const after = this.financeExpense(input.expenseId);
        this.audit({ entityType: "FINANCE_EXPENSE", entityId: input.expenseId, action: "FINANCE_EXPENSE_PAYMENT_UNMARKED", permission: "finance.manage", reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
        return after;
      },
    );
  }

  createFinanceRecurring(
    input: CreateFinanceRecurringInput,
  ): FinanceRecurringDto {
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "createFinanceRecurring",
      undefined,
      withoutAuthorizerPin(input),
      () => {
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
        if (input.employeeId)
          requireRow(
            this.db
              .prepare("SELECT id FROM users WHERE id = ?")
              .get(input.employeeId) as Row | undefined,
            "El empleado no existe.",
          );
        const id = randomUUID();
        this.db
          .prepare(
            `INSERT INTO finance_recurring(id,title,category,kind,amount_minor,day_of_month,start_month,employee_id,created_at)
        VALUES (?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            id,
            input.title.trim(),
            input.category.trim(),
            input.kind,
            input.amountMinor,
            input.dayOfMonth,
            input.startMonth,
            input.employeeId ?? null,
            nowIso(),
          );
        this.audit({
          entityType: "FINANCE_RECURRING",
          entityId: id,
          action: "FINANCE_RECURRING_CREATED",
          permission: "finance.manage",
          after: withoutAuthorizerPin(input),
          authorizerUserId: String(authorizer.id),
        });
        return this.financeRecurringDto(
          this.db
            .prepare("SELECT * FROM finance_recurring WHERE id = ?")
            .get(id) as Row,
        );
      },
    );
  }

  stopFinanceRecurring(input: { recurringId: Id; authorizerPin: string }): FinanceRecurringDto {
    const authorizer = this.authorizePin(input.authorizerPin ?? "", "finance.manage");
    const run = this.db.transaction(() => {
      requireRow(
        this.db
          .prepare(
            "SELECT id FROM finance_recurring WHERE id = ? AND active = 1",
          )
          .get(input.recurringId) as Row | undefined,
        "El gasto fijo no está activo.",
      );
      const now = nowIso();
      const [year, month] = now.slice(0, 7).split("-").map(Number);
      const previousMonth = new Date(Date.UTC(year!, month! - 2, 1))
        .toISOString()
        .slice(0, 7);
      this.db
        .prepare(
          "UPDATE finance_recurring SET active = 0, stop_month = ? WHERE id = ?",
        )
        .run(previousMonth, input.recurringId);
      this.db
        .prepare(
          "DELETE FROM finance_expenses WHERE recurring_id = ? AND paid_at IS NULL AND incurred_on > date('now')",
        )
        .run(input.recurringId);
      this.audit({
        entityType: "FINANCE_RECURRING",
        entityId: input.recurringId,
        action: "FINANCE_RECURRING_STOPPED",
        permission: "finance.manage",
        authorizerUserId: String(authorizer.id),
      });
      return this.financeRecurringDto(
        this.db
          .prepare("SELECT * FROM finance_recurring WHERE id = ?")
          .get(input.recurringId) as Row,
      );
    });
    return run();
  }

  setFinanceProductCost(input: {
    productId: Id;
    unitCostMinor: MoneyMinor | null;
  }): void {
    assertPermission(this.currentUser().permissions, "finance.manage");
    if (input.unitCostMinor != null)
      nonNegativeMoney(input.unitCostMinor, "costo unitario");
    requireRow(
      this.db
        .prepare("SELECT id FROM products WHERE id = ?")
        .get(input.productId) as Row | undefined,
      "El producto no existe.",
    );
    const run=this.db.transaction(()=>{
      this.db.prepare("UPDATE product_cost_recipes SET enabled=0,updated_at=? WHERE product_id=?").run(nowIso(),input.productId);
      if (input.unitCostMinor == null)
        this.db
          .prepare("DELETE FROM finance_product_costs WHERE product_id = ?")
          .run(input.productId);
      else
        this.db
          .prepare(
            `INSERT INTO finance_product_costs(product_id,unit_cost_minor,updated_at) VALUES (?,?,?)
      ON CONFLICT(product_id) DO UPDATE SET unit_cost_minor=excluded.unit_cost_minor,updated_at=excluded.updated_at`,
          )
          .run(input.productId, input.unitCostMinor, nowIso());
      this.audit({
        entityType: "PRODUCT",
        entityId: input.productId,
        action: "FINANCE_PRODUCT_COST_SET",
        permission: "finance.manage",
        after: { unitCostMinor: input.unitCostMinor },
      });
    });
    run();
  }

  listPurchases(): PurchaseDto[] {
    assertPermission(this.currentUser().permissions, "purchases.manage");
    return this.financeSourcePurchases();
  }

  private readPurchaseById(purchaseId: string): PurchaseDto | undefined {
    return this.financeSourcePurchases(purchaseId)[0];
  }

  private financeSourcePurchases(purchaseId?: string): PurchaseDto[] {
    const rows = (
      purchaseId
        ? this.db
            .prepare(
              `SELECT p.*, u.full_name AS created_by_user_name
               FROM purchases p
               JOIN users u ON u.id = p.created_by_user_id
               WHERE p.id = ?`,
            )
            .all(purchaseId)
        : this.db
            .prepare(
              `SELECT p.*, u.full_name AS created_by_user_name
               FROM purchases p
               JOIN users u ON u.id = p.created_by_user_id
               ORDER BY p.created_at DESC, p.id DESC`,
            )
            .all()
    ) as Row[];
    if (rows.length === 0) return [];

    const itemRowsAll = (
      purchaseId
        ? this.db
            .prepare("SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY rowid")
            .all(purchaseId)
        : this.db
            .prepare("SELECT * FROM purchase_items ORDER BY rowid")
            .all()
    ) as Row[];
    const itemsByPurchase = new Map<string, Row[]>();
    for (const item of itemRowsAll) {
      const key = String(item.purchase_id);
      const list = itemsByPurchase.get(key);
      if (list) list.push(item);
      else itemsByPurchase.set(key, [item]);
    }

    const costsByItem = new Map<string, Row>();
    const quantitiesByItem = new Map<string, Row>();
    const linesByItem = new Map<string, Row>();
    const productsByItem = new Map<string, Row>();

    if (itemRowsAll.length > 0) {
      const scopeFilter = purchaseId
        ? "WHERE purchase_item_id IN (SELECT id FROM purchase_items WHERE purchase_id = ?)"
        : "";
      const scopeParams = purchaseId ? [purchaseId] : [];

      const latestCosts = this.db
        .prepare(
          `SELECT * FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY purchase_item_id ORDER BY purchase_revision DESC) AS rn
             FROM purchase_item_cost_corrections ${scopeFilter}
           ) WHERE rn = 1`,
        )
        .all(...scopeParams) as Row[];
      for (const cost of latestCosts) {
        costsByItem.set(String(cost.purchase_item_id), cost);
      }

      const latestQuantities = this.db
        .prepare(
          `SELECT * FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY purchase_item_id ORDER BY purchase_revision DESC) AS rn
             FROM purchase_item_quantity_corrections ${scopeFilter}
           ) WHERE rn = 1`,
        )
        .all(...scopeParams) as Row[];
      for (const quantity of latestQuantities) {
        quantitiesByItem.set(String(quantity.purchase_item_id), quantity);
      }

      const latestLines = this.db
        .prepare(
          purchaseId
            ? `SELECT purchase_item_id, line_total_minor, purchase_revision FROM (
                 SELECT c.purchase_item_id, c.corrected_line_total_minor AS line_total_minor, c.purchase_revision
                 FROM purchase_item_cost_corrections c WHERE c.purchase_id = ?
                 UNION ALL
                 SELECT q.purchase_item_id, q.effective_line_total_minor AS line_total_minor, q.purchase_revision
                 FROM purchase_item_quantity_corrections q WHERE q.purchase_id = ?
               ) ORDER BY purchase_revision DESC`
            : `SELECT purchase_item_id, line_total_minor, purchase_revision FROM (
                 SELECT c.purchase_item_id, c.corrected_line_total_minor AS line_total_minor, c.purchase_revision
                 FROM purchase_item_cost_corrections c
                 UNION ALL
                 SELECT q.purchase_item_id, q.effective_line_total_minor AS line_total_minor, q.purchase_revision
                 FROM purchase_item_quantity_corrections q
               ) ORDER BY purchase_revision DESC`,
        )
        .all(...(purchaseId ? [purchaseId, purchaseId] : [])) as Row[];
      for (const line of latestLines) {
        const key = String(line.purchase_item_id);
        if (!linesByItem.has(key)) linesByItem.set(key, line);
      }

      const latestProducts = this.db
        .prepare(
          `SELECT * FROM (
             SELECT *, ROW_NUMBER() OVER (PARTITION BY purchase_item_id ORDER BY purchase_revision DESC) AS rn
             FROM purchase_item_product_corrections ${scopeFilter}
           ) WHERE rn = 1`,
        )
        .all(...scopeParams) as Row[];
      for (const entry of latestProducts) {
        productsByItem.set(String(entry.purchase_item_id), entry);
      }
    }

    return rows.map((row) => {
      const itemRows = itemsByPurchase.get(String(row.id)) ?? [];
      let effectiveTotal = 0n;
      const changed = itemRows.some((item) => linesByItem.has(String(item.id)));
      const projectedItems = itemRows.map((item) => {
        const itemId = String(item.id);
        const correction = costsByItem.get(itemId);
        const quantityCorrection = quantitiesByItem.get(itemId);
        const lineCorrection = linesByItem.get(itemId);
        const productCorrection = productsByItem.get(itemId);
        // Preserve persisted historical line totals exactly. Only a corrected line
        // takes its immutable ledger value; do not re-round legacy invoices on read.
        const lineTotal = BigInt((lineCorrection?.line_total_minor ?? item.line_total_minor) as number);
        if (changed) {
          effectiveTotal += lineTotal;
          if (effectiveTotal > BigInt(Number.MAX_SAFE_INTEGER) || lineTotal > BigInt(Number.MAX_SAFE_INTEGER))
            throw new Error("El total corregido excede el límite seguro permitido.");
        }
        if (!correction && !quantityCorrection && !productCorrection) return {
          id: itemId, productId: String(item.product_id), productName: String(item.product_name_snapshot),
          quantityMinor: Number(item.quantity_minor), unitCostMinor: Number(item.unit_cost_minor), lineTotalMinor: Number(item.line_total_minor),
          stockBeforeMinor: Number(item.stock_before_minor), stockAfterMinor: Number(item.stock_after_minor),
        };
        return {
          id: itemId, productId: String(item.product_id), productName: String(item.product_name_snapshot),
          quantityMinor: Number(item.quantity_minor), unitCostMinor: Number(item.unit_cost_minor), lineTotalMinor: Number(item.line_total_minor),
          stockBeforeMinor: Number(item.stock_before_minor), stockAfterMinor: Number(item.stock_after_minor),
          ...(quantityCorrection ? { effectiveQuantityMinor: Number(quantityCorrection.effective_quantity_minor) } : {}),
          ...(correction ? { effectiveUnitCostMinor: Number(correction.corrected_unit_cost_minor) } : {}),
          ...(lineCorrection ? { effectiveLineTotalMinor: Number(lineTotal) } : {}),
          ...(productCorrection ? { effectiveProductId: String(productCorrection.corrected_product_id), effectiveProductName: String(productCorrection.corrected_product_name) } : {}),
        };
      });
      return {
        id: String(row.id),
        supplierName: String(row.supplier_name),
        invoiceNumber:
          row.invoice_number == null ? null : String(row.invoice_number),
        notes: row.notes == null ? null : String(row.notes),
        revision: Number(row.revision ?? 0),
        totalMinor: Number(row.total_minor),
        createdByUserId: String(row.created_by_user_id),
        createdByUserName: String(row.created_by_user_name),
        createdAt: String(row.created_at),
        cancelledAt: row.cancelled_at == null ? null : String(row.cancelled_at),
        cancellationReason: row.cancellation_reason == null ? null : String(row.cancellation_reason),
        ...(changed ? { effectiveTotalMinor: Number(effectiveTotal) } : {}),
        items: projectedItems,
      };
    });
  }

  createPurchase(input: CreatePurchaseInput): PurchaseDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "createPurchase",
      undefined,
      input,
      () => {
        const authorizer = this.authorizePin(
          input.authorizerPin,
          "purchases.manage",
        );
        if (!input.supplierName.trim() || !input.items.length)
          throw new Error("La compra no es válida.");
        const purchaseId = randomUUID();
        const timestamp = nowIso();
        let totalMinor = 0;
        this.db
          .prepare(
            `INSERT INTO purchases(
               id, supplier_name, invoice_number, notes, total_minor,
               created_by_user_id, created_at
             ) VALUES (?, ?, ?, ?, 0, ?, ?)`,
          )
          .run(
            purchaseId,
            input.supplierName.trim(),
            input.invoiceNumber?.trim() || null,
            input.notes?.trim() || null,
            String(authorizer.id),
            timestamp,
          );
        const productStatement = this.db.prepare(
            "SELECT id, name, stock_minor, combo_definition_json FROM products WHERE id = ? AND active = 1",
        );
        const updateStock = this.db.prepare(
          "UPDATE products SET stock_minor = ?, updated_at = ? WHERE id = ?",
        );
        const insertItem = this.db.prepare(
          `INSERT INTO purchase_items(
             id, purchase_id, product_id, product_name_snapshot,
             quantity_minor, unit_cost_minor, line_total_minor,
             stock_before_minor, stock_after_minor
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const item of input.items) {
          if (
            !Number.isSafeInteger(item.quantityMinor) ||
            item.quantityMinor <= 0 ||
            !Number.isSafeInteger(item.unitCostMinor) ||
            item.unitCostMinor < 0
          ) {
            throw new Error("Un ítem de la compra no es válido.");
          }
          const product = requireRow(
            productStatement.get(item.productId) as Row | undefined,
            "El producto no existe o está inactivo.",
          );
            if (product.combo_definition_json)
              throw new Error("Registrá la compra de los componentes, no del combo.");
          const stockBeforeMinor = Number(product.stock_minor ?? 0);
          const stockAfterMinor = stockBeforeMinor + item.quantityMinor;
          const lineTotalMinor = Math.round(
            (item.quantityMinor * item.unitCostMinor) / 1000,
          );
          if (
            !Number.isSafeInteger(stockAfterMinor) ||
            !Number.isSafeInteger(lineTotalMinor) ||
            !Number.isSafeInteger(totalMinor + lineTotalMinor)
          ) {
            throw new Error("La compra excede el rango permitido.");
          }
          totalMinor += lineTotalMinor;
          updateStock.run(stockAfterMinor, timestamp, item.productId);
          insertItem.run(
            randomUUID(),
            purchaseId,
            item.productId,
            String(product.name),
            item.quantityMinor,
            item.unitCostMinor,
            lineTotalMinor,
            stockBeforeMinor,
            stockAfterMinor,
          );
        }
        this.db
          .prepare("UPDATE purchases SET total_minor = ? WHERE id = ?")
          .run(totalMinor, purchaseId);
        this.audit({
          entityType: "PURCHASE",
          entityId: purchaseId,
          action: "PURCHASE_CREATED",
          permission: "purchases.manage",
          reason: input.notes?.trim() || undefined,
          after: {
            supplierName: input.supplierName.trim(),
            invoiceNumber: input.invoiceNumber?.trim() || null,
            totalMinor,
            itemCount: input.items.length,
          },
          authorizerUserId: String(authorizer.id),
        });
        return requireRow(
          this.readPurchaseById(purchaseId),
          "No se pudo leer la compra registrada.",
        );
      },
    );
  }

  cancelPurchase(input: CancelPurchaseInput): PurchaseDto {
    assertPermission(this.currentUser().permissions, "purchases.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "cancelPurchase", undefined, { operation: "cancelPurchase", input }, () => {
      const authorizer = this.authorizePin(input.authorizerPin, "purchases.manage");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || !boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido.");
      const before = requireRow(this.readPurchaseById(input.purchaseId), "La compra no existe.");
      if (before.revision !== input.expectedRevision) throw new Error("La compra fue modificada; actualizá antes de anularla.");
      if (before.cancelledAt) throw new Error("La compra ya está anulada.");
      const timestamp = nowIso(); const revision = input.expectedRevision + 1;
      const updated = this.db.prepare("UPDATE purchases SET cancelled_at=?,cancellation_reason=?,revision=? WHERE id=? AND revision=? AND cancelled_at IS NULL")
        .run(timestamp, input.reason.trim(), revision, input.purchaseId, input.expectedRevision);
      if (updated.changes !== 1) throw new Error("La compra fue modificada; actualizá antes de anularla.");
      this.db.prepare(`INSERT INTO purchase_cancellations(id,purchase_id,purchase_revision,reason,operator_user_id,authorizer_user_id,created_at) VALUES (?,?,?,?,?,?,?)`)
        .run(randomUUID(), input.purchaseId, revision, input.reason.trim(), String(this.currentUser().id), String(authorizer.id), timestamp);
      const after = requireRow(this.readPurchaseById(input.purchaseId), "No se pudo leer la compra anulada.");
      this.audit({ entityType: "PURCHASE", entityId: input.purchaseId, action: "PURCHASE_CANCELLED", permission: "purchases.manage", reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
      return after;
    });
  }

  correctPurchaseItemProduct(input: CorrectPurchaseItemProductInput): PurchaseDto {
    assertPermission(this.currentUser().permissions, "purchases.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId, "correctPurchaseItemProduct", undefined, { operation: "correctPurchaseItemProduct", input }, () => {
      const authorizer = this.authorizePin(input.authorizerPin, "purchases.manage");
      if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || !boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido.");
      const before = requireRow(this.readPurchaseById(input.purchaseId), "La compra no existe.");
      if (before.revision !== input.expectedRevision) throw new Error("La compra fue modificada; actualizá antes de corregirla.");
      if (before.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
      const item = this.db.prepare("SELECT * FROM purchase_items WHERE id=? AND purchase_id=?").get(input.purchaseItemId, input.purchaseId) as Row | undefined;
      if (!item) throw new Error("El artículo no existe en esta compra.");
      const product = this.db.prepare("SELECT id,name FROM products WHERE id=? AND active=1").get(input.productId) as Row | undefined;
      if (!product) throw new Error("El producto elegido no existe o está inactivo.");
      const current = this.db.prepare(`SELECT corrected_product_id FROM purchase_item_product_corrections WHERE purchase_item_id=? ORDER BY purchase_revision DESC LIMIT 1`).get(input.purchaseItemId) as Row | undefined;
      const previousId = String(current?.corrected_product_id ?? item.product_id);
      if (previousId === input.productId) throw new Error("El producto elegido ya es el vigente.");
      const revision = input.expectedRevision + 1;
      const updated = this.db.prepare("UPDATE purchases SET revision=? WHERE id=? AND revision=? AND cancelled_at IS NULL").run(revision, input.purchaseId, input.expectedRevision);
      if (updated.changes !== 1) throw new Error("La compra fue modificada; actualizá antes de corregirla.");
      const priorName = this.db.prepare("SELECT name FROM products WHERE id=?").get(previousId) as Row | undefined;
      this.db.prepare(`INSERT INTO purchase_item_product_corrections(id,purchase_id,purchase_item_id,previous_product_id,previous_product_name,corrected_product_id,corrected_product_name,purchase_revision,reason,operator_user_id,authorizer_user_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(randomUUID(), input.purchaseId, input.purchaseItemId, previousId, String(priorName?.name ?? item.product_name_snapshot), input.productId, String(product.name), revision, input.reason.trim(), String(this.currentUser().id), String(authorizer.id), nowIso());
      const after = requireRow(this.readPurchaseById(input.purchaseId), "No se pudo leer la compra corregida.");
      this.audit({ entityType: "PURCHASE", entityId: input.purchaseId, action: "PURCHASE_ITEM_PRODUCT_CORRECTED", permission: "purchases.manage", reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
      return after;
    });
  }

  correctPurchaseItemCost(input: CorrectPurchaseItemCostInput): PurchaseDto {
    assertPermission(this.currentUser().permissions, "purchases.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId,
      "correctPurchaseItemCost", undefined, { operation: "correctPurchaseItemCost", input }, () => {
        assertPermission(this.currentUser().permissions, "purchases.manage");
        const authorizer = this.authorizePin(input.authorizerPin, "purchases.manage");
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          throw new Error("La revisión esperada no es válida.");
        if (!Number.isSafeInteger(input.unitCostMinor) || input.unitCostMinor < 0)
          throw new Error("El costo unitario no es válido.");
        if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        const before = requireRow(this.readPurchaseById(input.purchaseId), "La compra no existe.");
        if (before.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
        if (before.revision !== input.expectedRevision)
          throw new Error("La compra fue modificada; actualizá la información antes de corregirla.");
        const item = this.db.prepare("SELECT * FROM purchase_items WHERE id=? AND purchase_id=?")
          .get(input.purchaseItemId, input.purchaseId) as Row | undefined;
        if (!item) throw new Error("El artículo no existe en esta compra.");
        const effectiveQuantity = this.latestPurchaseItemQuantity(input.purchaseItemId, Number(item.quantity_minor));
        if (!Number.isSafeInteger(effectiveQuantity) || effectiveQuantity <= 0)
          throw new Error("La cantidad vigente del artículo no es válida.");
        const latest = this.db.prepare(`SELECT corrected_unit_cost_minor FROM purchase_item_cost_corrections
          WHERE purchase_item_id=? ORDER BY purchase_revision DESC LIMIT 1`).get(input.purchaseItemId) as Row | undefined;
        const previousUnit = Number(latest?.corrected_unit_cost_minor ?? item.unit_cost_minor);
        const previousLine = this.latestPurchaseItemLine(input.purchaseItemId, Number(item.line_total_minor));
        if (previousUnit === input.unitCostMinor) throw new Error("El costo corregido debe ser distinto del vigente.");
        const quantity = BigInt(effectiveQuantity);
        const correctedLineBig = (quantity * BigInt(input.unitCostMinor) + 500n) / 1000n;
        if (correctedLineBig > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("El total corregido excede el límite seguro permitido.");
        const correctedLine = Number(correctedLineBig);
        let effectiveTotal = 0n;
        const rows = this.db.prepare("SELECT id,quantity_minor,line_total_minor FROM purchase_items WHERE purchase_id=?").all(input.purchaseId) as Row[];
        for (const row of rows) {
          const line = String(row.id) === input.purchaseItemId ? correctedLine : this.latestPurchaseItemLine(String(row.id), Number(row.line_total_minor));
          if (!Number.isSafeInteger(line) || line < 0) throw new Error("El importe vigente de un artículo no es válido.");
          effectiveTotal += BigInt(line);
          if (effectiveTotal > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("El total corregido excede el límite seguro permitido.");
        }
        const revision = input.expectedRevision + 1;
        if (!Number.isSafeInteger(revision)) throw new Error("La revisión excede el límite permitido.");
        const updated = this.db.prepare("UPDATE purchases SET revision=? WHERE id=? AND revision=?")
          .run(revision, input.purchaseId, input.expectedRevision);
        if (updated.changes !== 1) throw new Error("La compra fue modificada; actualizá la información antes de corregirla.");
        this.db.prepare(`INSERT INTO purchase_item_cost_corrections(id,purchase_id,purchase_item_id,previous_unit_cost_minor,corrected_unit_cost_minor,
          previous_line_total_minor,corrected_line_total_minor,purchase_revision,reason,operator_user_id,authorizer_user_id,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), input.purchaseId, input.purchaseItemId, previousUnit, input.unitCostMinor,
          previousLine, correctedLine, revision, input.reason.trim(), String(this.currentUser().id), String(authorizer.id), nowIso());
        const after = requireRow(this.readPurchaseById(input.purchaseId), "No se pudo leer la compra corregida.");
        this.audit({ entityType: "PURCHASE", entityId: input.purchaseId, action: "PURCHASE_ITEM_COST_CORRECTED",
          permission: "purchases.manage", reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
        return after;
      });
  }

  correctPurchaseItemQuantity(input: CorrectPurchaseItemQuantityInput): PurchaseDto {
    assertPermission(this.currentUser().permissions, "purchases.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId,
      "correctPurchaseItemQuantity", undefined, { operation: "correctPurchaseItemQuantity", input }, () => {
        assertPermission(this.currentUser().permissions, "purchases.manage");
        const authorizer = this.authorizePin(input.authorizerPin, "purchases.manage");
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          throw new Error("La revisión esperada no es válida.");
        if (!Number.isSafeInteger(input.quantityMinor) || input.quantityMinor <= 0)
          throw new Error("La cantidad corregida debe ser un entero positivo seguro.");
        if (!boundedText(input.reason, 500)) throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        const before = requireRow(this.readPurchaseById(input.purchaseId), "La compra no existe.");
        if (before.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
        if (before.revision !== input.expectedRevision)
          throw new Error("La compra fue modificada; actualizá la información antes de corregirla.");
        const item = this.db.prepare("SELECT * FROM purchase_items WHERE id=? AND purchase_id=?")
          .get(input.purchaseItemId, input.purchaseId) as Row | undefined;
        if (!item) throw new Error("El artículo no existe en esta compra.");
        const previousQuantity = this.latestPurchaseItemQuantity(input.purchaseItemId, Number(item.quantity_minor));
        if (!Number.isSafeInteger(previousQuantity) || previousQuantity <= 0)
          throw new Error("La cantidad vigente del artículo no es válida.");
        if (previousQuantity === input.quantityMinor) throw new Error("La cantidad corregida debe ser distinta de la vigente.");
        const effectiveUnitCost = this.latestPurchaseItemCost(input.purchaseItemId, Number(item.unit_cost_minor));
        if (!Number.isSafeInteger(effectiveUnitCost) || effectiveUnitCost < 0)
          throw new Error("El costo vigente del artículo no es válido.");
        const previousLine = this.latestPurchaseItemLine(input.purchaseItemId, Number(item.line_total_minor));
        if (!Number.isSafeInteger(previousLine) || previousLine < 0)
          throw new Error("El importe vigente del artículo no es válido.");
        const newLineBig = (BigInt(input.quantityMinor) * BigInt(effectiveUnitCost) + 500n) / 1000n;
        if (newLineBig > BigInt(Number.MAX_SAFE_INTEGER))
          throw new Error("El total corregido excede el límite seguro permitido.");
        const newLine = Number(newLineBig);
        let effectiveTotal = 0n;
        const rows = this.db.prepare("SELECT id,line_total_minor FROM purchase_items WHERE purchase_id=?").all(input.purchaseId) as Row[];
        for (const row of rows) {
          const line = String(row.id) === input.purchaseItemId ? newLine : this.latestPurchaseItemLine(String(row.id), Number(row.line_total_minor));
          if (!Number.isSafeInteger(line) || line < 0) throw new Error("El importe vigente de un artículo no es válido.");
          effectiveTotal += BigInt(line);
          if (effectiveTotal > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("El total corregido excede el límite seguro permitido.");
        }
        const revision = input.expectedRevision + 1;
        if (!Number.isSafeInteger(revision)) throw new Error("La revisión excede el límite permitido.");
        const updated = this.db.prepare("UPDATE purchases SET revision=? WHERE id=? AND revision=?")
          .run(revision, input.purchaseId, input.expectedRevision);
        if (updated.changes !== 1) throw new Error("La compra fue modificada; actualizá la información antes de corregirla.");
        this.db.prepare(`INSERT INTO purchase_item_quantity_corrections(id,purchase_id,purchase_item_id,previous_quantity_minor,effective_quantity_minor,
          effective_unit_cost_minor,previous_line_total_minor,effective_line_total_minor,purchase_revision,reason,operator_user_id,authorizer_user_id,created_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(), input.purchaseId, input.purchaseItemId, previousQuantity, input.quantityMinor,
          effectiveUnitCost, previousLine, newLine, revision, input.reason.trim(), String(this.currentUser().id), String(authorizer.id), nowIso());
        const after = requireRow(this.readPurchaseById(input.purchaseId), "No se pudo leer la compra corregida.");
        this.audit({ entityType: "PURCHASE", entityId: input.purchaseId, action: "PURCHASE_ITEM_QUANTITY_CORRECTED",
          permission: "purchases.manage", reason: input.reason.trim(), before, after, authorizerUserId: String(authorizer.id) });
        return after;
      });
  }

  correctPurchaseMetadata(input: CorrectPurchaseMetadataInput): PurchaseDto {
    assertPermission(this.currentUser().permissions, "purchases.manage");
    return this.idempotentTransaction(input.idempotencyKey, input.terminalId,
      "correctPurchaseMetadata", undefined, { operation: "correctPurchaseMetadata", input }, () => {
        assertPermission(this.currentUser().permissions, "purchases.manage");
        const authorizer = this.authorizePin(input.authorizerPin, "purchases.manage");
        if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0)
          throw new Error("La revisión esperada no es válida.");
        if (!boundedText(input.reason, 500))
          throw new Error("Ingresá un motivo válido (hasta 500 caracteres).");
        if (!boundedText(input.supplierName, 160) ||
            (input.invoiceNumber != null && (typeof input.invoiceNumber !== "string" || input.invoiceNumber.length > 160)) ||
            (input.notes != null && (typeof input.notes !== "string" || input.notes.length > 1000)))
          throw new Error("Completá datos de compra válidos.");
        const before = requireRow(this.readPurchaseById(input.purchaseId),
          "La compra no existe.");
        if (before.cancelledAt) throw new Error("No se puede corregir una compra anulada.");
        if (before.revision !== input.expectedRevision)
          throw new Error("La compra fue modificada; actualizá la información antes de corregirla.");
        const invoiceNumber = input.invoiceNumber === undefined ? before.invoiceNumber : input.invoiceNumber?.trim() || null;
        const notes = input.notes === undefined ? before.notes : input.notes?.trim() || null;
        const result = this.db.prepare(`UPDATE purchases SET supplier_name=?,invoice_number=?,notes=?,revision=revision+1
          WHERE id=? AND revision=?`).run(input.supplierName.trim(), invoiceNumber, notes, input.purchaseId, input.expectedRevision);
        if (result.changes !== 1)
          throw new Error("La compra fue modificada; actualizá la información antes de corregirla.");
        const after = requireRow(this.readPurchaseById(input.purchaseId),
          "No se pudo leer la compra corregida.");
        this.audit({ entityType: "PURCHASE", entityId: input.purchaseId, action: "PURCHASE_METADATA_CORRECTED",
          permission: "purchases.manage", reason: input.reason.trim(), before, after,
          authorizerUserId: String(authorizer.id) });
        return after;
      });
  }

  adjustStock(input: {
    productId: Id;
    newStockMinor: number;
    reason: string;
    authorizerPin: string;
  }): ProductDto {
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(input.authorizerPin, "stock.adjust");
      const product = requireRow(
        this.db
          .prepare("SELECT * FROM products WHERE id = ?")
          .get(input.productId) as Row | undefined,
        "El producto no existe.",
      );
      if (product.combo_definition_json) throw new Error("Un combo no puede tener stock propio; ajustá el stock de sus componentes.");
      this.db
        .prepare(
          "UPDATE products SET stock_minor = ?, updated_at = ? WHERE id = ?",
        )
        .run(input.newStockMinor, nowIso(), input.productId);
      this.audit({
        entityType: "PRODUCT",
        entityId: input.productId,
        action: "STOCK_ADJUSTED",
        permission: "stock.adjust",
        reason: input.reason,
        before: { stockMinor: product.stock_minor },
        after: { stockMinor: input.newStockMinor },
        authorizerUserId: String(authorizer.id),
      });
      return requireRow(
        this.listProducts([input.productId], true)[0],
        "No se pudo leer el producto.",
      );
    });
    return run();
  }

  createUser(input: {
    fiscalAccess?: FiscalAccess[];
    staffNumber?: number;
    fullName: string;
    roleCode: "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "DELIVERY_DRIVER";
    pin: string;
    authorizerPin: string;
  }): UserDto {
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(input.authorizerPin, "users.manage");
      const role = requireRow(
        this.db
          .prepare("SELECT id FROM roles WHERE code = ?")
          .get(input.roleCode) as Row | undefined,
        "El rol no existe.",
      );
      const id = randomUUID();
      const timestamp = nowIso();
      const staffNumber = input.staffNumber ?? this.nextAvailableStaffNumber();
      this.assertStaffNumberAvailable(staffNumber);
      this.assertPinIsUnique(input.pin);
      this.db
        .prepare(
          `INSERT INTO users(id, staff_number, full_name, role_id, pin_hash, must_change_pin, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
        )
        .run(
          id,
          staffNumber,
          input.fullName.trim(),
          role.id,
          this.hashUserPin(input.pin),
          timestamp,
          timestamp,
        );
      setFiscalAccess(this.db, id, input.roleCode, input.fiscalAccess);
      this.audit({
        entityType: "USER",
        entityId: id,
        action: "USER_CREATED",
        permission: "users.manage",
        after: { roleCode: input.roleCode, staffNumber, fiscalAccess: input.fiscalAccess },
        authorizerUserId: String(authorizer.id),
      });
      return requireRow(
        this.listUsers().find((user) => user.id === id),
        "No se pudo leer el usuario.",
      );
    });
    return run();
  }

  createDriver(input: {
    staffNumber?: number;
    fullName: string;
    authorizerPin: string;
  }): UserDto {
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(input.authorizerPin, "users.manage");
      const role = requireRow(
        this.db
          .prepare("SELECT id FROM roles WHERE code = 'DELIVERY_DRIVER'")
          .get() as Row | undefined,
        "El rol de repartidor no existe.",
      );
      const id = randomUUID();
      const timestamp = nowIso();
      const staffNumber = input.staffNumber ?? this.nextAvailableStaffNumber();
      this.assertStaffNumberAvailable(staffNumber);
      // Marcador sin hash bcrypt: este registro es una identidad operativa para
      // asignaciones de reparto, no una cuenta con acceso ni PIN en el POS.
      this.db
        .prepare(
          `INSERT INTO users(id, staff_number, full_name, role_id, pin_hash, must_change_pin, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
        )
        .run(
          id,
          staffNumber,
          input.fullName.trim(),
          role.id,
          "DRIVER_NO_PIN",
          timestamp,
          timestamp,
        );
      this.audit({
        entityType: "USER",
        entityId: id,
        action: "DRIVER_CREATED",
        permission: "users.manage",
        after: {
          roleCode: "DELIVERY_DRIVER",
          staffNumber,
          loginEnabled: false,
        },
        authorizerUserId: String(authorizer.id),
      });
      return requireRow(
        this.listUsers().find((user) => user.id === id),
        "No se pudo leer el repartidor.",
      );
    });
    return run();
  }

  updateUser(input: {
    fiscalAccess?: FiscalAccess[];
    userId: Id;
    staffNumber?: number;
    roleCode: "ADMIN" | "MANAGER" | "CASHIER" | "WAITER" | "DELIVERY_DRIVER";
    active: boolean;
    newPin?: string | null;
    reason: string;
    authorizerPin: string;
  }): UserDto {
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(input.authorizerPin, "users.manage");
      const before = requireRow(
        this.listUsers().find((user) => user.id === input.userId),
        "El usuario no existe.",
      );
      if (
        input.userId === this.adminUserId &&
        (!input.active || input.roleCode !== "ADMIN")
      ) {
        throw new Error(
          "El administrador operativo inicial debe permanecer activo con rol ADMIN.",
        );
      }
      if (
        before.roleCode === "DELIVERY_DRIVER" &&
        (!input.active || input.roleCode !== "DELIVERY_DRIVER")
      ) {
        const activeDeliveries = this.db
          .prepare(
            `SELECT COALESCE(o.shift_number, o.number) AS display_number FROM orders o
             JOIN cash_sessions cs ON cs.id = o.cash_session_created_id
             WHERE o.driver_user_id = ? AND o.type = 'DELIVERY'
               AND o.lifecycle_status = 'CONFIRMED'
               AND o.operational_status NOT IN ('DELIVERED','CANCELLED')
               AND cs.status = 'OPEN'
             ORDER BY o.number LIMIT 10`,
          )
          .all(input.userId) as Row[];
        if (activeDeliveries.length)
          throw new Error(
            `El repartidor tiene ${activeDeliveries.length} envío(s) activo(s): ${activeDeliveries.map((order) => `#${String(order.display_number)}`).join(", ")}. Reasignalos antes de desactivarlo o cambiar su rol.`,
          );
      }
      const role = requireRow(
        this.db
          .prepare("SELECT id FROM roles WHERE code = ?")
          .get(input.roleCode) as Row | undefined,
        "El rol no existe.",
      );
      const staffNumber = input.staffNumber ?? before.staffNumber;
      this.assertStaffNumberAvailable(staffNumber, input.userId);
      if (input.newPin) {
        if (!/^\d{4,8}$/.test(input.newPin)) throw new Error("El PIN debe tener entre 4 y 8 dígitos.");
        if (input.userId === this.adminUserId && input.newPin === "1234")
          throw new Error("No se puede restablecer el PIN inicial del administrador.");
        this.assertPinIsUnique(input.newPin, input.userId);
        this.db
          .prepare(
            "UPDATE users SET staff_number = ?, role_id = ?, active = ?, pin_hash = ?, must_change_pin = 0, updated_at = ? WHERE id = ?",
          )
          .run(
            staffNumber,
            role.id,
            input.active ? 1 : 0,
            this.hashUserPin(input.newPin),
            nowIso(),
            input.userId,
          );
      } else {
        this.db
          .prepare(
            "UPDATE users SET staff_number = ?, role_id = ?, active = ?, updated_at = ? WHERE id = ?",
          )
          .run(
            staffNumber,
            role.id,
            input.active ? 1 : 0,
            nowIso(),
            input.userId,
          );
      }
      setFiscalAccess(this.db, input.userId, input.roleCode, input.fiscalAccess, input.roleCode !== before.roleCode);
      const after = requireRow(
        this.listUsers().find((user) => user.id === input.userId),
        "No se pudo leer el usuario.",
      );
      this.audit({
        entityType: "USER",
        entityId: input.userId,
        action: "USER_UPDATED",
        permission: "users.manage",
        reason: input.reason,
        before: {
          staffNumber: before.staffNumber,
          roleCode: before.roleCode,
          fiscalAccess: before.permissions.filter(p => p.startsWith("fiscal.")),
          active: before.active,
        },
        after: {
          staffNumber: after.staffNumber,
          roleCode: after.roleCode,
          fiscalAccess: after.permissions.filter(p => p.startsWith("fiscal.")),
          active: after.active,
          pinChanged: Boolean(input.newPin),
        },
        authorizerUserId: String(authorizer.id),
      });
      return after;
    });
    return run();
  }

  deleteUser(input: { userId: Id; reason: string; authorizerPin: string }): {
    deleted: true;
  } {
    const run = this.db.transaction(() => {
      const authorizer = this.authorizePin(input.authorizerPin, "users.manage");
      const before = requireRow(
        this.listUsers().find((user) => user.id === input.userId),
        "El usuario no existe.",
      );
      if (input.userId === this.adminUserId)
        throw new Error(
          "El administrador operativo inicial no puede eliminarse.",
        );
      if (String(authorizer.id) === input.userId)
        throw new Error(
          "No podés eliminar el usuario que autoriza la operación.",
        );
      const references = [
        ["cash_sessions", "opened_by_user_id"],
        ["cash_sessions", "closed_by_user_id"],
        ["cash_movements", "user_id"],
        ["orders", "waiter_user_id"],
        ["orders", "driver_user_id"],
        ["waiter_sessions", "user_id"],
        ["waiter_challenges", "waiter_user_id"],
        ["payments", "created_by_user_id"],
        ["audit_log", "operator_user_id"],
        ["audit_log", "authorizer_user_id"],
        ["delivery_ledger", "driver_user_id"],
        ["delivery_ledger", "settled_by_user_id"],
        ["payment_refunds", "created_by_user_id"],
        ["payment_refunds", "authorized_by_user_id"],
      ] as const;
      const hasHistory = references.some(([table, column]) =>
        this.db
          .prepare(`SELECT 1 FROM ${table} WHERE ${column} = ? LIMIT 1`)
          .get(input.userId),
      );
      const result = hasHistory
        ? this.db
            .prepare(
              "UPDATE users SET active = 0, archived = 1, updated_at = ? WHERE id = ? AND archived = 0",
            )
            .run(nowIso(), input.userId)
        : this.db.prepare("DELETE FROM users WHERE id = ?").run(input.userId);
      if (!result.changes) throw new Error("El usuario no existe.");
      this.audit({
        entityType: "USER",
        entityId: input.userId,
        action: "USER_DELETED",
        permission: "users.manage",
        reason: input.reason.trim(),
        before,
        authorizerUserId: String(authorizer.id),
      });
      return { deleted: true as const };
    });
    return run();
  }

  settleDelivery(input: SettleDeliveryInput): DeliveryLedgerDto[] {
    const authorizer = this.authorizePin(input.authorizerPin, "cash.expense");
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "settleDelivery",
      undefined,
      withoutAuthorizerPin(input),
      () => {
        const run = this.db.transaction(() => {
          if (!input.ledgerIds.length)
            throw new Error("Seleccioná al menos una liquidación.");
          const requestedIds = [...new Set(input.ledgerIds)];
          if (requestedIds.length !== input.ledgerIds.length)
            throw new Error("La selección contiene liquidaciones repetidas.");
          const reason = input.reason.trim();
          if (!reason) throw new Error("La liquidación requiere un motivo.");
          const session = this.requireOpenCashSessionRow();
          const timestamp = nowIso();
          const rows = requestedIds.map((id) =>
            requireRow(
              this.db
                .prepare(
                  `SELECT * FROM delivery_ledger
               WHERE id = ? AND status = 'PENDING'
                 AND amount_due_minor > settled_amount_minor`,
                )
                .get(id) as Row | undefined,
              "La liquidación ya no está pendiente.",
            ),
          );
          const incomingMinor = rows
            .filter((row) => String(row.direction) === "DRIVER_OWES_BUSINESS")
            .reduce((total, row) => total + Number(row.amount_due_minor), 0);
          const outgoingMinor = rows
            .filter((row) => String(row.direction) === "BUSINESS_OWES_DRIVER")
            .reduce((total, row) => total + Number(row.amount_due_minor), 0);
          const paymentMethodCode = input.paymentMethodCode ?? "CASH";
          if (paymentMethodCode === "ACCOUNT")
            throw new Error(
              "Cuenta corriente no es un medio para liquidar repartidores.",
            );
          const method = requireRow(
            this.db
              .prepare(
                "SELECT * FROM payment_methods WHERE code = ? AND active = 1",
              )
              .get(paymentMethodCode) as Row | undefined,
            `El medio de pago ${paymentMethodCode} no está disponible.`,
          );
          const affectsCash = flag(method.affects_cash);
          if (
            affectsCash &&
            outgoingMinor >
              this.cashSessionDto(session).expectedAmountMinor + incomingMinor
          )
            throw new Error(
              "La caja no tiene efectivo suficiente para pagar esta rendición.",
            );
          const getDriver = this.db.prepare(
            "SELECT full_name FROM users WHERE id = ?",
          );
          for (const row of rows) {
            const id = String(row.id);
            const movementType =
              String(row.direction) === "DRIVER_OWES_BUSINESS"
                ? "INCOME"
                : "EXPENSE";
            const driverRow = getDriver.get(row.driver_user_id) as
              Row | undefined;
            const driverName = driverRow ? String(driverRow.full_name) : "";
            const movementReason = driverName
              ? `Liquidación de reparto (${driverName}): ${reason}`
              : `Liquidación de reparto: ${reason}`;
            this.db
              .prepare(
                `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash, payment_method_id, order_id, user_id, reason, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              )
              .run(
                randomUUID(),
                session.id,
                movementType,
                row.amount_due_minor,
                affectsCash ? 1 : 0,
                method.id,
                row.order_id,
                String(authorizer.id),
                movementReason,
                timestamp,
              );
            this.db
              .prepare(
                `UPDATE delivery_ledger SET settled_amount_minor = amount_due_minor, status = 'SETTLED', settled_at = ?, settled_by_user_id = ?, settlement_reason = ? WHERE id = ?`,
              )
              .run(timestamp, authorizer.id, reason, id);
            this.audit({
              entityType: "DELIVERY_LEDGER",
              entityId: id,
              action: "DELIVERY_SETTLED",
              permission: "cash.expense",
              reason,
              after: {
                amountMinor: row.amount_due_minor,
                paymentMethodCode,
                paymentMethodName: String(method.name),
                affectsCash,
              },
              authorizerUserId: String(authorizer.id),
            });
            this.event("DeliveryLedger", id, "DeliverySettled", {
              amountMinor: row.amount_due_minor,
              paymentMethodCode,
              affectsCash,
            });
          }
          return this.listDeliveryLedger().filter((row) =>
            requestedIds.includes(row.id),
          );
        });
        return run();
      },
    );
  }

  reverseCashMovement(input: ReverseCashMovementInput): CashSessionDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "reverseCashMovement",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          const session = this.requireOpenCashSessionRow();
          const authorizer = this.authorizePin(
            input.authorizerPin,
            "cash.expense",
          );
          const original = requireRow(
            this.db
              .prepare("SELECT * FROM cash_movements WHERE id = ?")
              .get(input.movementId) as Row | undefined,
            "El movimiento no existe.",
          );
          if (original.reference_id == null) {
            const settlementRows = this.db
              .prepare(
                `SELECT dl.*, u.full_name AS driver_name FROM delivery_ledger dl
                 LEFT JOIN users u ON u.id = dl.driver_user_id
                 WHERE dl.status = 'SETTLED' AND dl.settled_at = ?
                   AND dl.settled_amount_minor = ?
                   AND ((dl.direction = 'DRIVER_OWES_BUSINESS' AND ? = 'INCOME')
                     OR (dl.direction = 'BUSINESS_OWES_DRIVER' AND ? = 'EXPENSE'))`,
              )
              .all(
                original.created_at,
                original.amount_minor,
                original.type,
                original.type,
              ) as Row[];
            const matchingSettlements = settlementRows.filter((ledger) => {
              if (original.order_id != null)
                return String(ledger.order_id) === String(original.order_id);
              if (!ledger.settlement_reason) return false;
              const expectedReason = ledger.driver_name
                ? `Liquidación de reparto (${String(ledger.driver_name)}): ${String(ledger.settlement_reason)}`
                : `Liquidación de reparto: ${String(ledger.settlement_reason)}`;
              return String(original.reason ?? "") === expectedReason;
            });
            if (matchingSettlements.length === 1)
              throw new Error(
                "Este movimiento corresponde a una liquidación de reparto. Revertí la liquidación desde Repartidores.",
              );
          }
          if (this.db.prepare("SELECT 1 FROM finance_expense_payment_corrections WHERE compensation_movement_id=?")
            .get(input.movementId))
            throw new Error("Este movimiento es una compensación de corrección de pago y no puede anularse como movimiento suelto.");
          if (this.db.prepare("SELECT 1 FROM finance_expense_closed_payment_corrections WHERE original_movement_id=?")
            .get(input.movementId))
            throw new Error("Este movimiento es el pago histórico de una corrección de gasto y no puede anularse como movimiento suelto.");
          if (this.db.prepare("SELECT 1 FROM finance_expense_returns WHERE cash_movement_id=? OR original_movement_id=?").get(input.movementId,input.movementId))
            throw new Error("Este movimiento corresponde a una devolución de gasto y no puede anularse como movimiento suelto.");
          const existingReversal = this.db
            .prepare("SELECT id FROM cash_movements WHERE reference_id = ?")
            .get(input.movementId);
          if (existingReversal)
            throw new Error("Este movimiento ya fue anulado.");
          if (
            this.db
              .prepare(
                "SELECT 1 FROM customer_account_receipts WHERE cash_movement_id = ?",
              )
              .get(input.movementId)
          )
            throw new Error(
              "Este ingreso corresponde a un cobro de cuenta corriente y no puede anularse como movimiento suelto.",
            );
          if (
            this.db
              .prepare(
                "SELECT 1 FROM finance_expenses WHERE cash_movement_id = ?",
              )
              .get(input.movementId)
          )
            throw new Error(
              "Este egreso corresponde a un gasto de Finanzas y no puede anularse como movimiento suelto.",
            );

          const originalType = String(original.type);
          if (
            originalType === "OPENING" ||
            originalType === "CLOSING" ||
            originalType === "SALE" ||
            originalType === "SALE_VOID" ||
            originalType === "REFUND"
          ) {
            throw new Error(
              "No podés anular este tipo de movimiento directamente. Revertí el pedido o el pago.",
            );
          }

          const reversedType =
            originalType === "INCOME"
              ? "EXPENSE"
              : originalType === "EXPENSE"
                ? "INCOME"
                : originalType === "WITHDRAWAL"
                  ? "INCOME"
                  : "EXPENSE";

          const timestamp = nowIso();
          const newId = randomUUID();
          this.db
            .prepare(
              `INSERT INTO cash_movements(id, cash_session_id, type, amount_minor, affects_cash, payment_method_id, order_id, user_id, reason, created_at, reference_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .run(
              newId,
              session.id,
              reversedType,
              original.amount_minor,
              original.affects_cash,
              original.payment_method_id,
              original.order_id,
              authorizer.id,
              `Anulación: ${input.reason.trim()}`,
              timestamp,
              input.movementId,
            );
          this.audit({
            entityType: "CASH_MOVEMENT",
            entityId: newId,
            action: "CASH_REVERSED",
            permission: "cash.expense",
            reason: input.reason.trim(),
            before: { originalId: input.movementId },
            authorizerUserId: String(authorizer.id),
          });
          return this.cashSessionDto(session);
        });
        return run();
      },
    );
  }

  reverseDeliverySettlement(
    input: ReverseDeliverySettlementInput,
  ): DeliveryLedgerDto {
    return this.idempotentTransaction(
      input.idempotencyKey,
      input.terminalId,
      "reverseDeliverySettlement",
      undefined,
      input,
      () => {
        const run = this.db.transaction(() => {
          const row = requireRow(
            this.db
              .prepare("SELECT * FROM delivery_ledger WHERE id = ?")
              .get(input.ledgerId) as Row | undefined,
            "La liquidación no existe.",
          );
          if (String(row.status) !== "SETTLED") {
            throw new Error("La liquidación no está rendida.");
          }
          this.reverseDeliverySettlementInTransaction(
            input.ledgerId,
            input.reason.trim(),
            input.authorizerPin,
          );

          return this.listDeliveryLedger().find(
            (r) => r.id === input.ledgerId,
          )!;
        });
        return run();
      },
    );
  }

  configureTables(count: number): RestaurantTableDto[] {
    const run = this.db.transaction(() => {
      if (!Number.isInteger(count) || count < 1 || count > 200)
        throw new Error("La cantidad de mesas debe estar entre 1 y 200.");
      for (let number = 1; number <= count; number += 1)
        this.ensureTable(number);
      const candidates = this.listTables().filter(
        (table) => table.active && table.number > count,
      );
      let protectedCount = 0;
      for (const table of candidates) {
        if (table.currentOrderId) {
          protectedCount += 1;
          continue;
        }
        this.db
          .prepare("UPDATE restaurant_tables SET active = 0 WHERE id = ?")
          .run(table.id);
      }
      this.audit({
        entityType: "RESTAURANT_TABLE",
        entityId: "configuration",
        action: "TABLES_CONFIGURED",
        after: {
          requestedCount: count,
          protectedOccupiedTables: protectedCount,
        },
      });
      return this.listTables();
    });
    return run();
  }

  createTableSector(input: { name: string }): TableSectorDto {
    assertPermission(this.currentUser().permissions, "tables.manage");
    const name = input.name.trim();
    if (name.length < 2 || name.length > 60)
      throw new Error("El sector debe tener entre 2 y 60 caracteres.");
    const duplicate = this.db
      .prepare("SELECT id FROM table_sectors WHERE name = ? COLLATE NOCASE")
      .get(name);
    if (duplicate) throw new Error("Ya existe un sector con ese nombre.");
    const id = randomUUID();
    const timestamp = nowIso();
    this.db
      .prepare(
        `INSERT INTO table_sectors(id, name, sort_order, created_at, updated_at)
         VALUES (?, ?, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM table_sectors), ?, ?)`,
      )
      .run(id, name, timestamp, timestamp);
    return requireRow(
      this.listTableSectors().find((sector) => sector.id === id),
      "No se pudo leer el sector creado.",
    );
  }

  updateTableSector(input: {
    sectorId: Id;
    name: string;
    sortOrder?: number;
  }): TableSectorDto {
    assertPermission(this.currentUser().permissions, "tables.manage");
    const before = requireRow(
      this.listTableSectors().find((sector) => sector.id === input.sectorId),
      "El sector no existe.",
    );
    const name = input.name.trim();
    if (name.length < 2 || name.length > 60)
      throw new Error("El sector debe tener entre 2 y 60 caracteres.");
    const duplicate = this.db
      .prepare(
        "SELECT id FROM table_sectors WHERE name = ? COLLATE NOCASE AND id <> ?",
      )
      .get(name, input.sectorId);
    if (duplicate) throw new Error("Ya existe un sector con ese nombre.");
    const sortOrder = input.sortOrder ?? before.sortOrder;
    if (!Number.isInteger(sortOrder) || sortOrder < 0)
      throw new Error("El orden del sector no es válido.");
    this.db
      .prepare(
        "UPDATE table_sectors SET name = ?, sort_order = ?, updated_at = ? WHERE id = ?",
      )
      .run(name, sortOrder, nowIso(), input.sectorId);
    return requireRow(
      this.listTableSectors().find((sector) => sector.id === input.sectorId),
      "No se pudo leer el sector actualizado.",
    );
  }

  deleteTableSector(input: { sectorId: Id }): {
    deleted: true;
    fallbackSectorId: Id;
  } {
    const run = this.db.transaction(() => {
      assertPermission(this.currentUser().permissions, "tables.manage");
      const sectors = this.listTableSectors();
      const sector = requireRow(
        sectors.find((candidate) => candidate.id === input.sectorId),
        "El sector no existe.",
      );
      if (sectors.length <= 1)
        throw new Error("El salón debe conservar al menos un sector.");
      const fallback = requireRow(
        sectors.find((candidate) => candidate.id !== input.sectorId),
        "No hay otro sector disponible.",
      );
      this.db
        .prepare(
          "UPDATE restaurant_tables SET sector_id = ? WHERE sector_id = ?",
        )
        .run(fallback.id, input.sectorId);
      this.db
        .prepare("DELETE FROM table_sectors WHERE id = ?")
        .run(input.sectorId);
      this.audit({
        entityType: "TABLE_SECTOR",
        entityId: input.sectorId,
        action: "TABLE_SECTOR_DELETED",
        permission: "tables.manage",
        before: sector,
        after: { tablesMovedToSectorId: fallback.id },
      });
      return { deleted: true as const, fallbackSectorId: fallback.id };
    });
    return run();
  }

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
  }): FloorPlanShapeDto {
    assertPermission(this.currentUser().permissions, "tables.manage");
    this.assertFloorPlanShape(input);
    const id = randomUUID();
    const timestamp = nowIso();
    this.db
      .prepare(
        `INSERT INTO floor_plan_shapes(
           id, sector_id, kind, label, color, layout_x, layout_y,
           layout_width, layout_height, sort_order, points_json, stroke_color,
           stroke_width, fill_opacity, created_at, updated_at
         ) VALUES (
           ?, ?, ?, ?, ?, ?, ?, ?, ?,
           (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM floor_plan_shapes WHERE sector_id = ?),
           ?, ?, ?, ?, ?, ?
         )`,
      )
      .run(
        id,
        input.sectorId,
        input.kind,
        input.label?.trim() || null,
        input.color.toUpperCase(),
        input.layoutX,
        input.layoutY,
        input.layoutWidth,
        input.layoutHeight,
        input.sectorId,
        JSON.stringify(input.points ?? []),
        (input.strokeColor ?? input.color).toUpperCase(),
        input.strokeWidth ?? 2,
        input.fillOpacity ?? 1,
        timestamp,
        timestamp,
      );
    return requireRow(
      this.listFloorPlanShapes().find((shape) => shape.id === id),
      "No se pudo leer la figura creada.",
    );
  }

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
  }): FloorPlanShapeDto {
    assertPermission(this.currentUser().permissions, "tables.manage");
    const before = requireRow(
      this.listFloorPlanShapes().find((shape) => shape.id === input.shapeId),
      "La figura no existe.",
    );
    this.assertFloorPlanShape(input);
    this.db
      .prepare(
        `UPDATE floor_plan_shapes
         SET sector_id = ?, kind = ?, label = ?, color = ?, layout_x = ?,
             layout_y = ?, layout_width = ?, layout_height = ?, sort_order = ?,
             points_json = ?, stroke_color = ?, stroke_width = ?, fill_opacity = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        input.sectorId,
        input.kind,
        input.label?.trim() || null,
        input.color.toUpperCase(),
        input.layoutX,
        input.layoutY,
        input.layoutWidth,
        input.layoutHeight,
        input.sortOrder ?? before.sortOrder,
        JSON.stringify(input.points ?? before.points),
        (input.strokeColor ?? before.strokeColor).toUpperCase(),
        input.strokeWidth ?? before.strokeWidth,
        input.fillOpacity ?? before.fillOpacity,
        nowIso(),
        input.shapeId,
      );
    return requireRow(
      this.listFloorPlanShapes().find((shape) => shape.id === input.shapeId),
      "No se pudo leer la figura actualizada.",
    );
  }

  deleteFloorPlanShape(input: { shapeId: Id }): { deleted: true } {
    assertPermission(this.currentUser().permissions, "tables.manage");
    const result = this.db
      .prepare("DELETE FROM floor_plan_shapes WHERE id = ?")
      .run(input.shapeId);
    if (!result.changes) throw new Error("La figura no existe.");
    return { deleted: true };
  }

  private assertFloorPlanShape(input: {
    sectorId: Id;
    kind: string;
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
  }) {
    if (!this.listTableSectors().some((sector) => sector.id === input.sectorId))
      throw new Error("El sector seleccionado no existe.");
    if (
      !["RECTANGLE", "ELLIPSE", "LINE", "POLYGON", "POLYLINE"].includes(
        input.kind,
      )
    )
      throw new Error("El tipo de figura no es válido.");
    if (!/^#[0-9A-F]{6}$/i.test(input.color))
      throw new Error("El color de la figura no es válido.");
    const points = input.points ?? [];
    if (!Array.isArray(points))
      throw new Error("Los nodos de la figura no son válidos.");
    const minPoints =
      input.kind === "POLYGON" ? 3 : input.kind === "POLYLINE" ? 2 : 0;
    const maxPoints =
      input.kind === "POLYGON" || input.kind === "POLYLINE" ? 64 : 0;
    if (points.length < minPoints || points.length > maxPoints)
      throw new Error("La cantidad de nodos de la figura no es válida.");
    if (
      !points.every(
        (point) =>
          point != null &&
          typeof point === "object" &&
          Number.isFinite(point.x) &&
          Number.isFinite(point.y) &&
          point.x >= 0 &&
          point.x <= 100 &&
          point.y >= 0 &&
          point.y <= 100,
      )
    )
      throw new Error("Las coordenadas de la figura no son válidas.");
    const strokeColor = input.strokeColor ?? input.color;
    if (!/^#[0-9A-F]{6}$/i.test(strokeColor))
      throw new Error("El color de trazo no es válido.");
    if (
      !Number.isFinite(input.strokeWidth ?? 2) ||
      (input.strokeWidth ?? 2) < 1 ||
      (input.strokeWidth ?? 2) > 12
    )
      throw new Error("El ancho de trazo no es válido.");
    if (
      !Number.isFinite(input.fillOpacity ?? 0) ||
      (input.fillOpacity ?? 0) < 0 ||
      (input.fillOpacity ?? 0) > 1
    )
      throw new Error("La opacidad de relleno no es válida.");
    if ((input.label?.trim().length ?? 0) > 60)
      throw new Error("La etiqueta admite hasta 60 caracteres.");
    const values = [
      input.layoutX,
      input.layoutY,
      input.layoutWidth,
      input.layoutHeight,
    ];
    if (
      !values.every(Number.isFinite) ||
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
  }): RestaurantTableDto {
    const run = this.db.transaction(() => {
      assertPermission(this.currentUser().permissions, "tables.manage");
      const before = requireRow(
        this.listTables().find((table) => table.id === input.tableId),
        "La mesa no existe.",
      );
      if (
        !Number.isInteger(input.number) ||
        input.number < 1 ||
        input.number > 9999
      )
        throw new Error("Ingresá un número de mesa válido.");
      if (!input.active && before.currentOrderId)
        throw new Error(
          "No se puede desactivar una mesa ocupada. Cerrá primero su pedido.",
        );
      const duplicate = this.db
        .prepare(
          "SELECT id FROM restaurant_tables WHERE number = ? AND id <> ?",
        )
        .get(input.number, input.tableId);
      if (duplicate) throw new Error("Ya existe otra mesa con ese número.");
      const sectorId = input.sectorId ?? before.sectorId;
      if (!this.listTableSectors().some((sector) => sector.id === sectorId))
        throw new Error("El sector seleccionado no existe.");
      const layout = {
        x: input.layoutX ?? before.layoutX,
        y: input.layoutY ?? before.layoutY,
        width: input.layoutWidth ?? before.layoutWidth,
        height: input.layoutHeight ?? before.layoutHeight,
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
      const shape = input.shape ?? before.shape;
      if (!["ROUND", "SQUARE", "RECTANGLE"].includes(shape))
        throw new Error("La forma de la mesa no es válida.");
      this.db
        .prepare(
          `UPDATE restaurant_tables
           SET number = ?, name = ?, active = ?, sort_order = ?, sector_id = ?,
               layout_x = ?, layout_y = ?, layout_width = ?, layout_height = ?, shape = ?
           WHERE id = ?`,
        )
        .run(
          input.number,
          input.name?.trim() || null,
          input.active ? 1 : 0,
          input.sortOrder ?? before.sortOrder,
          sectorId,
          layout.x,
          layout.y,
          layout.width,
          layout.height,
          shape,
          input.tableId,
        );
      this.audit({
        entityType: "RESTAURANT_TABLE",
        entityId: input.tableId,
        action: "TABLE_UPDATED",
        before,
        after: input,
      });
      return requireRow(
        this.listTables().find((table) => table.id === input.tableId),
        "No se pudo leer la mesa.",
      );
    });
    return run();
  }

  deleteTable(input: { tableId: Id }): { deleted: true } {
    const run = this.db.transaction(() => {
      const table = requireRow(
        this.listTables().find((candidate) => candidate.id === input.tableId),
        "La mesa no existe.",
      );
      assertPermission(this.currentUser().permissions, "tables.manage");
      const order = table.currentOrderId
        ? (this.db
            .prepare("SELECT * FROM orders WHERE id = ?")
            .get(table.currentOrderId) as Row | undefined)
        : undefined;
      if (order) {
        const itemCount = Number(
          (
            this.db
              .prepare(
                "SELECT COUNT(*) AS count FROM order_items WHERE order_id = ?",
              )
              .get(order.id) as Row
          ).count,
        );
        const paymentCount = Number(
          (
            this.db
              .prepare(
                "SELECT COUNT(*) AS count FROM payments WHERE order_id = ?",
              )
              .get(order.id) as Row
          ).count,
        );
        const printCount = Number(
          (
            this.db
              .prepare(
                "SELECT COUNT(*) AS count FROM print_jobs WHERE order_id = ?",
              )
              .get(order.id) as Row
          ).count,
        );
        if (
          itemCount > 0 ||
          paymentCount > 0 ||
          printCount > 0 ||
          Number(order.paid_minor) > 0
        )
          throw new Error(
            "No se puede eliminar una mesa con consumo, pagos o impresiones. Cerrá el pedido y conservá su historial.",
          );
        const timestamp = nowIso();
        this.db
          .prepare(
            "UPDATE orders SET operational_status = 'CANCELLED', cancelled_at = ?, cancellation_reason = ?, version = version + 1, updated_at = ? WHERE id = ?",
          )
          .run(timestamp, "Mesa eliminada sin consumo", timestamp, order.id);
        releaseDiningTableIfEmpty(this.db,String(order.table_id),timestamp);
        this.audit({
          entityType: "ORDER",
          entityId: String(order.id),
          action: "ORDER_EMPTY_CANCELLED",
          permission: "tables.manage",
          reason: "Mesa eliminada sin consumo",
          before: { status: order.operational_status },
          after: { status: "CANCELLED" },
        });
      }
      this.db
        .prepare("UPDATE restaurant_tables SET active = 0 WHERE id = ?")
        .run(input.tableId);
      this.audit({
        entityType: "RESTAURANT_TABLE",
        entityId: input.tableId,
        action: "TABLE_DELETED",
        permission: "tables.manage",
        before: table,
        after: { active: false },
      });
      this.event("RestaurantTable", input.tableId, "RestaurantTableDeleted", {
        active: false,
      });
      return { deleted: true as const };
    });
    return run();
  }

  exportSalesCsv(filters?: ReportFilters): string {
    const where = ["o.lifecycle_status = 'CONFIRMED'"];
    const params: unknown[] = [];
    if (filters?.dateFrom) {
      where.push("cs.business_date >= ?");
      params.push(filters.dateFrom);
    }
    if (filters?.dateTo) {
      where.push("cs.business_date <= ?");
      params.push(filters.dateTo);
    }
    const rows = this.db
      .prepare(
        `SELECT COALESCE(o.shift_number, o.number) AS number, cs.business_date, o.created_at, o.type, o.operational_status,
      o.payment_status, o.customer_name_snapshot, o.customer_phone_snapshot, o.subtotal_minor,
      o.discount_minor, o.delivery_fee_minor, o.total_minor, o.paid_minor
      FROM orders o JOIN cash_sessions cs ON cs.id = o.cash_session_created_id WHERE ${where.join(" AND ")} ORDER BY o.created_at, o.id`,
      )
      .all(...params) as Row[];
    const headers = [
      "pedido",
      "dia_comercial",
      "creado",
      "tipo",
      "estado",
      "pago",
      "cliente",
      "telefono",
      "subtotal_ars",
      "descuento_ars",
      "envio_ars",
      "total_ars",
      "pagado_ars",
    ];
    const pesos = (value: unknown) => (Number(value ?? 0) / 100).toFixed(2);
    return [
      headers.join(","),
      ...rows.map((row) =>
        [
          row.number,
          row.business_date,
          row.created_at,
          (
            {
              DINE_IN: "Salón",
              TAKEAWAY: "Para retirar",
              DELIVERY: "Envío",
            } as Record<string, string>
          )[String(row.type)] ?? row.type,
          (
            {
              PENDING: "Pendiente",
              IN_PREPARATION: "En preparación",
              READY: "Listo",
              OUT_FOR_DELIVERY: "En reparto",
              DELIVERED: "Entregado",
              CANCELLED: "Cancelado",
            } as Record<string, string>
          )[String(row.operational_status)] ?? row.operational_status,
          (
            {
              UNPAID: "Impago",
              PARTIALLY_PAID: "Pago parcial",
              PAID: "Pagado",
            } as Record<string, string>
          )[String(row.payment_status)] ?? row.payment_status,
          row.customer_name_snapshot,
          row.customer_phone_snapshot,
          pesos(row.subtotal_minor),
          pesos(row.discount_minor),
          pesos(row.delivery_fee_minor),
          pesos(row.total_minor),
          pesos(row.paid_minor),
        ]
          .map((value, index) =>
            csvCell(
              value == null
                ? null
                : typeof value === "number"
                  ? value
                  : String(value),
              index >= 8,
            ),
          )
          .join(","),
      ),
    ].join("\r\n");
  }

  listCashSessionHistory(): CashSessionHistoryItemDto[] {
    return (
      this.db
        .prepare(
          "SELECT * FROM cash_sessions WHERE status = 'CLOSED' ORDER BY closed_at DESC, opened_at DESC",
        )
        .all() as Row[]
    ).map((row) => ({
      session: this.cashSessionDto(row),
      detailAvailable: true,
    }));
  }

  /** Lightweight, stable page for the history screen. Deliberately does not
   * hydrate movements or orders; net sales are aggregated only for the page. */
  listCashSessionHistoryPage(input?: CashHistoryInput): CashSessionHistoryPageDto {
    return this.db.transaction(() => this.readClosedCashSessionPage(input))();
  }

  private readClosedCashSessionPage(input?: CashHistoryInput): CashSessionHistoryPageDto {
    const requestedSize = Number(input?.pageSize ?? 20);
    const requestedPage = Number(input?.page ?? 1);
    const pageSize = Number.isFinite(requestedSize) ? Math.min(100, Math.max(1, Math.floor(requestedSize))) : 20;
    const search = input?.search?.trim().replace(/^#/, "") ?? "";
    const searchWhere = search ? "AND (CAST(cs.number AS TEXT) LIKE ? OR cs.business_date LIKE ? OR COALESCE(u.full_name,'') LIKE ? OR EXISTS (SELECT 1 FROM users closer WHERE closer.id=cs.closed_by_user_id AND closer.full_name LIKE ?))" : "";
    const searchArgs = search ? Array(4).fill(`%${search}%`) : [];
    const totalCount = Number((this.db.prepare(`SELECT COUNT(*) AS count FROM cash_sessions cs LEFT JOIN users u ON u.id=cs.opened_by_user_id WHERE cs.status='CLOSED' ${searchWhere}`).get(...searchArgs) as Row).count);
    const lastPage = Math.max(1, Math.ceil(totalCount / pageSize));
    const page = Number.isFinite(requestedPage) ? Math.min(lastPage, Math.max(1, Math.floor(requestedPage))) : 1;
    const offset = (page - 1) * pageSize;
    const historyOrder = tableOrderBy(input?.sort, {
      number: "cs.number",
      businessDate: "cs.business_date",
      openedAt: "cs.opened_at",
      closedAt: "cs.closed_at",
      salesTotalMinor: `(SELECT COALESCE(${SHIFT_NET_SALES}, 0)
        FROM cash_movements cm JOIN orders o ON o.id = cm.order_id
        WHERE cm.cash_session_id = cs.id AND ${SHIFT_SALES_WHERE})`,
    }, "cs.closed_at DESC, cs.opened_at DESC, cs.id DESC");
    const rows = this.db.prepare(`
      SELECT cs.id, cs.number, cs.business_date, cs.opened_at, cs.closed_at,
        cs.status, u.full_name AS opened_by_name
      FROM cash_sessions cs LEFT JOIN users u ON u.id = cs.opened_by_user_id
      WHERE cs.status = 'CLOSED' ${searchWhere}
      ORDER BY ${historyOrder}
      LIMIT ? OFFSET ?
    `).all(...searchArgs, pageSize, offset) as Row[];
    const ids = rows.map((row) => String(row.id));
    const sales = this.shiftLedgerSales(ids);
    return {
      page,
      pageSize,
      totalCount,
      hasNextPage: offset + rows.length < totalCount,
      items: rows.map((row) => ({
        id: String(row.id),
        number: Number(row.number),
        businessDate: String(row.business_date),
        openedAt: String(row.opened_at),
        closedAt: row.closed_at == null ? null : String(row.closed_at),
        openedByName: String(row.opened_by_name ?? ""),
        salesTotalMinor: sales.get(String(row.id)) ?? 0,
        detailAvailable: true,
        status: String(row.status) as "CLOSED",
      })),
    };
  }

  getCashSessionReport(
    filters: CashSessionReportFilters,
  ): CashSessionReportDto {
    return this.db.transaction(() => this.readCashSessionReport(filters))();
  }

  private readCashSessionReport(filters: CashSessionReportFilters): CashSessionReportDto {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*"))
      assertPermission(permissions, "reports.view");
    const sessionRow = requireRow(
      this.db
        .prepare("SELECT * FROM cash_sessions WHERE id = ?")
        .get(filters.cashSessionId) as Row | undefined,
      "La caja no existe.",
    );
    const scopedPayments = this.reportOrderPayments(String(sessionRow.id));
    const session = this.cashSessionDto(sessionRow, scopedPayments);
    const retentionCutoff = "";
    const detailAvailable = true;
    const effectiveFilters = { ...filters };
    const scopedOrderMoney = new Map<
      string,
      { amount: number; refunds: number }
    >();
    for (const p of scopedPayments) {
      const entry = scopedOrderMoney.get(String(p.order_id)) ?? {
        amount: 0,
        refunds: 0,
      };
      entry.amount += Number(p.net_minor);
      entry.refunds += Number(p.refunded_minor);
      scopedOrderMoney.set(String(p.order_id), entry);
    }
    const paidIds = [...scopedOrderMoney.keys()];
    // Attribute cancellations to when they occurred, not when the order was taken.
    // A deleted empty table is not a commercial cancellation. Neither has a tender.
    const cancelledIds = detailAvailable && !effectiveFilters.paymentMethodCode
      ? (this.db.prepare(`SELECT o.id FROM orders o
          WHERE o.lifecycle_status='CONFIRMED' AND o.operational_status='CANCELLED'
            AND o.cancelled_at >= ? AND o.cancelled_at <= ?
            AND NOT EXISTS (SELECT 1 FROM audit_log a WHERE a.entity_type='ORDER'
              AND a.entity_id=o.id AND a.action='ORDER_EMPTY_CANCELLED')`)
          .all(session.openedAt, session.closedAt ?? nowIso()) as Row[]).map(row => String(row.id))
      : undefined;
    const allRows = detailAvailable
      ? (this.db
          .prepare(
            this.orderRowsSql("o.cash_session_created_id = ? OR o.cash_session_paid_id = ? OR EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.cash_session_id = ?) ORDER BY o.created_at"),
          )
          .all(session.id, session.id, session.id) as Row[])
      : [];
    // Preserve each view's ordering, but materialize their union just once.
    const detailIds = allRows.map(row => String(row.id));
    const inDetail = new Set(detailIds);
    const missingRows = this.orderRowsByIds(
      [...paidIds, ...(cancelledIds ?? [])].filter(id => !inDetail.has(id)),
    );
    const categoryByItem = new Map<string, string>();
    const dtos = this.loadOrderDtos([...allRows, ...missingRows], categoryByItem);
    const byId = new Map(dtos.map(order => [order.id, order]));
    const allOrders = dtos.slice(0, detailIds.length);
    const paidOrders = paidIds.map(id => requireRow(byId.get(id), "El pedido no existe."));
    const paymentsByOrder = new Map<string, Row[]>();
    for (const payment of scopedPayments) {
      const id = String(payment.order_id);
      const entries = paymentsByOrder.get(id);
      if (entries) entries.push(payment);
      else paymentsByOrder.set(id, [payment]);
    }
    const matches = (o: OrderDto) => {
      if (effectiveFilters.tableId && o.tableId !== effectiveFilters.tableId)
        return false;
      if (
        effectiveFilters.waiterUserId &&
        o.waiterUserId !== effectiveFilters.waiterUserId
      )
        return false;
      if (effectiveFilters.orderType && o.type !== effectiveFilters.orderType)
        return false;
      if (
        effectiveFilters.operationalStatus &&
        o.operationalStatus !== effectiveFilters.operationalStatus
      )
        return false;
      if (
        effectiveFilters.productId &&
        !o.items.some(
          (i) =>
            i.productId === effectiveFilters.productId ||
            i.halves.some((h) => h.productId === effectiveFilters.productId),
        )
      )
        return false;
      if (
        effectiveFilters.categoryName &&
        !o.items.some((i) => {
          return (categoryByItem.get(i.id) ?? "Sin categoría") === effectiveFilters.categoryName;
        })
      )
        return false;
      if (
        effectiveFilters.paymentMethodCode &&
        !o.payments.some(
          (p) =>
            p.methodCode === effectiveFilters.paymentMethodCode &&
            (paymentsByOrder.get(o.id) ?? []).some(
              (sp) => String(sp.method_code) === p.methodCode,
            ),
        )
      )
        return false;
      return true;
    };
    const matchingOrders = paidOrders.filter(matches);
    const scopedAmount = (o: OrderDto) =>
      scopedOrderMoney.get(o.id)?.amount ?? 0;
    // A fully refunded order contributes to refunds but not to sales or ticket counts.
    const selected = matchingOrders.filter((o) => scopedAmount(o) > 0);
    const total = selected.reduce((n, o) => n + scopedAmount(o), 0);
    const refunds = matchingOrders.reduce(
      (n, o) => n + (scopedOrderMoney.get(o.id)?.refunds ?? 0),
      0,
    );
    const byTable = new Map<
      string,
      {
        tableId: Id | null;
        name: string;
        orderCount: number;
        amountMinor: number;
      }
    >();
    const byWaiter = new Map<
      string,
      {
        waiterUserId: Id | null;
        name: string;
        orderCount: number;
        amountMinor: number;
        tables: Map<
          string,
          {
            tableId: Id | null;
            name: string;
            orderCount: number;
            amountMinor: number;
          }
        >;
      }
    >();
    const byType = new Map<
      string,
      { type: OrderType; orderCount: number; amountMinor: number }
    >();
    const byPayment = new Map<
      string,
      { code: string; name: string; amountMinor: number }
    >();
    const byProduct = new Map<
      string,
      {
        productId: Id | null;
        name: string;
        quantity: number;
        amountMinor: number;
      }
    >();
    const byCategory = new Map<
      string,
      { name: string; quantity: number; amountMinor: number }
    >();
    for (const o of selected) {
      const sessionCount = Number(paymentsByOrder.get(o.id)?.[0]?.payment_session_count ?? 1);
      const quantityScale =
        sessionCount > 1 ? scopedAmount(o) / Math.max(o.totalMinor, 1) : 1;
      const tableKey = o.tableId ?? "none";
      const t = byTable.get(tableKey) ?? {
        tableId: o.tableId,
        name: o.tableNumber == null ? "Sin mesa" : `Mesa ${o.tableNumber}`,
        orderCount: 0,
        amountMinor: 0,
      };
      t.orderCount++;
      t.amountMinor += scopedAmount(o);
      byTable.set(tableKey, t);
      const waiterKey = o.waiterUserId ?? "none";
      const w = byWaiter.get(waiterKey) ?? {
        waiterUserId: o.waiterUserId,
        name: o.waiterName ?? "Sin asignar",
        orderCount: 0,
        amountMinor: 0,
        tables: new Map(),
      };
      w.orderCount++;
      w.amountMinor += scopedAmount(o);
      const waiterTableKey = o.tableId ?? "none";
      const wt = w.tables.get(waiterTableKey) ?? {
        tableId: o.tableId,
        name: o.tableNumber == null ? "Sin mesa" : `Mesa ${o.tableNumber}`,
        orderCount: 0,
        amountMinor: 0,
      };
      wt.orderCount++;
      wt.amountMinor += scopedAmount(o);
      w.tables.set(waiterTableKey, wt);
      byWaiter.set(waiterKey, w);
      const ty = byType.get(o.type) ?? {
        type: o.type,
        orderCount: 0,
        amountMinor: 0,
      };
      ty.orderCount++;
      ty.amountMinor += scopedAmount(o);
      byType.set(o.type, ty);
      for (const p of paymentsByOrder.get(o.id) ?? []) {
        const methodCode = String(p.method_code);
        const x = byPayment.get(methodCode) ?? {
          code: methodCode,
          name: String(p.method_name),
          amountMinor: 0,
        };
        x.amountMinor += Number(p.net_minor);
        byPayment.set(methodCode, x);
      }
      for (const i of o.items) {
        const name = i.productNameSnapshot;
        const x = byProduct.get(i.productId ?? name) ?? {
          productId: i.productId,
          name,
          quantity: 0,
          amountMinor: 0,
        };
        x.quantity += i.quantity * quantityScale;
        x.amountMinor += Math.round(
          (i.lineTotalMinor * scopedAmount(o)) / Math.max(o.totalMinor, 1),
        );
        byProduct.set(i.productId ?? name, x);
        const cat = categoryByItem.get(i.id) ?? "Sin categoría";
        const c = byCategory.get(cat) ?? {
          name: cat,
          quantity: 0,
          amountMinor: 0,
        };
        c.quantity += i.quantity * quantityScale;
        c.amountMinor += Math.round(
          (i.lineTotalMinor * scopedAmount(o)) / Math.max(o.totalMinor, 1),
        );
        byCategory.set(cat, c);
      }
    }
    const movements = session.movements ?? [];
    let restockAlerts: CashSessionReportDto["restockAlerts"];
    if (detailAvailable && this.getSettings().stockEnabled) {
      const soldIds = [...byProduct.values()].flatMap(product =>
        product.productId && product.quantity > 0 ? [product.productId] : [],
      );
      const products = this.db.prepare(`
        SELECT p.id, p.name, p.stock_minor AS stockMinor, p.stock_min_minor AS stockMinMinor,
          p.stock_critical_minor AS stockCriticalMinor
        FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.id IN (SELECT value FROM json_each(?)) AND p.active = 1 AND c.active = 1
          AND c.stock_control_enabled = 1 AND p.stock_minor IS NOT NULL
      `).all(JSON.stringify(soldIds)) as Parameters<typeof cashRestockAlerts>[0];
      restockAlerts = cashRestockAlerts(products);
    }
    let weeklyComparison: CashSessionReportDto["weeklyComparison"];
    if (detailAvailable && canCompareCashSession(session, filters)) {
      const dates = priorOwnerPaceDates(session.businessDate);
      const history = this.db.prepare(`
        SELECT id, business_date AS businessDate, opened_at AS openedAt, closed_at AS closedAt
        FROM cash_sessions WHERE status = 'CLOSED' AND business_date IN (SELECT value FROM json_each(?))
      `).all(JSON.stringify(dates)) as Parameters<typeof cashWeeklyComparison>[2];
      weeklyComparison = cashWeeklyComparison(session, filters, history, (id) => {
        const amounts = new Map<string, number>();
        for (const payment of this.reportOrderPayments(id)) {
          const orderId = String(payment.order_id);
          amounts.set(orderId, (amounts.get(orderId) ?? 0) + Number(payment.net_minor));
        }
        return [...amounts.values()].reduce((sum, amount) => sum + Math.max(0, amount), 0);
      });
    }
    let cancellations: CashSessionReportDto["cancellations"];
    if (cancelledIds) {
      const cancelledOrders = cancelledIds
        .map(id => requireRow(byId.get(id), "El pedido anulado no existe."))
        .filter(matches);
      cancellations = {
        count: cancelledOrders.length,
        amountMinor: cancelledOrders.reduce((sum, order) => sum + order.totalMinor, 0),
      };
    }
    return {
      session,
      restockAlerts,
      weeklyComparison,
      cancellations,
      detailAvailable,
      retentionCutoff,
      totals: {
        salesMinor: total,
        orderCount: selected.length,
        averageTicketMinor: selected.length
          ? Math.round(total / selected.length)
          : 0,
        discountsMinor: selected.reduce((n, o) => n + o.discountMinor, 0),
        depositsMinor: selected.reduce((n, o) => n + (o.depositMinor ?? 0), 0),
        refundsMinor: refunds,
      },
      byTable: detailAvailable ? [...byTable.values()] : [],
      byWaiter: detailAvailable
        ? [...byWaiter.values()].map((w) => ({
            waiterUserId: w.waiterUserId,
            name: w.name,
            orderCount: w.orderCount,
            amountMinor: w.amountMinor,
            tables: [...w.tables.values()],
          }))
        : [],
      byProduct: detailAvailable ? [...byProduct.values()] : [],
      byCategory: detailAvailable ? [...byCategory.values()] : [],
      byType: detailAvailable ? [...byType.values()] : [],
      byPaymentMethod: detailAvailable
        ? [...byPayment.values()].filter((item) => item.amountMinor !== 0)
        : [],
      orders: detailAvailable
        ? allOrders
            .filter(matches)
            .map((o) => ({ ...o, paidMinor: scopedAmount(o) }))
        : [],
      movements: detailAvailable ? movements : [],
      filters: effectiveFilters,
    };
  }
  getOwnerPace(input: OwnerPaceInput) {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*")) assertPermission(permissions, "reports.view");
    return readOwnerPace(this.db, input);
  }
  getOwnerExceptions(input: OwnerExceptionsInput) {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*")) assertPermission(permissions, "reports.view");
    return readOwnerExceptions(this.db, input);
  }
  getKitchenCircuit(input?: { cashSessionId?: Id }) {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*")) assertPermission(permissions, "reports.view");
    return this.db.transaction(() => readKitchenCircuit(this.db, input?.cashSessionId))();
  }

  recordKitchenMilestone(input: KitchenMarkInput) {
    this.db.transaction(() => {
      const permissions = this.currentUser().permissions;
      if (!permissions.includes("*")) {
        assertPermission(permissions, "reports.view");
        assertPermission(permissions, "orders.reprint");
      }
      const sessionId = String(this.requireOpenCashSessionRow().id);
      const action = kitchenAction(this.db, input, sessionId);
      if (action) this.event("PrintJob", input.jobId, action, {});
    }).immediate();
  }

  getDiningPerformance(input: DiningPerformanceInput): DiningPerformanceDto {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*")) assertPermission(permissions,"reports.view");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to) || input.from > input.to)
      throw new Error("El período de salón no es válido.");
    const rows = this.db.prepare(`WITH ranked AS (
        SELECT s.*,ROW_NUMBER() OVER(PARTITION BY s.group_id ORDER BY s.opened_at,s.id) AS group_rank
        FROM dining_services s WHERE s.business_date BETWEEN ? AND ?
      ) SELECT s.business_date,s.status,s.opened_at,s.released_at,s.created_by_order_id,s.group_id,
        COALESCE(s.guests,owner.dining_guests) AS guests,
        CASE WHEN s.group_rank<>1 OR COALESCE(s.guests,owner.dining_guests) IS NULL THEN NULL ELSE (
          SELECT SUM(MAX(0,o.subtotal_minor-o.discount_minor)) FROM (
            SELECT DISTINCT dso.order_id FROM dining_service_orders dso
            JOIN dining_services segment ON segment.id=dso.service_id
            WHERE segment.group_id=s.group_id
          ) ids JOIN orders o ON o.id=ids.order_id
          WHERE o.lifecycle_status='CONFIRMED' AND o.type='DINE_IN' AND o.operational_status<>'CANCELLED'
        ) END AS spend_minor
      FROM ranked s LEFT JOIN orders owner ON owner.id=s.created_by_order_id
      ORDER BY s.opened_at`).all(input.from,input.to) as Row[];
    const facts = rows.map((row) => ({
      businessDate: String(row.business_date),
      status: String(row.status) as "OPEN"|"COMPLETED"|"ABANDONED",
      openedAt: String(row.opened_at),
      releasedAt: row.released_at == null ? null : String(row.released_at),
      guests: row.guests == null ? null : Number(row.guests),
      spendMinor: row.spend_minor == null ? null : Number(row.spend_minor),
      groupId: String(row.group_id),
    }));
    const result = summarizeDiningPerformance(input,facts);
    const legacy = Number((this.db.prepare(`SELECT COUNT(DISTINCT o.id) AS count FROM orders o
      JOIN cash_sessions cs ON cs.id=o.cash_session_created_id
      WHERE o.type='DINE_IN' AND o.lifecycle_status='CONFIRMED' AND o.operational_status='DELIVERED'
        AND cs.business_date BETWEEN ? AND ? AND o.dining_service_id IS NULL`).get(input.from,input.to) as Row).count);
    return { ...result, legacyUnknownServices: legacy };
  }

  getDetailedReport(filters: ReportFilters): DetailedReportDto {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*"))
      assertPermission(permissions, "reports.view");
    const params = [filters.dateFrom, filters.dateTo];
    const reportPayments = this.reportOrderPayments(
      undefined,
      filters.dateFrom,
      filters.dateTo,
    );
    const methodTotals = new Map<string, Row>();
    const scopedMap = new Map<
      string,
      { orderId: string; type: string; amountMinor: number; paymentSessionCount: number }
    >();
    for (const payment of reportPayments) {
      const code = String(payment.method_code);
      const entry = methodTotals.get(code) ?? {
        code,
        name: payment.method_name,
        amount_minor: 0,
        sort_order: payment.method_sort_order,
      };
      const netMinor = Number(payment.net_minor);
      entry.amount_minor = Number(entry.amount_minor) + netMinor;
      methodTotals.set(code, entry);

      const orderId = String(payment.order_id);
      const scopedEntry = scopedMap.get(orderId) ?? {
        orderId,
        type: String(payment.type),
        amountMinor: 0,
        paymentSessionCount: 0,
      };
      scopedEntry.amountMinor += netMinor;
      scopedEntry.paymentSessionCount = Math.max(
        scopedEntry.paymentSessionCount,
        Number(payment.payment_session_count),
      );
      scopedMap.set(orderId, scopedEntry);
    }
    const byPaymentMethod = [...methodTotals.values()].sort(
      (a, b) => Number(a.sort_order) - Number(b.sort_order),
    );
    const scopedOrders = [...scopedMap.values()].filter(
      (entry) => entry.amountMinor > 0,
    );
    const orderCount = scopedOrders.length;
    const total = scopedOrders.reduce((sum, entry) => sum + entry.amountMinor, 0);
    const typeMap = new Map<string, { type: string; order_count: number; amount_minor: number }>();
    for (const entry of scopedOrders) {
      const agg = typeMap.get(entry.type) ?? {
        type: entry.type,
        order_count: 0,
        amount_minor: 0,
      };
      agg.order_count += 1;
      agg.amount_minor += entry.amountMinor;
      typeMap.set(entry.type, agg);
    }
    const byType = [...typeMap.values()].sort((a, b) =>
      a.type < b.type ? -1 : a.type > b.type ? 1 : 0,
    );

    const scopedCte = `WITH scoped AS MATERIALIZED (
      SELECT json_extract(value, '$.id') AS order_id,
        CAST(json_extract(value, '$.a') AS INTEGER) AS amount_minor,
        CAST(json_extract(value, '$.c') AS INTEGER) AS payment_session_count
      FROM json_each(?)
    )`;
    const scopedJson = scopedOrders.length
      ? JSON.stringify(
          scopedOrders.map((entry) => ({
            id: entry.orderId,
            a: entry.amountMinor,
            c: entry.paymentSessionCount,
          })),
        )
      : "";

    const byProduct = scopedOrders.length
      ? (this.db
          .prepare(
            `${scopedCte}
      SELECT name, ROUND(SUM(quantity),2) AS quantity, ROUND(SUM(amount_minor)) AS amount_minor FROM (
        SELECT oi.product_name_snapshot AS name, oi.quantity * CASE WHEN scoped.payment_session_count > 1 THEN scoped.amount_minor * 1.0 / NULLIF(o.total_minor, 0) ELSE 1 END AS quantity,
          (oi.unit_price_minor_snapshot * oi.quantity + COALESCE((SELECT SUM(m.unit_price_minor_snapshot) FROM order_item_modifiers m WHERE m.order_item_id = oi.id),0) * oi.quantity - oi.discount_minor_snapshot)
            * scoped.amount_minor / NULLIF(o.total_minor, 0) AS amount_minor
        FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN scoped ON scoped.order_id = o.id
        WHERE o.operational_status <> 'CANCELLED' AND oi.product_id IS NOT NULL
        UNION ALL
        SELECT h.product_name_snapshot AS name, oi.quantity * 0.5 * CASE WHEN scoped.payment_session_count > 1 THEN scoped.amount_minor * 1.0 / NULLIF(o.total_minor, 0) ELSE 1 END AS quantity,
          h.price_minor_snapshot * oi.quantity * 0.5 * scoped.amount_minor / NULLIF(o.total_minor, 0) AS amount_minor
        FROM order_item_halves h JOIN order_items oi ON oi.id = h.order_item_id JOIN orders o ON o.id = oi.order_id
        JOIN scoped ON scoped.order_id = o.id
        WHERE o.operational_status <> 'CANCELLED'
      ) GROUP BY name ORDER BY quantity DESC, amount_minor DESC LIMIT 50`,
          )
          .all(scopedJson) as Row[])
      : [];
    const byCategory = scopedOrders.length
      ? (this.db
          .prepare(
            `${scopedCte}
      SELECT COALESCE(oi.category_name_snapshot,'Sin categoría') AS name,
        ROUND(SUM(oi.quantity * CASE WHEN scoped.payment_session_count > 1 THEN scoped.amount_minor * 1.0 / NULLIF(o.total_minor, 0) ELSE 1 END),2) AS quantity, COALESCE(SUM((oi.unit_price_minor_snapshot * oi.quantity +
          COALESCE((SELECT SUM(m.unit_price_minor_snapshot) FROM order_item_modifiers m WHERE m.order_item_id = oi.id),0) * oi.quantity - oi.discount_minor_snapshot)
          * scoped.amount_minor / NULLIF(o.total_minor, 0)),0) AS amount_minor
      FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN scoped ON scoped.order_id = o.id
      WHERE o.operational_status <> 'CANCELLED'
      GROUP BY COALESCE(oi.category_name_snapshot,'Sin categoría') ORDER BY amount_minor DESC`,
          )
          .all(scopedJson) as Row[])
      : [];
    const byHour = scopedOrders.length
      ? (this.db
          .prepare(
            `${scopedCte}
      SELECT CAST(strftime('%H', o.created_at, 'localtime') AS INTEGER) AS hour,
        COUNT(*) AS order_count, COALESCE(SUM(scoped.amount_minor),0) AS amount_minor
      FROM orders o JOIN scoped ON scoped.order_id = o.id
      WHERE o.operational_status <> 'CANCELLED'
      GROUP BY hour ORDER BY hour`,
          )
          .all(scopedJson) as Row[])
      : [];
    const byWaiter = scopedOrders.length
      ? (this.db
          .prepare(
            `${scopedCte}
      SELECT COALESCE(u.full_name,'Sin asignar') AS name, COUNT(*) AS order_count,
        COALESCE(SUM(scoped.amount_minor),0) AS amount_minor
      FROM orders o JOIN scoped ON scoped.order_id = o.id
      LEFT JOIN users u ON u.id = o.waiter_user_id
      WHERE o.operational_status <> 'CANCELLED'
      GROUP BY COALESCE(u.full_name,'Sin asignar') ORDER BY amount_minor DESC`,
          )
          .all(scopedJson) as Row[])
      : [];
    const cashSessions = this.db
      .prepare(
        `SELECT COALESCE(SUM(opening_amount_minor),0) AS opening_minor,
      COALESCE(SUM(difference_minor),0) AS differences_minor FROM cash_sessions WHERE business_date BETWEEN ? AND ?`,
      )
      .get(...params) as Row;
    const cashSessionsByTurn = this.db
      .prepare(
        `SELECT cs.id, cs.number, cs.business_date, cs.opened_at, cs.closed_at, cs.status,
          COALESCE(cs.expected_amount_minor, cs.opening_amount_minor + COALESCE(SUM(
            CASE WHEN cm.affects_cash = 0 THEN 0
              WHEN cm.type IN ('SALE', 'INCOME', 'ADJUSTMENT') THEN cm.amount_minor
              WHEN cm.type IN ('EXPENSE', 'WITHDRAWAL', 'REFUND', 'SALE_VOID') THEN -cm.amount_minor
              ELSE 0 END
          ), 0)) AS expected_amount_minor,
          cs.counted_amount_minor, cs.difference_minor
        FROM cash_sessions cs
        LEFT JOIN cash_movements cm ON cm.cash_session_id = cs.id
        WHERE cs.business_date BETWEEN ? AND ?
        GROUP BY cs.id
        ORDER BY cs.opened_at DESC`,
      )
      .all(...params) as Row[];
    const movements = this.db
      .prepare(
        `SELECT
      COALESCE(SUM(CASE WHEN cm.type='INCOME' AND cm.affects_cash=1 THEN cm.amount_minor ELSE 0 END),0) AS income_minor,
      COALESCE(SUM(CASE WHEN cm.type='EXPENSE' AND cm.affects_cash=1 THEN cm.amount_minor ELSE 0 END),0) AS expense_minor,
      COALESCE(SUM(CASE WHEN cm.type='WITHDRAWAL' AND cm.affects_cash=1 THEN cm.amount_minor ELSE 0 END),0) AS withdrawal_minor,
      COALESCE(SUM(CASE WHEN cm.type='REFUND' AND cm.affects_cash=1 THEN cm.amount_minor ELSE 0 END),0) AS refund_minor
      FROM cash_movements cm JOIN cash_sessions cs ON cs.id = cm.cash_session_id WHERE cs.business_date BETWEEN ? AND ?`,
      )
      .get(...params) as Row;
    const delivery = this.db
      .prepare(
        `SELECT COUNT(*) AS order_count, COALESCE(SUM(o.delivery_fee_minor),0) AS fees_minor,
      COALESCE(SUM(CASE WHEN dl.status='PENDING' AND dl.direction='DRIVER_OWES_BUSINESS' THEN dl.amount_due_minor ELSE 0 END),0) AS pending_driver_owes_minor,
      COALESCE(SUM(CASE WHEN dl.status='PENDING' AND dl.direction='BUSINESS_OWES_DRIVER' THEN dl.amount_due_minor ELSE 0 END),0) AS pending_business_owes_minor
      FROM orders o JOIN cash_sessions cs ON cs.id = COALESCE(o.cash_session_paid_id,o.cash_session_created_id)
      LEFT JOIN delivery_ledger dl ON dl.order_id = o.id WHERE cs.business_date BETWEEN ? AND ? AND o.type='DELIVERY' AND o.operational_status <> 'CANCELLED' AND o.payment_status = 'PAID'`,
      )
      .get(...params) as Row;
    return {
      filters,
      salesTotalMinor: total,
      orderCount,
      averageTicketMinor: orderCount ? Math.round(total / orderCount) : 0,
      byType: byType.map((row) => ({
        type: String(row.type) as OrderDto["type"],
        amountMinor: Number(row.amount_minor),
        orderCount: Number(row.order_count),
      })),
      byPaymentMethod: byPaymentMethod.map((row) => ({
        code: String(row.code),
        name: String(row.name),
        amountMinor: Number(row.amount_minor),
      })),
      byProduct: byProduct.map((row) => ({
        name: String(row.name),
        quantity: Number(row.quantity),
        amountMinor: Number(row.amount_minor),
      })),
      byCategory: byCategory.map((row) => ({
        name: String(row.name),
        quantity: Number(row.quantity),
        amountMinor: Number(row.amount_minor),
      })),
      byHour: byHour.map((row) => ({
        hour: Number(row.hour),
        orderCount: Number(row.order_count),
        amountMinor: Number(row.amount_minor),
      })),
      byWaiter: byWaiter.map((row) => ({
        name: String(row.name),
        orderCount: Number(row.order_count),
        amountMinor: Number(row.amount_minor),
      })),
      cash: {
        openingMinor: Number(cashSessions.opening_minor),
        incomeMinor: Number(movements.income_minor),
        expenseMinor: Number(movements.expense_minor),
        withdrawalMinor: Number(movements.withdrawal_minor),
        refundMinor: Number(movements.refund_minor),
        differencesMinor: Number(cashSessions.differences_minor),
        sessions: cashSessionsByTurn.map((session) => ({
          id: String(session.id),
          number: Number(session.number),
          businessDate: String(session.business_date),
          openedAt: String(session.opened_at),
          closedAt:
            session.closed_at == null ? null : String(session.closed_at),
          status: String(session.status) as CashSessionDto["status"],
          expectedAmountMinor: Number(session.expected_amount_minor),
          countedAmountMinor:
            session.counted_amount_minor == null
              ? null
              : Number(session.counted_amount_minor),
          differenceMinor:
            session.difference_minor == null
              ? null
              : Number(session.difference_minor),
        })),
      },
      delivery: {
        orderCount: Number(delivery.order_count),
        feesMinor: Number(delivery.fees_minor),
        pendingDriverOwesMinor: Number(delivery.pending_driver_owes_minor),
        pendingBusinessOwesMinor: Number(delivery.pending_business_owes_minor),
      },
    };
  }

  getShiftAudit(input: ShiftAuditInput): ShiftAuditDto {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*") && !permissions.includes("reports.view") && !permissions.includes("audit.view"))
      assertPermission(permissions, "reports.view");
    return this.db.transaction(() => readShiftAudit(this.db, input, {
      session: row => this.cashSessionAsOfClose(row),
      order: id => this.getOrder(id),
    }))();
  }

  getShiftOrderAudit(input: ShiftOrderAuditInput): ShiftOrderAuditDto {
    const permissions = this.currentUser().permissions;
    if (!permissions.includes("*") && !permissions.includes("reports.view") && !permissions.includes("audit.view"))
      assertPermission(permissions, "reports.view");
    return this.db.transaction(() => readShiftOrderAudit(this.db, input, {
      session: row => this.cashSessionAsOfClose(row),
      order: id => this.getOrder(id),
    }))();
  }

  getDeliveryShipments(input?: import("@gastronomy/contracts").DeliveryShipmentsInput) {
    return this.db.transaction(() => getDeliveryShipments(this.db, input, this.getSettings().deliveryFeeBelongsToDriver ?? true))();
  }

  getAuditLog(input: AuditLogInput): AuditEntryDto[] {
    const auditedActions = [...SENSITIVE_AUDIT_ACTIONS];
    const where: string[] = [
      `a.action IN (${auditedActions.map(() => "?").join(", ")})`,
    ];
    const params: unknown[] = [...auditedActions];
    if (input.dateFrom) {
      where.push("a.business_date >= ?");
      params.push(input.dateFrom);
    }
    if (input.dateTo) {
      where.push("a.business_date <= ?");
      params.push(input.dateTo);
    }
    if (input.action?.trim()) {
      where.push("a.action = ?");
      params.push(input.action.trim());
    }
    const search = input.search?.trim();
    if (search) {
      where.push(`(
        audit_contains(COALESCE(operator.full_name, ''), ?) = 1 OR
        audit_contains(COALESCE(authorizer.full_name, ''), ?) = 1 OR
        audit_contains(a.action, ?) = 1 OR
        audit_contains(a.entity_type, ?) = 1 OR
        audit_contains(a.entity_id, ?) = 1 OR
        audit_contains(COALESCE(a.reason, ''), ?) = 1
      )`);
      params.push(search, search, search, search, search, search);
    }
    const limit = Math.min(Math.max(Math.floor(input.limit ?? 200), 1), 1000);
    const offset = Math.max(0, Math.floor(input.offset ?? 0));
    params.push(limit, offset);
    const orderSql = tableOrderBy(input.sort, {
      timestamp: "a.timestamp",
      event: "table_sort_key('audit', a.action)",
      operator: "table_sort_key('text', operator.full_name)",
    }, "a.timestamp DESC, a.id DESC");
    const rows = this.db
      .prepare(
        `SELECT a.*, operator.full_name AS operator_name, authorizer.full_name AS authorizer_name
      FROM audit_log a LEFT JOIN users operator ON operator.id = a.operator_user_id
      LEFT JOIN users authorizer ON authorizer.id = a.authorizer_user_id
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY ${orderSql} LIMIT ? OFFSET ?`,
      )
      .all(...params) as Row[];
    return rows.map((row) => ({
      id: String(row.id),
      timestamp: String(row.timestamp),
      businessDate:
        row.business_date == null ? null : String(row.business_date),
      operatorName:
        row.operator_name == null ? null : String(row.operator_name),
      authorizerName:
        row.authorizer_name == null ? null : String(row.authorizer_name),
      permissionUsed:
        row.permission_used == null ? null : String(row.permission_used),
      entityType: String(row.entity_type),
      entityId: String(row.entity_id),
      action: String(row.action),
      reason: row.reason == null ? null : String(row.reason),
      beforeJson: row.before_json == null ? null : String(row.before_json),
      afterJson: row.after_json == null ? null : String(row.after_json),
    }));
  }

  // Separate from settings.app: do not broadcast the issuer's tax data to
  // every terminal, mobile client or SettingsUpdated event.
  private fiscalProfile(): FiscalProfile | null {
    const value = this.db.prepare("SELECT value_json FROM settings WHERE key='fiscal_preview'").pluck().get();
    if (typeof value !== "string") return null;
    try {
      return normalizeFiscalProfile(JSON.parse(value));
    } catch {
      // Invalid optional configuration must never block opening the POS.
      return null;
    }
  }

  getFiscalProfile() {
    assertPermission(this.currentUser().permissions, "settings.manage");
    return this.fiscalProfile();
  }

  saveFiscalProfile(input: FiscalProfile) {
    assertPermission(this.currentUser().permissions, "settings.manage");
    const profile = normalizeFiscalProfile(input);
    return this.db.transaction(() => {
      const before = this.fiscalProfile();
      this.db.prepare(`INSERT INTO settings(key,value_json,updated_at) VALUES ('fiscal_preview',?,?)
        ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`)
        .run(json(profile), nowIso());
      const summary = (p: FiscalProfile | null) => p && ({
        enabled: p.enabled, issuerTaxCondition: p.issuerTaxCondition, pointOfSaleNumber: p.pointOfSaleNumber,
      });
      this.audit({
        entityType: "SETTINGS", entityId: "fiscal_preview", action: "SETTINGS_UPDATED",
        permission: "settings.manage", before: summary(before), after: summary(profile),
      });
      return profile;
    }).immediate();
  }

  getFiscalVatRules() {
    assertPermission(this.currentUser().permissions, "settings.manage");
    return vatRules(this.db);
  }

  saveFiscalVatRules(changes: FiscalVatChange[]) {
    assertPermission(this.currentUser().permissions, "settings.manage");
    return this.db.transaction(() => {
      const applied = applyVatChanges(this.db, changes);
      if (applied.length) this.audit({
        entityType: "SETTINGS", entityId: "fiscal_vat_rules", action: "SETTINGS_UPDATED",
        permission: "settings.manage", after: { changes: applied },
      });
      return vatRules(this.db);
    }).immediate();
  }

  private prepareFiscalReview(input: FiscalReviewInput) {
    assertPermission(this.currentUser().permissions, "payments.collect");
    if (typeof input?.orderId !== "string" || !input.orderId) throw Error("Elegí un pedido.");
    const profile = this.fiscalProfile();
    if (!profile?.enabled) throw Error("La preparación fiscal está desactivada.");
    const order = this.getOrder(input.orderId);
    const snapshots = readVatSnapshots(this.db, input.orderId);
    const priorDeposit = findPriorDeposit(this.db, profile, order, input, snapshots);
    const review = reviewFiscalOrder(profile, order, input, snapshots, priorDeposit);
    return { profile, order, priorDeposit, snapshots, review: bindFiscalPreview(profile, order, input, review, this.currentUser().id) };
  }

  reviewFiscalOrder(input: FiscalReviewInput) {
    return this.db.transaction(() => this.prepareFiscalReview(input).review).deferred();
  }

  fiscalSimulation(request: FiscalSimulationRequest) {
    const user = this.currentUser();
    assertPermission(user.permissions, "fiscal.history");
    assertPermission(user.permissions, "fiscal.simulate");
    return simulateFiscal(this.db, user.id, request, input => this.prepareFiscalReview(input), id=>this.getOrder(id));
  }

  fiscalHistory(input: FiscalHistoryInput) {
    assertPermission(this.currentUser().permissions, "fiscal.history");
    return fiscalHistory(this.db, input);
  }

  fiscalCredit(input: FiscalCreditInput) {
    const user = this.currentUser();
    assertPermission(user.permissions, "fiscal.history");
    assertPermission(user.permissions, "fiscal.credit");
    return fiscalCredit(this.db, user.id, input);
  }

  beginFiscalCopy(id: string) {
    const user = this.currentUser();
    assertPermission(user.permissions, "fiscal.history");
    assertPermission(user.permissions, "fiscal.reprint");
    return beginFiscalCopy(this.db, user.id, id);
  }

  finishFiscalCopy(id: string, status: "PRINTED" | "CANCELED" | "FAILED") {
    finishFiscalCopy(this.db, id, status);
  }

  saveSettings(settings: AppSettingsDto): AppSettingsDto {
    assertAppSettings(settings);
    const run = this.db.transaction(() => {
      const before = this.getSettings();
      this.db
        .prepare(
          "UPDATE settings SET value_json = ?, updated_at = ? WHERE key = 'app'",
        )
        .run(json(settings), nowIso());
      this.audit({
        entityType: "SETTINGS",
        entityId: "app",
        action: "SETTINGS_UPDATED",
        permission: "settings.manage",
        before,
        after: settings,
      });
      this.event("Settings", "app", "SettingsUpdated", settings);
      return this.getSettings();
    });
    return run();
  }

  getDashboard(businessDate?: BusinessDate): DashboardSummaryDto {
    if (this.operator && !this.currentUser().permissions.includes("reports.view")) {
      return { orderCount: 0, openOrderCount: 0, salesTotalMinor: 0, averageTicketMinor: 0,
        byType: { DINE_IN: 0, TAKEAWAY: 0, DELIVERY: 0 }, byPaymentMethod: [] };
    }
    const selectedDate =
      businessDate ??
      String(
        (
          this.db
            .prepare(
              "SELECT business_date FROM cash_sessions ORDER BY opened_at DESC LIMIT 1",
            )
            .get() as Row | undefined
        )?.business_date ?? businessDateFromOpening(nowIso()),
      );
    const reportRows = this.reportOrderPayments(
      undefined,
      selectedDate,
      selectedDate,
    );
    const orderMoney = new Map<string, { row: Row; amount: number }>();
    for (const payment of reportRows) {
      const entry = orderMoney.get(String(payment.order_id)) ?? {
        row: payment,
        amount: 0,
      };
      entry.amount += Number(payment.net_minor);
      orderMoney.set(String(payment.order_id), entry);
    }
    const orders = [...orderMoney.values()].filter((o) => o.amount > 0);
    const total = orders.reduce((sum, order) => sum + order.amount, 0);
    const byType = {
      DINE_IN: 0,
      TAKEAWAY: 0,
      DELIVERY: 0,
    } as DashboardSummaryDto["byType"];
    for (const order of orders)
      byType[String(order.row.type) as keyof typeof byType] += order.amount;
    const methodMoney = new Map<string, Row>();
    for (const payment of reportRows) {
      const key = String(payment.method_code);
      const entry = methodMoney.get(key) ?? {
        code: key,
        name: payment.method_name,
        amount_minor: 0,
      };
      entry.amount_minor =
        Number(entry.amount_minor) + Number(payment.net_minor);
      methodMoney.set(key, entry);
    }
    const payments = [...methodMoney.values()];
    const activeMethods = this.db
      .prepare(
        "SELECT code, name FROM payment_methods WHERE active = 1 ORDER BY sort_order",
      )
      .all() as Row[];
    for (const method of activeMethods)
      if (!methodMoney.has(String(method.code)))
        payments.push({
          code: method.code,
          name: method.name,
          amount_minor: 0,
        });
    return {
      orderCount: orders.length,
      openOrderCount: orders.filter(
        (order) =>
          !["DELIVERED", "CANCELLED"].includes(
            String(order.row.operational_status),
          ),
      ).length,
      salesTotalMinor: total,
      averageTicketMinor: orders.length ? Math.round(total / orders.length) : 0,
      byType,
      byPaymentMethod: payments.map((payment) => ({
        code: String(payment.code),
        name: String(payment.name),
        amountMinor: Number(payment.amount_minor),
      })),
    };
  }
}
