import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { WaiterRelay } from '../dist/waiter-relay.js';

const token = () => randomBytes(32).toString('base64url');
async function fixture(t, db) {
  const terminals = [token(), token()];
  const sequences = [0, 0];
  let relay, holdPoll;
  const server = createServer((req, res) => {
    const forward = () => relay.handle(req, res, new URL(req.url, `http://${req.headers.host}`).pathname, req.method)
      .catch(e => { res.writeHead(e.status || 500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.code || e.message })); });
    if (holdPoll && req.url === '/v1/waiter/terminal/requests') {
      holdPoll(forward);
      holdPoll = undefined;
    } else forward();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const start = () => new WaiterRelay(key => {
    const i = terminals.indexOf(key);
    return i < 0 ? undefined : { storeId: 'shop', role: 'receive', receiveInstallationId: `terminal${i}` };
  }, origin, '<html></html>', db);
  relay = start();
  t.after(async () => { relay.close(); await new Promise(r => server.close(r)); });
  const call = async (path, { body, auth, terminal, cash, sequence, resume, challenge, cookie, mode, invitation, recover, deliveryKey, site = origin } = {}) => {
    const r = await fetch(origin + '/v1/waiter' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(site ? { origin: site } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(recover ? { 'x-waiter-recovery': 'v1' } : {}),
        ...(deliveryKey ? { 'x-waiter-delivery': deliveryKey } : {}),
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
        ...(terminal === undefined ? {} : { 'x-pos-installation': `terminal${terminal}` }),
        ...(cash === undefined ? {} : { 'x-pos-cash-session': cash }),
        ...(sequence == null ? {} : { 'x-pos-poll-sequence': String(sequence) }),
        ...(resume ? { 'x-pos-pair-resume': 'v1' } : {}),
        ...(challenge ? { 'x-waiter-challenge': challenge } : {}),
        ...(mode ? { 'x-staff-mode': mode } : {}),
        ...(invitation ? { 'x-waiter-invitation': invitation } : {}),
        ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: r.status, json: await r.json(), setCookie: r.headers.get('set-cookie') };
  };
  const respond = (id, terminal, body) => call(`/terminal/requests/${id}/response`, { terminal, auth: terminals[terminal], body });
  const enqueuePair = async (terminal = 0, mode = 'waiter', options = {}) => {
    const challenge = token(), sessionToken = token();
    assert.equal((await call('/invitations', { terminal, auth: terminals[terminal], body: { challengeId: challenge } })).status, 201);
    const queued = await call('/pair', { mode, ...options, body: { tenantId: 'shop', terminalId: `terminal${terminal}`, challengeId: challenge, pin: '1234' } });
    assert.equal(queued.status, 202);
    return { challenge, sessionToken, queued };
  };
  const pair = async (result = {}, terminal = 0, mode = 'waiter', recover = false) => {
    const { challenge, sessionToken, queued } = await enqueuePair(terminal, mode);
    assert.equal((await respond(queued.json.requestId, terminal, { result: { sessionToken, expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1', ...result } })).status, 200);
    const receipt = await call(`/pair/${queued.json.requestId}`, { challenge, mode, recover });
    return { sessionToken, receipt: receipt.json, cookie: receipt.setCookie?.split(';')[0],
      invitation: createHash('sha256').update(challenge).digest('hex') };
  };
  const rpc = (auth) => call('/rpc', { auth, body: { requestId: token(), method: 'waiter.getState', params: {} } });
  // Assign at send time, before any transport delay, not at relay delivery.
  const poll = (terminal = 0, cash, resume = false) => call('/terminal/requests', {
    terminal, auth: terminals[terminal], cash, resume, sequence: ++sequences[terminal],
  });
  const rawPoll = (terminal, cash, sequence) => call('/terminal/requests', {
    terminal, auth: terminals[terminal], cash, sequence,
  });
  // Hold a real authenticated request, not just its response: an old reply
  // delayed on the way back to the POS cannot change the relay's state.
  async function delayPoll(cash) {
    const arrived = new Promise(resolve => { holdPoll = resolve; });
    const response = poll(0, cash);
    const forward = await arrived;
    return () => { forward(); return response; };
  }
  const invite = challengeId => call('/invitations', { terminal: 0, auth: terminals[0], body: { challengeId } });
  return { call, pair, enqueuePair, invite, rpc, poll, rawPoll, delayPoll, respond, restart() { relay.close(); relay = start(); } };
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

test('a QR hint distinguishes a fresh invitation from history without authenticating either', async t => {
  const f = await fixture(t);
  const challengeId = token();
  const invitation = createHash('sha256').update(challengeId).digest('hex');
  const check = () => f.call('/session', { mode: 'waiter', recover: true, invitation });
  assert.equal((await check()).json.invitationFresh, false);
  assert.equal((await f.invite(challengeId)).status, 201);
  const fresh = await check();
  assert.equal(fresh.status, 401);
  assert.deepEqual(fresh.json, { error: 'unauthorized', sessionStatus: 'missing', invitationFresh: true });
  assert.equal(fresh.setCookie, null);
  assert.equal((await f.call('/pair', { mode: 'waiter', body: {
    tenantId: 'shop', terminalId: 'terminal0', challengeId, pin: '1234',
  } })).status, 202);
  assert.equal((await check()).json.invitationFresh, false);
});

test('repair requires the same active turn and never rotates a working proof or grants a new session', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const f = await fixture(t, db);
  const a = await f.pair({}, 0, 'waiter', true);
  const b = await f.pair({}, 0, 'waiter', true);
  const body = { tenantId: 'shop', terminalId: 'terminal0', cashSessionId: 'cash1', recoveryId: a.receipt.recovery.id };
  const repair = (options = {}) => f.call('/recovery/repair', { mode: 'waiter', recover: true, cookie: a.cookie, body, ...options });
  f.restart();
  const fixed = await repair();
  assert.equal(fixed.status, 200);
  assert.equal(fixed.setCookie, null);
  assert.equal(fixed.json.recovery.id, body.recoveryId);
  assert.notEqual(fixed.json.recovery.ticket, a.receipt.recovery.ticket);
  assert.ok(!JSON.stringify(fixed.json).includes(a.sessionToken));
  for (const r of [recovery(f, a), recovery(f, { receipt: fixed.json })])
    assert.equal((await r.redeem(await r.sign())).setCookie.split(';')[0], a.cookie);
  const initial = { ...body, recoveryId: undefined, invitationHash: a.invitation };
  assert.equal((await repair({ body: initial })).status, 200);
  assert.equal((await repair({ body: { ...initial, invitationHash: b.invitation } })).status, 409);
  for (const field of Object.keys(body))
    assert.equal((await repair({ body: { ...body, [field]: 'other' } })).status, 409);
  assert.equal((await repair({ cookie: undefined })).status, 401);
  assert.equal((await repair({ cookie: b.cookie })).status, 409);
  assert.equal((await repair({ auth: a.sessionToken, cookie: b.cookie })).status, 409);
  assert.equal((await repair({ mode: 'cashier' })).status, 403);
  assert.equal((await repair({ recover: false })).status, 403);
  assert.equal((await repair({ site: null })).status, 403);
  assert.equal(db.prepare('SELECT count(*) AS n FROM waiter_relay_sessions').get().n, 2);
  assert.deepEqual((await f.poll(0, '')).json.requests, []);
  assert.equal((await repair()).status, 401);
});

async function pendingCheckpoint(t, db) {
  const f = await fixture(t, db);
  const deliveryKey = randomBytes(32).toString('hex');
  const { queued, challenge } = await f.enqueuePair(0, 'waiter', { recover: true, deliveryKey });
  const { requestId, lookupKey } = queued.json;
  const poll = async () => (await f.poll(0, 'cash1', true)).json.requests;
  const [request] = await poll();
  assert.equal(request.requestId, requestId);
  assert.match(request.params.pairNonce, /^[a-f0-9]{64}$/);
  assert.deepEqual(await poll(), [request]);
  const sessionToken = createHmac('sha256', Buffer.from(request.params.pairNonce, 'hex'))
    .update(JSON.stringify(['waiter-pair-v1', requestId, challenge])).digest('hex');
  const result = { sessionToken, expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1' };
  const row = db.prepare('SELECT * FROM waiter_relay_pending_pairs').get();
  for (const value of [sessionToken, challenge, lookupKey, request.params.pairNonce, deliveryKey, '"pin"'])
    assert.ok(!JSON.stringify(row).includes(value));
  assert.equal(db.prepare('SELECT count(*) AS n FROM waiter_relay_sessions').get().n, 0);
  return { f, poll, requestId, lookupKey, result, expiresAt: request.expiresAt };
}

test('a restored handoff only requests a cached response from the original terminal, not another PIN', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const { f, poll, requestId, lookupKey, result, expiresAt } = await pendingCheckpoint(t, db);
  f.restart();
  assert.deepEqual((await f.poll(1, 'cash1', true)).json.requests, []);
  assert.deepEqual((await f.poll(0, 'cash1')).json.requests, []);
  const [resume] = await poll();
  assert.equal(resume.requestId, requestId);
  assert.equal(resume.resumeOnly, true);
  assert.equal(resume.expiresAt, expiresAt);
  assert.deepEqual(resume.params, {});
  assert.equal((await f.respond(requestId, 1, { result })).status, 404);
  assert.equal((await f.call('/session', { auth: result.sessionToken })).status, 401);
  assert.equal((await f.respond(requestId, 0, { result })).status, 200);
  const receipt = await f.call('/pair/' + requestId, { mode: 'waiter', challenge: lookupKey, recover: true });
  assert.equal(receipt.json.status, 'completed');
  assert.ok(receipt.json.recovery);
  assert.equal(db.prepare('SELECT count(*) AS n FROM waiter_relay_pending_pairs').get().n, 0);
  f.restart();
  assert.deepEqual(await poll(), []);
  assert.equal((await f.call('/session', { auth: result.sessionToken })).status, 200);
});

test('a delivery started with an older POS finishes without changing protocol during an update', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const f = await fixture(t, db);
  const deliveryKey = randomBytes(32).toString('hex');
  const { queued, sessionToken } = await f.enqueuePair(0, 'waiter', { recover: true, deliveryKey });
  const [original] = (await f.poll(0, 'cash1')).json.requests;
  assert.equal(original.params.pairNonce, undefined);
  assert.deepEqual((await f.poll(0, 'cash1', true)).json.requests, [original]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM waiter_relay_pending_pairs').get().n, 0);
  const result = { sessionToken, expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1' };
  assert.equal((await f.respond(queued.json.requestId, 0, { result })).status, 200);
  const receipt = await f.call('/pair/' + queued.json.requestId, { mode: 'waiter', challenge: queued.json.lookupKey, recover: true });
  assert.equal(receipt.json.status, 'completed');
  assert.ok(receipt.json.recovery);
});

for (const reason of ['expired', 'closed', 'changed', 'wrong-token', 'wrong-shift', 'rejected']) {
  test('a pending handoff cannot activate after ' + reason, async t => {
    let now = Date.now();
    t.mock.method(Date, 'now', () => now);
    const db = new DatabaseSync(':memory:');
    t.after(() => db.close());
    const { f, requestId, result } = await pendingCheckpoint(t, db);
    if (reason === 'expired') now += 120001;
    f.restart();
    if (reason === 'changed' || reason === 'closed') await f.poll(0, reason === 'closed' ? '' : 'cash2', true);
    const reply = { ...result };
    if (reason === 'wrong-token') reply.sessionToken = token();
    if (reason === 'wrong-shift') reply.cashSessionId = 'cash2';
    await f.respond(requestId, 0, reason === 'rejected' ? { error: { code: 'pair_failed' } } : { result: reply });
    f.restart();
    assert.equal(db.prepare('SELECT count(*) AS n FROM waiter_relay_pending_pairs').get().n, 0);
    assert.equal(db.prepare('SELECT count(*) AS n FROM waiter_relay_sessions').get().n, 0);
  });
}

async function pendingDelivery(f, cookie) {
  const deliveryKey = randomBytes(32).toString('hex');
  const id = createHash('sha256').update(deliveryKey).digest('hex');
  const lookup = (options = {}) => f.call('/recovery/delivery', { mode: 'waiter', body: { id }, ...options });
  const { queued, sessionToken, challenge } = await f.enqueuePair(0, 'waiter', { recover: true, deliveryKey, cookie });
  const { requestId } = queued.json;
  assert.deepEqual((await lookup()).json, { status: 'pending' });
  const poll = await f.poll(0, 'cash1');
  assert.ok(Number.isSafeInteger(poll.json.serverNow));
  assert.ok(!JSON.stringify(poll.json).includes(deliveryKey), 'never forward the delivery key to the POS');
  const result = { sessionToken, expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1' };
  assert.equal((await f.respond(requestId, 0, { result })).status, 200);
  return { id, lookup, requestId, deliveryKey, sessionToken, challenge };
}

test('encrypted pairing delivery survives restart without returning or storing a second bearer', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const f = await fixture(t, db);
  const previous = await f.pair({}, 0, 'waiter', true);
  const unrelated = await f.pair({}, 0, 'waiter', true);
  const d = await pendingDelivery(f, previous.cookie);
  const row = db.prepare('SELECT * FROM waiter_relay_sessions WHERE pair_delivery IS NOT NULL').get();
  for (const value of [d.challenge, d.deliveryKey, d.sessionToken])
    assert.ok(!JSON.stringify(row).includes(value));
  f.restart();
  assert.equal((await d.lookup({ mode: 'cashier' })).status, 403);
  assert.equal((await d.lookup({ site: '' })).status, 403);
  assert.equal((await d.lookup({ cookie: unrelated.cookie })).status, 409);
  assert.equal((await d.lookup({ body: { id: randomBytes(32).toString('hex') } })).status, 404);
  const response = await d.lookup({ cookie: previous.cookie });
  assert.equal(response.setCookie, null);
  assert.equal(response.json.status, 'completed');
  assert.ok(!JSON.stringify(response.json).includes(d.sessionToken));
  const data = Buffer.from(response.json.sealed, 'base64');
  const key = await crypto.subtle.importKey('raw', Buffer.from(d.deliveryKey, 'hex'), 'AES-GCM', false, ['decrypt']);
  const decoded = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, key, data.subarray(12));
  const backup = JSON.parse(Buffer.from(decoded).toString());
  assert.deepEqual(Object.keys(backup).sort(), ['id', 'secret', 'ticket']);
  const r = recovery(f, { receipt: { recovery: backup } });
  assert.equal((await r.challenge({ cookie: previous.cookie })).status, 409);
  assert.equal((await r.challenge({ cookie: unrelated.cookie, body: { id: backup.id, deliveryId: d.id } })).status, 409);
  const proof = await r.sign();
  const reply = await r.redeem({ ...proof, deliveryId: d.id }, { cookie: previous.cookie });
  assert.deepEqual(reply.json, { restored: true });
  assert.equal(reply.setCookie.split(';')[0], 'waiter_session=' + d.sessionToken);
  assert.equal((await recovery(f, previous).challenge()).status, 401);
  assert.equal((await recovery(f, unrelated).challenge()).status, 200);
  const state = await f.rpc(d.sessionToken);
  await f.respond(state.json.requestId, 0, { result: { expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1' } });
  assert.equal((await d.lookup()).status, 404);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM waiter_relay_sessions WHERE pair_delivery IS NOT NULL').get().n, 0);
});

test('pairing delivery expires separately from a shift and cannot survive a cash closure', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = await fixture(t);
  const a = await pendingDelivery(f);
  assert.equal((await a.lookup()).status, 200);
  now += 120001;
  assert.equal((await a.lookup()).status, 404);
  assert.equal((await f.call('/session', { auth: a.sessionToken })).status, 200);
  const b = await pendingDelivery(f);
  await f.poll(0, '');
  assert.equal((await b.lookup()).status, 404);
  assert.equal((await f.call('/session', { auth: b.sessionToken })).status, 401);
});

test('reload lookup is scoped to one pending waiter request, not a session, and cannot be reused', async t => {
  const f = await fixture(t);
  const first = await f.enqueuePair(0, 'waiter', { recover: true });
  const second = await f.enqueuePair(0, 'waiter', { recover: true });
  const { requestId, lookupKey } = first.queued.json;
  assert.match(lookupKey, /^[a-f0-9]{64}$/);
  assert.notEqual(lookupKey, first.challenge);
  const path = '/pair/' + requestId;
  const read = { mode: 'waiter', challenge: lookupKey, recover: true };
  assert.equal((await f.call(path, read)).json.status, 'pending');
  assert.equal((await f.call('/session', { auth: lookupKey })).status, 401);
  assert.equal((await f.call(path, { ...read, challenge: second.queued.json.lookupKey })).status, 401);
  assert.equal((await f.call(path, { ...read, mode: 'cashier' })).status, 401);
  const result = { sessionToken: first.sessionToken, expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1' };
  assert.equal((await f.respond(requestId, 0, { result })).status, 200);
  const received = await f.call(path, read);
  assert.equal(received.json.result.sessionToken, first.sessionToken);
  assert.ok(received.json.recovery);
  for (const challenge of [lookupKey, first.challenge]) {
    const repeated = await f.call(path, { ...read, challenge });
    assert.deepEqual(repeated.json, { status: 'expired' });
    assert.equal(repeated.setCookie, null);
  }
  assert.equal((await f.enqueuePair(0, 'cashier', { recover: true })).queued.json.lookupKey, undefined);
  assert.equal((await f.enqueuePair()).queued.json.lookupKey, undefined);
});

test('a timed-out lookup cannot recover a pairing; the 120 s deadline does not expire an active shift', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const f = await fixture(t);
  const a = await f.pair();
  const { queued } = await f.enqueuePair(0, 'waiter', { recover: true });
  now += 120001;
  assert.equal((await f.call('/pair/' + queued.json.requestId, { mode: 'waiter', challenge: queued.json.lookupKey })).status, 404);
  assert.equal((await f.call('/session', { cookie: a.cookie })).status, 200);
});

test('shared phone only retires its previous backup on a successful change, not another active session', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const f = await fixture(t, db);
  const a = await f.pair({}, 0, 'waiter', true);
  const other = await f.pair({}, 0, 'waiter', true);
  const { queued, sessionToken } = await f.enqueuePair(0, 'waiter', { cookie: a.cookie, recover: true });
  const { requestId, lookupKey } = queued.json;
  const result = { sessionToken, expiresAt: null, validUntil: 'CASH_CLOSE', cashSessionId: 'cash1' };
  assert.equal((await f.respond(requestId, 0, { result })).status, 200);
  const read = cookie => f.call('/pair/' + requestId, { mode: 'waiter', cookie, challenge: lookupKey, recover: true });
  assert.equal((await read(other.cookie)).status, 409);
  assert.equal((await recovery(f, a).challenge()).status, 200);
  assert.equal((await read(a.cookie)).json.status, 'completed');
  f.restart();
  assert.equal((await recovery(f, a).challenge()).status, 401);
  assert.equal((await recovery(f, other).challenge()).status, 200);
  assert.equal((await f.call('/session', { cookie: a.cookie })).status, 200);
  assert.equal((await f.call('/recovery/repair', {
    cookie: a.cookie, mode: 'waiter', recover: true,
    body: { tenantId: 'shop', terminalId: 'terminal0', cashSessionId: 'cash1', recoveryId: a.receipt.recovery.id },
  })).status, 409, 'a retired backup must not be reissued to an old tab');
  assert.equal((await f.call('/session', { auth: sessionToken })).status, 200);
});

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

// Simulated delivery out of order. Normal desktop ticks are serialized.
// An intentional closure or switch must still invalidate the old session;
// the preceding test covers that independent contract.
for (const previous of ['cash1', '', 'cash2']) {
  test('a delayed terminal poll should not revoke a newer pairing: ' + (previous || 'closed'), async t => {
    const f = await fixture(t);
    const release = await f.delayPoll(previous);
    let paired;
    try {
      assert.equal((await f.poll(0, 'cash2')).status, 200);
      paired = await f.pair({ cashSessionId: 'cash2' });
      assert.equal((await f.call('/session', { cookie: paired.cookie })).json.cashSessionId, 'cash2');
    } finally {
      assert.equal((await release()).status, 200);
    }
    const status = await f.call('/session', { cookie: paired.cookie });
    assert.equal(status.status, 200, 'the phone is still enrolled in cash2');
    assert.equal(status.json.cashSessionId, 'cash2');
  });
}

test('poll watermark survives service restart and blocks replay without affecting another terminal', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const f = await fixture(t, db);
  const release = await f.delayPoll('');
  assert.equal((await f.poll(0, 'cash2')).status, 200);
  const paired = await f.pair({ cashSessionId: 'cash2' });
  f.restart();
  assert.equal((await release()).status, 200);
  assert.equal((await f.call('/session', { cookie: paired.cookie })).json.cashSessionId, 'cash2');
  // A legacy downgrade cannot revoke a terminal already using sequences.
  assert.equal((await f.rawPoll(0, '')).status, 200);
  for (const invalid of ['0', '-1', '1.5', 'invalid', '9007199254740992'])
    assert.equal((await f.rawPoll(0, '', invalid)).status, 400);
  const other = await f.pair({}, 1);
  assert.equal((await f.poll(1, '')).status, 200);
  assert.equal((await f.rpc(other.sessionToken)).status, 401);
  assert.equal((await f.call('/session', { cookie: paired.cookie })).status, 200);
  // The next genuinely newer close still revokes immediately.
  assert.equal((await f.poll(0, '')).status, 200);
  assert.equal((await f.call('/session', { cookie: paired.cookie })).status, 401);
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
