import assert from "node:assert/strict";
import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { initializeStableKey, runStableKey } from "./windows-stable-key.mjs";

async function temporary(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "windows-stable-key-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("creates encrypted Ed25519 PKCS8 and matching SPKI without exposing passphrase", async (t) => {
  const root = await temporary(t);
  const out = path.join(root, "keys");
  const secret = Buffer.from("test-passphrase-123");
  let calls = 0;
  const result = await initializeStableKey(out, async () => {
    calls++;
    return Buffer.from(secret);
  });
  assert.equal(calls, 2);
  assert.match(result.fingerprint, /^[a-f0-9]{64}$/);
  const privatePem = await readFile(result.privatePath);
  const publicPem = await readFile(result.publicPath);
  assert.match(privatePem.toString(), /BEGIN ENCRYPTED PRIVATE KEY/);
  assert.match(publicPem.toString(), /BEGIN PUBLIC KEY/);
  assert.throws(() =>
    createPrivateKey({ key: privatePem, format: "pem", passphrase: "wrong" }),
  );
  const privateKey = createPrivateKey({
    key: privatePem,
    format: "pem",
    passphrase: secret,
  });
  const publicKey = createPublicKey(publicPem);
  assert.equal(privateKey.asymmetricKeyType, "ed25519");
  assert.equal(publicKey.asymmetricKeyType, "ed25519");
  assert.deepEqual(
    createPublicKey(privateKey).export({ type: "spki", format: "der" }),
    publicKey.export({ type: "spki", format: "der" }),
  );
  assert.equal(
    createHash("sha256")
      .update(publicKey.export({ type: "spki", format: "der" }))
      .digest("hex"),
    result.fingerprint,
  );
});

test("rejects overwrite and invalid/mismatched passphrases without leaving key files", async (t) => {
  const root = await temporary(t);
  const out = path.join(root, "keys");
  await assert.rejects(
    initializeStableKey(out, async () => Buffer.from("short")),
    /at least 16/,
  );
  await assert.rejects(readdir(out), { code: "ENOENT" });
  let promptCount = 0;
  const mismatchOut = path.join(root, "mismatch");
  await assert.rejects(
    initializeStableKey(mismatchOut, async () =>
      Buffer.from(
        ++promptCount === 1 ? "first-passphrase" : "second-passphrase",
      ),
    ),
    /do not match/,
  );
  await assert.rejects(readdir(mismatchOut), { code: "ENOENT" });
  const goodOut = path.join(root, "good");
  await initializeStableKey(goodOut, async () =>
    Buffer.from("matching-passphrase"),
  );
  await assert.rejects(
    initializeStableKey(goodOut, async () =>
      Buffer.from("matching-passphrase"),
    ),
    /already exists/,
  );
  assert.deepEqual((await readdir(goodOut)).sort(), [
    "stable-private.pem",
    "stable-public.pem",
  ]);
});

test("rejects repository paths reached through a symlink", async (t) => {
  const root = await temporary(t);
  const alias = path.join(root, "repo-link");
  await symlink(path.resolve("."), alias, "junction");
  await assert.rejects(
    runStableKey(["init", "--out-dir", path.join(alias, "keys")], async () =>
      Buffer.from("matching-passphrase"),
    ),
    /outside the repository/,
  );
});

test("CLI parser accepts only init and one out-dir option", async () => {
  await assert.rejects(
    runStableKey(["init", "--out-dir", "a", "--out-dir", "b"]),
    /Unexpected or invalid option|exactly one/,
  );
  await assert.rejects(
    runStableKey(["init", "--out-dir", "a", "--passphrase", "secret"]),
    /Unexpected or invalid option/,
  );
});
