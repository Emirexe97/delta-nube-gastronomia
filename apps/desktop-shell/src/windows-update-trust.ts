import { createHash, createPublicKey, type KeyObject } from "node:crypto";

export const WINDOWS_SIGNED_FEED =
  "https://actualizaciones.deltanubeweb.com/gastronomia/windows/x64/";

export type WindowsPin = Readonly<{
  keyId: string;
  spkiPem: string;
  sha256: string;
}>;

// tsup replaces this expression with null in normal builds. The dedicated
// Windows build supplies only the reviewed public pin, never runtime config.
declare const __DN_WINDOWS_STABLE_PIN__: WindowsPin | null;

export function readWindowsStableKeys(): ReadonlyMap<string, KeyObject> {
  const pin =
    typeof __DN_WINDOWS_STABLE_PIN__ === "undefined"
      ? null
      : __DN_WINDOWS_STABLE_PIN__;
  return readWindowsUpdateKeys(pin ? [pin] : []);
}

export function readWindowsUpdateKeys(
  pins: readonly WindowsPin[],
): ReadonlyMap<string, KeyObject> {
  const keys = new Map<string, KeyObject>();
  for (const { keyId, spkiPem, sha256 } of pins) {
    if (
      !/^[a-z0-9][a-z0-9-]{0,47}$/.test(keyId) ||
      keys.has(keyId) ||
      !/^-----BEGIN PUBLIC KEY-----\r?\n(?:[A-Za-z0-9+/=]+\r?\n)+-----END PUBLIC KEY-----(?:\r?\n)?$/.test(
        spkiPem,
      ) ||
      !/^[0-9a-f]{64}$/.test(sha256)
    ) {
      throw new Error("Invalid Windows update trust pin");
    }
    const key = createPublicKey(spkiPem);
    if (
      key.asymmetricKeyType !== "ed25519" ||
      createHash("sha256")
        .update(key.export({ type: "spki", format: "der" }))
        .digest("hex") !== sha256
    ) {
      throw new Error("Windows update key does not match its pin");
    }
    keys.set(keyId, key);
  }
  return keys;
}
