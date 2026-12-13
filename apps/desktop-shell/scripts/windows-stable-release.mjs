#!/usr/bin/env node
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WINDOWS_SIGNED_FEED } from "../src/windows-update-trust.ts";
import {
  runWindowsRelease,
  readHiddenPassphrase,
  formatWindowsReleaseError,
} from "./windows-release-tools.mjs";

export const STABLE_KEY_ID = "gastronomia-stable-01";
export const stableProfile = Object.freeze({
  enabled: true,
  target: "win32-x64",
  mode: "windows-ed25519-v1",
  feedUrl: WINDOWS_SIGNED_FEED,
});
export const stableArtifactName = (version) =>
  `DeltaNubeGastronomia-${version}.exe`;

export async function runStableRelease(args, prompt = readHiddenPassphrase) {
  return runWindowsRelease(args, prompt, {
    channel: "stable",
    fixedKeyId: STABLE_KEY_ID,
    artifactName: stableArtifactName,
    buildProfile: stableProfile,
  });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    console.log(await runStableRelease(process.argv.slice(2)));
  } catch (error) {
    console.error(formatWindowsReleaseError(error));
    process.exitCode = 1;
  }
}
