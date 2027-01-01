import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { configuredTestRepository } from "./configured-test-repository";

function setup() {
  const repo = configuredTestRepository(":memory:", { seedStarterCatalog: true });
  repo.openCashSession({ openingAmountMinor: 0 });
  const user = (fullName: string, roleCode: "CASHIER" | "WAITER", pin: string) =>
    repo.createUser({ fullName, roleCode, pin, authorizerPin: "2468" });
  const cashier = user("Caja", "CASHIER", "1357");
  const waiter = user("Moza Ana", "WAITER", "1358");
  const otherWaiter = user("Mozo Luis", "WAITER", "1359");
  const inactive = user("Mozo inactivo", "WAITER", "1360");
  repo.db.prepare("UPDATE users SET active=0 WHERE id=?").run(inactive.id);
  const challengeId = repo.createWaiterChallenge(cashier.id, "CASHIER").challengeId;
  const token = repo.pairWaiterSession({ challengeId, pin: "1357" }).sessionToken;
  const table = repo.ensureTable(91);
  const line = { productId: "starter-gaseosa", quantity: 1 };
  const batch = (overrides: Record<string, unknown> = {}) => ({
    requestId: randomUUID(), action: "TABLE_BATCH", tableId: table.id,
    waiterUserId: waiter.id, expectedOrderId: null, expectedVersion: null,
    lines: [line], print: false, ...overrides,
  });
  const send = (command: Record<string, unknown>) => repo.submitCashierCommand(token, command);
  const tableState = () => repo.getCashierTables(token).tables.find(t => t.id === table.id)!;
  // Rejections may be audited; these are the business effects that must stay atomic.
  const effects = () => Object.fromEntries(
    ["orders", "order_items", "payments", "print_jobs"].map(name => [
      name, repo.db.prepare(`SELECT * FROM ${name} ORDER BY id`).all(),
    ]),
  );
  return { repo, token, cashier, waiter, otherWaiter, inactive, table, line, batch, send, tableState, effects };
}

test("caja abre y agrega a una mesa con mozo fijo, precio de salón y actor de caja", () => {
  const f = setup();
  try {
    const { repo, token, cashier, waiter, otherWaiter, inactive, table, batch, send, tableState } = f;
    assert.equal(repo.getCashierState(token).diningRoom, true);
    const waiters = repo.getCashierTables(token).waiters;
    assert.ok(waiters.some(w => w.id === waiter.id));
    assert.ok(waiters.some(w => w.id === otherWaiter.id));
    for (const id of [cashier.id, inactive.id, repo.currentUser().id])
      assert.ok(!waiters.some(w => w.id === id));
    const price = repo.getCashierMenu(token, 0).products.find(p => p.id === f.line.productId)!.salonPriceMinor;
    assert.ok(typeof price === "number");
    assert.equal(tableState().orderId, null);

    const request = batch();
    const first = send(request);
    assert.equal(first.created, true);
    assert.ok(first.orderId);
    const original = repo.getOrder(first.orderId!);
    assert.equal(original.type, "DINE_IN");
    assert.equal(original.waiterUserId, waiter.id);
    assert.equal(original.items[0]!.unitPriceMinorSnapshot, price);
    assert.equal(send(request).created, false);
    assert.throws(() => send({ ...request, lines: [{ ...f.line, quantity: 2 }] }));

    const state = tableState();
    assert.equal(state.orderId, original.id);
    assert.equal(state.waiterUserId, waiter.id);
    assert.notEqual(state.version, null);
    const next = batch({ expectedOrderId: state.orderId, expectedVersion: state.version,
      lines: [{ ...f.line, quantity: 2, notes: "Sin hielo" }] });
    assert.equal(send(next).orderId, original.id);
    const updated = repo.getOrder(original.id);
    assert.equal(updated.waiterUserId, waiter.id);
    assert.equal(updated.items.reduce((sum, item) => sum + item.quantity, 0), 3);
    assert.equal(tableState().id, table.id);
    const events = repo.db.prepare(
      "SELECT actor_user_id FROM domain_events WHERE aggregate_type='Order' AND aggregate_id=?",
    ).all(original.id) as { actor_user_id: string }[];
    assert.ok(events.length > 0);
    assert.ok(events.every(row => row.actor_user_id === cashier.id));
    assert.equal(repo.getCashierState(token).orders.length, 0);
    const waiterSession = repo.pairWaiterSession({
      challengeId: repo.createWaiterChallenge(waiter.id).challengeId, pin: "1358",
    }).sessionToken;
    assert.equal(repo.getWaiterTable(waiterSession, { tableId: table.id }).orderId, original.id);
    assert.throws(() => repo.getCashierTables(waiterSession));
    assert.throws(() => repo.submitCashierCommand(waiterSession, batch()));
  } finally { f.repo.close(); }
});

