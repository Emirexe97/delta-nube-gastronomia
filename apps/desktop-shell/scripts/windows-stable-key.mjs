#!/usr/bin/env node
import { generateKeyPairSync } from "node:crypto";
import { mkdir, open, realpath, rm, rmdir } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { readHiddenPassphrase, fingerprint } from "./windows-release-tools.mjs";

const SCRIPT = fileURLToPath(import.meta.url);
const REPO_ROOT = resolve(dirname(SCRIPT), "../../..");
const USAGE = `Generate the production Windows stable Ed25519 key pair (run on its production host):
  node scripts/windows-stable-key.mjs init --out-dir <new-directory-outside-repository>

The encrypted private key is protected by a hidden passphrase entered twice.
Keep stable-private.pem offline and separately pin the printed SHA-256 fingerprint.`;

class StableKeyError extends Error {}

function inside(parent, candidate) {
  const rel = relative(parent, candidate);
  return (
    rel === "" ||
    (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel))
  );
}

function parse(args) {
  if (args.length === 1 && args[0] === "--help") return null;
  if (args[0] !== "init")
    throw new StableKeyError("Expected init; see --help.");
  let parsed;
  try {
    parsed = parseArgs({
      args: args.slice(1),
      options: { "out-dir": { type: "string" } },
      tokens: true,
    });
  } catch {
    throw new StableKeyError("Unexpected or invalid option; see --help.");
  }
  if (
    parsed.tokens.length !== 1 ||
    parsed.tokens[0].name !== "out-dir" ||
    !parsed.values["out-dir"]
  )
    throw new StableKeyError("Expected exactly one --out-dir; see --help.");
  return parsed.values["out-dir"];
}

async function promptPair(prompt) {
  const first = await prompt();
  try {
    if (!Buffer.isBuffer(first) || first.length < 16)
      throw new StableKeyError("Passphrase must be at least 16 bytes.");
    const second = await prompt();
    try {
      if (
        !Buffer.isBuffer(second) ||
        first.length !== second.length ||
        !first.equals(second)
      )
        throw new StableKeyError("Passphrases do not match.");
      return Buffer.from(first);
    } finally {
      second?.fill?.(0);
    }
  } finally {
    first?.fill?.(0);
  }
}

export async function initializeStableKey(
  outDir,
  prompt = readHiddenPassphrase,
) {
  const target = resolve(outDir);
  if (
    /^[\\/]{2}/.test(target) ||
    /:/.test(target.replace(/^[A-Za-z]:[\\/]/, ""))
  )
    throw new StableKeyError("Use a local directory.");
  const canonicalAncestor = await realpath(dirname(target)).catch(() => {
    throw new StableKeyError(
      "The output directory's parent must already exist.",
    );
  });
  const repo = await realpath(REPO_ROOT);
  if (inside(repo, canonicalAncestor))
    throw new StableKeyError(
      "The output directory must be outside the repository.",
    );
  let createdDirectory = false;
  const privatePath = resolve(target, "stable-private.pem");
  const publicPath = resolve(target, "stable-public.pem");
  let privateCreated = false;
  let publicCreated = false;
  let passphrase;
  try {
    await mkdir(target);
    createdDirectory = true;
    passphrase = await promptPair(prompt);
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const privatePem = privateKey.export({
      type: "pkcs8",
      format: "pem",
      cipher: "aes-256-cbc",
      passphrase,
    });
    const publicPem = publicKey.export({ type: "spki", format: "pem" });
    const privateHandle = await open(privatePath, "wx", 0o600);
    privateCreated = true;
    try {
      await privateHandle.writeFile(privatePem);
    } finally {
      await privateHandle.close();
    }
    const publicHandle = await open(publicPath, "wx", 0o644);
    publicCreated = true;
    try {
      await publicHandle.writeFile(publicPem);
    } finally {
      await publicHandle.close();
    }
    return { fingerprint: fingerprint(publicKey), privatePath, publicPath };
  } catch (error) {
    if (publicCreated) await rm(publicPath, { force: true }).catch(() => {});
    if (privateCreated) await rm(privatePath, { force: true }).catch(() => {});
    if (createdDirectory) await rmdir(target).catch(() => {});
    if (error instanceof StableKeyError) throw error;
    if (error?.code === "EEXIST")
      throw new StableKeyError("Output already exists; refusing to overwrite.");
    throw new StableKeyError("Cannot complete key generation.");
  } finally {
    passphrase?.fill(0);
  }
}

export async function runStableKey(args, prompt = readHiddenPassphrase) {
  const outDir = parse(args);
  if (outDir === null) return USAGE;
  const result = await initializeStableKey(outDir, prompt);
  return `Created Windows stable key pair. SHA-256 fingerprint: ${result.fingerprint}\nPrivate key: ${result.privatePath}\nPublic key: ${result.publicPath}`;
}

if (process.argv[1] && resolve(process.argv[1]) === SCRIPT) {
  try {
    console.log(await runStableKey(process.argv.slice(2)));
  } catch (error) {
    console.error(
      error instanceof StableKeyError
        ? error.message
        : "Cannot complete key generation.",
    );
    process.exitCode = 1;
  }
}
