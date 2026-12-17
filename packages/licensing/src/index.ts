import { sign, verify, createPrivateKey, createPublicKey, createHash } from "node:crypto";
export { POS_AI_INTENTS } from "./pos-ai-intents.js";
export {
  devicePublicKeyFingerprint,
  deviceProofMessage,
  signDeviceProof,
  verifyDeviceProof,
  type DeviceProof,
  type DeviceProofPurpose,
} from "./device-enrollment.js";

export const DAY_MS = 86_400_000;
export const GRACE_MS = 3 * DAY_MS;
export const VERIFICATION_INTERVAL_MS = 7 * DAY_MS;
/** Human cross-check only. Never use this shorthand to authorize a transfer. */
export function deviceSupportCode(installationId: string): string {
  const hash = createHash("sha256").update("pos-device:" + installationId).digest("hex").toUpperCase();
  return hash.slice(0, 4) + "-" + hash.slice(4, 8);
}
/** Public collection instructions, never proof of payment. Amounts are ARS cents/month. */
export interface TransferSettings {
  amountCents: number;
  holder: string;
  bank: string;
  alias: string | null;
  accountNumber: string | null;
}

export function isTransferSettings(value: unknown): value is TransferSettings {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const x = value as Record<string, unknown>;
  const label = (v: unknown) => typeof v === "string" && v.length >= 2 && v.length <= 120 &&
    v === v.trim() && !/[\p{Cc}\p{Cf}<>]/u.test(v);
  return Object.keys(x).length === 5 &&
    typeof x.amountCents === "number" && Number.isSafeInteger(x.amountCents) &&
    x.amountCents > 0 && x.amountCents <= 999_999_999_999 &&
    label(x.holder) && label(x.bank) &&
    (x.alias === null || (typeof x.alias === "string" && /[a-zA-Z0-9]/.test(x.alias) && /^[a-zA-Z0-9.-]{6,20}$/.test(x.alias))) &&
    (x.accountNumber === null || (typeof x.accountNumber === "string" && /[1-9]/.test(x.accountNumber) && /^\d{22}$/.test(x.accountNumber))) &&
    !!(x.alias || x.accountNumber);
}

