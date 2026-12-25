import { configuredTestRepository } from "./configured-test-repository";
import assert from "node:assert/strict";
import test from "node:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3-multiple-ciphers";
import type { CreateOrderInput } from "@gastronomy/contracts";
import { migrations } from "./migrations";
import { businessDateFromOpening } from "@gastronomy/domain";
import { SqliteGastronomyRepository } from "./sqlite-repository";

const takeawayOrder = (
  overrides: Partial<CreateOrderInput> = {},
): CreateOrderInput => ({
  type: "TAKEAWAY",
  customerName: "Cliente de prueba",
  customerPhone: "11 4444-5555",
  deliveryAddress: "Calle de prueba 123",
  ...overrides,
});

test("bloquea cancelar pedidos por actualización de estado y exige la acción protegida", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    assert.throws(
      () => repository.updateOrderStatus(draft.id, "CANCELLED"),
      /Cancelar pedido/,
    );
    assert.equal(
      repository.getOrder(draft.id).operationalStatus,
      "IN_PREPARATION",
    );
    repository.payOrder({
      orderId: draft.id,
      payments: [
        {
          methodCode: "CASH",
          amountMinor: repository.getOrder(draft.id).totalMinor,
        },
      ],
    });
    assert.throws(
      () =>
        repository.cancelOrder({
          orderId: draft.id,
          reason: "prueba",
          authorizerPin: "2468",
        }),
      /devolución/,
    );
  });
});

test("permite cargar productos antes del cliente y valida datos al confirmar", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({ type: "TAKEAWAY" });
    repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    assert.throws(
      () => repository.confirmOrder({ orderId: draft.id }),
      /nombre del cliente/,
    );
    repository.updateDraftOrder({
      orderId: draft.id,
      type: "TAKEAWAY",
      customerName: "Ana",
      customerPhone: "11 4567-8901",
    });
    assert.equal(
      repository.confirmOrder({ orderId: draft.id }).lifecycleStatus,
      "CONFIRMED",
    );
  });
});

test("cambia modalidad en pedido no pagado preservando productos, precios y estado operativo", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const changed = repository.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerName: "Cliente de prueba",
      customerPhone: "11 4444-5555",
      deliveryAddress: "Calle 123",
      deliveryFeeMinor: 300_000,
    });
    assert.equal(changed.type, "DELIVERY");
    assert.equal(changed.totalMinor, populated.totalMinor + 300_000);
    assert.equal(
      changed.items[0]?.unitPriceMinorSnapshot,
      populated.items[0]?.unitPriceMinorSnapshot,
    );
    const back = repository.updateDraftOrder({
      orderId: draft.id,
      type: "TAKEAWAY",
      customerName: "Cliente de prueba",
      customerPhone: "11 4444-5555",
    });
    assert.equal(back.type, "TAKEAWAY");
    assert.equal(back.deliveryAddressSnapshot, null);
    assert.equal(back.totalMinor, populated.totalMinor);
  });
});

test("reembolsa sólo la diferencia y deja saldo cobrable al subir el costo de envío", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    const draft = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const paid = repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const payment = paid.payments[0]!;
    const changed = repository.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerName: "Cliente de prueba",
      customerPhone: "11 4444-5555",
      deliveryAddress: "Calle 123",
      deliveryFeeMinor: 300_000,
      reason: "Cambio solicitado",
      authorizerPin: "2468",
    });
    assert.equal(changed.paymentStatus, "PARTIALLY_PAID");
    assert.equal(changed.totalMinor - changed.paidMinor, 300_000);
    repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "ACCOUNT", amountMinor: 300_000 }],
      customerId: repository.createCustomer({
        name: "Cliente de prueba",
        phone: "11 4444-5555",
      }).id,
    });
    assert.equal(repository.getOrder(draft.id).paymentStatus, "PAID");
    assert.ok(payment.id);
  });
});

function accountSale(repository: SqliteGastronomyRepository, customerId: string, cash = 0) {
  const { id } = repository.createOrder(takeawayOrder({ customerId }));
  repository.addOrderItem({ orderId: id, productId: "starter-muzza-grande" });
  const { totalMinor } = repository.confirmOrder({ orderId: id });
  return repository.payOrder({
    orderId: id,
    payments: [
      { methodCode: "ACCOUNT", amountMinor: totalMinor - cash },
      ...(cash ? [{ methodCode: "CASH", amountMinor: cash }] : []),
    ],
  });
}

test("cancelar ACCOUNT revierte sólo el saldo de ese pedido una vez y no mueve efectivo", () => {
  withRepository((repo) => {
    const session = repo.openCashSession({ openingAmountMinor: 10_000 });
    const { id: customerId } = repo.createCustomer({ name: "Cuenta", phone: "11 4000-1234" });
    const other = accountSale(repo, customerId);
    const sale = accountSale(repo, customerId);
    const profile = () => repo.getCustomerProfile({ customerId, page: 1, pageSize: 10 });
    const input = { orderId: sale.id, reason: "Pedido duplicado", authorizerPin: "2468" };
    assert.throws(() => repo.cancelOrder({ ...input, authorizerPin: "0000" }), /PIN/);
    assert.equal(profile().metrics.outstandingMinor, other.totalMinor + sale.totalMinor);
    const cancelled = repo.cancelOrder(input);
    assert.equal(cancelled.operationalStatus, "CANCELLED");
    assert.equal(cancelled.paidMinor, 0);
    assert.equal(cancelled.payments[0]!.status, "REFUNDED");
    assert.throws(() => repo.cancelOrder(input), /finalizado|cancelado/);
    assert.equal(profile().metrics.outstandingMinor, other.totalMinor);
    assert.deepEqual(profile().accountCharges.map(c => c.orderId), [other.id]);
    const report = repo.getCashSessionReport({ cashSessionId: session.id });
    assert.equal(report.session.salesTotalMinor, other.totalMinor);
    assert.equal(report.session.expectedAmountMinor, 10_000);
    assert.equal(report.session.cashRefundMinor, 0);
    assert.equal(report.session.movements?.filter(m => m.orderId === sale.id && m.type === "REFUND").length, 1);
  });
});

test("cancelar mixto exige devolver el dinero real y revierte sólo ACCOUNT pendiente", () => {
  withRepository((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const { id: customerId } = repo.createCustomer({ name: "Cuenta", phone: "11 4000-1234" });
    const sale = accountSale(repo, customerId, 200);
    const input = { orderId: sale.id, reason: "No retira", authorizerPin: "2468" };
    const debt = () => repo.getCustomerProfile({ customerId, page: 1, pageSize: 10 }).metrics.outstandingMinor;
    assert.throws(() => repo.cancelOrder(input), /devolución/);
    assert.equal(debt(), sale.totalMinor - 200);
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 200);
    repo.refundPayment({ ...input, paymentId: sale.payments.find(p => p.methodCode === "CASH")!.id });
    repo.refundPayment({ ...input, paymentId: sale.payments.find(p => p.methodCode === "ACCOUNT")!.id, amountMinor: 100 });
    assert.equal(debt(), sale.totalMinor - 300);
    assert.equal(repo.cancelOrder(input).paidMinor, 0);
    assert.equal(debt(), 0);
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 0);
    assert.equal(repo.bootstrap().cashSession!.cashRefundMinor, 200);
  });
});

test("devolución total de ACCOUNT permite recobrar y cancelar sin un cargo de importe cero", () => {
  withRepository((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const { id: customerId } = repo.createCustomer({ name: "Cuenta", phone: "11 4000-1234" });
    const sale = accountSale(repo, customerId);
    const input = { orderId: sale.id, reason: "Corregir cuenta", authorizerPin: "2468" };
    const profile = () => repo.getCustomerProfile({ customerId, page: 1, pageSize: 10 });
    repo.refundPayment({ ...input, paymentId: sale.payments[0]!.id });
    assert.equal(profile().metrics.outstandingMinor, 0);
    assert.deepEqual(profile().accountCharges, []);
    repo.payOrder({ orderId: sale.id, payments: [{ methodCode: "ACCOUNT", amountMinor: sale.totalMinor }] });
    assert.equal(profile().metrics.outstandingMinor, sale.totalMinor);
    assert.equal(repo.cancelOrder(input).paidMinor, 0);
    assert.equal(profile().metrics.outstandingMinor, 0);
  });
});

test("cancelar ACCOUNT no borra ajustes ni recibos parciales, ni deja devoluciones a medias", () => {
  withRepository((repo) => {
    repo.openCashSession({ openingAmountMinor: 0 });
    const { id: customerId } = repo.createCustomer({ name: "Cuenta", phone: "11 4000-1234" });
    const sale = accountSale(repo, customerId);
    const input = { orderId: sale.id, reason: "No retira", authorizerPin: "2468" };
    const profile = () => repo.getCustomerProfile({ customerId, page: 1, pageSize: 10 });
    repo.adjustCustomerAccount({
      customerId, authorizerPin: "2468", reason: "Recargo autorizado",
      charges: [{ orderId: sale.id, expectedOutstandingMinor: sale.totalMinor, outstandingMinor: sale.totalMinor + 100 }],
    });
    assert.throws(() => repo.cancelOrder(input), /ajust/i);
    assert.equal(profile().metrics.outstandingMinor, sale.totalMinor + 100);
    const other = accountSale(repo, customerId);
    // Two ACCOUNT payments share one charge. A failure on the second must roll back the first.
    repo.refundPayment({ ...input, orderId: other.id, paymentId: other.payments[0]!.id, amountMinor: 1000 });
    repo.payOrder({ orderId: other.id, payments: [{ methodCode: "ACCOUNT", amountMinor: 1000 }] });
    repo.settleCustomerAccount({ customerId, methodCode: "CASH", amountMinor: 500, orderIds: [other.id] });
    const before = repo.getOrder(other.id);
    assert.throws(() => repo.cancelOrder({ ...input, orderId: other.id }), /cobrada|cobrado/);
    assert.equal(profile().metrics.outstandingMinor, sale.totalMinor + 100 + other.totalMinor - 500);
    assert.equal(profile().accountReceipts[0]!.allocations[0]!.orderId, other.id);
    assert.deepEqual(repo.getOrder(other.id), before);
    assert.equal(repo.bootstrap().cashSession!.expectedAmountMinor, 500);
    assert.deepEqual(repo.db.prepare("SELECT amount_minor FROM payment_refunds").all(), [{ amount_minor: 1000 }]);
  });
});

test("cancelar ACCOUNT en un envío no revierte la liquidación del repartidor sin autorización", () => {
  withRepository((repo) => {
    repo.saveSettings({ ...repo.bootstrap().settings, deliverySettlementEnabled: true, deliveryFeeBelongsToDriver: true });
    repo.openCashSession({ openingAmountMinor: 500_000 });
    const driver = repo.createUser({ fullName: "Repartidor", roleCode: "DELIVERY_DRIVER", pin: "3579", authorizerPin: "2468" });
    const customer = repo.createCustomer({ name: "Cuenta", phone: "11 4000-1234" });
    const { id: orderId } = repo.createOrder({
      type: "DELIVERY", customerId: customer.id, customerName: customer.name, customerPhone: customer.phone,
      deliveryAddress: "Calle 12", driverUserId: driver.id, deliveryFeeMinor: 100_000,
    });
    repo.addOrderItem({ orderId, productId: "starter-muzza-grande" });
    const { totalMinor } = repo.confirmOrder({ orderId });
    repo.payOrder({ orderId, payDriverNow: true, payments: [{ methodCode: "ACCOUNT", amountMinor: totalMinor }] });
    const input = { orderId, reason: "Entrega cancelada", authorizerPin: "2468" };
    const debt = () => repo.getCustomerProfile({ customerId: customer.id, page: 1, pageSize: 10 }).metrics.outstandingMinor;
    assert.throws(() => repo.cancelOrder(input), /liquidación/);
    assert.equal(debt(), totalMinor);
    assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 400_000);
    const ledger = repo.bootstrap().deliveryLedger.find(row => row.orderId === orderId)!;
    repo.reverseDeliverySettlement({ ledgerId: ledger.id, reason: input.reason, authorizerPin: input.authorizerPin });
    assert.equal(repo.cancelOrder(input).operationalStatus, "CANCELLED");
    assert.equal(debt(), 0);
    assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 500_000);
    assert.ok(!repo.bootstrap().deliveryLedger.some(row => row.orderId === orderId));
  });
});

test("permite devolución parcial de ACCOUNT sólo sobre la deuda no cobrada", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const customer = repository.createCustomer({
      name: "Cuenta",
      phone: "11 4000-1234",
    });
    const draft = repository.createOrder(
      takeawayOrder({ customerId: customer.id }),
    );
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const paid = repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "ACCOUNT", amountMinor: populated.totalMinor }],
    });
    const payment = paid.payments[0]!;
    repository.refundPayment({
      orderId: draft.id,
      paymentId: payment.id,
      amountMinor: 100_000,
      reason: "Ajuste",
      authorizerPin: "2468",
    });
    assert.equal(
      repository.getCustomerProfile({
        customerId: customer.id,
        page: 1,
        pageSize: 10,
      }).metrics.outstandingMinor,
      populated.totalMinor - 100_000,
    );
    repository.settleCustomerAccount({
      customerId: customer.id,
      amountMinor: populated.totalMinor - 100_000,
      methodCode: "CASH",
    });
    assert.throws(
      () =>
        repository.refundPayment({
          orderId: draft.id,
          paymentId: payment.id,
          amountMinor: 100_000,
          reason: "Ya cobrada",
          authorizerPin: "2468",
        }),
      /saldo todavía pendiente/,
    );
  });
});

test("protege cambios de repartidor sobre liquidaciones rendidas y revierte con referencia al movimiento original", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
    });
    const driverA = repository.createUser({
      fullName: "Repartidor A",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const driverB = repository.createUser({
      fullName: "Repartidor B",
      roleCode: "DELIVERY_DRIVER",
      pin: "5791",
      authorizerPin: "2468",
    });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-1234",
      deliveryAddress: "Calle 12",
      deliveryFeeMinor: 300_000,
      driverUserId: driverA.id,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    repository.payOrder({
      orderId: draft.id,
      payDriverNow: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const ledger = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.orderId === draft.id)!;
    assert.equal(ledger.status, "SETTLED");
    assert.throws(
      () =>
        repository.assignDeliveryDriver({
          orderId: draft.id,
          driverUserId: driverB.id,
        }),
      /liquidación rendida/i,
    );
    const original = repository
      .bootstrap()
      .cashSession!.movements!.find(
        (movement) =>
          movement.orderId === draft.id && movement.type === "EXPENSE",
      )!;
    repository.reverseDeliverySettlement({
      ledgerId: ledger.id,
      reason: "Corrección",
      authorizerPin: "2468",
      idempotencyKey: "reverse-driver-ledger",
      terminalId: "TEST",
    });
    const reverse = repository
      .bootstrap()
      .cashSession!.movements!.find((movement) =>
        movement.reason?.includes("Anulación de liquidación"),
      );
    assert.equal(reverse?.orderId, draft.id);
    assert.equal(reverse?.referenceId, original.id);
  });
});

test("liquidación manual DRIVER_OWES_BUSINESS puede revertirse con vínculo contable", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 1_000_000 });
    const ledger = createPendingDeliveryLedger(repository, "A");
    repository.settleDelivery({
      ledgerIds: [ledger.id],
      reason: "Rendición del repartidor",
      authorizerPin: "2468",
      idempotencyKey: "settle-driver-owes",
      terminalId: "TEST",
    });
    const original = repository
      .bootstrap()
      .cashSession!.movements!.find(
        (movement) =>
          movement.orderId === ledger.orderId && movement.type === "INCOME",
      )!;
    repository.reverseDeliverySettlement({
      ledgerId: ledger.id,
      reason: "Rendición duplicada",
      authorizerPin: "2468",
      idempotencyKey: "reverse-driver-owes",
      terminalId: "TEST",
    });
    const reverse = repository
      .bootstrap()
      .cashSession!.movements!.find(
        (movement) => movement.referenceId === original.id,
      );
    assert.equal(reverse?.type, "EXPENSE");
    assert.equal(reverse?.orderId, ledger.orderId);
  });
});

test("devolución parcial recalcula obligación pendiente de reparto y reintento idempotente no duplica", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const ledger = createPendingDeliveryLedger(repository, "A");
    const payment = repository
      .getOrder(ledger.orderId)
      .payments.find((row) => row.methodCode === "CASH")!;
    const originalDue = ledger.amountDueMinor;
    const refundInput = {
      orderId: ledger.orderId,
      paymentId: payment.id,
      amountMinor: 100_000,
      reason: "Ajuste parcial",
      authorizerPin: "2468",
      idempotencyKey: "partial-driver-refund",
      terminalId: "TEST",
    };
    repository.refundPayment(refundInput);
    const after = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.id === ledger.id)!;
    assert.equal(after.status, "PENDING");
    assert.equal(after.amountDueMinor, originalDue - 100_000);
    const movementCount = repository
      .bootstrap()
      .cashSession!.movements!.filter((movement) =>
        movement.reason?.includes("Devolución pedido"),
      ).length;
    repository.refundPayment(refundInput);
    assert.equal(
      repository
        .bootstrap()
        .cashSession!.movements!.filter((movement) =>
          movement.reason?.includes("Devolución pedido"),
        ).length,
      movementCount,
    );
    repository.refundPayment({
      ...refundInput,
      amountMinor: payment.amountMinor - 100_000,
      idempotencyKey: "full-driver-refund",
    });
    const afterFullRefund = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.id === ledger.id)!;
    assert.equal(afterFullRefund.direction, "BUSINESS_OWES_DRIVER");
    assert.equal(afterFullRefund.amountDueMinor, ledger.deliveryFeeMinor);
  });
});

test("devoluciones de comida después de entregar no reducen el envío ya ganado", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
    });
    const driver = repository.createUser({
      fullName: "Repartidor cobro negocio",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-5555",
      deliveryAddress: "Calle 55",
      deliveryFeeMinor: 300_000,
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const paid = repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    repository.updateOrderStatus(draft.id, "DELIVERED");
    const ledger = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.orderId === draft.id)!;
    const payment = paid.payments[0]!;
    repository.refundPayment({
      orderId: draft.id,
      paymentId: payment.id,
      amountMinor: 100_000,
      reason: "Ajuste de producto",
      authorizerPin: "2468",
    });
    let residual = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.id === ledger.id)!;
    assert.equal(residual.direction, "BUSINESS_OWES_DRIVER");
    assert.equal(residual.amountDueMinor, 300_000);
    repository.refundPayment({
      orderId: draft.id,
      paymentId: payment.id,
      amountMinor: payment.amountMinor - 100_000,
      reason: "Devolución total de comida",
      authorizerPin: "2468",
    });
    residual = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.id === ledger.id)!;
    assert.equal(residual.amountDueMinor, 300_000);
  });
});

test("reembolso total de pedido aún no entregado elimina obligación y no paga fee no ganado", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
    });
    const driver = repository.createUser({
      fullName: "Repartidor previo",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-6666",
      deliveryAddress: "Calle 66",
      deliveryFeeMinor: 300_000,
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const paid = repository.payOrder({
      orderId: draft.id,
      payDriverNow: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const ledger = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.orderId === draft.id)!;
    repository.refundPayment({
      orderId: draft.id,
      paymentId: paid.payments[0]!.id,
      reason: "Pedido no entregado",
      authorizerPin: "2468",
      reverseDeliverySettlement: true,
    });
    assert.equal(
      repository.bootstrap().deliveryLedger.some((row) => row.id === ledger.id),
      false,
    );
  });
});

test("rechaza cambiar modalidad si la seña recibida fuera de caja excede el nuevo importe", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-7777",
      deliveryAddress: "Calle 77",
      deliveryFeeMinor: 300_000,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const withDeposit = repository.applyOrderDeposit({
      orderId: draft.id,
      depositMinor: populated.totalMinor,
      notes: "Seña total",
      authorizerPin: "2468",
    });
    const cashBefore = repository.bootstrap().cashSession!.expectedAmountMinor;
    assert.equal(withDeposit.paymentStatus, "PAID");
    assert.throws(
      () =>
        repository.updateDraftOrder({ orderId: draft.id, type: "TAKEAWAY" }),
      /seña supera el nuevo importe/i,
    );
    const unchanged = repository.getOrder(draft.id);
    assert.equal(unchanged.type, "DELIVERY");
    assert.equal(unchanged.totalMinor, 0);
    assert.equal(unchanged.depositMinor, populated.totalMinor);
    assert.equal(unchanged.items.length, populated.items.length);
    assert.equal(
      repository.bootstrap().cashSession!.expectedAmountMinor,
      cashBefore,
    );
  });
});

test("el responsable de cobro del repartidor sólo admite CASH y no se cambia tras un pago parcial", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    const driver = repository.createUser({
      fullName: "Repartidor responsable",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const createDelivery = (driverUserId?: string) => {
      const order = repository.createOrder({
        type: "DELIVERY",
        customerName: "Cliente",
        customerPhone: "11 4000-8888",
        deliveryAddress: "Calle 88",
        deliveryFeeMinor: 100_000,
        driverUserId,
      });
      const populated = repository.addOrderItem({
        orderId: order.id,
        productId: "starter-muzza-grande",
      });
      repository.confirmOrder({ orderId: order.id });
      return {
        order: repository.getOrder(order.id),
        total: populated.totalMinor,
      };
    };

    const unassigned = createDelivery();
    const initialCash = repository.bootstrap().cashSession!.expectedAmountMinor;
    assert.throws(
      () =>
        repository.payOrder({
          orderId: unassigned.order.id,
          collectedByDriver: true,
          payments: [{ methodCode: "CASH", amountMinor: 100_000 }],
        }),
      /repartidor/i,
    );
    assert.equal(repository.getOrder(unassigned.order.id).payments.length, 0);
    assert.equal(
      repository.bootstrap().cashSession!.expectedAmountMinor,
      initialCash,
    );

    const nonCash = createDelivery(driver.id);
    assert.throws(
      () =>
        repository.payOrder({
          orderId: nonCash.order.id,
          collectedByDriver: true,
          payments: [{ methodCode: "TRANSFER", amountMinor: 100_000 }],
        }),
      /sólo puede registrar efectivo/i,
    );
    assert.equal(repository.getOrder(nonCash.order.id).paidMinor, 0);

    const businessFirst = createDelivery(driver.id);
    const businessPaid = repository.payOrder({
      orderId: businessFirst.order.id,
      payments: [{ methodCode: "CASH", amountMinor: businessFirst.total }],
    });
    repository.refundPayment({
      orderId: businessFirst.order.id,
      paymentId: businessPaid.payments[0]!.id,
      amountMinor: 100_000,
      reason: "Generar saldo parcial",
      authorizerPin: "2468",
    });
    const businessBefore = repository.getOrder(businessFirst.order.id);
    const businessCash =
      repository.bootstrap().cashSession!.expectedAmountMinor;
    assert.throws(
      () =>
        repository.payOrder({
          orderId: businessFirst.order.id,
          collectedByDriver: true,
          payments: [{ methodCode: "CASH", amountMinor: 100_000 }],
        }),
      /otro responsable de cobro/i,
    );
    assert.equal(
      repository.getOrder(businessFirst.order.id).paidMinor,
      businessBefore.paidMinor,
    );
    assert.equal(
      repository.getOrder(businessFirst.order.id).payments.length,
      businessBefore.payments.length,
    );
    assert.equal(
      repository.bootstrap().cashSession!.expectedAmountMinor,
      businessCash,
    );

    const driverFirst = createDelivery(driver.id);
    const driverPaid = repository.payOrder({
      orderId: driverFirst.order.id,
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: driverFirst.total }],
    });
    repository.refundPayment({
      orderId: driverFirst.order.id,
      paymentId: driverPaid.payments[0]!.id,
      amountMinor: 100_000,
      reason: "Generar saldo parcial",
      authorizerPin: "2468",
    });
    const driverBefore = repository.getOrder(driverFirst.order.id);
    const driverCash = repository.bootstrap().cashSession!.expectedAmountMinor;
    assert.throws(
      () =>
        repository.payOrder({
          orderId: driverFirst.order.id,
          payments: [{ methodCode: "CASH", amountMinor: 100_000 }],
        }),
      /otro responsable de cobro/i,
    );
    assert.equal(
      repository.getOrder(driverFirst.order.id).paidMinor,
      driverBefore.paidMinor,
    );
    assert.equal(
      repository.getOrder(driverFirst.order.id).payments.length,
      driverBefore.payments.length,
    );
    assert.equal(
      repository.bootstrap().cashSession!.expectedAmountMinor,
      driverCash,
    );
  });
});

