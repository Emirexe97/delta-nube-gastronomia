import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { quoteTableSplit, tableSplitView } from "@gastronomy/domain";
import { configuredTestRepository } from "./configured-test-repository";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";

function fixture(t: TestContext) {
  const path = join(tmpdir(), `table-split-${randomUUID()}.sqlite`);
  const repo = configuredTestRepository(path, { adminPin: "2468", seedStarterCatalog: true });
  t.after(() => {
    if (repo.db.open) repo.close();
    for (const suffix of ["", "-shm", "-wal"]) rmSync(path + suffix, { force: true });
  });
  repo.saveSettings({ ...repo.getSettings(), stockEnabled: true });
  repo.openCashSession({ openingAmountMinor: 0 });
  const waiter = repo.createUser({ fullName: "Moza", roleCode: "WAITER", pin: "1357", authorizerPin: "2468" });
  const link = (enabled = false) => repo.pairWaiterSession({
    challengeId: repo.createWaiterChallenge(waiter.id, "WAITER", enabled).challengeId, pin: "1357",
  }).sessionToken;
  repo.db.prepare("UPDATE products SET stock_minor=10000 WHERE id='starter-gaseosa'").run();
  const stock = () => repo.db.prepare("SELECT stock_minor FROM products WHERE id='starter-gaseosa'").pluck().get();
  const tableId = repo.ensureTable(95).id;
  const { id: orderId } = repo.createOrder({ type: "DINE_IN", tableId, waiterUserId: waiter.id });
  repo.addOrderItem({ orderId, productId: "starter-gaseosa" });
  const order = repo.confirmOrder({ orderId });
  const collection = () => repo.bootstrap().tables.find(t => t.id === tableId)?.collection;
  const method = (amountMinor: number) => [{ methodCode: "CASH", amountMinor }];
  const itemId = order.items[0]!.id;
  const split = { mode: "ITEMS" as const, expectedVersion: order.version!, items: [{ itemId, quarters: 1 }] };
  const amountMinor = quoteTableSplit(order, split).amountMinor;
  const first = { idempotencyKey: randomUUID(), orderId, split, payments: method(amountMinor) };
  return { repo, path, orderId, tableId, waiter, link, order, stock, collection, method, itemId, first, amountMinor };
}