export interface LicenseLease {
  schema: 1;
  product: "delta-nube-gastronomia";
  licenseId: string;
  installationId: string;
  businessName: string;
  issuedAt: string;
  paidThrough: string;
  graceUntil: string;
  trial?: { startedAt: string; endsAt: string };
  transferSettings?: TransferSettings;
  revision: number;
  status: "ACTIVE" | "SUSPENDED";
  transferred?: true;
}
export function parseLease(value: unknown): LicenseLease {
  if (!value || typeof value !== "object")
    throw new Error("Permiso de uso inválido.");
  const x = value as Record<string, unknown>;
  const id = (v: unknown) =>
    typeof v === "string" && /^[a-zA-Z0-9_-]{8,128}$/.test(v);
  const iso = (v: unknown) =>
    typeof v === "string" &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString() === v;
  if (
    x.schema !== 1 ||
    x.product !== "delta-nube-gastronomia" ||
    !id(x.licenseId) ||
    !id(x.installationId) ||
    typeof x.businessName !== "string" ||
    !x.businessName.trim() ||
    x.businessName.length > 160 ||
    (x.transferSettings !== undefined && !isTransferSettings(x.transferSettings)) ||
    !iso(x.issuedAt) ||
    !iso(x.paidThrough) ||
    !iso(x.graceUntil) ||
    !Number.isSafeInteger(x.revision) ||
    (x.revision as number) < 1 ||
    (x.transferred !== undefined && (x.transferred !== true || x.status !== "SUSPENDED")) ||
    !["ACTIVE", "SUSPENDED"].includes(String(x.status))
  )
    throw new Error("Permiso de uso inválido.");
  const lease = x as unknown as LicenseLease;
  if (x.trial !== undefined) {
    const trial = x.trial as Record<string, unknown>;
    const duration = trial && typeof trial === "object" && typeof trial.startedAt === "string" && typeof trial.endsAt === "string"
      ? Date.parse(trial.endsAt) - Date.parse(trial.startedAt)
      : NaN;
    // Accept historical 30-day leases and new 20-day leases during rollout.
    if (!trial || typeof trial !== "object" || typeof trial.startedAt !== "string" || typeof trial.endsAt !== "string" || !iso(trial.startedAt) || !iso(trial.endsAt) || ![20 * DAY_MS, 30 * DAY_MS].includes(duration) || lease.paidThrough !== trial.endsAt || lease.graceUntil !== trial.endsAt)
      throw new Error("Prueba gratuita inválida.");
  } else if (Date.parse(lease.graceUntil) !== Date.parse(lease.paidThrough) + GRACE_MS) {
    throw new Error("Período de gracia inválido.");
  }
  return lease;
}
/** Exact serialized bytes are signed; no secrets or private keys belong in the client. */
export function signLease(lease: LicenseLease, privateKeyPem: string): string {
  parseLease(lease);
  const key = createPrivateKey(privateKeyPem);
  if (key.asymmetricKeyType !== "ed25519")
    throw new Error("La clave debe ser Ed25519.");
  const payload = Buffer.from(JSON.stringify(lease)).toString("base64url");
  return `${payload}.${sign(null, Buffer.from(payload), key).toString("base64url")}`;
}
export function verifyLease(
  token: string,
  publicKeyPem: string,
  installationId: string,
): LicenseLease {
  if (
    typeof token !== "string" ||
    token.length > 8192 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)
  )
    throw new Error("Permiso de uso inválido.");
  const [payload, signature] = token.split(".") as [string, string];
  const key = createPublicKey(publicKeyPem);
  if (
    key.asymmetricKeyType !== "ed25519" ||
    !verify(
      null,
      Buffer.from(payload),
      key,
      Buffer.from(signature, "base64url"),
    )
  )
    throw new Error("La firma del permiso no es válida.");
  const lease = parseLease(
    JSON.parse(Buffer.from(payload, "base64url").toString("utf8")),
  );
  if (lease.installationId !== installationId)
    throw new Error("Este permiso pertenece a otra instalación.");
  return lease;
}
export function leaseAccess(
  lease: LicenseLease,
  nowMs: number,
): "ACTIVE" | "GRACE" | "EXPIRED" | "SUSPENDED" {
  if (lease.status === "SUSPENDED") return "SUSPENDED";
  if (nowMs < Date.parse(lease.paidThrough)) return "ACTIVE";
  return nowMs < Date.parse(lease.graceUntil) ? "GRACE" : "EXPIRED";
}
/** Read-only allowlist: unknown/new IPC methods fail closed after expiration. */
export function licenseAllowsMethod(
  method: string,
  canOperate: boolean,
): boolean {
  if (canOperate) return true;
  return new Set([
    "bootstrap",
    "getOrder",
    "getOrderPrintState",
    "getDeliveryHistory",
    "getDeliveryProjection",
    "getProductImage",
    "listCashSessionHistory",
    "listCashSessionHistoryPage",
    "getCashSessionReport",
    "getCashReportPaper",
    "getShiftAudit",
    "getShiftOrderAudit",
    "getDeliveryShipments",
    "searchCustomers",
    "searchCustomersPage",
    "getCustomerProfile",
    "listPurchases",
    "getFinanceReport",
    "getFinanceBooks",
    "getFinanceProductCosts",
    "getPriceBooks",
    "listFinanceExpenses",
    "listRecurringFinanceExpenses",
    "getUserPermissions",
    "getDetailedReport",
    "getOwnerExceptions",
    "getOwnerPace",
    "getDiningPerformance",
    "getAuditLog",
    "getDashboard",
    "exportSalesCsv",
    "createBackup",
    "inspectBackup",
    "getAutomaticBackups",
    "getShiftDiagnostics",
    "getKitchenCircuit",
    "restoreBackup",
    "listPrinters",
    "printCashSessionReport",
    "getLicenseStatus",
    "signInLicenseAccount",
    "activateLicense",
    "requestLicenseAccess",
    "refreshLicense",
  ]).has(method);
}
