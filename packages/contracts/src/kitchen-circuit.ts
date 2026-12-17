/** A driver's successful response is not a physical receipt or a kitchen acknowledgement. */
export type KitchenMilestone = "ARRIVAL" | "ACK" | "CUT";
export type KitchenMarkInput = {
  cashSessionId: string;
  jobId: string;
  milestone: KitchenMilestone;
};
export type KitchenTimingRow = {
  jobId: string;
  orderNumber: number;
  sequence: number;
  scope: "FULL" | "ADDED" | "CHANGES";
  status: "QUEUED" | "RECOVERING" | "PRINTED" | "FAILED";
  confirmedAt: string | null;
  queuedAt: string;
  driverAt: string | null;
  arrivedAt: string | null;
  acknowledgedAt: string | null;
  interruptedAt: string | null;
  interruption: "REPORTED" | "MANUAL" | "RETRY" | "FAILED" | null;
  invalidTime: boolean;
};
export type KitchenStats = {
  samples: number;
  p50Ms: number | null;
  p95Ms: number | null;
};
export type KitchenSession = {
  id: string;
  number: number;
  businessDate: string;
  status: "OPEN" | "CLOSED";
};
export type KitchenCircuit = {
  sessions: KitchenSession[];
  session: KitchenSession | null;
  rows: KitchenTimingRow[];
  reprints: number;
  stages: {
    confirmationToQueue: KitchenStats;
    queueToDriver: KitchenStats;
    driverToArrival: KitchenStats;
    confirmationToArrival: KitchenStats;
    arrivalToAck: KitchenStats;
    confirmationToAck: KitchenStats;
  };
};
