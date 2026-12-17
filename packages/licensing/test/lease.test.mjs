import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import {
  DAY_MS,
  GRACE_MS,
  parseLease,
  signLease,
  verifyLease,
  leaseAccess,
  licenseAllowsMethod,
} from "../dist/index.js";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const { publicKey: otherPublicKey } = generateKeyPairSync("ed25519");
const privatePem = privateKey.export({ type: "pkcs8", format: "pem" });
const publicPem = publicKey.export({ type: "spki", format: "pem" });
const otherPublicPem = otherPublicKey.export({ type: "spki", format: "pem" });
const installationId = "installation_123456";
const validLease = (overrides = {}) => {
  const paidThrough = "2027-01-21T00:00:00.000Z";
  return {
    schema: 1,
    product: "delta-nube-gastronomia",
    licenseId: "license_123456",
    installationId,
    businessName: "Comercio de prueba",
    issuedAt: "2027-01-01T00:00:00.000Z",
    paidThrough,
    graceUntil: new Date(Date.parse(paidThrough) + GRACE_MS).toISOString(),
    revision: 1,
    status: "ACTIVE",
    ...overrides,
  };
};

test("Ed25519 leases round-trip and are installation-bound", () => {
  const lease = validLease();
  const token = signLease(lease, privatePem);
  assert.deepEqual(verifyLease(token, publicPem, installationId), lease);
  assert.throws(
    () => verifyLease(token, publicPem, "another_installation"),
    /otra instalación/,
  );
});

test("rejects tampering, a different verification key, and oversized tokens", () => {
  const token = signLease(validLease(), privatePem);
  const [payload, signature] = token.split(".");
  const altered = `${Buffer.from(JSON.stringify(validLease({ businessName: "alterado" }))).toString("base64url")}.${signature}`;
  assert.throws(() => verifyLease(altered, publicPem, installationId));
  assert.throws(() => verifyLease(token, otherPublicPem, installationId));
  assert.throws(() =>
    verifyLease(`${"a".repeat(8193)}.AA`, publicPem, installationId),
  );
});

test("validates product, schema, dates, grace arithmetic, and positive safe revision", () => {
  for (const overrides of [
    { schema: 2 },
    { product: "another-product" },
    { paidThrough: "not-a-date" },
    { issuedAt: "2027-01-01" },
    { graceUntil: "2027-01-24T00:00:00.001Z" },
    { revision: 0 },
    { revision: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.throws(() => parseLease(validLease(overrides)));
  assert.throws(() => parseLease(null));
  assert.throws(() => signLease(validLease({ product: "bad" }), privatePem));
});

test("trial lease validator accepts new 20-day and previously issued 30-day terms only", () => {
  const startedAt = "2027-01-01T00:00:00.000Z";
  for (const days of [20, 30]) {
    const endsAt = new Date(Date.parse(startedAt) + days * DAY_MS).toISOString();
    const lease = validLease({ paidThrough: endsAt, graceUntil: endsAt, trial: { startedAt, endsAt } });
    assert.deepEqual(parseLease(lease), lease);
    assert.deepEqual(verifyLease(signLease(lease, privatePem), publicPem, installationId), lease);
  }
  const started = Date.parse(startedAt);
  const endsAt = new Date(started + 21 * DAY_MS).toISOString();
  assert.throws(() => parseLease(validLease({ paidThrough: endsAt, graceUntil: endsAt, trial: { startedAt, endsAt } })), /Prueba gratuita inválida/);
});

test("active paid term wins while offline; paidThrough and grace end are exclusive", () => {
  const lease = validLease();
  const paid = Date.parse(lease.paidThrough);
  const grace = Date.parse(lease.graceUntil);
  assert.equal(leaseAccess(lease, paid - 20 * DAY_MS), "ACTIVE");
  assert.equal(leaseAccess(lease, paid - 7 * DAY_MS), "ACTIVE");
  assert.equal(leaseAccess(lease, paid - 1), "ACTIVE");
  assert.equal(leaseAccess(lease, paid), "GRACE");
  assert.equal(leaseAccess(lease, grace - 1), "GRACE");
  assert.equal(leaseAccess(lease, grace), "EXPIRED");
  assert.equal(
    leaseAccess(validLease({ status: "SUSPENDED" }), paid - 1),
    "SUSPENDED",
  );
});

test("expired mode allows explicit read-only methods and rejects unknown or money-moving methods", () => {
  assert.equal(licenseAllowsMethod("bootstrap", false), true);
  assert.equal(licenseAllowsMethod("getPriceBooks", false), true);
  assert.equal(licenseAllowsMethod("savePriceBook", false), false);
  assert.equal(licenseAllowsMethod("assignPriceBooks", false), false);
  assert.equal(licenseAllowsMethod("getLicenseStatus", false), true);
  assert.equal(licenseAllowsMethod("createBackup", false), true);
  assert.equal(licenseAllowsMethod("inspectBackup", false), true);
  assert.equal(licenseAllowsMethod("getAutomaticBackups", false), true);
  assert.equal(licenseAllowsMethod("getShiftDiagnostics", false), true);
  assert.equal(licenseAllowsMethod("getKitchenCircuit", false), true);
  assert.equal(licenseAllowsMethod("recordKitchenMilestone", false), false);
  assert.equal(licenseAllowsMethod("configureAutomaticBackups", false), false);
  assert.equal(licenseAllowsMethod("newUnreviewedMethod", false), false);
  assert.equal(licenseAllowsMethod("createOrder", false), false);
  assert.equal(licenseAllowsMethod("addPayment", false), false);
  assert.equal(licenseAllowsMethod("closeCashSession", false), false);
  assert.equal(licenseAllowsMethod("createOrder", true), true);
});

test("the optional transfer offer is signed, bounded, and independent of access", () => {
  const transferSettings = { amountCents: 100050, holder: "Titular de prueba", bank: "Banco de prueba",
    alias: "demo.local", accountNumber: null };
  const lease = validLease({ transferSettings });
  const token = signLease(lease, privatePem);
  const received = verifyLease(token, publicPem, installationId);
  assert.deepEqual(received.transferSettings, transferSettings);
  assert.equal(leaseAccess(received, Date.parse(received.graceUntil)), "EXPIRED");
  const changed = { ...lease, transferSettings: { ...transferSettings, alias: "otro.alias" } };
  const tampered = Buffer.from(JSON.stringify(changed)).toString("base64url") + "." + token.split(".")[1];
  assert.throws(() => verifyLease(tampered, publicPem, installationId));
  for (const patch of [{ amountCents: 0 }, { amountCents: 1.1 }, { alias: null },
    { bank: " " }, { holder: "x".repeat(121) }, { accountNumber: "123" }, { extra: 1 }])
    assert.throws(() => parseLease(validLease({ transferSettings: { ...transferSettings, ...patch } })));
});