test("seña total de envío fija la titularidad del costo al momento de aplicar el depósito", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: true,
    });
    const driver = repository.createUser({
      fullName: "Repartidor seña",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-9999",
      deliveryAddress: "Calle 99",
      deliveryFeeMinor: 300_000,
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const depositOrder = repository.applyOrderDeposit({
      orderId: draft.id,
      depositMinor: populated.totalMinor,
      notes: "Seña completa",
      authorizerPin: "2468",
    });
    assert.equal(depositOrder.deliveryFeeBelongsToDriver, true);
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: false,
    });
    const delivered = repository.updateOrderStatus(draft.id, "DELIVERED");
    assert.equal(delivered.deliveryFeeBelongsToDriver, true);
    const ledger = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.orderId === draft.id);
    assert.equal(ledger?.amountDueMinor, 300_000);
  });
});

test("descartar un borrador no repone stock que nunca se descontó", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      stockEnabled: true,
    });
    const category = repository.bootstrap().categories[0]!;
    const product = repository.createProduct({
      categoryId: category.id,
      name: "Stock draft",
      code: "STOCK-DRAFT",
      stockMinor: 2_000,
      prices: [
        { priceListCode: "SALON", amountMinor: 1_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 1_000 },
        { priceListCode: "DELIVERY", amountMinor: 1_000 },
      ],
    });
    const draft = repository.createOrder(takeawayOrder());
    repository.addOrderItem({ orderId: draft.id, productId: product.id });
    repository.discardDraftOrder(draft.id);
    assert.equal(
      repository.bootstrap().products.find((row) => row.id === product.id)
        ?.stockMinor,
      2_000,
    );
  });
});

test("reduce una modalidad ya cobrada sólo con devolución exacta y motivo/autorización", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    const draft = repository.createOrder(
      takeawayOrder({ type: "DELIVERY", deliveryFeeMinor: 300_000 }),
    );
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const paid = repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const payment = paid.payments[0]!;
    assert.throws(
      () =>
        repository.updateDraftOrder({ orderId: draft.id, type: "TAKEAWAY" }),
      /autorización y motivo/,
    );
    const changed = repository.updateDraftOrder({
      orderId: draft.id,
      type: "TAKEAWAY",
      reason: "Cliente retira",
      authorizerPin: "2468",
      refunds: [{ paymentId: payment.id, amountMinor: 300_000 }],
    });
    assert.equal(changed.totalMinor, populated.subtotalMinor);
    assert.equal(changed.paidMinor, changed.totalMinor);
    assert.equal(changed.paymentStatus, "PAID");
  });
});

test("cuenta corriente exige cliente, cierra mesa y cobra deuda sin duplicar ventas", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const customer = repository.createCustomer({
      name: "Cliente crédito",
      phone: "11 5555-1234",
    });
    const table = repository.ensureTable(89);
    const draft = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: "user-admin",
    });
    const order = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    assert.throws(
      () =>
        repository.payOrder({
          orderId: draft.id,
          payments: [{ methodCode: "ACCOUNT", amountMinor: order.totalMinor }],
        }),
      /cliente/i,
    );
    const paid = repository.completeOrder({
      orderId: draft.id,
      customerId: customer.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "ACCOUNT", amountMinor: order.totalMinor }],
    });
    assert.equal(paid.customerId, customer.id);
    assert.equal(paid.operationalStatus, "DELIVERED");
    const before = repository.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 10,
    });
    assert.equal(before.metrics.outstandingMinor, order.totalMinor);
    assert.equal(before.accountCharges[0]?.outstandingMinor, order.totalMinor);
    const searchBefore = repository.searchCustomersPage({
      query: "Cliente crédito",
      page: 1,
      pageSize: 10,
    });
    assert.equal(searchBefore.items[0]?.outstandingMinor, order.totalMinor);
    assert.equal(searchBefore.items[0]?.orderCount, 1);
    assert.equal(searchBefore.items[0]?.totalSpentMinor, order.totalMinor);
    assert.equal(searchBefore.items[0]?.totalPaidMinor, order.totalMinor);
    assert.equal(searchBefore.items[0]?.pendingCount, 0);
    const salesBefore = repository.bootstrap().cashSession!.salesTotalMinor;
    const first = repository.settleCustomerAccount({
      customerId: customer.id,
      amountMinor: 100_000,
      methodCode: "CASH",
      idempotencyKey: "account-receipt-1",
      terminalId: "TEST",
    });
    assert.equal(first.metrics.outstandingMinor, order.totalMinor - 100_000);
    assert.equal(first.accountReceipts[0]?.allocations[0]?.orderId, draft.id);
    const searchAfter = repository.searchCustomersPage({
      query: "Cliente crédito",
      page: 1,
      pageSize: 10,
    });
    assert.equal(
      searchAfter.items[0]?.outstandingMinor,
      order.totalMinor - 100_000,
    );
    const duplicate = repository.settleCustomerAccount({
      customerId: customer.id,
      amountMinor: 100_000,
      methodCode: "CASH",
      idempotencyKey: "account-receipt-1",
      terminalId: "TEST",
    });
    assert.equal(
      duplicate.metrics.outstandingMinor,
      first.metrics.outstandingMinor,
    );
    assert.equal(
      repository.bootstrap().cashSession!.salesTotalMinor,
      salesBefore,
    );
    const movement = repository
      .bootstrap()
      .cashSession!.movements?.find((entry) =>
        entry.reason?.includes(first.accountReceipts[0]!.id),
      );
    assert.ok(movement);
    assert.throws(
      () =>
        repository.reverseCashMovement({
          movementId: movement.id,
          reason: "Prueba",
          authorizerPin: "2468",
        }),
      /cuenta corriente/i,
    );
    assert.throws(
      () =>
        repository.setCustomerActive({
          customerId: customer.id,
          active: false,
          reason: "Prueba",
          authorizerPin: "2468",
        }),
      /deuda/i,
    );
    assert.throws(
      () =>
        repository.settleCustomerAccount({
          customerId: customer.id,
          amountMinor: order.totalMinor,
          methodCode: "CASH",
        }),
      /supera/i,
    );
  });
});

test("permite cobrar pedido para retirar o delivery con cuenta corriente vinculando el cliente al cobrar", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const customer = repository.createCustomer({
      name: "Indio",
      phone: "11 5555-4321",
    });
    const draft = repository.createOrder({
      type: "TAKEAWAY",
      customerName: "Indio",
      customerPhone: "11 5555-4321",
    });
    const order = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    assert.equal(repository.getOrder(draft.id).customerId, null);
    const paid = repository.completeOrder({
      orderId: draft.id,
      customerId: customer.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "ACCOUNT", amountMinor: order.totalMinor }],
    });
    assert.equal(paid.customerId, customer.id);
    assert.equal(paid.operationalStatus, "DELIVERED");
    assert.equal(paid.paymentStatus, "PAID");
    const profile = repository.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 10,
    });
    assert.equal(profile.metrics.outstandingMinor, order.totalMinor);
    assert.equal(profile.accountCharges[0]?.orderId, draft.id);
  });
});

test("cobros de cuenta corriente imputan FIFO o pedidos elegidos", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const customer = repository.createCustomer({
      name: "Cliente dos pedidos",
      phone: "11 5555-9876",
    });
    const orders = [0, 1].map(() => {
      const draft = repository.createOrder(
        takeawayOrder({ customerId: customer.id }),
      );
      const populated = repository.addOrderItem({
        orderId: draft.id,
        productId: "starter-muzza-grande",
      });
      repository.confirmOrder({ orderId: draft.id });
      repository.payOrder({
        orderId: draft.id,
        payments: [
          { methodCode: "ACCOUNT", amountMinor: populated.totalMinor },
        ],
      });
      return populated;
    });
    const selected = repository.settleCustomerAccount({
      customerId: customer.id,
      methodCode: "TRANSFER",
      amountMinor: 200_000,
      orderIds: [orders[1]!.id],
    });
    assert.equal(
      selected.accountCharges[0]?.outstandingMinor,
      orders[0]!.totalMinor,
    );
    assert.equal(
      selected.accountCharges[1]?.outstandingMinor,
      orders[1]!.totalMinor - 200_000,
    );
    const fifo = repository.settleCustomerAccount({
      customerId: customer.id,
      methodCode: "CASH",
      amountMinor: 100_000,
    });
    assert.equal(
      fifo.accountCharges[0]?.outstandingMinor,
      orders[0]!.totalMinor - 100_000,
    );
    assert.equal(
      fifo.accountCharges[1]?.outstandingMinor,
      orders[1]!.totalMinor - 200_000,
    );
    assert.throws(
      () =>
        repository.settleCustomerAccount({
          customerId: customer.id,
          methodCode: "ACCOUNT",
          amountMinor: 100,
        }),
      /cuenta corriente/i,
    );
  });
});

test("ajusta o elimina deuda pendiente con caja cerrada y conserva cobros parciales", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const customer = repository.createCustomer({ name: "Cliente ajuste", phone: "1155551276" });
    const orders = [0, 1].map(() => {
      const draft = repository.createOrder(takeawayOrder({ customerId: customer.id }));
      const added = repository.addOrderItem({ orderId: draft.id, productId: "starter-muzza-grande" });
      return repository.completeOrder({
        orderId: draft.id,
        finalStatus: "DELIVERED",
        payments: [{ methodCode: "ACCOUNT", amountMinor: added.totalMinor }],
      });
    });
    const firstOrder = orders[0]!;
    const secondOrder = orders[1]!;
    const partialPayment = 10_000;
    const before = repository.settleCustomerAccount({
      customerId: customer.id,
      orderIds: [firstOrder.id],
      amountMinor: partialPayment,
      methodCode: "CASH",
    });
    repository.closeCashSession({ countedAmountMinor: partialPayment });
    const cashHistory = repository.db.prepare("SELECT * FROM cash_movements ORDER BY id").all();
    const input = {
      customerId: customer.id,
      idempotencyKey: "adjust-account-closed",
      authorizerPin: "2468",
      reason: "Corrección de saldo acordada con el cliente",
      charges: [
        { orderId: firstOrder.id, expectedOutstandingMinor: firstOrder.totalMinor - partialPayment, outstandingMinor: 0 },
        { orderId: secondOrder.id, expectedOutstandingMinor: secondOrder.totalMinor, outstandingMinor: 25_000 },
      ],
    };
    assert.throws(() => repository.adjustCustomerAccount({ ...input, authorizerPin: "99999999" }), /PIN/);
    const adjusted = repository.adjustCustomerAccount(input);
    assert.equal(adjusted.metrics.outstandingMinor, 25_000);
    assert.equal(adjusted.accountCharges.find((charge) => charge.orderId === firstOrder.id)?.settledMinor, partialPayment);
    assert.deepEqual(adjusted.accountReceipts, before.accountReceipts);
    assert.deepEqual(repository.adjustCustomerAccount(input), adjusted);
    assert.throws(
      () => repository.adjustCustomerAccount({ ...input, idempotencyKey: "adjust-stale" }),
      /deuda cambió/i,
    );
    assert.equal(repository.searchCustomersPage({ query: customer.name, page: 1, pageSize: 10 }).items[0]?.outstandingMinor, 25_000);
    const businessDate = businessDateFromOpening(new Date().toISOString());
    const audit = repository.getAuditLog({
      action: "CUSTOMER_ACCOUNT_ADJUSTED",
      dateFrom: businessDate,
      dateTo: businessDate,
    });
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.permissionUsed, "customers.manage");
    assert.equal(audit[0]?.reason, input.reason);
    assert.ok(audit[0]?.authorizerName);
    assert.deepEqual(repository.db.prepare("SELECT * FROM cash_movements ORDER BY id").all(), cashHistory);
    assert.deepEqual(repository.getOrder(firstOrder.id).payments, firstOrder.payments);
    assert.equal(repository.bootstrap().cashSession, null);
  });
});

test("finanzas separa ventas, costo congelado, sueldo y gasto fijo de compras", () => {
  withRepository((repository) => {
    const date = businessDateFromOpening(new Date().toISOString());
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    repository.setFinanceProductCost({
      productId: "starter-muzza-grande",
      unitCostMinor: 300_000,
    });
    const draft = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const salary = repository.createFinanceExpense({
      authorizerPin: "2468",
      title: "Sueldo mesero",
      category: "Personal",
      kind: "PAYROLL",
      employeeId: "user-admin",
      amountMinor: 200_000,
      incurredOn: date,
    });
    repository.createFinanceRecurring({
      authorizerPin: "2468",
      title: "Alquiler",
      category: "Local",
      kind: "FIXED",
      amountMinor: 400_000,
      dayOfMonth: Number(date.slice(8)),
      startMonth: date.slice(0, 7),
    });
    const report = repository.getFinanceReport({ from: date, to: date });
    assert.equal(report.cogsMinor, 300_000);
    assert.equal(report.costedItems, 1);
    assert.equal(report.payrollMinor, 200_000);
    assert.equal(report.fixedMinor, 400_000);
    assert.equal(report.purchasesMinor, 0);
    assert.equal(report.expensesMinor, 600_000);
    assert.equal(
      repository.getFinanceReport({ from: date, to: date }).expenses.length,
      2,
    );
    const paid = repository.payFinanceExpense({
      authorizerPin: "2468",
      expenseId: salary.id,
      paymentMethodCode: "CASH",
      fromCash: true,
    });
    assert.ok(paid.paidAt);
    assert.equal(
      repository.getFinanceReport({ from: date, to: date }).expensesMinor,
      600_000,
    );
    repository.registerCashMovement({
      authorizerPin: "2468",
      type: "EXPENSE",
      amountMinor: 50_000,
      paymentMethodCode: "CASH",
      reason: "Limpieza",
    });
    assert.equal(
      repository.getFinanceReport({ from: date, to: date }).expensesMinor,
      650_000,
    );
    repository.setFinanceProductCost({
      productId: "starter-muzza-grande",
      unitCostMinor: 900_000,
    });
    assert.equal(
      repository.getFinanceReport({ from: date, to: date }).cogsMinor,
      300_000,
    );
    repository.setFinanceProductCost({
      productId: "starter-muzza-grande",
      unitCostMinor: null,
    });
    repository.createPurchase({
      supplierName: "Proveedor",
      authorizerPin: "2468",
      items: [
        {
          productId: "starter-muzza-grande",
          quantityMinor: 1_000,
          unitCostMinor: 450_000,
        },
      ],
    });
    const next = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: next.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: next.id });
    const final = repository.getFinanceReport({ from: date, to: date });
    assert.equal(final.cogsMinor, 750_000);
    assert.equal(final.purchasesMinor, 450_000);
    assert.equal(final.expensesMinor, 650_000);
  });
});

test("detener un gasto fijo no lo regenera dentro del mes actual", () => {
  withRepository((repository) => {
    const date = new Date().toISOString().slice(0, 10);
    const rule = repository.createFinanceRecurring({
      authorizerPin: "2468",
      title: "Servicio",
      category: "Local",
      kind: "FIXED",
      amountMinor: 10_000,
      dayOfMonth: Number(date.slice(8)),
      startMonth: date.slice(0, 7),
    });
    repository.stopFinanceRecurring({ authorizerPin: "2468", recurringId: rule.id });
    assert.equal(
      repository.getFinanceReport({ from: date.slice(0, 7) + "-01", to: date })
        .expenses.length,
      0,
    );
  });
});

test("finanzas asigna ventas, costos y gastos nocturnos a la jornada de caja", () => {
  withRepository((repository) => {
    const cash = repository.openCashSession({ openingAmountMinor: 5_000_000 });
    repository.db.prepare(
      "UPDATE cash_sessions SET business_date = '2026-09-30', opened_at = '2026-09-30T19:00:00.000Z' WHERE id = ?",
    ).run(cash.id);
    repository.setFinanceProductCost({
      productId: "starter-muzza-grande",
      unitCostMinor: 300_000,
    });
    let salesMinor = 0;
    // 22:00 and 01:00 in Argentina, both in the September 30 cash session.
    for (const timestamp of ["2026-10-01T01:00:00.000Z", "2026-10-01T04:00:00.000Z"]) {
      const order = repository.createOrder(takeawayOrder());
      repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
      const confirmed = repository.confirmOrder({ orderId: order.id });
      salesMinor += confirmed.totalMinor;
      repository.db.prepare("UPDATE orders SET created_at = ?, confirmed_at = ? WHERE id = ?")
        .run(timestamp, timestamp, order.id);
    }
    const movement = repository.registerCashMovement({
      authorizerPin: "2468",
      type: "EXPENSE",
      amountMinor: 50_000,
      paymentMethodCode: "CASH",
      reason: "Gasto después de medianoche",
    });
    repository.db.prepare("UPDATE cash_movements SET created_at = '2026-10-01T04:10:00.000Z' WHERE id = ?")
      .run(movement.id);
    const purchase = repository.createPurchase({
      supplierName: "Proveedor nocturno",
      authorizerPin: "2468",
      items: [{ productId: "starter-muzza-grande", quantityMinor: 1_000, unitCostMinor: 450_000 }],
    });
    repository.db.prepare("UPDATE purchases SET created_at = '2026-10-01T01:00:00.000Z' WHERE id = ?")
      .run(purchase.id);
    const previous = repository.getFinanceReport({ from: "2026-09-30", to: "2026-09-30" });
    assert.equal(previous.salesMinor, salesMinor);
    assert.equal(previous.cogsMinor, 600_000);
    assert.equal(previous.costedItems, 2);
    assert.equal(previous.expensesMinor, 50_000);
    assert.equal(previous.expenses[0]?.incurredOn, "2026-09-30");
    assert.equal(previous.purchasesMinor, 450_000);
    assert.deepEqual(previous.monthly, [{ month: "2026-09", salesMinor, cogsMinor: 600_000, deliveryCostsMinor: 0, expensesMinor: 50_000 }]);
    const next = repository.getFinanceReport({ from: "2026-10-01", to: "2026-10-31" });
    assert.equal(next.salesMinor, 0);
    assert.equal(next.cogsMinor, 0);
    assert.equal(next.costedItems + next.unknownCostItems, 0);
    assert.equal(next.expensesMinor, 0);
    assert.equal(next.purchasesMinor, 0);
    assert.deepEqual(next.monthly, []);
  });
});

test("finanzas reconoce el fee de delivery y excluye la liquidación de gastos", () => {
  for (const scenario of [
    { collectedByDriver: true, paymentMethodCode: "CASH", expectedCash: 2_500_000 },
    { collectedByDriver: false, paymentMethodCode: "TRANSFER", expectedCash: 750_000 },
  ] as const) withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 1_000_000 });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: true,
    });
    repository.setFinanceProductCost({
      productId: "starter-muzza-grande",
      unitCostMinor: 300_000,
    });
    const driver = repository.createUser({
      fullName: "Repartidor Finanzas",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const order = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-5555",
      deliveryAddress: "Calle 55",
      deliveryFeeMinor: 250_000,
      driverUserId: driver.id,
    });
    repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: order.id });
    const date = repository.bootstrap().cashSession!.businessDate;
    assert.equal(repository.getFinanceReport({ from: date, to: date }).deliveryCostsMinor, 250_000);
    const paid = repository.payOrder({
      orderId: order.id,
      collectedByDriver: scenario.collectedByDriver,
      payments: [{ methodCode: scenario.paymentMethodCode, amountMinor: 1_750_000 }],
    });
    repository.saveSettings({ ...repository.bootstrap().settings, deliveryFeeBelongsToDriver: false });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const beforeSettlement = repository.getFinanceReport({ from: date, to: date });
    assert.equal(beforeSettlement.salesMinor, 1_750_000);
    assert.equal(beforeSettlement.cogsMinor, 300_000);
    assert.equal(beforeSettlement.deliveryCostsMinor, 250_000);
    assert.equal(beforeSettlement.grossProfitMinor, 1_200_000);
    assert.equal(beforeSettlement.estimatedOperatingProfitMinor, 1_200_000);
    assert.equal(beforeSettlement.expensesMinor, 0);
    assert.equal(repository.bootstrap().cashSession?.expectedAmountMinor, 1_000_000);

    const ledger = repository.bootstrap().deliveryLedger.find((row) => row.orderId === order.id)!;
    repository.settleDelivery({
      ledgerIds: [ledger.id],
      reason: "Rendición",
      authorizerPin: "2468",
      idempotencyKey: "finance-delivery-settlement",
      terminalId: "TEST",
    });
    const afterSettlement = repository.getFinanceReport({ from: date, to: date });
    assert.equal(afterSettlement.deliveryCostsMinor, 250_000);
    assert.equal(afterSettlement.expensesMinor, 0);
    assert.equal(afterSettlement.estimatedOperatingProfitMinor, 1_200_000);
    assert.equal(repository.bootstrap().cashSession?.expectedAmountMinor, scenario.expectedCash);

    // An unrelated cash expense remains part of operating expenses.
    repository.registerCashMovement({
      authorizerPin: "2468",
      type: "EXPENSE",
      amountMinor: 50_000,
      paymentMethodCode: "CASH",
      reason: "Limpieza",
    });
    const withManualExpense = repository.getFinanceReport({ from: date, to: date });
    assert.equal(withManualExpense.expensesMinor, 50_000);
    assert.equal(withManualExpense.estimatedOperatingProfitMinor, 1_150_000);

    // A delivered order keeps its earned fee cost after a partial food refund.
    repository.reverseDeliverySettlement({
      ledgerId: ledger.id,
      reason: "Preparar devolución parcial",
      authorizerPin: "2468",
      idempotencyKey: `reverse-${scenario.paymentMethodCode}`,
      terminalId: "TEST",
    });
    repository.refundPayment({
      orderId: order.id,
      paymentId: paid.payments[0]!.id,
      amountMinor: 100_000,
      reason: "Devolución parcial de comida",
      authorizerPin: "2468",
    });
    assert.equal(
      repository.getFinanceReport({ from: date, to: date }).deliveryCostsMinor,
      250_000,
    );
  });
});

test("finanzas respeta titularidad congelada, fee cero y pedidos no delivery", () => {
  withRepository((repository) => {
    const date = businessDateFromOpening(new Date().toISOString());
    repository.openCashSession({ openingAmountMinor: 0 });
    repository.setFinanceProductCost({ productId: "starter-muzza-grande", unitCostMinor: 300_000 });
    repository.saveSettings({ ...repository.bootstrap().settings, deliveryFeeBelongsToDriver: false });
    const driver = repository.createUser({ fullName: "Driver Fee", roleCode: "DELIVERY_DRIVER", pin: "3579", authorizerPin: "2468" });
    const delivery = repository.createOrder({ type: "DELIVERY", customerName: "A", customerPhone: "11 4000-5555", deliveryAddress: "Calle", deliveryFeeMinor: 250_000, driverUserId: driver.id });
    repository.addOrderItem({ orderId: delivery.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: delivery.id });
    repository.payOrder({ orderId: delivery.id, payments: [{ methodCode: "TRANSFER", amountMinor: 1_750_000 }] });
    repository.saveSettings({ ...repository.bootstrap().settings, deliveryFeeBelongsToDriver: true });
    repository.updateOrderStatus(delivery.id, "DELIVERED");

    const zeroFee = repository.createOrder({ type: "DELIVERY", customerName: "B", customerPhone: "11 4000-5555", deliveryAddress: "Calle", deliveryFeeMinor: 0, driverUserId: driver.id });
    repository.addOrderItem({ orderId: zeroFee.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: zeroFee.id });
    repository.payOrder({ orderId: zeroFee.id, payments: [{ methodCode: "TRANSFER", amountMinor: 1_500_000 }] });
    repository.updateOrderStatus(zeroFee.id, "DELIVERED");

    const takeaway = repository.createOrder(takeawayOrder());
    repository.addOrderItem({ orderId: takeaway.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: takeaway.id });
    repository.payOrder({ orderId: takeaway.id, payments: [{ methodCode: "TRANSFER", amountMinor: 1_500_000 }] });
    const report = repository.getFinanceReport({ from: date, to: date });
    assert.equal(report.deliveryCostsMinor, 0);
    assert.equal(report.cogsMinor, 900_000);
  });
});

test("finanzas asigna envío al período de venta aunque liquidación ocurra el mes siguiente", () => {
  withRepository((repository) => {
    const cash = repository.openCashSession({ openingAmountMinor: 1_000_000 });
    repository.db.prepare("UPDATE cash_sessions SET business_date = '2026-09-30' WHERE id = ?").run(cash.id);
    repository.saveSettings({ ...repository.bootstrap().settings, deliverySettlementEnabled: true, deliveryFeeBelongsToDriver: true });
    const driver = repository.createUser({ fullName: "Driver Mes", roleCode: "DELIVERY_DRIVER", pin: "3579", authorizerPin: "2468" });
    const order = repository.createOrder({ type: "DELIVERY", customerName: "A", customerPhone: "11 4000-5555", deliveryAddress: "Calle", deliveryFeeMinor: 250_000, driverUserId: driver.id });
    repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({ orderId: order.id, payments: [{ methodCode: "TRANSFER", amountMinor: 1_750_000 }] });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const ledger = repository.bootstrap().deliveryLedger.find((row) => row.orderId === order.id)!;
    repository.closeCashSession({ countedAmountMinor: 1_000_000, closingFloatAmountMinor: 1_000_000, force: true, reason: "Rendición pendiente para el próximo turno", authorizerPin: "2468" });
    const nextCash = repository.openCashSession({ openingAmountMinor: 1_000_000 });
    repository.db.prepare("UPDATE cash_sessions SET business_date = '2026-10-01' WHERE id = ?").run(nextCash.id);
    repository.settleDelivery({ ledgerIds: [ledger.id], reason: "Liquidación de octubre", authorizerPin: "2468", idempotencyKey: "settle-next-month", terminalId: "TEST" });
    // Old versions wrote settlement movements without an order link.
    repository.db.prepare("UPDATE cash_movements SET order_id = NULL WHERE order_id = ? AND type = 'EXPENSE'").run(order.id);
    assert.equal(repository.getFinanceReport({ from: "2026-09-01", to: "2026-09-30" }).deliveryCostsMinor, 250_000);
    assert.equal(repository.getFinanceReport({ from: "2026-10-01", to: "2026-10-31" }).deliveryCostsMinor, 0);
    assert.equal(repository.getFinanceReport({ from: "2026-10-01", to: "2026-10-31" }).expensesMinor, 0);
  });
});

