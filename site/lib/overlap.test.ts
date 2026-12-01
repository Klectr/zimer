/** #1581: the server's overlap check. */
import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../db.ts";
import { overlappingEntry, timesChanged } from "./overlap.ts";

function setup() {
  const { db } = createDb(mkdtempSync(join(tmpdir(), "tk-overlap-")));
  const add = (s: string, e: string | null) =>
    Number(db.query("INSERT INTO time_entries (description, start_time, end_time) VALUES ('x', ?, ?)").run(s, e).lastInsertRowid);
  const a = add("2026-10-07T14:00:00.000Z", "2026-10-07T15:00:00.000Z"); /* 14–15 */
  return { db, add, a };
}

describe("overlappingEntry (#1581)", () => {
  test("an interval inside, around, or straddling another overlaps", () => {
    const { db, a } = setup();
    expect(overlappingEntry(db, "2026-10-07T14:15:00.000Z", "2026-10-07T14:45:00.000Z")?.id).toBe(a);
    expect(overlappingEntry(db, "2026-10-07T13:00:00.000Z", "2026-10-07T16:00:00.000Z")?.id).toBe(a);
    expect(overlappingEntry(db, "2026-10-07T14:30:00.000Z", "2026-10-07T15:30:00.000Z")?.id).toBe(a);
  });

  test("touching edges don't overlap", () => {
    const { db } = setup();
    expect(overlappingEntry(db, "2026-10-07T15:00:00.000Z", "2026-10-07T16:00:00.000Z")).toBeNull();
    expect(overlappingEntry(db, "2026-10-07T13:00:00.000Z", "2026-10-07T14:00:00.000Z")).toBeNull();
  });

  test("timestamps with and without milliseconds compare as instants", () => {
    const { db } = setup();
    expect(overlappingEntry(db, "2026-10-07T15:00:00Z", "2026-10-07T16:00:00Z")).toBeNull();
    expect(overlappingEntry(db, "2026-10-07T14:59:00Z", "2026-10-07T16:00:00Z")).not.toBeNull();
  });

  test("the entry being edited is excluded", () => {
    const { db, a } = setup();
    expect(overlappingEntry(db, "2026-10-07T14:30:00.000Z", "2026-10-07T15:30:00.000Z", a)).toBeNull();
  });

  test("a running entry counts until now", () => {
    const { db, add } = setup();
    const start = new Date(Date.now() - 3600_000).toISOString();
    const run = add(start, null);
    const before = new Date(Date.now() - 1800_000).toISOString(), after = new Date(Date.now() + 3600_000).toISOString();
    expect(overlappingEntry(db, before, new Date(Date.now() - 900_000).toISOString())?.id).toBe(run);
    expect(overlappingEntry(db, after, new Date(Date.now() + 7200_000).toISOString())).toBeNull();
  });
});

describe("timesChanged (#1581)", () => {
  const cur = { start_time: "2026-10-07T14:00:00.000Z", end_time: "2026-10-07T15:00:00.000Z" };
  test("the same instants written differently are unchanged", () => {
    expect(timesChanged(cur, "2026-10-07T09:00:00-05:00", "2026-10-07T15:00:00Z")).toBe(false);
  });
  test("a moved start or end is a change", () => {
    expect(timesChanged(cur, "2026-10-07T14:15:00.000Z", cur.end_time)).toBe(true);
    expect(timesChanged(cur, cur.start_time, null)).toBe(true);
  });
});
