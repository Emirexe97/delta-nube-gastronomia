// @ts-expect-error Node runs TypeScript test sources directly.
import { readWindowsUpdateKeys } from "./windows-update-trust.ts";
import type { WindowsPin as PilotPin } from "./windows-update-trust.ts";

// Populate only in an isolated, reviewed pilot build.
const compiledPilotPins: readonly PilotPin[] = [];

export function readWindowsPilotKeys(
  pins: readonly PilotPin[] = compiledPilotPins,
) {
  return readWindowsUpdateKeys(pins);
}
