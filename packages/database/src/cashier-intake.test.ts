import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { configuredTestRepository } from "./configured-test-repository";

function setup() {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  repo.openCashSession({ openingAmountMinor: 0 });
  const operator = repo.createUser({
    fullName: "Luz",
    roleCode: "CASHIER",
    pin: "1357",
    authorizerPin: "2468",
  });
  function pair() {
    const { challengeId } = repo.createWaiterChallenge(operator.id, "CASHIER");
    return repo.pairWaiterSession({ challengeId, pin: "1357" }).sessionToken;
  }
  const phone = pair();
  function send(action: string, data: Record<string, unknown>, token = phone) {
    return repo.submitCashierCommand(token, {
      requestId: randomUUID(),
      action,
      ...data,
    });
  }
  return { repo, pair, phone, send, operator };
}

test("revoke a mobile draft to recover the shift, discard it with another operator, and reject stale QR/session", async () => {
  const { repo, phone, operator } = setup();
  try {
    const admin = repo.currentUser();
    const staleChallenge = repo.createWaiterChallenge(
      operator.id,
      "CASHIER",
    ).challengeId;
    const { orderId } = repo.submitCashierCommand(phone, {
      requestId: randomUUID(),
      action: "CREATE",
      type: "TAKEAWAY",
      channel: "PHONE",
    });
    repo.submitCashierCommand(phone, {
      requestId: randomUUID(),
      action: "ADD",
      orderId,
      revision: 1,
      productId: "starter-gaseosa",
    });
    const draft = repo.getOrder(orderId);
    const shiftId = repo.bootstrap().cashSession!.id;
    const stockBefore = repo.db
      .prepare("SELECT id, stock_minor FROM products ORDER BY id")
      .all();
    const paymentCountBefore = (
      repo.db.prepare("SELECT COUNT(*) AS n FROM payments").get() as {
        n: number;
      }
    ).n;
    const printCountBefore = repo.bootstrap().printJobs.length;

    assert.equal(draft.lifecycleStatus, "DRAFT");
    assert.equal(draft.operationalStatus, "PENDING");
    assert.equal(draft.intake?.owner, "MOBILE");
    assert.equal(draft.intake?.state, "EDITING");
    assert.equal(draft.items[0]?.productId, "starter-gaseosa");
    assert.throws(
      () =>
        repo.closeCashSession({
          countedAmountMinor: repo.bootstrap().cashSession!.expectedAmountMinor,
        }),
      (error: unknown) =>
        error instanceof Error && error.message.includes(`#${draft.number}`),
    );
    assert.equal(repo.bootstrap().cashSession?.id, shiftId);
    assert.equal(repo.bootstrap().cashSession?.status, "OPEN");

    // Revoking the device is the POS recovery action; it must release this exact draft.
    repo.revokeWaiterDevice(repo.requireCashierSession(phone).sessionId);
    assert.equal(repo.getOrder(orderId).intake?.owner, "FREE");
    assert.throws(() => repo.getCashierState(phone), /venció o fue revocada/);

    const other = repo.createUser({
      fullName: "Mateo",
      roleCode: "CASHIER",
      pin: "5791",
      authorizerPin: "2468",
    });
    await repo.switchOperator({ userId: other.id, pin: "5791" });
    assert.throws(
      () => repo.updateOrderIntake({ orderId, revision: 2, action: "CLAIM" }),
      /cambió/,
    );
    const taken = repo.updateOrderIntake({
      orderId,
      revision: 3,
      action: "CLAIM",
    });
    assert.equal(taken.intake?.owner, "DESKTOP");
    assert.equal(taken.intake?.ownerName, "Mateo");
    repo.discardDraftOrder(orderId);
    assert.throws(() => repo.getOrder(orderId), /no encontrado|no existe/i);
    assert.equal(
      (
        repo.db.prepare("SELECT COUNT(*) AS n FROM payments").get() as {
          n: number;
        }
      ).n,
      paymentCountBefore,
    );
    assert.equal(repo.bootstrap().printJobs.length, printCountBefore);
    assert.deepEqual(
      repo.db.prepare("SELECT id, stock_minor FROM products ORDER BY id").all(),
      stockBefore,
    );

    await repo.switchOperator({ userId: admin.id, pin: "2468" });
    assert.equal(
      repo.closeCashSession({
        countedAmountMinor: repo.bootstrap().cashSession!.expectedAmountMinor,
      }).status,
      "CLOSED",
    );
    const nextShift = repo.openCashSession({ openingAmountMinor: 0 });
    assert.notEqual(nextShift.id, shiftId);
    assert.throws(
      () =>
        repo.submitCashierCommand(phone, {
          requestId: randomUUID(),
          action: "CREATE",
          type: "TAKEAWAY",
        }),
      /venció o fue revocada/,
    );
    assert.throws(
      () =>
        repo.pairWaiterSession({ challengeId: staleChallenge, pin: "1357" }),
      /QR venció o fue bloqueado/,
    );
  } finally {
    repo.close();
  }
});

