import { test } from "node:test";
import assert from "node:assert/strict";
import type { QrLedger, QrRow, QrResult } from "@gastronomy/database";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { MercadoPagoQr, parseQrOrder } from "./mercado-pago-qr.ts";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { operatorPermission } from "./operator-permissions.ts";

const row: QrRow = {
  id: "0a1c6371-aa69-4a6c-b115-f98f6a8b3af4",
  orderId: "local",
  version: 1,
  amountMinor: 1050,
  sandbox: 0,
  number: 10,
  sessionId: "session",
  actorId: "cashier",
  posId: "LOCAL",
  sellerId: "123",
  state: "PENDING",
  createdAt: "2026-01-01T00:00:00Z",
  remoteId: "ORD123456",
  qrData: null,
  paymentRef: null,
  releasedAt: null,
  netMinor: null,
};
const payment = {
  id: "PAY123456",
  amount: "10.50",
  status: "processed",
  status_detail: "accredited",
  paid_amount: "10.50",
  reference_id: "123456",
};
const reply = {
  id: "ORD123456",
  type: "qr",
  user_id: 123,
  country_code: "ARG",
  currency: "ARS",
  external_reference: row.id,
  total_amount: "10.50",
  config: { qr: { mode: "dynamic", external_pos_id: "LOCAL" } },
  status: "processed",
  status_detail: "accredited",
  transactions: { payments: [payment] },
};
test("valida la identidad completa de la orden y la única transacción acreditada en centavos", () => {
  assert.deepEqual(parseQrOrder(reply, row), {
    remoteId: row.remoteId,
    state: "PAID",
    transactionId: payment.id,
    paymentRef: "123456",
  });
  for (const patch of [
    { id: "ORD888888" },
    { type: "point" },
    { user_id: 456 },
    { external_reference: "otra" },
    { total_amount: "10.501" },
    { currency: "USD" },
    { country_code: "BRA" },
    { live_mode: false },
    { config: { qr: { mode: "static", external_pos_id: "LOCAL" } } },
    { config: { qr: { mode: "dynamic", external_pos_id: "OTRA" } } },
    { status: "created" },
    { status_detail: "pending" },
    { transactions: { payments: [payment, payment] } },
  ]) {
    assert.throws(() => parseQrOrder({ ...reply, ...patch }, row));
  }
  for (const patch of [
    { id: "" },
    { amount: "10.49" },
    { paid_amount: "10.40" },
    { refunded_amount: "1.00" },
    { status: "created" },
    { status_detail: "pending" },
    { reference_id: "bad" },
  ]) {
    assert.throws(() =>
      parseQrOrder(
        { ...reply, transactions: { payments: [{ ...payment, ...patch }] } },
        row,
      ),
    );
  }
});
test("una cancelación no libera el pedido si el pago ya se acreditó", () => {
  const canceled = { ...reply, status: "canceled", status_detail: "canceled" };
  assert.throws(() => parseQrOrder(canceled, row));
  for (const state of ["expired", "canceled"]) {
    const terminal = {
      ...canceled,
      status: state,
      status_detail: state,
      transactions: {
        payments: [
          {
            amount: "10.5",
            status: state,
            status_detail: state === "expired" ? state : "canceled_by_api",
          },
        ],
      },
    };
    assert.equal(parseQrOrder(terminal, row).state, state.toUpperCase());
  }
});

