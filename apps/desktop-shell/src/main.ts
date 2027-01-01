import { join, resolve } from "node:path";
import { operatorPermission } from "./operator-permissions";
import { createArcaTest } from "./arca-homologation";
import { app, autoUpdater as nativeUpdater, BrowserWindow, clipboard, dialog, ipcMain, safeStorage, session, shell } from "electron";
import { writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { GastronomyApplication } from "@gastronomy/application";
import { GASTRONOMY_PORTAL_URL, GASTRONOMY_RECOVER_URL, GASTRONOMY_REGISTER_URL, GASTRONOMY_SUBSCRIBE_URL, getPrinterPaperPreset } from "@gastronomy/contracts";
import type {
  AppSettingsDto,
  CashSessionReportFilters,
  CashSessionReportPrintSections,
  DesktopApi,
  OrderDto,
  PrinterPaperWidth,
  ReceiptTemplateDto,
  WebCommerceApi,
} from "@gastronomy/contracts";
import type { WaiterDeskApi, WebSiteBrandingEdit, WebSitePreviewDraft } from "@gastronomy/contracts";
import { createWaiterRelay, waiterRelayConfig, WaiterRequestError } from "./waiter-relay";
import { handleWaiterRequest } from "./waiter-rpc";
import { createWebCommerceSync } from "./web-commerce-sync";
import { kitchenChangesTicketHtml } from "./kitchen-changes-ticket";
import { parseWebStorePolicy } from "@gastronomy/web-orders";
import { formatMoney, isDirectKitchenPrinterConfigured, kitchenTicketFormat } from "@gastronomy/domain";
import { SqliteGastronomyRepository } from "@gastronomy/database";
import { printHtml } from "./printer";
import { individualReceipt, tableBalanceRows } from "./table-payment-ticket";
import { fiscalCopyHtml } from "./fiscal-copy";
import { paperInventory } from "./printer-inventory";
import { diagnosePrinter, printerProblem } from "./printer-routing";
import { readShiftDiagnostics } from "./shift-diagnostics";
import { MercadoPagoQr } from "./mercado-pago-qr";
import { isQrLab, testLab } from "./qr-test-pos";
import { createPrintDiagnostics, type PrintDiagnostics } from "./print-diagnostics";
import { cashSessionReportHtml } from "./cash-session-ticket";
import { scheduledOrderBadge } from "./scheduled-order-ticket.cjs";
import { createValidatedBackup } from "./safe-backup.cjs";
import { AutomaticBackups } from "./automatic-backups";
import { comboComponentsHtml } from "./combo-ticket";
import { restoreValidatedCopy, withStagedCopy } from "./safe-restore.cjs";
import { isBackgroundTest } from "./e2e-background.cjs";
import { DesktopLicensing } from "./licensing";
import { canFinishExpiredShift } from "./expired-shift";
import { localPilotLicenseOptions } from "./local-pilot-config";
import { WebSiteProvisioning } from "./web-site-provisioning";
import { WaiterProvisioning } from "./waiter-provisioning";
import QRCode from "qrcode";
import { shareWebSite as performWebSiteShare, type WebSiteShareAction } from "./web-site-sharing";
import { licenseAllowsMethod } from "@gastronomy/licensing";
import { POS_AI_INTENTS } from "@gastronomy/licensing";
import { UpdateInstallGate } from "./update-install-gate";
import { createUpdateRuntime } from "./update-runtime";
import { createUpdateInstallRequest } from "./update-install-request";
import { WindowsUpdateRecovery } from "./windows-update-recovery";
import type { DesktopUpdater } from "./app-updater";

let mainWindow: BrowserWindow | null = null;
// The packaged PNG is a native resource, not a renderer URL or an asar entry.
const appIconPath = app.isPackaged
  ? join(process.resourcesPath, "icons", "app-icon.png")
  : resolve(__dirname, "../build/icons/app-icon.png");
let repository: SqliteGastronomyRepository | null = null;
let application: GastronomyApplication | null = null;
let databasePath = "";
let backgroundE2e = false;
const LICENSE_POLL_BASE_MS = 60_000;
const LICENSE_POLL_ACTIVE_MS = 15 * 60_000;
const LICENSE_POLL_MAX_BACKOFF_MS = 15 * 60_000;
const LICENSE_POLL_JITTER_MS = 5_000;
let licensing: DesktopLicensing | null = null;
let licensingTimer: ReturnType<typeof setInterval> | null = null;
let licensingPollInFlight = false;
let lastLicensePollAt = 0;
let nextLicensePollAt = 0;
let licenseOfflineFailures = 0;
const operationGate = new UpdateInstallGate();
let automaticBackups: AutomaticBackups;
let dailyBackupTimer: ReturnType<typeof setInterval> | undefined;
let pendingBackups = 0;
let quitAfterBackup = false;

async function runBackup(trigger: "daily" | "close" | "manual", sessionId?: string) {
  const release = operationGate.enterOperation();
  pendingBackups++;
  try {
    const result = await automaticBackups.run(trigger, sessionId);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("gastronomy:automaticBackupProblem", !!result.lastError);
    return result;
  } catch (error) {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("gastronomy:automaticBackupProblem", true);
    throw error;
  } finally {
    release();
    if (--pendingBackups === 0 && quitAfterBackup) setImmediate(() => app.quit());
  }
}

// The cash transaction has already committed. Never ask the operator to retry it
// because a drive was disconnected. The coordinator records the failure in Settings.
async function scheduleBackup(trigger: "daily" | "close", sessionId?: string) {
  try {
    if (quitAfterBackup || !licensing?.hasBusinessSession() || !repository || repository.isInitialAdminPinSetupRequired()) return;
    if (trigger === "daily" && repository.canOfferFirstRunRestore()) return;
    await runBackup(trigger, sessionId);
  } catch {
    console.warn("No se pudo iniciar o registrar la copia automática.");
  }
}
const electronSafeStorage = { isAvailable: () => safeStorage.isEncryptionAvailable(), encryptString: (value: string) => safeStorage.encryptString(value), decryptString: (value: Buffer) => safeStorage.decryptString(value) };
function createDesktopLicensing(options: Omit<ConstructorParameters<typeof DesktopLicensing>[0], "safeStorage">) {
  return new DesktopLicensing({ ...options, safeStorage: electronSafeStorage });
}
let webInstallationId: string | undefined;
let hostedPilotMode = false;
const webCommerceEnv: NodeJS.ProcessEnv = { ...process.env };
// Keep waiter-only credentials out of the catalog/order synchronization client.
const waiterOrigin = process.env.GASTRONOMY_WAITER_PROVISION_URL ?? process.env.GASTRONOMY_WEB_PROVISION_URL ?? "https://pedidos.deltanubeweb.com";
const hasManualConnector = Boolean(process.env.GASTRONOMY_WEB_ORDERS_TOKEN || process.env.GASTRONOMY_WEB_ORDERS_URL || process.env.GASTRONOMY_WEB_ORDERS_STORE_ID);
let waiterProvisioning: WaiterProvisioning | null = null;
function currentWaiterConfig() {
  if (!licensing?.hasBusinessSession()) return null;
  const automatic = !hasManualConnector && waiterProvisioning?.credential();
  if (automatic) return waiterRelayConfig({
    GASTRONOMY_WEB_ORDERS_URL: waiterOrigin,
    GASTRONOMY_WAITER_PUBLIC_URL: process.env.GASTRONOMY_WAITER_PUBLIC_URL,
    GASTRONOMY_WEB_ORDERS_STORE_ID: automatic.storeId,
    GASTRONOMY_WEB_ORDERS_TOKEN: automatic.waiterToken,
  }, webInstallationId);
  return waiterRelayConfig(webCommerceEnv, webInstallationId);
}
const webCommerce = createWebCommerceSync({
  getRepository: () => services().localRepository,
  getInstallationId: () => webInstallationId,
  env: webCommerceEnv,
  isEnabled: () => !hostedPilotMode && licensing?.hasBusinessSession() === true,
  stateFilePath: join(app.getPath("userData"), "web-commerce-sync-state.json"),
});
// One provider client and one in-flight intent lock for both terminals.
let qr: MercadoPagoQr;
const waiterRelay = createWaiterRelay({
  config: currentWaiterConfig,
  cashSessionId: () => repository?.getWaiterCashSessionId(),
  process: async (request) => {
    const release = operationGate.enterOperation();
    try {
      if (repository?.isInitialAdminPinSetupRequired()) throw new WaiterRequestError("pos_unavailable", "Configurá el PIN inicial del administrador antes de operar.");
      if (!licensing?.hasBusinessSession() || !(await licensing.getStatus()).canOperate) throw new WaiterRequestError("pos_unavailable","La caja no está operativa.");
      const result = await handleWaiterRequest(services().localRepository, request,
        (jobId, kind) => dispatchWaiterPrint(jobId, request.method === "cashier.command" ? "Modo Cajero" : "Modo Mozo", kind), qr);
      if (request.method === "cashier.qr" && result && "state" in result &&
          (request.params.action !== "CHECK" || result.state === "PAID"))
        notifyWaiterChange();
      if (request.method === "waiter.tablePayment" && result && "created" in result && result.created)
        notifyWaiterChange(request.params.action === "REQUEST_VOID"
          ? "Un mozo pidió anular un cobro. Revisá el historial de cobros de la mesa en Salón." : undefined);
      if (request.method === "cashier.command" && result && typeof result === "object" && "created" in result && result.created)
        notifyWaiterChange();
      if (request.method === "waiter.revoke") notifyWaiterChange();
      if (request.method === "waiter.submitBatch" && result && typeof result === "object" && "status" in result) {
        if (result.status === "PENDING_REVIEW")
          mainWindow?.webContents.send("gastronomy:waiterOrderChanged", "Hay un pedido de mozo para revisar en Salón → Mozos. Todavía no se envió a cocina.");
        else if (result.status === "RECORDED" && "created" in result && result.created)
          notifyWaiterChange();
      }
      return result;
    } finally { release(); }
  },
});
let waiterTimer: ReturnType<typeof setInterval> | undefined;
let webSyncTimer: ReturnType<typeof setInterval> | undefined;
let webSiteTimer: ReturnType<typeof setInterval> | undefined;
let webSite: WebSiteProvisioning | null = null;

// Scheduled work uses the same admission gate and license as an IPC write.
// An unconfigured installation does not start network or database work.
async function pollWebCommerce() {
  if (!webCommerce.getStoreId() || !repository || !licensing?.hasBusinessSession() || repository.isInitialAdminPinSetupRequired()) return;
  let release: (() => void) | undefined;
  try {
    release = operationGate.enterOperation();
    if ((await licensing.getStatus()).canOperate && repository)
      await webCommerce.run();
  } catch { /* restore/install/quit may temporarily close the gate */ }
  finally { release?.(); }
}
let updater: DesktopUpdater | null = null;
let updateRecovery: WindowsUpdateRecovery | undefined;
let updateTimer: ReturnType<typeof setInterval> | null = null;
let updateStartupTimer: ReturnType<typeof setTimeout> | null = null;
let updateQuitRequested = false;
let printDiagnostics: PrintDiagnostics | undefined;
const posAiPinFailures = new Map<string, { count: number; blockedUntil: number }>();
function printTiming() {
  printDiagnostics ??= createPrintDiagnostics(join(app.getPath("userData"), "diagnostics"));
  return printDiagnostics.start();
}
nativeUpdater.on("before-quit-for-update", () => { updateQuitRequested = true; });
async function pollLicensing() {
  if (!licensing || licensingPollInFlight) return;
  const now = Date.now();
  if (lastLicensePollAt !== 0 && now < nextLicensePollAt) {
    const webPending =
      licenseOfflineFailures === 0 &&
      (webSite?.status().state === "PENDING" ||
        Boolean(webSite?.hasPendingSignup()));
    if (!webPending) return;
  }
  let release: (() => void) | undefined;
  try { release = operationGate.enterOperation(); } catch { return; }
  licensingPollInFlight = true;
  let offline = false;
  let status: Awaited<ReturnType<DesktopLicensing["refresh"]>> | undefined;
  try {
    status = await licensing.refresh();
    offline = status.verificationFailed === true;
  } catch {
    offline = true;
    /* retain the last locally verified lease */
  } finally {
    lastLicensePollAt = Date.now();
    if (offline) {
      licenseOfflineFailures += 1;
      const backoffMs = Math.min(
        LICENSE_POLL_BASE_MS * 2 ** (licenseOfflineFailures - 1),
        LICENSE_POLL_MAX_BACKOFF_MS,
      );
      nextLicensePollAt = lastLicensePollAt + backoffMs - LICENSE_POLL_JITTER_MS;
    } else {
      licenseOfflineFailures = 0;
      const webPending =
        webSite?.status().state === "PENDING" ||
        Boolean(webSite?.hasPendingSignup());
      const canSpaceOut =
        status?.state === "ACTIVE" &&
        !status.verificationOverdue &&
        status.enrollment?.status !== "PENDING" &&
        !webPending;
      nextLicensePollAt =
        lastLicensePollAt +
        (canSpaceOut ? LICENSE_POLL_ACTIVE_MS : LICENSE_POLL_BASE_MS) -
        LICENSE_POLL_JITTER_MS;
    }
    licensingPollInFlight = false;
    release();
  }
}
async function pollWebSiteProvisioning() {
  if (!licensing?.hasBusinessSession() || !webSite || repository?.isInitialAdminPinSetupRequired()) return;
  let release: (() => void) | undefined;
  try { release = operationGate.enterOperation(); await licensing.retryWebSiteProvisioning(); }
  catch { /* installer/restore admission or offline provisioning is retried later */ }
  finally { release?.(); }
}

// Let local acceptance profiles exercise a blank catalog without changing release defaults.
function shouldSeedStarterCatalog() {
  return !app.isPackaged && process.env.GASTRONOMY_DEV_EMPTY_CATALOG !== "1";
}

function services() {
  if (!application || !repository)
    throw new Error("La aplicación no está inicializada.");
  return { appService: application, localRepository: repository };
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function orderFontSizePx(width: PrinterPaperWidth) {
  return width === "58mm" ? 11.5 : width === "80mm" ? 12.8 : 14;
}

// Keep the test product at the exact size used for this paper on a real ticket.
function ticketProductStyles(width: PrinterPaperWidth, kitchenTemplate?: ReceiptTemplateDto) {
  const kitchen = kitchenTemplate && kitchenTicketFormat(kitchenTemplate);
  const scale = kitchen?.productScale ?? 1;
  const productSize = `calc((${orderFontSizePx(width)}px + 2pt) * ${scale})`;
  const halvesSize = getPrinterPaperPreset(width).kind === "sheet" ? `${12 * scale}px` : productSize;
  return `
    .product,.halves{font-weight:700;text-transform:uppercase;line-height:1.18}
    .product{display:flex;min-width:0;gap:3px;align-items:baseline;font-size:${productSize}}
    .halves{font-size:${halvesSize}}
    .quantity{flex:0 0 auto;min-width:26px}
    ${kitchen ? `
      header{padding-top:calc(${kitchen.topSpacingMm}mm * var(--paper-feed-scale,1))}
      .detail>strong,.kitchen-change[data-product] .previous{font-size:${scale}em}
      .kitchen-change[data-product] .current{font-size:calc(1.15em * ${scale})}
    ` : ""}`;
}

function orderTicketHtml(
  order: OrderDto,
  kind: "KITCHEN_ORDER" | "CUSTOMER_BILL",
  settings: AppSettingsDto,
  profile: AppSettingsDto["printing"]["kitchen"],
) {
  const isKitchen = kind === "KITCHEN_ORDER";
  const individual = !isKitchen && Boolean(order.receiptPaymentId);
  const isChanges = isKitchen && order.kitchenPrintScope === "CHANGES";
  const template = settings.printing.receiptTemplate;
  const paper = getPrinterPaperPreset(profile.paperWidth);
  const sheet = paper.kind === "sheet";
  const paperMm = paper.pageWidthMm;
  const marginMm = paper.marginMm;
  const contentMm = paperMm - marginMm * 2;
  const fontSizePx = orderFontSizePx(profile.paperWidth);
  const feedHeightMm = sheet ? 0 : Math.max(0, profile.feedLinesBeforeCut) * 2.5;
  const printedAt = new Date();
  const dateLabel = printedAt.toLocaleDateString("es-AR");
  const timeLabel = printedAt.toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const typeLabel =
    order.type === "DINE_IN"
      ? `SALÓN · MESA ${order.tableNumber ?? "-"}`
      : order.type === "TAKEAWAY"
        ? "PARA RETIRAR"
        : "ENVÍO";
  const lineBreaks = (value: string) =>
    escapeHtml(value).replaceAll("\n", "<br>");
  const itemRows = individual ? individualReceipt(order, escapeHtml) : isChanges ? kitchenChangesTicketHtml(order.kitchenChanges) : order.items
    .map((item) => {
      const productName = item.halfAndHalfGroupNameSnapshot
        ? `${item.halfAndHalfGroupNameSnapshot} mitad y mitad`
        : isKitchen && item.halves.length === 2 ? "Pizza mitad y mitad" : item.productNameSnapshot;
      const halves = item.halves.length
        ? `<div class="detail halves">½ ${escapeHtml(item.halves[0]?.nameSnapshot)} · ½ ${escapeHtml(item.halves[1]?.nameSnapshot)}</div>`
        : "";
      const combo = comboComponentsHtml(item.comboComponents);
      const notes =
        isKitchen && item.notes
          ? `<div class="order-note item-obs"><strong>OBS:</strong> ${lineBreaks(item.notes)}</div>`
          : "";
      const modifiers = item.modifiers
        .map(
          (modifier) =>
            `<span class="modifier">+ ${escapeHtml(modifier.nameSnapshot)} (${escapeHtml(modifier.scope === "FULL_PIZZA" ? "completo" : modifier.scope === "FIRST_HALF" ? "1ª mitad" : "2ª mitad")})</span>`,
        )
        .join("");
      const price =
        isKitchen || !template.showItemTotal
          ? ""
          : `<strong class="amount">${escapeHtml(formatMoney(item.lineTotalMinor))}</strong>`;
      const quantity =
        template.showItemQuantity || isKitchen
          ? `<strong class="quantity">${item.quantity}×</strong>`
          : "";
      const unitPrice =
        !isKitchen && template.showItemUnitPrice && item.quantity !== 1
          ? `<span class="unit-price">@ ${escapeHtml(formatMoney(item.unitPriceMinorSnapshot))} c/u</span>`
          : "";
      return `<div class="item"><div class="item-main"><span class="product">${quantity}<strong>${escapeHtml(productName)}</strong>${unitPrice}</span>${price}</div>${halves}${combo}${modifiers ? `<div class="detail">${modifiers}</div>` : ""}${notes}</div>`;
    })
    .join("");
  const showBreakdown =
    order.discountMinor > 0 ||
    order.deliveryFeeMinor > 0 ||
    order.depositMinor > 0;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    .kitchen-heading{margin:4px 0;padding:4px 0;border:2px solid #000;break-after:avoid}
    .kitchen-change{padding:4px 0;border-bottom:1px dashed #000;break-inside:avoid}
    .kitchen-change .action{display:inline-block;font-size:1.12em;border:1px solid;padding:1px 3px}
    .kitchen-change .previous{margin:3px 0}.kitchen-change .current{font-size:1.15em;font-weight:800}
    ${isChanges && profile.paperWidth === "58mm" ? `
      .kitchen-heading .title{font-size:15px}
      .meta .meta-line+.meta-line{grid-template-columns:1fr;gap:1px}
    ` : ""}
    @page{size:${sheet ? `${paper.pageWidthMm}mm ${paper.pageHeightMm}mm` : `${paperMm}mm auto`};margin:${marginMm}mm}*{box-sizing:border-box}body{font-family:Arial,sans-serif;width:${sheet ? "100%" : `${contentMm}mm`};margin:0;color:#000;font-size:${fontSizePx}px;line-height:1.16;overflow-wrap:anywhere}h1,h2,p{margin:0}.center{text-align:center}.title{font-size:18px;line-height:1.05;font-weight:900}.subtitle{font-size:11px;margin-top:1px}.meta{border-top:1px solid #000;border-bottom:1px solid #000;margin:3px 0;padding:2px 0}.meta-line,.row,.item-main,.columns{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px;align-items:baseline}.meta-line+.meta-line{margin-top:1px}.columns{font-size:10px;text-transform:uppercase;border-bottom:1px dashed #000;padding:1px 0}.item{padding:2px 0;border-bottom:1px dotted #999}.amount{white-space:nowrap;font-variant-numeric:tabular-nums;font-size:calc(${fontSizePx}px + 2pt);font-weight:700}.unit-price{font-size:9px;font-weight:400;white-space:nowrap;text-transform:none}.detail{padding-left:26px;font-size:10px;line-height:1.15}.modifier{display:block;font-weight:700;text-transform:uppercase}.info{font-size:11px;padding:2px 0;border-bottom:1px dashed #000}.promised{font-size:15px;font-weight:900;text-align:center;padding:2px 0;border-bottom:1px dashed #000}.scheduled-badge{display:flex;flex-direction:column;align-items:center;text-align:center;border:3px solid #000;background:#fff;color:#000;margin:4px 0;padding:4px 2px;line-height:1.08}.scheduled-heading{font-size:15px;font-weight:900;letter-spacing:.3px}.scheduled-delivery{font-size:11px;font-weight:900;margin-top:2px}.scheduled-datetime{display:flex;flex-wrap:wrap;justify-content:center;align-items:baseline;gap:4px 8px;margin-top:3px;font-variant-numeric:tabular-nums}.scheduled-date{font-size:19px;font-weight:900}.scheduled-time{font-size:25px;font-weight:900}.totals{margin-top:3px}.row{margin:1px 0}.total{border-top:3px double #000;margin-top:2px;padding-top:2px;font-size:19px;font-weight:900}.payments{border-top:1px dashed #000;margin-top:3px;padding-top:2px;font-size:11px}.order-note{font-size:calc(${fontSizePx}px + 2pt);font-weight:700;text-transform:uppercase;padding-top:2px;line-height:1.18}.item-obs{padding-left:14px;margin-top:1px}.footer{border-top:1px dashed #000;margin-top:4px;padding-top:3px;text-align:center;font-size:11px}.reprint{font-weight:900;border:1px solid #000;padding:1px 4px}${sheet ? `.item,.scheduled-badge,.totals,.meta{break-inside:avoid;page-break-inside:avoid}.item{padding:5px 0}.detail{font-size:12px}.order-note{font-size:15px}.title{font-size:24px}.subtitle{font-size:16px}` : ""}
    ${ticketProductStyles(profile.paperWidth, isKitchen ? template : undefined)}
  </style></head><body><header class="center"><h1 class="title">${escapeHtml(isKitchen ? template.kitchenHeader || "COMANDA" : template.title || settings.businessName)}</h1>${!isKitchen && template.subtitle ? `<p class="subtitle">${escapeHtml(template.subtitle)}</p>` : ""}</header><section class="meta"><div class="meta-line">${isKitchen || template.showDate ? `<strong>${dateLabel} · ${timeLabel}</strong>` : "<span></span>"}${template.showOrderNumber || isKitchen ? `<strong>PEDIDO #${order.number}</strong>` : ""}</div><div class="meta-line">${template.showTable || isKitchen ? `<strong>${escapeHtml(typeLabel)}</strong>` : "<span></span>"}${template.showWaiter && order.waiterName ? `<span>Mozo: <strong>${escapeHtml(order.waiterName)}</strong></span>` : `<span>${escapeHtml(settings.printing.terminalLabel)}</span>`}</div>${isKitchen && order.kitchenPrintScope === "ADDED" && !(order as OrderDto & { isReprint?: boolean }).isReprint ? `<div class="center"><span class="reprint">AGREGADO</span></div>` : ((order as OrderDto & { isReprint?: boolean }).isReprint || ((order as OrderDto & { isReprint?: boolean }).isReprint === undefined && order.printCount > 0)) ? `<div class="center"><span class="reprint">REIMPRESIÓN</span></div>` : ""}</section>
  ${individual ? "" : scheduledOrderBadge(order)}
  ${!individual && template.showCustomer && (order.customerNameSnapshot || order.customerPhoneSnapshot || order.deliveryAddressSnapshot) ? `<section class="info">${order.customerNameSnapshot ? `<strong>${escapeHtml(order.customerNameSnapshot)}</strong>` : ""}${order.customerPhoneSnapshot ? ` · ${escapeHtml(order.customerPhoneSnapshot)}` : ""}${order.deliveryAddressSnapshot ? `<br>${escapeHtml(order.deliveryAddressSnapshot)}` : ""}</section>` : ""}
  ${isKitchen && order.type === "DELIVERY" && order.deliveryAddressNotesSnapshot ? `<p class="order-note"><strong>Referencia:</strong> ${escapeHtml(order.deliveryAddressNotesSnapshot)}</p>` : ""}
  ${isChanges || individual ? "" : `<div class="columns"><strong>Cant. · Producto</strong>${isKitchen || !template.showItemTotal ? "" : "<strong>Total</strong>"}</div>`}${itemRows}
  ${!individual && !isChanges && order.notes ? `<p class="order-note"><strong>OBS:</strong> ${lineBreaks(order.notes)}</p>` : ""}
  ${isKitchen || individual ? "" : `<section class="totals">${showBreakdown ? `<div class="row"><span>Subtotal</span><strong>${escapeHtml(formatMoney(order.subtotalMinor))}</strong></div>` : ""}${order.discountMinor ? `<div class="row"><span>Descuento</span><strong>-${escapeHtml(formatMoney(order.discountMinor))}</strong></div>` : ""}${order.depositMinor ? `<div class="row"><span>Seña</span><strong>-${escapeHtml(formatMoney(order.depositMinor))}</strong></div>` : ""}${order.deliveryFeeMinor ? `<div class="row"><span>Delivery</span><strong>${escapeHtml(formatMoney(order.deliveryFeeMinor))}</strong></div>` : ""}<div class="row total"><span>TOTAL</span><span>${escapeHtml(formatMoney(order.totalMinor))}</span></div>${tableBalanceRows(order)}</section>`}
  ${
    !individual && !isKitchen && template.showPaymentSummary && order.payments.length
      ? `<section class="payments">${order.payments
          .filter((payment) => payment.refundableMinor > 0)
          .map(
            (payment) =>
              `<div class="row"><span>${escapeHtml(payment.methodName)}</span><span>${escapeHtml(formatMoney(payment.refundableMinor))}</span></div>`,
          )
          .join("")}${
          order.changeAmountMinor && order.changeAmountMinor > 0
            ? `<div class="row"><span>Vuelto (${escapeHtml(order.changeMethodName || "Efectivo")})</span><span>${escapeHtml(formatMoney(order.changeAmountMinor))}</span></div>`
            : ""
        }</section>`
      : ""
  }
  ${(isKitchen && template.kitchenFooter) || (!isKitchen && (template.footer || template.nonFiscalLegend)) ? `<footer class="footer">${isKitchen && template.kitchenFooter ? lineBreaks(template.kitchenFooter) : ""}${!isKitchen && template.footer ? `<strong>${lineBreaks(template.footer)}</strong>` : ""}${!isKitchen && template.nonFiscalLegend ? `<br>${lineBreaks(template.nonFiscalLegend)}` : ""}</footer>` : ""}${sheet ? "" : `<div data-cut-feed aria-hidden="true" style="height:${feedHeightMm}mm"></div>`}</body></html>`;
}

async function printOrder(
  order: OrderDto,
  kind: "KITCHEN_ORDER" | "CUSTOMER_BILL",
  settings: AppSettingsDto,
  requireExplicitDevice = false,
) {
  const profile =
    kind === "KITCHEN_ORDER"
      ? settings.printing.kitchen
      : settings.printing.bill;
  if (requireExplicitDevice && !isDirectKitchenPrinterConfigured(profile)) throw new Error("Seleccioná impresión directa y el comandero de cocina en Configuración.");
  return printHtml((effective) => orderTicketHtml(order, kind, settings, effective), profile, {
    requireExplicitDevice,
    parent: mainWindow,
    onTiming: printTiming(),
  });
}

function printerTestHtml(
  kind: "KITCHEN_ORDER" | "CUSTOMER_BILL",
  settings: AppSettingsDto,
  profile: AppSettingsDto["printing"]["kitchen"],
) {
  const kitchen = kind === "KITCHEN_ORDER";
  const paper = getPrinterPaperPreset(profile.paperWidth);
  const narrow = profile.paperWidth === "58mm";
  const terminal = settings.printing.terminalLabel.replace(/\s+/g, " ").trim().slice(0, narrow ? 32 : 42);
  const sheet = paper.kind === "sheet";
  const marginMm = kitchen || sheet ? paper.marginMm : 2;
  const dimensions = sheet ? `${profile.paperWidth} · ${paper.pageWidthMm} × ${paper.pageHeightMm} mm` : (narrow ? "58 mm" : "80 mm");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Prueba de impresión</title>
    <style>@page{${sheet ? `size:${paper.pageWidthMm}mm ${paper.pageHeightMm}mm;` : ""}margin:${marginMm}mm}body{width:${sheet ? "100%" : `${paper.pageWidthMm - 2 * marginMm}mm`};margin:0;font:13px/1.3 Arial,sans-serif;text-align:center}
    h1{font-size:15px;margin:0}p{margin:2px 0}.terminal{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    ${kitchen ? ticketProductStyles(profile.paperWidth, settings.printing.receiptTemplate) : ""}
    .product{text-align:left;overflow-wrap:anywhere}</style>
    </head><body><header><h1>PRUEBA DE IMPRESIÓN</h1></header><p>${kitchen ? "Comanda de cocina" : "Cuenta del cliente"} · ${dimensions}</p>
    <p class="terminal">${escapeHtml(terminal)}</p>
    ${kitchen ? '<div class="product"><strong class="quantity">2×</strong><strong>Muzzarella</strong></div>' : ""}</body></html>`;
}

const activePrints = new Set<string>();
function notifyWaiterChange(notice?:string) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("gastronomy:waiterOrderChanged", notice);
}
function dispatchWaiterPrint(jobId:string, source = "Modo Mozo", kind: "KITCHEN_ORDER" | "CUSTOMER_BILL" = "KITCHEN_ORDER") {
  // The saved SQLite receipt is authoritative. Printing runs separately; a timeout never resubmits a sale.
  const number=services().localRepository.getPrintOrder(jobId).number;
  const release=operationGate.enterOperation();
  void executePrintJob(jobId,kind).then(()=>notifyWaiterChange(),()=>{
    notifyWaiterChange(kind === "CUSTOMER_BILL"
      ? "Pedido #" + number + ": no se pudo imprimir " + (source === "Modo Cajero" ? "la cuenta" : "el comprobante individual") + ". Revisá la impresora de cuentas."
      : "Pedido #" + number + " · " + source + ". Revisá el comandero y, si no salió, reintentá desde el pedido.");
  }).finally(release);
  notifyWaiterChange();
}
async function executePrintJob(
  jobId: string,
  kind: "KITCHEN_ORDER" | "CUSTOMER_BILL",
  previousStatus?: "FAILED" | "QUEUED",
) {
  const { localRepository } = services();
  const order = localRepository.getPrintOrder(jobId);
  if (activePrints.has(jobId)) throw new Error("La comanda se está imprimiendo.");
  activePrints.add(jobId);
  try {
    const outcome = await printOrder(
      order,
      kind,
      localRepository.getSettings(),
      localRepository.isWaiterPrintJob(jobId),
    );
    if (outcome === "SKIPPED") {
      localRepository.discardPrintJob(jobId, previousStatus);
      return { jobId, status: "SKIPPED" };
    }
    localRepository.markPrintJob(jobId, "PRINTED", undefined, order);
    return { jobId, status: "PRINTED" };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Falló la impresión.";
    localRepository.markPrintJob(jobId, "FAILED", message, order);
    throw new Error(
      `El pedido quedó guardado, pero no se pudo imprimir: ${message}`,
    );
  } finally { activePrints.delete(jobId); }
}

function currentUserHasPermission(
  localRepository: SqliteGastronomyRepository,
  permissionCode: string,
): boolean {
  return localRepository.currentUser().permissions.includes(permissionCode);
}

function isCashSessionOpen(
  localRepository: SqliteGastronomyRepository,
): boolean {
  return Boolean(
    localRepository.db
      .prepare("SELECT 1 FROM cash_sessions WHERE status = 'OPEN' LIMIT 1")
      .get(),
  );
}

function registerIpcHandlers() {
  const accountChannels = new Set([
    "gastronomy:getLicenseStatus", "gastronomy:signInLicenseAccount",
    "gastronomy:refreshLicense",
  ]);
  const legacyActivationChannels = new Set([
    "gastronomy:requestLicenseAccess", "gastronomy:activateLicense",
  ]);
  const pinSetupAllowedChannels = new Set([
    ...accountChannels, ...legacyActivationChannels,
    "gastronomy:isInitialAdminPinSetupRequired", "gastronomy:setInitialAdminPin",
  ]);
  const operatorChannels = new Set([
    "gastronomy:getOperatorSession", "gastronomy:switchOperator", "gastronomy:lockOperator",
  ]);
  let changingOperator = false;
  let pendingDesktopOperations = 0;
  // Licensing IPC is admitted too: no state persistence can race the installer.
  const handleOperation: typeof ipcMain.handle = (channel, listener) => {
    ipcMain.handle(channel, async (...args) => {
      const release = operationGate.enterOperation();
      try {
        if (legacyActivationChannels.has(channel)) licensing!.assertLegacyActivation();
        else if (!accountChannels.has(channel)) licensing!.assertBusinessSession();
        if (!pinSetupAllowedChannels.has(String(channel)) && services().localRepository.isInitialAdminPinSetupRequired())
          throw new Error("Configurá el PIN inicial del administrador antes de continuar.");
        if (pinSetupAllowedChannels.has(channel) || operatorChannels.has(channel)) return await listener(...args);
        if (changingOperator) throw new Error("Se está cambiando de operador. Esperá un momento.");
        const repo = services().localRepository;
        repo.assertOperatorAvailable();
        const permission = operatorPermission(channel.slice("gastronomy:".length));
        if (permission && !currentUserHasPermission(repo, permission))
          throw new Error("El operador no tiene permiso para esta operación.");
        pendingDesktopOperations++;
        try { return await listener(...args); }
        finally { pendingDesktopOperations--; }
      } finally { release(); }
    });
  };
  const assertLicensed = (method: string, input: unknown, status: ReturnType<DesktopLicensing["currentStatus"]>) => {
    if (licenseAllowsMethod(method, status.canOperate)) return;
    if (canFinishExpiredShift(services().localRepository.db, status, method, input)) return;
    throw new Error(status.message);
  };
  const handleData: typeof ipcMain.handle = (channel, listener) => {
    handleOperation(channel, async (...args) => {
      const method = String(channel).slice("gastronomy:".length);
      const status = await licensing!.getStatus();
      assertLicensed(method, args[1], status);
      return listener(...args);
    });
  };
  handleOperation("gastronomy:isInitialAdminPinSetupRequired", () =>
    services().localRepository.isInitialAdminPinSetupRequired());
  handleData("gastronomy:updateOrderIntake", (_event, input) =>
    services().localRepository.updateOrderIntake(input));
  handleOperation("gastronomy:getOperatorSession", () => services().localRepository.getOperatorSession());
  const changeOperator = async (change: () => void | Promise<void>) => {
    if (changingOperator || pendingDesktopOperations > 0 || activePrints.size > 0)
      throw new Error("Esperá a que termine la operación en curso antes de cambiar de operador.");
    changingOperator = true;
    try { await change(); } finally { changingOperator = false; }
  };
  handleOperation("gastronomy:switchOperator", (_event, input) =>
    changeOperator(() => services().localRepository.switchOperator(input)));
  handleOperation("gastronomy:lockOperator", () =>
    changeOperator(() => services().localRepository.lockOperator()));
  handleOperation("gastronomy:setInitialAdminPin", (_event, input: { currentPin: string; newPin: string }) =>
    services().localRepository.withPreparedUserPins(input, () =>
      services().localRepository.setInitialAdminPin(input)));
  const tutorialAccountKey = async () => {
    const email = (await licensing!.getStatus()).account?.email;
    return typeof email === "string" && email.trim()
      ? `account:${email.trim().toLocaleLowerCase("en-US")}`
      : "local";
  };
  handleOperation("gastronomy:getTutorialProgress", async () =>
    services().localRepository.getTutorialProgress(await tutorialAccountKey()));
  handleOperation("gastronomy:saveTutorialProgress", async (_event, input: unknown) =>
    services().localRepository.saveTutorialProgress(input as Parameters<SqliteGastronomyRepository["saveTutorialProgress"]>[0], await tutorialAccountKey()));
  type ForwardedDesktopMethod = Exclude<
    keyof DesktopApi,
    | keyof WaiterDeskApi
    | keyof WebCommerceApi
    | keyof import("@gastronomy/contracts").QrPaymentsApi
    | keyof import("@gastronomy/contracts").FiscalPreviewApi
    | "updateOrderIntake"
    | "printOrder"
    | "printCashSessionReport"
    | "getCashReportPaper"
    | "retryPrint"
    | "confirmPrintReceived"
    | "exportSalesCsv"
    | "createBackup"
    | "inspectBackup"
    | "getAutomaticBackups"
    | "getShiftDiagnostics"
    | "getKitchenCircuit"
    | "recordKitchenMilestone"
    | "onAutomaticBackupProblem"
    | "configureAutomaticBackups"
    | "chooseBackupDirectory"
    | "runAutomaticBackup"
    | "restoreBackup"
    | "listPrinters"
    | "testPrinter"
    | "getLicenseStatus"
    | "signInLicenseAccount"
    | "signOutLicenseAccount"
    | "activateLicense"
    | "requestLicenseAccess"
    | "refreshLicense"
    | "getAppUpdateStatus"
    | "checkAppUpdate"
    | "installAppUpdate"
    | "askPosAssistantAi"
    | "isInitialAdminPinSetupRequired"
    | "getOperatorSession"
    | "switchOperator"
    | "lockOperator"
    | "setInitialAdminPin"
    | "getTutorialProgress"
    | "saveTutorialProgress"
  >;
  const completeMethodList = <T extends readonly ForwardedDesktopMethod[]>(
    methods: T &
      (Exclude<ForwardedDesktopMethod, T[number]> extends never
        ? unknown
        : { missing: Exclude<ForwardedDesktopMethod, T[number]> }),
  ) => methods;
  const methods = completeMethodList([
    "repeatOrder",
    "addComboItem",
    "configureProductCombo",
    "createCombo",
    "cancelPurchase",
    "correctPurchaseItemProduct",
    "bootstrap",
    "getDeliveryHistory",
    "getOrder",
    "getDeliveryProjection",
    "getOrderPrintState",
    "getProductImage",
    "ensureTable",
    "openCashSession",
    "registerCashMovement",
    "closeCashSession",
    "listCashSessionHistory",
    "listCashSessionHistoryPage",
    "getCashSessionReport",
    "getShiftAudit",
    "getShiftOrderAudit",
    "getDeliveryShipments",
    "markOrderServed",
    "createOrder",
    "updateDraftOrder",
    "confirmOrder",
    "discardDraftOrder",
    "addOrderItem",
    "updateOrderItemQuantity",
    "updateOrderItemPrice",
    "addHalfAndHalfItem",
    "updateOrderItemNotes",
    "removeOrderItem",
    "addOrderItemModifier",
    "removeOrderItemModifier",
    "applyOrderDiscount",
    "applyOrderDeposit",
    "updateOrderStatus",
    "assignDeliveryDriver",
    "payOrder",
    "refundPayment",
    "reopenOrder",
    "completeOrder",
    "cancelOrder",
    "changeOrderTable",
    "searchCustomers",
    "searchCustomersPage",
    "getCustomerProfile",
    "settleCustomerAccount",
    "adjustCustomerAccount",
    "createCustomer",
    "updateCustomer",
    "setCustomerActive",
    "mergeCustomers",
    "createCategory",
    "updateCategory",
    "deleteCategory",
    "getPriceBooks", "savePriceBook", "assignPriceBooks",
    "createProduct",
    "importProducts",
    "updateProduct",
    "deleteProduct",
    "bulkUpdateProducts",
    "createModifier",
    "listPurchases",
    "createPurchase",
    "correctPurchaseMetadata",
    "correctPurchaseItemQuantity",
    "correctPurchaseItemCost",
    "getFinanceReport",
    "getFinanceBooks",
    "postFinanceEntry",
    "getFinanceProductCosts",
    "listIngredients",
    "saveIngredient",
    "getProductCostConfiguration",
    "setProductCostConfiguration",
    "createFinanceExpense",
    "payFinanceExpense",
    "correctFinanceExpense",
    "cancelFinanceExpense",
    "unmarkFinanceExpensePayment",
    "correctFinanceExpenseCashPayment",
    "correctFinanceExpenseClosedCashPayment",
    "correctFinanceMonthlyExpense",
    "cancelFinanceMonthlyExpense",
    "receiveFinanceExpenseReturn",
    "createFinanceRecurring",
    "stopFinanceRecurring",
    "setFinanceProductCost",
    "adjustStock",
    "createUser",
    "createDriver",
    "updateUser",
    "deleteUser",
    "settleDelivery",
    "reverseCashMovement",
    "reverseDeliverySettlement",
    "configureTables",
    "createTableSector",
    "updateTableSector",
    "deleteTableSector",
    "createFloorPlanShape",
    "updateFloorPlanShape",
    "deleteFloorPlanShape",
    "updateTable",
    "deleteTable",
    "saveSettings",
    "getDashboard",
    "getDetailedReport",
    "getOwnerExceptions",
    "getOwnerPace",
    "getDiningPerformance",
    "setDiningGuests",
    "getAuditLog",
  ] as const);
  // Updates remain available with an expired license (e.g. to recover a licensing bug).
  const updateStatus = () => ({ ...updater!.getStatus(), ...updateRecovery?.status });
  ipcMain.handle("gastronomy:getAppUpdateStatus", updateStatus);
  handleOperation("gastronomy:checkAppUpdate", async () => {
    if (!currentUserHasPermission(services().localRepository, "settings.manage"))
      throw new Error("No tenés permiso para buscar actualizaciones.");
    await updater!.check();
    return updateStatus();
  });
  const requestUpdateInstall = createUpdateInstallRequest({
    updater: updater!,
    gate: operationGate,
    prepareInstall: async (version) => {
      if (process.platform !== "win32") return;
      if (!updateRecovery) throw new Error("No se pudo preparar la copia previa.");
      const { localRepository } = services();
      // SQLite's logical size includes committed pages still in the WAL.
      const pages = localRepository.db.pragma("page_count", { simple: true }) as number;
      const size = localRepository.db.pragma("page_size", { simple: true }) as number;
      await updateRecovery.prepare(app.getVersion(), version, {
        databaseBytes: BigInt(pages) * BigInt(size),
        backupTo: path => localRepository.backupTo(path),
        validate: path => SqliteGastronomyRepository.validateDatabase(path),
      });
    },
    onAborted: async () => updateRecovery?.clearPending(),
    readState: () => {
      licensing!.assertBusinessSession();
      const { localRepository } = services();
      if (localRepository.isInitialAdminPinSetupRequired())
        throw new Error("Configurá el PIN inicial del administrador antes de continuar.");
      return {
        permitted: currentUserHasPermission(localRepository, "settings.manage"),
        cashOpen: isCashSessionOpen(localRepository),
      };
    },
    confirm: async (version) => {
      const window = mainWindow;
      if (!window || window.isDestroyed()) return false;
      const result = await dialog.showMessageBox(window, {
        type: "question",
        title: "Instalar actualización",
        message: `¿Instalar Delta Nube Gastronomía ${version}?`,
        detail: "Con la caja cerrada, guardaremos una copia de los datos antes de instalar. Solo se reemplazará la copia de la actualización anterior. Después, el programa se cerrará.",
        buttons: ["Cancelar", "Instalar y reiniciar"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      return !window.isDestroyed() && result.response === 1;
    },
  });
  // Only the main window may request confirmation; IPC alone cannot grant it.
  ipcMain.handle("gastronomy:installAppUpdate", async (event) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame)
      throw new Error("Solicitud de actualización no autorizada.");
    await requestUpdateInstall();
    return updateStatus();
  });
  handleOperation("gastronomy:getLicenseStatus", () => licensing!.getStatus());
  handleOperation(
    "gastronomy:askPosAssistantAi",
    async (
      _event,
      input: {
        requestId?: unknown;
        text?: unknown;
        staffNumber?: unknown;
        pin?: unknown;
      },
    ) => {
    const invalid = { ok: false as const, code: "invalid" as const };
      const allowedKeys = ["pin", "requestId", "staffNumber", "text"];
      if (
        !input ||
        Object.keys(input).sort().join(",") !== allowedKeys.join(",") ||
        typeof input.requestId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId) ||
        typeof input.text !== "string" ||
        !input.text.trim() ||
        input.text.trim().length > 500 ||
        !Number.isSafeInteger(input.staffNumber) ||
        (input.staffNumber as number) <= 0 ||
        typeof input.pin !== "string" ||
        !/^\d{4,8}$/.test(input.pin)
      ) return invalid;

      const status = await licensing!.getStatus();
      if (!status.canOperate || !licensing!.hasEnrollmentIdentity())
        return { ok: false as const, code: "unavailable" as const };
      const installKey = status.installationId;
      const attempt = posAiPinFailures.get(installKey) ?? {
        count: 0,
        blockedUntil: 0,
      };
      if (Date.now() < attempt.blockedUntil) {
        return {
          ok: false as const,
          code: "cooldown" as const,
          retryAfter: Math.ceil((attempt.blockedUntil - Date.now()) / 1000),
        };
      }
      const operator = services().localRepository.verifyPosAiOperator(
        input.staffNumber as number,
        input.pin,
      );
      if (!operator) {
        attempt.count += 1;
        if (attempt.count >= 5) {
          attempt.count = 0;
          attempt.blockedUntil = Date.now() + 60_000;
        }
        posAiPinFailures.set(installKey, attempt);
        return { ok: false as const, code: "unauthorized" as const };
      }
      posAiPinFailures.delete(installKey);
      // PIN and staff number are intentionally discarded before any network request.
      let response;
      try {
        response = await licensing!.askPosAssistantAi({
          actorId: operator.id,
          requestId: input.requestId,
          prompt: input.text.trim(),
        });
      } catch {
        return { ok: false as const, code: "unavailable" as const };
      }
      if (!response.ok || response.questionId === null) return response;
      const intent = POS_AI_INTENTS.find(
        (entry) => entry.id === response.questionId,
      );
      if (
        !intent ||
        ("permission" in intent &&
          !operator.permissions.includes("*") &&
          !operator.permissions.includes(intent.permission))
      ) {
        return {
          ok: false as const,
          code: "unauthorized" as const,
          remaining: response.remaining,
        };
      }
      return response;
    },
  );
  handleOperation("gastronomy:signInLicenseAccount", (_event, input: { email?: unknown; password?: unknown }) => {
    if (typeof input?.email !== "string" || input.email.length > 254 || typeof input.password !== "string" || input.password.length > 128)
      throw new Error("Ingresá el correo y la contraseña de tu cuenta.");
    return licensing!.signInAccount({ email: input.email, password: input.password }).then(status => {
      waiterRelay.wake();
      void scheduleBackup("daily");
      return status;
    });
  });
  ipcMain.handle("gastronomy:signOutLicenseAccount", async () => {
    const release = operationGate.beginBusinessSignOut();
    try {
      const repo = services().localRepository;
      if (!repo.isInitialAdminPinSetupRequired() && !currentUserHasPermission(repo, "settings.manage"))
        throw new Error("El operador no tiene permiso para cerrar la sesión del negocio.");
      const status = await licensing!.signOutAccount();
      if (status.businessSession === "SIGNED_OUT") {
        if (repo.getOperatorSession().identified) repo.lockOperator();
        waiterRelay.reset();
      }
      return status;
    } finally { release(); }
  });
  handleOperation(
    "gastronomy:activateLicense",
    (_event, input: { code?: unknown }) => {
      if (
        typeof input?.code !== "string" ||
        input.code.length < 1 ||
        input.code.length > 256
      )
        throw new Error("Ingresá un código de licencia válido.");
      return licensing!.activate(input.code.trim());
    },
  );
  handleOperation("gastronomy:refreshLicense", () => licensing!.refresh());
  handleOperation("gastronomy:requestLicenseAccess", (_event, input: { businessName?: unknown; webSite?: { slug?: unknown; whatsappNumber?: unknown } }) => {
    if (typeof input?.businessName !== "string" || input.businessName.trim().length < 2 || input.businessName.trim().length > 120) throw new Error("Ingresá el nombre del negocio.");
    const businessName = input.businessName.trim();
    const signup = input.webSite;
    const web = signup && typeof signup.slug === "string" && typeof signup.whatsappNumber === "string" ? { slug: signup.slug, whatsappNumber: signup.whatsappNumber } : undefined;
    return (async () => {
      if (web && (await licensing!.getStatus()).canOperate && !currentUserHasPermission(services().localRepository, "settings.manage")) throw new Error("No tenés permiso para configurar la tienda web.");
      return licensing!.requestLicenseAccess({ businessName, ...(web ? { webSite: web } : {}) });
    })();
  });
  handleOperation("gastronomy:getWebSiteStatus", async () => {
    const website = await webSite!.getStatus();
    const license = await licensing!.getStatus();
    if (license.canOperate && !licensing!.hasEnrollmentIdentity() && website.state !== "ACTIVE") return { ...website, state: "NOT_REGISTERED" as const, message: "Para habilitar la tienda, andá a Configuración → Licencia → Solicitar habilitación y esperá la aprobación sobre tu licencia existente." };
    return website;
  });
  handleOperation("gastronomy:shareWebSite", async (_event, action: WebSiteShareAction) => {
    if (!currentUserHasPermission(services().localRepository, "settings.manage")) throw new Error("No tenés permiso para compartir la tienda web.");
    return performWebSiteShare(action, {
      // Sharing an already-provisioned public URL needs no online request.
      getStatus: () => webSite!.status(),
      openExternal: async (url) => { await shell.openExternal(url); },
      writeClipboard: (text) => clipboard.writeText(text),
      showSaveDialog: async () => {
        const result = await dialog.showSaveDialog({ title: "Descargar código QR", defaultPath: "carta-web.png", buttonLabel: "Guardar QR", filters: [{ name: "Imagen PNG", extensions: ["png"] }] });
        return { canceled: result.canceled, filePath: result.filePath };
      },
      toBuffer: (url) => QRCode.toBuffer(url, { type: "png", errorCorrectionLevel: "H", margin: 4, scale: 12 }),
    });
  });
  handleOperation("gastronomy:registerWebSite", async (_event, input: { slug?: unknown; whatsappNumber?: unknown }) => {
    const status = await licensing!.getStatus();
    if (!status.canOperate) throw new Error(status.message);
    if (!currentUserHasPermission(services().localRepository, "settings.manage")) throw new Error("No tenés permiso para configurar la tienda web.");
    if (typeof input?.slug !== "string" || typeof input?.whatsappNumber !== "string") throw new Error("Completá el enlace y WhatsApp de la tienda.");
    return licensing!.registerWebSite({ slug: input.slug, whatsappNumber: input.whatsappNumber });
  });
  const requireWebMediaEditor = async (productRef?: string) => {
    const status = await licensing!.getStatus();
    if (!status.canOperate) throw new Error(status.message);
    services().localRepository.assertCanManageWebMedia(productRef);
  };
  handleOperation("gastronomy:updateWebSiteBranding", async (_event, input: WebSiteBrandingEdit) => {
    await requireWebMediaEditor(input?.productPhoto?.productRef);
    if (typeof input?.displayName !== "string" || typeof input?.tagline !== "string" || typeof input?.accent !== "string") throw new Error("Completá los datos de identidad de la tienda.");
    const { displayName, tagline, accent, bannerDataUrl, logoDataUrl, productPhoto } = input;
    return webSite!.updateBranding({
      displayName, tagline, accent, bannerDataUrl, logoDataUrl,
      productPhoto: productPhoto === undefined ? undefined : {
        productRef: productPhoto?.productRef, dataUrl: productPhoto?.dataUrl,
      },
    });
  });
  handleOperation("gastronomy:getWebProductPhoto", async (_event, input: { productRef: string }) => {
    await requireWebMediaEditor(input?.productRef);
    return webSite!.getProductPhoto(input?.productRef);
  });
  handleOperation("gastronomy:createWebSitePreview", async (_event, draft: WebSitePreviewDraft) => {
    await requireWebMediaEditor();
    const preview = await webSite!.createMobilePreview(draft);
    const qrDataUrl = await QRCode.toDataURL(preview.url, { margin: 4, width: 240, errorCorrectionLevel: "M" });
    return { ...preview, qrDataUrl };
  });
  const requireWebStore = () => {
    const storeId = webCommerce.getStoreId();
    if (!storeId) throw new Error("Configurá la conexión del comercio web primero.");
    return storeId;
  };
  handleData("gastronomy:getWebSyncStatus", () => webCommerce.status());
  handleData("gastronomy:retryWebSync", () => webCommerce.run(true));
  handleData("gastronomy:getWebInboxSnapshot", (_event, input: { includeEntries: boolean; includePending?: boolean }) => {
    const storeId = webCommerce.getStoreId();
    if (!storeId) return null;
    const repo = services().localRepository;
    const reception = webCommerce.inboxReception();
    if (input?.includePending === true) {
      const pending = repo.pendingWebReferences(storeId);
      return { reception, pendingCount: pending.length, pending };
    }
    if (input?.includeEntries !== true)
      return { reception, pendingCount: repo.countPendingWebOrders(storeId) };
    const entries = repo.listWebOrders(storeId);
    return { reception, pendingCount: entries.filter(row => row.status === "PENDING").length, entries };
  });
  handleData("gastronomy:getWebStorePolicy", () => services().localRepository.getWebStorePolicy());
  handleData("gastronomy:saveWebStorePolicy", (_event, input) => {
    services().localRepository.saveWebStorePolicy(parseWebStorePolicy(input));
    void pollWebCommerce();
  });
  handleData("gastronomy:getWebSnoozes", () => services().localRepository.getWebSnoozes());
  handleData("gastronomy:setWebSnooze", (_event, input) => {
    if (typeof input?.productId !== "string" || typeof input?.paused !== "boolean") throw new Error("Elegí un producto de la carta.");
    services().localRepository.setWebSnooze(input);
    void pollWebCommerce();
  });
  handleData("gastronomy:setWebPublication", (_event, input) => {
    services().localRepository.setWebPublication(input);
    void pollWebCommerce();
  });
  handleData("gastronomy:listWebOrders", () => {
    const storeId = webCommerce.getStoreId();
    return storeId ? services().localRepository.listWebOrders(storeId) : [];
  });
  for (const method of ["saveWebOrderDraft", "rejectWebOrder", "confirmWebOrder"] as const) {
    handleData(`gastronomy:${method}`, (_event, input) => {
      const result = services().localRepository[method](requireWebStore(), input);
      if (method !== "saveWebOrderDraft") void pollWebCommerce();
      return result;
    });
  }
  handleData("gastronomy:listDelayedWaiterBatches", () => services().localRepository.listDelayedWaiterBatches());
  const checkBatchId = (input: { requestId?: unknown }) => {
    if (!input || typeof input.requestId !== "string" || !/^[\w-]{16,128}$/.test(input.requestId))
      throw new Error("Seleccioná una tanda válida.");
    return { requestId: input.requestId };
  };
  handleData("gastronomy:confirmDelayedWaiterBatch", (_event, input) => {
    const result = services().localRepository.confirmDelayedWaiterBatch(checkBatchId(input));
    if (result.created && result.printJobId) dispatchWaiterPrint(result.printJobId);
    mainWindow?.webContents.send("gastronomy:waiterOrderChanged");
    return result;
  });
  handleData("gastronomy:rejectDelayedWaiterBatch", (_event, input) => {
    services().localRepository.rejectDelayedWaiterBatch(checkBatchId(input));
    mainWindow?.webContents.send("gastronomy:waiterOrderChanged");
  });
  handleData("gastronomy:getWaiterDeskStatus",(_event,input?:{mode?:"WAITER"|"CASHIER"})=>{
    const repo=services().localRepository;
    const mode=input?.mode ?? "WAITER";
    if (mode !== "WAITER" && mode !== "CASHIER") throw new Error("Modo de acceso inválido.");
    const kitchen=repo.getSettings().printing.kitchen;
    const printerReady = isDirectKitchenPrinterConfigured(kitchen) && (kitchen.mode !== "ESC_POS" || process.platform === "darwin");
    const relay = waiterRelay.diagnostics();
    return {configured:waiterRelay.configured(), automaticEnrollment:!!waiterProvisioning && !!licensing?.waiterIdentity(), printerReady, sessions:repo.listWaiterDevices(mode),connectionError:waiterRelay.connectionError(), relayLastCheckedAt:relay.lastCheckedAt, relayFailed:relay.failed};
  });
  handleData("gastronomy:issueWaiterQr",async(_event,input:{waiterId:string;mode?:"WAITER"|"CASHIER";allowTablePayments?:boolean;allowCashierPayments?:boolean})=>{
    const repo=services().localRepository;
    const settings=repo.getSettings();
    if (!input || typeof input.waiterId!=="string" || input.waiterId.length>128) throw new Error("Elegí un mozo activo.");
    const mode=input.mode ?? "WAITER";
    if (mode !== "WAITER" && mode !== "CASHIER") throw new Error("Modo de acceso inválido.");
    if (mode === "WAITER" && !settings.modules.diningRoom) throw new Error("Activá el módulo Salón.");
    const challenge=repo.createWaiterChallenge(input.waiterId, mode, input.allowTablePayments === true, input.allowCashierPayments === true);
    const invite=await waiterRelay.invite(challenge.challengeId, mode);
    const expiresAt=new Date(Math.min(Date.parse(invite.expiresAt),Date.parse(challenge.expiresAt))).toISOString();
    return {
      image: await QRCode.toDataURL(invite.url, { errorCorrectionLevel: "M", margin: 4, width: 320 }),
      expiresAt,
      ...(mode === "CASHIER" ? { link: invite.url } : {}),
    };
  });
  handleData("gastronomy:revokeWaiterDevice",(_event,input:{sessionId:string})=>{
    if (!input || typeof input.sessionId!=="string" || input.sessionId.length>128) throw new Error("Elegí una sesión.");
    services().localRepository.revokeWaiterDevice(input.sessionId);
    notifyWaiterChange();
  });
  const catalogWrites = new Set<string>([
    "savePriceBook", "assignPriceBooks", "createProduct", "importProducts", "updateProduct", "deleteProduct", "bulkUpdateProducts",
    "updateCategory", "deleteCategory", "configureProductCombo", "adjustStock",
  ]);
  const userWrites = new Set<string>(["createUser", "createDriver", "updateUser", "deleteUser"]);
  for (const method of methods) {
    handleData(`gastronomy:${method}`, async (_event, payload) => {
      const { appService, localRepository } = services();
      const target = appService[method] as (input?: any) => unknown;
      const idempotentMethods = [
        "repeatOrder",
        "addOrderItem",
        "addComboItem",
        "configureProductCombo",
        "createCombo",
        "cancelPurchase",
        "correctPurchaseItemProduct",
        "payOrder",
        "completeOrder",
        "markOrderServed",
        "createOrder",
        "registerCashMovement",
        "refundPayment",
        "reopenOrder",
        "closeCashSession",
        "settleDelivery",
        "cancelOrder",
        "changeOrderTable",
        "reverseCashMovement",
        "reverseDeliverySettlement",
        "createPurchase",
        "correctPurchaseMetadata",
        "correctPurchaseItemQuantity",
        "correctPurchaseItemCost",
        "correctFinanceExpense",
        "cancelFinanceExpense",
        "unmarkFinanceExpensePayment",
        "correctFinanceExpenseCashPayment",
        "correctFinanceExpenseClosedCashPayment",
        "correctFinanceMonthlyExpense",
        "cancelFinanceMonthlyExpense",
        "receiveFinanceExpenseReturn",
      ];
      if (
        idempotentMethods.includes(method) &&
        typeof payload === "object" &&
        payload !== null
      ) {
        payload.terminalId = require("node:os").hostname();
      }
      // Prepare bcrypt only for this command; the repository still resolves
      // identity and permissions inside the synchronous write transaction.
      const hasAuthorizerPin = payload !== null && typeof payload === "object" &&
        Object.prototype.hasOwnProperty.call(payload, "authorizerPin");
      const result = userWrites.has(method) || hasAuthorizerPin
        ? await localRepository.withPreparedUserPins(payload, () => {
            assertLicensed(method, payload, licensing!.currentStatus());
            return target.call(appService, payload);
          })
        : await target.call(appService, payload);
      if (catalogWrites.has(method)) void pollWebCommerce();
      if (method === "openCashSession") void scheduleBackup("daily");
      if (method === "closeCashSession") void scheduleBackup("close", (result as { id: string }).id);
      return result;
    });
  }
  handleData(
    "gastronomy:printOrder",
    async (
      _event,
      payload: Parameters<DesktopApi["printOrder"]>[0],
    ) => {
      const { appService } = services();
      const job = appService.queuePrint(payload);
      return executePrintJob(job.jobId, payload.kind);
    },
  );
  handleData("gastronomy:getCashReportPaper", async () => {
    const profile = services().localRepository.getSettings().printing.bill;
    if (!profile.autoPaper || !mainWindow) return null;
    const printers = await paperInventory(
      await mainWindow.webContents.getPrintersAsync(), profile.deviceName,
    );
    const target = printers.find((printer) =>
      profile.deviceName ? printer.name === profile.deviceName : printer.isDefault,
    );
    return target?.detectedPaperWidth ?? null;
  });
  handleData(
    "gastronomy:printCashSessionReport",
    async (
      _event,
      payload: {
        filters: CashSessionReportFilters;
        sections?: CashSessionReportPrintSections;
      },
    ) => {
      const { appService, localRepository } = services();
      const report = appService.getCashSessionReport(payload.filters);
      const settings = localRepository.getSettings();
      const outcome = await printHtml(
        (profile) => cashSessionReportHtml(
          report,
          settings,
          payload.sections,
          profile,
        ),
        settings.printing.bill,
        { parent: mainWindow, skipPreview: true },
      );
      return {
        printed: outcome === "PRINTED",
        message:
          outcome === "PRINTED"
            ? "Informe enviado a imprimir. Verificá la salida del ticket."
            : "Impresión cancelada. No se imprimió nada.",
      };
    },
  );
  handleData("gastronomy:listPrinters", async () => {
    if (!mainWindow)
      throw new Error("La ventana principal no está disponible.");
    const printers = await paperInventory(await mainWindow.webContents.getPrintersAsync());
    return printers.map((printer) => ({
      name: printer.name,
      displayName: printer.displayName || printer.name,
      isDefault: Boolean(printer.isDefault),
      problem: printerProblem(printer),
      detectedPaperWidth: printer.detectedPaperWidth,
    }));
  });
  handleData(
    "gastronomy:testPrinter",
    async (
      _event,
      payload: {
        kind: "KITCHEN_ORDER" | "CUSTOMER_BILL";
        settings?: AppSettingsDto;
      },
    ) => {
      const { localRepository } = services();
      const settings = payload.settings ?? localRepository.getSettings();
      const profile =
        payload.kind === "KITCHEN_ORDER"
          ? settings.printing.kitchen
          : settings.printing.bill;
      const outcome = await printHtml(
        (effective) => printerTestHtml(payload.kind, settings, effective),
        { ...profile, copies: 1, feedLinesBeforeCut: Math.min(2, profile.feedLinesBeforeCut) },
        {
          parent: mainWindow,
        },
      );
      return {
        printed: outcome === "PRINTED",
        message:
          outcome === "PRINTED"
            ? "Prueba enviada al sistema de impresión. Verificá el papel en la impresora elegida."
            : "Impresión cancelada. No se imprimió nada.",
      };
    },
  );
  handleData(
    "gastronomy:retryPrint",
    async (_event, payload: { jobId: string }) => {
      const { appService } = services();
      if (activePrints.has(payload.jobId)) throw new Error("La comanda se está imprimiendo.");
      const job = appService.preparePrintRetry(payload);
      return executePrintJob(job.jobId, job.kind, job.previousStatus);
    },
  );
  handleData("gastronomy:confirmPrintReceived", (_event, input: { jobId: string }) => {
    if (activePrints.has(input.jobId)) throw new Error("Esta impresión sigue en curso. Esperá el resultado.");
    services().appService.confirmPrintReceived(input);
  });
  handleData(
    "gastronomy:exportSalesCsv",
    async (_event, filters?: import("@gastronomy/contracts").ReportFilters) => {
      const { appService } = services();
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Exportar ventas",
        defaultPath: `ventas-${new Date().toISOString().slice(0, 10)}.csv`,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (result.canceled || !result.filePath) return { path: null };
      await writeFile(
        result.filePath,
        `\uFEFF${appService.exportSalesCsv(filters)}`,
        "utf8",
      );
      return { path: result.filePath };
    },
  );
  const requireBackupAccess = () => {
    if (!currentUserHasPermission(services().localRepository, "settings.manage"))
      throw new Error("No tenés permiso para administrar copias de seguridad.");
  };
  const qrLedger = () => services().localRepository.qrPayments;
  const lab = isQrLab(process.env.GASTRONOMY_QR_LAB, app.isPackaged, app.getPath("userData"), tmpdir());
  qr = new MercadoPagoQr(qrLedger, electronSafeStorage,
    data => QRCode.toDataURL(data, { margin: 4, width: 360, errorCorrectionLevel: "M" }), undefined,
    lab ? testLab(async detail => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: "question", title: "Piloto QR · Solo pruebas",
        message: "¿Crear la caja de prueba en Mercado Pago?", detail,
        buttons: ["Cancelar", "Crear caja de prueba"], defaultId: 0, cancelId: 0,
      });
      return response === 1;
    }) : undefined);
  handleData("gastronomy:qrPanel", () => qrLedger().panel());
  handleData("gastronomy:getFiscalProfile", () => services().localRepository.getFiscalProfile());
  handleData("gastronomy:getFiscalVatRules", () => services().localRepository.getFiscalVatRules());
  handleData("gastronomy:saveFiscalVatRules", (_event, changes) => services().localRepository.saveFiscalVatRules(changes));
  const arcaTest = createArcaTest({
    profile: () => services().localRepository.getFiscalProfile(),
    directory: join(app.getPath("userData"), "arca-homologacion"),
    storage: {
      ...electronSafeStorage,
      isAvailable: () => safeStorage.isEncryptionAvailable() &&
        (process.platform !== "linux" || !["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend())),
    },
    saveCsrPath: async () => {
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: "Guardar solicitud pública para WSASS · Homologación",
        defaultPath: "Gastronomia-homologacion.csr",
        filters: [{ name: "Solicitud de certificado", extensions: ["csr"] }],
      });
      return result.canceled ? undefined : result.filePath;
    },
    selectCertPath: async () => {
      const result = await dialog.showOpenDialog(mainWindow!, {
        title: "Elegir certificado público de prueba y verificar en ARCA",
        filters: [{ name: "Certificado WSASS en formato PEM", extensions: ["crt", "pem", "cer"] }],
        properties: ["openFile"],
      });
      return result.canceled ? undefined : result.filePaths[0];
    },
  });
  handleData("gastronomy:arcaHomologation", (_event, input) => arcaTest(input));
  handleData("gastronomy:saveFiscalProfile", (_event, input) => services().localRepository.saveFiscalProfile(input));
  handleData("gastronomy:reviewFiscalOrder", (_event, input) => services().localRepository.reviewFiscalOrder(input));
  handleData("gastronomy:fiscalSimulation", (_event, input) => services().localRepository.fiscalSimulation(input));
  handleData("gastronomy:fiscalHistory", (_event, input) => services().localRepository.fiscalHistory(input));
  handleData("gastronomy:fiscalCredit", (_event, input) => services().localRepository.fiscalCredit(input));
  let previewingFiscalCopy = false;
  handleData("gastronomy:reprintFiscal", async (_event, input) => {
    if (previewingFiscalCopy) throw Error("Ya hay una copia abierta.");
    const repo = services().localRepository;
    const copy = repo.beginFiscalCopy(input.id);
    previewingFiscalCopy = true;
    let status: "PRINTED" | "CANCELED" | "FAILED" = "FAILED";
    try {
      const outcome = await printHtml(() => fiscalCopyHtml(copy), {
        ...repo.getSettings().printing.bill, mode: "SYSTEM_DIALOG", copies: 1,
      }, { parent: mainWindow, forcePreview: true });
      status = outcome === "PRINTED" ? "PRINTED" : "CANCELED";
      return { printed: outcome === "PRINTED" };
    } finally {
      previewingFiscalCopy = false;
      repo.finishFiscalCopy(copy.copyId, status);
    }
  });
  handleData("gastronomy:configureQr", (_event, input) => qr.configure(input));
  handleData("gastronomy:activeQr", (_event, input) => qr.active(input));
  handleData("gastronomy:startQr", (_event, input) => qr.start(input));
  handleData("gastronomy:checkQr", (_event, input) => qr.check(input));
  handleData("gastronomy:cancelQr", (_event, input) => qr.check(input, true));
  handleData("gastronomy:importQrReleases", (_event, input) =>
    qrLedger().importReleases(input?.report, input?.confirmFingerprint));
  handleData("gastronomy:getKitchenCircuit", (_event, input) =>
    services().localRepository.getKitchenCircuit(input));
  handleData("gastronomy:recordKitchenMilestone", (_event, input) =>
    services().localRepository.recordKitchenMilestone(input));
  handleData("gastronomy:getShiftDiagnostics", () => {
    const repo = services().localRepository;
    return readShiftDiagnostics({
      printing: async () => {
        if (!mainWindow) return null;
        const { kitchen, bill } = repo.getSettings().printing;
        const devices = await mainWindow.webContents.getPrintersAsync();
        return {
          kitchen: diagnosePrinter(kitchen, devices, true),
          bill: diagnosePrinter(bill, devices, false),
        };
      },
      mobile: () => ({
        ...waiterRelay.diagnostics(),
        waiterDevices: repo.listWaiterDevices("WAITER").length,
        cashierDevices: repo.listWaiterDevices("CASHIER").length,
      }),
      store: () => {
        const { state, lastSyncedAt } = webCommerce.status();
        return {
          registration: webSite!.status().state,
          sync: { state, lastSyncedAt },
          linked: !!webCommerce.getStoreId(),
        };
      },
      inbox: () => {
        const storeId = webCommerce.getStoreId();
        if (!storeId) return null;
        return {
          reception: webCommerce.inboxReception(),
          pendingCount: repo.countPendingWebOrders(storeId),
        };
      },
      backup: () => automaticBackups.status(),
    });
  });
  handleData("gastronomy:getAutomaticBackups", () => {
    requireBackupAccess();
    return automaticBackups.status();
  });
  handleData("gastronomy:configureAutomaticBackups", (_event, input) => {
    requireBackupAccess();
    return automaticBackups.configure({ daily: input?.daily, onClose: input?.onClose, keep: input?.keep });
  });
  handleData("gastronomy:chooseBackupDirectory", async () => {
    requireBackupAccess();
    const selection = await dialog.showOpenDialog(mainWindow!, {
      title: "Elegir carpeta para copias automáticas", properties: ["openDirectory", "createDirectory"],
    });
    requireBackupAccess();
    const current = await automaticBackups.status();
    const directory = selection.filePaths[0];
    if (selection.canceled || !directory) return current;
    return automaticBackups.configure({ ...current, directory });
  });
  handleData("gastronomy:runAutomaticBackup", () => {
    requireBackupAccess();
    return runBackup("manual");
  });
  handleData("gastronomy:createBackup", async () => {
    const { localRepository } = services();
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: "Crear copia de seguridad",
      defaultPath: `gastronomia-backup-${new Date().toISOString().replaceAll(":", "-").slice(0, 19)}.sqlite`,
      filters: [{ name: "Copia de seguridad", extensions: ["sqlite"] }],
    });
    if (result.canceled || !result.filePath) return { path: null };
    const normalizedPath = (path: string) =>
      process.platform === "win32"
        ? resolve(path).toLowerCase()
        : resolve(path);
    if (
      [databasePath, `${databasePath}-wal`, `${databasePath}-shm`].some(
        (path) => normalizedPath(path) === normalizedPath(result.filePath!),
      )
    )
      throw new Error(
        "Elegí otro archivo: no se puede usar la base en uso como destino de la copia.",
      );
    await createValidatedBackup(result.filePath, {
      backupTo: (path) => localRepository.backupTo(path),
      validate: (path) => SqliteGastronomyRepository.validateDatabase(path),
    });
    return { path: result.filePath };
  });
  const chooseBackupFile = async (title: string) => {
    const selection = await dialog.showOpenDialog(mainWindow!, {
      title,
      properties: ["openFile"],
      filters: [{ name: "Copia de seguridad", extensions: ["sqlite", "db"] }],
    });
    return selection.canceled ? null : selection.filePaths[0] ?? null;
  };
  // Never send raw SQLite diagnostics from a file chosen outside the POS to the renderer.
  const readCopy = <T>(path: string, read: (file: string) => T): T => {
    try { return read(path); }
    catch (error) {
      if (error instanceof Error && (error.name === "SqliteError" || error.message.includes("integrity_check")))
        throw new Error("No se pudo leer una copia íntegra de Gastronomía. Revisá la unidad o elegí otra copia.");
      throw error;
    }
  };
  const validateCopy = (path: string) => readCopy(path, SqliteGastronomyRepository.validateDatabase);
  const copyContents = (path: string) => readCopy(path, SqliteGastronomyRepository.readBackupContents);
  handleData("gastronomy:inspectBackup", async () => {
    requireBackupAccess();
    const source = await chooseBackupFile("Verificar copia sin restaurar");
    requireBackupAccess();
    if (!source) return null;
    return withStagedCopy({
      source, databasePath, validate: validateCopy,
    }, ({ stagedSource, fileName, modifiedAt, sizeBytes }) => ({
      fileName, modifiedAt: modifiedAt.toISOString(), sizeBytes,
      ...copyContents(stagedSource),
    }));
  });
  ipcMain.handle("gastronomy:restoreBackup", async (_event, input: unknown) => {
    const preUpdate = typeof input === "object" && input !== null &&
      "source" in input && input.source === "BEFORE_UPDATE" && "pin" in input;
    const pin = preUpdate ? input.pin : input;
    if (typeof pin !== "string") throw new Error("Solicitud de restauración no válida.");
    // The daily backup starts with the shift. Report the actionable blocker
    // instead of asking the operator to retry a restore that cannot succeed.
    // This is a rejection only; the exclusive checks below remain authoritative.
    if (pendingBackups && repository && licensing?.hasBusinessSession() &&
        currentUserHasPermission(repository, "settings.manage") && isCashSessionOpen(repository))
      throw new Error("Cerrá la caja antes de restaurar una copia de seguridad.");
    operationGate.beginRestore();
    try {
      licensing!.assertBusinessSession();
      const { localRepository } = services();
      // Validate only after acquiring the restore gate and before showing the
      // picker, so neither a concurrent cash-open nor an unauthorized chooser
      // can race into a database replacement.
      if (!currentUserHasPermission(localRepository, "settings.manage"))
        throw new Error("El operador no tiene permiso para restaurar una copia.");
      await localRepository.withPreparedUserPins({ authorizerPin: pin }, () =>
        localRepository.authorizeBackupRestore(pin),
      );
      let source: string;
      if (preUpdate) {
        if (!updateRecovery) throw new Error("La copia previa no está disponible.");
        source = await updateRecovery.restoreSource();
      } else {
        const file = await chooseBackupFile("Restaurar copia de seguridad");
        if (!file) return { path: null, restored: false };
        source = file;
      }
      const result = await restoreValidatedCopy({
        source,
        databasePath,
        backupTo: (path) => localRepository.backupTo(path),
        validate: validateCopy,
        // Keep diagnostics from our own safety snapshot distinct from a bad selected file.
        validateRecovery: (path) => SqliteGastronomyRepository.validateDatabase(path),
        confirm: async ({ stagedSource, fileName, modifiedAt }) => {
          const contents = copyContents(stagedSource);
          const date = (iso: string | null) => iso ? new Date(iso).toLocaleString("es-AR") : "sin registros";
          const choice = await dialog.showMessageBox(mainWindow!, {
            type: "warning",
            title: "Restaurar copia de seguridad",
            message: preUpdate ? "¿Volver a los datos anteriores a la actualización?" : "¿Restaurar esta copia?",
            detail: [
              `Archivo: ${fileName}`,
              `Última modificación del archivo: ${modifiedAt.toLocaleString("es-AR")}`,
              `Último cobro registrado: ${date(contents.lastPaymentAt)}`,
              `Último cierre: ${date(contents.lastClosedAt)}`,
              ...(contents.cashOpen ? ["Esta copia tiene una caja abierta. Revisá el turno antes de volver a cobrar."] : []),
              "",
              "Se reemplazará la información actual por los datos de esta copia. No se combinarán. Se guardará una copia de los datos actuales para poder recuperarlos.",
            ].join("\n"),
            buttons: ["Cancelar", "Restaurar copia"],
            defaultId: 0,
            cancelId: 0,
            noLink: true,
          });
          return choice.response === 1;
        },
        close: () => {
          repository?.close();
          repository = null;
          application = null;
        },
        open: () => {
          repository = new SqliteGastronomyRepository(databasePath, {
            seedStarterCatalog: shouldSeedStarterCatalog(),
            restoringBackup: true,
          });
          application = new GastronomyApplication(repository);
          waiterRelay.reset();
          waiterRelay.wake();
          webCommerce.invalidate();
        },
      });
      if (!result.restored) return { path: null, restored: false };
      // A failed acknowledgement must not report a completed restoration as failed.
      try {
        await dialog.showMessageBox(mainWindow!, {
          type: "info",
          title: "Copia restaurada",
          message: "Los datos de la copia ya están restaurados.",
          detail: `Antes de vender, revisá caja, últimos cobros y pedidos pendientes. No repitas cobros sin cotejar los comprobantes. Comprobá las impresoras y la carpeta de copias en esta PC.\n\nLos datos anteriores quedaron guardados en:\n${result.recoveryPath}\n\nPodés elegir ese archivo desde Restaurar copia si necesitás recuperarlos.`,
          buttons: ["Aceptar"],
          noLink: true,
        });
      } catch (error) {
        console.warn(
          "No se pudo mostrar la ubicación de la copia previa.",
          result.recoveryPath,
          error,
        );
      }
      return { path: source, restored: true };
    } finally {
      operationGate.endRestore();
    }
  });
}

