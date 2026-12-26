import test from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error Node test runner loads .ts directly
import { createWaiterRelay, waiterRelayConfig } from "./waiter-relay.ts";

const env = {
  GASTRONOMY_WEB_ORDERS_URL: "https://pedidos.example",
  GASTRONOMY_WEB_ORDERS_STORE_ID: "local",
  GASTRONOMY_WEB_ORDERS_TOKEN: "a".repeat(52),
};
const cfg = waiterRelayConfig(env, "terminal-a")!;

test("a timed-out invitation retries once with the same challenge and a fresh signal", async () => {
  const challengeId = "x".repeat(43);
  const signals: AbortSignal[] = [];
  const relay = createWaiterRelay({
    config: () => cfg,
    process: async () => null,
    fetch: async (input, init) => {
      assert.equal(String(input), cfg.origin + "/v1/waiter/invitations");
      assert.deepEqual(JSON.parse(String(init?.body)), { challengeId });
      signals.push(init!.signal!);
      if (signals.length === 1) throw new DOMException("Timed out", "TimeoutError");
      return Response.json({ challengeId, expiresAt: new Date(Date.now() + 100_000).toISOString() });
    },
  });
  const qr = new URL((await relay.invite(challengeId)).url);
  assert.equal(new URLSearchParams(qr.hash.slice(1)).get("challenge"), challengeId);
  assert.equal(signals.length, 2);
  assert.notEqual(signals[0], signals[1]);
});

test("a persistent QR timeout is actionable; denials and rate limits are never retried", async () => {
  for (const [status, expectedCalls, hint] of [
    [0, 2, /Internet.*volvé a intentar/i],
    [403, 1, /no está autorizado/],
    [429, 1, /esperá/i],
  ] as const) {
    let calls = 0;
    const relay = createWaiterRelay({
      config: () => cfg,
      process: async () => null,
      fetch: async () => {
        calls++;
        if (!status) throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
        return new Response(null, { status });
      },
    });
    await assert.rejects(relay.invite("x".repeat(43)), hint);
    assert.equal(calls, expectedCalls);
  }
});

test("a shift change during a timeout cancels the invitation instead of retrying it", async () => {
  let shift = "a", calls = 0;
  const relay = createWaiterRelay({
    config: () => cfg,
    cashSessionId: () => shift,
    process: async () => null,
    fetch: async () => {
      calls++;
      shift = "b";
      throw new DOMException("Timed out", "TimeoutError");
    },
  });
  await assert.rejects(relay.invite("x".repeat(43)), /turno/);
  assert.equal(calls, 1);
});

test("explicit mobile HTTPS ingress changes only QR origin, never terminal credentials destination", async () => {
  const transport = "http://127.0.0.1:8098";
  const settings = { ...env, GASTRONOMY_WEB_ORDERS_URL: transport, GASTRONOMY_WAITER_PUBLIC_URL: "https://192.168.18.69:8443" };
  const config = waiterRelayConfig(settings, "terminal-a")!;
  const challengeId = "q".repeat(43);
  const relay = createWaiterRelay({ config: () => config, process: async () => null, fetch: async (input) => {
    assert.equal(new URL(String(input)).origin, transport);
    return Response.json({ challengeId, inviteUrl: "https://attacker.example/", expiresAt: new Date(Date.now() + 120000).toISOString() });
  } });
  const qr = new URL((await relay.invite(challengeId)).url);
  assert.equal(qr.origin, "https://192.168.18.69:8443");
  assert.equal(qr.pathname, "/waiter");
  assert.equal(new URLSearchParams(qr.hash.slice(1)).get("challenge"), challengeId);
  assert.ok(!qr.href.includes(config.token));
  for (const invalid of ["http://192.168.1.2", "https://user:secret@example.test", "https://example.test/path", "https://example.test?token=secret"]) {
    assert.equal(waiterRelayConfig({ ...settings, GASTRONOMY_WAITER_PUBLIC_URL: invalid }, "terminal-a"), null);
  }
});