test("a manual customer after a POS handoff must not inherit the old customer account", () => {
  const { repo, send } = setup();
  try {
    const old = repo.createCustomer({ name: "Marta", phone: "1111111111" });
    const order = repo.createOrder({ type: "TAKEAWAY", customerId: old.id });
    const released = repo.updateOrderIntake({
      orderId: order.id,
      revision: 0,
      action: "RELEASE",
      fields: {
        type: "TAKEAWAY",
        customerId: null,
        customerName: "Sol",
        customerPhone: "2222222222",
      },
    });
    assert.equal(released.customerId, null);
    send("CLAIM", { orderId: order.id, revision: 1, state: "EDITING" });
    send("DETAILS", {
      orderId: order.id,
      revision: 2,
      customerId: null,
      customerName: "Sol",
      customerPhone: "2222222222",
      notes: "Salsa aparte",
    });
    assert.equal(repo.getOrder(order.id).customerNameSnapshot, "Sol");
    assert.equal(repo.getOrder(order.id).customerId, null);
    assert.equal(
      repo.getCustomerProfile({ customerId: old.id, page: 1, pageSize: 1 })
        .customer.name,
      "Marta",
    );
  } finally {
    repo.close();
  }
});

test("two drafts, two phones, exclusive assignment, stale revisions and POS recovery", () => {
  const { repo, phone, pair, send } = setup();
  try {
    const other = pair();
    const local = repo.createOrder({ type: "TAKEAWAY" });
    const saved = repo.updateOrderIntake({
      orderId: local.id,
      revision: 0,
      action: "EDIT",
      channel: "WHATSAPP",
      state: "WAITING",
      fields: { type: "TAKEAWAY", customerName: "Inés", customerPhone: "115" },
    });
    const request = {
      action: "CREATE",
      requestId: randomUUID(),
      type: "DELIVERY",
      channel: "PHONE",
    };
    const { orderId } = repo.submitCashierCommand(phone, request);
    assert.equal(repo.submitCashierCommand(phone, request).created, false);
    assert.throws(
      () => repo.submitCashierCommand(phone, { ...request, type: "TAKEAWAY" }),
      /datos diferentes/,
    );
    assert.equal(repo.bootstrap().orders.length, 2);
    assert.equal(repo.getOrder(local.id).customerPhoneSnapshot, "115");
    assert.equal(saved.intake?.state, "WAITING");
    assert.ok(
      repo.getCashierState(phone).orders.find((o) => o.id === orderId)?.intake
        .mine,
    );
    assert.equal(
      repo.getCashierState(other).orders.find((o) => o.id === orderId)?.intake
        .mine,
      false,
    );
    assert.throws(
      () =>
        send(
          "ADD",
          { orderId, revision: 1, productId: "starter-gaseosa" },
          other,
        ),
      /Tomá el pedido/,
    );
    assert.throws(() => repo.discardDraftOrder(orderId), /Tomá el pedido/);
    assert.throws(
      () => repo.addOrderItem({ orderId, productId: "starter-gaseosa" }),
      /Tomá el pedido/,
    );
    send("ADD", { orderId, revision: 1, productId: "starter-gaseosa" });
    assert.throws(
      () => send("ADD", { orderId, revision: 1, productId: "starter-gaseosa" }),
      /cambió/,
    );
    send("RELEASE", { orderId, revision: 2 });
    assert.throws(
      () => repo.addOrderItem({ orderId, productId: "starter-gaseosa" }),
      /Tomá el pedido/,
    );
    send("CLAIM", { orderId, revision: 3 }, other);
    assert.throws(
      () => send("TAKEOVER", { orderId, revision: 4 }),
      /Sólo caja/,
    );
    repo.updateOrderIntake({ orderId, revision: 4, action: "TAKEOVER" });
    assert.throws(
      () => send("DISCARD", { orderId, revision: 4 }, other),
      /cambió/,
    );
    repo.addOrderItem({ orderId, productId: "starter-gaseosa" });
    assert.equal(repo.getOrder(orderId).items[0]?.quantity, 2);
    repo.updateOrderIntake({
      orderId: local.id,
      revision: 1,
      action: "RELEASE",
    });
    send("CLAIM", { orderId: local.id, revision: 2 });
    repo.revokeWaiterSession(phone);
    assert.equal(repo.getOrder(local.id).intake?.owner, "FREE");
    assert.throws(() => repo.getCashierState(phone), /revocada/);
    repo.updateOrderIntake({ orderId: local.id, revision: 4, action: "CLAIM" });
    repo.discardDraftOrder(local.id);
    repo.discardDraftOrder(orderId);
    assert.equal(repo.bootstrap().orders.length, 0);
  } finally {
    repo.close();
  }
});

