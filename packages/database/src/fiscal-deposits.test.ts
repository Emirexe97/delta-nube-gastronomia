import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { FiscalReviewInput } from "@gastronomy/contracts";
import { fixture, profile } from "./fiscal-test-helper";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";

function setup(t: TestContext, amount = 12345, file = false) {
  const f = fixture(t, file);
  const { repo } = f;
  const orderId = repo.createOrder({
    type: "TAKEAWAY",
    customerName: "Cliente QA",
    customerPhone: "0000000000",
  }).id;
  repo.saveFiscalVatRules([
    {
      kind: "PRODUCT",
      id: "starter-napo-grande",
      code: "IVA_10_5",
      previous: null,
    },
  ]);
  repo.addOrderItem({ orderId, productId: "starter-muzza-grande" });
  repo.addOrderItem({ orderId, productId: "starter-napo-grande" });
  repo.applyOrderDiscount({
    orderId,
    mode: "FIXED",
    value: 101,
    reason: "QA",
    authorizerPin: "2468",
  });
  const sale = repo.confirmOrder({ orderId }).totalMinor;
  repo.applyOrderDeposit({
    orderId,
    depositMinor: amount === -1 ? sale : amount,
    authorizerPin: "2468",
  });
  const input = (
    depositMode?: FiscalReviewInput["depositMode"],
  ): FiscalReviewInput => ({
    orderId,
    version: repo.getOrder(orderId).version!,
    receiver: "CONSUMIDOR_FINAL",
    depositMode,
  });
  const pay = () =>
    repo.payOrder({
      orderId,
      payments: [
        { methodCode: "CASH", amountMinor: repo.getOrder(orderId).totalMinor },
      ],
    });
  return { ...f, orderId, input, pay, price: sale };
}

test("seña y saldo con dos tasas y descuento se vinculan sin duplicar impuestos, cobros ni notas", (t) => {
  const { repo, orderId, input, send, run, pay, price } = setup(t);
  const advance = input("DEPOSIT");
  const before = repo.getOrder(orderId);
  const review = repo.reviewFiscalOrder(advance);
  assert.equal(review.amountMinor, 12345);
  assert.equal(review.deposit?.saleMinor, price);
  const sendAdvance = send(advance, "APPROVE");
  const d = run(sendAdvance);
  assert.equal(d.stage, "DEPOSIT");
  assert.equal(d.state, "AUTHORIZED");
  assert.deepEqual(run(sendAdvance), d);
  assert.deepEqual(repo.getOrder(orderId), before);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 0);
  const paid = pay();
  const sale = input();
  assert.throws(() => repo.reviewFiscalOrder(input("INCLUDE")), /seña/);
  assert.throws(
    () =>
      repo.reviewFiscalOrder({
        ...sale,
        receiverDocumentType: "DNI",
        receiverTaxId: "23456789",
      }),
    /receptor/,
  );
  const result = repo.reviewFiscalOrder(sale);
  assert.equal(result.deposit?.mode, "BALANCE");
  assert.equal(result.deposit?.originalSerial, d.serial);
  assert.equal(result.amountMinor, price - d.amountMinor);
  assert.equal(result.discountMinor, 101);
  const pending = run(send(sale, "TIMEOUT"));
  assert.equal(pending.state, "PENDING");
  const balance = run({ action: "CONSULT", id: pending.id });
  assert.equal(balance.stage, "SALE");
  assert.equal(balance.state, "AUTHORIZED");
  assert.equal(balance.serial, d.serial + 1);
  assert.equal(
    repo
      .fiscalHistory({ filter: "APPROVED" })
      .rows.find((r) => r.id === balance.id)?.depositSerial,
    d.serial,
  );
  assert.equal(
    repo.beginFiscalCopy(balance.id).snapshot?.deposit?.amountMinor,
    12345,
  );
  assert.equal(repo.beginFiscalCopy(d.id).snapshot?.deposit?.mode, "DEPOSIT");
  assert.equal(
    repo.fiscalSimulation({ action: "LIST", orderId, stage: "DEPOSIT" })[0]?.id,
    d.id,
  );
  assert.equal(
    repo.fiscalSimulation({ action: "LIST", orderId, stage: "SALE" })[0]?.id,
    balance.id,
  );
  assert.throws(
    () =>
      repo.fiscalCredit({
        invoiceId: balance.id,
        requestId: randomUUID(),
        reason: "RETURN",
        expectedBalanceMinor: balance.amountMinor,
        amountMinor: price,
      }),
    /supera/,
  );
  assert.deepEqual(repo.getOrder(orderId), paid);
  assert.equal(
    repo.bootstrap().cashSession?.expectedAmountMinor,
    paid.totalMinor,
  );
});