test("credentials only go to an explicitly configured TLS origin; QR uses a fragment, never the receive key or relay-provided host", async () => {
  for (const s of [
    "http://shop.example",
    "https://pass@shop.example",
    "https://shop.example/x",
    "https://shop.example?url=z",
  ]) {
    assert.equal(
      waiterRelayConfig({ ...env, GASTRONOMY_WEB_ORDERS_URL: s }, "terminal-a"),
      null,
    );
  }
  assert.equal(waiterRelayConfig(env), null);
  const challenge = "q".repeat(43),
    calls: string[] = [];
  const relay = createWaiterRelay({
    config: () => cfg,
    process: async () => null,
    fetch: async (input, init) => {
      calls.push(String(input));
      assert.equal(
        new Headers(init?.headers).get("x-pos-installation"),
        "terminal-a",
      );
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        "Bearer " + env.GASTRONOMY_WEB_ORDERS_TOKEN,
      );
      return Response.json({
        challengeId: challenge,
        inviteUrl: "https://evil.example",
        expiresAt: new Date(Date.now() + 120000).toISOString(),
      });
    },
  });
  await relay.tick();
  assert.equal(calls.length, 0);
  const qr = await relay.invite(challenge);
  const u = new URL(qr.url);
  assert.equal(u.origin, cfg.origin);
  assert.equal(u.pathname, "/waiter");
  assert.equal(u.search, "");
  assert.equal(
    new URLSearchParams(u.hash.slice(1)).get("challenge"),
    challenge,
  );
  assert.ok(!qr.url.includes(cfg.token));
});
test("lost terminal ACK does not execute twice; obsolete requests and closed worker do not run", async () => {
  let n = 1_000_000,
    runs = 0,
    acks = 0,
    polls = 0;
  const req = {
    requestId: "test-request-01",
    kind: "rpc",
    method: "waiter.submitBatch",
    params: {},
    expiresAt: n + 60000,
  };
  const worker = createWaiterRelay({
    config: () => cfg,
    now: () => n,
    monotonicNow: () => n,
    process: async () => ({ sequence: ++runs }),
    fetch: async (input, init) => {
      if (String(input).endsWith("/response")) {
        acks++;
        assert.equal(JSON.parse(String(init?.body)).result.sequence, 1);
        if (acks === 1) throw Error("dropped ACK");
        return Response.json({ ok: true });
      }
      polls++;
      return Response.json({
        requests: [
          { ...req, requestId: "already-expired", expiresAt: n - 1 },
          req,
        ],
      });
    },
  });
  worker.wake();
  await worker.tick();
  assert.equal(runs, 1);
  assert.ok(worker.connectionError());
  n += 5000;
  await worker.tick();
  assert.equal(runs, 1);
  assert.equal(acks, 2);
  assert.equal(worker.connectionError(), null);
  worker.reset();
  await worker.tick();
  assert.equal(polls, 2);
});

test("resume-only deliveries send cached replies but never execute uncached requests", async () => {
  let n = 1_000_000, runs = 0, polls = 0;
  const req = { requestId: "pair-request-01", kind: "pair", method: "waiter.pair", params: {}, expiresAt: n + 60_000 };
  const sent: string[] = [];
  const worker = createWaiterRelay({
    config: () => cfg, now: () => n, monotonicNow: () => n,
    process: async () => ({ sequence: ++runs }),
    fetch: async (input, init) => {
      if (String(input).endsWith("/response")) {
        sent.push(String(input));
        assert.equal(JSON.parse(String(init?.body)).result.sequence, 1);
        if (sent.length === 1) throw Error("lost ACK");
        return Response.json({ ok: true });
      }
      assert.equal(new Headers(init?.headers).get("x-pos-pair-resume"), "v1");
      return Response.json({ requests: ++polls === 1 ? [req] : [
        { ...req, resumeOnly: true },
        { ...req, requestId: "other-request-01", resumeOnly: true },
      ] });
    },
  });
  worker.wake();
  await worker.tick();
  n += 5000;
  await worker.tick();
  assert.equal(runs, 1);
  assert.equal(sent.length, 2);
  assert.equal(sent[0], sent[1]);
  // Once acknowledged, a repeated resume-only delivery is also skipped.
  await worker.tick();
  assert.equal(runs, 1);
  assert.equal(sent.length, 2);
});

