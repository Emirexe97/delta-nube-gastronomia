import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { signLease, devicePublicKeyFingerprint, verifyDeviceProof, verifyLease, leaseAccess } from "@gastronomy/licensing";
// @ts-expect-error Node 24 runs TypeScript test files directly.
import { DesktopLicensing } from "./licensing.ts";

const DAY = 86_400_000;
const future = (days: number, now: number) =>
  new Date(now + days * DAY).toISOString();
function keys() {
  const pair = generateKeyPairSync("ed25519");
  return {
    publicKey: pair.publicKey
      .export({ type: "spki", format: "pem" })
      .toString(),
    privateKey: pair.privateKey
      .export({ type: "pkcs8", format: "pem" })
      .toString(),
  };
}
function responseToken(
  installationId: string,
  now: number,
  privateKey: string,
  fields: Partial<{
    licenseId: string;
    revision: number;
    paidThrough: string;
    businessName: string;
    status: "ACTIVE" | "SUSPENDED";
    trial: { startedAt: string; endsAt: string };
    transferSettings: import("@gastronomy/licensing").TransferSettings;
  }> = {},
) {
  return signLease(
    {
      schema: 1,
      product: "delta-nube-gastronomia",
      licenseId: fields.licenseId ?? "license_123",
      installationId,
      businessName: fields.businessName ?? "Demo",
      issuedAt: new Date(now).toISOString(),
      paidThrough: fields.paidThrough ?? future(20, now),
      graceUntil: fields.trial?.endsAt ?? new Date(
        Date.parse(fields.paidThrough ?? future(20, now)) + 3 * DAY,
      ).toISOString(),
      ...(fields.trial ? { trial: fields.trial } : {}),
      ...(fields.transferSettings ? { transferSettings: fields.transferSettings } : {}),
      revision: fields.revision ?? 1,
      status: fields.status ?? "ACTIVE",
    },
    privateKey,
  );
}

test("signed trial lease ends exactly at 30 days with no grace and rejects malformed trial dates", () => {
  const { publicKey, privateKey } = keys();
  const now = Date.parse("2026-01-01T00:00:00.000Z");
  const startedAt = new Date(now).toISOString();
  const endsAt = new Date(now + 30 * DAY).toISOString();
  const token = signLease({ schema: 1, product: "delta-nube-gastronomia", licenseId: "license_123", installationId: "install_123", businessName: "Demo", issuedAt: startedAt, paidThrough: endsAt, graceUntil: endsAt, trial: { startedAt, endsAt }, revision: 1, status: "ACTIVE" }, privateKey);
  const lease = verifyLease(token, publicKey, "install_123");
  assert.equal(leaseAccess(lease, now + 30 * DAY - 1), "ACTIVE");
  assert.equal(leaseAccess(lease, now + 30 * DAY), "EXPIRED");
  assert.throws(() => signLease({ schema: 1, product: "delta-nube-gastronomia", licenseId: "license_123", installationId: "install_123", businessName: "Demo", issuedAt: startedAt, paidThrough: endsAt, graceUntil: new Date(now + 33 * DAY).toISOString(), trial: { startedAt, endsAt }, revision: 1, status: "ACTIVE" }, privateKey));
});
// Existing code/enrollment endpoint tests model a profile already admitted to
// the legacy recovery path. The migration itself is tested with schema-1 data.
async function initializeLegacy(license: DesktopLicensing, dir: string) {
  try {
    await writeFile(join(dir, "license-state.json"), JSON.stringify({
      schema: 1, installationId: randomUUID(), token: null, lastTrustedTime: 0, maxSeenWallClock: 0,
      lastVerifiedAt: null, revision: 0, businessSession: "LEGACY",
    }), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  await license.initialize();
}
async function setup(
  dir: string,
  getNow: () => number,
  publicKey: string,
  fetcher: typeof fetch,
) {
  const license = new DesktopLicensing({
    userDataPath: dir,
    isPackaged: true,
    now: getNow,
    config: { serverUrl: "https://example.test", publicKey },
    fetch: fetcher,
  });
  await initializeLegacy(license, dir);
  return license;
}

async function setupAiReadyLicense(
  dir: string,
  aiFetch: typeof fetch,
  serverUrl = "https://example.test",
) {
  const { publicKey, privateKey } = keys();
  let challengeCount = 0;
  const fetcher: typeof fetch = async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/challenge")) {
      challengeCount += 1;
      return new Response(JSON.stringify({
        challengeId: challengeCount === 1 ? "enroll-challenge-123" : "ai-challenge-123",
        nonce: challengeCount === 1 ? "e".repeat(43) : "a".repeat(43),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      }));
    }
    if (path.endsWith("/request")) {
      const body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({
        request: {
          id: "request-enrollment-123",
          installationId: body.installationId,
          businessName: body.businessName,
          keyFingerprint: devicePublicKeyFingerprint(body.publicKey),
          status: "APPROVED",
          licenseId: "license_123",
          createdAt: new Date().toISOString(),
        },
        token: responseToken(body.installationId, Date.now(), privateKey),
      }));
    }
    return aiFetch(url, init);
  };
  const license = new DesktopLicensing({
    userDataPath: dir,
    isPackaged: true,
    config: { serverUrl, publicKey },
    safeStorage: {
      encryptString: (value) => Buffer.from(`vault:${value}`),
      decryptString: (value) => value.toString().replace(/^vault:/, ""),
    },
    fetch: fetcher,
  });
  await initializeLegacy(license, dir);
  const status = await license.requestLicenseAccess({ businessName: "Cafe Norte" });
  assert.equal(status.canOperate, true);
  return license;
}

