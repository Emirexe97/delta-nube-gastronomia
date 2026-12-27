export type WaiterIssue = "network" | "box" | "busy" | "timeout" | "session" | "storage";
export interface WaiterContact {
  lastContactAt: string;
  pendingCount: number;
  lastIssue?: WaiterIssue;
  lastIssueAt?: string;
}

export interface WaiterDevice {
  allowCashierPayments?: boolean;
  allowTablePayments?: boolean;
  contact?: WaiterContact;
  id: string;
  name: string;
  /** null means valid until the current cash session closes or is revoked. */
  expiresAt: string | null;
}

export interface WaiterDeskStatus {
  configured: boolean;
  automaticEnrollment?: boolean;
  printerReady: boolean;
  sessions: WaiterDevice[];
  connectionError: string | null;
  relayLastCheckedAt?: string | null;
  relayFailed?: boolean;
}

export interface DelayedWaiterBatch {
  requestId: string;
  tableId: string;
  tableNumber: number;
  waiterName: string;
  submittedAt: string | null;
  receivedAt: string;
  status: string;
  lines: Array<{ productId: string; name: string; quantity: number; note?: string }>;
}

export interface WaiterBatchReceipt {
  requestId: string;
  orderId: string | null;
  printJobId: string | null;
  acceptedLineIds: string[];
  status: string;
  created: boolean;
}

export interface WaiterDeskApi {
  listDelayedWaiterBatches(): Promise<DelayedWaiterBatch[]>;
  confirmDelayedWaiterBatch(input: { requestId: string }): Promise<WaiterBatchReceipt>;
  rejectDelayedWaiterBatch(input: { requestId: string }): Promise<void>;
  getWaiterDeskStatus(input?: { mode?: "WAITER" | "CASHIER" }): Promise<WaiterDeskStatus>;
  issueWaiterQr(input: {
    waiterId: string;
    allowCashierPayments?: boolean;
    allowTablePayments?: boolean;
    mode?: "WAITER" | "CASHIER";
  }): Promise<{
    image: string;
    expiresAt: string;
    /** The same single-use invitation as the QR, only for cashier devices. */
    link?: string;
  }>;
  revokeWaiterDevice(input: { sessionId: string }): Promise<void>;
  onWaiterOrderChanged(callback: (notice?: string) => void): () => void;
}
