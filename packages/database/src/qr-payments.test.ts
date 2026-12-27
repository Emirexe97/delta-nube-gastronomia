import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { configuredTestRepository } from "./configured-test-repository";
import { rewindPurchaseTestSchema } from "./purchase-migration-test-helper";

function fixture(t: TestContext) {
  const path = join(tmpdir(), "gastronomy-qr-" + randomUUID() + ".sqlite");
  const open = () =>
    configuredTestRepository(path, {
      adminPin: "2468",
      seedStarterCatalog: true,
    });
  let repo = open();
  t.after(() => {
    repo.close();
    for (const ext of ["", "-shm", "-wal"]) rmSync(path + ext, { force: true });
  });
  const session = repo.openCashSession({ openingAmountMinor: 0 });
  const create = () => {
    const order = repo.createOrder({
      type: "TAKEAWAY",
      customerName: "Prueba",
      customerPhone: "11 5555-0101",
    });
    repo.addOrderItem({ orderId: order.id, productId: "starter-muzza-grande" });
    const confirmed = repo.confirmOrder({ orderId: order.id });
    return {
      orderId: order.id,
      version: confirmed.version!,
      amountMinor: confirmed.totalMinor,
      test: false,
    };
  };
  const input = create();
  return {
    get repo() {
      return repo;
    },
    input,
    create,
    session,
    reopen: () => {
      repo.close();
      repo = open();
      return repo;
    },
  };
}
const cfg = {
  enabled: true,
  test: false,
  cipher: "fake-cipher",
  posId: "LOCAL1",
  sellerId: "123",
};
const paid = {
  state: "PAID" as const,
  remoteId: "ORD123456",
  transactionId: "PAY123456",
  paymentRef: "98765",
};

test("QR entre dos puestos: verifica el acceso al reservar y acreditar, respeta turno y conserva el cajero original", t => {
  const { repo, input, session } = fixture(t);
  repo.qrPayments.configure(cfg);
  const user = repo.createUser({ fullName: "Segunda caja", roleCode: "CASHIER", pin: "1357", authorizerPin: "2468" });
  const link = (allow: boolean) => repo.pairWaiterSession({
    challengeId: repo.createWaiterChallenge(user.id, "CASHIER", false, allow).challengeId, pin: "1357",
  }).sessionToken;
  const reader = link(false), token = link(true);
  assert.throws(() => repo.cashierQrLedger(reader, input.orderId), /autorizado/);
  const checkout = repo.getCashierCheckout(token, input.orderId);
  assert.equal(checkout.qrMode, "LIVE");
  assert.equal(JSON.stringify(checkout).includes(cfg.cipher), false);
  const revoked = link(true);
  const stale = repo.cashierQrLedger(revoked, input.orderId);
  repo.revokeWaiterSession(revoked);
  assert.throws(() => stale.reserve(input, cfg));

  const mobile = repo.cashierQrLedger(token, input.orderId);
  const row = mobile.reserve(input, cfg);
  const target = { orderId: input.orderId, intentId: row.id };
  assert.equal(row.actorId, user.id);
  assert.equal(repo.getCashierCheckout(token, input.orderId).activeQrId, row.id);
  assert.throws(() => repo.qrPayments.reserve(input, cfg), /pendiente/);
  assert.throws(() => repo.cashierQrLedger(token, "other", row.id));
  assert.throws(() => repo.cashierQrLedger(reader, input.orderId, row.id));
  assert.throws(() => repo.submitCashierCommand(token, {
    action: "COLLECT", requestId: randomUUID(), orderId: input.orderId, expectedVersion: input.version,
    expectedBalanceMinor: input.amountMinor, parts: [
      { methodCode: "CASH", amountMinor: 100 }, { methodCode: "TRANSFER", amountMinor: input.amountMinor - 100 },
    ],
  }), /QR pendiente/);
  repo.revokeWaiterSession(token);
  assert.throws(() => mobile.apply(target, paid));
  assert.equal(repo.getOrder(input.orderId).paidMinor, 0);
  assert.equal(repo.qrPayments.apply(target, paid).state, "PAID");
  const next = link(true);
  assert.equal(repo.cashierQrLedger(next, input.orderId, row.id).apply(target, paid).state, "PAID");
  assert.deepEqual(repo.db.prepare("SELECT created_by_user_id,cash_session_id FROM payments WHERE order_id=?").all(input.orderId),
    [{ created_by_user_id: user.id, cash_session_id: session.id }]);
  assert.deepEqual(repo.getCashierRefunds(next).payments, []);
  const order = repo.getOrder(input.orderId);
  assert.throws(() => repo.submitCashierCommand(next, {
    action: "REFUND", requestId: randomUUID(), orderId: order.id, paymentId: order.payments[0]!.id,
    expectedVersion: order.version, expectedRefundableMinor: input.amountMinor, amountMinor: 1,
    reason: "No se admite reintegro local", authorizerPin: "2468",
  }));
  assert.equal(repo.getOrder(input.orderId).paidMinor, input.amountMinor);
});
const head =
  "SOURCE_ID;EXTERNAL_REFERENCE;RECORD_TYPE;DESCRIPTION;GROSS_AMOUNT;NET_CREDIT_AMOUNT;DATE;CURRENCY";
