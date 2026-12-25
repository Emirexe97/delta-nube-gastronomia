import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { WaiterRelay } from '../dist/waiter-relay.js';

const token = () => randomBytes(32).toString('base64url');
async function fixture(t, db) {
  const terminals = [token(), token()];
  let relay;
  const server = createServer((req, res) => {
    relay.handle(req, res, new URL(req.url, `http://${req.headers.host}`).pathname, req.method)
      .catch(e => { res.writeHead(e.status || 500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.code || e.message })); });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const start = () => new WaiterRelay(key => {
    const i = terminals.indexOf(key);
    return i < 0 ? undefined : { storeId: 'shop', role: 'receive', receiveInstallationId: `terminal${i}` };
  }, origin, '<html></html>', db);
  relay = start();
  t.after(async () => { relay.close(); await new Promise(r => server.close(r)); });
  const call = async (path, { body, auth, terminal, cash, challenge, cookie, mode, invitation, recover, site = origin } = {}) => {
    const r = await fetch(origin + '/v1/waiter' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(site ? { origin: site } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(recover ? { 'x-waiter-recovery': 'v1' } : {}),
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
        ...(terminal === undefined ? {} : { 'x-pos-installation': `terminal${terminal}` }),
        ...(cash === undefined ? {} : { 'x-pos-cash-session': cash }),
        ...(challenge ? { 'x-waiter-challenge': challenge } : {}),
        ...(mode ? { 'x-staff-mode': mode } : {}),
        ...(invitation ? { 'x-waiter-invitation': invitation } : {}),
        ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, json: await r.json(), setCookie: r.headers.get('set-cookie') };
  };
  const respond = (id, terminal, body) => call(`/terminal/requests/${id}/response`, { terminal, auth: terminals[terminal], body });
  const pair = async (result = {}, terminal = 0, mode = 'waiter', recover = false) => {
    const challenge = token(), sessionToken = token();
    assert.equal((await call('/invitations', { terminal, auth: terminals[terminal], body: { challengeId: challenge } })).status, 201);
    const queued = await call('/pair', { mode, body: { tenantId: 'shop', terminalId: `terminal${terminal}`, challengeId: challenge, pin: '1234' } });
    assert.equal(queued.status, 202);
    assert.equal((await respond(queued.json.requestId, terminal, { result: { sessionToken, expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1', ...result } })).status, 200);
    const receipt = await call(`/pair/${queued.json.requestId}`, { challenge, mode, recover });
    return { sessionToken, receipt: receipt.json, cookie: receipt.setCookie?.split(';')[0],
      invitation: createHash('sha256').update(challenge).digest('hex') };
  };
  const rpc = (auth) => call('/rpc', { auth, body: { requestId: token(), method: 'waiter.getState', params: {} } });
  const poll = (terminal = 0, cash) => call('/terminal/requests', { terminal, auth: terminals[terminal], cash });
  return { call, pair, rpc, poll, respond, restart() { relay.close(); relay = start(); } };
}

function recovery(f, paired) {
  const { id, ticket, secret } = paired.receipt.recovery;
  const challenge = options => f.call('/recovery/challenge', { mode: 'waiter', body: { id }, ...options });
  const redeem = (body, options) => f.call('/recovery', { mode: 'waiter', body, ...options });
  const sign = async () => {
    const { nonce } = (await challenge()).json;
    assert.match(nonce, /^[a-f0-9]{64}$/);
    const proof = createHmac('sha256', Buffer.from(secret, 'base64')).update('waiter-recovery-v1:' + nonce).digest('hex');
    return { id, ticket, nonce, proof };
  };
  return { challenge, redeem, sign };
}

test('only a one-use proof restores the original HttpOnly cookie after a relay restart, without enqueuing an RPC', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const f = await fixture(t, db);
  const a = await f.pair({}, 0, 'waiter', true);
  const r = recovery(f, a);
  const rows = JSON.stringify(db.prepare('SELECT * FROM waiter_relay_sessions').all());
  for (const value of [a.sessionToken, a.receipt.recovery.secret, a.receipt.recovery.ticket]) assert.ok(!rows.includes(value));
  const beforeRestart = await r.sign();
  f.restart();
  assert.equal((await r.redeem(beforeRestart)).status, 409);
  const proof = await r.sign();
  const success = await r.redeem(proof);
  assert.equal(success.status, 200);
  assert.deepEqual(success.json, { restored: true });
  assert.equal(success.setCookie.split(';')[0], a.cookie);
  assert.match(success.setCookie, /HttpOnly; SameSite=Strict/);
  assert.equal((await r.redeem(proof)).status, 409);
  assert.equal((await f.poll()).json.requests.length, 0);
  const last = await r.sign();
  await f.poll(0, '');
  assert.equal((await r.redeem(last)).status, 401);
  f.restart();
  assert.equal((await r.challenge()).status, 401);
});

test('recovery rejects invalid proof, mismatched receipt, expired challenge, another cookie, origin or role', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = await fixture(t);
  const a = await f.pair({}, 0, 'waiter', true);
  const b = await f.pair({}, 1, 'waiter', true);
  const r = recovery(f, a);
  assert.equal((await f.pair({}, 0, 'cashier', true)).receipt.recovery, undefined);
  assert.equal((await f.pair()).receipt.recovery, undefined);
  for (const options of [{site: ''}, {site: 'https://other.example'}, {mode: 'cashier'}, {auth: a.sessionToken}])
    assert.equal((await r.challenge(options)).status, 403);
  assert.equal((await r.challenge({cookie: b.cookie})).status, 409);
  const first = await r.sign();
  assert.equal((await r.redeem({ ...first, proof: '0'.repeat(64) })).status, 403);
  assert.equal((await r.redeem(first)).status, 409);
  assert.equal((await r.redeem({ ...await r.sign(), ticket: b.receipt.recovery.ticket })).status, 403);
  const expired = await r.sign();
  now += 31_000;
  assert.equal((await r.redeem(expired)).status, 409);
  const queued = await f.rpc(a.sessionToken);
  await f.respond(queued.json.requestId, 0, { error: {code: 'unauthorized'} });
  assert.equal((await r.challenge()).status, 401);
  assert.equal((await recovery(f, b).challenge()).status, 200);
});

test('cash-close session works after 13 hours; finite legacy session still expires at eight hours', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = await fixture(t);
  const cash = await f.pair();
  const legacy = await f.pair({ expiresAt: new Date(now + 24 * 3600_000).toISOString(), validUntil: undefined, cashSessionId: undefined });
  now += 13 * 3600_000;
  assert.equal((await f.rpc(cash.sessionToken)).status, 202);
  assert.equal((await f.rpc(legacy.sessionToken)).status, 401);
});

test('authoritative cash closure is scoped to one terminal, and old or invalid headers cannot prune access', async t => {
  const f = await fixture(t);
  const first = await f.pair(), other = await f.pair({}, 1);
  assert.equal((await f.poll()).status, 200);
  assert.equal((await f.rpc(first.sessionToken)).status, 202);
  assert.equal((await f.poll(0, 'not an id')).status, 400);
  assert.equal((await f.rpc(first.sessionToken)).status, 202);
  await f.poll(0, 'cash1');
  assert.equal((await f.rpc(first.sessionToken)).status, 202);
  await f.poll(0, '');
  assert.equal((await f.rpc(first.sessionToken)).status, 401);
  assert.equal((await f.rpc(other.sessionToken)).status, 202);
  await f.poll(1, 'cash2');
  assert.equal((await f.rpc(other.sessionToken)).status, 401, 'a new shift cannot inherit the previous token');
});

test('ambiguous unbounded pairing never grants access; authoritative revoke invalidates a valid session', async t => {
  const f = await fixture(t);
  for (const result of [
    { validUntil: undefined }, { cashSessionId: undefined }, { cashSessionId: 'bad id' },
    { expiresAt: undefined }, { expiresAt: new Date().toISOString(), validUntil: 'CASH_CLOSE' },
  ]) {
    const paired = await f.pair(result);
    assert.equal(paired.receipt.error.code, 'pair_failed');
    assert.equal((await f.rpc(paired.sessionToken)).status, 401);
  }
  const valid = await f.pair();
  const queued = await f.rpc(valid.sessionToken);
  await f.respond(queued.json.requestId, 0, { error: { code: 'unauthorized' } });
  assert.equal((await f.rpc(valid.sessionToken)).status, 401);
});

test('the HttpOnly cookie can recover session scope without a browser token, only until cash closes', async t => {
  const f = await fixture(t);
  const { cookie } = await f.pair();
  assert.ok(cookie);
  assert.equal((await f.call('/session')).status, 401);
  const lookup = await f.call('/session', { cookie });
  assert.equal(lookup.status, 200);
  assert.deepEqual(lookup.json, { tenantId: 'shop', terminalId: 'terminal0', cashSessionId: 'cash1' });
  await f.poll(0, '');
  const closed = await f.call('/session', { cookie });
  assert.equal(closed.status, 401);
  assert.match(closed.setCookie, /Max-Age=0/);
});

test('same browser isolates roles, including old cashier tabs, and matches only the original invitation', async t => {
  const f = await fixture(t);
  const a = await f.pair(), b = await f.pair({}, 0, 'cashier');
  assert.match(a.cookie, /^waiter_session=/);
  assert.match(b.cookie, /^cashier_session=/);
  const cookie = a.cookie + '; ' + b.cookie;
  const rpc = (method, mode, auth) => f.call('/rpc', { cookie, mode, auth, body: { requestId: token(), method, params: {} } });
  const wrong = await rpc('cashier.getState');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.setCookie, null);
  assert.equal((await rpc('waiter.getState', 'cashier')).status, 401);
  assert.equal((await rpc('cashier.getState', 'cashier', a.sessionToken)).status, 401);
  assert.equal((await f.poll()).json.requests.length, 0);
  assert.equal((await f.call('/session', { cookie, invitation: a.invitation })).json.invitationMatches, true);
  assert.equal((await f.call('/session', { cookie, invitation: b.invitation })).json.invitationMatches, false);
  assert.equal((await f.call('/session', { invitation: a.invitation })).json.sessionStatus, 'missing');
  assert.equal((await rpc('waiter.getState', 'waiter')).status, 202);
  assert.equal((await rpc('cashier.getState', 'cashier')).status, 202);
  const requests = (await f.poll()).json.requests;
  assert.deepEqual(requests.map(r => r.sessionId), [a.sessionToken, b.sessionToken]);
  await f.respond(requests[1].requestId, 0, { error: { code: 'unauthorized' } });
  const denied = await f.call('/session', { cookie, mode: 'cashier' });
  assert.equal(denied.json.sessionStatus, 'ended');
  assert.match(denied.setCookie, /^cashier_session=;.*Max-Age=0/);
  assert.equal((await f.call('/session', { cookie })).status, 200);
});

test('a failed logout retains access and an obsolete bearer never clears a different cookie', async t => {
  const f = await fixture(t);
  const { cookie } = await f.pair();
  const request = await f.call('/rpc', { cookie, body: { requestId: token(), method: 'waiter.revoke', params: {} } });
  await f.respond(request.json.requestId, 0, { error: { code: 'pos_unavailable' } });
  assert.equal((await f.call('/requests/' + request.json.requestId, { cookie })).json.error.code, 'pos_unavailable');
  assert.equal((await f.call('/session', { cookie, auth: token() })).setCookie, null);
  assert.equal((await f.call('/session', { cookie })).status, 200);
});

test('an incomplete cash-state reply fails without revoking a still-open session', async t => {
  const f = await fixture(t);
  const valid = await f.pair();
  const queued = await f.rpc(valid.sessionToken);
  await f.respond(queued.json.requestId, 0, { result: { expiresAt: null } });
  const failed = await f.call('/requests/' + queued.json.requestId, { auth: valid.sessionToken });
  assert.equal(failed.json.status, 'failed');
  assert.equal(failed.json.error.code, 'pos_unavailable');
  assert.equal((await f.rpc(valid.sessionToken)).status, 202);
});

test('cash state must confirm the same scope instead of silently downgrading expiry policy', async t => {
  const f = await fixture(t);
  const valid = await f.pair();
  const queued = await f.rpc(valid.sessionToken);
  await f.respond(queued.json.requestId, 0, { result: { expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'other-cash' } });
  assert.equal((await f.rpc(valid.sessionToken)).status, 401);
});
