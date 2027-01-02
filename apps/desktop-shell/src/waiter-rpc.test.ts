import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node test runner loads .ts directly
import { handleWaiterRequest } from "./waiter-rpc.ts";
// @ts-expect-error Node test runner loads .ts directly
import { WaiterRequestError } from "./waiter-relay.ts";

const request = (lines: unknown[]) => ({
  requestId: "r".repeat(16),
  kind: "rpc" as const,
  method: "waiter.submitBatch",
  sessionId: "s".repeat(32),
  expiresAt: Date.now() + 10_000,
  params: { requestId: "b".repeat(16), tableId: "table-1", expectedOrderId: null, lines },
});
const line = (extra: Record<string, unknown> = {}) => ({ lineId: "line-1234", productId: "pizza-a", quantity: 1, ...extra });
const pairRequest = {
  requestId: "p".repeat(16),
  kind: "pair" as const,
  method: "waiter.pair",
  expiresAt: Date.now() + 10_000,
  params: { challengeId: "c".repeat(32), pin: "1234" },
};

test("cajero QR: sólo admite monto y versión o una referencia local; no expone datos del proveedor", async () => {
  const ledger = { scoped: true };
  const repo = { cashierQrLedger(token: string, order: string, intent?: string) {
    assert.equal(token, "s".repeat(32));
    assert.equal(order, "order-1");
    if (intent) assert.equal(intent, "intent-1");
    return ledger;
  } } as any;
  const intent = {
    id: "intent-1", orderId: "order-1", number: 21, amountMinor: 5100, test: false, state: "PENDING",
    remoteId: "secret", paymentRef: "secret", sellerId: "secret", netMinor: 5000, qrImage: "data:image/png;base64,AA==",
  };
  let calls = 0;
  const qr = {
    async start(input: unknown, source: unknown) {
      calls++;
      assert.equal(source, ledger);
      assert.deepEqual(input, { orderId: "order-1", amountMinor: 5100, version: 7, test: false });
      return intent;
    },
    async check(input: unknown, cancel: boolean, source: unknown) {
      calls++;
      assert.equal(source, ledger);
      assert.deepEqual(input, { orderId: "order-1", intentId: "intent-1" });
      if (cancel) throw Error("secret");
      return intent;
    },
  } as any;
  const run = async (params: Record<string, unknown>) =>
    handleWaiterRequest(repo, { ...request([]), method: "cashier.qr", params }, () => {}, qr);
  const start = { action: "START", orderId: "order-1", expectedBalanceMinor: 5100, expectedVersion: 7, test: false };
  const check = { action: "CHECK", orderId: "order-1", intentId: "intent-1" };
  for (const params of [start, check]) {
    assert.deepEqual(await run(params), {
      id: "intent-1", orderId: "order-1", number: 21, amountMinor: 5100, test: false, state: "PENDING", qrImage: intent.qrImage,
    });
  }
  for (const params of [{ ...start, token: "evil" }, { ...start, test: 0 }, { ...check, recoverId: "ORD000000" },
    { ...check, action: "PAID" }, { ...check, state: "PAID" }, { ...check, intentId: "" }])
    await assert.rejects(run(params), (e: unknown) => e instanceof WaiterRequestError && e.code === "invalid_request");
  await assert.rejects(run({ ...check, action: "CANCEL" }),
    (e: unknown) => e instanceof WaiterRequestError && e.code === "rejected" && !e.message.includes("secret"));
  assert.equal(calls, 3);
});

test("pair resume metadata is separate from public input and uses the relay request ID", () => {
  const nonce = "a".repeat(64);
  const repo = { pairWaiterSession(input: unknown, internal: unknown) {
    assert.deepEqual(input, { challengeId: pairRequest.params.challengeId, pin: "1234" });
    assert.deepEqual(internal, { pairNonce: nonce, requestId: pairRequest.requestId });
    return "paired";
  } } as any;
  assert.equal(handleWaiterRequest(repo, { ...pairRequest, params: {
    ...pairRequest.params, pairNonce: nonce, requestId: "untrusted-inner-id",
  } }, () => {}), "paired");
  repo.pairWaiterSession = (input: unknown, internal: unknown) => {
    assert.deepEqual(input, pairRequest.params);
    assert.equal(internal, undefined);
  };
  for (const pairNonce of ["bad", 123, null])
    handleWaiterRequest(repo, { ...pairRequest, params: { ...pairRequest.params, pairNonce } }, () => {});
});