async function createWindow() {
  const preload = join(__dirname, "preload.js");
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    ...(existsSync(appIconPath) ? { icon: appIconPath } : {}),
    backgroundColor: "#F5F7FA",
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: backgroundE2e ? false : undefined,
    },
  });
  const officialLinks = new Set([GASTRONOMY_PORTAL_URL, GASTRONOMY_REGISTER_URL, GASTRONOMY_RECOVER_URL, GASTRONOMY_SUBSCRIBE_URL]);
  // The POS uses in-page routing. Never navigate its privileged window to an
  // external document, including by following a server-side redirect.
  mainWindow.webContents.on("will-navigate", (event, url) => {
    // Reloading the currently loaded document (including a demo reset) is safe.
    const current = mainWindow?.webContents.getURL().split("#")[0];
    if (!current || url.split("#")[0] !== current) event.preventDefault();
  });
  mainWindow.webContents.on("will-redirect", (event) => event.preventDefault());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // External pages must never share the POS preload. Match full URLs.
    if (officialLinks.has(url)) {
      void shell.openExternal(url).catch((error) => {
        console.warn("No se pudo abrir el portal de Gastronomía.", error);
      });
    }
    return { action: "deny" };
  });
  mainWindow.once("ready-to-show", () => {
    if (!backgroundE2e) mainWindow?.show();
  });
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  mainWindow.on("close", (event) => {
    if (operationGate.installationInProgress && !updateQuitRequested) event.preventDefault();
  });
  const developmentUrl = process.env.GASTRONOMY_RENDERER_URL;
  if (developmentUrl) await mainWindow.loadURL(developmentUrl);
  else await mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
}

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (process.platform !== "darwin" || mainWindow || !application) return;
  void createWindow().catch((error) => {
    console.error("No se pudo reabrir Delta Nube Gastronomía", error);
  });
});

