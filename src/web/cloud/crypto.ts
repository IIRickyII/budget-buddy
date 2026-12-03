// End-to-end encryption for the cloud copy of a budget. Everything is
// encrypted in the browser before it leaves; the backend only stores
// ciphertext and the encrypted ("wrapped") data key.
//
//   data key      random AES-256 key that encrypts the budget and the API key
//   password key  PBKDF2(password)       -> wraps the data key
//   recovery key  PBKDF2(recovery code)  -> wraps the data key too, for when the password is reset
//
// Every ciphertext is bound to its user and purpose with AES-GCM additional
// data, so a blob can't be moved to another user or field without failing.

export type Bytes = Uint8Array<ArrayBuffer>;

/** OWASP's 2023 figure for PBKDF2-HMAC-SHA256. */
export const PASSWORD_ITERATIONS = 600_000;
/** Recovery codes carry 125 random bits, so fewer rounds are enough. */
export const RECOVERY_ITERATIONS = 100_000;
export const MIN_PASSWORD_LENGTH = 12;

const encoder = new TextEncoder();

export class WrongSecret extends Error {
  constructor() {
    super("That password or recovery code doesn't unlock this budget.");
  }
}

export function randomBytes(length: number): Bytes {
  return crypto.getRandomValues(new Uint8Array(length));
}

/** A copy backed by a plain ArrayBuffer, as Web Crypto expects. */
export function toBytes(view: Uint8Array): Bytes {
  return new Uint8Array(view);
}

export const purpose = (uid: string, what: "data-key" | "budget" | "api-key", detail?: string): Bytes =>
  encoder.encode(`budget-buddy:${what}:${uid}${detail === undefined ? "" : `:${detail}`}`);

export interface Sealed {
  iv: Bytes;
  data: Bytes;
}

export async function seal(key: CryptoKey, plain: Bytes, aad: Bytes): Promise<Sealed> {
  const iv = randomBytes(12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, plain));
  return { iv, data };
}

/** Throws WrongSecret when the key is wrong or the data was changed. */
export async function unseal(key: CryptoKey, sealed: Sealed, aad: Bytes): Promise<Bytes> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.iv, additionalData: aad }, key, sealed.data));
  } catch {
    throw new WrongSecret();
  }
}

async function secretKey(secret: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", encoder.encode(secret.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

/** The data key, encrypted under a password or recovery code. */
export interface WrappedKey {
  salt: Bytes;
  iterations: number;
  iv: Bytes;
  data: Bytes;
}

export function newDataKey(): Bytes {
  return randomBytes(32);
}

export async function wrapDataKey(raw: Bytes, secret: string, iterations: number, aad: Bytes): Promise<WrappedKey> {
  const salt = randomBytes(16);
  const sealed = await seal(await secretKey(secret, salt, iterations), raw, aad);
  return { salt, iterations, ...sealed };
}

export async function unwrapDataKey(wrapped: WrappedKey, secret: string, aad: Bytes): Promise<Bytes> {
  if (wrapped.iterations < RECOVERY_ITERATIONS || wrapped.iterations > 10_000_000) throw new WrongSecret();
  return unseal(await secretKey(secret, wrapped.salt, wrapped.iterations), wrapped, aad);
}

/** The data key as a non-extractable key: usable on this device, never readable as bytes. */
export function importDataKey(raw: Bytes): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// Recovery codes: 25 characters of Crockford base32 (no I, L, O, U), shown in five groups.
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function newRecoveryCode(): string {
  const bytes = randomBytes(25);
  const chars = Array.from(bytes, (b) => ALPHABET[b & 31]);
  return [0, 5, 10, 15, 20].map((i) => chars.slice(i, i + 5).join("")).join("-");
}

/** Accepts the code however it was typed: any case, with or without dashes and spaces. */
export function normalizeRecoveryCode(input: string): string {
  const clean = input.toUpperCase().replace(/[\s-]/g, "").replace(/[IL]/g, "1").replace(/O/g, "0");
  return /^[0-9A-HJKMNP-TV-Z]{25}$/.test(clean) ? clean : "";
}

export async function gzip(bytes: Bytes): Promise<Bytes> {
  return toBytes(new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()));
}

export async function gunzip(bytes: Bytes): Promise<Bytes> {
  return toBytes(new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()));
}

export async function sha256(bytes: Bytes): Promise<Bytes> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

export function encodeText(text: string): Bytes {
  return encoder.encode(text);
}

export function decodeText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}
