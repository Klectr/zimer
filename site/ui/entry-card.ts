import { esc, safeCssColor } from "../lib/format";

/** Which way the card's lane runs: "across" lanes run time left to right
 *  (the Day timeline; text reads bottom to top), "down" lanes run time top
 *  to bottom (Week columns; text reads normally). */
export type EntryCardFlow = "across" | "down";

export interface EntryCardState {
  /** On a Zinvoice (any status): the faded fill. */
  invoiced?: boolean;
  /** Sent/paid time: frozen, never dragged. */
  locked?: boolean;
  /** Counted, never Zinvoiced: hollow. */
  nonBillable?: boolean;
  /** The Zimer is running: the moving sheen. */
  running?: boolean;
  /** Being drawn, not saved: dashed pumpkin. */
  draft?: boolean;
}

export interface EntryCardOptions {
  flow: EntryCardFlow;
  title: string;
  /** Times and length, e.g. "9:45 AM – now · 55m". */
  meta: string;
  /** The client's color; absent renders neutral. */
  color?: string | null;
  /** Position within the lane, as fractions of its length (0–1). */
  start: number;
  size: number;
  state?: EntryCardState;
  /** The entry continues before / after this lane (night, the next day). */
  cutStart?: boolean;
  cutEnd?: boolean;
  /** Accessible name; the card appends its state words. */
  label: string;
  /** Extra attributes (data hooks for the page script). Trusted markup. */
  attrs?: string;
}

const handle = (edge: "start" | "end") =>
  `<span class="ui-entry-card-handle" data-edge="${edge}" aria-hidden="true"><span class="ui-entry-card-grip"></span></span>`;

const pct = (v: number) => `${+(Math.max(0, v) * 100).toFixed(4)}%`;

/** One calendar entry, drawn per DESIGN.md › Entry cards: hue is the
 *  client; fill strength is the billing state; the sheen means running;
 *  a dashed edge means the entry carries on into the next lane. */
export function entryCard(o: EntryCardOptions): string {
  const s = o.state ?? {};
  const color = safeCssColor(o.color ?? undefined);
  const cls = [
    "ui-entry-card", `ui-entry-card-${o.flow}`,
    s.invoiced && "is-invoiced", s.locked && "is-locked", s.nonBillable && "is-nonbillable",
    s.running && "is-running", s.draft && "is-draft",
    o.cutStart && "is-cut-start", o.cutEnd && "is-cut-end",
  ].filter(Boolean).join(" ");
  const words = [s.running && "Running", s.invoiced && "Zinvoiced", s.nonBillable && "Non-billable", s.draft && "Draft"].filter(Boolean);
  const name = words.length ? `${o.label}, ${words.join(", ")}` : o.label;
  const pos = o.flow === "across" ? `left:${pct(o.start)};width:${pct(o.size)}` : `top:${pct(o.start)};height:${pct(o.size)}`;
  /* resize handles: a grip on each edge of a card that can be resized
     (not sent/paid, not running). Both are always drawn; CSS hides the
     one on a cut edge, so a script repaint that moves the cut keeps them right. */
  const handles = s.locked || s.running || s.draft ? "" : handle("start") + handle("end");
  return `<div class="${cls}" style="${color ? `--entry:${esc(color)};` : ""}${pos}" tabindex="0" role="button" aria-label="${esc(name)}"${o.attrs ? ` ${o.attrs}` : ""}>` +
    `<div class="ui-entry-card-body"><div class="ui-entry-card-title">${esc(o.title)}</div><div class="ui-entry-card-meta">${esc(o.meta)}</div></div>${handles}</div>`;
}
