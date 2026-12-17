import type {
  FiscalIssuer,
  FiscalProfile,
  FiscalReceiver,
  FiscalReceiverDocument,
  FiscalReview,
  FiscalReviewInput,
  OrderDto,
} from "@gastronomy/contracts";
import { previewVat, vatPortion, type FiscalVatSnapshots } from "./fiscal-vat";

const issuers: FiscalIssuer[] = [
  "MONOTRIBUTO",
  "EXENTO",
  "RESPONSABLE_INSCRIPTO",
];

function normalizedCuit(value: unknown, holder: string, type = "CUIT") {
  const error = "Revisá el " + type + " del " + holder + ".";
  if (
    typeof value !== "string" ||
    !/^(?:\d{11}|\d{2}-\d{8}-\d)$/.test(value.trim())
  )
    throw Error(error);
  const digits = value.trim().replaceAll("-", "");
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((n, w, i) => n + w * Number(digits[i]), 0);
  const expected = (11 - (sum % 11)) % 11;
  if (
    /^(\d)\1+$/.test(digits) ||
    Number(digits[10]) !== (expected === 10 ? 9 : expected)
  )
    throw Error(error);
  return digits;
}

// RG 5866/2026, art. 1, inc. f: inclusive threshold, expressed in ARS cents.
export const finalConsumerIdThresholdMinor = 1_000_000_000;

function receiverText(value: unknown, label: string, max: number) {
  if (typeof value !== "string" || /[\p{Cc}\p{Cf}]/u.test(value))
    throw Error("Revisá " + label + " del receptor.");
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length < 2 || text.length > max || !/\p{L}/u.test(text))
    throw Error("Revisá " + label + " del receptor.");
  return text;
}

// Returns the normalized identity only to the local domain. Never include this
// object in the IPC response, audit log, persisted intent or simulated receipt.
export function fiscalReceiverIdentity(
  input: FiscalReviewInput,
  totalMinor: number,
) {
  if (
    !issuers.includes(input.receiver as FiscalIssuer) &&
    input.receiver !== "CONSUMIDOR_FINAL"
  )
    throw Error("Elegí la condición fiscal del receptor.");
  const consumer = input.receiver === "CONSUMIDOR_FINAL";
  const type: FiscalReceiverDocument =
    input.receiverDocumentType === undefined
      ? consumer
        ? "NONE"
        : "CUIT"
      : input.receiverDocumentType;
  if (!consumer) {
    if (type !== "CUIT") throw Error("Ingresá el CUIT del receptor.");
    const number = normalizedCuit(input.receiverTaxId, "receptor");
    return {
      type,
      number,
      name: receiverText(input.receiverName, "el nombre o razón social", 120),
      address: receiverText(input.receiverAddress, "el domicilio", 180),
    };
  }
  if (input.receiverName !== undefined || input.receiverAddress !== undefined)
    throw Error("Volvé a elegir la condición del receptor.");
  if (type === "NONE") {
    if (
      !Number.isSafeInteger(totalMinor) ||
      totalMinor < 0 ||
      totalMinor >= finalConsumerIdThresholdMinor
    )
      throw Error(
        "Para este importe identificá al consumidor final con un documento.",
      );
    if (input.receiverTaxId !== undefined && input.receiverTaxId !== "")
      throw Error("Elegí el tipo de documento del receptor.");
    return { type, number: "" };
  }
  if (type === "CUIT" || type === "CUIL" || type === "CDI") {
    const number = normalizedCuit(input.receiverTaxId, "receptor", type);
    if (type === "CUIL" && !number.startsWith("2"))
      throw Error("Revisá el CUIL del receptor.");
    return { type, number };
  }
  const raw =
    typeof input.receiverTaxId === "string" ? input.receiverTaxId.trim() : "";
  if (
    type === "DNI" &&
    /^(?:\d{6,8}|\d{1,2}\.\d{3}\.\d{3})$/.test(raw) &&
    /[1-9]/.test(raw)
  )
    return { type, number: raw.replaceAll(".", "") };
  if (
    (type === "PASSPORT" || type === "FOREIGN_ID") &&
    /^[a-zA-Z0-9][a-zA-Z0-9-]{2,18}[a-zA-Z0-9]$/.test(raw) &&
    /[1-9a-zA-Z]/.test(raw)
  )
    return { type, number: raw.toUpperCase() };
  throw Error("Revisá el tipo y número de documento del receptor.");
}

// WSASS uses the personal CUIT of the person signing in, not the
// represented business. Only check local formatting, not ARCA registration.
export function normalizeWsassApplicant(value: unknown) {
  const taxId = normalizedCuit(value, "solicitante de WSASS");
  if (!taxId.startsWith("2"))
    throw Error(
      "Usá la CUIT personal con la que ingresás a WSASS, no la de la empresa.",
    );
  return taxId;
}

// Keep an explicit allowlist: settings are not a place to store certificates.
export function normalizeFiscalProfile(value: FiscalProfile): FiscalProfile {
  if (
    typeof value?.enabled !== "boolean" ||
    !issuers.includes(value.issuerTaxCondition)
  )
    throw Error("Elegí la condición fiscal del emisor.");
  const name =
    typeof value.taxpayerName === "string" ? value.taxpayerName.trim() : "";
  if (!name || name.length > 120 || /[\x00-\x1f]/.test(name))
    throw Error("Revisá la razón social del emisor.");
  const point = value.pointOfSaleNumber;
  if (!Number.isInteger(point) || point < 1 || point > 99999)
    throw Error("Ingresá un punto de venta entre 1 y 99999.");
  return {
    enabled: value.enabled,
    taxpayerName: name,
    taxId: normalizedCuit(value.taxId, "emisor"),
    issuerTaxCondition: value.issuerTaxCondition,
    pointOfSaleNumber: point,
  };
}

