// Tests for the key-type table and everything derived from it
// (server/src/keyShapes.ts). Run with `bun test` from the repository root.
//
// The vectors in test/vectors/ are copied byte for byte from the core
// repository (credential-lockbox/credential-lockbox, test/), and their
// SHA-256 sums are pinned below as DESIGN.md "Key types" pins them, so the
// app and the core check against identical bytes. Dummy keys only.

import { describe, expect, test } from "bun:test";
import { Encrypter } from "age-encryption";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  KEY_TYPES,
  RECIPIENT_ABSOLUTE_CEILING,
  RECIPIENT_INPUT_CAP,
  STANZA_TYPES,
  blobShapeError,
  extractRecipientToken,
  headerStanzaTypes,
  recipientFingerprint,
  recipientKeyType,
  recipientShapeError,
} from "../server/src/keyShapes";

const VECTORS = join(import.meta.dir, "vectors");

/** The core's pinned SHA-256 sums (DESIGN.md "Key types" for the
 * post-quantum files; the classic files as the core's main has them). */
const PINNED: Record<string, string> = {
  "handoff-test.age": "8565b2368618c5683bd3126198258de52ae235550a59b5b15f88ac41b638e540",
  "blob-age.txt": "13468418a6bc8334336a13bc97d52ac8481b520a93e71aa9bc7903f136066a8c",
  "handoff-test-pq.age": "6354d94a95582305ee787ea573da05783c429104501785ba4b1d38aa4d34bd5d",
  "blob-age-pq.txt": "a851a1986ee8b416fc197a81bec09ca5fcabb986184dfd9e8a8bb6303ab7a581",
};

function vectorBytes(name: string): Buffer {
  return readFileSync(join(VECTORS, name));
}

/** A vector file's single line, without its trailing newline. */
function vectorLine(name: string): string {
  return vectorBytes(name).toString("ascii").replace(/\n$/, "");
}

const CLASSIC = vectorLine("handoff-test.age");
const PQ = vectorLine("handoff-test-pq.age");
const CLASSIC_BLOB = vectorLine("blob-age.txt");
const PQ_BLOB = vectorLine("blob-age-pq.txt");

describe("test vectors", () => {
  for (const [name, sum] of Object.entries(PINNED)) {
    test(`${name} matches the core's pinned SHA-256`, () => {
      expect(createHash("sha256").update(vectorBytes(name)).digest("hex")).toBe(sum);
    });
  }
});

describe("KEY_TYPES", () => {
  test("lists exactly the classic and post-quantum types", () => {
    expect(KEY_TYPES.map((t) => t.name)).toEqual(["classic", "post-quantum"]);
  });

  // A literal copy of the core's table (credential-lockbox DESIGN.md,
  // "Key types"; consume.py's KEY_TYPES): compare by hand when either
  // side changes.
  test("matches a literal copy of the core's table", () => {
    expect(KEY_TYPES).toEqual([
      {
        name: "classic",
        recipientPrefix: "age1",
        recipientLength: 62,
        identityPrefix: "AGE-SECRET-KEY-1",
        identityLength: 74,
        stanza: "X25519",
      },
      {
        name: "post-quantum",
        recipientPrefix: "age1pq1",
        recipientLength: 1959,
        identityPrefix: "AGE-SECRET-KEY-PQ-1",
        identityLength: 77,
        stanza: "mlkem768x25519",
      },
    ]);
  });

  test("is frozen, rows included", () => {
    expect(Object.isFrozen(KEY_TYPES)).toBe(true);
    for (const row of KEY_TYPES) expect(Object.isFrozen(row)).toBe(true);
  });

  test("the stanza allowlist is derived from the table", () => {
    expect(STANZA_TYPES).toEqual(["X25519", "mlkem768x25519"]);
  });
});

describe("recipient input cap", () => {
  test("fits the longest listed recipient", () => {
    const longest = Math.max(...KEY_TYPES.map((t) => t.recipientLength));
    expect(RECIPIENT_INPUT_CAP).toBeGreaterThanOrEqual(longest);
  });

  test("never exceeds the independent ceiling", () => {
    expect(RECIPIENT_INPUT_CAP).toBeLessThanOrEqual(RECIPIENT_ABSOLUTE_CEILING);
  });
});

