import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "tsup";
import {
  publicPin,
  stableBundleOptions,
  validateReleaseVersion,
  prepareWindowsPackage,
} from "./windows-stable-build.mjs";
import { STABLE_KEY_ID } from "./windows-stable-release.mjs";
import { fingerprint } from "./windows-release-tools.mjs";
import tsupConfig from "../tsup.config.ts";

const shell = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);

async function fixture(t) {
  const temp = await realpath(tmpdir());
  const stage = await mkdtemp(join(temp, "dn-stable-test-"));
  t.after(async () => {
    const target = await realpath(stage);
    assert.equal(dirname(target), temp);
    assert.match(basename(target), /^dn-stable-test-/);
    await rm(target, { recursive: true, force: true });
  });
  const { publicKey } = generateKeyPairSync("ed25519");
  const file = join(stage, "public.pem");
  const spkiPem = publicKey.export({ type: "spki", format: "pem" });
  await writeFile(file, spkiPem);
  const pin = { keyId: STABLE_KEY_ID, spkiPem, sha256: fingerprint(publicKey) };
  return { stage, file, pin };
}

test("transition builds require a new, aligned stable version", () => {
  for (const v of ["0.1.50", "0.1.9", "0.0.99", "0.1.51-beta", "0.1.051"]) {
    assert.throws(() => validateReleaseVersion(v, v));
  }
  assert.throws(() => validateReleaseVersion("0.1.51", "0.1.52"));
  for (const v of ["0.1.51", "0.2.0", "1.0.0"]) validateReleaseVersion(v, v);
});

test("builder only takes a pinned, single public SPKI, never private material or a custom feed", async (t) => {
  const { stage, pin, file } = await fixture(t);
  const args = ["--public-key", file, "--fingerprint", pin.sha256];
  assert.deepEqual(await publicPin(args), pin);
  await assert.rejects(
    publicPin([...args, "--feed-url", "https://example.com"]),
  );
  await assert.rejects(publicPin([...args, "--private-key", file]));
  await assert.rejects(
    publicPin([...args.slice(0, -1), "0".repeat(64)]),
    /fingerprint/,
  );
  assert.throws(() => stableBundleOptions(stage, { ...pin, keyId: "pilot" }));
  assert.throws(() =>
    stableBundleOptions(stage, { ...pin, sha256: "0".repeat(64) }),
  );
  await writeFile(file, pin.spkiPem + pin.spkiPem);
  await assert.rejects(publicPin(args), /one PUBLIC KEY/);
});

test("isolated build stages only the stable config; real runtime enables only matching Windows x64", async (t) => {
  const { stage, pin } = await fixture(t);
  const config = await prepareWindowsPackage(stage, pin);
  assert.equal(config.appId, "com.deltanube.gastronomy");
  assert.equal(config.files.includes("updates-config.json"), false);
  assert.equal(config.files.includes("dist/**/*"), false);
  assert.equal(config.files.filter((f) => f.to === "dist").length, 1);
  assert.equal(config.files.filter((f) => f.to === ".").length, 1);
  assert.equal(config.publish, undefined);
  const configPath = join(stage, "config", "updates-config.json");
  const profile = JSON.parse(await readFile(configPath));
  assert.deepEqual(profile, {
    enabled: true,
    target: "win32-x64",
    mode: "windows-ed25519-v1",
    feedUrl:
      "https://actualizaciones.deltanubeweb.com/gastronomia/windows/x64/",
  });
  const bundle = await readFile(join(stage, "dist", "main.js"));
  assert.ok(bundle.includes(pin.sha256));
  assert.equal(
    JSON.parse(await readFile(join(shell, "updates-config.json"))).enabled,
    false,
  );
  const options = {
    isPackaged: true,
    platform: "win32",
    arch: "x64",
    currentVersion: "0.1.51",
    configPath,
    resourcesPath: stage,
    appPath: stage,
    userDataPath: stage,
    onWindowsInstallerLaunched: () => assert.fail("no installation expected"),
  };
  for (const stable of [true, false]) {
    // Run the actual compiled factory without checking the network or launching Electron.
    const outDir = join(stage, stable ? "stable" : "normal");
    await build({
      ...stableBundleOptions(stage, pin),
      outDir,
      entry: {
        runtime: join(shell, "src", "update-runtime.ts").replaceAll("\\", "/"),
      },
      define: stable
        ? stableBundleOptions(stage, pin).define
        : tsupConfig.define,
      noExternal: [/^js-yaml$/, /^argparse$/],
      silent: true,
    });
    const { createUpdateRuntime } = require(join(outDir, "runtime.js"));
    const state = async (overrides = {}) => {
      const instance = await createUpdateRuntime({ ...options, ...overrides });
      const result = instance.getStatus().state;
      instance.dispose();
      return result;
    };
    assert.equal(await state(), stable ? "IDLE" : "DISABLED");
    assert.equal(await state({ platform: "darwin" }), "DISABLED");
    assert.equal(await state({ arch: "arm64" }), "DISABLED");
    assert.equal(await state({ isPackaged: false }), "DISABLED");
    await writeFile(
      configPath,
      JSON.stringify({ ...profile, feedUrl: "https://example.com/" }),
    );
    assert.equal(await state(), "DISABLED");
    await writeFile(configPath, JSON.stringify(profile));
  }
});
