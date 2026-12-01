/** #1573: every page head declares theme-color #08090a (the dark layout
 *  background) so mobile browser chrome matches the UI. The app shell got
 *  it with the PWA work (#936); the standalone shells (landing, login,
 *  public invoice, changelog, privacy, terms, error pages, billing wall,
 *  CSRF blocked) were missing it. */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const siteDir = join(import.meta.dir, "..");
const META = '<meta name="theme-color" content="#08090a">';

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sources(path));
    else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) out.push(path);
  }
  return out;
}

describe("theme-color (#1573)", () => {
  test("every <!DOCTYPE html> head in site sources declares theme-color", () => {
    const offenders: string[] = [];
    for (const path of sources(siteDir)) {
      const text = readFileSync(path, "utf8");
      for (const m of text.matchAll(/<!DOCTYPE html>/g)) {
        const head = text.slice(m.index, text.indexOf("</head>", m.index));
        if (!head.includes(META)) offenders.push(path);
      }
    }
    expect(offenders).toEqual([]);
  });
});