test("finanzas no suma costo de envío para pedido delivery cancelado no pagado", () => {
  withRepository((repository) => {
    const date = businessDateFromOpening(new Date().toISOString());
    repository.openCashSession({ openingAmountMinor: 0 });
    const driver = repository.createUser({ fullName: "Driver Cancel", roleCode: "DELIVERY_DRIVER", pin: "3579", authorizerPin: "2468" });
    const order = repository.createOrder({ type: "DELIVERY", customerName: "A", customerPhone: "11 4000-5555", deliveryAddress: "Calle", deliveryFeeMinor: 250_000, driverUserId: driver.id });
    repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: order.id });
    repository.cancelOrder({ orderId: order.id, reason: "Cancelado antes de entregar", authorizerPin: "2468" });
    assert.equal(repository.getFinanceReport({ from: date, to: date }).deliveryCostsMinor, 0);
  });
});

test("pago inmediato al repartidor y reversión no cambian el costo del envío ganado", () => {
  withRepository((repository) => {
    const date = businessDateFromOpening(new Date().toISOString());
    repository.openCashSession({ openingAmountMinor: 2_000_000 });
    repository.saveSettings({ ...repository.bootstrap().settings, deliverySettlementEnabled: true, deliveryFeeBelongsToDriver: true });
    const driver = repository.createUser({ fullName: "Driver Pago", roleCode: "DELIVERY_DRIVER", pin: "3579", authorizerPin: "2468" });
    const order = repository.createOrder({ type: "DELIVERY", customerName: "A", customerPhone: "11 4000-5555", deliveryAddress: "Calle", deliveryFeeMinor: 250_000, driverUserId: driver.id });
    repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({ orderId: order.id, payDriverNow: true, payments: [{ methodCode: "TRANSFER", amountMinor: 1_750_000 }] });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const ledger = repository.bootstrap().deliveryLedger.find((row) => row.orderId === order.id)!;
    const before = repository.getFinanceReport({ from: date, to: date });
    assert.equal(before.deliveryCostsMinor, 250_000);
    assert.equal(before.expensesMinor, 0);
    assert.equal(repository.bootstrap().cashSession?.expectedAmountMinor, 1_750_000);
    repository.reverseDeliverySettlement({ ledgerId: ledger.id, reason: "Reversión de prueba", authorizerPin: "2468", idempotencyKey: "reverse-immediate-fee-finance", terminalId: "TEST" });
    const after = repository.getFinanceReport({ from: date, to: date });
    assert.equal(after.deliveryCostsMinor, 250_000);
    assert.equal(after.expensesMinor, 0);
    assert.equal(repository.bootstrap().cashSession?.expectedAmountMinor, 2_000_000);
  });
});