test("sin comprobante anterior exige confirmación; suma la seña una sola vez y conserva la base del pedido", (t) => {
  const { repo, orderId, input, send, run, pay, price } = setup(t);
  pay();
  const unresolved = repo.reviewFiscalOrder(input());
  assert.equal(unresolved.deposit?.mode, "CONFIRM");
  assert.ok(!unresolved.previewKey);
  const approved = input("INCLUDE");
  const req = send(approved, "APPROVE");
  assert.throws(() => run({ ...req, input: input() }), /pendientes/);
  const doc = run(req);
  assert.equal(doc.state, "AUTHORIZED");
  assert.equal(doc.amountMinor, price);
  assert.equal(repo.beginFiscalCopy(doc.id).snapshot?.deposit?.mode, "INCLUDE");
  assert.equal(repo.getOrder(orderId).paidMinor, price - 12345);
  assert.throws(() => repo.reviewFiscalOrder(input("DEPOSIT")), /cobrados/);
});
test("seña completa y factura C sin pago adicional; un excedente queda fuera del simulador", (t) => {
  const { repo, input, price, run, send, orderId } = setup(t, -1);
  repo.saveFiscalProfile({ ...profile, issuerTaxCondition: "MONOTRIBUTO" });
  assert.equal(repo.getOrder(orderId).totalMinor, 0);
  const full = run(send(input("INCLUDE"), "APPROVE"));
  assert.equal(full.amountMinor, price);
  assert.equal(full.state, "AUTHORIZED");
  assert.equal(repo.getOrder(orderId).payments.length, 0);
  const extra = setup(t, 99999999);
  const check = extra.repo.reviewFiscalOrder(extra.input("INCLUDE"));
  assert.equal(check.amountMinor, null);
  assert.ok(!check.previewKey);
});

test("tras reiniciar verifica la seña, la versión comercial y las notas contra el comprobante previo", (t) => {
  const { repo, close, connect, orderId, run, send, input } = setup(
    t,
    500,
    true,
  );
  const d = run(send(input("DEPOSIT"), "TIMEOUT"));
  assert.equal(d.state, "PENDING");
  close();
  const r = connect();
  assert.equal(
    r.fiscalSimulation({ action: "CONSULT", id: d.id })[0]?.state,
    "AUTHORIZED",
  );
  const paid = r.payOrder({
    orderId,
    payments: [
      { methodCode: "CASH", amountMinor: r.getOrder(orderId).totalMinor },
    ],
  });
  const sale: FiscalReviewInput = {
    orderId,
    version: paid.version!,
    receiver: "CONSUMIDOR_FINAL",
  };
  assert.ok(r.reviewFiscalOrder(sale).previewKey);
  r.saveFiscalProfile({ ...profile, pointOfSaleNumber: 8 });
  assert.throws(() => r.reviewFiscalOrder(sale), /no coincide/);
  r.saveFiscalProfile(profile);
  r.fiscalCredit({
    invoiceId: d.id,
    requestId: randomUUID(),
    expectedBalanceMinor: 500,
    amountMinor: 100,
    reason: "RETURN",
  });
  assert.throws(() => r.reviewFiscalOrder(sale), /comprobante de la seña/);
});
test("pagar el saldo mientras falta la respuesta de la seña permite recuperarla sin duplicarla", (t) => {
  const { repo, orderId, input, run, send, pay } = setup(t);
  const waiting = run(send(input("DEPOSIT"), "TIMEOUT"));
  pay();
  assert.throws(() => repo.reviewFiscalOrder(input("INCLUDE")), /Comprobantes/);
  assert.equal(run({ action: "CONSULT", id: waiting.id }).state, "AUTHORIZED");
  assert.equal(repo.reviewFiscalOrder(input()).deposit?.mode, "BALANCE");
  assert.equal(repo.getOrder(orderId).payments.length, 1);
});
test("una seña pendiente que cambia de monto no se descuenta automáticamente", (t) => {
  const { repo, orderId, input, run, send, pay } = setup(t);
  const waiting = run(send(input("DEPOSIT"), "TIMEOUT"));
  repo.applyOrderDeposit({
    orderId,
    depositMinor: 12346,
    authorizerPin: "2468",
  });
  pay();
  assert.equal(run({ action: "CONSULT", id: waiting.id }).state, "MISMATCH");
  assert.throws(() => repo.reviewFiscalOrder(input()), /Comprobantes/);
  assert.equal(repo.fiscalHistory({ filter: "APPROVED" }).rows.length, 0);
  assert.equal(repo.getOrder(orderId).payments.length, 1);
});
test("v69 a v70 conserva factura aprobada, correlativo y copia anterior", (t) => {
  const { repo, sale, run, send, close, connect } = fixture(t, true);
  const invoice = run(send(sale(), "APPROVE"));
  rewindPurchaseTestSchema(repo.db, 69);
  close();
  const next = connect();
  const d = next.fiscalHistory({}).rows[0]!;
  assert.equal(d.stage, "SALE");
  assert.equal(d.id, invoice.id);
  assert.equal(
    next.beginFiscalCopy(d.id).snapshot?.issuer,
    profile.taxpayerName,
  );
  assert.deepEqual(next.db.prepare("PRAGMA foreign_key_check").all(), []);
});
