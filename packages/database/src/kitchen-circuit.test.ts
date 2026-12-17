import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { KitchenMilestone, KitchenTimingRow } from "@gastronomy/contracts";
import { configuredTestRepository } from "./configured-test-repository";
import { kitchenStages } from "./kitchen-circuit";

function fixture() {
  const path = join(tmpdir(), "kitchen-circuit-" + randomUUID() + ".sqlite");
  const open = () =>
    configuredTestRepository(path, {
      adminPin: "2468",
      seedStarterCatalog: true,
    });
  const repo = open();
  const cashSessionId = repo.openCashSession({ openingAmountMinor: 0 }).id;
  const order = repo.createOrder({
    type: "TAKEAWAY",
    customerName: "Prueba",
    customerPhone: "11 1234-0000",
  });
  repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
  repo.confirmOrder({ orderId: order.id });
  const mark = (jobId: string, milestone: KitchenMilestone) =>
    repo.recordKitchenMilestone({ cashSessionId, jobId, milestone });
  return {
    repo,
    cashSessionId,
    orderId: order.id,
    mark,
    open,
    close() {
      if (repo.db.open) repo.close();
      for (const suffix of ["", "-wal", "-shm"])
        rmSync(path + suffix, { force: true });
    },
  };
}

test("driver, paper and human OK are independent, ordered and idempotent across restart", () => {
  const f = fixture();
  const { repo, orderId, mark, cashSessionId } = f;
  try {
    const bill = repo.queuePrint(orderId, "CUSTOMER_BILL").jobId;
    repo.markPrintJob(bill, "PRINTED");
    assert.throws(() => mark(bill, "ARRIVAL"), /original/);
    assert.equal(repo.getKitchenCircuit().rows.length, 0);
    const id = repo.queuePrint(orderId, "KITCHEN_ORDER").jobId;
    assert.throws(() => mark(id, "ARRIVAL"), /resuelto/);
    repo.markPrintJob(id, "PRINTED");
    const original = repo.getOrder(orderId);
    const initial = repo.getKitchenCircuit();
    assert.equal(initial.stages.queueToDriver.samples, 1);
    assert.equal(initial.stages.confirmationToArrival.p95Ms, null);
    assert.equal(initial.stages.arrivalToAck.samples, 0);
    assert.throws(() => mark(id, "ACK"), /primero/);
    assert.throws(() => mark(id, "XYZ" as KitchenMilestone), /no es válida/);
    assert.throws(
      () =>
        repo.recordKitchenMilestone({
          cashSessionId: "wrong",
          jobId: id,
          milestone: "CUT",
        }),
      /turno/,
    );
    mark(id, "ARRIVAL");
    mark(id, "ARRIVAL");
    assert.equal(repo.getKitchenCircuit().stages.arrivalToAck.samples, 0);
    mark(id, "ACK");
    mark(id, "ACK");
    assert.equal(
      repo.db
        .prepare(
          "SELECT count(*) FROM domain_events WHERE aggregate_type='PrintJob' AND aggregate_id=? AND event_type LIKE 'Kitchen%'",
        )
        .pluck()
        .get(id),
      2,
    );
    assert.equal(
      repo.db
        .prepare("SELECT count(*) FROM audit_log WHERE entity_id=?")
        .pluck()
        .get(id),
      0,
    );
    assert.deepEqual(repo.getOrder(orderId), original);
    const saved = repo.getKitchenCircuit();
    assert.equal(saved.stages.confirmationToAck.samples, 1);
    assert.equal(saved.stages.confirmationToArrival.samples, 1);
    assert.equal(saved.stages.arrivalToAck.samples, 1);
    repo.close();
    const reopened = f.open();
    try {
      assert.deepEqual(reopened.getKitchenCircuit({ cashSessionId }), saved);
    } finally {
      reopened.close();
    }
  } finally {
    f.close();
  }
});

test("reprints and bills are excluded; additions have their own clock, cuts remove all their samples", () => {
  const f = fixture();
  const { repo, orderId, mark } = f;
  try {
    const first = repo.queuePrint(orderId, "KITCHEN_ORDER").jobId;
    repo.markPrintJob(first, "PRINTED");
    mark(first, "ARRIVAL");
    mark(first, "ACK");
    const copy = repo.queuePrint(orderId, "KITCHEN_ORDER").jobId;
    repo.markPrintJob(copy, "PRINTED");
    assert.throws(() => mark(copy, "ARRIVAL"), /original/);
    repo.addOrderItem({ orderId, productId: "starter-emp-carne" });
    const extra = repo.queuePrint(orderId, "KITCHEN_ORDER", "ADDED").jobId;
    repo.markPrintJob(extra, "PRINTED");
    mark(extra, "ARRIVAL");
    mark(extra, "ACK");
    const report = repo.getKitchenCircuit();
    assert.equal(report.reprints, 1);
    assert.equal(report.rows.length, 2);
    assert.equal(report.rows[0]?.confirmedAt, null);
    assert.equal(report.stages.confirmationToArrival.samples, 1);
    assert.equal(report.stages.arrivalToAck.samples, 2);
    mark(first, "CUT");
    mark(first, "CUT");
    const after = repo.getKitchenCircuit();
    assert.equal(
      after.rows.find((row) => row.jobId === first)?.interruption,
      "REPORTED",
    );
    assert.ok(after.rows.find((row) => row.jobId === first)?.interruptedAt);
    assert.equal(after.stages.arrivalToAck.samples, 1);
    assert.equal(after.stages.confirmationToQueue.samples, 0);
    assert.equal(after.stages.confirmationToAck.p50Ms, null);
  } finally {
    f.close();
  }
});

