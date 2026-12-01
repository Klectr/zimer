/** #1573: every page head declares a theme-color so mobile browser chrome
 *  matches the UI. The app shell got it with the PWA work (#936); the
 *  standalone shells (landing, login, public invoice, changelog, privacy,
 *  terms, error pages, billing wall, CSRF blocked) were missing it.
 *  #1602: the app shell's value is scheme-aware (themeColorMeta in
 *  layout.ts, pinned by layout.test.ts); the standalone shells stay on
 *  the dark layout background #08090a. */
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
        /* #1602: the app shell in layout.ts emits its theme-color through
           themeColorMeta (scheme-aware; its exact output is pinned in
           layout.test.ts) — every other head keeps the dark literal. */
        const ok = path.endsWith("layout.ts") && m.index < text.indexOf("function publicShell")
          ? head.includes("${themeColorMeta(scheme)}")
          : head.includes(META);
        if (!ok) offenders.push(path);
      }
    }
    expect(offenders).toEqual([]);
  });
});
