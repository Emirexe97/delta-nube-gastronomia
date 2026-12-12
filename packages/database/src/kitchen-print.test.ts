import { configuredTestRepository } from "./configured-test-repository";
import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { SqliteGastronomyRepository } from "./sqlite-repository";

function withRepository(
  run: (repository: SqliteGastronomyRepository, path: string) => void,
) {
  const path = join(tmpdir(), `gastronomy-kitchen-${randomUUID()}.sqlite`);
  let repository = configuredTestRepository(path, {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    run(repository, path);
  } finally {
    repository.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
}

test("la primera cuenta no es una reimpresión de cocina y viceversa", () => {
  for (const first of ["CUSTOMER_BILL", "KITCHEN_ORDER"] as const) {
    withRepository((repo) => {
      const id = makeOrder(repo);
      const second = first === "KITCHEN_ORDER" ? "CUSTOMER_BILL" : "KITCHEN_ORDER";
      repo.markPrintJob(repo.queuePrint(id, first).jobId, "PRINTED");
      const job = repo.queuePrint(id, second);
      assert.equal(repo.getPrintOrder(job.jobId).isReprint, false);
      repo.markPrintJob(job.jobId, "PRINTED");
      assert.equal(repo.getPrintOrder(repo.queuePrint(id, second).jobId).isReprint, true);
    });
  }
});

test("confirmar que salió no reenvía, no duplica intentos y conserva el alcance original", () => {
  withRepository((repo) => {
    const id = makeOrder(repo);
    const job = repo.queuePrint(id, "KITCHEN_ORDER");
    const item = repo.getOrder(id).items[0]!;
    repo.updateOrderItemQuantity({ orderId: id, itemId: item.id, quantity: 2 });
    repo.confirmPrintReceived(job.jobId);
    assert.throws(() => repo.confirmPrintReceived(job.jobId), /resuelto/);
    assert.equal(repo.getOrder(id).kitchenPrintedQuantities?.[item.id], 1);
    const next = repo.queuePrint(id, "KITCHEN_ORDER", "ADDED");
    assert.equal(repo.getPrintOrder(next.jobId).items[0]?.quantity, 1);
    repo.markPrintJob(next.jobId, "FAILED", "Tiempo agotado");
    repo.confirmPrintReceived(next.jobId);
    const saved = repo.getOrder(id);
    assert.equal(saved.printCount, 2);
    assert.equal(saved.printAttemptCount, 2);
    assert.equal(saved.kitchenPrintedQuantities?.[item.id], 2);
    assert.equal(saved.payments.length, 0);
    assert.equal(repo.bootstrap().printJobs.filter(j => j.status === "PRINTED").length, 2);
    assert.equal((repo.db.prepare("SELECT count(*) AS n FROM audit_log WHERE action='PRINT_RECEIPT_CONFIRMED'").get() as { n: number }).n, 2);
  });
});

test("cancelar la vista previa de un reintento conserva el pendiente y sus intentos", () => {
  withRepository((repo) => {
    const id = makeOrder(repo);
    const failed = repo.queuePrint(id, "KITCHEN_ORDER");
    repo.markPrintJob(failed.jobId, "FAILED", "Impresora desconectada");
    const pending = repo.queuePrint(id, "CUSTOMER_BILL");
    for (const job of [failed, pending]) {
      const prior = repo.bootstrap().printJobs.find(j => j.id === job.jobId)!;
      const retry = repo.preparePrintRetry(job.jobId);
      assert.throws(() => repo.confirmPrintReceived(job.jobId), /resuelto|curso/);
      repo.discardPrintJob(job.jobId, retry.previousStatus);
      assert.deepEqual(repo.bootstrap().printJobs.find(j => j.id === job.jobId), prior);
    }
    assert.equal(repo.getOrder(id).printCount, 0);
  });
});

function makeOrder(repository: SqliteGastronomyRepository) {
  const session = repository.openCashSession({ openingAmountMinor: 0 });
  const order = repository.createOrder({
    type: "TAKEAWAY",
    customerName: "Prueba",
    customerPhone: "11 4444-5555",
  });
  repository.addOrderItem({
    orderId: order.id,
    productId: "starter-muzza-grande",
    quantity: 1,
  });
  repository.confirmOrder({ orderId: order.id });
  return order.id;
}

test("la lectura puntual de comanda coincide con la caja sin traer otros pedidos ni productos", () => {
  withRepository((repository) => {
    const other = makeOrder(repository);
    const pending = repository.queuePrint(other, "KITCHEN_ORDER");
    repository.markPrintJob(pending.jobId, "FAILED", "sin papel");
    const free = repository.bootstrap().tables.find((t) => t.active && !t.currentOrderId)!;
    const order = repository.createOrder({ type: "DINE_IN", tableId: free.id });
    const productId = "starter-muzza-grande";
    repository.addOrderItem({ orderId: order.id, productId, quantity: 2 });
    repository.confirmOrder({ orderId: order.id });
    const job = repository.queuePrint(order.id, "KITCHEN_ORDER");
    function check() {
      const full = repository.bootstrap();
      const delta = repository.getOrderPrintState({ orderId: order.id, includeConfirmation: true });
      assert.deepEqual(delta.order, full.orders.find((o) => o.id === order.id));
      assert.equal(delta.cashSessionId, full.cashSession?.id);
      assert.deepEqual(delta.printJobs, full.printJobs.filter((j) => j.orderId === order.id));
      assert.ok(full.printJobs.some((j) => j.id === pending.jobId));
      assert.deepEqual(delta.confirmation, {
        table: full.tables.find((t) => t.id === free.id),
        dashboard: full.dashboard,
        stocks: [{productId, stockMinor: full.products.find((p) => p.id === productId)!.stockMinor}],
      });
      const { confirmation, ...onlyPrint } = delta;
      assert.deepEqual(repository.getOrderPrintState({orderId: order.id}), onlyPrint);
    }
    repository.markPrintJob(job.jobId, "FAILED", "sin papel");
    check();
    repository.preparePrintRetry(job.jobId);
    repository.markPrintJob(job.jobId, "PRINTED");
    check();
  });
});

test("repetir la misma segunda ronda no repite el stock ni las cantidades que recibe cocina", () => {
  withRepository((r) => {
    const productId = "starter-muzza-grande";
    r.saveSettings({ ...r.getSettings(), stockEnabled: true });
    r.adjustStock({ productId, newStockMinor: 9000, reason: "Prueba", authorizerPin: "2468" });
    r.openCashSession({ openingAmountMinor: 0 });
    const table = r.ensureTable(120);
    const { id: orderId } = r.createOrder({ type: "DINE_IN", tableId: table.id });
    r.addOrderItem({ orderId, productId, quantity: 1 });
    const original = r.confirmOrder({ orderId });
    r.markPrintJob(r.queuePrint(orderId, "KITCHEN_ORDER").jobId, "PRINTED");
    const command = { orderId, productId, quantity: 2, idempotencyKey: randomUUID() };
    const saved = r.addOrderItem(command);
    assert.equal(saved.version, original.version! + 1);
    assert.deepEqual(r.addOrderItem(command), saved);
    assert.throws(() => r.addOrderItem({ ...command, quantity: 3 }), /idempotencia/i);
    const delta = r.getOrderPrintState({ orderId, includeConfirmation: true });
    assert.equal(delta.order.items[0]!.quantity, 3);
    assert.deepEqual(delta.confirmation!.stocks, [{ productId, stockMinor: 6000 }]);
    const job = r.queuePrint(orderId, "KITCHEN_ORDER", "ADDED");
    const ticket = r.getPrintOrder(job.jobId);
    assert.deepEqual(ticket.items.map((i) => [i.productId, i.quantity]), [[productId, 2]]);
    r.markPrintJob(job.jobId, "PRINTED");
    assert.throws(() => r.queuePrint(orderId, "KITCHEN_ORDER", "ADDED"), /No hay productos/);
  });
});

test("captura tickets de cocina completos y agregados desde el último éxito", () => {
  withRepository((repository) => {
    const orderId = makeOrder(repository);
    const first = repository.queuePrint(orderId, "KITCHEN_ORDER");
    const firstTicket = repository.getPrintOrder(first.jobId);
    assert.equal(firstTicket.kitchenPrintScope, "FULL");
    assert.equal(firstTicket.items.length, 1);
    repository.markPrintJob(first.jobId, "PRINTED");
    const initialBaseline =
      repository.getOrder(orderId).kitchenPrintedQuantities;
    assert.equal(initialBaseline?.[firstTicket.items[0]!.id], 1);

    const originalItemId = firstTicket.items[0]!.id;
    repository.updateOrderItemQuantity({
      orderId,
      itemId: originalItemId,
      quantity: 3,
    });
    repository.addOrderItem({
      orderId,
      productId: "starter-napo-grande",
      quantity: 2,
    });
    const added = repository.queuePrint(orderId, "KITCHEN_ORDER", "ADDED");
    const addedTicket = repository.getPrintOrder(added.jobId);
    assert.equal(addedTicket.kitchenPrintScope, "ADDED");
    assert.deepEqual(
      addedTicket.items.map((item) => item.quantity),
      [2, 2],
    );
    assert.throws(
      () => repository.queuePrint(orderId, "KITCHEN_ORDER", "ADDED"),
      /en curso/,
    );
    repository.markPrintJob(added.jobId, "PRINTED");
    assert.throws(
      () => repository.queuePrint(orderId, "KITCHEN_ORDER", "ADDED"),
      /No hay productos/,
    );
  });
});

test("fallo y descarte no avanzan baseline; ticket queda fijo al editar y reintentar", () => {
  withRepository((repository) => {
    const orderId = makeOrder(repository);
    const initial = repository.queuePrint(orderId, "KITCHEN_ORDER");
    repository.markPrintJob(initial.jobId, "PRINTED");
    const before = repository.getOrder(orderId).kitchenPrintedQuantities;
    repository.updateOrderItemQuantity({
      orderId,
      itemId: repository.getOrder(orderId).items[0]!.id,
      quantity: 2,
    });
    const failed = repository.queuePrint(orderId, "KITCHEN_ORDER", "ADDED");
    const captured = repository.getPrintOrder(failed.jobId);
    repository.updateOrderItemQuantity({
      orderId,
      itemId: captured.items[0]!.id,
      quantity: 4,
    });
    assert.deepEqual(repository.getPrintOrder(failed.jobId), captured);
    repository.markPrintJob(failed.jobId, "FAILED", "sin papel");
    assert.deepEqual(
      repository.getOrder(orderId).kitchenPrintedQuantities,
      before,
    );
    repository.preparePrintRetry(failed.jobId);
    assert.deepEqual(repository.getPrintOrder(failed.jobId), captured);
    repository.markPrintJob(failed.jobId, "PRINTED");
    assert.equal(
      repository.getOrder(orderId).kitchenPrintedQuantities?.[
        captured.items[0]!.id
      ],
      2,
    );

    const queued = repository.queuePrint(orderId, "KITCHEN_ORDER");
    repository.discardPrintJob(queued.jobId);
    assert.deepEqual(
      repository.getOrder(orderId).kitchenPrintedQuantities?.[
        captured.items[0]!.id
      ],
      2,
    );
  });
});

test("baseline persiste al reabrir y un éxito legacy sin snapshot produce baseline desconocida", () => {
  withRepository((repository, path) => {
    const orderId = makeOrder(repository);
    const printed = repository.queuePrint(orderId, "KITCHEN_ORDER");
    repository.markPrintJob(printed.jobId, "PRINTED");
    const snapshot = repository.getOrder(orderId).kitchenPrintedQuantities;
    const reopened = configuredTestRepository(path, {
      adminPin: "2468",
      seedStarterCatalog: true,
    });
    try {
      assert.deepEqual(
        reopened.getOrder(orderId).kitchenPrintedQuantities,
        snapshot,
      );
      reopened.db
        .prepare(
          "INSERT INTO print_jobs(id, order_id, kind, status, created_at, printed_at) VALUES (?, ?, 'KITCHEN_ORDER', 'PRINTED', ?, ?)",
        )
        .run(
          randomUUID(),
          orderId,
          new Date().toISOString(),
          new Date().toISOString(),
        );
      assert.equal(reopened.getOrder(orderId).kitchenPrintedQuantities, null);
      assert.throws(
        () => reopened.queuePrint(orderId, "KITCHEN_ORDER", "ADDED"),
        /completa/,
      );
    } finally {
      reopened.close();
    }
  });
});

test("el éxito fuera de orden conserva el baseline más reciente y la cuenta no lo modifica", () => {
  withRepository((repository) => {
    const orderId = makeOrder(repository);
    const baseline = repository.queuePrint(orderId, "KITCHEN_ORDER");
    repository.markPrintJob(baseline.jobId, "PRINTED");
    const earlier = repository.queuePrint(orderId, "KITCHEN_ORDER");
    repository.db
      .prepare("UPDATE print_jobs SET status = 'FAILED' WHERE id = ?")
      .run(earlier.jobId);
    repository.updateOrderItemQuantity({
      orderId,
      itemId: repository.getOrder(orderId).items[0]!.id,
      quantity: 2,
    });
    const later = repository.queuePrint(orderId, "KITCHEN_ORDER", "ADDED");
    repository.markPrintJob(later.jobId, "PRINTED");
    repository.preparePrintRetry(earlier.jobId);
    repository.markPrintJob(earlier.jobId, "PRINTED");
    const itemId = repository.getOrder(orderId).items[0]!.id;
    assert.equal(
      repository.getOrder(orderId).kitchenPrintedQuantities?.[itemId],
      2,
    );
    const bill = repository.queuePrint(orderId, "CUSTOMER_BILL");
    repository.markPrintJob(bill.jobId, "PRINTED");
    assert.equal(
      repository.getOrder(orderId).kitchenPrintedQuantities?.[itemId],
      2,
    );
    assert.throws(
      () => repository.queuePrint(orderId, "CUSTOMER_BILL", "ADDED"),
      /sólo admite/,
    );
  });
});
