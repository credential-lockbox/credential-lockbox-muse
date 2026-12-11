// What an age key looks like, defined once for the whole app.
//
// KEY_TYPES is the single table of the key types this app accepts, and
// every value that encodes a key's shape is derived from it: the
// recipient checks (server and page), the setDelivery input cap, the
// paste cleaner's extraction, and the blob header's stanza allowlist. It
// is the same table the core scripts hold (credential-lockbox DESIGN.md,
// "Key types"). test/keyShapes.test.ts pins this table to a literal copy
// of the core's (compare the two by hand when either changes) and checks
// the shapes against the core's pinned test vectors.
//
// Three rules keep the table from being an injection point:
//   1. It is compiled-in constants only. No value in it ever comes from
//      config, the environment, a store record or any other data, so
//      nothing an attacker can influence reaches a pattern built from it.
//   2. It is the allowlist. A key is accepted because its type is listed;
//      tag, plugin and SSH recipients stay refused because they aren't.
//      Never widen a check to "any well-formed bech32 key": setDelivery
//      trusts and pins the recipient it accepts. Adding a type is a
//      reviewed code change here and in the core.
//   3. Caps derived from the table keep an independent absolute ceiling,
//      so a new row can't quietly raise what the app accepts or stores.
//
// This module has no imports, so both the server actions and the page
// use it.

export type KeyType = {
  readonly name: string;
  readonly recipientPrefix: string;
  readonly recipientLength: number;
  readonly identityPrefix: string;
  readonly identityLength: number;
  readonly stanza: string;
};

export const KEY_TYPES: readonly KeyType[] = Object.freeze([
  Object.freeze({
    name: "classic",
    recipientPrefix: "age1",
    recipientLength: 62,
    identityPrefix: "AGE-SECRET-KEY-1",
    identityLength: 74,
    stanza: "X25519",
  }),
  Object.freeze({
    name: "post-quantum",
    recipientPrefix: "age1pq1",
    recipientLength: 1959,
    identityPrefix: "AGE-SECRET-KEY-PQ-1",
    identityLength: 77,
    stanza: "mlkem768x25519",
  }),
]);

/** The bech32 alphabet, lower case (a recipient's data characters). */
const BECH32_LOWER = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/** The independent ceiling on any recipient the app accepts as input,
 * whatever the table says. */
export const RECIPIENT_ABSOLUTE_CEILING = 4096;

/** The longest listed recipient, plus a margin, capped by the ceiling.
 * Used as setDelivery's input limit. */
export const RECIPIENT_INPUT_CAP = Math.min(
  Math.max(...KEY_TYPES.map((t) => t.recipientLength)) + 64,
  RECIPIENT_ABSOLUTE_CEILING,
);

/** The recipient stanza types a blob's header may carry. The app is
 * stricter than the core here: the core's consume.py also accepts
 * "*-grease" stanzas (rage adds them), while the app accepts exactly one
 * stanza, since its own library (typage 0.3.1) writes no grease. See #24. */
export const STANZA_TYPES: readonly string[] = Object.freeze(KEY_TYPES.map((t) => t.stanza));

/** The table's rows, longest prefix first. Not load-bearing today: "1"
 * isn't in the bech32 alphabet, so no classic key can start "age1pq1",
 * and a prefix alone never decides a type (length and alphabet do). */
const BY_PREFIX = [...KEY_TYPES].sort((a, b) => b.recipientPrefix.length - a.recipientPrefix.length);

function allBech32(value: string, from: number, to: number): boolean {
  for (let i = from; i < to; i++) {
    if (!BECH32_LOWER.includes(value.charAt(i))) return false;
  }
  return true;
}

/** The listed type whose prefix the value starts with, or null. The
 * value isn't checked further: recipientKeyType does that. */
export function recipientTypeByPrefix(value: string): KeyType | null {
  return BY_PREFIX.find((t) => value.startsWith(t.recipientPrefix)) ?? null;
}

/** The listed type the value is a well-formed recipient of, or null.
 * Well-formed is a listed prefix, that row's exact length, and the rest
 * all lower-case bech32. */
export function recipientKeyType(value: string): KeyType | null {
  for (const t of BY_PREFIX) {
    if (
      value.startsWith(t.recipientPrefix) &&
      value.length === t.recipientLength &&
      allBech32(value, t.recipientPrefix.length, value.length)
    ) {
      return t;
    }
  }
  return null;
}

