import type Database from "better-sqlite3-multiple-ciphers";
import type {
  KitchenCircuit,
  KitchenMarkInput,
  KitchenSession,
  KitchenStats,
  KitchenTimingRow,
} from "@gastronomy/contracts";

type Db = InstanceType<typeof Database>;
type Raw = Omit<
  KitchenTimingRow,
  "driverAt" | "invalidTime" | "interruption"
> & {
  resolvedAt: string | null;
  manual: number;
  reported: number;
  retried: number;
  reprint: number;
};

// Each document has its own clock. Read the original job, not orders.printed_at
// (which can belong to a customer bill), nor the last 100 jobs in bootstrap.
function jobs(db: Db, sessionId: string, jobId?: string): Raw[] {
  return db
    .prepare(
      `
    SELECT p.id AS jobId, COALESCE(o.shift_number,o.number) AS orderNumber,
      (SELECT count(*) FROM print_jobs prior WHERE prior.order_id=o.id
       AND prior.kind='KITCHEN_ORDER' AND prior.rowid<=p.rowid) AS sequence,
      CASE WHEN json_valid(p.kitchen_snapshot_json)
        THEN COALESCE(json_extract(p.kitchen_snapshot_json,'$.order.kitchenPrintScope'),'FULL')
        ELSE 'FULL' END AS scope,
      COALESCE(CASE WHEN json_valid(p.kitchen_snapshot_json)
        THEN json_extract(p.kitchen_snapshot_json,'$.order.isReprint') END,
        EXISTS (SELECT 1 FROM print_jobs prior WHERE prior.order_id=o.id
          AND prior.kind='KITCHEN_ORDER' AND prior.status='PRINTED' AND prior.rowid<p.rowid)) AS reprint,
      p.status, o.confirmed_at AS confirmedAt, p.created_at AS queuedAt, p.printed_at AS resolvedAt,
      MIN(CASE WHEN e.event_type='KitchenPaperArrived' THEN e.occurred_at END) AS arrivedAt,
      MIN(CASE WHEN e.event_type='KitchenAcknowledged' THEN e.occurred_at END) AS acknowledgedAt,
      MIN(CASE WHEN e.event_type='KitchenInterrupted' THEN e.occurred_at
        WHEN e.event_type='PrintAttemptResolved' AND json_valid(e.payload_json)
          THEN CASE WHEN json_extract(e.payload_json,'$.status')='FAILED' THEN e.occurred_at END
        END) AS interruptedAt,
      MAX(CASE WHEN e.event_type='KitchenInterrupted' THEN 1 ELSE 0 END) AS reported,
      MAX(CASE WHEN e.event_type='PrintAttemptResolved' AND json_valid(e.payload_json)
        THEN COALESCE(json_extract(e.payload_json,'$.confirmedByOperator'),0) ELSE 0 END) AS manual,
      (p.attempts>1 OR p.status='RECOVERING' OR p.last_error IS NOT NULL OR
       MAX(CASE WHEN e.event_type='PrintAttemptResolved' AND json_valid(e.payload_json)
         THEN COALESCE(json_extract(e.payload_json,'$.recovered'),0) ELSE 0 END)) AS retried
    FROM orders o JOIN print_jobs p ON p.order_id=o.id AND p.kind='KITCHEN_ORDER'
    LEFT JOIN domain_events e ON e.aggregate_type='PrintJob' AND e.aggregate_id=p.id
    WHERE o.cash_session_created_id=@sessionId ${jobId ? "AND p.id=@jobId" : ""}
    GROUP BY p.id ORDER BY p.rowid DESC
  `,
    )
    .all(jobId ? { sessionId, jobId } : { sessionId }) as Raw[];
}

function toTiming(raw: Raw, now: number): KitchenTimingRow {
  const { resolvedAt, manual, reported, retried, reprint, ...row } = raw;
  // An addition or a modification isn't a second confirmation of the order.
  if (row.sequence !== 1 || row.scope === "CHANGES") row.confirmedAt = null;
  const interruption = reported
    ? "REPORTED"
    : manual
      ? "MANUAL"
      : row.status === "FAILED"
        ? "FAILED"
        : retried
          ? "RETRY"
          : null;
  const times = [
    row.confirmedAt,
    row.queuedAt,
    resolvedAt,
    row.arrivedAt,
    row.acknowledgedAt,
  ]
    .filter((at): at is string => at !== null)
    .map((at) => Date.parse(at));
  const invalidTime =
    times.some(
      (at, i) =>
        !Number.isFinite(at) || at > now || (i > 0 && at < times[i - 1]!),
    ) ||
    (row.status === "PRINTED" && !resolvedAt) ||
    (!!row.acknowledgedAt && !row.arrivedAt);
  return {
    ...row,
    driverAt: manual ? null : resolvedAt,
    interruption,
    invalidTime,
  };
}