const release = (
  id: string,
  gross: number,
  net = gross - 100,
  source = "98765",
) =>
  [
    source,
    id,
    "release",
    "payment",
    (gross / 100).toFixed(2),
    (net / 100).toFixed(2),
    "2026-12-16T10:00:00-03:00",
    "ARS",
  ].join(";");

test("v65 a v66 conserva el pedido y no habilita cobros ni crea un medio manual", (t) => {
  const f = fixture(t);
  rewindPurchaseTestSchema(f.repo.db, 65);
  const repo = f.reopen(),
    q = repo.qrPayments;
  assert.equal(q.mode(), undefined);
  assert.deepEqual(q.panel().intents, []);
  assert.throws(() => q.reserve(f.input, cfg), /configuración/);
  assert.equal(repo.getOrder(f.input.orderId).totalMinor, f.input.amountMinor);
  repo.payOrder({
    orderId: f.input.orderId,
    payments: [{ methodCode: "CASH", amountMinor: f.input.amountMinor }],
  });
  assert.equal(repo.getOrder(f.input.orderId).paymentStatus, "PAID");
});

test("reserva el saldo y bloquea doble cobro, edición, cambio de cuenta y cierre incluso tras reiniciar", (t) => {
  const f = fixture(t),
    q = f.repo.qrPayments,
    { orderId, amountMinor } = f.input;
  q.configure(cfg);
  assert.throws(() => q.reserve({ ...f.input, amountMinor: 1 }, cfg), /saldo/);
  assert.throws(() => q.reserve({ ...f.input, version: 0 }, cfg), /saldo/);
  assert.throws(
    () => q.reserve({ ...f.input, test: true }, cfg),
    /configuración/,
  );
  const row = q.reserve(f.input, cfg);
  const target = { orderId, intentId: row.id };
  assert.throws(() => q.reserve(f.input, cfg), /pendiente/);
  assert.throws(() => q.configure({ ...cfg, enabled: false }), /pendiente/);
  assert.throws(() => q.configure({ ...cfg, sellerId: "456" }), /pendiente/);
  assert.throws(
    () =>
      f.repo.payOrder({
        orderId,
        payments: [{ methodCode: "CASH", amountMinor }],
      }),
    /QR pendiente/,
  );
  assert.throws(
    () => f.repo.addOrderItem({ orderId, productId: "starter-emp-carne" }),
    /QR pendiente/,
  );
  assert.throws(
    () =>
      f.repo.db
        .prepare("UPDATE cash_sessions SET status='CLOSED' WHERE id=?")
        .run(f.session.id),
    /QR pendientes/,
  );
  q.apply(target, {
    state: "PENDING",
    remoteId: paid.remoteId,
    qrData: "synthetic",
  });
  const repo = f.reopen(),
    qr = repo.qrPayments;
  assert.equal(qr.active(orderId)?.id, row.id);
  assert.equal(qr.active(orderId)?.qrData, "synthetic");
  assert.throws(
    () => qr.apply(target, { ...paid, remoteId: "ORD000000" }),
    /referencia/,
  );
  assert.equal(qr.apply(target, paid).state, "PAID");
  assert.equal(qr.apply(target, paid).state, "PAID");
  assert.equal(qr.active(orderId), undefined);
  assert.equal(repo.getOrder(orderId).paidMinor, amountMinor);
  assert.equal(repo.getOrder(orderId).payments[0]?.refundableMinor, 0);
  assert.equal(repo.getOrder(orderId).payments[0]?.status, "ACTIVE");
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 0);
  assert.equal(repo.bootstrap().cashSession?.salesTotalMinor, amountMinor);
  assert.ok(!repo.bootstrap().paymentMethods.some((m) => m.code === "MP_QR"));
  assert.deepEqual(
    repo.db
      .prepare(
        "SELECT p.amount_minor,m.affects_cash,m.code FROM payments p JOIN payment_methods m ON m.id=p.payment_method_id",
      )
      .all(),
    [{ amount_minor: amountMinor, affects_cash: 0, code: "MP_QR" }],
  );
  assert.throws(
    () =>
      repo.db
        .prepare("UPDATE payments SET voided_at=? WHERE order_id=?")
        .run(new Date().toISOString(), orderId),
    /anular/,
  );
  assert.ok(!JSON.stringify(qr.panel()).includes(cfg.cipher));
  const other = f.create();
  assert.throws(() =>
    repo.payOrder({
      orderId: other.orderId,
      payments: [{ methodCode: "MP_QR", amountMinor: other.amountMinor }],
    }),
  );
  const another = qr.reserve(other, cfg);
  assert.throws(
    () =>
      qr.apply(
        { orderId: other.orderId, intentId: another.id },
        { ...paid, remoteId: "ORD222222" },
      ),
    /UNIQUE/,
  );
  assert.equal(qr.active(other.orderId)?.state, "CREATING");
  assert.equal(repo.getOrder(other.orderId).paidMinor, 0);
});

