// Local review and simulation only. No fiscal issuance or remote credentials.
export type FiscalIssuer = "RESPONSABLE_INSCRIPTO" | "MONOTRIBUTO" | "EXENTO";
export type FiscalReceiver = FiscalIssuer | "CONSUMIDOR_FINAL";

export type FiscalVatCode =
  | "IVA_0"
  | "IVA_2_5"
  | "IVA_5"
  | "IVA_10_5"
  | "IVA_21"
  | "IVA_27"
  | "EXEMPT"
  | "NON_TAXED";
export interface FiscalVatRule {
  kind: "PRODUCT" | "MODIFIER" | "DELIVERY";
  id: string;
  name: string;
  group: string;
  code: FiscalVatCode | null;
}
export type FiscalVatChange = Pick<FiscalVatRule, "kind" | "id" | "code"> & {
  previous: FiscalVatCode | null;
};
export type FiscalVatPreview =
  | { status: "NOT_APPLICABLE" }
  | { status: "INCOMPLETE"; reasons: string[] }
  | {
      status: "CALCULATED";
      lines: {
        name: string;
        code: FiscalVatCode;
        grossMinor: number;
        discountMinor: number;
      }[];
      rates: { rateBps: number; netMinor: number; vatMinor: number }[];
      totalMinor: number;
      netMinor: number;
      vatMinor: number;
      exemptMinor: number;
      nonTaxedMinor: number;
      discountMinor: number;
    };

export interface FiscalProfile {
  enabled: boolean;
  taxpayerName: string;
  taxId: string;
  issuerTaxCondition: FiscalIssuer;
  pointOfSaleNumber: number;
}

export type FiscalReceiverDocument =
  "NONE" | "DNI" | "CUIL" | "CDI" | "CUIT" | "PASSPORT" | "FOREIGN_ID";
export interface FiscalReviewInput {
  depositMode?: "DEPOSIT" | "INCLUDE";
  orderId: string;
  version: number;
  receiver: FiscalReceiver;
  receiverTaxId?: string;
  receiverDocumentType?: FiscalReceiverDocument;
  receiverName?: string;
  receiverAddress?: string;
}

export interface FiscalReview {
  deposit?: {
    mode: "DEPOSIT" | "INCLUDE" | "BALANCE" | "CONFIRM";
    amountMinor: number;
    saleMinor: number;
    balanceMinor: number;
    originalSerial?: number;
  };
  discountMinor?: number;
  kind: "LOCAL_PREVIEW";
  taxpayerName: string;
  pointOfSaleNumber: number;
  issuerTaxCondition: FiscalIssuer;
  receiver: FiscalReceiver;
  suggestedClass: "A" | "B" | "C";
  amountMinor: number | null;
  vat: FiscalVatPreview | null;
  reviewReasons: string[];
  /** Opaque, session-bound approval of the local preview, never a fiscal authorization. */
  previewKey?: string;
}

export type FiscalScenario = "APPROVE" | "REJECT" | "OFFLINE" | "TIMEOUT";
export type FiscalSimulationState =
  "AUTHORIZED" | "REJECTED" | "PENDING" | "NOT_FOUND" | "MISMATCH";
export interface FiscalSimulation {
  stage: "DEPOSIT" | "SALE";
  id: string;
  orderId: string;
  orderNumber: number;
  invoiceClass: "A" | "B" | "C";
  pointOfSaleNumber: number;
  serial: number;
  state: FiscalSimulationState;
  scenario: FiscalScenario;
  amountMinor: number;
  createdAt: string;
  updatedAt: string;
}
export type FiscalSimulationRequest =
  | { action: "LIST"; orderId?: string; stage?: "DEPOSIT" | "SALE" }
  | {
      action: "SUBMIT";
      input: FiscalReviewInput;
      previewKey: string;
      scenario: FiscalScenario;
      retryOf?: string;
    }
  | { action: "CONSULT"; id: string };

export type ArcaTestRequest =
  | { action: "STATUS" | "HEALTH" }
  | { action: "EXPORT_CSR"; profileId: string; applicantTaxId: string }
  | { action: "CHECK"; profileId: string };

export interface ArcaTestStatus {
  environment: "HOMOLOGACION";
  profile: {
    id: string;
    taxpayerName: string;
    pointOfSaleNumber: number;
    hasRequest: boolean;
  } | null;
  outcome: "STATUS" | "CANCELED" | "SERVICE_OK" | "CSR_SAVED" | "CHECKED";
  result?: {
    checkedAt: string;
    activePoints: number[];
    checkedClasses: Array<"A" | "B" | "C">;
  };
}

import type { FiscalDocumentsApi } from "./fiscal-documents";
export interface FiscalPreviewApi extends FiscalDocumentsApi {
  fiscalSimulation?(
    request: FiscalSimulationRequest,
  ): Promise<FiscalSimulation[]>;
  getFiscalVatRules?(): Promise<FiscalVatRule[]>;
  saveFiscalVatRules?(changes: FiscalVatChange[]): Promise<FiscalVatRule[]>;
  arcaHomologation?(input: ArcaTestRequest): Promise<ArcaTestStatus>;
  getFiscalProfile?(): Promise<FiscalProfile | null>;
  saveFiscalProfile?(input: FiscalProfile): Promise<FiscalProfile>;
  reviewFiscalOrder?(input: FiscalReviewInput): Promise<FiscalReview>;
}
