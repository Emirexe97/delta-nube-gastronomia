import test from "node:test";
import assert from "node:assert/strict";
import { summarizeDiningPerformance } from "@gastronomy/contracts";
import { configuredTestRepository } from "./configured-test-repository";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";
import { SqliteGastronomyRepository } from "./sqlite-repository";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { rmSync } from "node:fs";
import { releaseDiningTableIfEmpty } from "./owner-dining";

function withRepo(run: (repo: SqliteGastronomyRepository) => void) {
  const path = join(tmpdir(), `owner-dining-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    run(repo);
  } finally {
    repo.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
}

test("upgrading a v62 dining order preserves the sale without inventing a guest count or an opening time on reopen", () => {
  const filename = join(tmpdir(), `owner-v62-${randomUUID()}.sqlite`);
  const options = { adminPin: "2468", seedStarterCatalog: true };
  let repo = configuredTestRepository(filename, options);
  try {
    const cash = repo.openCashSession({ openingAmountMinor: 0 });
    const table = repo.ensureTable(87);
    const order = repo.createOrder({ type: "DINE_IN", tableId: table.id });
    repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    const sale = repo.confirmOrder({ orderId: order.id });
    repo.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: sale.totalMinor }],
    });
    repo.updateOrderStatus(order.id, "DELIVERED");
    rewindPurchaseTestSchema(repo.db, 62);
    repo.close();
    repo = configuredTestRepository(filename, options);
    const range = { from: cash.businessDate, to: cash.businessDate };
    const migrated = repo.getOrder(order.id);
    assert.equal(migrated.diningGuests, null);
    assert.equal(migrated.paidMinor, sale.totalMinor);
    const result = repo.getDiningPerformance(range);
    assert.equal(result.legacyUnknownServices, 1);
    assert.equal(result.spendPerGuestMinor, null);
    assert.equal(result.medianDurationMinutes, null);
    repo.reopenOrder({
      orderId: order.id,
      expectedVersion: migrated.version!,
      undoPayment: true,
      reason: "Corrección posterior",
      authorizerPin: "2468",
    });
    assert.equal(repo.getDiningPerformance(range).openedServices, 0);
  } finally {
    repo.close();
    for (const ext of ["", "-wal", "-shm"])
      rmSync(filename + ext, { force: true });
  }
});

test("summarizeDiningPerformance counts only completed known-guest services and deduplicates groups", () => {
  const result = summarizeDiningPerformance(
    { from: "2026-12-10", to: "2026-12-10" },
    [
      {
        businessDate: "2026-12-10",
        status: "COMPLETED",
        openedAt: "2026-12-10T10:00:00Z",
        releasedAt: "2026-12-10T11:00:00Z",
        guests: 2,
        spendMinor: 3000,
      },
      {
        businessDate: "2026-12-10",
        status: "ABANDONED",
        openedAt: "2026-12-10T10:00:00Z",
        releasedAt: "2026-12-10T10:03:00Z",
        guests: null,
        spendMinor: null,
      },
      {
        businessDate: "2026-12-10",
        status: "OPEN",
        openedAt: "2026-12-10T10:00:00Z",
        releasedAt: null,
        guests: 4,
        spendMinor: 1000,
      },
    ],
  );
  assert.equal(result.completedServices, 1);
  assert.equal(result.abandonedServices, 1);
  assert.equal(result.eligibleGuests, 2);
  assert.equal(result.eligibleSpendMinor, 3000);
  assert.equal(result.spendPerGuestMinor, 1500);
  assert.equal(result.medianDurationMinutes, 60);
});

test("summarizeDiningPerformance does not impute historical coverage or spend-per-guest", () => {
  const result = summarizeDiningPerformance(
    { from: "2026-12-10", to: "2026-12-10" },
    [
      {
        businessDate: "2026-12-10",
        status: "COMPLETED",
        openedAt: "2026-12-10T10:00:00Z",
        releasedAt: "2026-12-10T11:00:00Z",
        guests: null,
        spendMinor: null,
      },
    ],
  );
  assert.equal(result.eligibleGuests, 0);
  assert.equal(result.eligibleSpendMinor, 0);
  assert.equal(result.spendPerGuestMinor, null);
  assert.deepEqual(result.coverage, {
    totalCompleted: 1,
    withKnownGuests: 0,
    withEligibleSpend: 0,
  });
});

test("performance folds reopened/table-transfer segments into the original group and sums occupancy time", () => {
  const result = summarizeDiningPerformance(
    { from: "2026-12-10", to: "2026-12-10" },
    [
      {
        groupId: "same",
        businessDate: "2026-12-10",
        status: "COMPLETED",
        openedAt: "2026-12-10T10:00:00Z",
        releasedAt: "2026-12-10T11:00:00Z",
        guests: 2,
        spendMinor: 3000,
      },
      {
        groupId: "same",
        businessDate: "2026-12-10",
        status: "COMPLETED",
        openedAt: "2026-12-10T12:00:00Z",
        releasedAt: "2026-12-10T12:30:00Z",
        guests: 2,
        spendMinor: null,
      },
    ],
  );
  assert.equal(result.completedServices, 1);
  assert.equal(result.eligibleGuests, 2);
  assert.equal(result.eligibleSpendMinor, 3000);
  assert.equal(result.medianDurationMinutes, 90);
});

test("latest abandoned segment keeps a reopened group out of completed-service metrics", () => {
  const result = summarizeDiningPerformance(
    { from: "2026-12-10", to: "2026-12-10" },
    [
      {
        groupId: "same",
        businessDate: "2026-12-10",
        status: "COMPLETED",
        openedAt: "2026-12-10T10:00:00Z",
        releasedAt: "2026-12-10T11:00:00Z",
        guests: 2,
        spendMinor: 3000,
      },
      {
        groupId: "same",
        businessDate: "2026-12-10",
        status: "ABANDONED",
        openedAt: "2026-12-10T12:00:00Z",
        releasedAt: "2026-12-10T12:05:00Z",
        guests: 2,
        spendMinor: null,
      },
    ],
  );
  assert.equal(result.completedServices, 0);
  assert.equal(result.abandonedServices, 1);
  assert.equal(result.eligibleGuests, 0);
});

test("salon occupancy persists guests, releases only after last order, and counts a reopened group once", () => {
  withRepo((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const table = repo.ensureTable(96);
    const first = repo.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      diningGuests: 3,
    });
    const populated = repo.addOrderItem({
      orderId: first.id,
      productId: "starter-muzza-grande",
    });
    repo.applyOrderDiscount({
      orderId: first.id,
      mode: "FIXED",
      value: 500,
      reason: "test consumo",
      authorizerPin: "2468",
    });
    repo.confirmOrder({ orderId: first.id });
    repo.payOrder({
      orderId: first.id,
      payments: [
        { methodCode: "CASH", amountMinor: repo.getOrder(first.id).totalMinor },
      ],
    });
    const date = String(
      (
        repo.db
          .prepare(
            "SELECT business_date FROM cash_sessions WHERE status='OPEN'",
          )
          .get() as { business_date: string }
      ).business_date,
    );
    assert.equal(
      releaseDiningTableIfEmpty(repo.db, table.id, new Date().toISOString()),
      false,
    );
    repo.updateOrderStatus(first.id, "DELIVERED");
    assert.equal(
      (
        repo.db
          .prepare("SELECT status FROM dining_services WHERE table_id=?")
          .get(table.id) as { status: string }
      ).status,
      "COMPLETED",
    );
    const report = repo.getDiningPerformance({ from: date, to: date });
    assert.equal(report.completedServices, 1);
    assert.equal(report.eligibleGuests, 3);
    assert.equal(report.eligibleSpendMinor, populated.subtotalMinor - 500);
    assert.equal(repo.getOrder(first.id).diningGuests, 3);
    repo.reopenOrder({
      orderId: first.id,
      expectedVersion: repo.getOrder(first.id).version!,
      undoPayment: true,
      reason: "corrección",
      authorizerPin: "2468",
    });
    const segments = repo.db
      .prepare(
        "SELECT group_id,business_date FROM dining_services WHERE created_by_order_id=? ORDER BY opened_at",
      )
      .all(first.id) as Array<{ group_id: string; business_date: string }>;
    assert.equal(segments.length, 2);
    assert.equal(segments[0]!.group_id, segments[1]!.group_id);
    assert.equal(segments[0]!.business_date, segments[1]!.business_date);
    const reopened = repo.getDiningPerformance({ from: date, to: date });
    assert.equal(reopened.openedServices, 1);
    assert.equal(reopened.eligibleGuests, 0);
    assert.equal(reopened.activeServices, 1);
  });
});

test("salon consumption excludes deposits as payment and honors the confirmed discount", () => {
  withRepo((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const table = repo.ensureTable(104);
    let order = repo.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      diningGuests: 2,
    });
    order = repo.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repo.applyOrderDiscount({
      orderId: order.id,
      mode: "FIXED",
      value: 500,
      reason: "discount test",
      authorizerPin: "2468",
    });
    repo.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 300,
      authorizerPin: "2468",
      notes: "payment only",
    });
    order = repo.confirmOrder({ orderId: order.id });
    repo.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }],
    });
    repo.updateOrderStatus(order.id, "DELIVERED");
    const date = repo.bootstrap().cashSession!.businessDate;
    const report = repo.getDiningPerformance({ from: date, to: date });
    assert.equal(report.eligibleSpendMinor, order.subtotalMinor - 500);
    assert.notEqual(report.eligibleSpendMinor, order.totalMinor);
  });
});

test("moving a live salon order transfers its open service without resetting its clock", () => {
  withRepo((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const table = repo.ensureTable(98);
    const target = repo.ensureTable(99);
    const order = repo.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      diningGuests: 4,
    });
    repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repo.confirmOrder({ orderId: order.id });
    repo.payOrder({
      orderId: order.id,
      payments: [
        { methodCode: "CASH", amountMinor: repo.getOrder(order.id).totalMinor },
      ],
    });
    const before = repo.db
      .prepare(
        "SELECT id,opened_at FROM dining_services WHERE table_id=? AND status='OPEN'",
      )
      .get(table.id) as { id: string; opened_at: string };
    repo.changeOrderTable({
      orderId: order.id,
      targetTableId: target.id,
      authorizerPin: "2468",
      reason: "prueba traslado",
    });
    const after = repo.db
      .prepare(
        "SELECT id,opened_at FROM dining_services WHERE table_id=? AND status='OPEN'",
      )
      .get(target.id) as { id: string; opened_at: string };
    assert.deepEqual(after, before);
    assert.equal(repo.getOrder(order.id).diningGuests, 4);
    repo.updateOrderStatus(order.id, "DELIVERED");
    const report = repo.getDiningPerformance({
      from: repo.bootstrap().cashSession!.businessDate,
      to: repo.bootstrap().cashSession!.businessDate,
    });
    assert.equal(report.completedServices, 1);
    assert.equal(report.eligibleGuests, 4);
  });
});

test("discarding an empty salon draft leaves an abandoned observation without blocking deletion", () => {
  withRepo((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const table = repo.ensureTable(97);
    const draft = repo.createOrder({ type: "DINE_IN", tableId: table.id });
    assert.equal(repo.discardDraftOrder(draft.id).discarded, true);
    assert.equal(
      (
        repo.db
          .prepare("SELECT status FROM dining_services WHERE table_id=?")
          .get(table.id) as { status: string }
      ).status,
      "ABANDONED",
    );
  });
});

test("createOrder validates non-null diningGuests as 1..999 and restricts them to DINE_IN", () => {
  withRepo((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const table = repo.ensureTable(100);
    for (const guests of [0, 1.5, 1000])
      assert.throws(
        () =>
          repo.createOrder({
            type: "DINE_IN",
            tableId: table.id,
            diningGuests: guests,
          }),
        /comensales|1 y 999/i,
      );
    assert.throws(
      () =>
        repo.createOrder({
          type: "TAKEAWAY",
          customerName: "A",
          customerPhone: "11 1234-5678",
          diningGuests: 2,
        }),
      /sólo los pedidos de salón/i,
    );
    assert.equal(
      repo.createOrder({
        type: "DINE_IN",
        tableId: table.id,
        diningGuests: 999,
      }).diningGuests,
      999,
    );
  });
});

test("changing table of a legacy salon order does not invent an opening timestamp", () => {
  withRepo((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const source = repo.ensureTable(102);
    const target = repo.ensureTable(103);
    const order = repo.createOrder({ type: "DINE_IN", tableId: source.id });
    repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repo.confirmOrder({ orderId: order.id });
    // Simulate a pre-v63 live order: retain it but remove every newly observed service row.
    repo.db
      .prepare("UPDATE orders SET dining_service_id=NULL WHERE id=?")
      .run(order.id);
    repo.db
      .prepare("DELETE FROM dining_service_orders WHERE order_id=?")
      .run(order.id);
    repo.db
      .prepare(
        "UPDATE dining_services SET created_by_order_id=NULL WHERE created_by_order_id=?",
      )
      .run(order.id);
    repo.db
      .prepare("DELETE FROM dining_services WHERE table_id=?")
      .run(source.id);
    repo.changeOrderTable({
      orderId: order.id,
      targetTableId: target.id,
      authorizerPin: "2468",
      reason: "legacy move",
    });
    assert.equal(
      (
        repo.db
          .prepare("SELECT COUNT(*) AS count FROM dining_services")
          .get() as { count: number }
      ).count,
      0,
    );
  });
});