test("mesa ocupada, mozo distinto, versión atrasada y pedido ajeno no mezclan tandas", () => {
  const f = setup();
  try {
    const { repo, batch, send, tableState, otherWaiter } = f;
    const first = send(batch());
    const state = tableState();
    const otherTable = repo.ensureTable(92);
    const other = send(batch({ tableId: otherTable.id, waiterUserId: otherWaiter.id }));
    const before = f.effects();
    for (const command of [
      batch(),
      batch({ expectedOrderId: first.orderId, expectedVersion: state.version, waiterUserId: otherWaiter.id }),
      batch({ expectedOrderId: first.orderId, expectedVersion: Number(state.version) - 1 }),
      batch({ expectedOrderId: other.orderId, expectedVersion: state.version }),
      batch({ tableId: otherTable.id, expectedOrderId: first.orderId, expectedVersion: state.version }),
    ]) {
      assert.throws(() => send(command));
      assert.deepEqual(f.effects(), before);
    }
  } finally { f.repo.close(); }
});

test("rechaza controles inyectados y productos inválidos sin efectos parciales", () => {
  const f = setup();
  try {
    const { repo, batch, send, line, waiter, inactive, cashier } = f;
    const before = f.effects();
    for (const command of [
      batch({ waiterUserId: inactive.id }),
      batch({ waiterUserId: cashier.id }),
      batch({ waiterUserId: repo.currentUser().id }),
      batch({ waiterUserId: waiter.id, lines: [line, { productId: "missing", quantity: 1 }] }),
      batch({ lines: [{ ...line, quantity: 0 }] }),
      batch({ lines: [{ ...line, unitPriceMinorOverride: 1 }] }),
      batch({ lines: [{ ...line, action: "PAY", orderId: "other" }] }),
      batch({ orderId: "other", action: "TABLE_BATCH" }),
      batch({ action: "PAY" }),
    ]) {
      assert.throws(() => send(command));
      assert.deepEqual(f.effects(), before);
    }
  } finally { f.repo.close(); }
});

test("usa el precio vigente y respeta el bloqueo por pago sin división de cuenta", () => {
  const f = setup();
  try {
    const { repo, token, batch, send, tableState } = f;
    const first = send(batch());
    const original = repo.getOrder(first.orderId!);
    const price = original.items[0]!.unitPriceMinorSnapshot;
    const updatedPrice = price + 12345;
    repo.db.prepare(`UPDATE product_prices SET amount_minor=?
      WHERE product_id=? AND price_list_id=(SELECT id FROM price_lists WHERE code='SALON')`)
      .run(updatedPrice, f.line.productId);
    assert.equal(repo.getCashierMenu(token, 0).products.find(p => p.id === f.line.productId)?.salonPriceMinor, updatedPrice);
    const state = tableState();
    send(batch({ expectedOrderId: state.orderId, expectedVersion: state.version,
      lines: [{ productId: "starter-muzza-grande", quantity: 1 }, f.line] }));
    const updated = repo.getOrder(original.id);
    assert.equal(updated.items.find(i => i.id === original.items[0]!.id)?.unitPriceMinorSnapshot, price);
    assert.ok(updated.items.some(i => i.productId === f.line.productId && i.unitPriceMinorSnapshot === updatedPrice));

    // Only a split payment permits adding a round to a partially paid table.
    repo.db.prepare("UPDATE orders SET paid_minor=1, payment_status='PARTIALLY_PAID' WHERE id=?").run(original.id);
    const paidState = tableState();
    const before = f.effects();
    assert.throws(() => send(batch({ expectedOrderId: paidState.orderId, expectedVersion: paidState.version })));
    assert.deepEqual(f.effects(), before);
  } finally { f.repo.close(); }
});

test("Salón desactivado no permite consultar ni enviar pedidos de mesa", () => {
  const f = setup();
  try {
    const settings = f.repo.getSettings();
    settings.modules.diningRoom = false;
    f.repo.saveSettings(settings);
    assert.equal(f.repo.getCashierState(f.token).diningRoom, false);
    assert.throws(() => f.repo.getCashierTables(f.token), /Salón/);
    const before = f.effects();
    assert.throws(() => f.send(f.batch()));
    assert.deepEqual(f.effects(), before);
  } finally { f.repo.close(); }
});