describe("recipientShapeError", () => {
  test("accepts the classic vector", () => {
    expect(CLASSIC.length).toBe(62);
    expect(recipientShapeError(CLASSIC)).toBeNull();
  });

  test("accepts the post-quantum vector", () => {
    expect(PQ.length).toBe(1959);
    expect(recipientShapeError(PQ)).toBeNull();
  });

  test("names the type it found", () => {
    expect(recipientKeyType(CLASSIC)?.name).toBe("classic");
    expect(recipientKeyType(PQ)?.name).toBe("post-quantum");
  });

  test("refuses something that isn't an age key", () => {
    expect(recipientShapeError("ssh-ed25519 AAAA")).not.toBeNull();
  });

  test("refuses a classic key one character short", () => {
    expect(recipientShapeError(CLASSIC.slice(0, -1))).not.toBeNull();
  });

  test("refuses a post-quantum key one character short or long", () => {
    expect(recipientShapeError(PQ.slice(0, -1))).not.toBeNull();
    expect(recipientShapeError(PQ + "q")).not.toBeNull();
  });

  test("refuses a post-quantum key cut to a classic key's length", () => {
    // age1pq1 + 55 bech32 characters is 62 long, but "1" isn't bech32,
    // so it isn't a classic key either.
    expect(recipientShapeError(PQ.slice(0, 62))).not.toBeNull();
  });

  test("refuses upper case and characters outside bech32", () => {
    expect(recipientShapeError(CLASSIC.toUpperCase())).not.toBeNull();
    expect(recipientShapeError(CLASSIC.slice(0, -1) + "b")).not.toBeNull();
    expect(recipientShapeError(PQ.slice(0, -1) + "o")).not.toBeNull();
  });

  test("refuses unlisted recipient types: tag and plugin keys", () => {
    // A tag recipient (age1tag1...) and a plugin recipient
    // (age1yubikey1...) are well-formed bech32 but not in the table.
    const tag = "age1tag1" + "q".repeat(54);
    const plugin = "age1yubikey1" + "q".repeat(50);
    expect(tag.length).toBe(62);
    expect(plugin.length).toBe(62);
    expect(recipientShapeError(tag)).not.toBeNull();
    expect(recipientShapeError(plugin)).not.toBeNull();
    expect(recipientShapeError("age1tag1" + "q".repeat(1951))).not.toBeNull();
  });

  test("refuses an identity (a private key)", () => {
    expect(recipientShapeError("AGE-SECRET-KEY-1" + "Q".repeat(58))).not.toBeNull();
  });

  test("the length message gives both lengths", () => {
    const message = recipientShapeError("age1" + "q".repeat(100)) ?? "";
    expect(message).toContain("62");
    expect(message).toContain("1959");
  });
});

describe("extractRecipientToken", () => {
  test("pulls a classic key out of surrounding text", () => {
    expect(extractRecipientToken(`Public key: ${CLASSIC} (save this)`)).toBe(CLASSIC);
  });

  test("pulls the whole post-quantum key, never its first 62 characters", () => {
    expect(extractRecipientToken(PQ)).toBe(PQ);
    expect(extractRecipientToken(`"${PQ}",`)).toBe(PQ);
    expect(extractRecipientToken(`# public key: ${PQ}`)).toBe(PQ);
  });

  test("finds a key that isn't the first age1 in the text", () => {
    expect(extractRecipientToken(`age1 is the prefix; key: ${PQ}`)).toBe(PQ);
  });

  test("returns null for a truncated post-quantum key", () => {
    expect(extractRecipientToken(PQ.slice(0, 1000))).toBeNull();
  });

  test("returns null when no key is present", () => {
    expect(extractRecipientToken("no key here")).toBeNull();
  });
});

describe("recipientFingerprint", () => {
  test("is the first 16 bytes of SHA-256, 8 groups of 4 lower-case hex", async () => {
    // Computed independently with: printf '%s' "$(tr -d '\n' < f)" | sha256sum
    expect(await recipientFingerprint(CLASSIC)).toBe("7d52 3a24 149f ea25 7397 7e9a a31e 748e");
    expect(await recipientFingerprint(PQ)).toBe("5760 cce2 017b ea09 c9ea 67d3 fa1c 26d2");
  });

  test("has the documented shape for both types", async () => {
    for (const key of [CLASSIC, PQ]) {
      expect(await recipientFingerprint(key)).toMatch(/^[0-9a-f]{4}( [0-9a-f]{4}){7}$/);
    }
  });
});

describe("the app's encryption library (typage) with both key types", () => {
  // The page encrypts with age-encryption's Encrypter; the server's
  // depositBlob then shape-checks the blob. Both key types must get
  // through both.
  for (const [name, recipient, stanza] of [
    ["classic", CLASSIC, "X25519"],
    ["post-quantum", PQ, "mlkem768x25519"],
  ] as const) {
    test(`a ${name} blob passes blobShapeError with one ${stanza} stanza`, async () => {
      const encrypter = new Encrypter();
      encrypter.addRecipient(recipient);
      const bytes = await encrypter.encrypt(new TextEncoder().encode('{"dummy":"value"}'));
      const blob = Buffer.from(bytes).toString("base64");
      expect(blobShapeError(blob)).toBeNull();
      const header = Buffer.from(bytes).toString("latin1").split("\n---")[0] ?? "";
      expect(headerStanzaTypes(header.split("\n"))).toEqual([stanza]);
    });
  }
});

describe("blobShapeError", () => {
  test("accepts the core's classic blob", () => {
    expect(blobShapeError(CLASSIC_BLOB)).toBeNull();
  });

  test("accepts the core's post-quantum blob", () => {
    expect(blobShapeError(PQ_BLOB)).toBeNull();
  });

  function withHeader(header: string): string {
    return Buffer.from(`${header}\n--- ${"A".repeat(43)}\n${"x".repeat(200)}`, "latin1").toString(
      "base64",
    );
  }

  test("refuses an unlisted stanza type", () => {
    const blob = withHeader("age-encryption.org/v1\n-> scrypt c2FsdA 18\nYm9keQ");
    expect(blobShapeError(blob)).not.toBeNull();
  });

  test("refuses two recipient stanzas, even of listed types", () => {
    const blob = withHeader(
      "age-encryption.org/v1\n-> X25519 YQ\nYm9keQ\n-> mlkem768x25519 YQ\nYm9keQ",
    );
    expect(blobShapeError(blob)).not.toBeNull();
  });

  test("refuses a stanza whose type only starts like a listed one", () => {
    const blob = withHeader("age-encryption.org/v1\n-> X25519x YQ\nYm9keQ");
    expect(blobShapeError(blob)).not.toBeNull();
  });

  test("refuses a listed stanza type with no arguments", () => {
    const blob = withHeader("age-encryption.org/v1\n-> mlkem768x25519\nYm9keQ");
    expect(blobShapeError(blob)).not.toBeNull();
  });
});