// Same domestic general-regime matrix as Delta Nube Tienda. It is a
// suggestion, not proof of the classes or legends authorized for this PV.
export function suggestInvoiceClass(
  issuer: FiscalIssuer,
  receiver: FiscalReceiver,
) {
  if (
    !issuers.includes(issuer) ||
    (receiver !== "CONSUMIDOR_FINAL" && !issuers.includes(receiver))
  )
    throw Error("Elegí las condiciones fiscales del emisor y del receptor.");
  if (issuer !== "RESPONSABLE_INSCRIPTO") return "C";
  return receiver === "EXENTO" || receiver === "CONSUMIDOR_FINAL" ? "B" : "A";
}

export function reviewFiscalOrder(
  profile: FiscalProfile,
  order: OrderDto,
  input: FiscalReviewInput,
  snapshots?: FiscalVatSnapshots,
  priorDeposit?: { serial: number },
): FiscalReview {
  if (!profile.enabled) throw Error("La preparación fiscal está desactivada.");
  if (
    input.orderId !== order.id ||
    !Number.isSafeInteger(input.version) ||
    input.version !== order.version
  )
    throw Error("El pedido cambió. Volvé a abrirlo para revisar la factura.");
  const advance = input.depositMode === "DEPOSIT";
  if (
    input.depositMode !== undefined &&
    (!["INCLUDE", "DEPOSIT"].includes(input.depositMode) ||
      !order.depositMinor ||
      priorDeposit)
  )
    throw Error("Revisá cómo se facturó la seña.");
  if (
    order.lifecycleStatus !== "CONFIRMED" ||
    order.operationalStatus === "CANCELLED" ||
    (advance
      ? !["UNPAID", "PARTIALLY_PAID"].includes(order.paymentStatus) ||
        order.paidMinor >= order.totalMinor
      : order.paymentStatus !== "PAID" ||
        order.paidMinor !== order.totalMinor) ||
    !order.items.length
  )
    throw Error(
      "Solo se pueden revisar pedidos confirmados, cobrados y no cancelados.",
    );
  const suggestedClass = suggestInvoiceClass(
    profile.issuerTaxCondition,
    input.receiver,
  );
  const saleMinor = order.totalMinor + order.depositMinor;
  fiscalReceiverIdentity(input, saleMinor);

  const reviewReasons: string[] = [];
  const deposit: FiscalReview["deposit"] =
    order.depositMinor > 0
      ? {
          mode: priorDeposit ? "BALANCE" : (input.depositMode ?? "CONFIRM"),
          amountMinor: order.depositMinor,
          saleMinor,
          balanceMinor: order.totalMinor,
          ...(priorDeposit ? { originalSerial: priorDeposit.serial } : {}),
        }
      : undefined;
  if (deposit?.mode === "CONFIRM")
    reviewReasons.push("Confirmá si la seña sigue sin facturar.");
  if (priorDeposit && (!deposit || !order.totalMinor))
    reviewReasons.push("No queda saldo para facturar.");
  if (order.deliveryFeeMinor > 0 && order.deliveryFeeBelongsToDriver !== false)
    reviewReasons.push("Revisá a quién corresponde facturar el envío.");
  if (
    order.payments.some((p) => p.status !== "ACTIVE" || p.refundedMinor !== 0)
  )
    reviewReasons.push("Hay devoluciones. Revisá los comprobantes anteriores.");
  if (order.payments.some((p) => p.methodCode === "ACCOUNT"))
    reviewReasons.push(
      "Hay un cargo en cuenta corriente. Revisá la operación.",
    );
  // Payment allocations may include change. Never use cash received,
  // the net QR settlement or just the last payment as the sale total.
  const subtotal = order.items.reduce((sum, i) => sum + i.lineTotalMinor, 0);
  const allocated =
    order.payments.reduce((sum, p) => sum + p.amountMinor, 0) -
    (order.changeAmountMinor ?? 0);
  if (
    ![
      order.totalMinor,
      order.depositMinor,
      order.discountMinor,
      order.deliveryFeeMinor,
      order.paidMinor,
      saleMinor,
      subtotal,
    ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    saleMinor <= 0 ||
    subtotal !== order.subtotalMinor ||
    subtotal +
      order.deliveryFeeMinor -
      order.discountMinor -
      order.depositMinor !==
      order.totalMinor ||
    allocated !== order.paidMinor
  )
    reviewReasons.push(
      "Revisá la composición del total y los cobros del pedido.",
    );
  const amountMinor = advance
    ? order.depositMinor
    : priorDeposit
      ? order.totalMinor
      : saleMinor;
  let vat: FiscalReview["vat"] = null;
  if (!reviewReasons.length) {
    vat =
      suggestedClass === "C"
        ? { status: "NOT_APPLICABLE" }
        : previewVat(
            { ...order, depositMinor: 0, totalMinor: saleMinor },
            snapshots,
          );
    if (deposit?.mode === "DEPOSIT" || deposit?.mode === "BALANCE")
      vat = vatPortion(vat, order.depositMinor, deposit.mode);
  }
  const discounts =
    order.discountMinor +
    order.items.reduce((sum, i) => sum + i.discountMinorSnapshot, 0);
  return {
    kind: "LOCAL_PREVIEW",
    ...(deposit ? { deposit } : {}),
    ...(discounts > 0 && !advance ? { discountMinor: discounts } : {}),
    taxpayerName: profile.taxpayerName,
    issuerTaxCondition: profile.issuerTaxCondition,
    pointOfSaleNumber: profile.pointOfSaleNumber,
    receiver: input.receiver,
    suggestedClass,
    amountMinor: reviewReasons.length ? null : amountMinor,
    vat,
    reviewReasons,
  };
}