for (const mode of ["manual", "retry", "interrupted"] as const) {
  test("does not treat recovery as a normal driver response: " + mode, () => {
    const f = fixture();
    const { repo, orderId, mark } = f;
    try {
      const id = repo.queuePrint(orderId, "KITCHEN_ORDER").jobId;
      if (mode !== "interrupted") {
        repo.markPrintJob(id, "FAILED", "offline");
        assert.equal(repo.getKitchenCircuit().rows[0]?.interruption, "FAILED");
      }
      if (mode === "manual") repo.confirmPrintReceived(id);
      else {
        repo.preparePrintRetry(id);
        repo.markPrintJob(id, "PRINTED");
      }
      const before = repo.getKitchenCircuit().rows[0]!;
      assert.equal(before.interruption, mode === "manual" ? "MANUAL" : "RETRY");
      if (mode === "manual") assert.equal(before.driverAt, null);
      assert.equal(before.arrivedAt, null);
      mark(id, "ARRIVAL");
      mark(id, "ACK");
      const result = repo.getKitchenCircuit();
      assert.ok(result.rows[0]?.acknowledgedAt);
      for (const metric of Object.values(result.stages))
        assert.equal(metric.samples, 0);
    } finally {
      f.close();
    }
  });
}

test("a closed shift stays readable, a late click cannot mark the next one", () => {
  const f = fixture();
  const { repo, orderId, cashSessionId, mark } = f;
  try {
    const id = repo.queuePrint(orderId, "KITCHEN_ORDER").jobId;
    repo.markPrintJob(id, "PRINTED");
    mark(id, "ARRIVAL");
    const amountMinor = repo.getOrder(orderId).totalMinor;
    repo.payOrder({ orderId, payments: [{ methodCode: "CASH", amountMinor }] });
    repo.updateOrderStatus(orderId, "DELIVERED");
    repo.closeCashSession({ countedAmountMinor: amountMinor });
    assert.equal(repo.getKitchenCircuit().session?.status, "CLOSED");
    assert.throws(() => mark(id, "ACK"), /caja/);
    const next = repo.openCashSession({ openingAmountMinor: 0 });
    assert.equal(repo.getKitchenCircuit().rows.length, 0);
    assert.throws(() => mark(id, "ACK"), /turno/);
    assert.throws(
      () =>
        repo.recordKitchenMilestone({
          cashSessionId: next.id,
          jobId: id,
          milestone: "ARRIVAL",
        }),
      /original/,
    );
    assert.equal(
      repo.getKitchenCircuit({ cashSessionId }).rows[0]?.acknowledgedAt,
      null,
    );
  } finally {
    f.close();
  }
});

test("the entire shift is measured, without the bootstrap limit; impossible clock order is flagged", () => {
  const f = fixture();
  try {
    const { repo, orderId } = f;
    const job = repo.queuePrint(orderId, "KITCHEN_ORDER").jobId;
    repo.markPrintJob(job, "PRINTED");
    repo.db
      .prepare(
        "UPDATE print_jobs SET printed_at='2000-01-01T00:00:00Z' WHERE id=?",
      )
      .run(job);
    const insert = repo.db
      .prepare(`INSERT INTO print_jobs(id,order_id,kind,status,created_at,printed_at,kitchen_snapshot_json)
      SELECT ?,order_id,kind,status,created_at,created_at,? FROM print_jobs WHERE id=?`);
    for (let i = 1; i <= 105; i++)
      insert.run(
        "test-" + i,
        JSON.stringify({
          order: { kitchenPrintScope: "ADDED", isReprint: false },
        }),
        job,
      );
    const report = repo.getKitchenCircuit();
    assert.equal(report.rows.length, 106);
    assert.equal(report.stages.queueToDriver.samples, 105);
    assert.equal(
      report.rows.find((row) => row.jobId === job)?.invalidTime,
      true,
    );
    assert.throws(() => f.mark(job, "ARRIVAL"), /reloj/);
  } finally {
    f.close();
  }
});

test("nearest-rank percentiles use each stage's own sample and preserve zero", () => {
  const date = (ms: number) => new Date(ms).toISOString();
  const rows: KitchenTimingRow[] = Array.from({ length: 20 }, (_, i) => ({
    jobId: "job-" + i,
    orderNumber: i + 1,
    sequence: 1,
    scope: "FULL",
    status: "PRINTED",
    confirmedAt: date(0),
    queuedAt: date(10),
    driverAt: date(100),
    arrivedAt: date(200 + i * 100),
    acknowledgedAt: i === 0 ? date(200) : null,
    interruption: null,
    interruptedAt: null,
    invalidTime: false,
  }));
  const s = kitchenStages(rows.reverse());
  assert.deepEqual(s.confirmationToArrival, {
    samples: 20,
    p50Ms: 1100,
    p95Ms: 2000,
  });
  assert.deepEqual(s.arrivalToAck, { samples: 1, p50Ms: 0, p95Ms: 0 });
  assert.equal(s.confirmationToQueue.p95Ms, 10);
  assert.equal(s.driverToArrival.p50Ms, 1000);
  assert.equal(s.confirmationToAck.p95Ms, 200);
});
