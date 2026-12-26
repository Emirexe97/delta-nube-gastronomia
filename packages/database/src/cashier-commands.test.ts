import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuredTestRepository } from "./configured-test-repository";
import {
  executeCashierCommand,
  searchCashierCustomers,
} from "./cashier-commands";
import type { SqliteGastronomyRepository } from "./sqlite-repository";

function fixture(run: (repo: SqliteGastronomyRepository) => void) {
  const dir = mkdtempSync(join(tmpdir(), "gastronomy-cashier-command-"));
  const repo = configuredTestRepository(join(dir, "test.sqlite"), {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    repo.openCashSession({ openingAmountMinor: 0 });
    run(repo);
  } finally {
    repo.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

test("cashier adapter allows only takeaway/delivery and never accepts client-set prices", () =>
  fixture((repo) => {
    assert.throws(
      () => executeCashierCommand(repo, { action: "CREATE", type: "DINE_IN" }),
      /tipo de pedido/,
    );
    assert.throws(
      () =>
        executeCashierCommand(repo, {
          action: "CREATE",
          type: "TAKEAWAY",
          tableId: "t",
        }),
      /no permitido|desconocido/,
    );
    const { order } = executeCashierCommand(repo, {
      action: "CREATE",
      type: "TAKEAWAY",
    });
    assert.ok(order);
    assert.throws(
      () =>
        executeCashierCommand(repo, {
          action: "ADD",
          orderId: order.id,
          productId: "starter-gaseosa",
          unitPriceMinorOverride: 1,
        }),
      /no permitido|desconocido/,
    );
    const added = executeCashierCommand(repo, {
      action: "ADD",
      orderId: order.id,
      productId: "starter-gaseosa",
      quantity: 2,
    }).order!;
    const productPrice = repo
      .bootstrap({ deliveryScope: "OPERATIONAL" })
      .products.find((p) => p.id === "starter-gaseosa")
      ?.prices.find((p) => p.priceListCode === "TAKEAWAY")?.amountMinor;
    assert.equal(added.items[0]!.unitPriceMinorSnapshot, productPrice);
    assert.equal(added.items[0]!.quantity, 2);
  }));

test("el cajero móvil confirma una bebida excluida de cocina sin generar un ticket vacío", () =>
  fixture((repo) => {
    repo.db.prepare("UPDATE products SET print_in_kitchen=0 WHERE id=?").run("starter-gaseosa");
    const { id: orderId } = repo.createOrder({ type: "TAKEAWAY", customerName: "Bebidas", customerPhone: "1122221111" });
    executeCashierCommand(repo, { action: "ADD", orderId, productId: "starter-gaseosa", quantity: 1 });
    const result = executeCashierCommand(repo, { action: "CONFIRM", orderId, print: true });
    assert.equal(result.order?.lifecycleStatus, "CONFIRMED");
    assert.equal(result.printJobId, undefined);
    assert.equal(repo.bootstrap().printJobs.length, 0);
    assert.equal(repo.getPrintOrder(repo.queuePrint(orderId, "CUSTOMER_BILL").jobId).items[0]!.productId, "starter-gaseosa");
  }));

test("cashier detail updates preserve omitted customer/order fields and reject unsafe controls", () =>
  fixture((repo) => {
    const customer = repo.createCustomer({
      name: "Marta",
      phone: "1155551122",
    });
    const created = executeCashierCommand(repo, {
      action: "CREATE",
      type: "DELIVERY",
    }).order!;
    const changed = executeCashierCommand(repo, {
      action: "DETAILS",
      orderId: created.id,
      customerId: customer.id,
      customerName: "Marta",
      deliveryAddress: "Calle 1",
    }).order!;
    assert.equal(changed.type, "DELIVERY");
    assert.equal(changed.customerId, customer.id);
    assert.equal(changed.deliveryAddressSnapshot, "Calle 1");
    const still = executeCashierCommand(repo, {
      action: "DETAILS",
      orderId: created.id,
      notes: "timbre roto",
    }).order!;
    assert.equal(still.customerId, customer.id);
    assert.equal(still.deliveryAddressSnapshot, "Calle 1");
    assert.equal(still.notes, "timbre roto");
    assert.throws(
      () =>
        executeCashierCommand(repo, {
          action: "DETAILS",
          orderId: created.id,
          authorizerPin: "1234",
        }),
      /no permitido|desconocido/,
    );
  }));

test("a linked order can keep a POS contact override while editing delivery notes", () =>
  fixture((repo) => {
    const customer = repo.createCustomer({
      name: "Marta",
      phone: "1155551122",
    });
    const draft = repo.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerName: "Recibe Nico",
      customerPhone: "1199887766",
      deliveryAddress: "San Juan 247",
    });
    const edit = {
      action: "DETAILS",
      orderId: draft.id,
      customerId: customer.id,
      customerName: "Recibe Nico",
      customerPhone: "1199887766",
      notes: "Piso 8",
    };
    const updated = executeCashierCommand(repo, edit).order!;
    assert.equal(updated.customerId, customer.id);
    assert.equal(updated.customerPhoneSnapshot, "1199887766");
    assert.equal(updated.customerNameSnapshot, "Recibe Nico");
    assert.equal(updated.notes, "Piso 8");
    assert.throws(
      () =>
        executeCashierCommand(repo, { ...edit, customerPhone: "1122220000" }),
      /no coinciden/,
    );
    assert.equal(
      repo.getCustomerProfile({ customerId: customer.id, page: 1, pageSize: 1 })
        .customer.phone,
      "1155551122",
    );
  }));

test("DETAILS explicitly preserves scheduling, address, linked customer, fee and assigned driver", () =>
  fixture((repo) => {
    const customer = repo.createCustomer({
      name: "Leo",
      phone: "1144442233",
      addresses: [
        { label: "Casa", address: "Calle 9", deliveryFeeMinor: 2300 },
      ],
    });
    const driver = repo.createUser({
      fullName: "Repartidor",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const draft = repo.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: customer.addresses[0]!.id,
      deliveryFeeMinor: 2300,
      driverUserId: driver.id,
      scheduled: true,
      promisedAt: "2030-06-01T15:00:00.000Z",
      notes: "llamar",
    });
    const updated = executeCashierCommand(repo, {
      action: "DETAILS",
      orderId: draft.id,
      notes: "portón negro",
    }).order!;
    assert.equal(updated.type, "DELIVERY");
    assert.equal(updated.customerId, customer.id);
    assert.equal(updated.customerNameSnapshot, "Leo");
    assert.equal(updated.customerPhoneSnapshot, "1144442233");
    assert.equal(updated.deliveryAddressSnapshot, "Calle 9");
    assert.equal(updated.deliveryFeeMinor, 2300);
    assert.equal(updated.driverUserId, driver.id);
    assert.equal(updated.scheduled, true);
    assert.equal(updated.promisedAt, "2030-06-01T15:00:00.000Z");
    assert.equal(updated.notes, "portón negro");
    assert.throws(
      () =>
        executeCashierCommand(repo, {
          action: "DETAILS",
          orderId: draft.id,
          customerName: "Otra persona",
        }),
      /ficha/,
    );
  }));

test("ADD applies modifiers to the newly changed matching product line", () =>
  fixture((repo) => {
    const order = executeCashierCommand(repo, {
      action: "CREATE",
      type: "TAKEAWAY",
    }).order!;
    const one = repo.createModifier({
      groupName: "Extras",
      name: "Queso",
      priceMinor: 1000,
    });
    const two = repo.createModifier({
      groupName: "Extras",
      name: "Aceituna",
      priceMinor: 2000,
    });
    let current = executeCashierCommand(repo, {
      action: "ADD",
      orderId: order.id,
      productId: "starter-gaseosa",
      modifierIds: [one.id],
    }).order!;
    current = executeCashierCommand(repo, {
      action: "ADD",
      orderId: order.id,
      productId: "starter-gaseosa",
      modifierIds: [two.id],
    }).order!;
    assert.equal(current.items.length, 2);
    assert.deepEqual(
      current.items.map((i) => i.quantity),
      [1, 1],
    );
    assert.deepEqual(
      current.items.map((i) => i.modifiers.map((m) => m.modifierId)),
      [[one.id], [two.id]],
    );
  }));

test("REPEAT rejects salon and orders belonging to another customer", () =>
  fixture((repo) => {
    const first = repo.createCustomer({ name: "Uno", phone: "1111111111" });
    const second = repo.createCustomer({ name: "Dos", phone: "1122222222" });
    const salon = repo.createOrder({
      type: "DINE_IN",
      tableId: repo.ensureTable(85).id,
    });
    const salonWithItem = repo.addOrderItem({
      orderId: salon.id,
      productId: "starter-gaseosa",
    });
    const confirmedSalon = repo.confirmOrder({ orderId: salonWithItem.id });
    assert.throws(
      () =>
        executeCashierCommand(repo, {
          action: "REPEAT",
          sourceOrderId: confirmedSalon.id,
          customerId: first.id,
          type: "TAKEAWAY",
        }),
      /Sólo se pueden repetir/,
    );
    const takeaway = repo.createOrder({
      type: "TAKEAWAY",
      customerId: first.id,
    });
    const withItem = repo.addOrderItem({
      orderId: takeaway.id,
      productId: "starter-gaseosa",
    });
    const confirmed = repo.confirmOrder({ orderId: withItem.id });
    assert.throws(
      () =>
        executeCashierCommand(repo, {
          action: "REPEAT",
          sourceOrderId: confirmed.id,
          customerId: second.id,
          type: "DELIVERY",
        }),
      /Sólo se pueden repetir/,
    );
  }));

test("customer phone lookup is short, bounded, and returns only takeaway/delivery history", () =>
  fixture((repo) => {
    const customer = repo.createCustomer({
      name: "Nora",
      phone: "+54 11 5555 6677",
      addresses: [
        { label: "Casa", address: "Calle 2", deliveryFeeMinor: 1000 },
      ],
    });
    assert.deepEqual(searchCashierCustomers(repo, "123").customers, []);
    const found = searchCashierCustomers(repo, "55556677").customers;
    assert.equal(found.length, 1);
    assert.equal(found[0]!.id, customer.id);
    assert.equal(found[0]!.addresses[0]!.deliveryFeeMinor, 1000);
    assert.deepEqual(found[0]!.orders, []);
  }));
