import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { reviewFiscalOrder } from "@gastronomy/domain";
import type { FiscalProfile, OrderDto } from "@gastronomy/contracts";
import { configuredTestRepository } from "./configured-test-repository";

const profile: FiscalProfile = {
  enabled: true,
  taxpayerName: "Comercio QA",
  taxId: "30123456781",
  pointOfSaleNumber: 7,
  issuerTaxCondition: "RESPONSABLE_INSCRIPTO",
};
function fixture(t: TestContext) {
  const repo = configuredTestRepository(":memory:", {
    seedStarterCatalog: true,
  });
  t.after(() => repo.close());
  repo.openCashSession({ openingAmountMinor: 0 });
  const orderId = repo.createOrder({
    type: "TAKEAWAY",
    customerName: "Prueba fiscal",
    customerPhone: "0000000000",
  }).id;
  repo.addOrderItem({ orderId, productId: "starter-muzza-grande" });
  const confirmed = repo.confirmOrder({ orderId });
  const pay = () => {
    repo.payOrder({
      orderId,
      payments: [
        {
          methodCode: "CASH",
          amountMinor: confirmed.totalMinor,
          receivedMinor: confirmed.totalMinor + 100,
        },
      ],
    });
    return repo.getOrder(orderId);
  };
  const request = (order: OrderDto) => ({
    orderId,
    version: order.version!,
    receiver: "CONSUMIDOR_FINAL" as const,
  });
  return { repo, orderId, confirmed, pay, request };
}

test("revisión manual: desactivada de origen, usa el pedido vigente y no crea deuda, pagos, impresiones ni datos del receptor", (t) => {
  const { repo, orderId, confirmed, pay, request } = fixture(t);
  assert.equal(repo.getFiscalProfile(), null);
  assert.equal(repo.bootstrap().fiscalPreviewEnabled, undefined);
  assert.throws(
    () => repo.reviewFiscalOrder(request(confirmed)),
    /desactivada/,
  );
  repo.saveFiscalProfile(profile);
  assert.equal(repo.bootstrap().fiscalPreviewEnabled, true);
  assert.deepEqual(repo.getFiscalProfile(), profile);
  assert.throws(() => repo.reviewFiscalOrder(request(confirmed)), /cobrados/);
  const order = pay();
  assert.throws(
    () =>
      repo.reviewFiscalOrder({
        ...request(order),
        version: order.version! - 1,
      }),
    /cambió/,
  );
  const input = {
    ...request(order),
    receiver: "MONOTRIBUTO" as const,
    receiverTaxId: "20123456786",
    receiverName: "Cliente ficticio",
    receiverAddress: "Dirección de prueba 120",
  };
  assert.throws(
    () => repo.reviewFiscalOrder({ ...input, receiverTaxId: "" }),
    /CUIT/,
  );
  const totalChanges = () =>
    repo.db.prepare("SELECT total_changes()").pluck().get();
  const before = totalChanges();
  const result = repo.reviewFiscalOrder({
    ...input,
    amountMinor: 1,
  } as typeof input);
  assert.equal(result.kind, "LOCAL_PREVIEW");
  assert.equal(result.suggestedClass, "A");
  assert.equal(result.amountMinor, order.totalMinor);
  assert.deepEqual(repo.reviewFiscalOrder(input), result);
  assert.equal(totalChanges(), before);
  assert.deepEqual(repo.getOrder(orderId), order);
  assert.equal(
    repo.bootstrap().cashSession?.expectedAmountMinor,
    order.totalMinor,
  );
  assert.ok(
    !JSON.stringify([
      repo.bootstrap(),
      result,
      repo.db.prepare("SELECT * FROM audit_log").all(),
    ]).includes(profile.taxId),
  );
  assert.ok(
    !JSON.stringify([result, repo.getFiscalProfile()]).includes(
      input.receiverTaxId,
    ),
  );
  repo.saveFiscalProfile({ ...profile, enabled: false });
  assert.throws(() => repo.reviewFiscalOrder(input), /desactivada/);
  assert.equal(repo.bootstrap().fiscalPreviewEnabled, undefined);
});

