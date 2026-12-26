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

test("la cuenta conserva las bebidas y nombres originales, cocina sólo recibe preparaciones y sus cambios", () => {
  withRepository((repo) => {
    repo.db.exec(`UPDATE products SET print_in_kitchen=0 WHERE id='starter-gaseosa';
      UPDATE products SET kitchen_name='Muzza G' WHERE id='starter-muzza-grande';`);
    const orderId = makeOrder(repo);
    const pizza = repo.getOrder(orderId).items[0]!;
    const mixed = repo.addOrderItem({ orderId, productId: "starter-gaseosa", notes: "Con hielo" });
    const drink = mixed.items[1]!;
    const job = repo.queuePrint(orderId, "KITCHEN_ORDER");
    const ticket = repo.getPrintOrder(job.jobId);
    assert.deepEqual(ticket.items.map(i => i.productNameSnapshot), ["Muzza G"]);
    repo.markPrintJob(job.jobId, "PRINTED");
    const bill = repo.queuePrint(orderId, "CUSTOMER_BILL");
    const receipt = repo.getPrintOrder(bill.jobId);
    assert.deepEqual(receipt.items.map(i => i.productNameSnapshot), [pizza.productNameSnapshot, drink.productNameSnapshot]);
    assert.equal(receipt.totalMinor, pizza.lineTotalMinor + drink.lineTotalMinor);
    repo.markPrintJob(bill.jobId, "PRINTED");
    repo.updateOrderItemQuantity({ orderId, itemId: drink.id, quantity: 2 });
    assert.deepEqual(repo.getOrder(orderId).kitchenChanges?.lines, []);
    assert.throws(() => repo.queuePrint(orderId, "KITCHEN_ORDER", "ADDED"), /No hay productos/);
    repo.db.exec("UPDATE products SET kitchen_name='P1' WHERE id='starter-muzza-grande'");
    const updated = repo.addOrderItem({ orderId, productId: pizza.productId! });
    assert.equal(updated.items.length, 3, "no agrupa bajo el alias anterior");
    const added = repo.queuePrint(orderId, "KITCHEN_ORDER", "ADDED");
    assert.deepEqual(repo.getPrintOrder(added.jobId).items.map(i => i.productNameSnapshot), ["P1"]);
    repo.markPrintJob(added.jobId, "PRINTED");
    repo.removeOrderItem(orderId, pizza.id);
    repo.removeOrderItem(orderId, updated.items[2]!.id);
    const changes = repo.queuePrint(orderId, "KITCHEN_ORDER", "CHANGES");
    assert.deepEqual(repo.getPrintOrder(changes.jobId).kitchenChanges?.lines.map(l =>
      [l.action, l.item.productNameSnapshot]), [["REMOVE", "Muzza G"], ["REMOVE", "P1"]]);
    repo.markPrintJob(changes.jobId, "PRINTED");
    assert.throws(() => repo.queuePrint(orderId, "KITCHEN_ORDER"), /no tiene productos para imprimir/);
    assert.deepEqual(repo.getOrder(orderId).kitchenPrintedQuantities, {});
    assert.equal(repo.getPrintOrder(repo.queuePrint(orderId, "CUSTOMER_BILL").jobId).items[0]!.quantity, 2);
  });
});

test("las mitades y los componentes del combo usan su propia configuración sin alterar el pedido", () => {
  withRepository((repo) => {
    repo.db.exec(`UPDATE products SET print_in_kitchen=0 WHERE id='starter-gaseosa';
      UPDATE products SET kitchen_name='MZ' WHERE id='starter-muzza-grande';`);
    const combo = repo.createCombo({
      categoryId: "category-1", name: "Promo familiar", kitchenName: "Promo 1",
      prices: [{ priceListCode: "TAKEAWAY", amountMinor: 1000000 }, { priceListCode: "SALON", amountMinor: 1000000 }],
      reason: "Prueba de cocina", authorizerPin: "2468", idempotencyKey: randomUUID(),
      definition: { slots: [
        { id: "pizza", name: "Pizza", quantity: 1, productIds: ["starter-muzza-grande"] },
        { id: "drink", name: "Bebida", quantity: 1, productIds: ["starter-gaseosa"] },
      ] },
    });
    repo.openCashSession({ openingAmountMinor: 0 });
    const { id: orderId } = repo.createOrder({ type: "TAKEAWAY", customerName: "Prueba", customerPhone: "1111111111" });
    repo.addHalfAndHalfItem({ orderId, firstProductId: "starter-muzza-grande", secondProductId: "starter-napo-grande" });
    repo.addComboItem({ orderId, comboProductId: combo.id, idempotencyKey: randomUUID(), selections: [
      { slotId: "pizza", productId: "starter-muzza-grande" }, { slotId: "drink", productId: "starter-gaseosa" },
    ] });
    const original = repo.confirmOrder({ orderId });
    const ticket = repo.getPrintOrder(repo.queuePrint(orderId, "KITCHEN_ORDER").jobId);
    assert.deepEqual(ticket.items[0]!.halves.map(h => h.nameSnapshot), ["MZ", original.items[0]!.halves[1]!.nameSnapshot]);
    assert.equal(ticket.items[1]!.productNameSnapshot, "Promo 1");
    assert.deepEqual(ticket.items[1]!.comboComponents?.map(c => c.nameSnapshot), ["MZ"]);
    const bill = repo.getPrintOrder(repo.queuePrint(orderId, "CUSTOMER_BILL").jobId);
    assert.deepEqual(bill.items, original.items);
    assert.equal(bill.items[1]!.comboComponents?.length, 2);
  });
});

