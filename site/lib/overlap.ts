import type { Database } from "bun:sqlite";

/** #1581: entries never overlap (the calendar's rule, #1579), and the server
 *  holds the line for every writer — the edit page, the timer's edit dialog,
 *  the calendar and the JSON API.
 *
 *  Intervals are [start, end) instants, compared with julianday() so a
 *  stored timestamp with or without milliseconds compares correctly, and two
 *  entries that touch (one ends as the next starts) don't overlap. A running
 *  entry (no end) runs until now. */
export interface OverlapHit { id: number; start_time: string; end_time: string | null }

export function overlappingEntry(db: Database, startIso: string, endIso: string | null, excludeId: number | null = null): OverlapHit | null {
  const now = new Date().toISOString();
  /* a running interval ends now — or, if it starts later, a moment after it starts */
  const end = endIso ?? (now > startIso ? now : startIso);
  return (db.query(
    `SELECT id, start_time, end_time FROM time_entries
     WHERE id IS NOT ?
       AND julianday(start_time) < julianday(?)
       AND julianday(COALESCE(end_time, ?)) > julianday(?)
     ORDER BY start_time LIMIT 1`,
  ).get(excludeId, end, now, startIso) as OverlapHit | null) ?? null;
}

/** Whether an update moves an entry's times at all. An edit that keeps them
 *  is never checked, so data that already overlaps stays editable. */
export function timesChanged(cur: { start_time: string; end_time: string | null }, startIso: string, endIso: string | null): boolean {
  const ms = (s: string | null) => (s === null ? null : Date.parse(s));
  return ms(cur.start_time) !== ms(startIso) || ms(cur.end_time) !== ms(endIso);
}

export const OVERLAP_MESSAGE = "That time overlaps another entry. Pick a free time.";