test("one sale: pay by consumption, print, append an independent round, equal parts, amount and ordinary settlement", t => {
  const { repo, orderId, first, amountMinor, collection, method, stock, itemId, order } = fixture(t);
  assert.throws(() => repo.payOrder({ ...first, payments: method(amountMinor + 1) }), /coincidir/);
  assert.throws(() => repo.completeOrder({ ...first, finalStatus: "DELIVERED" }), /individual/);
  const partial = repo.payOrder(first);
  assert.equal(stock(), 9000);
  assert.equal(partial.paidMinor, amountMinor);
  assert.equal(repo.payOrder(first).payments.length, 1);
  assert.throws(() => repo.payOrder({ ...first, idempotencyKey: randomUUID() }), /cambió/);
  assert.throws(() => repo.removeOrderItem(orderId, itemId), /pagos/);
  assert.throws(() => repo.payOrder({ orderId, payments: method(1) }));
  const paymentId = partial.payments[0]!.id;
  assert.ok(partial.payments[0]!.operatorName);
  assert.throws(() => repo.queuePrint(orderId, "KITCHEN_ORDER", "FULL", paymentId));
  const ticket = repo.queuePrint(orderId, "CUSTOMER_BILL", "FULL", paymentId);
  const receipt = repo.getPrintOrder(ticket.jobId);
  assert.equal(receipt.receiptPaymentId, paymentId);
  assert.equal(repo.bootstrap().printJobs.find(j => j.id === ticket.jobId)?.paymentId, paymentId);
  repo.markPrintJob(ticket.jobId, "PRINTED", undefined, receipt);
  assert.equal(repo.getOrder(orderId).printedAt, order.printedAt);
  assert.equal(repo.getOrder(orderId).printCount, order.printCount);
  assert.deepEqual(collection(), { state: "PARTIAL", printedAt: null, needsReprint: false,
    balanceMinor: order.totalMinor - amountMinor, paidMinor: amountMinor });
  const general = repo.queuePrint(orderId, "CUSTOMER_BILL");
  assert.equal(repo.getPrintOrder(general.jobId).isReprint, false);
  repo.markPrintJob(general.jobId, "PRINTED");
  assert.ok(collection()?.printedAt);
  const round = repo.addOrderItem({ orderId, productId: "starter-gaseosa" });
  assert.equal(round.items.length, 2);
  assert.equal(round.totalMinor, 2 * order.totalMinor);
  assert.equal(round.paidMinor, amountMinor);
  assert.equal(collection()?.needsReprint, true);
  assert.equal(stock(), 8000);
  assert.throws(() => quoteTableSplit(round, { mode: "ITEMS", expectedVersion: round.version!, items: [{ itemId, quarters: 4 }] }));
  const equal = { mode: "EQUAL" as const, parts: 3, expectedVersion: round.version! };
  const next = repo.payOrder({ orderId, split: equal, payments: method(quoteTableSplit(round, equal).amountMinor) });
  const third = repo.payOrder({ orderId, split: { mode: "AMOUNT", amountMinor: 101, expectedVersion: next.version! }, payments: method(101) });
  const full = repo.payOrder({ orderId, payments: method(third.totalMinor - third.paidMinor) });
  assert.equal(full.paymentStatus, "PAID");
  assert.equal(full.payments.length, 4);
  assert.equal(collection()?.state, "PAID");
  assert.throws(() => repo.addOrderItem({ orderId, productId: "starter-gaseosa" }));
  repo.completeOrder({ orderId, payments: [], finalStatus: "DELIVERED" });
  assert.equal(collection(), undefined);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, full.totalMinor);
  assert.equal(stock(), 8000);
  assert.equal(repo.db.prepare("SELECT COUNT(*) FROM orders").pluck().get(), 1);
  const report = repo.getCashSessionReport({ cashSessionId: full.cashSessionCreatedId! });
  assert.equal(report.totals.orderCount, 1);
  assert.equal(report.totals.salesMinor, full.totalMinor);
  assert.equal(report.totals.averageTicketMinor, full.totalMinor);
  assert.equal(report.byProduct[0]?.quantity, 2);
  assert.equal(report.byWaiter[0]?.tables?.[0]?.amountMinor, full.totalMinor);
  assert.equal(report.byTable[0]?.orderCount, 1);
});

