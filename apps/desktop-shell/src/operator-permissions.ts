import type { DesktopApi } from "@gastronomy/contracts";
import type { Permission } from "@gastronomy/domain";

// Admission to a desktop operation is separate from the specific approval
// required inside it (e.g. a cashier can request a manager's refund).
const groups: [Permission, (keyof DesktopApi)[]][] = [
  ["users.manage", ["createUser", "updateUser", "deleteUser"]],
  ["fiscal.history", ["fiscalHistory"]],
  ["fiscal.simulate", ["fiscalSimulation"]],
  ["fiscal.credit", ["fiscalCredit"]],
  ["fiscal.reprint", ["reprintFiscal"]],
  ["settings.manage", [
    "qrPanel", "configureQr", "importQrReleases",
    "getFiscalProfile", "saveFiscalProfile", "arcaHomologation",
    "getFiscalVatRules", "saveFiscalVatRules",
    "saveSettings", "getAuditLog", "createBackup", "inspectBackup", "restoreBackup", "configureAutomaticBackups",
    "chooseBackupDirectory", "getAutomaticBackups", "runAutomaticBackup", "testPrinter", "listPrinters", "getShiftDiagnostics",
    "issueWaiterQr", "revokeWaiterDevice", "getWaiterDeskStatus", "checkAppUpdate",
    "registerWebSite", "updateWebSiteBranding", "createWebSitePreview", "shareWebSite", "retryWebSync",
  ]],
  ["tables.manage", ["configureTables", "createTableSector", "updateTableSector", "deleteTableSector",
    "createFloorPlanShape", "updateFloorPlanShape", "deleteFloorPlanShape", "updateTable", "deleteTable"]],
  ["prices.bulk_update", ["createCategory", "updateCategory", "deleteCategory", "createProduct",
    "updateProduct", "importProducts", "deleteProduct", "createModifier", "bulkUpdateProducts",
    "createCombo", "configureProductCombo", "getPriceBooks", "savePriceBook", "assignPriceBooks", "setWebPublication"]],
  ["stock.adjust", ["adjustStock"]],
  ["purchases.manage", ["listPurchases", "createPurchase", "cancelPurchase", "correctPurchaseMetadata",
    "correctPurchaseItemProduct", "correctPurchaseItemQuantity", "correctPurchaseItemCost"]],
  ["customers.manage", ["updateCustomer", "mergeCustomers", "setCustomerActive", "adjustCustomerAccount"]],
  ["payments.collect", ["payOrder", "reviewFiscalOrder", "refundPayment", "reopenOrder", "settleCustomerAccount",
    "activeQr", "startQr", "checkQr", "cancelQr",
    "createDriver", "settleDelivery", "reverseDeliverySettlement", "getDeliveryHistory", "getDeliveryShipments",
    "listDelayedWaiterBatches", "confirmDelayedWaiterBatch", "rejectDelayedWaiterBatch"]],
  ["cash.open", ["openCashSession"]],
  ["cash.close", ["closeCashSession", "registerCashMovement", "reverseCashMovement"]],
  ["reports.view", ["listCashSessionHistory", "listCashSessionHistoryPage", "getCashSessionReport",
    "getShiftAudit", "getShiftOrderAudit", "getOwnerExceptions", "getOwnerPace", "getDashboard",
    "getDiningPerformance", "getDetailedReport", "getCashReportPaper", "printCashSessionReport", "getKitchenCircuit"]],
  ["reports.export", ["exportSalesCsv"]],
  ["finance.view", ["getFinanceBooks", "getFinanceReport", "getFinanceProductCosts", "listIngredients", "getProductCostConfiguration"]],
  ["finance.manage", ["postFinanceEntry", "saveIngredient", "setProductCostConfiguration", "setFinanceProductCost",
    "createFinanceExpense", "payFinanceExpense", "correctFinanceExpense", "cancelFinanceExpense",
    "unmarkFinanceExpensePayment", "correctFinanceExpenseCashPayment", "correctFinanceExpenseClosedCashPayment",
    "correctFinanceMonthlyExpense", "cancelFinanceMonthlyExpense", "receiveFinanceExpenseReturn",
    "createFinanceRecurring", "stopFinanceRecurring"]],
  ["orders.create", ["createOrder", "repeatOrder", "confirmWebOrder"]],
  ["orders.edit", ["addOrderItem", "addComboItem", "addHalfAndHalfItem", "updateOrderItemNotes",
    "updateOrderItemQuantity", "updateOrderItemPrice", "removeOrderItem", "addOrderItemModifier",
    "removeOrderItemModifier", "updateDraftOrder", "updateOrderIntake", "confirmOrder", "discardDraftOrder", "updateOrderStatus",
    "assignDeliveryDriver", "markOrderServed", "setDiningGuests", "applyOrderDiscount", "applyOrderDeposit",
    "completeOrder", "cancelOrder", "changeOrderTable", "saveWebOrderDraft", "rejectWebOrder"]],
  ["orders.reprint", ["printOrder", "retryPrint", "confirmPrintReceived", "recordKitchenMilestone"]],
];

const rules = new Map<string, Permission>();
for (const [permission, methods] of groups)
  for (const method of methods) rules.set(method, permission);

export function operatorPermission(method: string) {
  return rules.get(method);
}