test("un fallo al registrar la acreditación revierte la operación y permite recuperar el mismo QR una sola vez", (t) => {
  const f = fixture(t);
  const qr = f.repo.qrPayments;
  qr.configure(cfg);
  const attempt = qr.reserve(f.input, cfg);
  const target = { orderId: f.input.orderId, intentId: attempt.id };
  qr.apply(target, {
    state: "PENDING",
    remoteId: paid.remoteId,
    qrData: "synthetic",
  });
  // This failure belongs only to the current disposable SQLite connection.
  f.repo.db
    .exec(`CREATE TEMP TRIGGER qr_storage_failure BEFORE INSERT ON payments
    BEGIN SELECT RAISE(ABORT, 'fallo local de prueba'); END`);
  assert.throws(() => qr.apply(target, paid), /fallo local de prueba/);
  assert.equal(qr.get(target).state, "PENDING");
  assert.equal(f.repo.getOrder(target.orderId).paidMinor, 0);
  const repo = f.reopen();
  assert.equal(repo.qrPayments.active(target.orderId)?.id, attempt.id);
  assert.equal(repo.qrPayments.apply(target, paid).state, "PAID");
  assert.equal(repo.qrPayments.apply(target, paid).state, "PAID");
  const order = repo.getOrder(target.orderId);
  assert.equal(order.payments.length, 1);
  assert.equal(order.paidMinor, f.input.amountMinor);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 0);
});

test("prueba, cancelación, rechazo y vencimiento nunca saldan el pedido", (t) => {
  const { repo, input } = fixture(t),
    q = repo.qrPayments;
  const sandbox = { ...cfg, test: true };
  q.configure(sandbox);
  const reserve = () => q.reserve({ ...input, test: true }, sandbox);
  q.rejectCreation(reserve());
  for (const state of ["EXPIRED", "CANCELED", "PAID"] as const) {
    const row = reserve(),
      target = { intentId: row.id, orderId: row.orderId };
    const next = q.apply(
      target,
      state === "PAID" ? paid : { state, remoteId: "ORD" + state },
    );
    assert.equal(next.state, state === "PAID" ? "TEST_APPROVED" : state);
    assert.equal(q.active(input.orderId), undefined);
    assert.equal(repo.getOrder(input.orderId).paidMinor, 0);
  }
  assert.equal(
    repo.db.prepare("SELECT COUNT(*) FROM payments").pluck().get(),
    0,
  );
  assert.equal(q.configure({ ...sandbox, enabled: false }).enabled, false);
});