test("development bypasses license; packaged invalid or absent config fails closed", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-license-"));
  try {
    const dev = new DesktopLicensing({ userDataPath: dir, isPackaged: false });
    await dev.initialize();
    assert.equal((await dev.getStatus()).state, "DEVELOPMENT");
    const packaged = new DesktopLicensing({
      userDataPath: dir,
      isPackaged: true,
      config: { serverUrl: "https://example.test", publicKey: "" },
    });
    await packaged.initialize();
    assert.equal((await packaged.getStatus()).state, "NOT_CONFIGURED");
    assert.equal((await packaged.getStatus()).canOperate, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("paid time wins over seven days offline, and persisted lease survives restart", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-license-"));
  try {
    let now = Date.parse("2026-01-01T12:00:00.000Z");
    const { publicKey, privateKey } = keys();
    const license = await setup(
      dir,
      () => now,
      publicKey,
      async (_url, init) => {
        const id = (
          JSON.parse(String(init?.body)) as { installationId: string }
        ).installationId;
        return new Response(
          JSON.stringify({ token: responseToken(id, now, privateKey) }),
          { status: 200 },
        );
      },
    );
    assert.equal((await license.activate("VALID-CODE")).state, "ACTIVE");
    now += 7 * DAY;
    const restarted = await setup(
      dir,
      () => now,
      publicKey,
      async () => {
        throw new Error("offline");
      },
    );
    assert.equal((await restarted.getStatus()).state, "ACTIVE");
    assert.equal((await restarted.getStatus()).canOperate, true);
    now = Date.parse("2026-01-21T12:00:00.000Z");
    assert.equal((await restarted.getStatus()).state, "GRACE");
    now = Date.parse("2026-01-24T12:00:00.000Z");
    assert.equal((await restarted.getStatus()).state, "EXPIRED");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("exact paidThrough starts grace and exact graceUntil is expired", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-license-"));
  try {
    let now = Date.parse("2026-01-01T12:00:00.000Z");
    const { publicKey, privateKey } = keys();
    const license = await setup(
      dir,
      () => now,
      publicKey,
      async (_url, init) =>
        new Response(
          JSON.stringify({
            token: responseToken(
              (JSON.parse(String(init?.body)) as { installationId: string })
                .installationId,
              now,
              privateKey,
            ),
          }),
          { status: 200 },
        ),
    );
    await license.activate("VALID-CODE");
    now += 20 * DAY;
    assert.equal((await license.getStatus()).state, "GRACE");
    now += 3 * DAY;
    assert.equal((await license.getStatus()).state, "EXPIRED");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("tampered token fails closed and backward clock remains blocked despite online verification", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-license-"));
  try {
    let now = Date.parse("2026-01-01T12:00:00.000Z");
    let mono = 1000;
    const { publicKey, privateKey } = keys();
    const license = new DesktopLicensing({
      userDataPath: dir,
      isPackaged: true,
      now: () => now,
      monotonicNow: () => mono,
      config: { serverUrl: "https://example.test", publicKey },
      fetch: async (_url, init) =>
        new Response(
          JSON.stringify({
            token: responseToken(
              (JSON.parse(String(init?.body)) as { installationId: string })
                .installationId,
              now,
              privateKey,
            ),
          }),
          { status: 200 },
        ),
    });
    await initializeLegacy(license, dir);
    await license.activate("VALID-CODE");
    const statePath = join(dir, "license-state.json");
    const state = JSON.parse(await readFile(statePath, "utf8")) as {
      token: string;
    };
    state.token = `${state.token}tampered`;
    await writeFile(statePath, JSON.stringify(state));
    const tampered = await setup(
      dir,
      () => now,
      publicKey,
      async () => {
        throw new Error("offline");
      },
    );
    assert.equal((await tampered.getStatus()).state, "INVALID");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  const dirClock = await mkdtemp(join(tmpdir(), "gastronomy-license-clock-"));
  try {
    let now = Date.parse("2026-01-01T12:00:00.000Z");
    let mono = 1000;
    const { publicKey, privateKey } = keys();
    const license = new DesktopLicensing({
      userDataPath: dirClock,
      isPackaged: true,
      now: () => now,
      monotonicNow: () => mono,
      config: { serverUrl: "https://example.test", publicKey },
      fetch: async (_url, init) =>
        new Response(
          JSON.stringify({
            token: responseToken(
              (JSON.parse(String(init?.body)) as { installationId: string })
                .installationId,
              now,
              privateKey,
            ),
          }),
          { status: 200 },
        ),
    });
    await initializeLegacy(license, dirClock);
    await license.activate("VALID-CODE");
    now -= 6 * 60_000;
    mono += 1000;
    assert.equal((await license.getStatus()).state, "CLOCK_ROLLBACK");
    await license.refresh();
    assert.equal((await license.getStatus()).state, "CLOCK_ROLLBACK");
  } finally {
    await rm(dirClock, { recursive: true, force: true });
  }
});

test("manual renewal accepts a newer revision without changing the current wall time", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-license-renew-"));
  try {
    let now = Date.parse("2026-01-01T12:00:00.000Z");
    const { publicKey, privateKey } = keys();
    let revision = 1;
    let paidThrough = future(20, now);
    let issuedAt = now;
    const license = await setup(
      dir,
      () => now,
      publicKey,
      async (_url, init) =>
        new Response(
          JSON.stringify({
            token: responseToken(
              (JSON.parse(String(init?.body)) as { installationId: string })
                .installationId,
              issuedAt,
              privateKey,
              { revision, paidThrough },
            ),
          }),
          { status: 200 },
        ),
    );
    await license.activate("VALID-CODE");
    now += 10 * DAY;
    issuedAt = now;
    revision = 2;
    paidThrough = future(30, now);
    assert.equal((await license.refresh()).state, "ACTIVE");
    assert.equal((await license.getStatus()).paidThrough, paidThrough);
    now += DAY;
    issuedAt = now;
    revision = 1;
    paidThrough = future(60, now);
    assert.equal(
      (await license.refresh()).paidThrough,
      future(30, Date.parse("2026-01-11T12:00:00.000Z")),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("bad code and installation mismatch return clear generic messages; redirect is rejected", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-license-fail-"));
  try {
    const { publicKey, privateKey } = keys();
    const license = await setup(
      dir,
      () => Date.now(),
      publicKey,
      async (_url, init) => {
        assert.equal((init as RequestInit).redirect, "error");
        return new Response(JSON.stringify({ error: "invalid_activation" }), {
          status: 401,
        });
      },
    );
    const status = await license.activate("WRONG");
    assert.equal(status.state, "UNACTIVATED");
    assert.match(status.message, /código no es válido/i);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  const dir2 = await mkdtemp(join(tmpdir(), "gastronomy-license-mismatch-"));
  try {
    const { publicKey, privateKey } = keys();
    const license = await setup(
      dir2,
      () => Date.now(),
      publicKey,
      async () =>
        new Response(JSON.stringify({ error: "installation_mismatch" }), {
          status: 409,
        }),
    );
    const status = await license.activate("CODE");
    assert.match(status.message, /otra instalación/i);
  } finally {
    await rm(dir2, { recursive: true, force: true });
  }
});

test("online refresh never discards elapsed monotonic time at the expiry boundary", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-license-anchor-"));
  try {
    const start = Date.parse("2026-01-01T12:00:00.000Z");
    let mono = 0;
    let issuedAt = start;
    const { publicKey, privateKey } = keys();
    const license = new DesktopLicensing({
      userDataPath: dir,
      isPackaged: true,
      now: () => start,
      monotonicNow: () => mono,
      config: { serverUrl: "https://example.test", publicKey },
      fetch: async (_url, init) =>
        new Response(
          JSON.stringify({
            token: responseToken(
              JSON.parse(String(init?.body)).installationId,
              issuedAt,
              privateKey,
              { paidThrough: new Date(start - 3 * DAY + 30_000).toISOString() },
            ),
          }),
        ),
    });
    await initializeLegacy(license, dir);
    assert.equal((await license.activate("VALID")).state, "GRACE");
    mono = 25_000;
    issuedAt += 1;
    assert.equal((await license.refresh()).state, "GRACE");
    mono = 30_000;
    assert.equal((await license.getStatus()).state, "EXPIRED");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("no-code request persists only encrypted device key and leaves pending device unable to operate", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-enrollment-"));
  try {
    const { publicKey, privateKey } = keys();
    const calls: string[] = [];
    const license = new DesktopLicensing({
      userDataPath: dir, isPackaged: true, now: Date.now,
      config: { serverUrl: "https://example.test", publicKey },
      safeStorage: { encryptString: (value) => Buffer.from(`encrypted:${value}`), decryptString: (value) => value.toString().replace(/^encrypted:/, "") },
      fetch: async (url, init) => {
        const path = new URL(String(url)).pathname; calls.push(path);
        if (path.endsWith("challenge")) return new Response(JSON.stringify({ challengeId: "challenge-1", nonce: "n".repeat(43), expiresAt: new Date(Date.now() + 60_000).toISOString() }));
        const body = JSON.parse(String(init?.body));
        assert.equal(typeof body.signature, "string");
        assert.equal("webSite" in body, false, "signup URL and phone must never be sent to licensing");
        return new Response(JSON.stringify({ request: { id: "request-123", installationId: body.installationId, businessName: "Cafe Norte", keyFingerprint: devicePublicKeyFingerprint(body.publicKey), status: "PENDING", licenseId: null, createdAt: new Date().toISOString() }, token: responseToken(body.installationId, Date.now(), privateKey) }));
      },
    });
    await initializeLegacy(license, dir);
    const status = await license.requestLicenseAccess({ businessName: "Cafe Norte", webSite: { slug: "cafe-norte", whatsappNumber: "+54 (11) 1234-5678" } });
    assert.equal(status.state, "UNACTIVATED");
    assert.equal(status.canOperate, false);
    assert.equal(status.enrollment?.status, "PENDING");
    assert.deepEqual(calls, ["/v2/devices/challenge", "/v2/devices/request"]);
    const identity = await readFile(join(dir, "device-identity.json"), "utf8");
    assert.match(identity, /encryptedPrivateKey/);
    assert.doesNotMatch(identity, /BEGIN PRIVATE KEY/);
    assert.doesNotMatch(identity, /541112345678|cafe-norte|webSiteTicket/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("approved signed enrollment persists across restart, stays active offline, then follows suspension and reactivation revisions", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-approved-device-"));
  try {
    let now = Date.parse("2026-02-01T12:00:00.000Z");
    const { publicKey, privateKey } = keys();
    let leaseStatus: "ACTIVE" | "SUSPENDED" = "ACTIVE"; let revision = 1; let issue = now; let goOffline = false; let leaseCalls = 0;
    const server = async (url: RequestInfo | URL, init?: RequestInit) => {
      if (goOffline) throw new Error("offline");
      const path = new URL(String(url)).pathname; const body = JSON.parse(String(init?.body));
      if (path.endsWith("challenge")) return new Response(JSON.stringify({ challengeId: "challenge-123", nonce: "x".repeat(43), expiresAt: new Date(now + 60_000).toISOString() }));
      if (path.endsWith("request") || path.endsWith("lease")) {
        if (path.endsWith("lease")) leaseCalls++;
        const purpose = path.endsWith("request") ? "request" as const : "lease" as const;
        assert.equal("webSite" in body, false, "site signup data must not be included in licensing requests");
        const proof = { purpose, challengeId: body.challengeId, nonce: "x".repeat(43), installationId: body.installationId, keyFingerprint: devicePublicKeyFingerprint(body.publicKey), ...(purpose === "request" ? { businessName: body.businessName } : {}) };
        assert.equal(verifyDeviceProof(proof, body.signature, body.publicKey), true);
        const token = responseToken(body.installationId, issue, privateKey, { revision, status: leaseStatus, businessName: "Cafe Norte", paidThrough: future(20, now) });
        return new Response(JSON.stringify({ request: { id: "request-123", installationId: body.installationId, businessName: "Cafe Norte", keyFingerprint: proof.keyFingerprint, status: "APPROVED", licenseId: "license_123", createdAt: new Date(now).toISOString() }, token, ...(purpose === "lease" ? { webSiteTicket: "fresh-ticket-1234567890123456789" } : {}) }));
      }
      throw new Error(`unexpected ${path}`);
    };
    const make = async () => {
      const value = new DesktopLicensing({ userDataPath: dir, isPackaged: true, now: () => now, config: { serverUrl: "https://example.test", publicKey }, safeStorage: { encryptString: (s) => Buffer.from(`vault:${s}`), decryptString: (b) => b.toString().replace(/^vault:/, "") }, fetch: server });
      await initializeLegacy(value, dir); return value;
    };
    const first = await make();
    let selected: { slug: string; whatsappNumber: string } | null = null;
    let provisions = 0;
    let websiteActive = false;
    let accessRefreshes = 0;
    first.setWebSiteProvisioner({ getChoice: () => selected, getStatus: () => ({ state: websiteActive ? "ACTIVE" : selected ? "PENDING" : "NOT_REGISTERED" }), selectChoice: async (choice) => { selected = choice; }, provision: async (ticket, choice) => { provisions++; assert.equal(ticket, "fresh-ticket-1234567890123456789"); assert.deepEqual(choice, { slug: "cafe-norte", whatsappNumber: "541112345678" }); selected = null; websiteActive = true; return { state: "ACTIVE" }; }, refreshAccess: async (ticket) => { accessRefreshes++; assert.equal(ticket, "fresh-ticket-1234567890123456789"); } });
    const active = await first.requestLicenseAccess({ businessName: "Cafe Norte" });
    assert.equal(active.state, "ACTIVE"); assert.equal(active.canOperate, true);
    issue = now + 1;
    assert.equal((await first.registerWebSite({ slug: "cafe-norte", whatsappNumber: "+54 11 1234-5678" })).state, "ACTIVE");
    assert.equal(provisions, 1, "approved existing identity receives a fresh lease ticket on later signup");
    issue = now + 2;
    await first.refresh();
    assert.equal(accessRefreshes, 1);
    const successfulRefreshLeaseCalls = leaseCalls;
    await first.retryWebSiteProvisioning();
    assert.equal(leaseCalls, successfulRefreshLeaseCalls, "the 15-second timer must not refresh an active site after successful access refresh");
    goOffline = true; now += 8 * 86_400_000;
    const restarted = await make();
    assert.equal((await restarted.getStatus()).canOperate, true);
    assert.equal((await restarted.refresh()).canOperate, true);
    goOffline = false; leaseStatus = "SUSPENDED"; revision = 2; issue = now;
    assert.equal((await restarted.refresh()).state, "SUSPENDED");
    leaseStatus = "ACTIVE"; revision = 3; issue = now + 1;
    assert.equal((await restarted.refresh()).state, "ACTIVE");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("invalid challenge/response and unavailable secure storage fail closed without creating plaintext identity", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-enroll-fail-"));
  try {
    const { publicKey } = keys();
    const unavailable = new DesktopLicensing({ userDataPath: dir, isPackaged: true, config: { serverUrl: "https://example.test", publicKey }, safeStorage: { isAvailable: () => false, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() } });
    await initializeLegacy(unavailable, dir);
    const unavailableStatus = await unavailable.requestLicenseAccess({ businessName: "Cafe Norte" });
    assert.equal(unavailableStatus.canOperate, false); assert.match(unavailableStatus.message, /almacenamiento seguro/i);
    assert.equal(await readFile(join(dir, "device-identity.json")).then(() => true, () => false), false);
    const bad = new DesktopLicensing({ userDataPath: dir, isPackaged: true, config: { serverUrl: "https://example.test", publicKey }, safeStorage: { encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() }, fetch: async () => new Response(JSON.stringify({ challengeId: "bad", nonce: "short", expiresAt: new Date(Date.now() + 60_000).toISOString() })) });
    await initializeLegacy(bad, dir);
    const badStatus = await bad.requestLicenseAccess({ businessName: "Cafe Norte" });
    assert.equal(badStatus.canOperate, false); assert.equal(badStatus.enrollment?.status, null);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("enrollment and lease polling serialize instead of consuming each other's responses", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-queue-"));
  try {
    const { publicKey } = keys(); const paths: string[] = []; let release!: () => void;
    let waitFirst = new Promise<void>((resolve) => { release = resolve; });
    const license = new DesktopLicensing({ userDataPath: dir, isPackaged: true, config: { serverUrl: "https://example.test", publicKey }, safeStorage: { encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() }, fetch: async (url, init) => {
      const path = new URL(String(url)).pathname; paths.push(path);
      if (path.endsWith("challenge") && paths.length === 1) await waitFirst;
      if (path.endsWith("challenge")) return new Response(JSON.stringify({ challengeId: "challenge-123", nonce: "z".repeat(43), expiresAt: new Date(Date.now() + 60_000).toISOString() }));
      const body = JSON.parse(String(init?.body ?? "{}"));
      return new Response(JSON.stringify({ request: { id: "request-123", installationId: body.installationId, businessName: "Cafe Norte", keyFingerprint: devicePublicKeyFingerprint(body.publicKey), status: "PENDING", licenseId: null, createdAt: new Date().toISOString() } }));
    } });
    await initializeLegacy(license, dir);
    const request = license.requestLicenseAccess({ businessName: "Cafe Norte" });
    const poll = license.refresh();
    release(); await Promise.all([request, poll]);
    assert.deepEqual(paths, ["/v2/devices/challenge", "/v2/devices/request", "/v2/devices/challenge", "/v2/devices/lease"]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("account activation signs a device lease challenge, persists only email and encrypted identity, and resumes offline", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-account-"));
  try {
    let now = Date.parse("2026-03-01T12:00:00.000Z");
    const { publicKey, privateKey } = keys();
    const calls: string[] = [];
    const safeStorage = { encryptString: (s: string) => Buffer.from(`vault:${s}`), decryptString: (b: Buffer) => b.toString().replace(/^vault:/, "") };
    const fetcher: typeof fetch = async (url, init) => {
      const path = new URL(String(url)).pathname; calls.push(path);
      const body = JSON.parse(String(init?.body));
      if (path.endsWith("challenge")) return new Response(JSON.stringify({ challengeId: "challenge-account", nonce: "q".repeat(43), expiresAt: new Date(now + 60_000).toISOString() }));
      assert.equal(path, "/v2/accounts/activate");
      assert.equal(body.email, "owner@example.com"); assert.equal(body.password, "secret-not-on-disk");
      assert.equal(body.trialProtocol, 1);
      return new Response(JSON.stringify({
        request: { id: "request-account", installationId: body.installationId, businessName: "Cafe Norte", keyFingerprint: devicePublicKeyFingerprint(body.publicKey), status: "APPROVED", licenseId: "license_123", createdAt: new Date(now).toISOString() },
        token: responseToken(body.installationId, now, privateKey), account: { email: "owner@example.com" }, waiterTicket: "waiter-ticket-account-1234567890",
      }));
    };
    const make = async (fetch: typeof globalThis.fetch) => { const value = new DesktopLicensing({ userDataPath: dir, isPackaged: true, now: () => now, config: { serverUrl: "https://example.test", publicKey }, safeStorage, fetch }); await value.initialize(); return value; };
    const license = await make(fetcher);
    const provisioned: unknown[] = [];
    license.setWaiterProvisioner(async (ticket, identity) => { provisioned.push({ ticket, identity }); throw new Error("waiter service offline"); });
    const input = { email: " Owner@Example.com ", password: "secret-not-on-disk" };
    const status = await license.signInAccount(input);
    assert.equal(status.state, "ACTIVE"); assert.deepEqual(status.account, { email: "owner@example.com" });
    assert.deepEqual(license.waiterIdentity(), { installationId: status.installationId, licenseId: "license_123" });
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(provisioned, [{ ticket: "waiter-ticket-account-1234567890", identity: { installationId: status.installationId, licenseId: "license_123" } }]);
    assert.deepEqual(calls, ["/v2/devices/challenge", "/v2/accounts/activate"]);
    const disk = await readFile(join(dir, "license-state.json"), "utf8") + await readFile(join(dir, "device-identity.json"), "utf8");
    assert.doesNotMatch(disk, /secret-not-on-disk/); assert.match(disk, /owner@example.com/); assert.doesNotMatch(disk, /BEGIN PRIVATE KEY/);
    now += DAY;
    const restarted = await make(async () => { throw new Error("offline"); });
    assert.deepEqual((await restarted.getStatus()).account, { email: "owner@example.com" });
    assert.equal((await restarted.getStatus()).canOperate, true);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("business sign-out survives restart, renewals and invalid logins without giving up the device or the lease", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-business-session-"));
  try {
    const start = Date.parse("2026-01-01T00:00:00.000Z");
    const end = start + 20 * DAY;
    const trial = { startedAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() };
    const { publicKey, privateKey } = keys();
    let now = start;
    let issuedAt = start;
    let remoteLicenseId = "license_123";
    let remoteKey: string | undefined;
    const fetcher: typeof fetch = async (url, init) => {
      const path = new URL(String(url)).pathname;
      const body = JSON.parse(String(init?.body));
      if (path === "/v2/devices/challenge") {
        // The original encrypted device key must still be used after restarts and logout.
        remoteKey ??= body.publicKey;
        assert.equal(body.publicKey, remoteKey);
        return new Response(JSON.stringify({ challengeId: "session-challenge-123", nonce: "a".repeat(43), expiresAt: new Date(now + 60_000).toISOString() }));
      }
      assert.ok(path === "/v2/devices/lease" || path === "/v2/accounts/activate");
      if (path.endsWith("/activate")) {
        assert.equal(body.trialProtocol, 1);
        assert.equal(body.supportsTrial20, true);
      }
      if (path.endsWith("/activate") && body.password !== "valid-test-password") {
        return new Response(JSON.stringify({ error: "invalid_credentials" }), { status: 401 });
      }
      const request = {
        id: "request-session-123", installationId: body.installationId, businessName: "Demo",
        keyFingerprint: devicePublicKeyFingerprint(body.publicKey), status: "APPROVED",
        licenseId: remoteLicenseId, createdAt: new Date(start).toISOString(),
      };
      return new Response(JSON.stringify({
        request, ...(body.email ? { account: { email: body.email } } : {}),
        token: responseToken(body.installationId, issuedAt, privateKey, {
          licenseId: remoteLicenseId, paidThrough: trial.endsAt, trial,
          transferSettings: { amountCents: 1250050, holder: "Titular ficticio", bank: "Prueba", alias: "cuenta.demo", accountNumber: null },
        }),
      }));
    };
    const safeStorage = { encryptString: (s: string) => Buffer.from(`vault:${s}`), decryptString: (b: Buffer) => b.toString().slice(6) };
    const make = async () => {
      const license = new DesktopLicensing({ userDataPath: dir, isPackaged: true, now: () => now, monotonicNow: () => 0, config: { serverUrl: "https://example.test", publicKey }, safeStorage, fetch: fetcher });
      await license.initialize();
      return license;
    };
    const first = await make();
    assert.equal((await first.getStatus()).businessSession, "SIGNED_OUT");
    assert.throws(() => first.assertBusinessSession(), /Iniciá sesión/);
    await assert.rejects(first.activate("old-code"), /Iniciá sesión/);
    const signIn = (license: DesktopLicensing, email = "owner@example.com", password = "valid-test-password") => license.signInAccount({ email, password });
    const signedIn = await signIn(first);
    assert.equal(signedIn.businessSession, "SIGNED_IN");
    assert.equal(signedIn.canOperate, true);
    assert.equal(signedIn.transferSettings?.alias, "cuenta.demo");
    assert.deepEqual(signedIn.account, { email: "owner@example.com" });

    const statePath = join(dir, "license-state.json");
    const identityPath = join(dir, "device-identity.json");
    const tokenBefore = JSON.parse(await readFile(statePath, "utf8")).token;
    const identityBefore = await readFile(identityPath, "utf8");
    const signedOut = await first.signOutAccount();
    assert.equal(signedOut.businessSession, "SIGNED_OUT");
    assert.equal(signedOut.canOperate, true, "logout must not alter entitlement");
    assert.equal(signedOut.account, null);
    assert.equal(signedOut.transferSettings, undefined);
    assert.equal(signedOut.businessName, null);
    assert.equal(signedOut.enrollment?.businessName, undefined);
    assert.equal(JSON.parse(await readFile(statePath, "utf8")).token, tokenBefore);
    assert.equal(await readFile(identityPath, "utf8"), identityBefore);

    const restarted = await make();
    assert.equal((await restarted.getStatus()).businessSession, "SIGNED_OUT");
    assert.throws(() => restarted.assertBusinessSession(), /Iniciá sesión/);
    await assert.rejects(restarted.requestLicenseAccess({ businessName: "Other" }), /Iniciá sesión/);
    await assert.rejects(restarted.activate("old-code"), /Iniciá sesión/);
    await assert.rejects(signIn(restarted, "other@example.com"), /vinculada a otra cuenta/);
    await assert.rejects(signIn(restarted, "owner@example.com", "invalid-test-password"), /Email o contraseña incorrectos/);
    now = issuedAt = start + DAY;
    remoteLicenseId = "foreign_license";
    await assert.rejects(signIn(restarted), /vinculada a otra cuenta/);
    assert.equal((await restarted.refresh()).businessSession, "SIGNED_OUT");
    assert.equal(JSON.parse(await readFile(statePath, "utf8")).token, tokenBefore);
    remoteLicenseId = "license_123";
    assert.equal((await restarted.refresh()).businessSession, "SIGNED_OUT");
    const renewalToken = JSON.parse(await readFile(statePath, "utf8")).token;
    assert.notEqual(renewalToken, tokenBefore, "authenticated device renewal alone must not reopen the business session");
    assert.equal((await signIn(restarted)).businessSession, "SIGNED_IN", "a fresh credential proof can receive the same lease");

    await restarted.signOutAccount();
    now = issuedAt = end;
    const expired = await signIn(restarted);
    assert.equal(expired.businessSession, "SIGNED_IN");
    assert.equal(expired.state, "EXPIRED");
    assert.equal(expired.canOperate, false);
    assert.doesNotMatch(await readFile(statePath, "utf8"), /test-password/);
    assert.doesNotMatch(await readFile(identityPath, "utf8"), /test-password/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("migrates account-linked and manual licenses, and preserves the original business during legacy renewal", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-business-migration-"));
  try {
    const { publicKey, privateKey } = keys();
    const now = Date.parse("2026-01-01T00:00:00.000Z");
    const installationId = "legacy-installation-123";
    const statePath = join(dir, "license-state.json");
    const token = responseToken(installationId, now - 10_000, privateKey);
    const oldState = { schema: 1, installationId, token, lastTrustedTime: now, maxSeenWallClock: now, lastVerifiedAt: new Date(now).toISOString(), revision: 1 };
    const prepare = async (accountEmail?: string) => {
      await writeFile(statePath, JSON.stringify(accountEmail ? { ...oldState, accountEmail } : oldState));
      return setup(dir, () => now, publicKey, async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ token: responseToken(body.installationId, now, privateKey, { licenseId: body.code === "same-license" ? "license_123" : "foreign_license" }) }));
      });
    };
    const manual = await prepare();
    assert.equal((await manual.getStatus()).businessSession, "LEGACY");
    assert.equal((await manual.getStatus()).canOperate, true);
    assert.doesNotThrow(() => manual.assertBusinessSession());
    assert.equal((await manual.activate("other-license")).canOperate, true);
    assert.equal(JSON.parse(await readFile(statePath, "utf8")).token, token);
    assert.equal((await manual.activate("same-license")).businessSession, "LEGACY");
    assert.notEqual(JSON.parse(await readFile(statePath, "utf8")).token, token);
    const priorAccount = await prepare("owner@example.com");
    assert.equal((await priorAccount.getStatus()).businessSession, "SIGNED_IN");
    assert.deepEqual((await priorAccount.getStatus()).account, { email: "owner@example.com" });
    assert.equal((await priorAccount.signOutAccount()).businessSession, "SIGNED_OUT");
    await assert.rejects(priorAccount.activate("same-license"), /Iniciá sesión/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("account failures are actionable and preserve the existing lease; identity alone never changes legacy refresh", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-account-fail-"));
  try {
    const { publicKey, privateKey } = keys(); let now = Date.now();
    const license = new DesktopLicensing({ userDataPath: dir, isPackaged: true, now: () => now, config: { serverUrl: "https://example.test", publicKey }, safeStorage: { encryptString: s => Buffer.from(s), decryptString: b => b.toString() }, fetch: async (url, init) => {
      const path = new URL(String(url)).pathname; const body = JSON.parse(String(init?.body));
      if (path.endsWith("challenge")) return new Response(JSON.stringify({ challengeId: "challenge-account", nonce: "q".repeat(43), expiresAt: new Date(now + 60_000).toISOString() }));
      if (path.endsWith("accounts/activate")) return new Response(JSON.stringify({ error: "invalid_credentials" }), { status: 401 });
      if (path.endsWith("activate")) return new Response(JSON.stringify({ token: responseToken(body.installationId, now, privateKey) }));
      assert.equal(path, "/v1/verify", "unacknowledged account identity must not switch legacy refresh to v2");
      return new Response(JSON.stringify({ token: responseToken(body.installationId, now, privateKey) }));
    } });
    await initializeLegacy(license, dir);
    await license.activate("VALID-CODE");
    const before = await readFile(join(dir, "license-state.json"), "utf8");
    await assert.rejects(license.signInAccount({ email: "owner@example.com", password: "wrong" }), /Email o contraseña incorrectos/);
    assert.equal(await readFile(join(dir, "license-state.json"), "utf8"), before);
    await license.refresh();
    assert.equal((await license.getStatus()).state, "ACTIVE");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("rejects credential-bearing server URLs and supports enforced local licensing tests", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-account-config-"));
  try {
    const { publicKey } = keys();
    const insecure = new DesktopLicensing({ userDataPath: dir, isPackaged: true, config: { serverUrl: "https://user:pass@example.test", publicKey } });
    await insecure.initialize(); assert.equal((await insecure.getStatus()).state, "NOT_CONFIGURED");
    const enforced = new DesktopLicensing({ userDataPath: dir, isPackaged: false, enforceLicense: true, config: { serverUrl: "https://example.test", publicKey } });
    await enforced.initialize(); assert.equal((await enforced.getStatus()).state, "UNACTIVATED");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("account activation times out stalled response bodies and rejects oversized bodies without replacing a valid lease", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-account-body-"));
  try {
    const { publicKey, privateKey } = keys(); const now = Date.now();
    let mode: "stall" | "oversize" = "stall";
    const fetcher: typeof fetch = async (url, init) => {
      const path = new URL(String(url)).pathname; const body = JSON.parse(String(init?.body));
      if (path.endsWith("challenge")) return new Response(JSON.stringify({ challengeId: "challenge-body", nonce: "q".repeat(43), expiresAt: new Date(now + 60_000).toISOString() }));
      if (path.endsWith("/v1/activate")) return new Response(JSON.stringify({ token: responseToken(body.installationId, now, privateKey) }));
      if (mode === "stall") return new Response(new ReadableStream<Uint8Array>({ start() { /* intentionally never completes */ } }));
      return new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(16 * 1024 + 1)); controller.close(); } }));
    };
    const license = new DesktopLicensing({ userDataPath: dir, isPackaged: true, now: () => now, config: { serverUrl: "https://example.test", publicKey }, safeStorage: { encryptString: s => Buffer.from(s), decryptString: b => b.toString() }, fetch: fetcher });
    await initializeLegacy(license, dir); await license.activate("VALID");
    const tokenBefore = JSON.parse(await readFile(join(dir, "license-state.json"), "utf8")).token;
    await assert.rejects(license.signInAccount({ email: "owner@example.com", password: "secret" }), /No se pudo conectar/);
    assert.equal(JSON.parse(await readFile(join(dir, "license-state.json"), "utf8")).token, tokenBefore);
    mode = "oversize";
    await assert.rejects(license.signInAccount({ email: "owner@example.com", password: "secret" }), /respuesta de licencia inválida/);
    assert.equal(JSON.parse(await readFile(join(dir, "license-state.json"), "utf8")).token, tokenBefore);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("POS AI sends only the signed prompt assertion and validates its response", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-pos-ai-proof-"));
  try {
    let captured: { url: string; init?: RequestInit } | undefined;
    const license = await setupAiReadyLicense(dir, async (url, init) => {
      captured = { url: String(url), init };
      return new Response(JSON.stringify({
        questionId: "sales-today",
        remaining: { user: 7, merchant: 80 },
      }));
    });
    const result = await license.askPosAssistantAi({
      actorId: "operator-user-123",
      requestId: "request-pos-ai-123",
      prompt: "  ¿Cuánto vendimos hoy?  ",
    });
    assert.deepEqual(result, {
      ok: true,
      questionId: "sales-today",
      remaining: { user: 7, merchant: 80 },
    });
    assert.equal(captured?.url, "https://example.test/v2/pos/ai");
    assert.equal(captured?.init?.redirect, "error");
    assert.equal(captured?.init?.method, "POST");
    const body = JSON.parse(String(captured?.init?.body));
    assert.deepEqual(Object.keys(body).sort(), [
      "actorId",
      "challengeId",
      "installationId",
      "prompt",
      "publicKey",
      "requestId",
      "signature",
    ]);
    assert.equal(body.prompt, "¿Cuánto vendimos hoy?");
    assert.equal("pin" in body, false);
    assert.equal("staffNumber" in body, false);
    assert.equal("orderId" in body, false);
    assert.equal("productId" in body, false);
    const proof = {
      purpose: "pos-ai" as const,
      challengeId: body.challengeId,
      nonce: "a".repeat(43),
      installationId: body.installationId,
      keyFingerprint: devicePublicKeyFingerprint(body.publicKey),
      actorId: body.actorId,
      requestId: body.requestId,
      prompt: body.prompt,
    };
    assert.equal(verifyDeviceProof(proof, body.signature, body.publicKey), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("POS AI requires HTTPS and rejects redirects and malformed server responses", async () => {
  const insecureDir = await mkdtemp(join(tmpdir(), "gastronomy-pos-ai-http-"));
  try {
    let insecureFetches = 0;
    const insecure = new DesktopLicensing({
      userDataPath: insecureDir,
      isPackaged: true,
      config: { serverUrl: "http://example.test", publicKey: keys().publicKey },
      fetch: async () => { insecureFetches += 1; throw new Error("must not fetch"); },
    });
    await insecure.initialize();
    await assert.rejects(insecure.askPosAssistantAi({
      actorId: "operator-user-123",
      requestId: "request-pos-ai-123",
      prompt: "Consulta",
    }));
    assert.equal(insecureFetches, 0);
  } finally {
    await rm(insecureDir, { recursive: true, force: true });
  }

  for (const [name, aiFetch] of [
    ["redirect", async (_url: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(init?.redirect, "error");
      throw new TypeError("redirect disallowed");
    }],
    ["bad payload", async () => new Response("{}")],
    ["oversized response", async () => new Response("x".repeat(16 * 1024 + 1))],
  ] as const) {
    const dir = await mkdtemp(join(tmpdir(), `gastronomy-pos-ai-${name.replaceAll(" ", "-")}-`));
    try {
      const license = await setupAiReadyLicense(dir, aiFetch);
      await assert.rejects(license.askPosAssistantAi({
        actorId: "operator-user-123",
        requestId: "request-pos-ai-123",
        prompt: "Consulta",
      }));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test("POS AI maps quotas and rejects unbounded remaining counts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-pos-ai-quota-"));
  try {
    const license = await setupAiReadyLicense(dir, async () => new Response(
      JSON.stringify({
        error: "merchant_daily_limit",
        retryAfter: 3600,
        remaining: { user: 3, merchant: 0 },
      }),
      { status: 429 },
    ));
    assert.deepEqual(await license.askPosAssistantAi({
      actorId: "operator-user-123",
      requestId: "request-pos-ai-123",
      prompt: "Consulta",
    }), {
      ok: false,
      code: "merchant_daily_limit",
      retryAfter: 3600,
      remaining: { user: 3, merchant: 0 },
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  const invalidDir = await mkdtemp(join(tmpdir(), "gastronomy-pos-ai-unbounded-"));
  try {
    const license = await setupAiReadyLicense(invalidDir, async () => new Response(
      JSON.stringify({ questionId: "sales-today", remaining: { user: 100_001, merchant: 1 } }),
    ));
    await assert.rejects(license.askPosAssistantAi({
      actorId: "operator-user-123",
      requestId: "request-pos-ai-123",
      prompt: "Consulta",
    }));
  } finally {
    await rm(invalidDir, { recursive: true, force: true });
  }
});

test("POS AI request timeout is approximately sixteen seconds", async (context) => {
  const dir = await mkdtemp(join(tmpdir(), "gastronomy-pos-ai-timeout-"));
  try {
    let aiSignal: AbortSignal | undefined;
    let entered!: () => void;
    const aiEntered = new Promise<void>((resolve) => { entered = resolve; });
    const license = await setupAiReadyLicense(dir, async (_url, init) => {
      aiSignal = init?.signal as AbortSignal;
      entered();
      return new Promise<Response>((_resolve, reject) => {
        aiSignal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      });
    });
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const pending = license.askPosAssistantAi({
      actorId: "operator-user-123",
      requestId: "request-pos-ai-123",
      prompt: "Consulta",
    });
    await aiEntered;
    context.mock.timers.tick(15_999);
    assert.equal(aiSignal?.aborted, false);
    context.mock.timers.tick(1);
    await assert.rejects(pending);
    assert.equal(aiSignal?.aborted, true);
  } finally {
    context.mock.timers.reset();
    await rm(dir, { recursive: true, force: true });
  }
});
