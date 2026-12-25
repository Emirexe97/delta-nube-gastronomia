import assert from "node:assert/strict";
import test from "node:test";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { SqliteGastronomyRepository } from "./sqlite-repository";

function setup() {
  const repo = new SqliteGastronomyRepository(":memory:", { adminPin: "2468", seedStarterCatalog: true });
  // Cheap fixture hashes keep comparison-count tests deterministic. Production
  // PIN creation and its cost are covered separately by user-pin-work.test.
  repo.db.prepare("UPDATE users SET must_change_pin=0,pin_hash=? WHERE id='user-admin'").run(bcrypt.hashSync("2468", 4));
  const now = new Date().toISOString();
  const put = repo.db.prepare(`INSERT INTO users(id,staff_number,full_name,role_id,pin_hash,must_change_pin,active,created_at,updated_at)
    VALUES (?,?,?,?,?,0,1,?,?)`);
  for (const [name, number, pin] of [["manager", 2, "3691"], ["cashier", 3, "4637"], ["waiter", 4, "5432"]] as const)
    put.run(name, number, name, "role-" + name, bcrypt.hashSync(pin, 4), now, now);
  return repo;
}

test("cuenta, permisos, cobro y autoría se mantienen separados durante el turno", async () => {
  const repo = setup();
  try {
    assert.equal(repo.getOperatorSession().identified, false);
    assert.equal(repo.canAuthorizeAsOperator("orders.cancel"), false);
    await repo.switchOperator({ userId: "cashier", pin: "4637" });
    const session = repo.openCashSession({ openingAmountMinor: 100000 });
    assert.equal(session.openedByUserId, "cashier");
    await repo.switchOperator({ userId: "waiter", pin: "5432" });
    const { cashSession } = repo.bootstrap();
    assert.equal(cashSession!.expectedAmountMinor, 0);
    assert.equal(cashSession!.movements, undefined);
    assert.throws(() => repo.closeCashSession({ countedAmountMinor: 100000 }), /permiso/);
    const first = repo.ensureTable(73);
    const second = repo.ensureTable(74);
    const order = repo.createOrder({ type: "DINE_IN", tableId: first.id });
    const orderId = order.id;
    assert.equal(order.waiterUserId, "waiter");
    repo.addOrderItem({ orderId, productId: "starter-muzza-grande", quantity: 1 });
    repo.confirmOrder({ orderId });
    const moved = repo.changeOrderTable({ orderId, targetTableId: second.id, reason: "Ventana", authorizerPin: "" });
    assert.equal(moved.tableId, second.id);
    const input = { orderId, reason: "Promoción", value: 10, mode: "PERCENTAGE" as const, authorizerPin: "" };
    assert.throws(() => repo.applyOrderDiscount(input), /PIN/);
    assert.throws(() => repo.cancelOrder({ orderId, reason: "Error", authorizerPin: "" }), /PIN/);
    assert.throws(() => repo.payOrder({ orderId, payments: [{ methodCode: "CASH", amountMinor: moved.totalMinor }] }), /permiso/);
    await repo.switchOperator({ userId: "manager", pin: "3691" });
    const discounted = repo.applyOrderDiscount(input);
    assert.equal(discounted.totalMinor, 1350000);
    assert.throws(() => repo.applyOrderDiscount({ ...input, authorizerPin: "0000" }), /PIN/);
    assert.throws(() => repo.registerCashMovement({ type: "WITHDRAWAL", reason: "No omitir PIN", amountMinor: 100, authorizerPin: "" }), /PIN/);
    await repo.switchOperator({ userId: "cashier", pin: "4637" });
    const paid = repo.completeOrder({ orderId, finalStatus: "DELIVERED", payments: [{ methodCode: "CASH", amountMinor: discounted.totalMinor }] });
    assert.equal(paid.payments.length, 1);
    const closed = repo.closeCashSession({ countedAmountMinor: 1450000, closingFloatAmountMinor: 100000 });
    assert.equal(closed.differenceMinor, 0);
    assert.equal(closed.closedByName, "cashier");
    const single = (sql: string) => repo.db.prepare(sql).pluck().get(orderId);
    assert.equal(single("SELECT created_by_user_id FROM payments WHERE order_id=?"), "cashier");
    assert.equal(single("SELECT user_id FROM cash_movements WHERE order_id=? AND type='SALE'"), "cashier");
    assert.equal(single("SELECT operator_user_id FROM audit_log WHERE entity_id=? AND action='ORDER_TABLE_CHANGED'"), "waiter");
    assert.equal(single("SELECT authorizer_user_id FROM audit_log WHERE entity_id=? AND action='ORDER_DISCOUNT_APPLIED'"), "manager");
    assert.doesNotMatch(JSON.stringify(repo.db.prepare("SELECT before_json,after_json FROM audit_log").all()), /authorizerPin|pin_hash|"pin":/);
  } finally { repo.close(); }
});

