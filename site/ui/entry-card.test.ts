/** Resize grips on calendar entry cards. */
import { describe, expect, test } from "bun:test";
import { entryCard } from "./entry-card";

const base = { flow: "down" as const, title: "Design review", meta: "9:00 AM – 10:00 AM · 1h", start: 0.1, size: 0.2, label: "Design review" };
const grips = (html: string) => (html.match(/class="ui-entry-card-handle" data-edge="(start|end)"/g) ?? []).length;

describe("entryCard resize handles", () => {
  test("an editable card has a grip on each edge", () => {
    const html = entryCard(base);
    expect(grips(html)).toBe(2);
    expect(html).toContain('data-edge="start"');
    expect(html).toContain('data-edge="end"');
  });
  test("sent/paid, running and draft cards have none", () => {
    expect(grips(entryCard({ ...base, state: { locked: true } }))).toBe(0);
    expect(grips(entryCard({ ...base, state: { running: true } }))).toBe(0);
    expect(grips(entryCard({ ...base, state: { draft: true } }))).toBe(0);
  });
  test("an invoiced draft (not locked) can still be resized", () => {
    expect(grips(entryCard({ ...base, state: { invoiced: true } }))).toBe(2);
  });
});
