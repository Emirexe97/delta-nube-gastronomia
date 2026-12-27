import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { WaiterRelay } from "../dist/waiter-relay.js";

const token = () => randomBytes(32).toString("base64url");
const id = () => randomBytes(18).toString("base64url");

async function fixture(t) {
  const terminalToken = token();
  let relay;
  const server = createServer((req, res) => {
    relay
      .handle(
        req,
        res,
        new URL(req.url, `http://${req.headers.host}`).pathname,
        req.method,
      )
      .catch((e) => {
        res.writeHead(e.status || 500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: e.code || e.message }));
      });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  relay = new WaiterRelay(
    (key) =>
      key === terminalToken
        ? {
            storeId: "shop",
            role: "receive",
            receiveInstallationId: "register1",
          }
        : undefined,
    origin,
    "<html>waiter</html>",
  );
  t.after(async () => {
    relay.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  const call = async (path, { body, auth, challenge, cookie, cash } = {}) => {
    const target =
      path === "/cashier" || path === "/cashier/"
        ? origin + path
        : origin + "/v1/waiter" + path;
    const r = await fetch(target, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        origin,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
        ...(challenge ? { "x-waiter-challenge": challenge } : {}),
        ...(cookie ? { cookie } : {}),
        ...(cash === undefined ? {} : { "x-pos-cash-session": cash }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const contentType = r.headers.get("content-type") || "";
    return {
      status: r.status,
      body: contentType.includes("json") ? await r.json() : await r.text(),
      headers: r.headers,
      setCookie: r.headers.get("set-cookie"),
    };
  };
  const terminal = async (path, { body, cash } = {}) => {
    const r = await fetch(origin + "/v1/waiter/terminal" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        authorization: `Bearer ${terminalToken}`,
        "x-pos-installation": "register1",
        ...(cash === undefined ? {} : { "x-pos-cash-session": cash }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, json: await r.json() };
  };
  const pair = async () => {
    const challengeId = token();
    const invite = await terminal("/../invitations", { body: { challengeId } });
    assert.equal(invite.status, 201);
    const queued = await call("/pair", {
      body: {
        tenantId: "shop",
        terminalId: "register1",
        challengeId,
        pin: "1234",
      },
    });
    assert.equal(queued.status, 202);
    const sessionToken = token();
    assert.equal(
      (
        await terminal(`/requests/${queued.body.requestId}/response`, {
          body: {
            result: {
              sessionToken,
              expiresAt: null,
              validUntil: "CASH_CLOSE",
              cashSessionId: "cash1",
            },
          },
        })
      ).status,
      200,
    );
    const receipt = await call(`/pair/${queued.body.requestId}`, {
      challenge: challengeId,
    });
    return { sessionToken, cookie: receipt.setCookie?.split(";")[0] };
  };
  const rpc = (auth, requestId, method, params = {}) =>
    call("/rpc", { auth, body: { requestId, method, params } });
  const poll = (cash = "cash1") => terminal("/requests", { cash });
  const respond = (requestId, result) =>
    terminal(`/requests/${requestId}/response`, { body: { result } });
  const finishRpc = async (auth, method, params, result, requestId = id()) => {
    const queued = await rpc(auth, requestId, method, params);
    assert.equal(queued.status, 202);
    const requests = await poll();
    const current = requests.json.requests.find(
      (x) => x.requestId === queued.body.requestId,
    );
    assert.ok(current, `${method} was queued for the paired register`);
    assert.equal(current.method, method);
    await respond(current.requestId, result);
    const completed = await call(`/requests/${current.requestId}`, { auth });
    assert.equal(completed.status, 200);
    assert.equal(completed.body.status, "completed");
    return { ...completed, requestId: current.requestId };
  };
  return { call, pair, poll, rpc, terminal, finishRpc, relay };
}

test("both edge configurations route cashier QR links to the staff service", async () => {
  for (const file of ["Caddyfile.waiter", "Caddyfile.example"]) {
    const config = await readFile(
      new URL("../../../docker/web-sites/" + file, import.meta.url),
      "utf8",
    );
    const staff = config.match(
      /^pedidos\.deltanubeweb\.com\s*\{([\s\S]*?)^\}/m,
    )?.[1];
    assert.ok(staff, file);
    const paths = staff.match(/@waiter\s+path\s+([^\r\n]+)/)?.[1].split(/\s+/);
    for (const route of [
      "/cashier",
      "/cashier/",
      "/waiter",
      "/waiter/",
      "/v1/waiter/*",
      "/v1/waiter-connections",
    ])
      assert.ok(paths?.includes(route), file + " missing " + route);
    assert.match(
      staff,
      /handle @waiter\s*\{\s*reverse_proxy gastronomy-waiter-api:8098\s*\}/,
    );
  }
});

test("cashier page is served with a restrictive CSP and only cashier RPC names", async (t) => {
  const f = await fixture(t);
  const page = await f.call("/cashier");
  assert.equal(page.status, 200);
  const withSlash = await f.call("/cashier/");
  assert.equal(withSlash.status, 200);
  assert.equal(withSlash.body, page.body);
  assert.match(page.headers.get("content-type"), /text\/html/);
  const csp = page.headers.get("content-security-policy");
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /script-src 'self' 'sha256-/);
  assert.doesNotMatch(csp, /unsafe-eval|https?:\/\//);
  assert.match(page.body, /cashier\.getState/);
  assert.match(page.body, /cashier\.getTables/);
  assert.match(page.body, /cashier\.getCheckout/);
  assert.match(page.body, /cashier\.getMenu/);
  assert.match(page.body, /cashier\.getCustomers/);
  assert.match(page.body, /cashier\.command/);
});

test("cashier pairing issues HttpOnly cookie and supports approved cashier methods with idempotent RPC receipts", async (t) => {
  const f = await fixture(t);
  const paired = await f.pair();
  assert.ok(paired.cookie);
  const session = await f.call("/session", { cookie: paired.cookie });
  assert.equal(session.status, 200);
  assert.deepEqual(session.body, {
    tenantId: "shop",
    terminalId: "register1",
    cashSessionId: "cash1",
  });

  const state = await f.finishRpc(
    paired.sessionToken,
    "cashier.getState",
    { offset: 0 },
    {
      orders: [],
      nextOffset: null,
      cashier: { name: "Caja" },
      expiresAt: null,
      validUntil: "CASH_CLOSE",
      cashSessionId: "cash1",
    },
  );
  assert.match(state.setCookie || "", /HttpOnly/);
  await f.finishRpc(
    paired.sessionToken,
    "cashier.getCheckout",
    { orderId: "order-1" },
    { orderId: "order-1", balanceMinor: 1500, methods: [{ code: "CASH", name: "Efectivo" }] },
  );
  await f.finishRpc(
    paired.sessionToken,
    "cashier.getTables",
    {},
    { tables: [], waiters: [], canPrint: false },
  );
  await f.finishRpc(
    paired.sessionToken,
    "cashier.getMenu",
    { offset: 0 },
    { products: [], modifiers: [], nextOffset: null },
  );
  await f.finishRpc(
    paired.sessionToken,
    "cashier.getCustomers",
    { phone: "5555" },
    { customers: [] },
  );
  const commandRequestId = id();
  const command = await f.rpc(
    paired.sessionToken,
    commandRequestId,
    "cashier.command",
    { action: "CREATE", type: "TAKEAWAY", requestId: commandRequestId },
  );
  assert.equal(command.status, 202);
  const duplicate = await f.rpc(
    paired.sessionToken,
    commandRequestId,
    "cashier.command",
    { action: "CREATE", type: "TAKEAWAY", requestId: commandRequestId },
  );
  assert.equal(duplicate.status, 202);
  assert.equal(duplicate.body.requestId, command.body.requestId);
  assert.equal(
    (
      await f.rpc(paired.sessionToken, commandRequestId, "cashier.command", {
        action: "CREATE",
        type: "DELIVERY",
        requestId: commandRequestId,
      })
    ).status,
    409,
  );
  const requests = await f.poll();
  const queued = requests.json.requests.find(
    (x) => x.requestId === command.body.requestId,
  );
  assert.equal(queued.method, "cashier.command");
  await f.terminal(`/requests/${queued.requestId}/response`, {
    body: {
      result: { orderId: "order-1", revision: 1, order: { id: "order-1" } },
    },
  });
  const receipt = await f.call(`/requests/${queued.requestId}`, {
    auth: paired.sessionToken,
  });
  assert.deepEqual(receipt.body, {
    status: "completed",
    result: { orderId: "order-1", revision: 1, order: { id: "order-1" } },
  });
});

test("cashier RPC rejects unapproved methods and revokes the session when the shift changes", async (t) => {
  const f = await fixture(t);
  const paired = await f.pair();
  assert.equal(
    (await f.rpc(paired.sessionToken, id(), "cashier.payOrder", {})).status,
    400,
  );
  assert.equal(
    (await f.rpc(paired.sessionToken, id(), "waiter.submitBatch", {})).status,
    202,
  );
  await f.poll("different-shift");
  assert.equal(
    (await f.rpc(paired.sessionToken, id(), "cashier.getState", {})).status,
    401,
  );
});


test("cashier QR only accepts START CHECK CANCEL and releases delivered polling receipts under pressure", async (t) => {
  const f = await fixture(t);
  const { sessionToken } = await f.pair();
  await f.finishRpc(sessionToken, "cashier.getRefunds", {}, { refunds: [] });
  for (const action of ["START", "CHECK", "CANCEL"]) {
    const result = await f.finishRpc(sessionToken, "cashier.qr", { action }, { ok: true });
    const receipt = f.relay.requests.get(result.requestId);
    assert.equal(Boolean(receipt.readDelivered), action === "CHECK");
    assert.equal(receipt.params, null);
  }
  for (const action of ["OTHER", "check", null, 1]) {
    assert.equal((await f.rpc(sessionToken, id(), "cashier.qr", { action })).status, 400);
  }
  assert.equal((await f.rpc(sessionToken, id(), "cashier.qr", {})).status, 400);
});

test("refund PIN attempts are bounded per session and never retained in receipts or errors", async (t) => {
  const f = await fixture(t);
  const { sessionToken } = await f.pair();
  const requestId = id();
  const business = { action: "REFUND", paymentId: "payment-1", requestId: "business-1", reason: "Error" };
  const first = await f.rpc(sessionToken, requestId, "cashier.command", { ...business, authorizerPin: "1234" });
  assert.equal(first.status, 202);
  const pending = (await f.poll()).json.requests.find(x => x.requestId === first.body.requestId);
  assert.equal(pending.params.authorizerPin, "1234");
  const duplicate = await f.rpc(sessionToken, requestId, "cashier.command", business);
  assert.equal(duplicate.body.requestId, first.body.requestId);
  assert.equal((await f.rpc(sessionToken, requestId, "cashier.command", { ...business, reason: "Otro" })).status, 409);
  await f.terminal(`/requests/${first.body.requestId}/response`, {
    body: { error: { code: "rejected", message: "PIN 1234 incorrecto" } },
  });
  const receipt = await f.call(`/requests/${first.body.requestId}`, { auth: sessionToken });
  assert.equal(receipt.body.error.code, "rejected");
  assert.doesNotMatch(JSON.stringify(receipt.body), /1234/);
  assert.equal(f.relay.requests.get(first.body.requestId).params, null);
  assert.equal((await f.rpc(sessionToken, requestId, "cashier.command", business)).status, 202);
  for (let i = 0; i < 4; i++) {
    assert.equal((await f.rpc(sessionToken, id(), "cashier.command", { ...business, authorizerPin: "0000" })).status, 202);
  }
  const limited = await f.rpc(sessionToken, id(), "cashier.command", { ...business, authorizerPin: "9999" });
  assert.equal(limited.status, 429);
  assert.doesNotMatch(JSON.stringify(limited.body), /9999/);
  assert.equal((await f.rpc(sessionToken, requestId, "cashier.command", business)).status, 202);
  const other = await f.pair();
  assert.equal((await f.rpc(other.sessionToken, id(), "cashier.command", { ...business, authorizerPin: "0000" })).status, 202);
});