test("cash-aware worker serves long shifts and restarts, then reports closure without constant idle polling", async () => {
  let n = 1_000_000;
  let cash: string | null = "cash-shift-a";
  const headers: Array<string | null> = [];
  const worker = createWaiterRelay({
    config: () => cfg,
    cashSessionId: () => cash,
    now: () => n,
    monotonicNow: () => n,
    process: async () => null,
    fetch: async (_input, init) => {
      headers.push(new Headers(init?.headers).get("x-pos-cash-session"));
      return Response.json({ requests: [] });
    },
  });
  // No QR/wake is needed after an ordinary PC restart with an open shift.
  await worker.tick();
  n += 13 * 60 * 60_000;
  await worker.tick();
  assert.deepEqual(headers, ["cash-shift-a", "cash-shift-a"]);
  cash = null;
  await worker.tick();
  assert.equal(headers.at(-1), "");
  n += 120_001;
  await worker.tick();
  assert.equal(headers.length, 3);
});

test("cash-aware worker omits cash scope while unavailable and resumes it when restored", async () => {
  let n = 1_000_000;
  let cash: string | null | undefined = "cash-shift-a";
  const headers: Array<string | null> = [];
  const worker = createWaiterRelay({
    config: () => cfg,
    cashSessionId: () => cash,
    now: () => n,
    monotonicNow: () => n,
    process: async () => null,
    fetch: async (_input, init) => {
      headers.push(new Headers(init?.headers).get("x-pos-cash-session"));
      return Response.json({ requests: [] });
    },
  });
  await worker.tick();
  cash = undefined;
  n += 1_000;
  await worker.tick();
  assert.equal(headers.at(-1), null);
  cash = "cash-shift-a";
  n += 1_000;
  await worker.tick();
  assert.equal(headers.at(-1), "cash-shift-a");
});

test("poll sequences increase and recover from a server floor after a POS restart", async () => {
  const sent: number[] = [];
  let floor = 0;
  const worker = createWaiterRelay({
    config: () => cfg,
    cashSessionId: () => "cash2",
    process: async () => null,
    fetch: async (_input, init) => {
      const seq = Number(new Headers(init?.headers).get("x-pos-poll-sequence"));
      assert.ok(Number.isSafeInteger(seq) && seq > 0);
      sent.push(seq);
      if (!floor) floor = seq + 1_000_000;
      else assert.ok(seq > floor);
      return Response.json({ requests: [], pollSequenceFloor: floor });
    },
  });
  await worker.tick();
  await worker.tick();
  assert.equal(sent.length, 2);
  assert.ok(sent[1]! > sent[0]!);
});

