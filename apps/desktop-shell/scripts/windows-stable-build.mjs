// Windows x64 only. Build with a public pin; signing is a separate, offline operation.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { build } from "tsup";
import tsupConfig from "../tsup.config.ts";
import { readWindowsUpdateKeys } from "../src/windows-update-trust.ts";
import { fingerprint, loadPublicKey } from "./windows-release-tools.mjs";
import {
  STABLE_KEY_ID,
  stableArtifactName,
  stableProfile as feedConfig,
} from "./windows-stable-release.mjs";

const script = fileURLToPath(import.meta.url);
const shell = resolve(dirname(script), "..");
const require = createRequire(import.meta.url);
const desktop = require("../package.json");
const root = require("../../../package.json");
const usage =
  "pnpm --filter @gastronomy/desktop-shell dist:stable:win --public-key <stable-public.pem> --fingerprint <sha256>";

export function validateReleaseVersion(version, rootVersion) {
  if (
    typeof version !== "string" ||
    !/^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(version) ||
    rootVersion !== version
  )
    throw new Error(
      "Expected matching stable versions in root and desktop package.json.",
    );
  const [major, minor, patch] = version.split(".").map(Number);
  if (!major && (minor < 1 || (minor === 1 && patch <= 50)))
    throw new Error(
      "Prepare a new release after 0.1.50 before building the Windows transition installer.",
    );
}

export async function publicPin(args) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      tokens: true,
      options: {
        "public-key": { type: "string" },
        fingerprint: { type: "string" },
      },
    });
  } catch {
    throw new Error(usage);
  }
  const { "public-key": path, fingerprint: sha256 } = parsed.values;
  if (
    parsed.tokens.length !== 2 ||
    !path ||
    !/^[a-f0-9]{64}$/.test(sha256 ?? "")
  )
    throw new Error(usage);
  const key = await loadPublicKey(path);
  if (fingerprint(key) !== sha256)
    throw new Error("Public key does not match the authorized fingerprint.");
  return {
    keyId: STABLE_KEY_ID,
    sha256,
    spkiPem: key.export({ type: "spki", format: "pem" }),
  };
}

export function stableBundleOptions(stage, pin) {
  assert.equal(pin.keyId, STABLE_KEY_ID);
  readWindowsUpdateKeys([pin]);
  return {
    ...tsupConfig,
    config: false,
    entry: tsupConfig.entry.map((entry) =>
      join(shell, entry).replaceAll("\\", "/"),
    ),
    outDir: join(stage, "dist"),
    sourcemap: false,
    define: {
      ...tsupConfig.define,
      __DN_WINDOWS_STABLE_PIN__: JSON.stringify(pin),
    },
  };
}

export async function prepareWindowsPackage(stage, pin) {
  await build(stableBundleOptions(stage, pin));
  const configDir = join(stage, "config");
  await mkdir(configDir);
  await writeFile(
    join(configDir, "updates-config.json"),
    JSON.stringify(feedConfig),
    { flag: "wx" },
  );
  const base = desktop.build;
  // Only replace the normal bundle and the disabled config in this isolated FileSet.
  const files = base.files.map((entry) => {
    if (entry === "dist/**/*") return { from: join(stage, "dist"), to: "dist" };
    if (entry === "updates-config.json")
      return { from: configDir, to: ".", filter: ["updates-config.json"] };
    return entry;
  });
  return {
    ...base,
    files,
    directories: { ...base.directories, output: join(stage, "output") },
    nsis: { ...base.nsis, artifactName: stableArtifactName(desktop.version) },
    // rebuild:native already ran with exactly this Electron version.
    npmRebuild: false,
  };
}

export async function inspectWindowsPackage(stage, pin) {
  const builder = createRequire(
    require.resolve("electron-builder/package.json"),
  );
  const lib = createRequire(builder.resolve("app-builder-lib/package.json"));
  const asar = lib("@electron/asar");
  const archive = join(
    stage,
    "output",
    "win-unpacked",
    "resources",
    "app.asar",
  );
  const extract = (name) => asar.extractFile(archive, name);
  const pkg = JSON.parse(extract("package.json"));
  assert.equal(pkg.name, desktop.name);
  assert.equal(pkg.version, desktop.version);
  assert.equal(pkg.main, desktop.main);
  assert.deepEqual(JSON.parse(extract("updates-config.json")), feedConfig);
  const main = extract(pkg.main);
  if (
    !main.equals(await readFile(join(stage, pkg.main))) ||
    ![
      pin.keyId,
      pin.sha256,
      pin.spkiPem.split("\n")[1],
      feedConfig.feedUrl,
    ].every((value) => main.includes(value))
  )
    throw new Error("Packaged Windows bundle does not match the pinned build.");
  if (
    asar
      .listPackage(archive)
      .some((path) =>
        /(?:^|[\\/])(?:licensing-secrets|\.env(?:\..*)?|[^\\/]*\.(?:pem|pfx|key|sqlite|dnbak))(?:[\\/]|$)/i.test(
          path,
        ),
      )
  )
    throw new Error("Unexpected sensitive files in packaged application.");
}

function node(...args) {
  execFileSync(process.execPath, args, {
    cwd: shell,
    stdio: "inherit",
    windowsHide: true,
  });
}

async function run(args) {
  if (args.length === 1 && args[0] === "--help") return console.log(usage);
  if (process.platform !== "win32" || process.arch !== "x64")
    throw new Error("Windows x64 is required.");
  const pin = await publicPin(args);
  const version = desktop.version;
  validateReleaseVersion(version, root.version);
  assert.equal(
    require("../updates-config.json").enabled,
    false,
    "Do not enable updates in the default configuration.",
  );
  const pnpm = process.env.npm_execpath;
  if (!pnpm) throw new Error(usage);
  const releases = join(shell, "release");
  const destination = join(releases, version, "windows-stable");
  if (existsSync(destination))
    throw new Error("Stable release already exists; refusing to overwrite.");
  await mkdir(releases, { recursive: true });
  const stage = await mkdtemp(join(await realpath(releases), ".stable-stage-"));
  try {
    node(pnpm, "--filter", "@gastronomy/web", "build");
    node("scripts/stage-renderer.mjs");
    node(pnpm, "rebuild:native");
    const config = await prepareWindowsPackage(stage, pin);
    const configPath = join(stage, "builder.json");
    await writeFile(configPath, JSON.stringify(config), { flag: "wx" });
    node(
      require.resolve("electron-builder/cli.js"),
      "--config",
      configPath,
      "--win",
      "nsis",
      "--x64",
      "--publish",
      "never",
    );
    await inspectWindowsPackage(stage, pin);
    const artifact = stableArtifactName(version);
    const installer = join(stage, "output", artifact);
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(installer)) hash.update(chunk);
    const ready = join(stage, "ready");
    await mkdir(ready);
    await rename(installer, join(ready, artifact));
    await writeFile(
      join(ready, "build-metadata.json"),
      JSON.stringify(
        {
          version,
          artifact,
          artifactSha256: hash.digest("hex"),
          ...feedConfig,
          keyId: pin.keyId,
          fingerprint: pin.sha256,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx" },
    );
    await mkdir(dirname(destination), { recursive: true });
    await rename(ready, destination);
    console.log(
      "Local Windows build (not published):",
      join(destination, artifact),
    );
  } finally {
    const target = await realpath(stage);
    assert.equal(dirname(target), await realpath(releases));
    assert.match(basename(target), /^\.stable-stage-/);
    await rm(target, { recursive: true, force: true, maxRetries: 3 });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