test("una revisión por pedido: suma pagos mixtos, descuenta vuelto, no confunde QR con neto ni permite importes ambiguos", (t) => {
  const { pay, request } = fixture(t);
  const order = pay(),
    p = order.payments[0]!;
  const check = (patch: Partial<OrderDto>) =>
    reviewFiscalOrder(profile, { ...order, ...patch }, request(order));
  assert.equal(
    check({
      payments: [
        { ...p, amountMinor: 100 },
        { ...p, methodCode: "MP_QR", amountMinor: order.totalMinor - 100 },
      ],
    }).amountMinor,
    order.totalMinor,
  );
  assert.equal(
    check({
      changeAmountMinor: 200,
      payments: [{ ...p, amountMinor: order.totalMinor + 200 }],
    }).amountMinor,
    order.totalMinor,
  );
  for (const patch of [
    { operationalStatus: "CANCELLED" as const },
    { lifecycleStatus: "DRAFT" as const },
    { paymentStatus: "PARTIALLY_PAID" as const },
    { items: [] },
  ])
    assert.throws(() => check(patch), /cobrados/);
  for (const patch of [
    { payments: [{ ...p, methodCode: "ACCOUNT" }] },
    { payments: [{ ...p, refundedMinor: 50 }] },
    {
      type: "DELIVERY" as const,
      deliveryFeeMinor: 10,
      deliveryFeeBelongsToDriver: true,
      subtotalMinor: order.subtotalMinor - 10,
    },
    { payments: [] },
    { subtotalMinor: order.totalMinor + 100 },
  ]) {
    assert.equal(check(patch).amountMinor, null);
    assert.ok(check(patch).reviewReasons.length);
  }
});

test("una seña real de la base reduce el saldo, no el importe fiscal por inferencia", (t) => {
  const { repo, orderId, request } = fixture(t);
  repo.applyOrderDeposit({ orderId, depositMinor: 100, authorizerPin: "2468" });
  const reduced = repo.getOrder(orderId);
  repo.payOrder({
    orderId,
    payments: [{ methodCode: "CASH", amountMinor: reduced.totalMinor }],
  });
  repo.saveFiscalProfile({ ...profile, issuerTaxCondition: "MONOTRIBUTO" });
  const result = repo.reviewFiscalOrder(request(repo.getOrder(orderId)));
  assert.equal(result.suggestedClass, "C");
  assert.equal(result.amountMinor, null);
  assert.match(result.reviewReasons.join(" "), /seña/);
});

test("el cajero no cambia el emisor y el mozo no puede consultar datos fiscales", async (t) => {
  const { repo, pay, request } = fixture(t);
  const order = pay();
  repo.saveFiscalProfile(profile);
  const now = new Date().toISOString();
  const put = repo.db.prepare(
    "INSERT INTO users(id,staff_number,full_name,role_id,pin_hash,must_change_pin,active,created_at,updated_at) VALUES (?,?,?,?,?,0,1,?,?)",
  );
  for (const [name, num, pin] of [
    ["cashier", 2, "4637"],
    ["waiter", 3, "5432"],
  ] as const)
    put.run(name, num, name, "role-" + name, bcrypt.hashSync(pin, 4), now, now);
  await repo.switchOperator({ userId: "cashier", pin: "4637" });
  assert.throws(() => repo.saveFiscalProfile(profile), /permiso/);
  assert.throws(() => repo.getFiscalVatRules(), /permiso/);
  assert.throws(() => repo.saveFiscalVatRules([]), /permiso/);
  assert.throws(() => repo.fiscalSimulation({ action: "LIST" }), /permiso/);
  assert.throws(
    () => repo.fiscalSimulation({ action: "CONSULT", id: "prueba" }),
    /permiso/,
  );
  assert.throws(
    () =>
      repo.fiscalSimulation({
        action: "SUBMIT",
        input: request(order),
        previewKey: "prueba",
        scenario: "APPROVE",
      }),
    /permiso/,
  );
  assert.throws(() => repo.getFiscalProfile(), /permiso/);
  assert.equal(repo.reviewFiscalOrder(request(order)).suggestedClass, "B");
  await repo.switchOperator({ userId: "waiter", pin: "5432" });
  assert.equal(repo.bootstrap().fiscalPreviewEnabled, undefined);
  assert.throws(() => repo.getFiscalProfile(), /permiso/);
  assert.throws(() => repo.reviewFiscalOrder(request(order)), /permiso/);
});