function withRepository(run: (repository: SqliteGastronomyRepository) => void) {
  const path = join(tmpdir(), `gastronomy-${randomUUID()}.sqlite`);
  const repository = configuredTestRepository(path, {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    run(repository);
  } finally {
    repository.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
}

test("finanzas mantiene venta por jornada al recobrar, detalla movimientos y agenda vencimientos previos", () => {
  withRepository((repository) => {
    const session = repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    const confirmed = repository.confirmOrder({ orderId: order.id });
    const paid = repository.payOrder({ orderId: order.id, payments: [{ methodCode: "CASH", amountMinor: confirmed.totalMinor }] });
    const part = 100_000;
    repository.refundPayment({ orderId: order.id, paymentId: paid.payments[0]!.id, amountMinor: part, reason: "Cambio de medio", authorizerPin: "2468" });
    repository.payOrder({ orderId: order.id, payments: [{ methodCode: "TRANSFER", amountMinor: part }] });
    const previous = new Date(`${session.businessDate}T00:00:00Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    const incurredOn = previous.toISOString().slice(0, 10);
    const due = repository.createFinanceExpense({ authorizerPin: "2468", title: "Servicio anterior", category: "Servicios", kind: "GENERAL", amountMinor: 80_000, incurredOn, dueOn: session.businessDate });
    const report = repository.getFinanceReport({ from: session.businessDate, to: session.businessDate });
    assert.equal(report.salesMinor, confirmed.totalMinor);
    assert.equal(report.orderMoneyDetails[0]?.recoveredMinor, part);
    assert.equal(report.orderMoneyDetails[0]?.netSalesMinor, confirmed.totalMinor);
    assert.equal(report.orderMoneyDetails[0]?.movements.length, 3);
    assert.ok(report.dueAgenda.some((item) => item.id === due.id));
    assert.ok(report.productMargins.some((item) => item.productName.includes("Muzza")));
    repository.payFinanceExpense({authorizerPin:"2468",expenseId:due.id,paymentMethodCode:"CASH",fromCash:true});
    const paidReport=repository.getFinanceReport({from:session.businessDate,to:session.businessDate});
    assert.ok(paidReport.paidAgenda.some((item)=>item.id===due.id));
    assert.ok(!paidReport.dueAgenda.some((item)=>item.id===due.id));
  });
});

test("la consulta IA identifica por número y PIN al operador activo, no al administrador compartido", () => {
  withRepository((repo) => {
    const waiter = repo.createUser({ staffNumber: 13, fullName: "Moza", roleCode: "WAITER", pin: "6789", authorizerPin: "2468" });
    const operator = repo.verifyPosAiOperator(13, "6789");
    assert.equal(operator?.id, waiter.id);
    assert.ok(!operator.permissions.includes("reports.view"));
    assert.equal(repo.verifyPosAiOperator(13, "2468"), null);
    assert.equal(repo.verifyPosAiOperator(42, "6789"), null);
    repo.db.prepare("UPDATE users SET active=0 WHERE id=?").run(waiter.id);
    assert.equal(repo.verifyPosAiOperator(13, "6789"), null);
  });
});

test("los informes requieren reports.view y aceptan el permiso wildcard", () => {
  withRepository((repository) => {
    const session = repository.openCashSession({ openingAmountMinor: 0 });
    const roleId = (repository.db
      .prepare("SELECT role_id FROM users WHERE id = 'user-admin'")
      .get() as { role_id: string }).role_id;
    repository.db.prepare("DELETE FROM role_permissions WHERE role_id = ?").run(roleId);

    assert.throws(
      () => repository.getDetailedReport({ dateFrom: session.businessDate, dateTo: session.businessDate }),
      /permiso/i,
    );
    assert.throws(
      () => repository.getCashSessionReport({ cashSessionId: session.id }),
      /permiso/i,
    );

    repository.db.prepare("INSERT INTO permissions(code, description) VALUES ('*', 'Todos los permisos')").run();
    repository.db.prepare("INSERT INTO role_permissions(role_id, permission_code) VALUES (?, '*')").run(roleId);
    assert.doesNotThrow(() => repository.getDetailedReport({ dateFrom: session.businessDate, dateTo: session.businessDate }));
    assert.doesNotThrow(() => repository.getCashSessionReport({ cashSessionId: session.id }));
  });
});

test("persiste inventario avanzado y foto WebP al crear y editar productos", () => {
  withRepository((repository) => {
    const category = repository.bootstrap().categories[0]!;
    const imageDataUrl = "data:image/webp;base64,UklGRg==";
    const product = repository.createProduct({
      categoryId: category.id,
      name: "Producto inventariable",
      code: "INV-ADV",
      stockMinor: 12_500,
      stockTargetMinor: 30_000,
      stockMinMinor: 10_000,
      stockCriticalMinor: 5_000,
      imageDataUrl,
      prices: [
        { priceListCode: "SALON", amountMinor: 1_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 900 },
        { priceListCode: "DELIVERY", amountMinor: 900 },
      ],
    });
    assert.equal(product.stockMinor, 12_500);
    assert.equal(product.stockTargetMinor, 30_000);
    assert.equal(product.stockMinMinor, 10_000);
    assert.equal(product.stockCriticalMinor, 5_000);
    assert.equal(product.imageDataUrl, imageDataUrl);
    const boot = repository.bootstrap();
    const summary = boot.products.find(p => p.id === product.id)!;
    assert.equal(summary.hasImage, true);
    assert.equal(summary.imageDataUrl, null);
    assert.ok(!JSON.stringify(boot).includes(imageDataUrl));
    assert.equal(repository.getProductImage({ productId: product.id }), imageDataUrl);
    assert.throws(() => repository.getProductImage({ productId: "missing-image-product" }), /no existe/);

    const keep = repository.updateProduct({
      productId: product.id, name: product.name, categoryId: category.id, active: true,
      prices: product.prices.map(({priceListCode, amountMinor}) => ({priceListCode: priceListCode as "SALON" | "TAKEAWAY" | "DELIVERY", amountMinor})),
      reason: "Conservar foto sin reenviar bytes", authorizerPin: "2468",
    });
    assert.equal(keep.imageDataUrl, imageDataUrl);

    const updated = repository.updateProduct({
      productId: product.id,
      categoryId: category.id,
      name: product.name,
      code: product.code,
      active: true,
      stockMinor: 14_000,
      stockTargetMinor: 32_000,
      stockMinMinor: 11_000,
      stockCriticalMinor: 4_000,
      imageDataUrl: null,
      prices: product.prices.map((price) => ({
        priceListCode: price.priceListCode as "SALON" | "TAKEAWAY" | "DELIVERY",
        amountMinor: price.amountMinor,
      })),
      reason: "Actualizar parámetros de inventario",
      authorizerPin: "2468",
    });
    assert.equal(updated.stockMinor, 14_000);
    assert.equal(updated.stockTargetMinor, 32_000);
    assert.equal(updated.stockMinMinor, 11_000);
    assert.equal(updated.stockCriticalMinor, 4_000);
    assert.equal(updated.imageDataUrl, null);
    assert.equal(repository.getProductImage({ productId: product.id }), null);
    assert.ok(!repository.bootstrap().products.find(p => p.id === product.id)!.hasImage);
  });
});

test("registra compras idempotentes e incrementa el stock de forma atómica", () => {
  withRepository((repository) => {
    const product = repository.bootstrap().products[0]!;
    repository.adjustStock({
      productId: product.id,
      newStockMinor: 1_000,
      reason: "Preparar compra",
      authorizerPin: "2468",
    });
    const input = {
      idempotencyKey: "purchase-test-1",
      terminalId: "TEST",
      supplierName: "Proveedor Norte",
      invoiceNumber: "FAC-100",
      notes: "Ingreso de prueba",
      authorizerPin: "2468",
      items: [
        {
          productId: product.id,
          quantityMinor: 1_500,
          unitCostMinor: 10_000,
        },
      ],
    };
    const purchase = repository.createPurchase(input);
    assert.equal(purchase.totalMinor, 15_000);
    assert.equal(purchase.createdByUserName, "Administrador");
    assert.equal(purchase.items[0]?.stockBeforeMinor, 1_000);
    assert.equal(purchase.items[0]?.stockAfterMinor, 2_500);
    assert.equal(
      repository.bootstrap().products.find((item) => item.id === product.id)
        ?.stockMinor,
      2_500,
    );

    const repeated = repository.createPurchase(input);
    assert.equal(repeated.id, purchase.id);
    assert.equal(repository.listPurchases().length, 1);
    assert.equal(
      repository.bootstrap().products.find((item) => item.id === product.id)
        ?.stockMinor,
      2_500,
    );

    assert.throws(
      () =>
        repository.createPurchase({
          ...input,
          idempotencyKey: "purchase-test-invalid",
          items: [
            ...input.items,
            {
              productId: "missing-product",
              quantityMinor: 1_000,
              unitCostMinor: 500,
            },
          ],
        }),
      /no existe/i,
    );
    assert.equal(repository.listPurchases().length, 1);
    assert.equal(
      repository.bootstrap().products.find((item) => item.id === product.id)
        ?.stockMinor,
      2_500,
    );
  });
});

test("las mesas se listan siempre ordenadas por número", () => {
  withRepository((repository) => {
    repository.ensureTable(30);
    repository.ensureTable(20);

    const numbers = repository.bootstrap().tables.map((table) => table.number);
    assert.deepEqual(
      numbers,
      [...numbers].sort((left, right) => left - right),
    );
  });
});

test("elimina mesa libre conservando historial y permite reactivar el mismo id", () => {
  withRepository((repository) => {
    const table = repository.ensureTable(51);
    assert.deepEqual(repository.deleteTable({ tableId: table.id }), {
      deleted: true,
    });
    assert.equal(
      repository.bootstrap().tables.find((t) => t.id === table.id)?.active,
      false,
    );
    const reactivated = repository.ensureTable(51);
    assert.equal(reactivated.id, table.id);
    assert.deepEqual(repository.deleteTable({ tableId: table.id }), {
      deleted: true,
    });
  });
});

test("cancela pedido vacío y desactiva mesa en una operación", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(52);
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    repository.deleteTable({ tableId: table.id });
    assert.equal(
      repository.bootstrap().orders.find((o) => o.id === order.id)
        ?.operationalStatus,
      "CANCELLED",
    );
    assert.equal(
      repository.bootstrap().tables.find((t) => t.id === table.id)?.active,
      false,
    );
  });
});

test("rechaza mesa con consumo o impresión y conserva pedido", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(53);
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    assert.throws(
      () => repository.deleteTable({ tableId: table.id }),
      /consumo/,
    );
    assert.equal(
      repository.bootstrap().tables.find((t) => t.id === table.id)?.active,
      true,
    );
  });
});

test("bloquea print_job queued y permiso ausente", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(54);
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    repository.db
      .prepare(
        "INSERT INTO print_jobs(id, order_id, kind, status, created_at) VALUES (?, ?, 'KITCHEN_ORDER', 'QUEUED', ?)",
      )
      .run(randomUUID(), order.id, new Date().toISOString());
    assert.throws(
      () => repository.deleteTable({ tableId: table.id }),
      /impresiones/,
    );
    repository.db
      .prepare(
        "DELETE FROM role_permissions WHERE permission_code = 'tables.manage'",
      )
      .run();
    assert.throws(
      () => repository.deleteTable({ tableId: table.id }),
      /permiso/,
    );
  });
});

function createPendingDeliveryLedger(
  repository: SqliteGastronomyRepository,
  suffix: string,
) {
  repository.saveSettings({
    ...repository.bootstrap().settings,
    deliverySettlementEnabled: true,
  });
  const driver = repository.createUser({
    fullName: `Repartidor ${suffix}`,
    roleCode: "DELIVERY_DRIVER",
    pin: suffix === "A" ? "3579" : "4680",
    authorizerPin: "2468",
  });
  const order = repository.createOrder({
    type: "DELIVERY",
    deliveryAddress: `Calle ${suffix} 100`,
    customerName: `Cliente ${suffix}`,
    customerPhone: `11 4000-100${suffix === "A" ? "1" : "2"}`,
    deliveryFeeMinor: 300_000,
    driverUserId: driver.id,
  });
  const populated = repository.addOrderItem({
    orderId: order.id,
    productId: "starter-muzza-grande",
  });
  repository.confirmOrder({ orderId: order.id });
  repository.payOrder({
    orderId: order.id,
    collectedByDriver: true,
    payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
  });
  repository.updateOrderStatus(order.id, "DELIVERED");
  return repository
    .bootstrap()
    .deliveryLedger.find((ledger) => ledger.orderId === order.id)!;
}

test("bootstrap expone métricas exactas de ventas de la caja", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const session = repository.bootstrap().cashSession!;
    assert.equal(session.salesTotalMinor, populated.totalMinor);
    assert.equal(session.salesByType?.TAKEAWAY, populated.totalMinor);
    assert.equal(
      session.salesByPaymentMethod?.find((item) => item.code === "CASH")
        ?.amountMinor,
      populated.totalMinor,
    );
  });
});

test("pedido conserva snapshot aunque cambie el precio del producto", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    const order = repository.createOrder({
      type: "TAKEAWAY",
      customerName: "Ana",
    });
    const withItem = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    assert.equal(withItem.items[0]?.unitPriceMinorSnapshot, 1_500_000);

    repository.db
      .prepare(
        `UPDATE product_prices SET amount_minor = 1_900_000 WHERE product_id = ? AND price_list_id = 'price-takeaway'`,
      )
      .run("starter-muzza-grande");
    const persisted = repository
      .bootstrap()
      .orders.find((candidate) => candidate.id === order.id);
    assert.equal(persisted?.items[0]?.unitPriceMinorSnapshot, 1_500_000);
  });
});

test("delivery conserva snapshot de observaciones de dirección aunque cambie la ficha", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const customer = repository.createCustomer({
      name: "Cliente con indicaciones",
      phone: "11 4555-1234",
      addresses: [
        {
          label: "Casa",
          address: "Calle Snapshot 123",
          notes: "Tocar timbre rojo",
        },
      ],
    });
    const address = customer.addresses[0]!;
    const created = repository.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: address.id,
      deliveryFeeMinor: 100_000,
    });
    assert.equal(created.deliveryAddressNotesSnapshot, "Tocar timbre rojo");
    repository.db
      .prepare("UPDATE customer_addresses SET notes = ? WHERE id = ?")
      .run("Dejar en recepción", address.id);
    assert.equal(
      repository.getOrder(created.id).deliveryAddressNotesSnapshot,
      "Tocar timbre rojo",
    );
  });
});

test("agrega, normaliza y quita la observación de comanda de una línea", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: repository.bootstrap().tables[0]!.id,
      waiterUserId: "user-admin",
    });
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    const itemId = populated.items[0]!.id;

    const noted = repository.updateOrderItemNotes({
      orderId: order.id,
      itemId,
      notes: "  Sin cebolla · alergia al maní  ",
    });
    assert.equal(noted.items[0]?.notes, "Sin cebolla · alergia al maní");
    assert.throws(
      () =>
        repository.updateOrderItemNotes({
          orderId: order.id,
          itemId,
          notes: "x".repeat(501),
        }),
      /500 caracteres/,
    );

    const cleared = repository.updateOrderItemNotes({
      orderId: order.id,
      itemId,
      notes: "   ",
    });
    assert.equal(cleared.items[0]?.notes, null);
    assert.equal(
      repository.getAuditLog({ action: "ORDER_ITEM_NOTES_UPDATED" }).length,
      0,
    );
  });
});

test("precio manual exige PIN, conserva el catálogo y deja auditoría", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.bootstrap().tables[0]!;
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: "user-admin",
    });
    const catalogPrice = (
      repository.db
        .prepare(
          `SELECT amount_minor FROM product_prices
           WHERE product_id = ? AND price_list_id = 'price-salon'`,
        )
        .get("starter-muzza-grande") as { amount_minor: number }
    ).amount_minor;

    assert.throws(
      () =>
        repository.addOrderItem({
          orderId: order.id,
          productId: "starter-muzza-grande",
          unitPriceMinorOverride: 1_250_000,
          authorizerPin: "0000",
        }),
      /PIN|permiso/i,
    );
    assert.equal(
      repository.bootstrap().orders.find((item) => item.id === order.id)?.items
        .length,
      0,
    );

    const updated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
      quantity: 2,
      unitPriceMinorOverride: 1_250_000,
      authorizerPin: "2468",
    });
    assert.equal(updated.items[0]?.unitPriceMinorSnapshot, 1_250_000);
    assert.equal(updated.items[0]?.lineTotalMinor, 2_500_000);
    assert.equal(
      (
        repository.db
          .prepare(
            `SELECT amount_minor FROM product_prices
             WHERE product_id = ? AND price_list_id = 'price-salon'`,
          )
          .get("starter-muzza-grande") as { amount_minor: number }
      ).amount_minor,
      catalogPrice,
    );
    const audit = repository.getAuditLog({
      action: "ORDER_ITEM_PRICE_OVERRIDDEN",
    })[0];
    assert.equal(audit?.authorizerName, "Administrador");
    assert.equal(audit?.permissionUsed, "orders.override_price");
    assert.equal(
      JSON.parse(audit?.beforeJson ?? "{}").unitPriceMinor,
      catalogPrice,
    );
    assert.equal(
      JSON.parse(audit?.afterJson ?? "{}").unitPriceMinor,
      1_250_000,
    );
  });
});

test("permite cambiar el precio de una línea existente con PIN y conserva sus productos y extras", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.bootstrap().tables[0]!;
    const extra = repository.createModifier({
      groupName: "Extras",
      name: "Extra queso",
      priceMinor: 10_000,
    });
    const productId = "starter-muzza-grande";
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: "user-admin",
    });
    const added = repository.addOrderItem({
      orderId: order.id,
      productId,
      quantity: 2,
      notes: "Sin cebolla",
    });
    const itemId = added.items[0]!.id;
    repository.addOrderItemModifier({
      orderId: order.id,
      itemId,
      modifierId: extra.id,
      scope: "FULL_PIZZA",
    });
    const before = repository.confirmOrder({ orderId: order.id });
    const originalItem = before.items[0]!;
    const catalogProduct = repository
      .bootstrap()
      .products.find((row) => row.id === productId);
    const input = {
      orderId: order.id,
      itemId,
      unitPriceMinor: originalItem.unitPriceMinorSnapshot + 12_345,
      authorizerPin: "0000",
    };

    assert.throws(() => repository.updateOrderItemPrice(input), /PIN|permiso/i);
    assert.deepEqual(repository.getOrder(order.id), before);
    assert.throws(
      () =>
        repository.updateOrderItemPrice({
          ...input,
          unitPriceMinor: Number.MAX_SAFE_INTEGER,
        }),
      /precio es demasiado alto/i,
    );

    const authorized = { ...input, authorizerPin: "2468" };
    const updated = repository.updateOrderItemPrice(authorized);
    assert.deepEqual(updated.items, [
      {
        ...originalItem,
        unitPriceMinorSnapshot: input.unitPriceMinor,
        lineTotalMinor: originalItem.lineTotalMinor + 24_690,
      },
    ]);
    assert.equal(updated.totalMinor, before.totalMinor + 24_690);
    const current = repository.bootstrap();
    assert.equal(
      current.tables.find((row) => row.id === table.id)?.currentTotalMinor,
      updated.totalMinor,
    );
    assert.deepEqual(
      current.products.find((row) => row.id === productId),
      catalogProduct,
    );

    assert.deepEqual(repository.updateOrderItemPrice(authorized), updated);
    const audits = repository.getAuditLog({
      action: "ORDER_ITEM_PRICE_OVERRIDDEN",
    });
    assert.equal(audits.length, 1);
    assert.equal(audits[0]?.permissionUsed, "orders.override_price");
    assert.equal(
      JSON.parse(audits[0]!.beforeJson!).unitPriceMinor,
      originalItem.unitPriceMinorSnapshot,
    );
    assert.equal(
      JSON.parse(audits[0]!.afterJson!).unitPriceMinor,
      input.unitPriceMinor,
    );

    repository.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: updated.totalMinor }],
    });
    assert.throws(
      () => repository.updateOrderItemPrice({ ...authorized, unitPriceMinor: 100 }),
      /pagos/,
    );
  });
});

test("categoría puede renombrarse y ordenarse pero no ocultar productos activos", () => {
  withRepository((repository) => {
    const category = repository.createCategory({ name: "Postres" });
    const updated = repository.updateCategory({
      categoryId: category.id,
      name: "Dulces",
      active: true,
      sortOrder: 1,
      reason: "Reorganización del menú",
      authorizerPin: "2468",
    });
    assert.equal(updated.name, "Dulces");
    assert.equal(updated.sortOrder, 1);
    repository.createProduct({
      categoryId: category.id,
      name: "Flan",
      prices: [
        { priceListCode: "SALON", amountMinor: 500_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 500_000 },
        { priceListCode: "DELIVERY", amountMinor: 500_000 },
      ],
    });
    assert.throws(
      () =>
        repository.updateCategory({
          categoryId: category.id,
          name: "Dulces",
          active: false,
          sortOrder: 1,
          reason: "Ocultar sección",
          authorizerPin: "2468",
        }),
      /producto\(s\) activo/i,
    );
    assert.equal(
      repository.getAuditLog({ action: "CATEGORY_UPDATED" }).length,
      0,
    );
  });
});

test("permite configurar control de stock por categoría y sincronizar productos masivamente", () => {
  withRepository((repository) => {
    const category = repository.createCategory({
      name: "Cafetería",
      stockControlEnabled: true,
    });
    assert.equal(category.stockControlEnabled, true);

    const prodWithStock = repository.createProduct({
      categoryId: category.id,
      name: "Café con leche",
      stockMinor: 5_000,
      stockTargetMinor: 20_000,
      stockMinMinor: 5_000,
      stockCriticalMinor: 2_000,
      prices: [
        { priceListCode: "SALON", amountMinor: 1_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 900 },
        { priceListCode: "DELIVERY", amountMinor: 900 },
      ],
    });
    assert.equal(prodWithStock.stockMinor, 5_000);

    const prodWithoutStock = repository.createProduct({
      categoryId: category.id,
      name: "Té verde",
      stockMinor: null,
      prices: [
        { priceListCode: "SALON", amountMinor: 800 },
        { priceListCode: "TAKEAWAY", amountMinor: 700 },
        { priceListCode: "DELIVERY", amountMinor: 700 },
      ],
    });
    assert.equal(prodWithoutStock.stockMinor, null);

    const updatedCategory = repository.updateCategory({
      categoryId: category.id,
      name: "Cafetería",
      active: true,
      sortOrder: category.sortOrder,
      stockControlEnabled: false,
      reason: "Desactivar control de stock general",
      authorizerPin: "2468",
    });
    assert.equal(updatedCategory.stockControlEnabled, false);

    const catalog = repository.bootstrap().products;
    const p1 = catalog.find((p) => p.id === prodWithStock.id)!;
    const p2 = catalog.find((p) => p.id === prodWithoutStock.id)!;
    assert.equal(p1.stockMinor, null);
    assert.equal(p1.stockTargetMinor, null);
    assert.equal(p1.stockMinMinor, null);
    assert.equal(p1.stockCriticalMinor, null);
    assert.equal(p2.stockMinor, null);

    const reactivatedCategory = repository.updateCategory({
      categoryId: category.id,
      name: "Cafetería",
      active: true,
      sortOrder: category.sortOrder,
      stockControlEnabled: true,
      reason: "Reactivar control de stock general",
      authorizerPin: "2468",
    });
    assert.equal(reactivatedCategory.stockControlEnabled, true);

    const catalog2 = repository.bootstrap().products;
    const p1Reactivated = catalog2.find((p) => p.id === prodWithStock.id)!;
    const p2Reactivated = catalog2.find((p) => p.id === prodWithoutStock.id)!;
    assert.equal(p1Reactivated.stockMinor, 0);
    assert.equal(p2Reactivated.stockMinor, 0);
  });
});

test("crea y persiste producto variante con parentProductId", () => {
  withRepository((repository) => {
    const category = repository.bootstrap().categories[0]!;
    const parent = repository.createProduct({
      categoryId: category.id,
      name: "Pizza Especial Base",
      prices: [{ priceListCode: "SALON", amountMinor: 10_000 }],
    });
    assert.equal(parent.parentProductId, null);
    const variant = repository.createProduct({
      categoryId: category.id,
      name: "Pizza Especial Chica",
      parentProductId: parent.id,
      prices: [{ priceListCode: "SALON", amountMinor: 7_000 }],
    });
    assert.equal(variant.parentProductId, parent.id);
    const fromList = repository
      .bootstrap()
      .products.find((p) => p.id === variant.id);
    assert.equal(fromList?.parentProductId, parent.id);
  });
});

test("rechaza que una variante tenga variantes y que un producto con variantes se convierta en variante", () => {
  withRepository((repository) => {
    const category = repository.bootstrap().categories[0]!;
    const parent = repository.createProduct({
      categoryId: category.id,
      name: "Empanada Base",
      prices: [{ priceListCode: "SALON", amountMinor: 1_500 }],
    });
    const variant1 = repository.createProduct({
      categoryId: category.id,
      name: "Empanada Carne",
      parentProductId: parent.id,
      prices: [{ priceListCode: "SALON", amountMinor: 1_600 }],
    });
    assert.throws(
      () =>
        repository.createProduct({
          categoryId: category.id,
          name: "Empanada Carne Picante Subvariante",
          parentProductId: variant1.id,
          prices: [{ priceListCode: "SALON", amountMinor: 1_700 }],
        }),
      /Una variante no puede tener variantes/,
    );
    assert.throws(
      () =>
        repository.updateProduct({
          productId: parent.id,
          categoryId: category.id,
          name: "Empanada Base Modificada",
          parentProductId: variant1.id,
          active: true,
          prices: [{ priceListCode: "SALON", amountMinor: 1_500 }],
          reason: "Intento de convertir en subvariante",
          authorizerPin: "2468",
        }),
      /Una variante no puede tener variantes/,
    );
    const otherParent = repository.createProduct({
      categoryId: category.id,
      name: "Docena Empanadas",
      prices: [{ priceListCode: "SALON", amountMinor: 15_000 }],
    });
    assert.throws(
      () =>
        repository.updateProduct({
          productId: parent.id,
          categoryId: category.id,
          name: "Empanada Base Convertida",
          parentProductId: otherParent.id,
          active: true,
          prices: [{ priceListCode: "SALON", amountMinor: 1_500 }],
          reason: "Intento de convertir padre en variante",
          authorizerPin: "2468",
        }),
      /Un producto con variantes no puede convertirse en variante/,
    );
  });
});

test("elimina categoría libre, audita y exige PIN", () => {
  withRepository((repository) => {
    const category = repository.createCategory({ name: "Temporal libre" });
    assert.throws(
      () =>
        repository.deleteCategory({
          categoryId: category.id,
          reason: "Limpieza",
          authorizerPin: "0000",
        }),
      /PIN|permiso/i,
    );
    assert.deepEqual(
      repository.deleteCategory({
        categoryId: category.id,
        reason: "Limpieza de catálogo",
        authorizerPin: "2468",
      }),
      { deleted: true },
    );
    const audit = repository.getAuditLog({ action: "CATEGORY_DELETED" })[0];
    assert.equal(audit?.authorizerName, "Administrador");
    assert.equal(audit?.permissionUsed, "prices.bulk_update");
  });
});

test("bloquea eliminar categoría con productos asociados", () => {
  withRepository((repository) => {
    assert.throws(
      () =>
        repository.deleteCategory({
          categoryId: "category-1",
          reason: "Limpieza",
          authorizerPin: "2468",
        }),
      /productos o historial/i,
    );
  });
});

test("elimina producto libre, audita y exige PIN", () => {
  withRepository((repository) => {
    const category = repository.createCategory({ name: "Categoría temporal" });
    const product = repository.createProduct({
      categoryId: category.id,
      name: "Producto temporal libre",
      prices: [
        { priceListCode: "SALON", amountMinor: 1_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 900 },
        { priceListCode: "DELIVERY", amountMinor: 900 },
      ],
    });
    assert.throws(
      () =>
        repository.deleteProduct({
          productId: product.id,
          reason: "Limpieza",
          authorizerPin: "0000",
        }),
      /PIN|permiso/i,
    );
    assert.deepEqual(
      repository.deleteProduct({
        productId: product.id,
        reason: "Limpieza de catálogo",
        authorizerPin: "2468",
      }),
      { deleted: true },
    );
    const audit = repository.getAuditLog({ action: "PRODUCT_DELETED" })[0];
    assert.equal(audit?.authorizerName, "Administrador");
    assert.equal(audit?.permissionUsed, "prices.bulk_update");
    assert.equal(
      repository.bootstrap().products.some((p) => p.id === product.id),
      false,
    );
  });
});

test("bloquea eliminar producto con ventas, compras o variantes asociadas", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
      quantity: 1,
    });

    assert.throws(
      () =>
        repository.deleteProduct({
          productId: "starter-muzza-grande",
          reason: "Limpieza",
          authorizerPin: "2468",
        }),
      /ventas, compras o variantes/i,
    );

    const category = repository.createCategory({ name: "Cat Variantes" });
    const parent = repository.createProduct({
      categoryId: category.id,
      name: "Hamburguesa Base",
      prices: [{ priceListCode: "SALON", amountMinor: 5_000 }],
    });
    repository.createProduct({
      categoryId: category.id,
      name: "Hamburguesa Doble",
      parentProductId: parent.id,
      prices: [{ priceListCode: "SALON", amountMinor: 6_500 }],
    });

    assert.throws(
      () =>
        repository.deleteProduct({
          productId: parent.id,
          reason: "Limpieza",
          authorizerPin: "2468",
        }),
      /ventas, compras o variantes/i,
    );
  });
});

test("pago mixto registra una venta y mantiene trazabilidad de caja", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    const order = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-napo-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const paid = repository.payOrder({
      orderId: order.id,
      payments: [
        { methodCode: "CASH", amountMinor: 900_000, receivedMinor: 1_000_000 },
        {
          methodCode: "TRANSFER",
          amountMinor: populated.totalMinor - 900_000,
          reference: "ABC",
        },
      ],
    });
    assert.equal(paid.paymentStatus, "PAID");
    assert.equal(paid.payments.length, 2);
    assert.equal(
      paid.payments.find((payment) => payment.methodCode === "CASH")
        ?.receivedMinor,
      1_000_000,
    );
    assert.equal(
      repository.bootstrap().cashSession?.expectedAmountMinor,
      5_900_000,
    );
  });
});

test("cancelación conserva el pedido y registra auditoría con autorizante", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const cancelled = repository.cancelOrder({
      orderId: order.id,
      reason: "Cliente canceló",
      authorizerPin: "2468",
    });
    assert.equal(cancelled.operationalStatus, "CANCELLED");
    const audit = repository.db
      .prepare(
        "SELECT * FROM audit_log WHERE entity_id = ? AND action = 'ORDER_CANCELLED'",
      )
      .get(order.id) as Record<string, unknown>;
    assert.equal(audit.reason, "Cliente canceló");
    assert.equal(audit.authorizer_user_id, "user-admin");
  });
});

test("sólo una impresión física exitosa incrementa el contador", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const first = repository.queuePrint(order.id, "KITCHEN_ORDER");
    let persisted = repository.getOrder(order.id);
    assert.equal(persisted.printCount, 0);
    assert.equal(persisted.printAttemptCount, 0);
    assert.equal(persisted.printedAt, null);

    repository.markPrintJob(first.jobId, "PRINTED");
    persisted = repository.getOrder(order.id);
    assert.equal(persisted.printCount, 1);
    assert.equal(persisted.printAttemptCount, 1);
    assert.ok(persisted.printedAt);

    const second = repository.queuePrint(order.id, "KITCHEN_ORDER");
    assert.equal(repository.getOrder(order.id).printCount, 1);
    repository.markPrintJob(second.jobId, "PRINTED");
    persisted = repository.getOrder(order.id);
    assert.equal(persisted.printCount, 2);
    assert.equal(persisted.printAttemptCount, 2);
    assert.equal(
      (
        repository.db.prepare("SELECT COUNT(*) AS count FROM orders").get() as {
          count: number;
        }
      ).count,
      1,
    );
    assert.throws(
      () => repository.markPrintJob(second.jobId, "PRINTED"),
      /resuelto/i,
    );
  });
});

test("cancelar la vista previa descarta el job sin registrar un intento", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const job = repository.queuePrint(order.id, "KITCHEN_ORDER");

    repository.discardPrintJob(job.jobId);

    const persisted = repository.getOrder(order.id);
    assert.equal(persisted.printCount, 0);
    assert.equal(persisted.printAttemptCount, 0);
    assert.equal(persisted.printedAt, null);
    assert.equal(
      repository.bootstrap().printJobs.some((item) => item.id === job.jobId),
      false,
    );
    assert.doesNotThrow(() => repository.queuePrint(order.id, "KITCHEN_ORDER"));
    assert.throws(() => repository.discardPrintJob(job.jobId), /resuelto/i);
  });
});

test("reintento reutiliza el job fallido sin duplicar pedido ni contador", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const job = repository.queuePrint(order.id, "KITCHEN_ORDER");
    repository.markPrintJob(job.jobId, "FAILED", "Impresora desconectada");
    let persisted = repository.getOrder(order.id);
    assert.equal(persisted.printCount, 0);
    assert.equal(persisted.printAttemptCount, 1);
    assert.equal(persisted.printedAt, null);
    const prepared = repository.preparePrintRetry(job.jobId);
    assert.equal(prepared.jobId, job.jobId);
    assert.equal(prepared.orderId, order.id);
    assert.equal(repository.bootstrap().printJobs[0]?.status, "RECOVERING");
    assert.throws(
      () => repository.preparePrintRetry(job.jobId),
      /pendiente|reanudando|proceso/i,
    );
    repository.markPrintJob(job.jobId, "PRINTED");
    persisted = repository.getOrder(order.id);
    assert.equal(persisted.printCount, 1);
    assert.equal(persisted.printAttemptCount, 2);
    assert.ok(persisted.printedAt);
    assert.equal(repository.bootstrap().printJobs[0]?.attempts, 2);
  });
});

test("una impresión en cola tras un cierre inesperado se puede reanudar", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const queued = repository.queuePrint(order.id, "KITCHEN_ORDER");
    assert.throws(
      () => repository.queuePrint(order.id, "KITCHEN_ORDER"),
      /impresión.*curso/i,
    );

    const prepared = repository.preparePrintRetry(queued.jobId);
    assert.equal(prepared.status, "RECOVERING");
    repository.markPrintJob(queued.jobId, "PRINTED");

    assert.equal(repository.getOrder(order.id).printCount, 1);
    assert.equal(repository.getOrder(order.id).printAttemptCount, 1);
    assert.equal(
      repository.getAuditLog({ action: "PRINT_QUEUED_RECOVERED" }).length,
      0,
    );
  });
});

test("bootstrap conserva fallas de impresión aunque existan más de cien éxitos", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const failed = repository.queuePrint(order.id, "KITCHEN_ORDER");
    repository.markPrintJob(failed.jobId, "FAILED", "Sin papel");
    repository.db
      .prepare("UPDATE print_jobs SET created_at = ? WHERE id = ?")
      .run("2000-01-01T00:00:00.000Z", failed.jobId);

    const insert = repository.db.prepare(
      `INSERT INTO print_jobs(id, order_id, kind, status, copies, attempts, created_at, printed_at)
       VALUES (?, ?, 'CUSTOMER_BILL', 'PRINTED', 1, 1, ?, ?)`,
    );
    for (let index = 0; index < 101; index += 1) {
      const timestamp = new Date(
        Date.UTC(2030, 0, 1, 0, 0, index),
      ).toISOString();
      insert.run(`printed-${index}`, order.id, timestamp, timestamp);
    }

    const jobs = repository.bootstrap().printJobs;
    assert.equal(jobs.length, 101);
    assert.ok(jobs.some((job) => job.id === failed.jobId));
    assert.equal(jobs.filter((job) => job.status === "PRINTED").length, 100);
  });
});

test("bootstrap expone todos los pedidos del turno actual", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(77);
    const oldTableOrder = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    repository.addOrderItem({
      orderId: oldTableOrder.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: oldTableOrder.id });

    const oldDelivery = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente antiguo",
      customerPhone: "11 4000-0000",
      deliveryAddress: "Calle antigua 10",
    });
    repository.addOrderItem({
      orderId: oldDelivery.id,
      productId: "starter-napo-grande",
    });
    repository.confirmOrder({ orderId: oldDelivery.id });

    for (let index = 0; index < 205; index += 1) {
      const draft = repository.createOrder(
        takeawayOrder({
          customerName: `Histórico ${index}`,
          customerPhone: `11 5000 ${String(index).padStart(4, "0")}`,
          deliveryAddress: `Calle histórica ${index}`,
        }),
      );
      const populated = repository.addOrderItem({
        orderId: draft.id,
        productId: "starter-muzza-grande",
      });
      repository.confirmOrder({ orderId: draft.id });
      repository.payOrder({
        orderId: draft.id,
        payments: [
          { methodCode: "TRANSFER", amountMinor: populated.totalMinor },
        ],
      });
      repository.updateOrderStatus(draft.id, "DELIVERED");
    }

    const orders = repository.bootstrap().orders;
    assert.equal(orders.length, 207);
    assert.equal(new Set(orders.map((order) => order.id)).size, orders.length);
    assert.ok(orders.some((order) => order.id === oldTableOrder.id));
    assert.ok(orders.some((order) => order.id === oldDelivery.id));
    assert.equal(
      orders.filter((order) => order.operationalStatus === "DELIVERED").length,
      205,
    );
  });
});

test("bootstrap reinicia pedidos al cerrar y abrir un nuevo turno", () => {
  withRepository((repository) => {
    const firstSession = repository.openCashSession({ openingAmountMinor: 0 });
    const first = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: first.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: first.id });
    repository.payOrder({
      orderId: first.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    repository.updateOrderStatus(first.id, "DELIVERED");
    repository.closeCashSession({
      countedAmountMinor:
        repository.bootstrap().cashSession!.expectedAmountMinor,
    });

    assert.deepEqual(repository.bootstrap().orders, []);
    repository.openCashSession({ openingAmountMinor: 0 });
    assert.deepEqual(repository.bootstrap().orders, []);

    const second = repository.createOrder(
      takeawayOrder({ customerName: "Turno nuevo" }),
    );
    assert.deepEqual(
      repository.bootstrap().orders.map((order) => order.id),
      [second.id],
    );
    assert.equal(repository.getOrder(first.id).id, first.id);
    assert.deepEqual(
      repository
        .getCashSessionReport({ cashSessionId: firstSession.id })
        .orders.map((order) => order.id),
      [first.id],
    );
  });
});

test("auditoría guarda sólo acciones sensibles y eliminaciones", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(78);
    repository.createCustomer({
      name: "Cliente sin evento sensible",
      phone: "11 5555-7878",
    });
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: "user-admin",
    });
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.updateOrderItemNotes({
      orderId: order.id,
      itemId: populated.items[0]!.id,
      notes: "Sin cebolla",
    });
    repository.removeOrderItem(order.id, populated.items[0]!.id);

    const actions = (
      repository.db
        .prepare("SELECT action FROM audit_log ORDER BY timestamp")
        .all() as Array<{ action: string }>
    ).map((entry) => entry.action);
    assert.deepEqual(actions, ["CASH_OPENED", "ORDER_ITEM_REMOVED"]);
    assert.equal(repository.getAuditLog({ action: "TABLE_CREATED" }).length, 0);
    assert.equal(
      repository.getAuditLog({ action: "CUSTOMER_CREATED" }).length,
      0,
    );
  });
});

test("la configuración local fuerza una sola caja", () => {
  withRepository((repository) => {
    const settings = repository.bootstrap().settings;
    assert.throws(
      () =>
        repository.saveSettings({
          ...settings,
          maxConcurrentCashSessions: 2,
        }),
      /una sola caja/i,
    );
    repository.db
      .prepare("UPDATE settings SET value_json = ? WHERE key = 'app'")
      .run(JSON.stringify({ ...settings, maxConcurrentCashSessions: 8 }));
    assert.equal(repository.bootstrap().settings.maxConcurrentCashSessions, 1);
    repository.openCashSession({ openingAmountMinor: 0 });
    assert.throws(
      () => repository.openCashSession({ openingAmountMinor: 0 }),
      /una sola caja/i,
    );
  });
});

test("la persistencia rechaza importes de caja inválidos aun sin la capa de aplicación", () => {
  withRepository((repository) => {
    assert.throws(
      () =>
        repository.openCashSession({
          openingAmountMinor: Number.MAX_SAFE_INTEGER + 1,
        }),
      /entero en centavos/i,
    );
    assert.throws(
      () => repository.openCashSession({ openingAmountMinor: -1 }),
      /no puede ser negativo/i,
    );

    repository.openCashSession({ openingAmountMinor: 10_000 });
    assert.throws(
      () =>
        repository.registerCashMovement({
          type: "INCOME",
          amountMinor: 0,
          reason: "Sin efecto",
        }),
      /distinto de cero/i,
    );
    assert.throws(
      () =>
        repository.registerCashMovement({
          authorizerPin: "2468",
          type: "ADJUSTMENT",
          amountMinor: -10_001,
          reason: "Ajuste excesivo",
        }),
      /efectivo suficiente/i,
    );
    assert.throws(
      () =>
        repository.registerCashMovement({
          authorizerPin: "2468",
          type: "EXPENSE",
          amountMinor: 100,
          reason: "   ",
        }),
      /requiere un motivo/i,
    );
    assert.throws(
      () => repository.closeCashSession({ countedAmountMinor: -1 }),
      /no puede ser negativo/i,
    );
    assert.throws(
      () =>
        repository.closeCashSession({
          countedAmountMinor: 10_000,
          closingFloatAmountMinor: 10_001,
        }),
      /no puede superar/i,
    );
  });
});

test("cierre bloquea borradores y pedidos activos aunque el ajuste permita cerrar", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    repository.createOrder(takeawayOrder());
    repository.saveSettings({ ...repository.bootstrap().settings, allowCloseWithPendingOrders: true });
    assert.throws(
      () => repository.closeCashSession({ countedAmountMinor: 0 }),
      /pedido\(s\) pendiente/,
    );
    assert.throws(() => repository.closeCashSession({ countedAmountMinor: 0, force: true, reason: "Ignorar pedidos", authorizerPin: "2468" }), /pedido|pendiente/i);
  });
});

test("un pedido pagado pero no finalizado también bloquea el cierre", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    const filled = repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({ orderId: order.id, payments: [{ methodCode: "CASH", amountMinor: filled.totalMinor }] });
    assert.equal(repository.getOrder(order.id).paymentStatus, "PAID");
    assert.throws(() => repository.closeCashSession({ countedAmountMinor: filled.totalMinor, force: true, reason: "Ignorar pedido pagado", authorizerPin: "2468" }), /pedido|pendiente/i);
    repository.updateOrderStatus(order.id, "DELIVERED");
    assert.equal(repository.closeCashSession({ countedAmountMinor: filled.totalMinor }).status, "CLOSED");
  });
});

test("cierre no permite forzar pedidos activos, aun con PIN válido", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const pendingOrder = repository.createOrder(takeawayOrder());
    assert.throws(
      () =>
        repository.closeCashSession({
          countedAmountMinor: 0,
          force: true,
          reason: "Fin de turno",
          authorizerPin: "0000",
        }),
      /pedido|pendiente/i,
    );
    assert.throws(() => repository.closeCashSession({
      countedAmountMinor: 0, force: true, reason: "Fin de turno", authorizerPin: "2468",
    }), /pedido|pendiente/i);
    assert.equal(repository.getAuditLog({ action: "CASH_FORCE_CLOSED" }).length, 0);
    assert.throws(() => repository.closeCashSession({ countedAmountMinor: 0, force: true, reason: "Forzado", authorizerPin: "2468" }), /pedido|pendiente/i);
    assert.equal(repository.getOrder(pendingOrder.id).operationalStatus, pendingOrder.operationalStatus);
  });
});

test("cierre normal bloquea rendiciones de delivery y el forzado las audita", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const ledger = createPendingDeliveryLedger(repository, "A");
    assert.throws(
      () => repository.closeCashSession({ countedAmountMinor: 0 }),
      /rendici[oó]n\(es\).*pendiente/i,
    );
    const closed = repository.closeCashSession({
      countedAmountMinor: 0,
      force: true,
      reason: "Rendición diferida al siguiente turno",
      authorizerPin: "2468",
    });
    assert.equal(closed.status, "CLOSED");
    const audit = repository.getAuditLog({ action: "CASH_FORCE_CLOSED" })[0];
    assert.equal(audit?.reason, "Rendición diferida al siguiente turno");
    const details = (
      JSON.parse(audit?.afterJson ?? "{}") as {
        pendingDeliveryDetails: Array<{
          id: string;
          orderId: string;
          driverUserId: string;
          outstandingMinor: number;
        }>;
      }
    ).pendingDeliveryDetails;
    assert.deepEqual(details, [
      {
        id: ledger.id,
        orderId: ledger.orderId,
        orderNumber: ledger.orderNumber,
        driverUserId: ledger.driverUserId,
        driverName: ledger.driverName,
        direction: ledger.direction,
        outstandingMinor: ledger.amountDueMinor - ledger.settledAmountMinor,
      },
    ]);
  });
});

test("cierre controla y audita sólo rendiciones del turno actual sin liquidar las históricas", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const historical = createPendingDeliveryLedger(repository, "A");
    repository.closeCashSession({
      countedAmountMinor: 0, force: true,
      reason: "Pendiente histórico", authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const current = createPendingDeliveryLedger(repository, "B");
    assert.throws(
      () => repository.closeCashSession({ countedAmountMinor: 0 }),
      /1 rendición\(es\).*del turno actual/,
    );
    const closed = repository.closeCashSession({
      countedAmountMinor: 0, force: true,
      reason: "Pendiente del turno B", authorizerPin: "2468",
    });
    const audit = repository.getAuditLog({ action: "CASH_FORCE_CLOSED" })
      .find((entry) => entry.entityId === closed.id)!;
    const details = JSON.parse(audit.afterJson!);
    assert.equal(details.pendingDeliverySettlements, 1);
    assert.deepEqual(details.pendingDeliveryDetails.map((row: { id: string }) => row.id), [current.id]);
    repository.openCashSession({ openingAmountMinor: 0 });
    assert.equal(repository.closeCashSession({ countedAmountMinor: 0 }).status, "CLOSED");
    const ledger = repository.bootstrap().deliveryLedger;
    assert.equal(ledger.find((row) => row.id === historical.id)?.status, "PENDING");
    assert.equal(ledger.find((row) => row.id === current.id)?.status, "PENDING");
  });
});

test("cierre persiste cambio final y efectivo retirado sin confundirlo con el arqueo", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    repository.registerCashMovement({
      type: "INCOME",
      amountMinor: 10_000_000,
      reason: "Ingreso documentado",
    });
    const closed = repository.closeCashSession({
      countedAmountMinor: 15_000_000,
      closingFloatAmountMinor: 3_000_000,
    });
    assert.equal(closed.differenceMinor, 0);
    assert.equal(closed.closingFloatAmountMinor, 3_000_000);
    assert.equal(closed.cashRemovedAmountMinor, 12_000_000);
    assert.equal(closed.floatDifferenceMinor, -2_000_000);
    assert.equal(closed.cashIncomeMinor, 10_000_000);
  });
});

test("cierre con diferencia exige motivo auditable", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    assert.throws(
      () =>
        repository.closeCashSession({
          countedAmountMinor: 4_900_000,
          closingFloatAmountMinor: 4_000_000,
        }),
      /Explicá la diferencia/,
    );
  });
});

test("modificador de media pizza cobra la mitad y recalcula", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const modifier = repository.createModifier({
      groupName: "Extras",
      name: "Extra queso",
      priceMinor: 200_000,
    });
    const order = repository.createOrder(takeawayOrder());
    const withItem = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    const changed = repository.addOrderItemModifier({
      orderId: order.id,
      itemId: withItem.items[0]!.id,
      modifierId: modifier.id,
      scope: "FIRST_HALF",
    });
    assert.equal(
      changed.items[0]?.modifiers[0]?.unitPriceMinorSnapshot,
      100_000,
    );
    assert.equal(changed.totalMinor, 1_600_000);
  });
});

test("descuento autorizado se audita y no altera snapshots", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    const withItem = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    const discounted = repository.applyOrderDiscount({
      orderId: order.id,
      mode: "PERCENTAGE",
      value: 10,
      reason: "Promoción",
      authorizerPin: "2468",
    });
    assert.equal(discounted.discountMinor, 150_000);
    assert.equal(
      discounted.items[0]?.unitPriceMinorSnapshot,
      withItem.items[0]?.unitPriceMinorSnapshot,
    );
  });
});

test("seña requiere pin autorizado, se resta del monto a cobrar y se audita con authorizerUserId", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });

    // Rechaza PIN incorrecto
    assert.throws(
      () =>
        repository.applyOrderDeposit({
          orderId: order.id,
          depositMinor: 500_000,
          notes: "Intento no autorizado",
          authorizerPin: "0000",
        }),
      /PIN incorrecto o usuario sin permiso/,
    );

    const withDeposit = repository.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 500_000,
      notes: "Seña reserva cumpleaños",
      authorizerPin: "2468",
    });
    assert.equal(withDeposit.depositMinor, 500_000);
    assert.equal(withDeposit.depositNotes, "Seña reserva cumpleaños");
    assert.equal(withDeposit.subtotalMinor, 1_500_000);
    assert.equal(withDeposit.totalMinor, 1_000_000);

    const withSecondItem = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    assert.equal(withSecondItem.subtotalMinor, 3_000_000);
    assert.equal(withSecondItem.depositMinor, 500_000);
    assert.equal(withSecondItem.totalMinor, 2_500_000);

    const withDiscount = repository.applyOrderDiscount({
      orderId: order.id,
      mode: "FIXED",
      value: 200_000,
      reason: "Descuento especial",
      authorizerPin: "2468",
    });
    assert.equal(withDiscount.discountMinor, 200_000);
    assert.equal(withDiscount.depositMinor, 500_000);
    assert.equal(withDiscount.totalMinor, 2_300_000);

    const cleared = repository.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 0,
      authorizerPin: "2468",
    });
    assert.equal(cleared.depositMinor, 0);
    assert.equal(cleared.depositNotes, null);
    assert.equal(cleared.totalMinor, 2_800_000);

    const finalOrder = repository.applyOrderDeposit({
      orderId: order.id,
      depositMinor: 800_000,
      notes: "Transferencia bancaria",
      authorizerPin: "2468",
    });
    assert.equal(finalOrder.totalMinor, 2_000_000);
    repository.confirmOrder({ orderId: order.id });
    const paid = repository.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: 2_000_000 }],
    });
    assert.equal(paid.paidMinor, 2_000_000);
    assert.equal(paid.paymentStatus, "PAID");

    const audit = repository
      .getAuditLog({
        action: "ORDER_DEPOSIT_APPLIED",
      })
      .filter((entry) => entry.entityId === order.id);
    assert.ok(audit.length >= 3);
    assert.ok(audit[0]?.authorizerName);
  });
});

test("stock opcional se reserva al confirmar y se restaura al cancelar", () => {
  withRepository((repository) => {
    const settings = repository.bootstrap().settings;
    repository.saveSettings({ ...settings, stockEnabled: true });
    repository.adjustStock({
      productId: "starter-muzza-grande",
      newStockMinor: 2_000,
      reason: "Inventario inicial",
      authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    const withItem = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    assert.equal(
      repository
        .bootstrap()
        .products.find((product) => product.id === "starter-muzza-grande")
        ?.stockMinor,
      2_000,
    );
    repository.confirmOrder({ orderId: order.id });
    assert.equal(
      repository
        .bootstrap()
        .products.find((product) => product.id === "starter-muzza-grande")
        ?.stockMinor,
      1_000,
    );
    repository.cancelOrder({
      orderId: order.id,
      reason: "Prueba de restitución",
      authorizerPin: "2468",
    });
    assert.equal(
      repository
        .bootstrap()
        .products.find((product) => product.id === "starter-muzza-grande")
        ?.stockMinor,
      2_000,
    );
  });
});

test("delivery efectivo genera rendición y permite liquidarla", () => {
  withRepository((repository) => {
    const settings = repository.bootstrap().settings;
    repository.saveSettings({ ...settings, deliverySettlementEnabled: true });
    const driver = repository.createUser({
      fullName: "Juan Repartidor",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder({
      type: "DELIVERY",
      deliveryAddress: "Belgrano 100",
      customerName: "Cliente de prueba",
      customerPhone: "11 4000-1000",
      deliveryFeeMinor: 300_000,
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-napo-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({
      orderId: order.id,
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const ledger = repository.bootstrap().deliveryLedger[0]!;
    assert.equal(ledger.direction, "DRIVER_OWES_BUSINESS");
    assert.equal(ledger.amountDueMinor, populated.totalMinor - 300_000);
    const [settled] = repository.settleDelivery({
      ledgerIds: [ledger.id],
      reason: "Rendición de turno",
      authorizerPin: "2468",
    });
    assert.equal(settled?.status, "SETTLED");
    assert.throws(
      () =>
        repository.settleDelivery({
          ledgerIds: [ledger.id],
          reason: "Duplicado",
          authorizerPin: "2468",
        }),
      /pendiente/i,
    );
  });
});

test("actividad del repartidor cuenta entregas aunque no exista rendición", () => {
  withRepository((repository) => {
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: false,
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({
      type: "DELIVERY",
      deliveryAddress: "Calle actividad 123",
      customerName: "Cliente actividad",
      customerPhone: "11 4000-1234",
      deliveryFeeMinor: 275_000,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const driver = repository.createUser({
      fullName: "Repartidor posterior",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    repository.assignDeliveryDriver({
      orderId: draft.id,
      driverUserId: driver.id,
    });
    repository.completeOrder({
      orderId: draft.id,
      finalStatus: "DELIVERED",
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });

    const bootstrap = repository.bootstrap();
    assert.equal(bootstrap.deliveryLedger.length, 0);
    const activity = bootstrap.driverDeliveryActivity.find(
      (row) => row.driverUserId === driver.id,
    );
    assert.ok(activity);
    assert.equal(activity.deliveryCount, 1);
    assert.equal(activity.earningsMinor, 275_000);
    assert.equal(typeof activity.lastDeliveryAt, "string");
  });
});

test("rendición rechaza duplicados, caja cerrada y mezcla de repartidores sin cambios parciales", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const first = createPendingDeliveryLedger(repository, "A");
    const second = createPendingDeliveryLedger(repository, "B");
    assert.throws(
      () =>
        repository.settleDelivery({
          ledgerIds: [first.id, first.id],
          reason: "Duplicado humano",
          authorizerPin: "2468",
        }),
      /repetidas/i,
    );
    const settled = repository.settleDelivery({
      ledgerIds: [first.id, second.id],
      reason: "Liquidación conjunta",
      authorizerPin: "2468",
    });
    assert.equal(settled.length, 2);
    assert.deepEqual(
      repository
        .bootstrap()
        .deliveryLedger.filter((ledger) =>
          [first.id, second.id].includes(ledger.id),
        )
        .map((ledger) => ledger.status),
      ["SETTLED", "SETTLED"],
    );
    repository.closeCashSession({
      countedAmountMinor: 0,
      force: true,
      reason: "Prueba de caja cerrada",
      authorizerPin: "2468",
    });
    assert.throws(
      () =>
        repository.settleDelivery({
          ledgerIds: [first.id],
          reason: "Sin caja",
          authorizerPin: "2468",
        }),
      /Abrí una caja|caja abierta/i,
    );
  });
});

test("búsqueda textual de clientes no se degrada a teléfono vacío", () => {
  withRepository((repository) => {
    for (let index = 0; index < 55; index += 1) {
      repository.createCustomer({
        name: `Cliente alfabético ${String(index).padStart(2, "0")}`,
        phone: `11 5000-${String(index).padStart(4, "0")}`,
      });
    }
    const target = repository.createCustomer({
      name: "Zulu coincidencia textual",
      phone: "11 9999-9999",
    });
    assert.deepEqual(
      repository.searchCustomers("Zulu").map((customer) => customer.id),
      [target.id],
    );
    assert.ok(repository.searchCustomers("").length >= 56);
  });
});

test("CSV de ventas admite filtros por día comercial y explicita moneda", () => {
  withRepository((repository) => {
    const cash = repository.openCashSession({ openingAmountMinor: 0 });
    let order = repository.createOrder(takeawayOrder({ customerName: "=1+1" }));
    order = repository.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    repository.confirmOrder({ orderId: order.id });
    const csv = repository.exportSalesCsv({ dateFrom: cash.businessDate, dateTo: cash.businessDate });
    assert.equal(csv.split("\r\n").length, 2);
    assert.match(csv, /subtotal_ars,descuento_ars,envio_ars,total_ars,pagado_ars/);
    assert.match(csv, /"'=1\+1"/);
    assert.match(csv, /"\d+\.\d{2}"/);
    const outside = repository.exportSalesCsv({ dateFrom: "2099-01-01", dateTo: "2099-01-31" });
    assert.equal(outside.split("\r\n").length, 1);
  });
});

test("auditoría busca literal antes de paginar y ordena empates por id", () => {
  withRepository((repository) => {
    const insert = repository.db.prepare(`INSERT INTO audit_log
      (id, timestamp, business_date, entity_type, entity_id, action, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    for (const [id, reason] of [["audit-a", "ticket %_valor Ácido"], ["audit-b", "ticket axvalor"], ["audit-c", "otra razón"]]) {
      insert.run(id, "2026-06-01T12:00:00.000Z", "2026-06-01", "ORDER", id, "ORDER_CANCELLED", reason);
    }
    assert.deepEqual(repository.getAuditLog({ search: "%_", limit: 10 }).map((entry) => entry.id), ["audit-a"]);
    assert.deepEqual(repository.getAuditLog({ search: "ácido", limit: 10 }).map((entry) => entry.id), ["audit-a"]);
    assert.deepEqual(repository.getAuditLog({ search: "ticket", limit: 1 }).map((entry) => entry.id), ["audit-b"]);
    assert.deepEqual(repository.getAuditLog({ search: "ticket", limit: 1, offset: 1 }).map((entry) => entry.id), ["audit-a"]);
  });
});

test("pagina clientes en SQLite con total real y orden estable", () => {
  withRepository((repository) => {
    for (let index = 0; index < 53; index += 1) {
      repository.createCustomer({
        name: `Escala paginada ${String(index).padStart(2, "0")}`,
        phone: `26 2500-${String(index).padStart(4, "0")}`,
      });
    }

    const first = repository.searchCustomersPage({
      query: "Escala paginada",
      page: 1,
      pageSize: 20,
    });
    const second = repository.searchCustomersPage({
      query: "Escala paginada",
      page: 2,
      pageSize: 20,
    });
    const last = repository.searchCustomersPage({
      query: "Escala paginada",
      page: 99,
      pageSize: 20,
    });

    assert.equal(first.total, 53);
    assert.equal(first.pageCount, 3);
    assert.equal(first.items.length, 20);
    assert.equal(second.items.length, 20);
    assert.equal(last.page, 3);
    assert.equal(last.items.length, 13);
    assert.equal(
      new Set([...first.items, ...second.items].map((item) => item.id)).size,
      40,
    );
    assert.equal(first.items[0]?.name, "Escala paginada 00");
    assert.equal(second.items[0]?.name, "Escala paginada 20");
  });
});

test("la fusión rechaza límites combinados antes de alterar fichas", () => {
  withRepository((repository) => {
    const source = repository.createCustomer({
      name: "Origen límite", phone: "26 2777-1000",
      tags: Array.from({ length: 7 }, (_, i) => `Origen${i}`),
      addresses: Array.from({ length: 11 }, (_, i) => ({ label: `Casa ${i}`, address: `Calle origen ${i}` })),
    });
    const target = repository.createCustomer({
      name: "Destino límite", phone: "26 2777-2000",
      tags: Array.from({ length: 6 }, (_, i) => `Destino${i}`),
      addresses: Array.from({ length: 10 }, (_, i) => ({ label: `Casa ${i}`, address: `Calle destino ${i}` })),
    });
    assert.throws(() => repository.mergeCustomers({
      sourceCustomerId: source.id, targetCustomerId: target.id,
      reason: "Prueba límite", authorizerPin: "2468",
    }), /hasta 12 etiquetas/);
    assert.equal(repository.searchCustomersPage({ query: "Origen límite", page: 1, pageSize: 10, status: "ACTIVE" }).items[0]?.active, true);
    const unchanged = repository.searchCustomersPage({ query: "Destino límite", page: 1, pageSize: 10, status: "ACTIVE" }).items[0]!;
    assert.equal(unchanged.addresses.length, 10);
    assert.equal(unchanged.tags.length, 6);
  });
});

test("fusión atómica rechaza límites de notas, preferencias y direcciones", () => {
  const scenarios = [
    { source: { notes: "s".repeat(600) }, target: { notes: "t".repeat(600) }, error: /notas del cliente/ },
    { source: { preferences: "s".repeat(600) }, target: { preferences: "t".repeat(600) }, error: /preferencias/ },
    { source: { addresses: Array.from({ length: 11 }, (_, i) => ({ label: `S${i}`, address: `Source ${i}` })) }, target: { addresses: Array.from({ length: 10 }, (_, i) => ({ label: `T${i}`, address: `Target ${i}` })) }, error: /hasta 20 direcciones/ },
  ];
  for (const [index, scenario] of scenarios.entries()) {
    withRepository((repository) => {
      const source = repository.createCustomer({ name: `Origen ${index}`, phone: `26 2778-100${index}`, ...scenario.source });
      const target = repository.createCustomer({ name: `Destino ${index}`, phone: `26 2778-200${index}`, ...scenario.target });
      assert.throws(() => repository.mergeCustomers({ sourceCustomerId: source.id, targetCustomerId: target.id, reason: "Validar atomicidad", authorizerPin: "2468" }), scenario.error);
      const active = repository.searchCustomersPage({ query: `Origen ${index}`, page: 1, pageSize: 2, status: "ACTIVE" });
      assert.equal(active.items[0]?.id, source.id);
      assert.equal(repository.searchCustomersPage({ query: `Destino ${index}`, page: 1, pageSize: 2, status: "ACTIVE" }).items[0]?.id, target.id);
    });
  }
});

test("el snapshot previo de fusión conserva tarifas de direcciones duplicadas", () => {
  withRepository((repository) => {
    const source = repository.createCustomer({
      name: "Origen duplicado", phone: "26 2779-1000",
      addresses: [
        { label: "Casa A", address: "Calle repetida 1", deliveryFeeMinor: 100 },
        { label: "Casa B", address: "CALLE REPETIDA 1", deliveryFeeMinor: 200 },
      ],
    });
    const target = repository.createCustomer({ name: "Destino duplicado", phone: "26 2779-2000" });
    repository.mergeCustomers({ sourceCustomerId: source.id, targetCustomerId: target.id, reason: "Revisión de snapshot", authorizerPin: "2468" });
    const audit = repository.getAuditLog({ action: "CUSTOMER_MERGED" })[0]!;
    const before = JSON.parse(audit.beforeJson!) as { addresses: Array<{ deliveryFeeMinor: number }> };
    assert.deepEqual(before.addresses.map(({ deliveryFeeMinor }) => deliveryFeeMinor), [100, 200]);
  });
});

test("perfil completo, archivo y fusión de clientes conservan historial y auditoría", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 100_000 });
    const source = repository.createCustomer({
      name: "Cliente duplicado origen",
      phone: "26 2555-1000",
      tags: ["Frecuente"],
      preferences: "Sin cebolla",
      preferredPaymentMethodCode: "CASH",
      addresses: [
        {
          label: "Casa",
          address: "Ruta 40 100",
          deliveryFeeMinor: 300_000,
        },
      ],
    });
    const target = repository.createCustomer({
      name: "Cliente receptor",
      phone: "26 2555-2000",
      tags: ["Empresa"],
      addresses: [
        {
          label: "Trabajo",
          address: "San Martín 200",
          deliveryFeeMinor: 250_000,
        },
      ],
    });
    let order = repository.createOrder({
      ...takeawayOrder({
        customerId: source.id,
        customerName: source.name,
        customerPhone: source.phone,
        deliveryAddress: "Ruta 40 100",
      }),
    });
    order = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
      quantity: 2,
    });
    repository.confirmOrder({ orderId: order.id });

    const sourceProfile = repository.getCustomerProfile({
      customerId: source.id,
      page: 1,
      pageSize: 10,
    });
    assert.equal(sourceProfile.metrics.orderCount, 1);
    assert.equal(sourceProfile.metrics.averageTicketMinor, order.totalMinor);
    assert.equal(sourceProfile.topProducts[0]?.quantity, 2);
    assert.equal(sourceProfile.topAddresses[0]?.address, "Ruta 40 100");

    const merged = repository.mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      reason: "Unificar fichas duplicadas",
      authorizerPin: "2468",
    });
    assert.deepEqual(new Set(merged.tags), new Set(["Empresa", "Frecuente"]));
    assert.equal(merged.addresses.length, 2);
    assert.equal(
      repository.getCustomerProfile({
        customerId: target.id,
        page: 1,
        pageSize: 10,
      }).history.total,
      1,
    );
    assert.equal(
      repository.searchCustomersPage({
        query: "duplicado origen",
        page: 1,
        pageSize: 10,
        status: "ACTIVE",
      }).total,
      0,
    );
    assert.equal(
      repository.searchCustomersPage({
        query: "duplicado origen",
        page: 1,
        pageSize: 10,
        status: "ARCHIVED",
      }).items[0]?.mergedIntoCustomerId,
      target.id,
    );
    assert.throws(
      () =>
        repository.setCustomerActive({
          customerId: source.id,
          active: true,
          reason: "Intento inválido",
          authorizerPin: "2468",
        }),
      /fusionada no se puede reactivar/i,
    );
    assert.throws(
      () =>
        repository.setCustomerActive({
          customerId: target.id,
          active: false,
          reason: "Archivar receptor",
          authorizerPin: "2468",
        }),
      /pedido #|pendiente/i,
    );
    repository.completeOrder({
      orderId: order.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "CASH", amountMinor: order.totalMinor }],
    });
    assert.equal(
      repository.setCustomerActive({
        customerId: target.id,
        active: false,
        reason: "Cliente sin actividad vigente",
        authorizerPin: "2468",
      }).active,
      false,
    );
    assert.equal(
      repository.getAuditLog({ action: "CUSTOMER_MERGED" })[0]?.permissionUsed,
      "customers.manage",
    );
  });
});

