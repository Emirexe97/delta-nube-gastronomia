export type QrState =
  | "CREATING"
  | "PENDING"
  | "PAID"
  | "TEST_APPROVED"
  | "CANCELED"
  | "EXPIRED"
  | "REJECTED";
export interface QrSettings {
  enabled: boolean;
  test: boolean;
  posId: string;
  sellerId: string;
}
export interface QrIntent {
  id: string;
  orderId: string;
  number: number;
  amountMinor: number;
  test: boolean;
  state: QrState;
  createdAt: string;
  remoteId: string | null;
  paymentRef: string | null;
  releasedAt: string | null;
  netMinor: number | null;
  qrImage?: string;
}
export type QrTarget = { orderId: string; intentId: string };
export type QrSetup = {
  enabled: boolean;
  posId: string;
  test: boolean;
  token?: string;
  confirmLive?: boolean;
};
export type QrReleaseSummary = {
  matched: number;
  duplicate: number;
  skipped: number;
  excluded: number;
  review: number;
  reviewOrders: number[];
  grossMinor: number;
  netMinor: number;
  fingerprint: string;
};
export interface QrPaymentsApi {
  qrPanel?(): Promise<{ settings: QrSettings; intents: QrIntent[] }>;
  configureQr?(input: QrSetup): Promise<QrSettings>;
  activeQr?(input: { orderId: string }): Promise<QrIntent | null>;
  startQr?(input: {
    orderId: string;
    version: number;
    amountMinor: number;
    test: boolean;
  }): Promise<QrIntent>;
  checkQr?(input: QrTarget & { recoverId?: string }): Promise<QrIntent>;
  cancelQr?(input: QrTarget): Promise<QrIntent>;
  importQrReleases?(input: {
    report: string;
    confirmFingerprint?: string;
  }): Promise<QrReleaseSummary>;
}