test("server TTLs tolerate POS clock skew and expire during a batch without repeating a lost ACK", async () => {
  for (const skew of [20_000, 130_000, -130_000]) {
    const serverEpoch = 1_800_000_000_000;
    let elapsed = 0, runs = 0, acks = 0;
    const req = {
      requestId: "valid-request-01", kind: "rpc", method: "waiter.getState",
      params: {}, expiresAt: new Date(serverEpoch + 30_000).toISOString(),
    };
    const worker = createWaiterRelay({
      config: () => cfg,
      cashSessionId: () => "cash",
      now: () => serverEpoch + elapsed + skew,
      monotonicNow: () => elapsed,
      process: async (request) => {
        assert.equal(request.requestId, req.requestId);
        runs++;
        elapsed += 5_000;
        return { runs };
      },
      fetch: async (input, init) => {
        if (String(input).endsWith("/response")) {
          acks++;
          assert.equal(JSON.parse(String(init?.body)).result.runs, 1);
          if (acks === 1) throw Error("lost ACK");
          return Response.json({ ok: true });
        }
        const serverNow = serverEpoch + elapsed;
        elapsed += 1_000; // Poll transit time also consumes the TTL.
        return Response.json({ serverNow, requests: [
          { ...req, requestId: "expired-request", expiresAt: serverNow - 1 },
          req,
          { ...req, requestId: "short-request", expiresAt: serverEpoch + 3_000 },
        ] });
      },
    });
    await worker.tick();
    assert.equal(runs, 1, `skew ${skew}`);
    elapsed += 3_000; // Local backoff before retry.
    await worker.tick();
    assert.equal(runs, 1, `skew ${skew}`);
    assert.equal(acks, 2);
    assert.equal(worker.connectionError(), null);
  }
});

test("a slow poll cannot execute work whose server TTL elapsed in transit", async () => {
  let local = 10_000, runs = 0;
  const worker = createWaiterRelay({
    config: () => cfg, cashSessionId: () => "cash", now: () => local,
    monotonicNow: () => local,
    process: async () => { runs++; },
    fetch: async () => {
      local += 5_000;
      return Response.json({ serverNow: 1_800_000_000_000, requests: [{
        requestId: "slow-request", kind: "rpc", method: "waiter.heartbeat", params: {},
        expiresAt: 1_800_000_004_000,
      }] });
    },
  });
  await worker.tick();
  assert.equal(runs, 0);
});

test("wall-clock jumps after failure cannot stretch or shorten the three-second backoff", async () => {
  for (const jump of [-86_400_000, -3_600_000, -300_000, -60_000, -1_000, 0, 60_000]) {
    let elapsed = 0, offset = 20_000, fail = true, polls = 0;
    const wall = () => 1_800_000_000_000 + elapsed + offset;
    const sequences: number[] = [];
    const worker = createWaiterRelay({
      config: () => cfg, cashSessionId: () => "cash",
      now: wall, monotonicNow: () => elapsed,
      process: async () => null,
      fetch: async (_input, init) => {
        polls++;
        sequences.push(Number(new Headers(init?.headers).get("x-pos-poll-sequence")));
        if (fail) throw Error("network");
        return Response.json({ requests: [] });
      },
    });
    await worker.tick();
    assert.equal(polls, 1);
    assert.equal(worker.diagnostics().failed, true);
    offset += jump;
    fail = false;
    elapsed = 1_000;
    await worker.tick();
    assert.equal(polls, 1, `jump ${jump}`);
    elapsed = 2_999;
    await worker.tick();
    assert.equal(polls, 1, `jump ${jump}`);
    elapsed = 3_000;
    await worker.tick();
    assert.equal(polls, 2, `jump ${jump}`);
    assert.equal(worker.diagnostics().failed, false);
    assert.equal(worker.diagnostics().lastCheckedAt, new Date(wall()).toISOString());
    assert.equal(worker.connectionError(), null);
    assert.ok(sequences[1]! > sequences[0]!);
  }
});

