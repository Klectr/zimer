/** Light mode: the light token set, the accent's light tones, and the
 *  Appearance setting on <html>. */
import { describe, expect, test } from "bun:test";
import { APPEARANCES, THEMES, appearanceKey, themeCss } from "./theme.ts";
import { createLayoutViews } from "../views/layout.ts";

const css = await Bun.file(new URL("../static/style.css", import.meta.url)).text();
const lightBlock = css.match(/:root\[data-scheme="light"\] \{([^}]*)\}/)?.[1] ?? "";
const systemBlock = css.match(/@media \(prefers-color-scheme: light\) \{\s*:root\[data-scheme="system"\] \{([^}]*)\}/)?.[1] ?? "";
const decls = (b: string) => b.split(";").map((d) => d.trim()).filter(Boolean);

describe("light tokens", () => {
  test("the chosen-light and follow-the-system blocks are identical", () => {
    expect(decls(lightBlock).length).toBeGreaterThan(20);
    expect(decls(systemBlock)).toEqual(decls(lightBlock));
  });

  test("light switches the UA scheme and redefines every surface, text, border and fill token", () => {
    expect(lightBlock).toContain("color-scheme: light");
    for (const t of ["--color-text", "--color-text-secondary", "--color-text-tertiary", "--color-text-quaternary", "--color-text-on-filled",
      "--color-bg-layout", "--color-bg-container", "--color-bg-container-secondary", "--color-bg-elevated", "--color-bg-spotlight",
      "--color-border", "--color-border-secondary", "--color-fill", "--color-fill-secondary", "--color-fill-tertiary", "--color-fill-quaternary",
      "--color-success", "--color-warning", "--color-error", "--color-info"]) {
      expect(lightBlock).toMatch(new RegExp(`${t}:`));
    }
  });

  test("dark stays the default: the plain :root still says color-scheme: dark", () => {
    expect(css).toMatch(/:root \{\s*color-scheme: dark;/);
  });
});

describe("accent light tones", () => {
  test("every accent has a light tone that differs from its dark one", () => {
    for (const t of THEMES) {
      expect(t.light.primary).toMatch(/^#[0-9a-f]{6}$/);
      expect(t.light.primary).not.toBe(t.primary);
    }
  });

  test("themeCss emits the dark tones plus the light tones for chosen-light and system-light", () => {
    const out = themeCss("pumpkin");
    expect(out).toContain(":root{--primary:#fb923c;");
    expect(out).toContain(':root[data-scheme="light"]{--primary:#c2410c;');
    expect(out).toContain('@media (prefers-color-scheme: light){:root[data-scheme="system"]{--primary:#c2410c;');
  });
});

describe("Appearance setting", () => {
  test("System / Light / Dark, System by default; anything else falls back", () => {
    expect(APPEARANCES.map((a) => a.key)).toEqual(["system", "light", "dark"]);
    expect(appearanceKey(undefined)).toBe("system");
    expect(appearanceKey("LIGHT")).toBe("light");
    expect(appearanceKey("sepia")).toBe("system");
  });

  test("the app layout carries it on <html> and listens for live changes", () => {
    const { layout } = createLayoutViews({ get: () => null } as any, () => "", undefined, undefined, undefined, () => "light");
    const page = layout("Calendar", "<p>x</p>", "calendar");
    expect(page).toContain('<html lang="en" data-scheme="light">');
    expect(page).toContain("tk-scheme");
  });
});
