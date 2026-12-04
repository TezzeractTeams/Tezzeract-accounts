import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/**
 * SHA-256, hex encoded.
 *
 * Used for two jobs: keying rate-limit rows so an email or IP is not stored in
 * the clear, and keying token storage so a database dump yields no usable
 * bearer token. Both inputs are high-entropy or low-value, so a plain digest
 * is the right tool; this is not password hashing, which Supabase owns.
 */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

/** Compare two strings without leaking their common prefix through timing. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  // timingSafeEqual throws on a length mismatch, which would itself be a leak.
  // Compare digests so the buffers are always the same size.
  return timingSafeEqual(
    createHash("sha256").update(left).digest(),
    createHash("sha256").update(right).digest(),
  );
}

/**
 * Encrypt and authenticate a JSON value with AES-256-GCM, for state that has to
 * round-trip through the browser without being readable or forgeable there.
 * `purpose` separates keys, so a value sealed for one use cannot be replayed
 * as another. Expired, tampered or foreign values unseal to undefined.
 */
function sealKey(secret: string, purpose: string): Buffer {
  return createHash("sha256").update(`${purpose}\0${secret}`, "utf8").digest();
}

export function seal(value: unknown, secret: string, purpose: string, ttlSeconds: number): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealKey(secret, purpose), iv);
  const plaintext = JSON.stringify({ v: value, exp: Date.now() + ttlSeconds * 1000 });
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export function unseal<T>(sealed: string, secret: string, purpose: string): T | undefined {
  try {
    const raw = Buffer.from(sealed, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", sealKey(secret, purpose), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    const plaintext = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    const parsed = JSON.parse(plaintext.toString("utf8")) as { v: T; exp: number };
    return parsed.exp > Date.now() ? parsed.v : undefined;
  } catch {
    return undefined;
  }
}

/** URL-safe random token, for values we mint ourselves (CSRF, nonces). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