test("delivery por transferencia registra que el negocio debe el fee al repartidor", () => {
  withRepository((repository) => {
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
    });
    const driver = repository.createUser({
      fullName: "Ana Repartidora",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder({
      type: "DELIVERY",
      deliveryAddress: "San Martín 200",
      customerName: "Cliente transferencia",
      customerPhone: "11 4000-2000",
      deliveryFeeMinor: 250_000,
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({
      orderId: order.id,
      payments: [
        {
          methodCode: "TRANSFER",
          amountMinor: populated.totalMinor,
          reference: "TX-1",
        },
      ],
    });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const ledger = repository.bootstrap().deliveryLedger[0]!;
    assert.equal(ledger.direction, "BUSINESS_OWES_DRIVER");
    assert.equal(ledger.amountDueMinor, 250_000);
    assert.throws(
      () =>
        repository.cancelOrder({
          orderId: order.id,
          reason: "Intento inválido",
          authorizerPin: "2468",
        }),
      /pagos|devolución|finalizado/i,
    );
  });
});

test("delivery exige repartidor activo para crearlo o entregarlo", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    assert.throws(
      () =>
        repository.createOrder({
          ...takeawayOrder({ type: "DELIVERY" }),
          driverUserId: "user-admin",
        }),
      /rol de repartidor/i,
    );
    const draft = repository.createOrder({
      ...takeawayOrder({ type: "DELIVERY" }),
      deliveryFeeMinor: 0,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: populated.totalMinor }],
    });
    assert.throws(
      () => repository.updateOrderStatus(draft.id, "DELIVERED"),
      /repartidor/i,
    );
  });
});

test("no desactiva un repartidor con envíos activos hasta reasignarlos", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const firstDriver = repository.createDriver({
      fullName: "Repartidor a reemplazar",
      authorizerPin: "2468",
    });
    const replacement = repository.createDriver({
      fullName: "Repartidor reemplazo",
      authorizerPin: "2468",
    });
    const order = repository.createOrder({
      ...takeawayOrder({ type: "DELIVERY" }),
      driverUserId: firstDriver.id,
      deliveryFeeMinor: 200_000,
    });
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });

    assert.throws(
      () =>
        repository.updateUser({
          userId: firstDriver.id,
          roleCode: "DELIVERY_DRIVER",
          active: false,
          reason: "Fin de relación laboral",
          authorizerPin: "2468",
        }),
      new RegExp(`#${order.number}.*Reasignalos`, "i"),
    );

    repository.assignDeliveryDriver({
      orderId: order.id,
      driverUserId: replacement.id,
    });
    const deactivated = repository.updateUser({
      userId: firstDriver.id,
      roleCode: "DELIVERY_DRIVER",
      active: false,
      reason: "Pedido reasignado",
      authorizerPin: "2468",
    });
    assert.equal(deactivated.active, false);
  });
});

test("permite desactivar un repartidor si el pedido pendiente pertenece a una caja cerrada", () => {
  withRepository((repository) => {
    const legacyCash = repository.openCashSession({ openingAmountMinor: 0 });
    const driver = repository.createDriver({
      fullName: "Repartidor con pedido histórico",
      authorizerPin: "2468",
    });
    const order = repository.createOrder({
      ...takeawayOrder({ type: "DELIVERY" }),
      driverUserId: driver.id,
      deliveryFeeMinor: 200_000,
    });
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    // Reproduce a legacy closed shift with an active order without using the
    // current close API, which now rejects this state.
    repository.db.prepare("UPDATE cash_sessions SET status='CLOSED', closed_at=datetime('now'), expected_amount_minor=0, counted_amount_minor=0 WHERE id=?").run(legacyCash.id);

    const deactivated = repository.updateUser({
      userId: driver.id,
      roleCode: "DELIVERY_DRIVER",
      active: false,
      reason: "El pedido pertenece a un turno cerrado",
      authorizerPin: "2468",
    });

    assert.equal(deactivated.active, false);
  });
});