test("mobile: scoped delegation, retry, print, another round, request void and supervisor approval", t => {
  const { repo, tableId, orderId, order, link, first, amountMinor, stock, collection } = fixture(t);
  const token = link(true);
  const denied = link();
  const payload = { action: "PAY", requestId: randomUUID(), orderId, tableId,
    methodCode: "CASH", amountMinor, split: first.split };
  const send = (p: Record<string, unknown>) => repo.submitWaiterTablePayment(token, p);
  assert.equal("split" in repo.getWaiterTable(denied, { tableId }), false);
  assert.throws(() => repo.submitWaiterTablePayment(denied, payload), /habilitado/);
  assert.throws(() => send({ ...payload, orderId: randomUUID() }), /cambió/);
  assert.throws(() => send({ ...payload, methodCode: "ACCOUNT" }), /medio/);
  assert.throws(() => send({ ...payload, split: undefined }), /modalidad/);
  const other = repo.createUser({ fullName: "Otro", roleCode: "WAITER", pin: "2358", authorizerPin: "2468" });
  const alternate = repo.pairWaiterSession({ challengeId: repo.createWaiterChallenge(other.id, "WAITER", true).challengeId, pin: "2358" });
  assert.throws(() => repo.submitWaiterTablePayment(alternate.sessionToken, payload), /otro mozo/);
  const result = send(payload);
  assert.equal(result.split.history[0]?.operatorName, "Moza");
  assert.equal(result.split.items[0]?.paidQuarters, 1);
  assert.equal(result.split.paidMinor, amountMinor);
  assert.equal(send(payload).created, false);
  assert.throws(() => send({ ...payload, amountMinor: 100 }), /diferentes/);
  assert.throws(() => send({ ...payload, requestId: randomUUID() }), /cambió/);
  assert.equal(repo.getOrder(orderId).payments.length, 1);
  const paymentId = result.paymentId;
  const print = { action: "PRINT", requestId: randomUUID(), orderId, tableId, paymentId };
  assert.throws(() => send(print), /impresora/);
  const settings = repo.getSettings();
  settings.printing.bill.mode = "SYSTEM_DIRECT";
  settings.printing.bill.deviceName = "Cuentas";
  repo.saveSettings(settings);
  const job = send(print);
  assert.ok(job.printJobId);
  assert.ok(repo.isWaiterPrintJob(job.printJobId));
  assert.equal(repo.getPrintOrder(job.printJobId).receiptPaymentId, paymentId);
  repo.markPrintJob(job.printJobId, "PRINTED");
  assert.equal(send(print).created, false);
  assert.equal(collection()?.printedAt, null);
  repo.submitWaiterBatch(token, { requestId: randomUUID(), tableId, expectedOrderId: orderId,
    printMode: "NONE", submittedAt: new Date().toISOString(),
    lines: [{ lineId: randomUUID(), productId: "starter-gaseosa", quantity: 1 }] });
  const added = repo.getOrder(orderId);
  assert.equal(added.items.length, 2);
  const second = send({ ...payload, requestId: randomUUID(), amountMinor: 100,
    split: { mode: "AMOUNT", amountMinor: 100, expectedVersion: added.version } });
  assert.equal(second.split.balanceMinor, order.totalMinor * 2 - amountMinor - 100);
  const request = send({ ...print, requestId: randomUUID(), action: "REQUEST_VOID" });
  assert.equal(request.split.history[0]?.voidRequested, true);
  assert.equal(request.split.paidMinor, amountMinor + 100);
  const refund = { orderId, paymentId, reason: "Corrijo cobro", authorizerPin: "2468" };
  assert.throws(() => repo.refundPayment({ ...refund, authorizerPin: "1111" }));
  assert.throws(() => repo.refundPayment({ ...refund, amountMinor: 1 }), /completo/);
  const corrected = repo.refundPayment(refund);
  assert.equal(corrected.paidMinor, 100);
  assert.equal(tableSplitView(corrected).items[0]?.paidQuarters, 0);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 100);
  assert.equal(stock(), 8000);
  assert.throws(() => send({ ...print, requestId: randomUUID() }), /vigente/);
  repo.revokeWaiterSession(token);
  assert.throws(() => send(payload), /revocada/);
});

test("split by transfer and cash counts one table, one sale and only the cash part in the drawer", t => {
  const { repo, order, orderId, link, tableId, method } = fixture(t);
  const token = link(true);
  const split = { mode: "EQUAL" as const, parts: 3, expectedVersion: order.version! };
  const amountMinor = quoteTableSplit(order, split).amountMinor;
  const first = repo.submitWaiterTablePayment(token, {
    action: "PAY", requestId: randomUUID(), tableId, orderId, split, methodCode: "TRANSFER", amountMinor,
  });
  assert.equal(first.split.balanceMinor, order.totalMinor - amountMinor);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 0);
  const full = repo.payOrder({ orderId, payments: method(first.split.balanceMinor) });
  const report = repo.getCashSessionReport({ cashSessionId: full.cashSessionCreatedId! });
  assert.equal(report.totals.orderCount, 1);
  assert.equal(report.totals.salesMinor, order.totalMinor);
  assert.equal(report.byPaymentMethod.find(m => m.code === "CASH")?.amountMinor, first.split.balanceMinor);
  assert.equal(report.byPaymentMethod.find(m => m.code === "TRANSFER")?.amountMinor, amountMinor);
  assert.equal(report.session.expectedAmountMinor, first.split.balanceMinor);
});

test("migration 71 to split payments preserves old sessions without enabling collection", t => {
  const { repo, tableId, orderId, path, link, order } = fixture(t);
  const token = link();
  const general = repo.queuePrint(orderId, "CUSTOMER_BILL");
  repo.markPrintJob(general.jobId, "PRINTED");
  rewindPurchaseTestSchema(repo.db, 71);
  repo.close();
  const upgraded = configuredTestRepository(path, {});
  try {
    assert.equal("split" in upgraded.getWaiterTable(token, { tableId }), false);
    assert.equal(upgraded.getOrder(orderId).totalMinor, order.totalMinor);
    assert.equal(upgraded.bootstrap().tables.find(t => t.id === tableId)?.collection?.state, "DUE");
  } finally { upgraded.close(); }
});
