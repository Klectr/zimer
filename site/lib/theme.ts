/** #884: app theme — the accent color family behind the :root --primary vars
 *  (site/static/style.css). Stored per-database in meta ("theme"); pumpkin is
 *  the default. Tones are dark-scheme palettes: crimson is the error
 *  palette, blue the blue palette; green and yellow follow the same
 *  light-on-dark contrast shape.
 *
 *  Light mode: each accent also carries a light-scheme tone — a deeper shade
 *  that reads on white (links and text at 4.5:1), with white on its fill. */

export interface ThemeTones {
  primary: string;
  onPrimary: string;
  container: string;
  onContainer: string;
}

export interface ThemeDef extends ThemeTones {
  key: string;
  name: string;
  /** The same accent for the light scheme. */
  light: ThemeTones;
}

export const THEMES: ThemeDef[] = [
  { key: "pumpkin", name: "Pumpkin", primary: "#fb923c", onPrimary: "#442100", container: "#713d00", onContainer: "#ffdcc2",
    light: { primary: "#c2410c", onPrimary: "#ffffff", container: "#ffedd5", onContainer: "#7c2d12" } },
  { key: "crimson", name: "Crimson", primary: "#ffb4a8", onPrimary: "#690005", container: "#93000a", onContainer: "#ffdad4",
    light: { primary: "#b91c1c", onPrimary: "#ffffff", container: "#fee2e2", onContainer: "#7f1d1d" } },
  { key: "blue", name: "Blue", primary: "#a8c7fa", onPrimary: "#0a305f", container: "#284777", onContainer: "#d3e3fd",
    light: { primary: "#1d4ed8", onPrimary: "#ffffff", container: "#dbeafe", onContainer: "#1e3a8a" } },
  { key: "green", name: "Green", primary: "#9be1a0", onPrimary: "#053204", container: "#174d22", onContainer: "#b7f0b1",
    light: { primary: "#15803d", onPrimary: "#ffffff", container: "#dcfce7", onContainer: "#14532d" } },
  { key: "yellow", name: "Yellow", primary: "#ffe07d", onPrimary: "#3a2a00", container: "#554500", onContainer: "#ffecb3",
    light: { primary: "#a16207", onPrimary: "#ffffff", container: "#fef9c3", onContainer: "#713f12" } },
];

export const DEFAULT_THEME = "pumpkin";

/** Validate a stored/form value — anything unknown degrades to the default. */
export function themeKey(raw: unknown): string {
  const k = String(raw ?? "").trim().toLowerCase();
  return THEMES.some((t) => t.key === k) ? k : DEFAULT_THEME;
}

export function themeByKey(key: string): ThemeDef {
  return THEMES.find((t) => t.key === themeKey(key))!;
}

const toneVars = (t: ThemeTones) =>
  `--primary:${t.primary};--on-primary:${t.onPrimary};--primary-container:${t.container};--on-primary-container:${t.onContainer};`;

/** The :root override emitted into the app layout's <head>. Always concrete
 *  values (pumpkin when unset), so the page never renders unthemed. The
 *  light tones apply under the light scheme, chosen or followed from the
 *  system (see APPEARANCES). */
export function themeCss(key: string): string {
  const t = themeByKey(key);
  return `:root{${toneVars(t)}}` +
    `:root[data-scheme="light"]{${toneVars(t.light)}}` +
    `@media (prefers-color-scheme: light){:root[data-scheme="system"]{${toneVars(t.light)}}}`;
}

/** Light mode: the app's color scheme. "system" follows the OS. Stored per
 *  database in meta ("appearance"); system is the default. */
export const APPEARANCES = [
  { key: "system", name: "System" },
  { key: "light", name: "Light" },
  { key: "dark", name: "Dark" },
] as const;
export type Appearance = (typeof APPEARANCES)[number]["key"];
export const DEFAULT_APPEARANCE: Appearance = "system";

export function appearanceKey(raw: unknown): Appearance {
  const k = String(raw ?? "").trim().toLowerCase();
  return (APPEARANCES.find((a) => a.key === k)?.key ?? DEFAULT_APPEARANCE) as Appearance;
}