app.on("before-quit", (event) => {
  // Rehash and native process creation may still be running under the install gate.
  if (operationGate.installationInProgress && !updateQuitRequested) {
    event.preventDefault();
    return;
  }
  // NSIS can schedule quit before an async installer-spawn error is reported.
  // Never honor that delayed update quit after its admission lock was released.
  if (updateQuitRequested && (!operationGate.installationInProgress || updater?.getStatus().state !== "INSTALLING")) {
    updateQuitRequested = false;
    event.preventDefault();
    return;
  }
  if (pendingBackups) {
    event.preventDefault();
    quitAfterBackup = true;
    return;
  }
  if (dailyBackupTimer) clearInterval(dailyBackupTimer);
  if (updateTimer) clearInterval(updateTimer);
  if (waiterTimer) clearInterval(waiterTimer);
  waiterRelay.reset();
  if (webSyncTimer) clearInterval(webSyncTimer);
  if (webSiteTimer) clearInterval(webSiteTimer);
  if (updateStartupTimer) clearTimeout(updateStartupTimer);
  updater?.dispose();
  if (licensingTimer) clearInterval(licensingTimer);
  licensingTimer = null;
  repository?.close();
  repository = null;
});

app
  .whenReady()
  .then(async () => {
    // A packaged Mac app already has its multi-resolution ICNS in the app bundle.
    if (process.platform === "darwin" && !app.isPackaged && app.dock && existsSync(appIconPath))
      app.dock.setIcon(appIconPath);
    backgroundE2e = isBackgroundTest({
      flag: process.env.GASTRONOMY_E2E_BACKGROUND,
      isPackaged: app.isPackaged,
      userDataPath: app.getPath("userData"),
      tempRoot: tmpdir(),
    });
    if (!app.requestSingleInstanceLock()) {
      app.quit();
      return;
    }
    if (process.platform === "win32") {
      updateRecovery = new WindowsUpdateRecovery(app.getPath("userData"));
      await updateRecovery.initialize(app.getVersion());
    }
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          "Content-Security-Policy": [
            "default-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://localhost:5173 ws://localhost:5173",
          ],
        },
      });
    });
    databasePath = join(app.getPath("userData"), "gastronomy.sqlite");
    repository = new SqliteGastronomyRepository(databasePath, {
      seedStarterCatalog: shouldSeedStarterCatalog(),
    });
    application = new GastronomyApplication(repository);
    automaticBackups = new AutomaticBackups(app.getPath("userData"), (file) => createValidatedBackup(file, {
      backupTo: (path) => services().localRepository.backupTo(path),
      validate: (path) => SqliteGastronomyRepository.validateDatabase(path),
    }));
    const pilotLicenseOptions = await localPilotLicenseOptions({ enabled: process.env.GASTRONOMY_LOCAL_PILOT, hostedOrigin: process.env.GASTRONOMY_HOSTED_PILOT_ORIGIN, isPackaged: app.isPackaged, userDataPath: app.getPath("userData") });
    // This is set only after localPilotLicenseOptions has validated the explicit
    // unpackaged temporary profile and matching HTTPS hosted origin.
    hostedPilotMode = !app.isPackaged && process.env.GASTRONOMY_LOCAL_PILOT === "1" && !!process.env.GASTRONOMY_HOSTED_PILOT_ORIGIN && "config" in pilotLicenseOptions && !!pilotLicenseOptions.config;
    licensing = createDesktopLicensing({
      userDataPath: app.getPath("userData"),
      isPackaged: app.isPackaged,
      configPath: resolve(__dirname, "../licensing-config.json"),
      ...pilotLicenseOptions,
    });
    await licensing.initialize();
    webSite = new WebSiteProvisioning({ userDataPath: app.getPath("userData"), baseUrl: process.env.GASTRONOMY_WEB_PROVISION_URL ?? "https://pedidos.deltanubeweb.com", env: webCommerceEnv, safeStorage: electronSafeStorage, installationId: () => webInstallationId, onConfigured: () => { webCommerce.invalidate(); void pollWebCommerce(); } });
    await webSite.initialize();
    licensing.setWebSiteProvisioner({ provision: (ticket, signup) => webSite!.provision(ticket, signup), refreshAccess: (ticket) => webSite!.refreshAccess(ticket), getChoice: () => licensing?.hasBusinessSession() ? webSite!.selectedSignup() : null, selectChoice: (signup) => webSite!.select(signup), getStatus: () => licensing?.hasBusinessSession() ? webSite!.status() : {} });
    webInstallationId = (await licensing.getStatus()).installationId;
    if (!hasManualConnector && !hostedPilotMode) {
      const connector = new WaiterProvisioning({
        userDataPath: app.getPath("userData"), baseUrl: waiterOrigin, safeStorage: electronSafeStorage,
        installationId: () => webInstallationId, licenseId: () => licensing?.waiterIdentity()?.licenseId,
      });
      waiterProvisioning = connector;
      await connector.initialize().catch(() => { /* optional service; the local POS remains available */ });
      licensing.setWaiterProvisioner(async (ticket, identity) => {
        if (!licensing?.hasBusinessSession() || identity.installationId !== webInstallationId || identity.licenseId !== licensing.waiterIdentity()?.licenseId) return;
        // A previously configured shop keeps its working relay (and its paired phones).
        if (!connector.credential() && waiterRelayConfig(webCommerceEnv, webInstallationId)) return;
        const release = operationGate.enterOperation();
        try { await connector.provision(ticket); }
        finally { release(); }
      });
    }
    updater = await createUpdateRuntime({
      isPackaged: app.isPackaged,
      platform: process.platform,
      arch: process.arch,
      currentVersion: app.getVersion(),
      configPath: resolve(__dirname, "../updates-config.json"),
      resourcesPath: process.resourcesPath,
      appPath: resolve(process.execPath, "../../.."),
      userDataPath: app.getPath("userData"),
      onWindowsInstallerLaunched: () => {
        updateQuitRequested = true;
        app.quit();
      },
      onStatusChange: (status) => {
        if (status.state === "ERROR") operationGate.cancelInstall();
      },
    });
    // Preserve cash-bound access across PC restarts; report a closed cash too.
    waiterRelay.wake();
    waiterTimer = setInterval(() => { void waiterRelay.tick(); }, 1000);
    registerIpcHandlers();
    void scheduleBackup("daily");
    dailyBackupTimer = setInterval(() => { void scheduleBackup("daily"); }, 15 * 60_000);
    // Always run the lightweight scheduler: provisioned credentials can arrive after approval.
    webSyncTimer = setInterval(() => { void pollWebCommerce(); }, 15_000);
    void pollWebCommerce();
    webSiteTimer = setInterval(() => { void pollWebSiteProvisioning(); }, 15_000);
    if (app.isPackaged || process.env.GASTRONOMY_LOCAL_PILOT === "1") {
      void pollLicensing();
      licensingTimer = setInterval(() => { void pollLicensing(); }, 60_000);
    }
    await createWindow();
    await updateRecovery?.clearPending();
    if (updater.getStatus().state !== "DISABLED") {
      // Background failures never prevent startup, sales, printing or license checks.
      updateStartupTimer = setTimeout(() => { void updater?.check(); }, 30_000);
      updateTimer = setInterval(() => { void updater?.check(); }, 6 * 60 * 60_000);
    }
  })
  .catch(async (error) => {
    console.error("No se pudo iniciar Delta Nube Gastronomía", error);
    if (app.isPackaged && updateRecovery?.awaitingStartup) {
      try {
        if (await updateRecovery.guideFailedStart(options => dialog.showMessageBox(options))) app.relaunch();
      } catch { /* Do not trap an unsuccessful launch in a restart loop. */ }
    }
    app.quit();
  });
