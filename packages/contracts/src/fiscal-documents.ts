import type { FiscalSimulationState } from "./fiscal-preview";
export type FiscalAccess =
  "fiscal.history" | "fiscal.simulate" | "fiscal.reprint" | "fiscal.credit";
export type FiscalCreditReason = "RETURN" | "PRICE" | "CANCEL";
export interface FiscalHistoryInput {
  query?: string;
  filter?: "ALL" | "APPROVED" | "CREDIT" | "PENDING" | "REJECTED";
  from?: string;
  to?: string;
  offset?: number;
}
export interface FiscalDocument {
  stage?: "DEPOSIT" | "SALE";
  depositSerial?: number | null;
  id: string;
  kind: "INVOICE" | "CREDIT";
  state: FiscalSimulationState;
  orderNumber: number;
  invoiceClass: "A" | "B" | "C";
  point: number;
  serial: number;
  amountMinor: number;
  creditedMinor: number;
  createdAt: string;
  reason: FiscalCreditReason | null;
  originalId: string | null;
  originalSerial: number | null;
  copies: number;
}
export interface FiscalCreditInput {
  invoiceId: string;
  expectedBalanceMinor: number;
  amountMinor: number;
  reason: FiscalCreditReason;
  requestId: string;
}
export interface FiscalCopyData {
  document: FiscalDocument;
  snapshot: {
    issuer: string;
    items: { name: string; quantity: number; totalMinor: number }[];
    discountMinor: number;
    deliveryMinor: number;
    vatMinor: number | null;
    deposit?: import("./fiscal-preview").FiscalReview["deposit"];
    lineDiscountMinor?: number;
    rates?: { rateBps: number; netMinor: number; vatMinor: number }[];
    exemptMinor?: number;
    nonTaxedMinor?: number;
  } | null;
}
export interface FiscalDocumentsApi {
  fiscalHistory?(
    input: FiscalHistoryInput,
  ): Promise<{ rows: FiscalDocument[]; more: boolean }>;
  fiscalCredit?(input: FiscalCreditInput): Promise<FiscalDocument>;
  reprintFiscal?(input: { id: string }): Promise<{ printed: boolean }>;
}