test("la sesión móvil sigue con su propio actor al cambiar o bloquear el puesto y se revoca al cerrar", async () => {
  const repo = setup();
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    const table = repo.ensureTable(80);
    const { challengeId } = repo.createWaiterChallenge("waiter");
    const { sessionToken } = repo.pairWaiterSession({ challengeId, pin: "5432" });
    const batch = (expectedOrderId?: string) => repo.submitWaiterBatch(sessionToken, {
      requestId: randomUUID(), tableId: table.id, submittedAt: new Date().toISOString(),
      printMode: "NONE", expectedOrderId,
      lines: [{ lineId: randomUUID(), productId: "starter-muzza-grande", quantity: 1 }],
    });
    await repo.switchOperator({ userId: "cashier", pin: "4637" });
    const id = batch().orderId!;
    repo.lockOperator();
    assert.equal(batch(id).orderId, id);
    const events = repo.db.prepare("SELECT actor_user_id FROM domain_events WHERE aggregate_id=?").all(id) as { actor_user_id: string }[];
    assert.ok(events.length > 1 && events.every(row => row.actor_user_id === "waiter"));
    assert.equal(repo.getOperatorSession().locked, true);
    await repo.switchOperator({ userId: "cashier", pin: "4637" });
    const order = repo.getOrder(id);
    assert.equal(order.totalMinor, 3000000);
    repo.completeOrder({ orderId: id, finalStatus: "DELIVERED", payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }] });
    assert.equal(repo.closeCashSession({ countedAmountMinor: order.totalMinor }).differenceMinor, 0);
    repo.openCashSession({ openingAmountMinor: 0 });
    assert.throws(() => batch(), /sesión|turno|vincula|vigente/i);
    assert.equal(repo.bootstrap().orders.length, 0);
  } finally { repo.close(); }
});

test("una comparación por identificación y por autorización habitual, sin confiar en un PIN anterior", async () => {
  const repo = setup();
  const original = bcrypt.compare;
  let count = 0;
  (bcrypt as any).compare = async (pin: string, hash: string) => { count++; return original(pin, hash); };
  try {
    await repo.switchOperator({ userId: "cashier", pin: "4637" });
    assert.equal(count, 1);
    repo.openCashSession({ openingAmountMinor: 20000 });
    const withdraw = async (pin: string) => {
      const data = { type: "WITHDRAWAL" as const, amountMinor: 200, authorizerPin: pin, reason: "Banco" };
      count = 0;
      await repo.withPreparedUserPins(data, () => repo.registerCashMovement(data));
      return count;
    };
    assert.equal(await withdraw("3691"), 4);
    assert.equal(await withdraw("3691"), 1);
    await assert.rejects(withdraw("0000"), /PIN/);
    assert.equal(count, 4);
    const log = repo.db.prepare("SELECT operator_user_id, authorizer_user_id FROM audit_log WHERE action='CASH_WITHDRAWAL'").all();
    assert.equal(log.length, 2);
    assert.deepEqual(log[0], { operator_user_id: "cashier", authorizer_user_id: "manager" });
    repo.db.prepare("DELETE FROM role_permissions WHERE role_id='role-manager' AND permission_code='cash.withdraw'").run();
    await assert.rejects(withdraw("3691"), /permiso/);
    repo.db.prepare("UPDATE users SET pin_hash=? WHERE id='waiter'").run(bcrypt.hashSync("3691", 4));
    await assert.rejects(withdraw("3691"), /ambiguo/);
    assert.equal(count, 4);
    assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 19600);
  } finally { bcrypt.compare = original; repo.close(); }
});