test("la comanda de una mesa existente imprime sólo la nueva tanda una vez", () => {
  const f = setup();
  try {
    const { repo, send, batch, tableState } = f;
    const settings = repo.getSettings();
    settings.printing.kitchen.mode = "SYSTEM_DIRECT";
    settings.printing.kitchen.deviceName = "Cocina de prueba";
    repo.saveSettings(settings);
    const pizza = { productId: "starter-muzza-grande", quantity: 2 };
    const first = send(batch({ print: true, lines: [pizza] }));
    assert.ok(first.printJobId);
    repo.markPrintJob(first.printJobId, "PRINTED");
    const state = tableState();
    const second = batch({
      expectedOrderId: state.orderId, expectedVersion: state.version, print: true,
      lines: [{ ...pizza, quantity: 1 }],
    });
    const next = send(second);
    assert.ok(next.printJobId);
    assert.equal(send(second).printJobId, next.printJobId);
    assert.equal(repo.getPrintOrder(next.printJobId).items[0]!.quantity, 1);
    assert.equal(repo.getOrder(first.orderId).items[0]!.quantity, 3);
    assert.equal(repo.bootstrap().printJobs.length, 2);
  } finally { f.repo.close(); }
});

test("imprime comanda completa y cuenta sin cobrar; reintentos y perfiles son independientes", () => {
  const f = setup();
  try {
    const { repo, send, batch, tableState, table } = f;
    const settings = repo.getSettings();
    settings.printing.kitchen.mode = "SYSTEM_DIRECT";
    settings.printing.kitchen.deviceName = "Cocina de prueba";
    settings.printing.bill.mode = "SYSTEM_DIRECT";
    settings.printing.bill.deviceName = "Cuenta de prueba";
    repo.saveSettings(settings);
    const first = send(batch({ print: true }));
    assert.ok(first.printJobId);
    repo.markPrintJob(first.printJobId, "PRINTED");
    const state = tableState();
    const next = send(batch({ expectedOrderId: first.orderId, expectedVersion: state.version,
      lines: [{ ...f.line, quantity: 2 }], print: true }));
    assert.ok(next.printJobId);
    repo.markPrintJob(next.printJobId, "PRINTED");
    const current = tableState();
    assert.equal(current.printOrderId, first.orderId);
    assert.deepEqual(current.kitchenJob, { id: next.printJobId, status: "PRINTED" });
    const command = (kind: string) => ({ action: "TABLE_PRINT", requestId: randomUUID(), tableId: table.id,
      expectedOrderId: current.printOrderId, expectedVersion: current.version, kind });
    const business = () => {
      const { orders, order_items, payments } = f.effects();
      return { orders, order_items, payments };
    };
    const before = business();
    const request = command("KITCHEN_ORDER");
    const kitchen = send(request);
    assert.equal(kitchen.created, true);
    assert.equal(kitchen.printKind, "KITCHEN_ORDER");
    assert.equal(kitchen.orderId, first.orderId);
    assert.ok(kitchen.printJobId);
    assert.equal(repo.getPrintOrder(kitchen.printJobId).items[0]!.quantity, 3);
    assert.equal(repo.getPrintOrder(kitchen.printJobId).isReprint, true);
    assert.equal(send(request).printJobId, kitchen.printJobId);
    assert.equal(send(request).created, false);
    assert.throws(() => send({ ...request, kind: "CUSTOMER_BILL" }));
    assert.throws(() => send(command("KITCHEN_ORDER")), /en curso/);
    const bill = send(command("CUSTOMER_BILL"));
    assert.ok(bill.printJobId);
    assert.equal(bill.printKind, "CUSTOMER_BILL");
    assert.deepEqual(tableState().billJob, { id: bill.printJobId, status: "QUEUED" });
    assert.equal(repo.getPrintOrder(bill.printJobId).items[0]!.quantity, 3);
    const jobs = repo.db.prepare("SELECT id, printer_name FROM print_jobs WHERE id IN (?,?)").all(
      kitchen.printJobId, bill.printJobId) as { id: string; printer_name: string }[];
    assert.equal(jobs.find(j => j.id === kitchen.printJobId)?.printer_name, "Cocina de prueba");
    assert.equal(jobs.find(j => j.id === bill.printJobId)?.printer_name, "Cuenta de prueba");
    assert.deepEqual(business(), before);
    assert.equal(repo.bootstrap().printJobs.length, 4);
    repo.markPrintJob(bill.printJobId, "PRINTED");
    assert.deepEqual(tableState().billJob, { id: bill.printJobId, status: "PRINTED" });
    assert.equal(repo.getOrder(first.orderId).paidMinor, 0);
    assert.equal(tableState().orderId, first.orderId);
    const copy = send(command("CUSTOMER_BILL"));
    assert.equal(repo.getPrintOrder(copy.printJobId!).isReprint, true);
    repo.markPrintJob(copy.printJobId!, "FAILED");
    assert.deepEqual(tableState().billJob, { id: copy.printJobId, status: "FAILED" });
  } finally { f.repo.close(); }
});