test("wall-clock jumps during healthy or failed polls cannot revive expired work", async () => {
  for (const skew of [0, 20_000, 130_000, -130_000]) {
    for (const jump of [0, -1_000, -60_000, -3_600_000, 60_000]) {
      for (const fail of [false, true]) {
        let elapsed = 0, offset = skew, runs = 0, polls = 0;
        const sequences: number[] = [];
        const serverEpoch = 1_800_000_000_000;
        const worker = createWaiterRelay({
          config: () => cfg, cashSessionId: () => "cash",
          now: () => serverEpoch + elapsed + offset, monotonicNow: () => elapsed,
          process: async () => { runs++; },
          fetch: async (_input, init) => {
            polls++;
            sequences.push(Number(new Headers(init?.headers).get("x-pos-poll-sequence")));
            if (polls === 1) {
              elapsed += 5_000;
              offset += jump;
              if (fail) throw Error("network");
            } else {
              return Response.json({ requests: [] });
            }
            return Response.json({ serverNow: serverEpoch, requests: [{
              requestId: "expired-request", kind: "rpc", method: "waiter.heartbeat",
              params: {}, expiresAt: serverEpoch + 4_000,
            }] });
          },
        });
        await worker.tick();
        assert.equal(runs, 0, `skew ${skew}, jump ${jump}, fail ${fail}`);
        assert.equal(worker.diagnostics().failed, fail);
        if (fail) elapsed += 3_000;
        await worker.tick();
        assert.equal(polls, 2);
        assert.equal(worker.diagnostics().failed, false);
        assert.ok(sequences[1]! > sequences[0]!);
      }
    }
  }
});

test("legacy absolute expiry is anchored to wall time at poll start", async () => {
  for (const jump of [-3_600_000, 3_600_000]) {
    let elapsed = 0, offset = 0, runs = 0;
    const base = 1_800_000_000_000;
    const worker = createWaiterRelay({
      config: () => cfg, cashSessionId: () => "cash",
      now: () => base + elapsed + offset, monotonicNow: () => elapsed,
      process: async () => { runs++; },
      fetch: async () => {
        elapsed += 5_000;
        offset += jump;
        return Response.json({ requests: [{
          requestId: "legacy-request", kind: "rpc", method: "waiter.heartbeat",
          params: {}, expiresAt: base + 4_000,
        }] });
      },
    });
    await worker.tick();
    assert.equal(runs, 0);
  }
});

test("activity tail and lost ACK cache use elapsed time across wall-clock jumps", async () => {
  let elapsed = 0, offset = 0, polls = 0, runs = 0, acks = 0;
  let cash: string | null = "cash";
  const base = 1_800_000_000_000;
  const worker = createWaiterRelay({
    config: () => cfg, cashSessionId: () => cash,
    now: () => base + elapsed + offset, monotonicNow: () => elapsed,
    process: async () => ({ run: ++runs }),
    fetch: async (input) => {
      if (String(input).endsWith("/response")) {
        if (++acks === 1) throw Error("lost ACK");
        return Response.json({ ok: true });
      }
      polls++;
      return Response.json({ serverNow: base + elapsed, requests: [{
        requestId: "cached-request", kind: "rpc", method: "waiter.submitBatch",
        params: {}, expiresAt: base + 300_000,
      }] });
    },
  });
  await worker.tick();
  offset -= 3_600_000;
  elapsed = 3_000;
  cash = null;
  await worker.tick();
  assert.equal(runs, 1);
  assert.equal(acks, 2);
  elapsed = 120_001 + 3_000;
  await worker.tick();
  assert.equal(polls, 2);
});

test("healthy polls continue after wall-clock jumps between ticks", async () => {
  for (const jump of [-86_400_000, -3_600_000, -60_000, 60_000]) {
    let elapsed = 0, offset = 20_000;
    const sequences: number[] = [];
    const worker = createWaiterRelay({
      config: () => cfg, cashSessionId: () => "cash",
      now: () => 1_800_000_000_000 + elapsed + offset,
      monotonicNow: () => elapsed, process: async () => null,
      fetch: async (_input, init) => {
        sequences.push(Number(new Headers(init?.headers).get("x-pos-poll-sequence")));
        return Response.json({ requests: [] });
      },
    });
    await worker.tick();
    elapsed += 1_000;
    offset += jump;
    await worker.tick();
    assert.equal(sequences.length, 2);
    assert.ok(sequences[1]! > sequences[0]!);
    assert.equal(worker.diagnostics().failed, false);
  }
});