test("si el pago gana la carrera con cancelar y se corta la consulta, acredita una sola vez al reconectar", async () => {
  const cfg = {
    enabled: true,
    test: false,
    posId: row.posId,
    sellerId: row.sellerId,
    cipher: "ZmFrZQ==",
  };
  let saved = { ...row };
  const applied: QrResult[] = [];
  const ledger = {
    get: () => saved,
    config: () => cfg,
    apply: (_target: unknown, result: QrResult) => {
      applied.push(result);
      saved = { ...saved, state: result.state };
      return saved;
    },
    toIntent: (value: QrRow) => ({ ...value, test: false }),
  } as unknown as QrLedger;
  const calls: string[] = [];
  const qr = new MercadoPagoQr(
    () => ledger,
    {
      isAvailable: () => true,
      encryptString: () => Buffer.alloc(0),
      decryptString: () => JSON.stringify({ ...cfg, token: "synthetic" }),
    },
    async () => "",
    async (input, init) => {
      calls.push(init?.method + " " + new URL(String(input)).pathname);
      if (calls.length === 1)
        return Response.json(
          { error: "order_already_processed" },
          { status: 409 },
        );
      if (calls.length === 2) throw Error("Conexión interrumpida");
      return Response.json(reply);
    },
  );
  const target = { orderId: row.orderId, intentId: row.id };
  await assert.rejects(qr.check(target, true), /no confirmó/);
  assert.equal(saved.state, "PENDING");
  assert.equal(applied.length, 0);
  assert.equal((await qr.check(target)).state, "PAID");
  assert.equal((await qr.check(target, true)).state, "PAID");
  assert.deepEqual(applied, [
    {
      state: "PAID",
      remoteId: row.remoteId,
      transactionId: payment.id,
      paymentRef: payment.reference_id,
    },
  ]);
  assert.deepEqual(calls, [
    "POST /v1/orders/ORD123456/cancel",
    "GET /v1/orders/ORD123456",
    "GET /v1/orders/ORD123456",
  ]);
});

test("no se reserva el saldo sin poder confirmar la cuenta; errores no revelan credenciales", async () => {
  const cfg = {
    enabled: true,
    test: true,
    posId: row.posId,
    sellerId: row.sellerId,
    cipher: "ZmFrZQ==",
  };
  let reserved = false;
  const ledger = {
    config: () => cfg,
    reserve: () => {
      reserved = true;
    },
  } as unknown as QrLedger;
  const storage = {
    isAvailable: () => true,
    encryptString: () => Buffer.from("fake"),
    decryptString: () => JSON.stringify({ ...cfg, token: "not-a-token" }),
  };
  const qr = new MercadoPagoQr(
    () => ledger,
    storage,
    async () => "",
    async () => {
      throw Error("not-a-token");
    },
  );
  await assert.rejects(
    qr.start({
      orderId: row.orderId,
      amountMinor: row.amountMinor,
      version: 1,
      test: true,
    }),
    (e) =>
      e instanceof Error &&
      e.message.includes("Internet") &&
      !e.message.includes("not-a-token"),
  );
  assert.equal(reserved, false);
});
test("tras diez minutos sin ID no reenvía un POST y una referencia ajena nunca permite cancelar", async () => {
  const cfg = {
    enabled: true,
    test: false,
    posId: row.posId,
    sellerId: row.sellerId,
    cipher: "ZmFrZQ==",
  };
  const ledger = {
    config: () => cfg,
    get: () => ({
      ...row,
      state: "CREATING",
      remoteId: null,
      createdAt: new Date(Date.now() - 601000).toISOString(),
    }),
  } as unknown as QrLedger;
  const storage = {
    isAvailable: () => true,
    encryptString: () => Buffer.from("fake"),
    decryptString: () => JSON.stringify({ ...cfg, token: "not-a-token" }),
  };
  const called: string[] = [];
  const qr = new MercadoPagoQr(
    () => ledger,
    storage,
    async () => "",
    async (_, init) => {
      called.push(String(init?.method));
      return Response.json(reply);
    },
  );
  const target = { orderId: row.orderId, intentId: row.id };
  await assert.rejects(qr.check(target), /ID de orden original/);
  await assert.rejects(
    qr.check({ ...target, recoverId: "ORD999999" }, true),
    /Consultá/,
  );
  assert.equal(called.length, 0);
  await assert.rejects(
    qr.check({ ...target, recoverId: "ORD999999" }),
    /no coincide/,
  );
  assert.deepEqual(called, ["GET"]);
});
test("la caja solo opera el cobro; la vinculación, historial y reporte requieren configuración", () => {
  for (const key of ["configureQr", "qrPanel", "importQrReleases"])
    assert.equal(operatorPermission(key), "settings.manage");
  for (const key of ["startQr", "activeQr", "checkQr", "cancelQr"])
    assert.equal(operatorPermission(key), "payments.collect");
});