test("impresión de mesa rechaza referencias obsoletas y campos inyectados sin efectos", () => {
  const f = setup();
  try {
    const { repo, send, batch, tableState, table } = f;
    const settings = repo.getSettings();
    settings.printing.kitchen.mode = "SYSTEM_DIRECT";
    settings.printing.kitchen.deviceName = "Cocina";
    settings.printing.bill.mode = "SYSTEM_DIRECT";
    settings.printing.bill.deviceName = "Cuenta";
    repo.saveSettings(settings);
    const first = send(batch());
    const otherTable = repo.ensureTable(92);
    const other = send(batch({ tableId: otherTable.id }));
    const state = tableState();
    const command = { action: "TABLE_PRINT", requestId: randomUUID(), tableId: table.id,
      expectedOrderId: first.orderId, expectedVersion: state.version, kind: "KITCHEN_ORDER" };
    settings.printing.bill.mode = "SYSTEM_DIALOG";
    repo.saveSettings(settings);
    assert.equal(repo.getCashierTables(f.token).canPrintBill, false);
    assert.throws(() => send({ ...command, kind: "CUSTOMER_BILL" }), /impresora directa de cuentas/);
    const before = f.effects();
    for (const patch of [
      { expectedVersion: Number(state.version) - 1 }, { expectedOrderId: other.orderId },
      { tableId: otherTable.id }, { tableId: "missing" }, { kind: "OTHER" },
      { orderId: other.orderId }, { printDriver: "other" }, { payments: [] },
      { scope: "ADDED" }, { waiterUserId: f.waiter.id }, { price: 1 },
    ]) {
      assert.throws(() => send({ ...command, ...patch }));
      assert.deepEqual(f.effects(), before);
    }
  } finally { f.repo.close(); }
});

test("permiso de impresión independiente del cobro y mesa pagada disponible hasta entregar", () => {
  const f = setup();
  try {
    const { repo, send, batch, tableState, table, cashier } = f;
    const settings = repo.getSettings();
    settings.printing.bill.mode = "SYSTEM_DIRECT";
    settings.printing.bill.deviceName = "Cuenta";
    repo.saveSettings(settings);
    const first = send(batch());
    const order = repo.getOrder(first.orderId!);
    repo.payOrder({ orderId: order.id, payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
    const state = tableState();
    assert.equal(state.printOrderId, order.id);
    const command = () => ({ action: "TABLE_PRINT", requestId: randomUUID(), tableId: table.id,
      expectedOrderId: order.id, expectedVersion: state.version, kind: "CUSTOMER_BILL" });
    assert.throws(() => send({ ...command(), kind: "KITCHEN_ORDER" }), /impresora directa de cocina/);
    repo.db.prepare("DELETE FROM role_permissions WHERE role_id=(SELECT role_id FROM users WHERE id=?) AND permission_code IN ('*','orders.reprint')")
      .run(cashier.id);
    assert.equal(tableState().printOrderId, undefined);
    const before = f.effects();
    assert.throws(() => send(command()), /permiso/);
    assert.deepEqual(f.effects(), before);
    repo.db.prepare("INSERT OR IGNORE INTO role_permissions(role_id,permission_code) SELECT role_id,'orders.reprint' FROM users WHERE id=?").run(cashier.id);
    const bill = send(command());
    assert.ok(bill.printJobId);
    repo.markPrintJob(bill.printJobId, "PRINTED");
    repo.completeOrder({ orderId: order.id, payments: [], finalStatus: "DELIVERED" });
    assert.equal(tableState().printOrderId, undefined);
    assert.throws(() => send(command()), /mesa cambió/);
  } finally { f.repo.close(); }
});