test("modificaciones: bajas, notas y agregados usan el último éxito, aun tras reabrir la base", () => {
  withRepository((repo, path) => {
    const orderId = makeOrder(repo);
    const id = repo.getOrder(orderId).items[0]!.id;
    const changes = () => repo.queuePrint(orderId, "KITCHEN_ORDER", "CHANGES");
    assert.throws(changes, /completa/);
    repo.markPrintJob(repo.queuePrint(orderId, "KITCHEN_ORDER").jobId, "PRINTED");
    assert.throws(changes, /No hay modificaciones/);
    const added = repo.addOrderItem({ orderId, productId: "starter-napo-grande", quantity: 2 });
    const removed = added.items.find((item) => item.id !== id)!;
    repo.markPrintJob(repo.queuePrint(orderId, "KITCHEN_ORDER", "ADDED").jobId, "PRINTED");
    repo.removeOrderItem(orderId, removed.id);
    repo.updateOrderItemNotes({ orderId, itemId: id, notes: "Sin ajo" });
    repo.addOrderItem({ orderId, productId: "starter-emp-carne" });
    assert.throws(() => repo.queuePrint(orderId, "CUSTOMER_BILL", "CHANGES"), /sólo admite/);
    assert.throws(() => repo.queuePrint(orderId, "KITCHEN_ORDER", "ADDED"), /modificaciones/);
    repo.markPrintJob(repo.queuePrint(orderId, "CUSTOMER_BILL").jobId, "PRINTED");
    const cancelled = changes();
    const ticket = repo.getPrintOrder(cancelled.jobId);
    assert.equal(ticket.isReprint, false);
    assert.equal(ticket.kitchenPrintScope, "CHANGES");
    assert.equal(ticket.kitchenChanges?.revision, 1);
    assert.deepEqual(
      ticket.kitchenChanges?.lines.map(({ action, item }) => [
        action,
        item.productId,
        item.quantity,
        item.notes,
      ]),
      [
        ["CHANGE", "starter-muzza-grande", 1, "Sin ajo"],
        ["REMOVE", "starter-napo-grande", 2, null],
        ["ADD", "starter-emp-carne", 1, null],
      ],
    );
    repo.discardPrintJob(cancelled.jobId);
    const job = changes();
    assert.throws(changes, /en curso/);
    repo.markPrintJob(job.jobId, "FAILED", "Sin papel");
    assert.throws(changes, /modificación pendiente/);
    repo.markPrintJob(repo.queuePrint(orderId, "CUSTOMER_BILL").jobId, "PRINTED");
    repo.updateOrderItemNotes({ orderId, itemId: id, notes: null });
    assert.equal(repo.getOrder(orderId).kitchenChanges?.revision, 1);
    repo.preparePrintRetry(job.jobId);
    assert.deepEqual(repo.getPrintOrder(job.jobId), ticket);
    repo.markPrintJob(job.jobId, "PRINTED");
    const reopened = configuredTestRepository(path, { adminPin: "2468", seedStarterCatalog: true });
    try {
      const next = reopened.queuePrint(orderId, "KITCHEN_ORDER", "CHANGES");
      const diff = reopened.getPrintOrder(next.jobId).kitchenChanges!;
      assert.equal(diff.revision, 2);
      assert.equal(diff.lines.length, 1);
      const line = diff.lines[0]!;
      assert.ok(line.action === "CHANGE");
      assert.equal(line.previous.notes, "Sin ajo");
      assert.equal(line.item.notes, null);
      reopened.confirmPrintReceived(next.jobId);
      assert.throws(changes, /No hay modificaciones/);
      assert.equal(repo.getOrder(orderId).items.length, 2);
    } finally {
      reopened.close();
    }
  });
});

test("un ticket antiguo completo permite cambios; los parciales incompletos no inventan datos", () => {
  withRepository((repo) => {
    const orderId = makeOrder(repo);
    const first = repo.queuePrint(orderId, "KITCHEN_ORDER");
    const legacy = (jobId: string) =>
      repo.db
        .prepare(
          "UPDATE print_jobs SET kitchen_snapshot_json=json_remove(kitchen_snapshot_json,'$.baseline') WHERE id=?",
        )
        .run(jobId);
    legacy(first.jobId);
    repo.markPrintJob(first.jobId, "PRINTED");
    const itemId = repo.getOrder(orderId).items[0]!.id;
    repo.updateOrderItemQuantity({ orderId, itemId, quantity: 2 });
    assert.equal(repo.getOrder(orderId).kitchenChanges?.lines[0]?.action, "ADD");
    const added = repo.queuePrint(orderId, "KITCHEN_ORDER", "ADDED");
    legacy(added.jobId);
    repo.markPrintJob(added.jobId, "PRINTED");
    repo.updateOrderItemQuantity({ orderId, itemId, quantity: 1 });
    assert.throws(() => repo.queuePrint(orderId, "KITCHEN_ORDER", "CHANGES"), /completa/);
    repo.markPrintJob(repo.queuePrint(orderId, "KITCHEN_ORDER").jobId, "PRINTED");
    repo.db.prepare("UPDATE orders SET notes=? WHERE id=?").run("Sin sal", orderId);
    const onlyNotes = repo.queuePrint(orderId, "KITCHEN_ORDER", "CHANGES");
    const ticket = repo.getPrintOrder(onlyNotes.jobId);
    assert.deepEqual(ticket.items, []);
    assert.deepEqual(ticket.kitchenChanges?.notes, { before: null, after: "Sin sal" });
  });
});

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