test("heartbeat accepts only bounded reports and delegates session validation", () => {
  const rpc = { ...request([]), method: "waiter.heartbeat", params: { pendingCount: 3, lastIssue: "timeout" } };
  const repo = { recordWaiterHeartbeat(token: string, report: unknown) {
    assert.equal(token, rpc.sessionId);
    assert.deepEqual(report, rpc.params);
    return { cashSessionId: "cash", waiterId: "waiter", serverNow: "now" };
  } } as any;
  assert.deepEqual(handleWaiterRequest(repo, rpc, () => {}), { cashSessionId: "cash", waiterId: "waiter", serverNow: "now" });
  for (const params of [{ pendingCount: -1 }, { pendingCount: 10001 }, { pendingCount: 1, lastIssue: "private" },
    { pendingCount: 1, lastIssueAt: "now" }]) {
    assert.throws(() => handleWaiterRequest(repo, { ...rpc, params }, () => {}),
      (e: unknown) => e instanceof WaiterRequestError && e.code === "invalid_request");
  }
});

test("cajero despacha cada documento de mesa o pedido una sola vez según el recibo del POS", () => {
  const jobs: string[] = [];
  for (const [action, kind] of [["TABLE_PRINT", "KITCHEN_ORDER"], ["TABLE_PRINT", "CUSTOMER_BILL"], ["ORDER_PRINT", "CUSTOMER_BILL"]] as const) {
    const rpc = { ...request([]), method: "cashier.command", params: {
      action, requestId: "p".repeat(16),
      ...(action === "TABLE_PRINT" ? { tableId: "table-1", expectedOrderId: "order-1" } : { orderId: "order-1" }),
      expectedVersion: 3, kind,
    } };
    let created = true;
    const repo = { submitCashierCommand(token: string, params: unknown) {
      assert.equal(token, rpc.sessionId);
      assert.deepEqual(params, rpc.params);
      return { orderId: "order-1", created, printJobId: "job-1", printKind: kind };
    } } as any;
    const send = () => handleWaiterRequest(repo, rpc, (id, document) => jobs.push(id + ":" + document));
    send();
    created = false;
    send();
  }
  assert.deepEqual(jobs, ["job-1:KITCHEN_ORDER", "job-1:CUSTOMER_BILL", "job-1:CUSTOMER_BILL"]);
});

test("individual receipt RPC checks IDs, dispatches once and hides internal payment errors", () => {
  const rpc = { ...request([]), method: "waiter.tablePayment", params: {
    requestId: "p".repeat(16), orderId: "order-1", tableId: "table-1", action: "PRINT", paymentId: "payment-1",
  } };
  const jobs: string[] = [];
  const dispatch = (job: string, kind: string) => {
    assert.equal(kind, "CUSTOMER_BILL");
    jobs.push(job);
  };
  let tries = 0;
  const repo = { submitWaiterTablePayment(token: string, params: unknown) {
    assert.equal(token, rpc.sessionId);
    assert.deepEqual(params, rpc.params);
    return { created: ++tries === 1, printJobId: "job-1", paymentId: "payment-1" };
  } } as any;
  assert.throws(() => handleWaiterRequest(repo, { ...rpc, params: { ...rpc.params, orderId: "" } }, dispatch),
    (e: unknown) => e instanceof WaiterRequestError && e.code === "invalid_request");
  handleWaiterRequest(repo, rpc, dispatch);
  handleWaiterRequest(repo, rpc, dispatch);
  assert.deepEqual(jobs, ["job-1"]);
  repo.submitWaiterTablePayment = () => { throw new Error("SQLITE_CONSTRAINT: confidential internal detail"); };
  assert.throws(() => handleWaiterRequest(repo, rpc, dispatch),
    (e: unknown) => e instanceof WaiterRequestError && e.code === "rejected" && !e.message.includes("confidential"));
});

test("pairing exposes safe PIN and expired-QR errors without leaking repository messages", () => {
  const run = (message: string) => handleWaiterRequest({
    pairWaiterSession: () => { throw new Error(message); },
  } as any, pairRequest, () => {});

  assert.throws(() => run("PIN de mozo incorrecto."), (e: unknown) =>
    e instanceof WaiterRequestError && e.code === "invalid_pin" && e.message === "El PIN del mozo es incorrecto.");
  for (const message of [
    "El QR venció o fue bloqueado. Generá uno nuevo en la caja.",
    "El QR pertenece a otro turno.",
  ]) {
    assert.throws(() => run(message), (e: unknown) =>
      e instanceof WaiterRequestError && e.code === "pairing_expired" && !e.message.includes(message));
  }
  assert.throws(() => run("SQLITE_CONSTRAINT: confidential internal detail"), (e: unknown) =>
    e instanceof WaiterRequestError && e.code === "pair_failed" && !e.message.includes("confidential"));
});

test("an order from another shift is rejected without invalidating the waiter session", () => {
  const oldOrder = new Error("El pedido pertenece a otro turno de caja.");
  const repo = { getWaiterTable: () => { throw oldOrder; } } as any;
  const lookup = { ...request([line()]), method: "waiter.getTable", params: { tableId: "table-1" } };
  assert.throws(() => handleWaiterRequest(repo, lookup, () => {}), (error: unknown) =>
    error instanceof WaiterRequestError && error.code === "rejected" && error.message === oldOrder.message,
  );

  const revoked = Object.assign(new Error("La sesión de mozo venció o fue revocada."),
    { code: "waiter_session_invalid" });
  repo.getWaiterTable = () => { throw revoked; };
  assert.throws(() => handleWaiterRequest(repo, lookup, () => {}), (error: unknown) =>
    error instanceof WaiterRequestError && error.code === "unauthorized",
  );
});