test("un borrador asignado no se considera un envío activo", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const driver = repository.createDriver({
      fullName: "Repartidor con borrador",
      authorizerPin: "2468",
    });
    repository.createOrder({
      ...takeawayOrder({ type: "DELIVERY" }),
      driverUserId: driver.id,
    });

    const deactivated = repository.updateUser({
      userId: driver.id,
      roleCode: "DELIVERY_DRIVER",
      active: false,
      reason: "Sólo conserva un borrador",
      authorizerPin: "2468",
    });

    assert.equal(deactivated.active, false);
  });
});

test("delivery sin saldo de rendición no crea un pendiente artificial", () => {
  withRepository((repository) => {
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
    });
    const driver = repository.createDriver({
      fullName: "Repartidor sin fee",
      authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({
      ...takeawayOrder({ type: "DELIVERY" }),
      driverUserId: driver.id,
      deliveryFeeMinor: 0,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: populated.totalMinor }],
    });
    repository.updateOrderStatus(draft.id, "DELIVERED");
    assert.equal(repository.bootstrap().deliveryLedger.length, 0);
    assert.equal(
      repository.closeCashSession({ countedAmountMinor: 0 }).status,
      "CLOSED",
    );
  });
});

test("rendición que paga al repartidor no puede dejar efectivo negativo", () => {
  withRepository((repository) => {
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
    });
    const driver = repository.createDriver({
      fullName: "Repartidor a pagar",
      authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({
      ...takeawayOrder({ type: "DELIVERY" }),
      driverUserId: driver.id,
      deliveryFeeMinor: 250_000,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: populated.totalMinor }],
    });
    repository.updateOrderStatus(draft.id, "DELIVERED");
    const ledger = repository.bootstrap().deliveryLedger[0]!;
    assert.throws(
      () =>
        repository.settleDelivery({
          ledgerIds: [ledger.id],
          reason: "Pago sin fondos",
          authorizerPin: "2468",
        }),
      /efectivo suficiente/i,
    );
    assert.equal(repository.bootstrap().deliveryLedger[0]?.status, "PENDING");
    assert.equal(repository.bootstrap().cashSession?.expectedAmountMinor, 0);
  });
});

test("envío confirmado permite asignar y corregir repartidor antes de salir", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const driver = repository.createUser({
      fullName: "Repartidora asignada",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const order = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente asignación",
      customerPhone: "11 4444-8888",
      deliveryAddress: "Calle Reparto 123",
    });
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-napo-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    assert.throws(
      () => repository.updateOrderStatus(order.id, "OUT_FOR_DELIVERY"),
      /Asigná un repartidor/i,
    );
    const assigned = repository.assignDeliveryDriver({
      orderId: order.id,
      driverUserId: driver.id,
    });
    assert.equal(assigned.driverUserId, driver.id);
    const dispatched = repository.updateOrderStatus(
      order.id,
      "OUT_FOR_DELIVERY",
    );
    assert.equal(dispatched.operationalStatus, "OUT_FOR_DELIVERY");
    assert.throws(
      () =>
        repository.assignDeliveryDriver({
          orderId: order.id,
          driverUserId: null,
        }),
      /debe conservar/i,
    );
    assert.equal(
      repository.getAuditLog({ action: "DELIVERY_DRIVER_ASSIGNED" }).length,
      0,
    );
  });
});

test("pedido programado conserva fecha y marca operativa", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const promisedAt = "2026-09-01T22:30:00.000Z";
    const order = repository.createOrder({
      type: "TAKEAWAY",
      promisedAt,
      scheduled: true,
    });
    const persisted = repository
      .bootstrap()
      .orders.find((candidate) => candidate.id === order.id);
    assert.equal(persisted?.promisedAt, promisedAt);
    assert.equal(persisted?.scheduled, true);
  });
});

test("mesa conserva el mozo elegido explícitamente", () => {
  withRepository((repository) => {
    const waiter = repository.createUser({
      fullName: "Moza Turno Noche",
      roleCode: "WAITER",
      pin: "4680",
      authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: "table-1",
      waiterUserId: waiter.id,
    });
    assert.equal(order.waiterUserId, waiter.id);
    assert.equal(order.waiterName, "Moza Turno Noche");
    assert.equal(
      repository.bootstrap().tables.find((table) => table.id === "table-1")
        ?.waiterName,
      "Moza Turno Noche",
    );
  });
});

test("carga rápida crea mesa idempotente, resuelve número de mozo y agrega cantidad", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 500_000 });
    const waiter = repository.createUser({
      fullName: "Mozo rápido",
      roleCode: "WAITER",
      pin: "1357",
      authorizerPin: "2468",
    });
    assert.ok(waiter.staffNumber > 1);
    const createdTable = repository.ensureTable(37);
    const sameTable = repository.ensureTable(37);
    assert.equal(createdTable.id, sameTable.id);
    assert.equal(createdTable.number, 37);
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: createdTable.id,
      waiterUserId: waiter.id,
    });
    assert.throws(() => repository.createOrder({ type: "DINE_IN", tableId: createdTable.id, waiterUserId: waiter.id }), /mesa ya tiene un pedido abierto/);
    const projected = repository.getOrderPrintState({ orderId: order.id, includeConfirmation: true });
    const bootstrap = repository.bootstrap();
    assert.deepEqual(projected.confirmation?.dashboard, bootstrap.dashboard);
    assert.equal(projected.confirmation?.table?.currentOrderId, order.id);
    assert.equal(bootstrap.orders.find((item) => item.id === order.id)?.id, order.id);
    const updated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
      quantity: 3,
    });
    assert.equal(updated.waiterUserId, waiter.id);
    assert.equal(updated.items[0]?.quantity, 3);
    assert.equal(repository.getAuditLog({ action: "TABLE_CREATED" }).length, 0);
  });
});