test("conciliación transaccional: descarta ajenos y devoluciones, rechaza diferencias y no duplica importes", (t) => {
  const { repo, input } = fixture(t),
    q = repo.qrPayments;
  q.configure(cfg);
  const row = q.reserve(input, cfg);
  q.apply({ intentId: row.id, orderId: row.orderId }, paid);
  const line = release(row.id, row.amountMinor);
  const csv = (...lines: string[]) => "\uFEFF" + [head, ...lines].join("\r\n");
  assert.throws(
    () => q.importReleases(csv(line, release(row.id, row.amountMinor + 1))),
    /importe/,
  );
  assert.throws(
    () => q.importReleases(csv(release(row.id, row.amountMinor, 100, "12345"))),
    /operación/,
  );
  assert.throws(
    () => q.importReleases(csv(line.replace("ARS", "USD"))),
    /moneda/,
  );
  assert.throws(
    () => q.importReleases(csv(line.replace("12-16", "02-31"))),
    /fecha/,
  );
  assert.equal(q.panel().intents[0]?.releasedAt, null);
  const report = csv(
    line.replace("payment", "refund"),
    release(randomUUID(), 500),
    line,
    line,
  );
  const plan = q.importReleases(report);
  assert.equal(plan.matched, 1);
  assert.equal(plan.duplicate, 1);
  assert.equal(plan.skipped, 1);
  assert.equal(plan.excluded, 1);
  assert.equal(plan.grossMinor, row.amountMinor);
  assert.equal(plan.netMinor, row.amountMinor - 100);
  assert.equal(q.panel().intents[0]?.releasedAt, null);
  assert.throws(() => q.importReleases(csv(line), plan.fingerprint), /cambió/);
  assert.equal(q.panel().intents[0]?.releasedAt, null);
  assert.deepEqual(q.importReleases(report, plan.fingerprint), plan);
  assert.throws(() => q.importReleases(report, plan.fingerprint), /cambió/);
  assert.equal(q.importReleases(csv(line)).duplicate, 1);
  assert.equal(q.importReleases(csv(line)).grossMinor, 0);
  assert.equal(
    q.importReleases(csv(line.replace("10:00:00-03:00", "13:00:00.000Z")))
      .duplicate,
    1,
  );
  assert.throws(
    () => q.importReleases(csv(release(row.id, row.amountMinor, 100))),
    /contradice/,
  );
  assert.equal(q.panel().intents[0]?.netMinor, row.amountMinor - 100);
  assert.equal(repo.getOrder(input.orderId).paidMinor, row.amountMinor);
});

// Derived from the public layout (not a merchant export):
// https://www.mercadopago.com.ar/developers/es/docs/reports/released-money/how-to-use
const extended =
  "Date;Source_ID;External_Reference;Record_Type;Description;Net_Credit_Amount;Net_Debit_Amount;Gross_Amount;Metadata";
const instant = "2025-08-07T07:40:25.000-04:00";
test("Liquidaciones: dos filas de la ilustración oficial no pertenecen al POS", (t) => {
  // Manual transcription of the first payment pair in the extended diagram.
  // The image is NOT a downloadable CSV. Keep the non-POS reference unchanged.
  const report = [
    extended.replace(";Metadata", ""),
    instant + ";16040790251;4741179283;release;payment;1776,99;0;1954,99",
    instant + ";16040790251;4741179283;release;payment;0;754,99;0",
  ].join("\r\n");
  const { repo } = fixture(t);
  const plan = repo.qrPayments.importReleases(report);
  assert.equal(plan.skipped, 2);
  assert.equal(plan.matched, 0);
  assert.equal(plan.netMinor, 0);
  assert.equal(repo.bootstrap().cashSession?.expectedAmountMinor, 0);
});