test("phone confirmation creates one kitchen job even if its response is lost", () => {
  const { repo, phone, send } = setup();
  try {
    const products = repo.getCashierMenu(phone, 0).products;
    assert.ok(products.find((p) => p.id === "starter-gaseosa" && p.priceMinor));
    assert.ok(
      products.find((p) => p.id === "starter-muzza-grande" && p.halfGroup),
    );
    const { orderId } = send("CREATE", { type: "DELIVERY" });
    const add = {
      action: "ADD",
      orderId,
      revision: 1,
      productId: "starter-gaseosa",
      quantity: 2,
      requestId: randomUUID(),
    };
    repo.submitCashierCommand(phone, add);
    assert.equal(repo.submitCashierCommand(phone, add).created, false);
    assert.equal(repo.getOrder(orderId).items[0]?.quantity, 2);
    assert.throws(
      () => send("CONFIRM", { orderId, revision: 2, print: true }),
      /nombre/,
    );
    assert.equal(repo.getOrder(orderId).lifecycleStatus, "DRAFT");
    assert.equal(repo.bootstrap().printJobs.length, 0);
    send("DETAILS", {
      orderId,
      revision: 2,
      customerName: "Ana",
      customerPhone: "111222333",
      deliveryAddress: "Mitre 500",
      customerAddressId: null,
      deliveryFeeMinor: 5000,
    });
    assert.equal(repo.getOrder(orderId).deliveryAddressSnapshot, "Mitre 500");
    const confirm = {
      action: "CONFIRM",
      requestId: randomUUID(),
      orderId,
      revision: 3,
      print: true,
    };
    const first = repo.submitCashierCommand(phone, confirm);
    assert.ok(first.created && first.printJobId);
    const retry = repo.submitCashierCommand(phone, confirm);
    assert.equal(retry.printJobId, first.printJobId);
    assert.equal(retry.created, false);
    assert.equal(repo.bootstrap().printJobs.length, 1);
    assert.equal(repo.getOrder(orderId).lifecycleStatus, "CONFIRMED");
    assert.throws(() => send("DISCARD", { orderId, revision: 4 }), /borrador/);
  } finally {
    repo.close();
  }
});

test("repeating a delivery uses the selected current address and keeps it in drafts", () => {
  const { repo, phone, send } = setup();
  try {
    const customer = repo.createCustomer({
      name: "Lola",
      phone: "1199102200",
      addresses: [
        { label: "Casa", address: "Mitre 8", deliveryFeeMinor: 5500 },
        { label: "Trabajo", address: "San Juan 260", deliveryFeeMinor: 9000 },
      ],
    });
    const house = customer.addresses.find((a) => a.address === "Mitre 8")!;
    const office = customer.addresses.find(
      (a) => a.address === "San Juan 260",
    )!;
    const source = repo.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: house.id,
    });
    repo.addOrderItem({
      orderId: source.id,
      productId: "starter-gaseosa",
      quantity: 2,
    });
    assert.deepEqual(
      repo.getCashierCustomers(phone, "99102200").customers[0]?.orders,
      [],
    );
    repo.confirmOrder({ orderId: source.id });
    const history = repo.getCashierCustomers(phone, "99102200").customers[0]!;
    assert.equal(history.orders[0]?.id, source.id);
    const args = {
      customerId: customer.id,
      sourceOrderId: source.id,
      type: "DELIVERY",
      channel: "WHATSAPP",
    };
    assert.throws(() => send("REPEAT", args), /dirección/);
    const { orderId } = send("REPEAT", {
      ...args,
      customerAddressId: office.id,
    });
    const draft = repo.getOrder(orderId);
    assert.equal(draft.lifecycleStatus, "DRAFT");
    assert.equal(draft.deliveryAddressSnapshot, office.address);
    assert.equal(draft.deliveryFeeMinor, office.deliveryFeeMinor);
    assert.equal(draft.items[0]?.quantity, 2);
    assert.equal(draft.intake?.owner, "MOBILE");
    assert.equal(draft.intake?.channel, "WHATSAPP");
  } finally {
    repo.close();
  }
});

test("a cashier may add an extra to both halves without touching the previous item", () => {
  const { repo, phone, send } = setup();
  try {
    const menu = repo.getCashierMenu(phone, 0).products;
    const base = menu.find((p) => p.id === "starter-muzza-grande")!;
    const second = menu.find(
      (p) => p.halfGroup === base.halfGroup && p.id !== base.id,
    )!;
    const extra = repo.createModifier({
      groupName: "Extras",
      name: "Queso",
      priceMinor: 1000,
    });
    const { orderId } = send("CREATE", { type: "TAKEAWAY" });
    const halves = { orderId, productId: base.id, secondProductId: second.id };
    send("ADD", { ...halves, revision: 1 });
    send("ADD", { ...halves, revision: 2, modifierIds: [extra.id] });
    const items = repo.getOrder(orderId).items;
    assert.equal(items.length, 2);
    assert.deepEqual(items.map((i) => i.modifiers.length).sort(), [0, 1]);
    assert.ok(items.every((i) => i.halves.length === 2));
  } finally {
    repo.close();
  }
});
