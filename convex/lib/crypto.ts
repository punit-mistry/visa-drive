import { ConvexError } from "convex/values";

/* ============================================================================
 * Webhook signature helpers, shared by every HTTP route that verifies an HMAC
 * (Razorpay, WhatsApp). The Convex default runtime has no Node `crypto`, so
 * these use Web Crypto.
 * ========================================================================== */

const hexLookup = "0123456789abcdef";

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (const byte of bytes) {
    out += hexLookup[byte >> 4] + hexLookup[byte & 15];
  }
  return out;
}

/**
 * Constant-time string comparison.
 *
 * The Convex default runtime has no Node `crypto`, so there is no
 * `timingSafeEqual`. Comparing every character and OR-ing the differences
 * keeps the runtime independent of where the first mismatch is, which is what
 * stops an attacker recovering a signature byte by byte.
 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/** `body` may be raw bytes: verify those exactly as received, decode afterwards. */
export async function hmacSha256Hex(secret: string, body: string | ArrayBuffer): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, typeof body === "string" ? encoder.encode(body) : body);
  return toHex(signature);
}

/* ============================================================================
 * Credential vault: AES-256-GCM via Web Crypto.
 *
 * Ciphertext format: `v1:<base64 iv>:<base64 ciphertext+tag>`.
 *
 * Call these from ACTIONS only. Queries and mutations in Convex run with
 * seeded, deterministic randomness, so an IV drawn there could repeat — and a
 * repeated (key, IV) pair breaks GCM. Actions get real entropy.
 *
 * There is deliberately no plaintext fallback: with no usable key every
 * function here throws `CREDENTIALS_NOT_CONFIGURED`.
 * ========================================================================== */

export const CREDENTIALS_KEY_VERSION = 1;

function notConfigured(): never {
  throw new ConvexError({
    code: "CREDENTIALS_NOT_CONFIGURED",
    message: "Secure credential storage is not configured.",
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

async function loadCredentialKey(): Promise<CryptoKey> {
  const raw = process.env.CREDENTIALS_ENCRYPTION_KEY;
  if (!raw) notConfigured();

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(raw.trim());
  } catch {
    return notConfigured();
  }
  if (bytes.length !== 32) notConfigured();

  return await crypto.subtle.importKey(
    "raw",
    bytes as unknown as BufferSource,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Throws `CREDENTIALS_NOT_CONFIGURED` unless a valid key is present. */
export async function assertCredentialKeyConfigured(): Promise<void> {
  await loadCredentialKey();
}

export async function encryptSecret(plaintext: string): Promise<string> {
  const key = await loadCredentialKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as unknown as BufferSource },
    key,
    new TextEncoder().encode(plaintext),
  );
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(data))}`;
}

export async function decryptSecret(cipher: string): Promise<string> {
  const key = await loadCredentialKey();
  const parts = cipher.split(":");
  if (parts.length !== 3 || parts[0] !== "v1") {
    throw new ConvexError({
      code: "CREDENTIALS_UNREADABLE",
      message: "The stored credentials could not be read.",
    });
  }
  try {
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: base64ToBytes(parts[1]) as unknown as BufferSource },
      key,
      base64ToBytes(parts[2]) as unknown as BufferSource,
    );
    return new TextDecoder().decode(plain);
  } catch {
    // Never echo the ciphertext or the underlying error.
    throw new ConvexError({
      code: "CREDENTIALS_UNREADABLE",
      message: "The stored credentials could not be read.",
    });
  }
}
