import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  runWindowsRelease,
  readHiddenPassphrase,
  formatWindowsReleaseError,
} from "./windows-release-tools.mjs";

export { readHiddenPassphrase };

export async function runPilotRelease(args, prompt = readHiddenPassphrase) {
  return runWindowsRelease(args, prompt, { channel: "pilot" });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    console.log(await runPilotRelease(process.argv.slice(2)));
  } catch (error) {
    // Do not dump raw exceptions: they can contain user-supplied arguments or paths.
    console.error(formatWindowsReleaseError(error));
    process.exitCode = 1;
  }
}