/** The lengths of the listed types, for messages: "62 (classic) or
 * 1959 (post-quantum)". */
function lengthsText(): string {
  return KEY_TYPES.map((t) => `${t.recipientLength} (${t.name})`).join(" or ");
}

/** Shape-check a candidate recipient against the table. Returns an error
 * message, or null when it's a well-formed recipient of a listed type. */
export function recipientShapeError(recipient: string): string | null {
  if (recipientKeyType(recipient)) return null;
  const byPrefix = recipientTypeByPrefix(recipient);
  if (!byPrefix) {
    return "Recipient must be an age public key (it starts with “age1”).";
  }
  const lengthFits = KEY_TYPES.some(
    (t) => recipient.startsWith(t.recipientPrefix) && recipient.length === t.recipientLength,
  );
  if (!lengthFits) {
    return `Recipient must be ${lengthsText()} characters long (got ${recipient.length}).`;
  }
  return "Recipient contains a character that doesn't belong in an age key, or isn't a listed key type.";
}

/** Find a complete recipient of a listed type anywhere in the text (with
 * no whitespace in it), the first one in the text. A post-quantum key is
 * extracted whole: a classic match can't start inside one, since the "1"
 * after "age1pq" isn't bech32 and no other "age1" occurs in it. (The
 * longest type is tried first at each position anyway.) Returns null
 * when none is found. */
export function extractRecipientToken(text: string): string | null {
  const byLength = [...KEY_TYPES].sort((a, b) => b.recipientLength - a.recipientLength);
  let at = text.indexOf("age1");
  while (at !== -1) {
    for (const t of byLength) {
      const candidate = text.slice(at, at + t.recipientLength);
      if (recipientKeyType(candidate) === t) return candidate;
    }
    at = text.indexOf("age1", at + 1);
  }
  return null;
}

/** The key's fingerprint, the same for every type, in the format the
 * maintainer chose for the core scripts' --fingerprint as well (the core
 * change that prints it there is still to come): SHA-256 over the recipient's ASCII
 * bytes exactly as age-keygen -y prints it (no newline), the first 16
 * bytes, lower-case hex, in 8 groups of 4 separated by single spaces. */
export async function recipientFingerprint(recipient: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(recipient));
  const hex = Array.from(new Uint8Array(digest).subarray(0, 16))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return (hex.match(/.{4}/g) ?? []).join(" ");
}

const AGE_HEADER = "age-encryption.org/v1";

/** The type named by each recipient stanza ("-> TYPE args…") in an age
 * header, in order. */
export function headerStanzaTypes(headerLines: readonly string[]): string[] {
  return headerLines
    .filter((line) => line.startsWith("-> "))
    .map((line) => line.slice(3).split(" ")[0] ?? "");
}

/**
 * Shape-check a candidate blob the same way Ciphertext Intake does.
 * Returns an error message, or null when the blob is well-formed: base64
 * on one line, an age v1 header, and exactly one recipient stanza, of a
 * listed type.
 */
export function blobShapeError(blob: string): string | null {
  if (blob.length < 200 || blob.length > 65536) {
    return `Blob must be 200–65536 characters long (got ${blob.length}).`;
  }
  // Printable ASCII only (base64 alphabet plus padding, single line).
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(blob)) {
    return "Blob must be a single line of base64 characters.";
  }
  let decoded: Buffer;
  try {
    decoded = Buffer.from(blob, "base64");
  } catch {
    return "Blob does not base64-decode.";
  }
  // Canonical round-trip: rejects padding/alphabet tricks Buffer tolerates.
  if (decoded.toString("base64") !== blob) {
    return "Blob is not canonical base64.";
  }
  const head = decoded.subarray(0, 4096).toString("latin1");
  const headerEnd = head.indexOf("\n---");
  if (headerEnd === -1) {
    return "Blob has no complete age header.";
  }
  const lines = head.slice(0, headerEnd).split("\n");
  if (lines[0] !== AGE_HEADER) {
    return "Blob does not start with the age v1 header.";
  }
  // Exactly one stanza, of a listed type, with its arguments after it.
  const stanzas = lines.filter((line) => line.startsWith("-> "));
  const stanza = stanzas[0] ?? "";
  if (stanzas.length !== 1 || !STANZA_TYPES.some((t) => stanza.startsWith(`-> ${t} `))) {
    return `Blob must have exactly one recipient stanza, of a listed type (${STANZA_TYPES.join(" or ")}).`;
  }
  return null;
}