test("migración asigna número de personal a usuarios existentes", () => {
  const path = join(tmpdir(), `gastronomy-legacy-${randomUUID()}.sqlite`);
  const legacy = new Database(path);
  try {
    legacy.exec(
      `CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)`,
    );
    for (const migration of migrations.filter(
      (candidate) => candidate.version <= 3,
    )) {
      legacy.exec(migration.sql);
      legacy
        .prepare(
          "INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)",
        )
        .run(migration.version, migration.name, new Date().toISOString());
    }
    legacy
      .prepare(
        "INSERT INTO roles(id, code, name) VALUES ('role-admin', 'ADMIN', 'Administrador')",
      )
      .run();
    legacy
      .prepare(
        `INSERT INTO users(id, full_name, role_id, pin_hash, must_change_pin, active, created_at, updated_at)
      VALUES ('user-admin', 'Administrador legado', 'role-admin', 'legacy', 0, 1, ?, ?)`,
      )
      .run(new Date().toISOString(), new Date().toISOString());
  } finally {
    legacy.close();
  }
  const repository = new SqliteGastronomyRepository(path, {
    seedStarterCatalog: true,
  });
  try {
    assert.equal(repository.bootstrap().currentUser.staffNumber, 1);
    assert.equal(repository.bootstrap().users[0]?.staffNumber, 1);
  } finally {
    repository.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
});

test("migración elimina eventos de auditoría no sensibles", () => {
  const path = join(tmpdir(), `gastronomy-audit-${randomUUID()}.sqlite`);
  const first = new SqliteGastronomyRepository(path, {
    seedStarterCatalog: true,
  });
  try {
    const insert = first.db.prepare(
      `INSERT INTO audit_log(id, timestamp, entity_type, entity_id, action)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const timestamp = new Date().toISOString();
    insert.run(
      "audit-sensitive",
      timestamp,
      "ORDER",
      "order-1",
      "ORDER_ITEM_REMOVED",
    );
    insert.run(
      "audit-common",
      timestamp,
      "RESTAURANT_TABLE",
      "table-1",
      "TABLE_CREATED",
    );
    first.db.prepare("DELETE FROM schema_migrations WHERE version = 16").run();
  } finally {
    first.close();
  }

  const migrated = new SqliteGastronomyRepository(path, {
    seedStarterCatalog: true,
  });
  try {
    const actions = (
      migrated.db.prepare("SELECT action FROM audit_log").all() as Array<{
        action: string;
      }>
    ).map((entry) => entry.action);
    assert.deepEqual(actions, ["ORDER_ITEM_REMOVED"]);
  } finally {
    migrated.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
});

test("migración conserva precios explícitos distintos de delivery y para retirar", () => {
  const path = join(tmpdir(), `gastronomy-prices-${randomUUID()}.sqlite`);
  const first = new SqliteGastronomyRepository(path, {
    seedStarterCatalog: true,
  });
  try {
    first.db
      .prepare(
        `UPDATE product_prices SET amount_minor = 1_990_000
         WHERE product_id = 'starter-muzza-grande' AND price_list_id = 'price-delivery'`,
      )
      .run();
    first.db.prepare("DELETE FROM schema_migrations WHERE version = 7").run();
  } finally {
    first.close();
  }
  const migrated = new SqliteGastronomyRepository(path, {
    seedStarterCatalog: true,
  });
  try {
    const product = migrated
      .bootstrap()
      .products.find((candidate) => candidate.id === "starter-muzza-grande");
    const takeaway = product?.prices.find(
      (price) => price.priceListCode === "TAKEAWAY",
    )?.amountMinor;
    const delivery = product?.prices.find(
      (price) => price.priceListCode === "DELIVERY",
    )?.amountMinor;
    assert.equal(takeaway, 1_500_000);
    assert.equal(delivery, 1_990_000);
  } finally {
    migrated.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
});

test("migración repara contadores de impresión desde resultados físicos", () => {
  const path = join(
    tmpdir(),
    `gastronomy-print-outcomes-${randomUUID()}.sqlite`,
  );
  const first = new SqliteGastronomyRepository(path, {
    seedStarterCatalog: true,
  });
  let orderId = "";
  let successfulPrintedAt = "";
  try {
    first.openCashSession({ openingAmountMinor: 0 });
    const order = first.createOrder(takeawayOrder());
    orderId = order.id;
    first.addOrderItem({
      orderId,
      productId: "starter-muzza-grande",
    });
    first.confirmOrder({ orderId: orderId });

    const successful = first.queuePrint(orderId, "KITCHEN_ORDER");
    first.markPrintJob(successful.jobId, "PRINTED");
    successfulPrintedAt = first.getOrder(orderId).printedAt ?? "";
    const failed = first.queuePrint(orderId, "CUSTOMER_BILL");
    first.markPrintJob(failed.jobId, "FAILED", "Impresora desconectada");

    first.db
      .prepare(
        "UPDATE orders SET print_count = 99, printed_at = '1999-01-01T00:00:00.000Z' WHERE id = ?",
      )
      .run(orderId);
    first.db.prepare("DELETE FROM schema_migrations WHERE version = 10").run();
    first.db.exec("ALTER TABLE orders DROP COLUMN print_attempt_count");
  } finally {
    first.close();
  }

  const migrated = new SqliteGastronomyRepository(path, {
    seedStarterCatalog: true,
  });
  try {
    const repaired = migrated.getOrder(orderId);
    assert.equal(repaired.printAttemptCount, 2);
    assert.equal(repaired.printCount, 1);
    assert.equal(repaired.printedAt, successfulPrintedAt);
  } finally {
    migrated.close();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
});

test("edición de producto actualiza listas y conserva historial en auditoría", () => {
  withRepository((repository) => {
    const updated = repository.updateProduct({
      productId: "starter-muzza-grande",
      categoryId: "category-1",
      name: "Muzzarella XL",
      code: "MUZ-XL",
      active: true,
      prices: [
        { priceListCode: "SALON", amountMinor: 1_710_000 },
        { priceListCode: "TAKEAWAY", amountMinor: 1_720_000 },
        { priceListCode: "DELIVERY", amountMinor: 1_730_000 },
      ],
      reason: "Actualización de carta",
      authorizerPin: "2468",
    });
    assert.equal(updated.name, "Muzzarella XL");
    assert.equal(
      updated.prices.find((price) => price.priceListCode === "DELIVERY")
        ?.amountMinor,
      1_730_000,
    );
    const audit = repository.getAuditLog({ action: "PRODUCT_UPDATED" })[0];
    assert.equal(audit?.reason, "Actualización de carta");
    assert.equal(audit?.authorizerName, "Administrador");
    assert.match(audit?.beforeJson ?? "", /Muzzarella grande/);
  });
});

test("reinicio conserva precios editados, auditoría y precio de pedidos nuevos", () => {
  const path = join(tmpdir(), `gastronomy-price-restart-${randomUUID()}.sqlite`);
  try {
    const first = configuredTestRepository(path, {
      adminPin: "2468",
      seedStarterCatalog: true,
    });
    try {
      first.updateProduct({
        productId: "starter-muzza-grande",
        categoryId: "category-1",
        name: "Chocotorta de prueba",
        active: true,
        prices: [
          { priceListCode: "SALON", amountMinor: 850_000 },
          { priceListCode: "TAKEAWAY", amountMinor: 850_000 },
          { priceListCode: "DELIVERY", amountMinor: 850_000 },
        ],
        reason: "Actualización de precio antes de cerrar",
        authorizerPin: "2468",
      });
    } finally {
      first.close();
    }
    // Verify both packaged startup and development startup with catalog seeding.
    for (const seedStarterCatalog of [false, true]) {
      const reopened = new SqliteGastronomyRepository(path, {
        seedStarterCatalog,
      });
      try {
        const product = reopened.bootstrap().products.find(
          (candidate) => candidate.id === "starter-muzza-grande",
        );
        assert.equal(product?.name, "Chocotorta de prueba");
        assert.equal(product?.prices.length, 3);
        assert.ok(product?.prices.every((price) => price.amountMinor === 850_000));
        const audit = reopened.getAuditLog({ action: "PRODUCT_UPDATED" });
        assert.equal(audit.length, 1);
        assert.equal(audit[0]?.reason, "Actualización de precio antes de cerrar");
        assert.equal(JSON.parse(audit[0]!.afterJson!).prices[0].amountMinor, 850_000);
        if (!reopened.bootstrap().cashSession)
          reopened.openCashSession({ openingAmountMinor: 0 });
        const order = reopened.createOrder(takeawayOrder());
        const updated = reopened.addOrderItem({
          orderId: order.id,
          productId: "starter-muzza-grande",
        });
        assert.equal(updated.items[0]?.unitPriceMinorSnapshot, 850_000);
      } finally {
        reopened.close();
      }
    }
  } finally {
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
});

test("reinicio conserva caja y pedido pendiente", () => {
  const path = join(tmpdir(), `gastronomy-restart-${randomUUID()}.sqlite`);
  let orderId = "";
  try {
    const first = configuredTestRepository(path, {
      adminPin: "2468",
      seedStarterCatalog: true,
    });
    try {
      first.openCashSession({ openingAmountMinor: 321_000 });
      const order = first.createOrder({ type: "TAKEAWAY" });
      orderId = order.id;
      first.addOrderItem({ orderId, productId: "starter-muzza-grande" });
    } finally {
      first.close();
    }
    const reopened = configuredTestRepository(path, { adminPin: "2468" });
    try {
      const state = reopened.bootstrap();
      assert.equal(state.cashSession?.openingAmountMinor, 321_000);
      assert.equal(
        state.orders.find((order) => order.id === orderId)?.operationalStatus,
        "PENDING",
      );
      assert.equal(
        state.orders.find((order) => order.id === orderId)?.lifecycleStatus,
        "DRAFT",
      );
      assert.equal(
        state.orders.find((order) => order.id === orderId)?.items.length,
        1,
      );
    } finally {
      reopened.close();
    }
  } finally {
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(`${path}${suffix}`, { force: true });
  }
});

test("alta y cambios de usuario requieren users.manage y quedan auditados", () => {
  withRepository((repository) => {
    assert.throws(
      () =>
        repository.createUser({
          fullName: "Mozo",
          roleCode: "WAITER",
          pin: "4567",
          authorizerPin: "0000",
        }),
      /PIN|permiso/i,
    );
    const user = repository.createUser({
      fullName: "Mozo",
      roleCode: "WAITER",
      pin: "4567",
      authorizerPin: "2468",
    });
    const updated = repository.updateUser({
      userId: user.id,
      roleCode: "CASHIER",
      active: true,
      reason: "Cambio de puesto",
      authorizerPin: "2468",
    });
    assert.equal(updated.roleCode, "CASHIER");
    const audit = repository.getAuditLog({ action: "USER_UPDATED" });
    assert.equal(audit[0]?.authorizerName, "Administrador");
    assert.equal(audit[0]?.reason, "Cambio de puesto");
  });
});

test("usuario usa el primer número libre y al eliminar conserva su historial archivado", () => {
  withRepository((repository) => {
    const third = repository.createUser({
      staffNumber: 3,
      fullName: "Mozo tres",
      roleCode: "WAITER",
      pin: "3456",
      authorizerPin: "2468",
    });
    const second = repository.createUser({
      fullName: "Mozo dos",
      roleCode: "WAITER",
      pin: "2345",
      authorizerPin: "2468",
    });
    assert.equal(third.staffNumber, 3);
    assert.equal(second.staffNumber, 2);
    assert.throws(
      () =>
        repository.createUser({
          staffNumber: 3,
          fullName: "Número repetido",
          roleCode: "WAITER",
          pin: "4567",
          authorizerPin: "2468",
        }),
      /número.*ocupado/i,
    );
    const updated = repository.updateUser({
      userId: second.id,
      staffNumber: 4,
      roleCode: "WAITER",
      active: true,
      reason: "Reordenar números",
      authorizerPin: "2468",
    });
    assert.equal(updated.staffNumber, 4);
    assert.throws(
      () =>
        repository.updateUser({
          userId: updated.id,
          staffNumber: 3,
          roleCode: "WAITER",
          active: true,
          reason: "Número duplicado",
          authorizerPin: "2468",
        }),
      /número.*ocupado/i,
    );
    assert.deepEqual(
      repository.deleteUser({
        userId: updated.id,
        reason: "Alta incorrecta",
        authorizerPin: "2468",
      }),
      { deleted: true },
    );
    assert.equal(
      repository.bootstrap().users.some((user) => user.id === updated.id),
      false,
    );
    repository.db
      .prepare(
        `INSERT INTO audit_log(id, timestamp, operator_user_id, entity_type, entity_id, action)
         VALUES (?, ?, ?, 'USER', ?, 'USED')`,
      )
      .run(randomUUID(), new Date().toISOString(), third.id, third.id);
    assert.deepEqual(
      repository.deleteUser({
        userId: third.id,
        reason: "Tiene historial",
        authorizerPin: "2468",
      }),
      { deleted: true },
    );
    assert.equal(
      repository.bootstrap().users.some((user) => user.id === third.id),
      false,
    );
    assert.deepEqual(
      repository.db
        .prepare("SELECT active, archived FROM users WHERE id = ?")
        .get(third.id),
      { active: 0, archived: 1 },
    );
    assert.throws(
      () =>
        repository.deleteUser({
          userId: "user-admin",
          reason: "No permitido",
          authorizerPin: "2468",
        }),
      /administrador.*no puede eliminarse/i,
    );
  });
});

test("alta de repartidor crea una identidad operativa sin PIN administrado", () => {
  withRepository((repository) => {
    assert.throws(
      () =>
        repository.createDriver({
          fullName: "Repartidor",
          authorizerPin: "0000",
        }),
      /PIN|permiso/i,
    );
    const driver = repository.createDriver({
      fullName: "Repartidor sin acceso",
      authorizerPin: "2468",
    });
    assert.equal(driver.roleCode, "DELIVERY_DRIVER");
    assert.equal(driver.active, true);
    const audit = repository.getAuditLog({ action: "DRIVER_CREATED" });
    assert.equal(audit[0]?.authorizerName, "Administrador");
    assert.equal(JSON.parse(audit[0]?.afterJson ?? "{}").loginEnabled, false);
  });
});

test("cliente conserva dirección principal y alternativas al editarse", () => {
  withRepository((repository) => {
    const created = repository.createCustomer({
      name: "Laura Cliente",
      phone: "11 5555-0101",
      notes: "Prefiere mensajes",
      addresses: [
        {
          label: "Principal",
          address: "Calle Uno 100",
          deliveryFeeMinor: 250_000,
        },
        {
          label: "Trabajo",
          address: "Avenida Dos 200",
          notes: "Piso 3",
          deliveryFeeMinor: 350_000,
        },
      ],
    });
    assert.equal(created.addresses[0]?.address, "Calle Uno 100");
    assert.equal(created.addresses[1]?.label, "Trabajo");
    assert.equal(created.addresses[1]?.deliveryFeeMinor, 350_000);
    assert.equal(created.notes, "Prefiere mensajes");
    assert.throws(
      () =>
        repository.createCustomer({
          name: "Laura Cliente",
          phone: "11-5555-0101",
        }),
      /duplicado exacto/i,
    );
    assert.doesNotThrow(() =>
      repository.createCustomer({
        name: "Familiar de Laura",
        phone: "11-5555-0101",
      }),
    );
    assert.ok(
      repository
        .searchCustomers("")
        .some((customer) => customer.id === created.id),
    );
    assert.equal(repository.searchCustomers("Piso 3")[0]?.id, created.id);
    assert.equal(repository.searchCustomers("Avenida Dos")[0]?.id, created.id);

    const updated = repository.updateCustomer({
      customerId: created.id,
      expectedUpdatedAt: created.updatedAt,
      name: "Laura Actualizada",
      phone: "11 5555-0202",
      notes: "Prefiere WhatsApp",
      addresses: [
        {
          id: created.addresses[1]!.id,
          label: "Principal",
          address: "Avenida Dos 200",
          notes: "Piso 3",
          deliveryFeeMinor: 375_000,
        },
        {
          id: created.addresses[0]!.id,
          label: "Casa",
          address: "Calle Uno 100",
          deliveryFeeMinor: 275_000,
        },
      ],
    });
    assert.equal(updated.name, "Laura Actualizada");
    assert.equal(updated.addresses[0]?.address, "Avenida Dos 200");
    assert.equal(updated.addresses[1]?.label, "Casa");
    assert.equal(updated.addresses[0]?.deliveryFeeMinor, 375_000);
    assert.equal(updated.addresses[0]?.id, created.addresses[1]?.id);
    assert.equal(updated.addresses[1]?.id, created.addresses[0]?.id);
    assert.throws(
      () =>
        repository.updateCustomer({
          customerId: created.id,
          expectedUpdatedAt: created.updatedAt,
          name: "Edición obsoleta",
          phone: created.phone,
          addresses: updated.addresses,
        }),
      /otra ventana/i,
    );
    assert.equal(
      repository.getAuditLog({ action: "CUSTOMER_UPDATED" }).length,
      0,
    );
  });
});

test("borrador de delivery vuelve a datos y actualiza el valor de la dirección", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const customer = repository.createCustomer({
      name: "Cliente con zonas",
      phone: "11 5555-3030",
      addresses: [
        {
          label: "Principal",
          address: "Centro 100",
          deliveryFeeMinor: 200_000,
        },
        {
          label: "Quinta",
          address: "Ruta 5 km 20",
          deliveryFeeMinor: 500_000,
        },
      ],
    });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: customer.addresses[0]!.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: customer.addresses[0]!.address,
      deliveryFeeMinor: 225_000,
    });
    const withItem = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    const updated = repository.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      deliveryAddress: customer.addresses[1]!.address,
      deliveryFeeMinor: 575_000,
      promisedAt: new Date(Date.now() + 60 * 60_000).toISOString(),
      notes: "Entregar por portón lateral",
    });

    assert.equal(updated.id, draft.id);
    assert.equal(updated.items.length, withItem.items.length);
    assert.equal(updated.deliveryAddressSnapshot, "Ruta 5 km 20");
    assert.equal(updated.deliveryFeeMinor, 575_000);
    assert.equal(
      updated.totalMinor,
      updated.subtotalMinor + updated.deliveryFeeMinor,
    );
    assert.equal(
      repository.searchCustomers("Ruta 5")[0]?.addresses[1]?.deliveryFeeMinor,
      575_000,
    );
    repository.updateDraftOrder({ orderId: draft.id, type: "TAKEAWAY" });
    const converted = repository.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerId: customer.id,
      customerAddressId: customer.addresses[1]!.id,
      deliveryFeeMinor: 600_000,
    });
    assert.equal(converted.deliveryFeeMinor, 600_000);
    assert.equal(
      repository.searchCustomers("Ruta 5")[0]?.addresses[1]?.deliveryFeeMinor,
      575_000,
    );
    assert.equal(
      repository.getAuditLog({ action: "ORDER_DRAFT_UPDATED" }).length,
      0,
    );
  });
});

test("pedido confirmado e impreso permite corregir cliente y envío antes del pago", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente original",
      customerPhone: "11 4000-1000",
      deliveryAddress: "Calle Uno 100",
      deliveryFeeMinor: 200_000,
    });
    repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const print = repository.queuePrint(draft.id, "KITCHEN_ORDER");
    repository.markPrintJob(print.jobId, "PRINTED");

    const updated = repository.updateDraftOrder({
      orderId: draft.id,
      type: "DELIVERY",
      customerName: "Cliente corregido",
      customerPhone: "11 4000-2000",
      deliveryAddress: "Calle Dos 200",
      deliveryFeeMinor: 350_000,
    });

    assert.equal(updated.lifecycleStatus, "CONFIRMED");
    assert.equal(updated.customerNameSnapshot, "Cliente corregido");
    assert.equal(updated.deliveryAddressSnapshot, "Calle Dos 200");
    assert.equal(updated.deliveryFeeMinor, 350_000);
    assert.equal(
      repository.getAuditLog({ action: "ORDER_EDITED_AFTER_PRINT" }).length,
      1,
    );
  });
});

test("pedido con pagos no permite corregir datos ni costo de envío", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente pago",
      customerPhone: "11 4555-1000",
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    repository.payOrder({
      orderId: draft.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });

    assert.throws(
      () =>
        repository.updateDraftOrder({
          orderId: draft.id,
          type: "TAKEAWAY",
          customerName: "Cambio inválido",
          customerPhone: "11 4555-2000",
        }),
      /con pagos/i,
    );
  });
});

test("informe por rango usa snapshots de producto y categoría", () => {
  withRepository((repository) => {
    const cash = repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    repository.db
      .prepare(
        "UPDATE products SET name = 'Nombre nuevo' WHERE id = 'starter-muzza-grande'",
      )
      .run();
    repository.db
      .prepare(
        "UPDATE categories SET name = 'Categoría nueva' WHERE id = 'category-1'",
      )
      .run();
    const report = repository.getDetailedReport({
      dateFrom: cash.businessDate,
      dateTo: cash.businessDate,
    });
    assert.equal(report.salesTotalMinor, populated.totalMinor);
    assert.equal(report.byProduct[0]?.name, "Muzzarella grande");
    assert.equal(report.byCategory[0]?.name, "Pizzas");
  });
});

test("informe identifica las diferencias de caja por turno", () => {
  withRepository((repository) => {
    const first = repository.openCashSession({ openingAmountMinor: 100_000 });
    repository.closeCashSession({
      countedAmountMinor: 125_000,
      force: true,
      reason: "Diferencia controlada",
      authorizerPin: "2468",
    });
    const second = repository.openCashSession({ openingAmountMinor: 100_000 });

    const report = repository.getDetailedReport({
      dateFrom: first.businessDate,
      dateTo: first.businessDate,
    });

    assert.equal(report.cash.differencesMinor, 25_000);
    assert.deepEqual(
      report.cash.sessions.map((session) => ({
        id: session.id,
        status: session.status,
        expected: session.expectedAmountMinor,
        counted: session.countedAmountMinor,
        difference: session.differenceMinor,
      })),
      [
        {
          id: second.id,
          status: "OPEN",
          expected: 100_000,
          counted: null,
          difference: null,
        },
        {
          id: first.id,
          status: "CLOSED",
          expected: 100_000,
          counted: 125_000,
          difference: 25_000,
        },
      ],
    );
  });
});

test("informe netea devoluciones de forma coherente por medio, producto y categoría", () => {
  withRepository((repository) => {
    const cash = repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const cashPart = 500_000;
    const paid = repository.payOrder({
      orderId: order.id,
      payments: [
        { methodCode: "CASH", amountMinor: cashPart },
        {
          methodCode: "TRANSFER",
          amountMinor: populated.totalMinor - cashPart,
          reference: "MIXTA-1",
        },
      ],
    });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const transfer = paid.payments.find(
      (payment) => payment.methodCode === "TRANSFER",
    )!;
    repository.refundPayment({
      orderId: order.id,
      paymentId: transfer.id,
      reason: "Transferencia duplicada",
      authorizerPin: "2468",
    });

    const report = repository.getDetailedReport({
      dateFrom: cash.businessDate,
      dateTo: cash.businessDate,
    });
    assert.equal(report.salesTotalMinor, cashPart);
    assert.equal(
      report.byPaymentMethod.find((method) => method.code === "CASH")
        ?.amountMinor,
      cashPart,
    );
    assert.equal(
      report.byPaymentMethod.find((method) => method.code === "TRANSFER")
        ?.amountMinor,
      0,
    );
    assert.equal(report.byProduct[0]?.amountMinor, cashPart);
    assert.equal(report.byCategory[0]?.amountMinor, cashPart);
    assert.equal(report.cash.refundMinor, 0);
    assert.equal(
      repository
        .getDashboard(cash.businessDate)
        .byPaymentMethod.find((method) => method.code === "CASH")?.amountMinor,
      cashPart,
    );

    repository.closeCashSession({
      countedAmountMinor: cashPart,
      closingFloatAmountMinor: 0,
      force: true,
      reason: "Devolución pendiente al siguiente turno",
      authorizerPin: "2468",
    });
    const nextCash = repository.openCashSession({
      openingAmountMinor: cashPart,
    });
    const nextBusinessDate = "2099-01-02";
    repository.db
      .prepare("UPDATE cash_sessions SET business_date = ? WHERE id = ?")
      .run(nextBusinessDate, nextCash.id);
    const cashPayment = paid.payments.find(
      (payment) => payment.methodCode === "CASH",
    )!;
    repository.refundPayment({
      orderId: order.id,
      paymentId: cashPayment.id,
      reason: "Devolución en turno posterior",
      authorizerPin: "2468",
    });
    const originalDay = repository.getDetailedReport({
      dateFrom: cash.businessDate,
      dateTo: cash.businessDate,
    });
    const refundDay = repository.getDetailedReport({
      dateFrom: nextBusinessDate,
      dateTo: nextBusinessDate,
    });
    assert.equal(originalDay.salesTotalMinor, 0);
    assert.equal(
      repository
        .getDashboard(cash.businessDate)
        .byPaymentMethod.find((method) => method.code === "CASH")?.amountMinor,
      0,
    );
    assert.equal(refundDay.salesTotalMinor, 0);
    assert.equal(refundDay.cash.refundMinor, cashPart);
  });
});

test("backup SQLite es consistente y validable", async () => {
  const source = join(tmpdir(), `gastronomy-${randomUUID()}.sqlite`);
  const backup = join(tmpdir(), `gastronomy-backup-${randomUUID()}.sqlite`);
  const repository = configuredTestRepository(source, {
    adminPin: "2468",
    seedStarterCatalog: true,
  });
  try {
    repository.openCashSession({ openingAmountMinor: 123_000 });
    await repository.backupTo(backup);
    SqliteGastronomyRepository.validateDatabase(backup);
    const restored = configuredTestRepository(backup, {
      adminPin: "2468",
    });
    try {
      assert.equal(
        restored.bootstrap().cashSession?.openingAmountMinor,
        123_000,
      );
    } finally {
      restored.close();
    }
  } finally {
    repository.close();
    for (const path of [source, backup])
      for (const suffix of ["", "-wal", "-shm"])
        rmSync(`${path}${suffix}`, { force: true });
  }
});

test("borrador vacío puede descartarse sin crear una cancelación", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder(takeawayOrder());
    assert.equal(draft.lifecycleStatus, "DRAFT");
    assert.deepEqual(repository.discardDraftOrder(draft.id), {
      discarded: true,
    });
    assert.equal(
      repository.bootstrap().orders.some((order) => order.id === draft.id),
      false,
    );
    assert.equal(
      repository.getAuditLog({ action: "ORDER_CANCELLED" }).length,
      0,
    );
  });
});

test("pedido vacío no puede confirmarse, imprimirse, cobrarse ni entregarse", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder(takeawayOrder());
    assert.throws(
      () => repository.confirmOrder({ orderId: draft.id }),
      /producto/i,
    );
    assert.throws(
      () => repository.queuePrint(draft.id, "KITCHEN_ORDER"),
      /confirm|producto/i,
    );
    assert.throws(
      () =>
        repository.payOrder({
          orderId: draft.id,
          payments: [{ methodCode: "CASH", amountMinor: 0 }],
        }),
      /confirm|producto/i,
    );
    assert.throws(
      () => repository.updateOrderStatus(draft.id, "DELIVERED"),
      /confirm|producto/i,
    );
  });
});

test("para retirar impago exige cobrar antes de entregar", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    assert.throws(
      () => repository.updateOrderStatus(draft.id, "DELIVERED"),
      /cobr/i,
    );
  });
});

test("cobrar y entregar delivery en puerta es atómico e idempotente", () => {
  withRepository((repository) => {
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
    });
    const driver = repository.createUser({
      fullName: "Repartidor",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-3000",
      deliveryAddress: "Calle 123",
      deliveryFeeMinor: 200_000,
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    const completed = repository.completeOrder({
      orderId: draft.id,
      finalStatus: "DELIVERED",
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    assert.equal(completed.lifecycleStatus, "CONFIRMED");
    assert.equal(completed.operationalStatus, "DELIVERED");
    assert.equal(completed.paymentStatus, "PAID");
    assert.equal(completed.collectedByDriver, true);
    assert.equal(repository.bootstrap().deliveryLedger[0]?.status, "PENDING");
    assert.throws(
      () =>
        repository.completeOrder({
          orderId: draft.id,
          finalStatus: "DELIVERED",
          collectedByDriver: true,
          payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
        }),
      /entregado|pagado/i,
    );
    assert.equal(
      repository.bootstrap().orders.find((order) => order.id === draft.id)
        ?.payments.length,
      1,
    );
  });
});

test("cobrar y entregar un envío rechaza mezclar efectivo en puerta con pago anticipado", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const driver = repository.createUser({
      fullName: "Repartidor cobro mixto",
      roleCode: "DELIVERY_DRIVER",
      pin: "3579",
      authorizerPin: "2468",
    });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 4000-4000",
      deliveryAddress: "Calle 456",
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    const cashMinor = Math.floor(populated.totalMinor / 2);
    assert.throws(
      () =>
        repository.completeOrder({
          orderId: draft.id,
          finalStatus: "DELIVERED",
          collectedByDriver: true,
          payments: [
            {
              methodCode: "CASH",
              amountMinor: cashMinor,
              receivedMinor: cashMinor,
            },
            {
              methodCode: "TRANSFER",
              amountMinor: populated.totalMinor - cashMinor,
              reference: "MIXTO",
            },
          ],
        }),
      /sin combinarlos/i,
    );
    const unchanged = repository
      .bootstrap()
      .orders.find((order) => order.id === draft.id)!;
    assert.equal(unchanged.lifecycleStatus, "DRAFT");
    assert.equal(unchanged.paymentStatus, "UNPAID");
    assert.equal(unchanged.payments.length, 0);
  });
});

test("cobrar y entregar delivery admite efectivo más cuenta corriente y liquida caja/deuda sin duplicar ventas", () => {
  withRepository((repository) => {
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: true,
    });
    const driver = repository.createUser({
      fullName: "Repartidor cuenta corriente",
      roleCode: "DELIVERY_DRIVER",
      pin: "3580",
      authorizerPin: "2468",
    });
    const customer = repository.createCustomer({
      name: "Cliente delivery cuenta",
      phone: "11 4555-8000",
    });
    repository.openCashSession({ openingAmountMinor: 0 });

    const makeDelivery = () => {
      const draft = repository.createOrder({
        type: "DELIVERY",
        customerId: customer.id,
        customerName: customer.name,
        customerPhone: customer.phone,
        deliveryAddress: "Calle 800",
        deliveryFeeMinor: 200_000,
        driverUserId: driver.id,
      });
      return {
        draft,
        order: repository.addOrderItem({
          orderId: draft.id,
          productId: "starter-muzza-grande",
        }),
      };
    };

    const pureAccount = makeDelivery();
    const paidPureAccount = repository.completeOrder({
      orderId: pureAccount.draft.id,
      finalStatus: "DELIVERED",
      payments: [
        { methodCode: "ACCOUNT", amountMinor: pureAccount.order.totalMinor },
      ],
    });
    assert.equal(paidPureAccount.paymentStatus, "PAID");
    assert.equal(paidPureAccount.collectedByDriver, false);
    assert.equal(repository.bootstrap().cashSession?.expectedAmountMinor, 0);
    assert.equal(
      repository
        .bootstrap()
        .deliveryLedger.find((entry) => entry.orderId === pureAccount.draft.id)
        ?.direction,
      "BUSINESS_OWES_DRIVER",
    );

    const mixed = makeDelivery();
    const cashMinor = Math.floor(mixed.order.totalMinor / 2);
    const accountMinor = mixed.order.totalMinor - cashMinor;
    const paidMixed = repository.completeOrder({
      orderId: mixed.draft.id,
      customerId: customer.id,
      finalStatus: "DELIVERED",
      payments: [
        {
          methodCode: "CASH",
          amountMinor: cashMinor,
          receivedMinor: cashMinor,
        },
        { methodCode: "ACCOUNT", amountMinor: accountMinor },
      ],
    });
    assert.equal(paidMixed.paymentStatus, "PAID");
    assert.equal(paidMixed.collectedByDriver, false);
    assert.equal(
      repository.bootstrap().cashSession?.expectedAmountMinor,
      cashMinor,
    );
    const ledgerEntry = repository
      .bootstrap()
      .deliveryLedger.find((entry) => entry.orderId === mixed.draft.id);
    assert.equal(ledgerEntry?.direction, "BUSINESS_OWES_DRIVER");
    assert.equal(ledgerEntry?.amountDueMinor, mixed.order.deliveryFeeMinor);

    const salesBeforeReceipt =
      repository.bootstrap().cashSession!.salesTotalMinor;
    const profile = repository.getCustomerProfile({
      customerId: customer.id,
      page: 1,
      pageSize: 10,
    });
    assert.equal(
      profile.metrics.outstandingMinor,
      pureAccount.order.totalMinor + accountMinor,
    );
    const settled = repository.settleCustomerAccount({
      customerId: customer.id,
      amountMinor: accountMinor,
      methodCode: "CASH",
      orderIds: [mixed.draft.id],
      idempotencyKey: "mixed-delivery-account-receipt",
      terminalId: "TEST",
    });
    assert.equal(
      settled.metrics.outstandingMinor,
      pureAccount.order.totalMinor,
    );
    assert.equal(
      repository.bootstrap().cashSession?.expectedAmountMinor,
      cashMinor + accountMinor,
    );
    assert.equal(
      repository.bootstrap().cashSession?.salesTotalMinor,
      salesBeforeReceipt,
    );
  });
});

test("imprimir cuenta no cobra ni cierra la mesa", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(40);
    const draft = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    repository.queuePrint(draft.id, "CUSTOMER_BILL");
    const after = repository
      .bootstrap()
      .orders.find((order) => order.id === draft.id)!;
    assert.equal(after.paymentStatus, "UNPAID");
    assert.equal(after.operationalStatus, "IN_PREPARATION");
    assert.equal(
      repository.bootstrap().tables.find((item) => item.id === table.id)
        ?.currentOrderId,
      draft.id,
    );
  });
});

test("cobrar y cerrar mesa libera la mesa en una sola transacción", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(41);
    const draft = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
    });
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    const completed = repository.completeOrder({
      orderId: draft.id,
      finalStatus: "DELIVERED",
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    assert.equal(completed.paymentStatus, "PAID");
    assert.equal(completed.operationalStatus, "DELIVERED");
    assert.equal(
      repository.bootstrap().tables.find((item) => item.id === table.id)
        ?.currentOrderId,
      null,
    );
  });
});

test("reducir mesas conserva ocupadas e historial y desactiva sólo las libres", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    repository.configureTables(20);
    const table20 = repository
      .bootstrap()
      .tables.find((table) => table.number === 20)!;
    const draft = repository.createOrder({
      type: "DINE_IN",
      tableId: table20.id,
    });
    repository.configureTables(15);
    assert.equal(
      repository.bootstrap().tables.find((table) => table.id === table20.id)
        ?.active,
      true,
    );
    repository.discardDraftOrder(draft.id);
    repository.configureTables(15);
    const preserved = repository
      .bootstrap()
      .tables.find((table) => table.id === table20.id);
    assert.ok(preserved);
    assert.equal(preserved.active, false);
  });
});

test("persiste sectores, forma, tamaño y posición de las mesas", () => {
  withRepository((repository) => {
    const mainSector = repository.bootstrap().tableSectors[0]!;
    assert.equal(mainSector.name, "Salón");
    const terrace = repository.createTableSector({ name: "Terraza" });
    const table = repository.ensureTable(81);
    // The floor-plan uses the persisted 7×7 default for newly placed tables.
    const placed = repository.updateTable({
      tableId: table.id,
      number: table.number,
      active: true,
      sectorId: terrace.id,
      layoutX: 5,
      layoutY: 5,
      layoutWidth: 7,
      layoutHeight: 7,
    });
    assert.equal(placed.layoutHeight, 7);
    assert.equal(placed.sectorId, terrace.id);
    assert.throws(
      () =>
        repository.updateTable({
          tableId: table.id,
          number: table.number,
          active: true,
          layoutHeight: 6,
        }),
      /tamaño/,
    );
    const updated = repository.updateTable({
      tableId: table.id,
      number: table.number,
      name: "Junto a la ventana",
      active: true,
      sortOrder: table.sortOrder,
      sectorId: terrace.id,
      layoutX: 21.5,
      layoutY: 33,
      layoutWidth: 24,
      layoutHeight: 12,
      shape: "RECTANGLE",
    });
    assert.deepEqual(
      {
        name: updated.name,
        sectorId: updated.sectorId,
        layoutX: updated.layoutX,
        layoutY: updated.layoutY,
        layoutWidth: updated.layoutWidth,
        layoutHeight: updated.layoutHeight,
        shape: updated.shape,
      },
      {
        name: "Junto a la ventana",
        sectorId: terrace.id,
        layoutX: 21.5,
        layoutY: 33,
        layoutWidth: 24,
        layoutHeight: 12,
        shape: "RECTANGLE",
      },
    );
    assert.equal(
      repository.updateTableSector({
        sectorId: terrace.id,
        name: "Patio",
      }).name,
      "Patio",
    );
    const deleted = repository.deleteTableSector({ sectorId: terrace.id });
    assert.equal(deleted.fallbackSectorId, mainSector.id);
    assert.equal(
      repository.bootstrap().tables.find((item) => item.id === table.id)
        ?.sectorId,
      mainSector.id,
    );
    assert.equal(
      repository.getAuditLog({ action: "TABLE_SECTOR_DELETED" }).length,
      1,
    );
  });
});

test("persiste figuras decorativas del plano y las elimina con su sector", () => {
  withRepository((repository) => {
    const sector = repository.createTableSector({ name: "Patio con barra" });
    const created = repository.createFloorPlanShape({
      sectorId: sector.id,
      kind: "RECTANGLE",
      label: "Barra",
      color: "#F59E0B",
      layoutX: 8,
      layoutY: 12,
      layoutWidth: 38,
      layoutHeight: 9,
    });
    const updated = repository.updateFloorPlanShape({
      shapeId: created.id,
      sectorId: sector.id,
      kind: "ELLIPSE",
      label: "Macetero",
      color: "#16A34A",
      layoutX: 52,
      layoutY: 18,
      layoutWidth: 16,
      layoutHeight: 20,
    });
    assert.deepEqual(updated, {
      ...created,
      kind: "ELLIPSE",
      label: "Macetero",
      color: "#16A34A",
      layoutX: 52,
      layoutY: 18,
      layoutWidth: 16,
      layoutHeight: 20,
    });
    assert.equal(
      repository
        .bootstrap()
        .floorPlanShapes.find((shape) => shape.id === created.id)?.label,
      "Macetero",
    );

    repository.deleteTableSector({ sectorId: sector.id });
    assert.equal(
      repository
        .bootstrap()
        .floorPlanShapes.some((shape) => shape.id === created.id),
      false,
    );
  });
});

test("persiste polígonos y líneas con nodos, borde y relleno", () => {
  withRepository((repository) => {
    const sector = repository.bootstrap().tableSectors[0]!;
    const polygon = repository.createFloorPlanShape({
      sectorId: sector.id,
      kind: "POLYGON",
      label: "Planta irregular",
      color: "#FDBA74",
      strokeColor: "#C2410C",
      strokeWidth: 3,
      fillOpacity: 0.35,
      points: [
        { x: 0, y: 10 },
        { x: 90, y: 0 },
        { x: 100, y: 80 },
        { x: 20, y: 100 },
      ],
      layoutX: 10,
      layoutY: 12,
      layoutWidth: 50,
      layoutHeight: 42,
    });
    assert.equal(polygon.kind, "POLYGON");
    assert.equal(polygon.strokeColor, "#C2410C");
    assert.equal(polygon.strokeWidth, 3);
    assert.equal(polygon.fillOpacity, 0.35);
    assert.deepEqual(polygon.points[2], { x: 100, y: 80 });

    const movedPoints = polygon.points.map((point, index) =>
      index === 1 ? { x: 75, y: 18 } : point,
    );
    const updated = repository.updateFloorPlanShape({
      ...polygon,
      shapeId: polygon.id,
      points: movedPoints,
      strokeWidth: 4,
    });
    assert.deepEqual(updated.points, movedPoints);
    assert.equal(updated.strokeWidth, 4);

    assert.throws(
      () =>
        repository.createFloorPlanShape({
          sectorId: sector.id,
          kind: "POLYLINE",
          color: "#64748B",
          points: [{ x: 0, y: 0 }],
          layoutX: 0,
          layoutY: 0,
          layoutWidth: 20,
          layoutHeight: 20,
        }),
      /cantidad de nodos/i,
    );
  });
});

test("devolución total revierte el pago, corrige caja y habilita cancelar", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 5_000_000 });
    const draft = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: draft.id });
    const paid = repository.payOrder({
      orderId: draft.id,
      payments: [
        {
          methodCode: "CASH",
          amountMinor: populated.totalMinor,
          receivedMinor: populated.totalMinor,
        },
      ],
    });
    assert.equal(
      repository.bootstrap().cashSession?.expectedAmountMinor,
      5_000_000 + populated.totalMinor,
    );
    const refunded = repository.refundPayment({
      orderId: draft.id,
      paymentId: paid.payments[0]!.id,
      reason: "Cobro duplicado",
      authorizerPin: "2468",
    });
    assert.equal(refunded.paidMinor, 0);
    assert.equal(refunded.paymentStatus, "UNPAID");
    assert.equal(refunded.payments[0]?.refundableMinor, 0);
    assert.equal(refunded.payments[0]?.refundedMinor, populated.totalMinor);
    assert.equal(refunded.payments[0]?.status, "REFUNDED");
    const cashAfterRefund = repository.bootstrap().cashSession!;
    assert.equal(cashAfterRefund.expectedAmountMinor, 5_000_000);
    assert.equal(cashAfterRefund.salesTotalMinor, 0);
    assert.equal(cashAfterRefund.salesByType?.TAKEAWAY, 0);
    assert.equal(
      cashAfterRefund.salesByPaymentMethod?.find(
        (method) => method.code === "CASH",
      )?.amountMinor ?? 0,
      0,
    );
    assert.throws(
      () =>
        repository.refundPayment({
          orderId: draft.id,
          paymentId: paid.payments[0]!.id,
          reason: "Duplicado",
          authorizerPin: "2468",
        }),
      /ya fue devuelto/i,
    );
    const cancelled = repository.cancelOrder({
      orderId: draft.id,
      reason: "Venta anulada después de devolver",
      authorizerPin: "2468",
    });
    assert.equal(cancelled.operationalStatus, "CANCELLED");
    assert.equal(
      repository.getAuditLog({ action: "PAYMENT_REFUNDED" }).length,
      1,
    );
  });
});

test("devolución en efectivo se rechaza si el turno actual no tiene fondos", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const order = repository.createOrder(takeawayOrder());
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const paid = repository.payOrder({
      orderId: order.id,
      payments: [
        {
          methodCode: "CASH",
          amountMinor: populated.totalMinor,
          receivedMinor: populated.totalMinor,
        },
      ],
    });
    repository.updateOrderStatus(order.id, "DELIVERED");
    repository.closeCashSession({
      countedAmountMinor: populated.totalMinor,
      closingFloatAmountMinor: 0,
    });
    repository.openCashSession({ openingAmountMinor: 0 });

    assert.throws(
      () =>
        repository.refundPayment({
          orderId: order.id,
          paymentId: paid.payments[0]!.id,
          reason: "Sin fondos en turno nuevo",
          authorizerPin: "2468",
        }),
      /efectivo suficiente/i,
    );
    const unchanged = repository.getOrder(order.id);
    assert.equal(unchanged.paymentStatus, "PAID");
    assert.equal(unchanged.payments[0]?.refundableMinor, populated.totalMinor);
  });
});

test("operación masiva actualiza categoría, estado y precios en una transacción", () => {
  withRepository((repository) => {
    const before = repository.bootstrap().products;
    const muzza = before.find(
      (product) => product.id === "starter-muzza-grande",
    )!;
    const napo = before.find(
      (product) => product.id === "starter-napo-grande",
    )!;
    const updated = repository.bulkUpdateProducts({
      productIds: [muzza.id, napo.id],
      categoryId: "category-4",
      active: false,
      priceAdjustment: {
        mode: "PERCENTAGE",
        value: 10,
        priceListCodes: ["SALON", "TAKEAWAY"],
      },
      reason: "Cambio de temporada",
      authorizerPin: "2468",
    });
    assert.equal(updated.length, 2);
    assert.ok(
      updated.every(
        (product) =>
          product.categoryId === "category-4" && product.active === false,
      ),
    );
    assert.equal(
      updated
        .find((product) => product.id === muzza.id)
        ?.prices.find((price) => price.priceListCode === "SALON")?.amountMinor,
      1_650_000,
    );
    const stablePrice = updated
      .find((product) => product.id === napo.id)!
      .prices.find((price) => price.priceListCode === "SALON")!.amountMinor;
    assert.throws(
      () =>
        repository.bulkUpdateProducts({
          productIds: [muzza.id, napo.id],
          priceAdjustment: {
            mode: "FIXED",
            value: -99_000_000,
            priceListCodes: ["SALON"],
          },
          reason: "Debe revertirse",
          authorizerPin: "2468",
        }),
      /precio negativo/i,
    );
    assert.equal(
      repository
        .bootstrap()
        .products.find((product) => product.id === napo.id)
        ?.prices.find((price) => price.priceListCode === "SALON")?.amountMinor,
      stablePrice,
    );
    assert.equal(
      repository.getAuditLog({ action: "PRODUCTS_BULK_UPDATED" }).length,
      1,
    );
  });
});

test("trabajo de impresión conserva impresora y copias del perfil", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const settings = repository.bootstrap().settings;
    repository.saveSettings({
      ...settings,
      printing: {
        ...settings.printing,
        kitchen: {
          ...settings.printing.kitchen,
          deviceName: "Cocina térmica",
          copies: 2,
          paperWidth: "58mm",
          charsPerLine: 32,
        },
        receiptTemplate: {
          ...settings.printing.receiptTemplate,
          kitchenHeader: "COCINA CENTRAL",
          kitchenFooter: "Controlar observaciones",
          title: "Mi restaurante",
          footer: "Gracias por elegirnos",
        },
      },
    });
    const savedTemplate =
      repository.bootstrap().settings.printing.receiptTemplate;
    assert.equal(savedTemplate.kitchenHeader, "COCINA CENTRAL");
    assert.equal(savedTemplate.kitchenFooter, "Controlar observaciones");
    assert.equal(savedTemplate.title, "Mi restaurante");
    assert.equal(savedTemplate.footer, "Gracias por elegirnos");
    const order = repository.createOrder(takeawayOrder());
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.queuePrint(order.id, "KITCHEN_ORDER");
    const job = repository.bootstrap().printJobs[0];
    assert.equal(job?.printerName, "Cocina térmica");
    assert.equal(job?.copies, 2);
  });
});

test("informe separa dos turnos con la misma fecha comercial", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const first = repository.createOrder(takeawayOrder());
    const firstPopulated = repository.addOrderItem({
      orderId: first.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: first.id });
    repository.payOrder({
      orderId: first.id,
      payments: [
        { methodCode: "CASH", amountMinor: firstPopulated.totalMinor },
      ],
    });
    repository.updateOrderStatus(first.id, "DELIVERED");
    const firstSession = repository.bootstrap().cashSession!;
    repository.closeCashSession({
      countedAmountMinor: firstSession.expectedAmountMinor,
    });
    repository.openCashSession({ openingAmountMinor: 0 });
    const second = repository.createOrder(
      takeawayOrder({ customerName: "Segundo" }),
    );
    const secondPopulated = repository.addOrderItem({
      orderId: second.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: second.id });
    repository.payOrder({
      orderId: second.id,
      payments: [
        { methodCode: "CASH", amountMinor: secondPopulated.totalMinor },
      ],
    });
    const secondSession = repository.bootstrap().cashSession!;
    const firstReport = repository.getCashSessionReport({
      cashSessionId: firstSession.id,
    });
    const secondReport = repository.getCashSessionReport({
      cashSessionId: secondSession.id,
    });
    assert.equal(firstReport.totals.orderCount, 1);
    assert.deepEqual(
      firstReport.orders.map((order) => order.id),
      [first.id],
    );
    assert.equal(secondReport.totals.orderCount, 1);
    assert.deepEqual(
      secondReport.orders.map((order) => order.id),
      [second.id],
    );
  });
});

test("informe de caja aplica filtros combinables de mesa, mozo y producto", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const table = repository.ensureTable(81);
    const waiter = repository.createUser({
      fullName: "Mozo informe",
      roleCode: "WAITER",
      pin: "9753",
      authorizerPin: "2468",
    });
    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table.id,
      waiterUserId: waiter.id,
    });
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    const session = repository.bootstrap().cashSession!;
    const report = repository.getCashSessionReport({
      cashSessionId: session.id,
      tableId: table.id,
      waiterUserId: waiter.id,
      productId: "starter-muzza-grande",
    });
    assert.equal(report.totals.orderCount, 1);
    assert.equal(report.byTable[0]?.tableId, table.id);
    assert.equal(report.byWaiter[0]?.waiterUserId, waiter.id);
    assert.equal(report.byWaiter[0]?.tables?.length, 1);
    assert.equal(report.byWaiter[0]?.tables?.[0]?.tableId, table.id);
    assert.equal(
      report.byWaiter[0]?.tables?.[0]?.amountMinor,
      populated.totalMinor,
    );
    assert.equal(report.byProduct[0]?.productId, "starter-muzza-grande");
    const empty = repository.getCashSessionReport({
      cashSessionId: session.id,
      tableId: "missing-table",
      productId: "starter-muzza-grande",
    });
    assert.equal(empty.totals.orderCount, 0);
  });
});

test("historial conserva el detalle y los filtros de cajas antiguas", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 0 });
    const session = repository.bootstrap().cashSession!;
    repository.closeCashSession({
      countedAmountMinor: session.expectedAmountMinor,
    });
    repository.db
      .prepare(
        "UPDATE cash_sessions SET business_date = ?, closed_at = ? WHERE id = ?",
      )
      .run("2020-01-01", "2020-01-01T12:00:00.000Z", session.id);
    const history = repository.listCashSessionHistory();
    const item = history.find((entry) => entry.session.id === session.id)!;
    assert.equal(item.detailAvailable, true);
    const report = repository.getCashSessionReport({
      cashSessionId: session.id,
      tableId: "ignored",
      paymentMethodCode: "CASH",
    });
    assert.equal(report.detailAvailable, true);
    assert.equal(report.orders.length, 0);
    assert.ok(report.movements.some(movement => movement.type === "CLOSING"));
    assert.equal(report.byProduct.length, 0);
    assert.equal(report.filters.tableId, "ignored");
    assert.equal(report.filters.paymentMethodCode, "CASH");
    assert.equal(report.retentionCutoff, "");
  });
});

test("historial paginado mantiene orden estable, límites y resumen liviano", () => {
  withRepository((repository) => {
    const user = repository.bootstrap().currentUser;
    const insert = repository.db.prepare(`
      INSERT INTO cash_sessions
        (id, number, business_date, opened_at, closed_at, opened_by_user_id,
         opening_amount_minor, expected_amount_minor, counted_amount_minor,
         difference_minor, status)
      VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 'CLOSED')
    `);
    for (let i = 0; i < 25; i++) {
      const stamp = `2026-01-${String(i + 1).padStart(2, "0")}T12:00:00.000Z`;
      insert.run(`history-page-${i}`, 10_000 + i, stamp.slice(0, 10), stamp, stamp, user.id);
    }
    const first = repository.listCashSessionHistoryPage({ page: 1, pageSize: 10 });
    const second = repository.listCashSessionHistoryPage({ page: 2, pageSize: 10 });
    const third = repository.listCashSessionHistoryPage({ page: 3, pageSize: 10 });
    assert.equal(first.totalCount, 25);
    assert.equal(first.items.length, 10);
    assert.equal(second.items.length, 10);
    assert.equal(third.items.length, 5);
    assert.equal(first.hasNextPage, true);
    assert.equal(third.hasNextPage, false);
    assert.equal(new Set([...first.items, ...second.items, ...third.items].map((item) => item.id)).size, 25);
    assert.equal(first.items[0]?.id, "history-page-24");
    assert.equal(third.items[4]?.id, "history-page-0");
    assert.equal(first.items.every((item) => item.salesTotalMinor === 0), true);
    assert.equal(repository.listCashSessionHistoryPage({ page: 0, pageSize: Number.POSITIVE_INFINITY }).page, 1);
    assert.equal(repository.listCashSessionHistoryPage({ page: Number.POSITIVE_INFINITY, pageSize: 1 }).page, 1);
    assert.equal(repository.listCashSessionHistoryPage({ page: 100, pageSize: 10 }).page, 3);
  });
});

test("cambio de mesa traslada el pedido a otra mesa libre con PIN y registra auditoría", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10000 });
    const table1 = repository.ensureTable(71);
    const table2 = repository.ensureTable(72);
    const table3 = repository.ensureTable(73);

    const order = repository.createOrder({
      type: "DINE_IN",
      tableId: table1.id,
    });
    repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });

    // Rechaza PIN inválido
    assert.throws(
      () =>
        repository.changeOrderTable({
          orderId: order.id,
          targetTableId: table2.id,
          authorizerPin: "9999",
        }),
      /PIN incorrecto/i,
    );

    // Rechaza misma mesa
    assert.throws(
      () =>
        repository.changeOrderTable({
          orderId: order.id,
          targetTableId: table1.id,
          authorizerPin: "2468",
        }),
      /ya se encuentra en esa mesa/i,
    );

    // Si la mesa destino ya está ocupada, debe rechazar
    const order2 = repository.createOrder({
      type: "DINE_IN",
      tableId: table3.id,
    });
    assert.throws(
      () =>
        repository.changeOrderTable({
          orderId: order.id,
          targetTableId: table3.id,
          authorizerPin: "2468",
        }),
      /ya está ocupada/i,
    );

    // Traslado exitoso de mesa 1 a mesa 2
    const moved = repository.changeOrderTable({
      orderId: order.id,
      targetTableId: table2.id,
      authorizerPin: "2468",
      reason: "Comensales solicitaron mesa más amplia",
    });

    assert.equal(moved.tableId, table2.id);
    assert.equal(moved.tableNumber, 72);
    assert.equal(moved.items.length, 1);
    assert.equal(moved.items[0]?.productId, "starter-muzza-grande");

    // Verificar que mesa 1 se liberó y mesa 2 quedó ocupada
    const tables = repository.bootstrap().tables;
    const t1 = tables.find((t) => t.id === table1.id);
    const t2 = tables.find((t) => t.id === table2.id);
    assert.equal(t1?.currentOrderId, null);
    assert.equal(t1?.currentTotalMinor, 0);
    assert.equal(t2?.currentOrderId, order.id);
    assert.equal(t2?.currentTotalMinor, moved.totalMinor);

    // Verificar auditoría sensible
    const audit = repository.getAuditLog({ action: "ORDER_TABLE_CHANGED" });
    assert.equal(audit.length, 1);
    assert.equal(audit[0]?.entityId, order.id);
    assert.equal(audit[0]?.permissionUsed, "orders.edit");
    assert.equal(audit[0]?.reason, "Comensales solicitaron mesa más amplia");
    const before = JSON.parse(audit[0]?.beforeJson ?? "{}");
    const after = JSON.parse(audit[0]?.afterJson ?? "{}");
    assert.equal(before.tableNumber, 71);
    assert.equal(after.tableNumber, 72);
  });
});

test("cobro con sobrepago y vuelto multimedio concilia caja y pedido", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    const order = repository.createOrder({
      type: "TAKEAWAY",
      customerName: "Cliente Sobrepago",
      customerPhone: "11 3333-4444",
    });
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    const remaining = populated.totalMinor;

    // Paga por TRANSFER con exceso y recibe vuelto en CASH
    const paid = repository.payOrder({
      orderId: order.id,
      payments: [
        {
          methodCode: "TRANSFER",
          amountMinor: remaining + 500_000,
          reference: "TRANSF-123",
        },
      ],
      change: { methodCode: "CASH", amountMinor: 500_000 },
    });

    assert.equal(paid.paymentStatus, "PAID");
    assert.equal(paid.paidMinor, remaining);
    assert.equal(paid.changeAmountMinor, 500_000);
    assert.equal(paid.changeMethodCode, "CASH");
    assert.equal(paid.changeMethodName, "Efectivo");

    // Caja: apertura 10.000.000 - 500.000 vuelto = 9.500.000
    const session = repository.bootstrap().cashSession!;
    assert.equal(session.expectedAmountMinor, 9_500_000);
    assert.equal(session.cashRefundMinor, 500_000);
    assert.equal(session.salesTotalMinor, remaining);
    assert.equal(
      session.salesByPaymentMethod?.find((m) => m.code === "TRANSFER")
        ?.amountMinor,
      remaining + 500_000,
    );
  });
});

test("pago a repartidor al cobrar pedido es configurable (inmediato vs acumulado)", () => {
  withRepository((repository) => {
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryDriverPaymentMode: "ON_ORDER_PAYMENT",
    });
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    const driver = repository.createUser({
      fullName: "Repartidor Express",
      roleCode: "DELIVERY_DRIVER",
      pin: "9876",
      authorizerPin: "2468",
    });

    // 1. Pedido con payDriverNow = true: se paga el fee en el momento
    const order1 = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente Delivery 1",
      customerPhone: "11 5555-1111",
      deliveryAddress: "Av Siempreviva 123",
      deliveryFeeMinor: 400_000,
      driverUserId: driver.id,
    });
    const populated1 = repository.addOrderItem({
      orderId: order1.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order1.id });

    // Se cobra por Transferencia y se paga el repartidor al momento en efectivo
    repository.payOrder({
      orderId: order1.id,
      payDriverNow: true,
      payments: [
        { methodCode: "TRANSFER", amountMinor: populated1.totalMinor },
      ],
    });

    const bootstrap1 = repository.bootstrap();
    const ledger1 = bootstrap1.deliveryLedger.find(
      (l) => l.orderId === order1.id,
    );
    assert.ok(ledger1);
    assert.equal(ledger1.status, "SETTLED");
    assert.equal(ledger1.settledAmountMinor, 400_000);
    assert.equal(
      bootstrap1.cashSession?.expectedAmountMinor,
      10_000_000 - 400_000,
    );
    assert.equal(bootstrap1.cashSession?.cashExpenseMinor, 400_000);
    const settledReport = repository.getCashSessionReport({
      cashSessionId: bootstrap1.cashSession!.id,
    });
    assert.equal(settledReport.session.expectedAmountMinor, 9_600_000);
    assert.ok(
      settledReport.movements.some(
        (movement) =>
          movement.type === "EXPENSE" &&
          movement.affectsCash &&
          movement.amountMinor === 400_000 &&
          movement.reason?.includes("Pago de envío a repartidor"),
      ),
    );

    // 2. Pedido con payDriverNow = false: se acumula para la sección Repartidores
    const order2 = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente Delivery 2",
      customerPhone: "11 5555-2222",
      deliveryAddress: "Av Siempreviva 456",
      deliveryFeeMinor: 500_000,
      driverUserId: driver.id,
    });
    const populated2 = repository.addOrderItem({
      orderId: order2.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order2.id });

    repository.payOrder({
      orderId: order2.id,
      payDriverNow: false,
      payments: [
        { methodCode: "TRANSFER", amountMinor: populated2.totalMinor },
      ],
    });
    repository.updateOrderStatus(order2.id, "DELIVERED");

    const bootstrap2 = repository.bootstrap();
    const ledger2 = bootstrap2.deliveryLedger.find(
      (l) => l.orderId === order2.id,
    );
    assert.ok(ledger2);
    assert.equal(ledger2.status, "PENDING");
    assert.equal(ledger2.amountDueMinor, 500_000);
    assert.equal(bootstrap2.cashSession?.cashExpenseMinor, 400_000);
  });
});

test("propiedad del envío se congela en el primer pago y el negocio retiene el fee", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    const driver = repository.createUser({
      fullName: "Repartidor del negocio",
      roleCode: "DELIVERY_DRIVER",
      pin: "9876",
      authorizerPin: "2468",
    });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: false,
    });
    const order = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente",
      customerPhone: "11 5555-0000",
      deliveryAddress: "Calle 1",
      deliveryFeeMinor: 300_000,
      driverUserId: driver.id,
    });
    const populated = repository.addOrderItem({
      orderId: order.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({
      orderId: order.id,
      collectedByDriver: true,
      payments: [{ methodCode: "CASH", amountMinor: populated.totalMinor }],
    });
    assert.equal(
      repository.getOrder(order.id).deliveryFeeBelongsToDriver,
      false,
    );
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliveryFeeBelongsToDriver: true,
    });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const ledger = repository
      .bootstrap()
      .deliveryLedger.find((row) => row.orderId === order.id);
    assert.ok(ledger);
    assert.equal(ledger.direction, "DRIVER_OWES_BUSINESS");
    assert.equal(ledger.amountDueMinor, populated.totalMinor);
    const activity = repository
      .bootstrap()
      .driverDeliveryActivity.find((row) => row.driverUserId === driver.id);
    assert.equal(activity?.deliveryCount, 1);
    assert.equal(activity?.earningsMinor, 0);
  });
});

test("negocio no paga fee propio y conserva titularidad al cambiar ajustes después del cobro", () => {
  withRepository((repository) => {
    repository.openCashSession({ openingAmountMinor: 10_000_000 });
    const driver = repository.createDriver({
      fullName: "Repartidor parcial",
      authorizerPin: "2468",
    });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliverySettlementEnabled: true,
      deliveryFeeBelongsToDriver: false,
    });
    const draft = repository.createOrder({
      type: "DELIVERY",
      customerName: "Cliente parcial",
      customerPhone: "11 5555-1111",
      deliveryAddress: "Calle Parcial 1",
      deliveryFeeMinor: 300_000,
      driverUserId: driver.id,
    });
    const order = repository.addOrderItem({
      orderId: draft.id,
      productId: "starter-muzza-grande",
    });
    repository.confirmOrder({ orderId: order.id });
    repository.payOrder({
      orderId: order.id,
      payments: [{ methodCode: "TRANSFER", amountMinor: order.totalMinor }],
      payDriverNow: true,
    });
    repository.saveSettings({
      ...repository.bootstrap().settings,
      deliveryFeeBelongsToDriver: true,
    });
    repository.updateOrderStatus(order.id, "DELIVERED");
    const bootstrap = repository.bootstrap();
    assert.equal(
      repository.getOrder(order.id).deliveryFeeBelongsToDriver,
      false,
    );
    assert.equal(bootstrap.cashSession?.expectedAmountMinor, 10_000_000);
    assert.equal(bootstrap.cashSession?.cashExpenseMinor, 0);
    assert.equal(
      bootstrap.deliveryLedger.filter((row) => row.orderId === order.id).length,
      0,
    );
  });
});

test("permite registrar movimientos de caja con diferentes medios de pago y valida affects_cash", () => {
  withRepository((repository) => {
    const session = repository.openCashSession({
      openingAmountMinor: 5_000_000,
    });

    // 1. Gasto por Transferencia por importe superior al efectivo en caja:
    // Debe permitirlo ya que no consume efectivo físico del cajón.
    const afterTransfer = repository.registerCashMovement({
      authorizerPin: "2468",
      type: "EXPENSE",
      amountMinor: 10_000_000,
      reason: "Pago a proveedor por transferencia",
      paymentMethodCode: "TRANSFER",
    });
    assert.equal(afterTransfer.expectedAmountMinor, 5_000_000);
    assert.equal(afterTransfer.cashExpenseMinor, 0);

    // 2. Gasto en Efectivo por importe superior al disponible: debe fallar
    assert.throws(
      () =>
        repository.registerCashMovement({
          authorizerPin: "2468",
          type: "EXPENSE",
          amountMinor: 6_000_000,
          reason: "Gasto en efectivo excesivo",
          paymentMethodCode: "CASH",
        }),
      /efectivo suficiente/,
    );

    // 3. Gasto en Efectivo válido: descuenta efectivo esperado
    const afterCash = repository.registerCashMovement({
      authorizerPin: "2468",
      type: "EXPENSE",
      amountMinor: 2_000_000,
      reason: "Artículos de limpieza en efectivo",
      paymentMethodCode: "CASH",
    });
    assert.equal(afterCash.expectedAmountMinor, 3_000_000);
    assert.equal(afterCash.cashExpenseMinor, 2_000_000);

    // 4. Informe de caja incluye medios de pago y nombres (OPENING + 2 EXPENSE)
    const report = repository.getCashSessionReport({
      cashSessionId: session.id,
    });
    assert.equal(report.movements.length, 3);

    const transferMovement = report.movements.find(
      (m) => m.paymentMethodCode === "TRANSFER",
    );
    assert.ok(transferMovement);
    assert.equal(transferMovement.paymentMethodName, "Transferencia");
    assert.equal(transferMovement.affectsCash, false);
    assert.equal(transferMovement.amountMinor, 10_000_000);

    const cashMovement = report.movements.find(
      (m) => m.paymentMethodCode === "CASH",
    );
    assert.ok(cashMovement);
    assert.equal(cashMovement.paymentMethodName, "Efectivo");
    assert.equal(cashMovement.affectsCash, true);
    assert.equal(cashMovement.amountMinor, 2_000_000);

    // 5. Anulación de movimiento por transferencia no altera el efectivo físico
    const afterReversal = repository.reverseCashMovement({
      movementId: transferMovement.id,
      reason: "Error de carga",
      authorizerPin: "2468",
    });
    assert.equal(afterReversal.expectedAmountMinor, 3_000_000);
  });

  test("unifica productos duplicados al agregar y permite modificar la cantidad con updateOrderItemQuantity", () => {
    withRepository((repository) => {
      const session = repository.openCashSession({
        openingAmountMinor: 100_000,
      });
      const order = repository.createOrder({
        type: "TAKEAWAY",
        cashSessionId: session.id,
        waiterUserId: "user-waiter",
      });

      // 1. Agregar producto por primera vez (cantidad 1)
      const orderWithFirst = repository.addOrderItem({
        orderId: order.id,
        productId: "starter-muzza-grande",
        quantity: 1,
      });
      assert.equal(orderWithFirst.items.length, 1);
      assert.equal(orderWithFirst.items[0]?.quantity, 1);
      assert.equal(orderWithFirst.items[0]?.lineTotalMinor, 1_500_000);
      assert.equal(orderWithFirst.totalMinor, 1_500_000);
      const itemId = orderWithFirst.items[0]!.id;

      // 2. Agregar el MISMO producto nuevamente (cantidad 2) -> debe unificarse en la misma línea
      const orderWithDuplicate = repository.addOrderItem({
        orderId: order.id,
        productId: "starter-muzza-grande",
        quantity: 2,
      });
      assert.equal(
        orderWithDuplicate.items.length,
        1,
        "No debe crear una línea separada",
      );
      assert.equal(
        orderWithDuplicate.items[0]?.id,
        itemId,
        "Debe mantener el mismo itemId",
      );
      assert.equal(
        orderWithDuplicate.items[0]?.quantity,
        3,
        "La cantidad debe ser 1 + 2 = 3",
      );
      assert.equal(orderWithDuplicate.items[0]?.lineTotalMinor, 4_500_000);
      assert.equal(orderWithDuplicate.totalMinor, 4_500_000);

      // 3. Modificar la cantidad directamente con updateOrderItemQuantity
      const orderUpdated = repository.updateOrderItemQuantity({
        orderId: order.id,
        itemId,
        quantity: 5,
      });
      assert.equal(orderUpdated.items.length, 1);
      assert.equal(orderUpdated.items[0]?.quantity, 5);
      assert.equal(orderUpdated.items[0]?.lineTotalMinor, 7_500_000);
      assert.equal(orderUpdated.totalMinor, 7_500_000);

      // 4. Reducir la cantidad
      const orderReduced = repository.updateOrderItemQuantity({
        orderId: order.id,
        itemId,
        quantity: 2,
      });
      assert.equal(orderReduced.items[0]?.quantity, 2);
      assert.equal(orderReduced.items[0]?.lineTotalMinor, 3_000_000);
      assert.equal(orderReduced.totalMinor, 3_000_000);

      // 5. Validar que cantidades no válidas se rechacen
      assert.throws(
        () =>
          repository.updateOrderItemQuantity({
            orderId: order.id,
            itemId,
            quantity: 0,
          }),
        /La cantidad debe ser mayor que cero/,
      );
      assert.throws(
        () =>
          repository.updateOrderItemQuantity({
            orderId: order.id,
            itemId,
            quantity: -3,
          }),
        /La cantidad debe ser mayor que cero/,
      );
    });
  });
});