export function kitchenStages(
  rows: KitchenTimingRow[],
): KitchenCircuit["stages"] {
  const regular = rows.filter(
    (r) => r.status === "PRINTED" && !r.interruption && !r.invalidTime,
  );
  type Time =
    "confirmedAt" | "queuedAt" | "driverAt" | "arrivedAt" | "acknowledgedAt";
  function stats(from: Time, to: Time): KitchenStats {
    const samples: number[] = [];
    for (const row of regular) {
      const start = row[from],
        end = row[to];
      if (!start || !end) continue;
      const elapsed = Date.parse(end) - Date.parse(start);
      if (Number.isFinite(elapsed) && elapsed >= 0) samples.push(elapsed);
    }
    samples.sort((a, b) => a - b);
    // Same nearest-rank convention as the existing SQLite benchmarks.
    const rank = (p: number) =>
      samples[Math.ceil(samples.length * p) - 1] ?? null;
    return { samples: samples.length, p50Ms: rank(0.5), p95Ms: rank(0.95) };
  }
  return {
    confirmationToQueue: stats("confirmedAt", "queuedAt"),
    queueToDriver: stats("queuedAt", "driverAt"),
    driverToArrival: stats("driverAt", "arrivedAt"),
    confirmationToArrival: stats("confirmedAt", "arrivedAt"),
    arrivalToAck: stats("arrivedAt", "acknowledgedAt"),
    confirmationToAck: stats("confirmedAt", "acknowledgedAt"),
  };
}

export function readKitchenCircuit(db: Db, sessionId?: string): KitchenCircuit {
  const sessions = db
    .prepare(
      `SELECT id, number, business_date AS businessDate, status
    FROM cash_sessions ORDER BY status='OPEN' DESC, opened_at DESC, rowid DESC LIMIT 30`,
    )
    .all() as KitchenSession[];
  const session =
    sessionId === undefined
      ? (sessions[0] ?? null)
      : (sessions.find((s) => s.id === sessionId) ?? null);
  if (sessionId !== undefined && !session)
    throw new Error("El turno no está disponible.");
  const all = session ? jobs(db, session.id) : [];
  const now = Date.now();
  const rows = all
    .filter((raw) => !raw.reprint)
    .map((raw) => toTiming(raw, now));
  return {
    sessions,
    session,
    rows,
    reprints: all.length - rows.length,
    stages: kitchenStages(rows),
  };
}

// Called under BEGIN IMMEDIATE. Checking the existing local event before the
// append also makes a repeat after a lost IPC response a no-op.
export function kitchenAction(
  db: Db,
  input: KitchenMarkInput,
  sessionId: string,
) {
  if (
    input?.cashSessionId !== sessionId ||
    typeof input.jobId !== "string" ||
    !input.jobId
  )
    throw new Error("La comanda no corresponde al turno abierto.");
  const job = jobs(db, sessionId, input.jobId)[0];
  if (!job || job.reprint || job.status !== "PRINTED")
    throw new Error(
      "Seleccioná una comanda original con envío resuelto en este turno.",
    );
  const row = toTiming(job, Date.now());
  if (input.milestone === "CUT")
    return row.interruption ? null : "KitchenInterrupted";
  if (row.invalidTime)
    throw new Error("Revisá el reloj antes de registrar la recepción.");
  if (input.milestone === "ARRIVAL")
    return row.arrivedAt ? null : "KitchenPaperArrived";
  if (input.milestone === "ACK") {
    if (!row.arrivedAt)
      throw new Error("Registrá primero que el papel llegó a cocina.");
    return row.acknowledgedAt ? null : "KitchenAcknowledged";
  }
  throw new Error("La marca de cocina no es válida.");
}