test("cancelar ACCOUNT exige autorización de devolución además de cancelación y conserva la autoría", async () => {
  const repo = setup();
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    const customer = repo.createCustomer({ name: "Ana", phone: "1144445555" });
    const { id: orderId } = repo.createOrder({ type: "TAKEAWAY", customerId: customer.id, customerName: customer.name, customerPhone: customer.phone });
    repo.addOrderItem({ orderId, productId: "starter-muzza-grande" });
    const { totalMinor } = repo.confirmOrder({ orderId });
    const paid = repo.payOrder({ orderId, payments: [{ methodCode: "ACCOUNT", amountMinor: totalMinor }] });
    const input = { orderId, reason: "Venta duplicada", authorizerPin: "3691" };
    await repo.switchOperator({ userId: "manager", pin: "3691" });
    assert.throws(() => repo.cancelOrder({ ...input, authorizerPin: "" }), /PIN/);
    await repo.switchOperator({ userId: "waiter", pin: "5432" });
    assert.throws(() => repo.cancelOrder(input), /permiso/);
    await repo.switchOperator({ userId: "cashier", pin: "4637" });
    repo.db.prepare("DELETE FROM role_permissions WHERE role_id='role-manager' AND permission_code='payments.refund'").run();
    assert.throws(() => repo.cancelOrder(input), /permiso/);
    assert.equal(repo.getOrder(orderId).paidMinor, totalMinor);
    repo.cancelOrder({ ...input, authorizerPin: "2468" });
    const approvals = repo.db.prepare(`SELECT operator_user_id, authorizer_user_id FROM audit_log
      WHERE entity_id IN (?, ?) AND action IN ('PAYMENT_REFUNDED', 'ORDER_CANCELLED')`).all(orderId, paid.payments[0]!.id);
    assert.deepEqual(approvals, Array(2).fill({ operator_user_id: "cashier", authorizer_user_id: "user-admin" }));
  } finally { repo.close(); }
});

test("cancelación autorizada una sola vez y bloqueo si cambia el operador o sus credenciales", async () => {
  const repo = setup();
  try {
    repo.openCashSession({ openingAmountMinor: 10000 });
    const { id: orderId } = repo.createOrder({ type: "TAKEAWAY", customerName: "Ana", customerPhone: "1144445555" });
    repo.addOrderItem({ orderId, productId: "starter-muzza-grande", quantity: 1 });
    repo.confirmOrder({ orderId });
    const input = { orderId, reason: "Duplicado", authorizerPin: "" };
    assert.throws(() => repo.cancelOrder(input), /PIN/);
    await repo.switchOperator({ userId: "manager", pin: "3691" });
    await assert.rejects(repo.switchOperator({ userId: "user-admin", pin: "3691" }), /PIN/);
    assert.equal(repo.currentUser().id, "manager");
    assert.equal(repo.cancelOrder(input).operationalStatus, "CANCELLED");
    const pending = repo.withPreparedUserPins({ authorizerPin: "2468" }, () => { throw Error("no escribir"); });
    repo.lockOperator();
    await assert.rejects(pending, /bloqueado|operador/);
    assert.throws(() => repo.bootstrap(), /bloqueado/);
    const changing = repo.switchOperator({ userId: "cashier", pin: "4637" });
    repo.db.prepare("UPDATE users SET active=0 WHERE id='cashier'").run();
    await assert.rejects(changing, /Cambió/);
    assert.equal(repo.getOperatorSession().locked, true);
    await repo.switchOperator({ userId: "waiter", pin: "5432" });
    repo.db.prepare("UPDATE users SET pin_hash=? WHERE id='waiter'").run(bcrypt.hashSync("1357", 4));
    assert.throws(() => repo.bootstrap(), /bloqueado/);
    assert.equal(repo.getOperatorSession().identified, false);
  } finally { repo.close(); }
});
