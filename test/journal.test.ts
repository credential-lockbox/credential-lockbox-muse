// The migration journal: drizzle's migrator runs only the migrations
// whose `when` is later than the newest one an install has applied, so
// a journal whose `when` values don't strictly increase makes some
// installs skip migrations for good.
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(import.meta.dir, "..", "drizzle");
const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as {
  entries: { idx: number; when: number; tag: string }[];
};

describe("drizzle journal", () => {
  test("idx counts up from 0, tag NNNN is idx + 1, and each tag has its .sql file", () => {
    journal.entries.forEach((e, i) => {
      expect(e.idx).toBe(i);
      expect(e.tag.startsWith(String(i + 1).padStart(4, "0") + "_")).toBe(true);
      expect(existsSync(join(dir, `${e.tag}.sql`))).toBe(true);
    });
  });

  test("each migration after 0002 is later than the one before it", () => {
    // 0001 and 0002 share a timestamp; both shipped together before
    // any install existed, so the pair is left as it is.
    for (let i = 2; i < journal.entries.length; i++) {
      expect(journal.entries[i].when).toBeGreaterThan(journal.entries[i - 1].when);
    }
  });
});
