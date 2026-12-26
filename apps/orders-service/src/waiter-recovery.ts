import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// The phone retains a sealed receipt and a non-exportable signing key. The
// relay keeps ONLY the wrapping key, on the existing revocable session row.
// Neither the receipt nor a copy of that row is a login credential.
export function issueRecovery(wrappingKey: string, token: string) {
  const secret = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(wrappingKey, "hex"), iv);
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.update(token, "utf8"), cipher.final()]);
  const ticket = Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
  return { ticket, secret: secret.toString("base64") };
}

// Only the requesting browser retains the non-exportable delivery key.
// This second envelope lets it recover an undelivered backup after a
// restart without persisting a bearer, PIN, invitation or unsealed ticket.
export function sealPairBackup(deliveryKey: string, backup: ReturnType<typeof issueRecovery> & { id: string }) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(deliveryKey, "hex"), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(backup), "utf8"), cipher.final()]);
  return Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString("base64");
}

export function openRecovery(wrappingKey: string, ticket: string, nonce: string, proof: string) {
  if (!/^[A-Za-z0-9_-]{138,251}$/.test(ticket) || !/^[a-f0-9]{64}$/.test(proof)) return;
  const data = Buffer.from(ticket, "base64url");
  if (data.toString("base64url") !== ticket) return;
  try {
    const cipher = createDecipheriv("aes-256-gcm", Buffer.from(wrappingKey, "hex"), data.subarray(0, 12));
    cipher.setAuthTag(data.subarray(12, 28));
    const plain = Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
    const expected = createHmac("sha256", plain.subarray(0, 32)).update("waiter-recovery-v1:" + nonce).digest();
    if (timingSafeEqual(expected, Buffer.from(proof, "hex"))) return plain.subarray(32).toString("utf8");
  } catch {
    // All invalid receipts have the same external failure.
  }
}
