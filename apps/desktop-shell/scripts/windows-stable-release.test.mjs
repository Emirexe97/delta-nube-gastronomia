import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  runStableRelease,
  STABLE_KEY_ID,
  stableProfile,
} from "./windows-stable-release.mjs";
import { runPilotRelease } from "./windows-pilot-release.mjs";
import { initializeStableKey } from "./windows-stable-key.mjs";

test("stable signing uses real verifier format and is isolated from pilot", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "windows-stable-release-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const prompt = async () => Buffer.from("ephemeral-stable-test");
  const {
    publicPath: pub,
    privatePath: priv,
    fingerprint: fp,
  } = await initializeStableKey(join(dir, "key"), prompt);
  const artifact = join(dir, "DeltaNubeGastronomia-0.1.38.exe"),
    manifest = join(dir, "release.json");
  const bytes = Buffer.from("inert test artifact");
  await writeFile(artifact, bytes);
  const metadataPath = join(dir, "build-metadata.json");
  const metadata = {
    ...stableProfile,
    version: "0.1.38",
    artifact: "DeltaNubeGastronomia-0.1.38.exe",
    keyId: STABLE_KEY_ID,
    fingerprint: fp,
    artifactSha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const at = (offset) =>
    new Date(Date.now() + offset).toISOString().replace(/\.\d{3}Z$/, "Z");
  const trusted = ["--public-key", pub, "--fingerprint", fp];
  const release = [
    ...trusted,
    "--key-id",
    STABLE_KEY_ID,
    "--installed-version",
    "0.1.37",
    "--artifact",
    artifact,
  ];
  const args = [
    "sign",
    ...release,
    "--private-key",
    priv,
    "--version",
    "0.1.38",
    "--sequence",
    "42",
    "--issued-at",
    at(-60000),
    "--expires-at",
    at(3600000),
    "--out",
    manifest,
  ];
  assert.match(
    await runStableRelease(
      ["recovery-check", ...trusted, "--private-key", priv],
      prompt,
    ),
    /Recovery check passed/,
  );
  for (const mismatch of [
    { fingerprint: "0".repeat(64) },
    { artifactSha256: "0".repeat(64) },
    { enabled: false },
  ]) {
    await writeFile(metadataPath, JSON.stringify({ ...metadata, ...mismatch }));
    await assert.rejects(
      runStableRelease(args, () =>
        assert.fail("must reject before unlocking the key"),
      ),
      /metadata does not match/,
    );
  }
  await writeFile(metadataPath, JSON.stringify(metadata));
  await runStableRelease(args, prompt);
  const envelope = JSON.parse(await readFile(manifest, "utf8"));
  const payload = JSON.parse(Buffer.from(envelope.payload, "base64"));
  assert.equal(envelope.keyId, STABLE_KEY_ID);
  assert.equal(payload.channel, "stable");
  assert.match(payload.artifactPath, /^versions\/0\.1\.38\//);
  assert.match(
    await runStableRelease(["verify", ...release, "--manifest", manifest]),
    /Verified Windows stable release/,
  );
  await assert.rejects(
    runPilotRelease(["verify", ...release, "--manifest", manifest]),
    /TARGET/,
  );
  await assert.rejects(runStableRelease(args, prompt), { code: "EEXIST" });
  await assert.rejects(
    runStableRelease(
      args.map((v, i, a) => (a[i - 1] === "--key-id" ? "pilot-test" : v)),
      prompt,
    ),
    /require key id/,
  );
  const wrongFp = [...release];
  wrongFp[3] = "0".repeat(64);
  await assert.rejects(
    runStableRelease(["verify", ...wrongFp, "--manifest", manifest]),
    /fingerprint does not match/,
  );
  await writeFile(artifact, Buffer.alloc(bytes.length));
  await assert.rejects(
    runStableRelease(["verify", ...release, "--manifest", manifest]),
    /ARTIFACT/,
  );
});