test("waiter RPC preserves optional second half and classifies pizza validation as rejected", () => {
  let submitted: any;
  const repo = {
    submitWaiterBatch: (_token: string, batch: unknown) => { submitted = batch; return { created: false }; },
  } as any;
  handleWaiterRequest(repo, request([line({ secondProductId: "pizza-b", note: "sin aceitunas" })]), () => {});
  assert.equal(submitted.lines[0].secondProductId, "pizza-b");
  assert.equal(submitted.lines[0].note, "sin aceitunas");
  assert.equal("secondProductId" in submitted.lines[0], true);

  const invalid = request([line({ secondProductId: "bad id" })]);
  assert.throws(() => handleWaiterRequest(repo, invalid, () => {}), (e: unknown) => e instanceof WaiterRequestError && e.code === "invalid_batch");

  const rejectingRepo = { submitWaiterBatch: () => { throw new Error("La pizza no es elegible para mitad y mitad."); } } as any;
  assert.throws(() => handleWaiterRequest(rejectingRepo, request([line()]), () => {}), (e: unknown) => e instanceof WaiterRequestError && e.code === "rejected");
});

test("waiter RPC forwards print mode, table reads, and dispatches successful reprints", () => {
  let batch: any;
  let tableInput: any;
  let reprintInput: any;
  const dispatched: string[] = [];
  const repo = {
    submitWaiterBatch: (_token: string, input: unknown) => { batch = input; return { created: false }; },
    getWaiterTable: (_token: string, input: unknown) => { tableInput = input; return { tableId: "table-1" }; },
    reprintWaiterTable: (_token: string, input: unknown) => { reprintInput = input; return { created: true, printJobId: "job-1" }; },
  } as any;
  const req = request([line()]);
  (req.params as Record<string, unknown>).printMode = "ADDED";
  handleWaiterRequest(repo, req, (jobId) => dispatched.push(jobId));
  assert.equal(batch.printMode, "ADDED");
  assert.deepEqual(handleWaiterRequest(repo, { ...req, method: "waiter.getTable", params: { tableId: "table-1" } }, () => {}), { tableId: "table-1" });
  assert.deepEqual(tableInput, { tableId: "table-1" });
  const reprint = { ...req, method: "waiter.reprintTable", params: { tableId: "table-1", orderId: "order-1", requestId: "x".repeat(16), scope: "FULL" } };
  assert.deepEqual(handleWaiterRequest(repo, reprint, (jobId) => dispatched.push(jobId)), { created: true, printJobId: "job-1" });
  assert.deepEqual(reprintInput, { tableId: "table-1", orderId: "order-1", requestId: "x".repeat(16), scope: "FULL" });
  assert.deepEqual(dispatched, ["job-1"]);
});

test("new batch can return its authorized table without another round trip or changing the receipt on failure", () => {
  const req = request([line()]);
  const receipt = { created: true, orderId: "order-1", status: "QUEUED", printJobId: "job" };
  const table = { tableId: "table-1", orderId: "order-1", items: [] };
  const run = (getWaiterTable: () => unknown, result = receipt) =>
    handleWaiterRequest({ submitWaiterBatch: () => result, getWaiterTable } as any, req, () => {});
  assert.deepEqual(run(() => table), { ...receipt, table });
  assert.deepEqual(run(() => { throw new Error("closed"); }), receipt);
  assert.deepEqual(run(() => ({ ...table, orderId: "other" })), receipt);
  assert.deepEqual(run(() => ({ ...table, items: ["x".repeat(512 * 1024)] })), receipt);
  const duplicate = { ...receipt, created: false };
  assert.deepEqual(run(() => table, duplicate), duplicate);
});

test("waiter RPC rejects invalid print modes and reprint scopes", () => {
  const repo = { submitWaiterBatch: () => ({ created: false }), reprintWaiterTable: () => ({ created: false }) } as any;
  const invalidBatch = request([line()]);
  (invalidBatch.params as Record<string, unknown>).printMode = "UNKNOWN";
  assert.throws(() => handleWaiterRequest(repo, invalidBatch, () => {}), (e: unknown) => e instanceof WaiterRequestError && e.code === "invalid_batch");
  const invalidReprint = { ...invalidBatch, method: "waiter.reprintTable", params: { tableId: "table-1", orderId: "order-1", requestId: "x".repeat(16), scope: "ALL" } };
  assert.throws(() => handleWaiterRequest(repo, invalidReprint, () => {}), (e: unknown) => e instanceof WaiterRequestError && e.code === "invalid_request");
});
