import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { configuredTestRepository } from "./configured-test-repository";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";

function fixture(t: TestContext) {
  const path = join(tmpdir(), `table-collection-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { adminPin: "2468", seedStarterCatalog: true });
  t.after(() => {
    if (repo.db.open) repo.close();
    for (const suffix of ["", "-shm", "-wal"]) rmSync(path + suffix, { force: true });
  });
  repo.openCashSession({ openingAmountMinor: 0 });
  const waiter = repo.createUser({ fullName: "Moza", roleCode: "WAITER", pin: "1357", authorizerPin: "2468" });
  const token = repo.pairWaiterSession({
    challengeId: repo.createWaiterChallenge(waiter.id).challengeId, pin: "1357",
  }).sessionToken;
  const tableId = repo.ensureTable(95).id;
  const { id: orderId } = repo.createOrder({ type: "DINE_IN", tableId, waiterUserId: waiter.id });
  repo.addOrderItem({ orderId, productId: "starter-gaseosa" });
  const order = repo.confirmOrder({ orderId });
  function read(id = tableId) {
    const desktop = repo.bootstrap().tables.find(table => table.id === id)!;
    const mobile = repo.getWaiterSessionState(token, true);
    const refresh = repo.getWaiterTableState(token);
    assert.equal("menu" in refresh, false);
    assert.deepEqual(refresh.tables, mobile.tables);
    assert.equal(mobile.collectionTracking, true);
    assert.deepEqual(mobile.tables.find(table => table.id === id)?.collection, desktop.collection);
    return desktop.collection;
  }
  const bill = () => repo.queuePrint(orderId, "CUSTOMER_BILL").jobId;
  return { repo, order, orderId, read, bill, path, tableId, token };
}

test("only an issued customer bill starts the clock; partial and full payment agree on both screens", t => {
  const { repo, order, orderId, bill, read } = fixture(t);
  repo.markPrintJob(repo.queuePrint(orderId, "KITCHEN_ORDER").jobId, "PRINTED");
  assert.equal(read(), undefined);
  repo.discardPrintJob(bill());
  const failed = bill();
  assert.equal(read(), undefined);
  repo.markPrintJob(failed, "FAILED", "Sin papel");
  assert.equal(read(), undefined);
  repo.confirmPrintReceived(failed);
  const printedAt = read()?.printedAt;
  assert.ok(printedAt);
  assert.deepEqual(read(), { state: "DUE", balanceMinor: order.totalMinor, paidMinor: 0, printedAt, needsReprint: false });
  assert.deepEqual(repo.getOrderPrintState({ orderId }).table?.collection, read());
  repo.markPrintJob(bill(), "FAILED", "Sin papel");
  const part = Math.floor(order.totalMinor / 2);
  const pay = (amountMinor: number) => repo.payOrder({ orderId, payments: [{ methodCode: "CASH", amountMinor }] });
  const first = pay(order.totalMinor);
  repo.refundPayment({ orderId, paymentId: first.payments[0]!.id, amountMinor: order.totalMinor - part,
    reason: "Ajuste parcial", authorizerPin: "2468" });
  assert.deepEqual(read(), { state: "PARTIAL", balanceMinor: order.totalMinor - part, paidMinor: part, printedAt, needsReprint: false });
  const paid = pay(order.totalMinor - part);
  assert.deepEqual(read(), { state: "PAID", balanceMinor: 0, paidMinor: order.totalMinor, printedAt, needsReprint: false });
  repo.refundPayment({ orderId, paymentId: paid.payments[0]!.id, amountMinor: 100, reason: "Ajuste parcial", authorizerPin: "2468" });
  assert.equal(read()?.balanceMinor, 100);
  assert.equal(read()?.state, "PARTIAL");
  pay(100);
  repo.completeOrder({ orderId, payments: [], finalStatus: "DELIVERED" });
  assert.equal(read(), undefined);
});

test("a changed consumption follows the order, not the table, and only successful reprints clear it", t => {
  const { repo, orderId, bill, read } = fixture(t);
  const id = bill();
  const ticket = repo.getPrintOrder(id);
  repo.addOrderItem({ orderId, productId: "starter-muzza-grande" });
  repo.markPrintJob(id, "PRINTED", undefined, ticket);
  assert.equal(read()?.needsReprint, true);
  const targetTableId = repo.ensureTable(96).id;
  repo.changeOrderTable({ orderId, targetTableId, authorizerPin: "2468" });
  assert.equal(read(), undefined);
  assert.equal(read(targetTableId)?.needsReprint, true);
  const retry = bill();
  repo.markPrintJob(retry, "FAILED");
  assert.equal(read(targetTableId)?.needsReprint, true);
  repo.addOrderItem({ orderId, productId: "starter-gaseosa" });
  repo.preparePrintRetry(retry);
  repo.markPrintJob(retry, "PRINTED", undefined, repo.getPrintOrder(retry));
  assert.equal(read(targetTableId)?.needsReprint, false);
  assert.equal(read(targetTableId)?.balanceMinor, repo.getOrder(orderId).totalMinor);
});

test("paid tables do not require a print; unprinted partial payments are still ordinary occupied tables", t => {
  const { repo, order, orderId, read } = fixture(t);
  const paid = repo.payOrder({ orderId, payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
  repo.refundPayment({ orderId, paymentId: paid.payments[0]!.id, amountMinor: order.totalMinor - 100,
    reason: "Ajuste parcial", authorizerPin: "2468" });
  assert.equal(read(), undefined);
  repo.payOrder({ orderId, payments: [{ methodCode: "CASH", amountMinor: order.totalMinor - 100 }] });
  assert.equal(read()?.state, "PAID");
  assert.equal(read()?.printedAt, null);
});

test("v70 bills survive upgrade and eviction from the last 100 print jobs", t => {
  const { repo, orderId, bill, path, token, tableId } = fixture(t);
  const id = bill();
  repo.markPrintJob(id, "PRINTED");
  const insert = repo.db.prepare(`INSERT INTO print_jobs(id,order_id,kind,status,created_at,printed_at)
    VALUES (?,?,'KITCHEN_ORDER','PRINTED','2099-01-01','2099-01-01')`);
  for (let n = 0; n < 101; n++) insert.run(randomUUID(), orderId);
  rewindPurchaseTestSchema(repo.db, 70);
  repo.close();
  const upgraded = configuredTestRepository(path, {});
  try {
    const data = upgraded.bootstrap();
    assert.ok(!data.printJobs.some(job => job.id === id));
    const collection = data.tables.find(table => table.id === tableId)?.collection;
    assert.equal(collection?.state, "DUE");
    assert.equal(collection?.needsReprint, false);
    assert.deepEqual(upgraded.getWaiterSessionState(token).tables.find(table => table.id === tableId)?.collection, collection);
  } finally {
    upgraded.close();
  }
});