test("Liquidaciones: distingue el crédito y el débito de un mismo pago, sin imputar saldos ni otras operaciones", (t) => {
  const f = fixture(t),
    q = f.repo.qrPayments;
  q.configure(cfg);
  const row = q.reserve(f.input, cfg);
  q.apply({ intentId: row.id, orderId: row.orderId }, paid);
  const gross = (row.amountMinor / 100).toFixed(2).replace(".", ",");
  const credit = [
    instant,
    "98765",
    row.id,
    "release",
    "payment",
    "1776,99",
    "0",
    gross,
    '"{""nota"": ""caja; 1"",\r\n""extra"": 2}"',
  ].join(";");
  const debit = [
    instant,
    "98765",
    row.id,
    "release",
    "payment",
    "0",
    "754,99",
    "0",
    "",
  ].join(";");
  const csv = (...lines: string[]) =>
    [
      extended,
      instant + ";;;initial_available_balance;;500;0;500;",
      instant + ";OTRA99;externa;release;payment;48,71;0;50;",
      instant + ";OTRA98;;release;payment;89,40;0;90;",
      instant + ";OTRA97;;release;payout;0;6,01;0;",
      ...lines,
      ";;;total;;100;0;100;",
    ].join("\r\n");
  for (const lines of [
    [credit, debit],
    [debit, credit],
    [debit],
    [credit.replace("1776,99", "0")],
    [credit.replace(";0;" + gross, ";1;" + gross)],
  ]) {
    const review = q.importReleases(csv(...lines));
    assert.equal(review.review, 1);
    assert.equal(review.matched, 0);
    assert.equal(review.grossMinor, 0);
    assert.equal(review.netMinor, 0);
    assert.equal(review.skipped, 2);
    assert.equal(review.excluded, 3);
    assert.equal(q.panel().intents[0]?.releasedAt, null);
  }
  const report = csv(credit);
  const preview = q.importReleases(report);
  assert.equal(preview.netMinor, 177699);
  assert.equal(preview.matched, 1);
  q.importReleases(report, preview.fingerprint);
  assert.equal(q.panel().intents[0]?.netMinor, 177699);
  assert.equal(f.repo.getOrder(row.orderId).payments.length, 1);
  assert.equal(f.repo.bootstrap().cashSession?.expectedAmountMinor, 0);
});

test("Liquidaciones: si falla la segunda escritura no se aplica la primera y se puede reintentar", (t) => {
  const f = fixture(t),
    q = f.repo.qrPayments;
  q.configure(cfg);
  const first = q.reserve(f.input, cfg);
  q.apply({ intentId: first.id, orderId: first.orderId }, paid);
  const second = q.reserve(f.create(), cfg);
  q.apply(
    { intentId: second.id, orderId: second.orderId },
    {
      ...paid,
      remoteId: "ORDSECOND",
      transactionId: "PAYSECOND",
      paymentRef: "98766",
    },
  );
  const report = [
    head,
    release(first.id, first.amountMinor),
    release(second.id, second.amountMinor, second.amountMinor - 200, "98766"),
  ]
    .join("\n")
    .replaceAll(";", ",");
  const plan = q.importReleases(report);
  assert.equal(plan.matched, 2);
  assert.equal(plan.grossMinor, first.amountMinor + second.amountMinor);
  assert.equal(plan.grossMinor - plan.netMinor, 300);
  f.repo.db
    .exec(`CREATE TEMP TRIGGER qa_second_release BEFORE UPDATE OF released_at ON mp_qr_intents
    WHEN OLD.payment_ref='98766' BEGIN SELECT RAISE(ABORT,'fallo de conciliación'); END;`);
  assert.throws(
    () => q.importReleases(report, plan.fingerprint),
    /fallo de conciliación/,
  );
  assert.ok(
    q
      .panel()
      .intents.every((i) => i.releasedAt === null && i.netMinor === null),
  );
  f.repo.db.exec("DROP TRIGGER temp.qa_second_release");
  q.importReleases(report, plan.fingerprint);
  const replay = f.reopen().qrPayments.importReleases(report);
  assert.equal(replay.duplicate, 2);
  assert.equal(replay.matched, 0);
  assert.equal(f.repo.bootstrap().cashSession?.expectedAmountMinor, 0);
  assert.equal(
    f.repo.bootstrap().cashSession?.salesTotalMinor,
    plan.grossMinor,
  );
});

test("Liquidaciones: vista pública sin bruto, duplicados y CSV dañado no habilitan una importación", (t) => {
  const q = fixture(t).repo.qrPayments;
  assert.throws(
    () => q.importReleases(extended.split(";").slice(0, 7).join(";")),
    /GROSS_AMOUNT/,
  );
  assert.throws(() => q.importReleases(head + ";date"), /duplicad/);
  assert.throws(() => q.importReleases(head + '\n"sin cierre'), /comillas/);
  assert.throws(
    () => q.importReleases(head + '\n"1"x;2;3;4;5;6;7;8'),
    /comillas/,
  );
  assert.throws(() => q.importReleases(head + "\n1;2"), /fila/i);
  assert.throws(() => q.importReleases("á".repeat(2_500_001)), /5 MB/);
  const empty = q.importReleases(head);
  assert.equal(
    empty.matched + empty.skipped + empty.excluded + empty.review,
    0,
  );
});
