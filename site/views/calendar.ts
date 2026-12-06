/** Calendar views (#1579): the Day timeline (one horizontal strip of days,
 *  sun-up to sundown, nights folded between them, loaded in chunks as it
 *  scrolls) and the Week (vertical columns, each a calendar day midnight to
 *  midnight, nights folded into bands at the top and foot). Both draw entry
 *  cards per DESIGN.md › Entry cards. Plus the entry dialog and edit page.
 *
 *  Model: every entry is one interval [a, b) in absolute wall-clock minutes
 *  — day index × 1440 + minute, in the entry's own zone (#1081) — and every
 *  lane knows the minute it starts at (data-t0) and how long it is
 *  (data-span). An entry is drawn as one card piece per lane it crosses. */

import type { Database, Statement } from "bun:sqlite";
import { addDays, durationSeconds, entryInvoiceMark, entryIsLocked, esc, fmtDur, schemeColor, utcWeekday, validYmd } from "../lib/format.ts";
import { workspaceEmpty } from "../lib/demo.ts"; /* #300: first-run hint */
import { button, linkButton } from "../ui/button.ts";
import { selectField, textField } from "../ui/field.ts";
import { checkboxField } from "../ui/choice.ts";
import { iconButton } from "../ui/icon-button.ts";
import { segmented } from "../ui/segmented.ts";
import { entryCard, type EntryCardFlow } from "../ui/entry-card.ts";
import { targetBar } from "../ui/target-bar.ts";
import { icon } from "../lib/icons.ts";
import { staticUrl } from "../lib/static-assets.ts";
import { calFirstRun, weekClients, weekSummary, zinvoiceNudge } from "./calendar-pane.ts";
import { trendDelta } from "../ui/trend-delta.ts";
import type { Entry } from "../lib/types.ts";
import { entryDay, entryZone, onWallDays, validTz, wallParts, widenedWindow, ymdOf } from "../lib/wall.ts";

export interface CalendarViewDeps {
  db: Database;
  qOne: Statement;
  qRange: Statement;
  entrySelect: string;
  layout: (title: string, body: string, active?: "timer" | "calendar" | "manage" | "invoices", fixed?: boolean) => string;
  projectOptionRows: () => { id: number; name: string; client: string | null }[];
  weekTargetBar: (weekTotalSecs: number) => string;
  /** #908: the user's daily hours target, in seconds. */
  dayTargetSecs: () => number;
}

/* Sun-up to sundown is the day; the rest is night. Fixed for now. */
export const SUNUP = 6 * 60;
export const SUNDOWN = 20 * 60;
const DAY_SPAN = SUNDOWN - SUNUP;
const NIGHT_SPAN = 1440 - DAY_SPAN;
/** Day timeline scale: pixels per hour. */
export const TL_HOUR_PX = 120;
/** Largest chunk of days one request may ask for. */
export const MAX_CHUNK_DAYS = 31;

/** Days since 1970-01-01 for a YYYY-MM-DD (UTC calendar arithmetic). */
export function dayIndex(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(2000, m! - 1, d!));
  dt.setUTCFullYear(y!);
  return Math.round(dt.getTime() / 86_400_000);
}

/** "9 AM", "12 PM", "9:30 PM" for a minute of the day. */
export function clock12(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60), mm = m % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}${mm ? `:${String(mm).padStart(2, "0")}` : ""} ${h24 < 12 ? "AM" : "PM"}`;
}

export function createCalendarViews(deps: CalendarViewDeps) {
  const { db, qOne, qRange, entrySelect: ENTRY_SELECT, layout, projectOptionRows, weekTargetBar, dayTargetSecs } = deps;

  /* #1121: the project pickers' options as data — the same rows and
     "Name (Client)" labels the Timer panel's picker uses. */
  function projectSelectOptions() {
    return [{ value: "", label: "No project" },
      ...projectOptionRows().map(r => ({ value: String(r.id), label: r.client ? `${r.name} (${r.client})` : r.name }))];
  }

  /* #578: description suggestions for the entry dialog — the 15 most recently
     used non-blank descriptions, deduped. Same pattern as the timer start
     form (#546): a browser-native datalist, zero visual surface until the
     field is focused or typed in. Own id so it never collides with the
     timer page's tk-desc-suggest. */
  const qDescSuggest = db.query(`
    SELECT description FROM time_entries
    WHERE description IS NOT NULL AND TRIM(description) != ''
    GROUP BY description ORDER BY MAX(start_time) DESC LIMIT 15`);

  function descDatalist(): string {
    const rows = qDescSuggest.all() as { description: string }[];
    if (!rows.length) return "";
    return `<datalist id="tk-desc-suggest-dialog">${rows.map(r => `<option value="${esc(r.description)}">`).join("")}</datalist>`;
  }

  /* #256: the server may be in another timezone (VPS is UTC), so every
     "local" computation — day bucketing, entry positioning, today highlight,
     week bounds — is done in the *client's* IANA zone, plumbed through as
     ?tz= on week requests. Without a valid tz we keep the legacy server-local
     behavior. */
  /** Wall-clock parts of an instant in the viewer's zone (framing only:
      today, the now line). Entries use their own zone (#1081). */
  const tzParts = (d: Date, tz: string | null) => wallParts(d, tz);
  /** Sunday of the week containing a YYYY-MM-DD, from the calendar date alone
      (weekday-safe in every zone, unlike noon-anchored Date parsing). */
  function sundayOfYmd(dateStr: string): string {
    const [y, m, d] = dateStr.split("-").map(Number);
    return addDays(dateStr, -utcWeekday(y, m, d));
  }
  /** #1081: a week's entries — every entry whose own-zone wall day is in
      the week starting Sunday `sun` (legacy NULL-zone rows use the viewer's
      zone). Fetched over a widened instant window, cut exactly in code. */
  function weekEntries(sun: string, tz: string | null): Entry[] {
    const [f, t] = widenedWindow(sun, addDays(sun, 7));
    const rows = db.query(
      `${ENTRY_SELECT} WHERE e.start_time >= ? AND e.start_time < ? ORDER BY e.start_time`).all(f, t) as Entry[];
    return onWallDays(rows, sun, addDays(sun, 7), tz);
  }

  /** #572: week-scoped data shared by the carousel strips, the week grid
      and the agenda — the week's entries bucketed by client-local day, plus
      the summary figures the supporting pane shows (always week-scoped). */
  interface CalWeekData {
    tz: string | null;
    today: string;
    sun: string;
    rows: Entry[];
    byDay: Map<string, Entry[]>;
    weekTotal: number;
    weekBillable: number;
    clientRows: { name: string; color: string | null; secs: number }[];
    uninvoiced: number;
    prevBillable: number;
    weekPhase: "past" | "current" | "future";
  }

  function weekData(sun: string, tz: string | null, prevRowsPre?: Entry[]): CalWeekData {
    /* "today" in the client's zone — the server may be on a different date. */
    const today = ymdOf(tzParts(new Date(), tz));
    /* #1081: bucket by each entry's own wall day, not the viewer's. */
    const rows = weekEntries(sun, tz);
    const byDay = new Map<string, Entry[]>();
    for (const e of rows) {
      const key = entryDay(e, tz);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key)!.push(e);
    }
    /* Per-client week totals from the same query (no extra DB hit), sorted
       descending. Entries without a client roll into a "No client" bucket. */
    const byClient = new Map<string, { name: string; color: string | null; secs: number }>();
    let weekTotal = 0, weekBillable = 0;
    for (const e of rows) {
      const secs = durationSeconds(e.start_time, e.end_time);
      weekTotal += secs;
      /* Billable = entry has a project (hence a client) and is flagged
         billable (#1082); no project or flagged off = non-billable. */
      if (e.project_id != null && e.billable !== 0) weekBillable += secs;
      const key = e.client_name ?? "__none";
      const cur = byClient.get(key) ?? { name: e.client_name ?? "No client", color: e.client_color, secs: 0 };
      cur.secs += secs;
      byClient.set(key, cur);
    }
    const clientRows = [...byClient.values()].sort((a, b) => b.secs - a.secs);
    /* #351: only invoiceable time counts as "not yet invoiced" — billable
       entries with a project. Non-project or non-billable (#1082) time can
       never land on an invoice. */
    const uninvoiced = rows.reduce(
      (s, e) => s + (e.invoice_id == null && e.project_id != null && e.billable !== 0 ? durationSeconds(e.start_time, e.end_time) : 0), 0);
    /* #351: week-over-week delta vs the immediately preceding week — billable
       vs billable, since it sits next to the billable figure. */
    const prevSun = addDays(sun, -7);
    /* #991: prevRowsPre is the previous week's own rows, when the caller
       already fetched them — the same set the qRange lookback returns
       (prevBillable only sums them, so their order does not matter). */
    const prevRows = prevRowsPre ?? onWallDays(qRange.all(...widenedWindow(prevSun, sun)) as Entry[], prevSun, sun, tz);
    /* #1219: on the current week, compare against the previous week only up
       to the same moment (now − 7 days) — a partial week against a full one
       always reads as a steep drop early in the week. */
    const currentSun = sundayOfYmd(today);
    const weekPhase = sun === currentSun ? "current" : sun > currentSun ? "future" : "past";
    const cutoff = weekPhase === "current" ? Date.now() - 7 * 86_400_000 : Infinity;
    const prevBillable = prevRows.reduce((a, e) => {
      if (e.project_id == null || e.billable === 0) return a;
      const start = new Date(e.start_time).getTime();
      if (start >= cutoff) return a;
      const end = Math.min(e.end_time ? new Date(e.end_time).getTime() : Date.now(), cutoff);
      return a + Math.max(0, Math.round((end - start) / 1000));
    }, 0);
    return { tz, today, sun, rows, byDay, weekTotal, weekBillable, clientRows, uninvoiced, prevBillable, weekPhase };
  }

  const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function dayName(ymd: string, todayYmd: string): string {
    const [y, m, d] = ymd.split("-").map(Number);
    const base = `${WEEKDAY_LONG[utcWeekday(y!, m!, d!)]}, ${MONTH_LONG[m! - 1]} ${d}`;
    return ymd.slice(0, 4) === todayYmd.slice(0, 4) ? base : `${base}, ${y}`;
  }
  const pctOf = (v: number) => `${+(v * 100).toFixed(4)}%`;
  /** A total for the stats: "0h" when nothing was tracked. */
  const totalDur = (secs: number) => secs > 0 ? fmtDur(secs) : "0h";

  function entryTitle(e: Entry): string {
    return e.project_name
      ? `${e.project_name} — ${e.description || "No description"}`
      : (e.description || "No description");
  }

  /** An entry as one wall-clock interval in absolute minutes. A running
      entry runs to now (in its own zone). */
  interface Span { e: Entry; a: number; b: number; zone: string | null }
  function spanOf(e: Entry, tz: string | null): Span {
    const zone = entryZone(e, tz);
    const sp = wallParts(e.start_time, zone);
    const a = dayIndex(ymdOf(sp)) * 1440 + sp.hh * 60 + sp.mm;
    const ep = wallParts(e.end_time ? e.end_time : new Date(), zone);
    const b = Math.max(dayIndex(ymdOf(ep)) * 1440 + ep.hh * 60 + ep.mm, a + 1);
    return { e, a, b, zone };
  }

  /** Every entry touching the wall days [from, toExcl) plus the following
      sun-up (the last night runs into it). Fetched over a widened instant
      window — a day early, for entries that started the evening before. */
  function spansIn(from: string, toExcl: string, tz: string | null): Span[] {
    const [f, t] = widenedWindow(addDays(from, -1), addDays(toExcl, 1));
    const rows = db.query(`${ENTRY_SELECT} WHERE e.start_time >= ? AND e.start_time < ? ORDER BY e.start_time`).all(f, t) as Entry[];
    const lo = dayIndex(from) * 1440, hi = dayIndex(toExcl) * 1440 + SUNUP;
    return rows.map((e) => spanOf(e, tz)).filter((s) => s.b > lo && s.a < hi);
  }

  /** One piece of an entry inside a lane [t0, t0 + span). */
  function cardPiece(s: Span, t0: number, span: number, flow: EntryCardFlow): string {
    const a = Math.max(s.a, t0), b = Math.min(s.b, t0 + span);
    const e = s.e, running = !e.end_time;
    const locked = entryIsLocked(e); /* #334: sent/paid time is a frozen record */
    const range = `${clock12(s.a)} – ${running ? "now" : clock12(s.b)}`;
    const attrs = [
      `data-eid="${e.id}"`, `data-a="${s.a}"`, `data-b="${s.b}"`,
      `data-desc="${esc(e.description)}"`, `data-project-id="${e.project_id ?? ""}"`,
      `data-billable="${e.billable === 0 ? "0" : "1"}"`, `data-tz="${esc(validTz(e.tz) ?? "")}"`,
      `data-locked="${locked ? esc(e.invoice_number || "1") : ""}"`,
    ].join(" ");
    return entryCard({
      flow, title: entryTitle(e), meta: `${range} · ${fmtDur(durationSeconds(e.start_time, e.end_time))}`,
      color: schemeColor(e.client_color) ?? null,
      start: (a - t0) / span, size: (b - a) / span,
      state: { invoiced: !!entryInvoiceMark(e), locked, nonBillable: e.billable === 0, running },
      cutStart: s.a < t0, cutEnd: s.b > t0 + span,
      label: `${entryTitle(e)}, ${range}`, attrs,
    });
  }

  /** A lane: the minutes [t0, t0 + span) and the pieces of every entry in it. */
  function lane(spans: Span[], t0: number, span: number, flow: EntryCardFlow, extra = ""): string {
    const cards = spans.filter((s) => s.b > t0 && s.a < t0 + span).map((s) => cardPiece(s, t0, span, flow)).join("");
    return `<div class="tl-lane${flow === "down" ? " is-down" : ""}${extra}" data-t0="${t0}" data-span="${span}" style="--hour:${pctOf(60 / span)}">${cards}</div>`;
  }

  /** Hour labels along a lane. */
  function hours(base: number, span: number, every: number, flow: EntryCardFlow): string {
    let out = "";
    for (let t = 0; t < span; t += every) out += `<span class="tl-hour" style="${flow === "across" ? "left" : "top"}:${pctOf(t / span)}">${clock12(base + t)}</span>`;
    return out;
  }

  /** A day's stats: what the header button shows and its popover holds. */
  function dayStatsTpl(day: string, dayRows: Entry[], weekSecs: number, isToday: boolean, thisWeek: boolean): string {
    let total = 0, billable = 0;
    const byClient = new Map<string, { name: string; color: string | null; secs: number }>();
    for (const e of dayRows) {
      const secs = durationSeconds(e.start_time, e.end_time);
      total += secs;
      if (e.project_id != null && e.billable !== 0) billable += secs;
      const key = e.client_name ?? "__none";
      const cur = byClient.get(key) ?? { name: e.client_name ?? "No client", color: e.client_color, secs: 0 };
      cur.secs += secs; byClient.set(key, cur);
    }
    const target = dayTargetSecs();
    const pct = target > 0 ? Math.min(100, (total / target) * 100) : 0;
    const wkTarget = target * 5;
    return `<template class="cal-stats-tpl" data-for="${day}" data-total="${esc(totalDur(total))}" data-pct="${pct.toFixed(1)}" data-target="${esc(fmtDur(target))}">` +
      weekSummary({ total: totalDur(total), billable: totalDur(billable) }) +
      `<div class="cal-stats-bars">` +
      targetBar({ pct, label: `${isToday ? "Today" : "This day"} · ${totalDur(total)} / ${fmtDur(target)}`, ariaLabel: `Daily hours target, ${fmtDur(target)}`, over: total > target && target > 0 }) +
      targetBar({ pct: wkTarget > 0 ? (weekSecs / wkTarget) * 100 : 0, label: `${thisWeek ? "This week" : "That week"} · ${totalDur(weekSecs)} / ${fmtDur(wkTarget)}`, ariaLabel: `Weekly hours target, ${fmtDur(wkTarget)}`, inline: true }) +
      `</div>` +
      weekClients([...byClient.values()].sort((x, y) => y.secs - x.secs).map((c) => ({ name: c.name, color: c.color ? schemeColor(c.color) : null, dur: fmtDur(c.secs) }))) +
      `</template>`;
  }

  /** #1579: a chunk of the Day timeline — n days from `from`, each followed
      by its (folded) night. GET /partial/cal/days. */
  function calDays(fromRaw?: string, nRaw?: string | number, tzParam?: string): string | null {
    const from = validYmd(fromRaw);
    const n = Math.floor(Number(nRaw ?? 14));
    if (!from || !Number.isFinite(n) || n < 1 || n > MAX_CHUNK_DAYS) return null;
    const tz = validTz(tzParam);
    const today = ymdOf(wallParts(new Date(), tz));
    const toExcl = addDays(from, n);
    const spans = spansIn(from, toExcl, tz);
    /* stats bucket by each entry's own wall day (#1081); week totals need
       the whole weeks around the chunk */
    const wFrom = sundayOfYmd(from), wTo = addDays(sundayOfYmd(addDays(toExcl, -1)), 7);
    const statRows = onWallDays(qRange.all(...widenedWindow(wFrom, wTo)) as Entry[], wFrom, wTo, tz);
    const byDay = new Map<string, Entry[]>();
    for (const e of statRows) { const k = entryDay(e, tz); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k)!.push(e); }
    const weekSecs = (sun: string) => { let s = 0; for (let i = 0; i < 7; i++) for (const e of byDay.get(addDays(sun, i)) ?? []) s += durationSeconds(e.start_time, e.end_time); return s; };
    const thisSun = sundayOfYmd(today);
    let out = "";
    for (let i = 0; i < n; i++) {
      const day = addDays(from, i), d0 = dayIndex(day) * 1440, isToday = day === today;
      const dayRows = byDay.get(day) ?? [];
      const total = dayRows.reduce((s, e) => s + durationSeconds(e.start_time, e.end_time), 0);
      out += `<section class="tl-day${isToday ? " is-today" : ""}" data-date="${day}" data-name="${esc(dayName(day, today))}" style="width:${(DAY_SPAN / 60) * TL_HOUR_PX}px">` +
        `<header class="tl-day-head"><span class="tl-day-name">${isToday ? "Today · " : ""}${esc(dayName(day, today))}</span><span class="muted tiny">${total ? fmtDur(total) : ""}</span></header>` +
        `<div class="tl-hours">${hours(SUNUP, DAY_SPAN, 60, "across")}</div>` +
        lane(spans, d0 + SUNUP, DAY_SPAN, "across") +
        dayStatsTpl(day, dayRows, weekSecs(sundayOfYmd(day)), isToday, sundayOfYmd(day) === thisSun) +
        `</section>`;
      /* the night after this day: sundown here to sun-up tomorrow */
      const nt0 = d0 + SUNDOWN;
      const nightSpans = spans.filter((s) => s.b > nt0 && s.a < nt0 + NIGHT_SPAN);
      const dots = nightSpans.map((s) => `<i class="tl-dot" style="--entry:${esc(schemeColor(s.e.client_color) ?? "var(--color-text-tertiary)")}"></i>`).join("");
      const range = `${clock12(SUNDOWN)} to ${clock12(SUNUP)}`;
      out += `<div class="tl-night${nightSpans.length ? " has-items" : ""}" data-after="${day}">` +
        `<button type="button" class="tl-night-toggle" aria-expanded="false" data-tip="Night · ${clock12(SUNDOWN)}–${clock12(SUNUP)}${nightSpans.length ? ` · ${nightSpans.length} logged` : ""}" aria-label="Open night after ${esc(dayName(day, today))}, ${range}${nightSpans.length ? `, ${nightSpans.length} logged` : ""}">${icon("moon")}${dots ? `<span class="tl-dots">${dots}</span>` : ""}</button>` +
        `<div class="tl-night-body" style="width:${(NIGHT_SPAN / 60) * TL_HOUR_PX}px">` +
        `<button type="button" class="tl-night-fold" aria-expanded="true" data-tip="Fold night" aria-label="Fold night after ${esc(dayName(day, today))}, ${range}"><span class="tl-day-head"><span class="tl-day-name">${icon("moon")} Night</span><span class="muted tiny tl-fold-hint">Click to fold</span></span><span class="tl-hours">${hours(SUNDOWN, NIGHT_SPAN, 60, "across")}</span></button>` +
        lane(spans, nt0, NIGHT_SPAN, "across") +
        `</div></div>`;
    }
    return out;
  }

  /** The week's stats popover content (delta, Zinvoice nudge, target, clients, export). */
  function weekStatsTpl(wd: CalWeekData): string {
    const { sun, today, weekTotal, weekBillable, clientRows, uninvoiced, prevBillable, weekPhase } = wd;
    const isThisWeek = sun === sundayOfYmd(today);
    const nudge = uninvoiced > 0 ? zinvoiceNudge({
      href: `/invoices/new?from=${sun}&to=${addDays(sun, 7)}`,
      label: isThisWeek ? "Zinvoice this week" : "Zinvoice this period", /* #592 */
      amount: uninvoiced < weekBillable ? `${fmtDur(uninvoiced)} not yet Zinvoiced` : undefined,
    }) : "";
    /* #524: no previous-week data → no delta and no dangling separator. */
    const deltaHtml = prevBillable <= 0 || weekPhase === "future" ? undefined : trendDelta({
      pct: Math.round(((weekBillable - prevBillable) / prevBillable) * 100),
      vs: weekPhase === "current" ? "vs this time last week" : "vs prev week", /* #1219 */
    });
    const wkTarget = dayTargetSecs() * 5;
    const pct = wkTarget > 0 ? Math.min(100, (weekTotal / wkTarget) * 100) : 0;
    return `<template class="cal-stats-tpl" data-for-week="${sun}" data-total="${esc(totalDur(weekTotal))}" data-pct="${pct.toFixed(1)}" data-target="${esc(fmtDur(wkTarget))}">` +
      weekSummary({ total: totalDur(weekTotal), billable: totalDur(weekBillable), deltaHtml, nudgeHtml: nudge }) +
      `<div class="cal-stats-bars">${weekTargetBar(weekTotal)}</div>` +
      weekClients(clientRows.map((c) => ({ name: c.name, color: c.color ? schemeColor(c.color) : null, dur: fmtDur(c.secs) }))) +
      linkButton({ label: "Export week CSV", href: `/export/entries.csv?from=${sun}&to=${addDays(sun, 7)}`, size: "sm", download: true, className: "cal-stats-export" }) +
      `</template>`;
  }

  /** #1579: one week as vertical columns, midnight to midnight; 12 AM–sun-up
      and sundown–12 AM fold into bands. GET /partial/cal/week. */
  function calWeek(weekRaw?: string, tzParam?: string): string {
    const tz = validTz(tzParam);
    const today = ymdOf(wallParts(new Date(), tz));
    const valid = validYmd(weekRaw); /* #1501 */
    const sun = valid ? sundayOfYmd(valid) : sundayOfYmd(today); /* #1505: snap to Sunday */
    const wd = weekData(sun, tz);
    const spans = spansIn(sun, addDays(sun, 7), tz);
    const EARLY = SUNUP, LATE = 1440 - SUNDOWN;
    const bandRange = (h: "early" | "late") => h === "early" ? `12 AM to ${clock12(SUNUP)}` : `${clock12(SUNDOWN)} to 12 AM`;
    const axisBand = (h: "early" | "late") => {
      const base = h === "early" ? 0 : SUNDOWN, span = h === "early" ? EARLY : LATE;
      return `<div class="wk-band" data-half="${h}">` +
        `<button type="button" class="wk-fold" data-week-night="${h}" aria-expanded="false" data-tip="Open night · ${bandRange(h)}" aria-label="Open night, ${bandRange(h)}">${icon("moon")}</button>` +
        `<button type="button" class="wk-axis-fold" data-week-night="${h}" aria-expanded="false" data-tip="Open night" aria-label="Open night, ${bandRange(h)}">${hours(base, span, 60, "down")}</button></div>`;
    };
    const cols = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(sun, i), d0 = dayIndex(day) * 1440;
      const [y, m, d] = day.split("-").map(Number);
      const secs = (wd.byDay.get(day) ?? []).reduce((s, e) => s + durationSeconds(e.start_time, e.end_time), 0);
      const band = (h: "early" | "late") => {
        const t0 = d0 + (h === "early" ? 0 : SUNDOWN), span = h === "early" ? EARLY : LATE;
        const inBand = spans.filter((s) => s.b > t0 && s.a < t0 + span);
        const dots = inBand.map((s) => `<i class="tl-dot" style="--entry:${esc(schemeColor(s.e.client_color) ?? "var(--color-text-tertiary)")}"></i>`).join("");
        return `<div class="wk-band" data-half="${h}">` +
          `<button type="button" class="wk-fold" data-week-night="${h}" aria-expanded="false" data-tip="Night · ${bandRange(h)}" aria-label="Open night, ${bandRange(h)}${inBand.length ? `, ${inBand.length} logged` : ""}">${dots}</button>` +
          lane(spans, t0, span, "down") + `</div>`;
      };
      return `<div class="wk-col${day === today ? " is-today" : ""}" data-date="${day}">` +
        `<button type="button" class="wk-label" data-open-day="${day}" aria-label="Open ${esc(dayName(day, today))}">` +
        `<span class="wk-label-day">${WEEKDAY_SHORT[utcWeekday(y!, m!, d!)]} ${d}</span><span class="muted tiny">${secs ? fmtDur(secs) : "—"}</span></button>` +
        band("early") + lane(spans, d0 + SUNUP, DAY_SPAN, "down", " wk-day") + band("late") + `</div>`;
    }).join("");
    const [, sm, sd] = sun.split("-").map(Number);
    const sat = addDays(sun, 6); const [, em, ed] = sat.split("-").map(Number);
    const title = sun === sundayOfYmd(today) ? "This week" : `Week of ${MONTH_SHORT[sm! - 1]} ${sd}`;
    return `<div class="wk" data-week="${sun}" data-title="${esc(title)}" data-sub="${MONTH_LONG[sm! - 1]} ${sd} – ${MONTH_LONG[em! - 1]} ${ed}">` +
      weekStatsTpl(wd) +
      `<div class="wkv"><div class="wkv-axis"><div class="wkv-axis-head"></div>${axisBand("early")}<div class="wkv-axis-day">${hours(SUNUP, DAY_SPAN, 60, "down")}</div>${axisBand("late")}</div>${cols}</div>` +
      `</div>`;
  }

  /** The Key: what each card treatment means (DESIGN.md › Entry cards). */
  function calKey(): string {
    const rows: [string, Parameters<typeof entryCard>[0]["state"], boolean, string][] = [
      ["Billable", {}, false, "Tinted fill: billable time, not yet Zinvoiced."],
      ["Zinvoiced", { invoiced: true, locked: true }, false, "Faded: on a Zinvoice. Sent or paid time is locked."],
      ["Non-billable", { nonBillable: true }, false, "Hollow: counted, never Zinvoiced."],
      ["Running", { running: true }, false, "Moving sheen: the Zimer is running now."],
      ["Continues", {}, true, "Dashed edge: carries on past sundown or sun-up."],
      ["New", { draft: true }, false, "Dashed orange: being drawn, not saved yet."],
    ];
    return `<div class="cal-key-title">What the cards mean</div>` +
      `<div class="cal-key-row"><span class="cal-key-hues" aria-hidden="true"><i style="background:#fb923c"></i><i style="background:#a78bfa"></i><i style="background:#60a5fa"></i><i style="background:#34d399"></i></span><span><b>Color</b> is the client — never a status.</span></div>` +
      rows.map(([name, state, cut, text]) => `<div class="cal-key-row"><div class="cal-key-sample">${entryCard({
        flow: "down", start: 0, size: 1, title: name, meta: "", color: state?.draft ? null : "#60a5fa", state, cutEnd: cut, label: name, attrs: `tabindex="-1" aria-hidden="true"`,
      })}</div><span>${text}</span></div>`).join("");
  }

  /** #1579: the calendar page. Views load through /partial/cal/* with the
      browser's zone (#256), so the first paint is already in local time. */
  function calendarPage(q: { view?: string; day?: string; week?: string } = {}): string {
    const view = q.view === "week" ? "week" : "day";
    const day = validYmd(q.day) ?? "", week = validYmd(q.week) ?? "";
    const views = segmented({ label: "Calendar view", selected: view, attrs: "data-cal-view", items: [
      { id: "day", label: "Day", href: "/calendar" }, { id: "week", label: "Week", href: "/calendar?view=week" },
    ] });
    const body = `
    <div class="cal" data-cal data-view="${view}" data-day="${day}" data-week="${week}" data-hour-px="${TL_HOUR_PX}" data-sunup="${SUNUP}" data-sundown="${SUNDOWN}">
      <div class="cal-top" data-enter="2">
        <div class="cal-heading">
          <div><h1 class="ui-page-title" id="cal-title">Calendar</h1><div class="muted tiny" id="cal-sub"></div></div>
          <div class="cal-pop-anchor">
            <button type="button" class="cal-stats-btn" id="cal-stats-btn" aria-expanded="false" aria-controls="cal-stats-pop" aria-label="Show stats">
              <span class="cal-stats-total" id="cal-stats-total">—</span>
              <span class="cal-stats-meter" aria-hidden="true"><i id="cal-stats-fill"></i></span>
              <span class="cal-stats-target" id="cal-stats-target"></span>
              <span class="cal-stats-caret" aria-hidden="true">${icon("chevron_right")}</span>
            </button>
            <div class="cal-pop cal-stats-pop" id="cal-stats-pop" role="dialog" aria-label="Stats" hidden></div>
          </div>
        </div>
        <div class="cal-controls">
          <div class="cal-pop-anchor">
            ${button({ label: "Key", variant: "ghost", id: "cal-key-btn", attrs: `aria-expanded="false" aria-controls="cal-key-pop"` })}
            <div class="cal-pop cal-key-pop" id="cal-key-pop" role="dialog" aria-label="What the cards mean" hidden>${calKey()}</div>
          </div>
          ${views}
          <a class="ui-btn ui-btn-ghost" href="${view === "week" ? "/calendar?view=week" : "/calendar"}" data-cal-nav="today">Today</a>
          ${iconButton({ icon: "chevron_left", label: `Previous ${view === "week" ? "week" : "day"}`, attrs: `data-cal-nav="prev"` })}
          ${iconButton({ icon: "chevron_right", label: `Next ${view === "week" ? "week" : "day"}`, className: "tip-right", attrs: `data-cal-nav="next"` })}
        </div>
      </div>
      ${workspaceEmpty(db) ? calFirstRun() : ""}
      <section class="cal-panel" data-panel="day"${view === "day" ? "" : " hidden"}>
        <div class="tl" tabindex="0" role="group" aria-label="Timeline of days"><div class="tl-track"></div></div>
      </section>
      <section class="cal-panel" data-panel="week"${view === "week" ? "" : " hidden"}><div class="wk-host"></div></section>
    </div>
    ${calDialog()}
    <script src="${staticUrl("calendar.js")}" defer></script>`;
    return layout("Calendar", body, "calendar", true);
  }

  /** The persistent entry dialog — lives outside #week so an in-place week
      refresh (#65) never destroys its bindings. Rendered once in the page
      skeleton; the carousel strips never include it. */
  function calDialog(): string {
    return `<div class="cal-scrim ui-scrim" id="cal-scrim" hidden>
        <div class="cal-dialog ui-dialog" role="dialog" aria-modal="true" aria-labelledby="cal-dialog-title">
          <div class="cal-dialog-head">
            <h2 class="ui-dialog-title" id="cal-dialog-title">New entry</h2>
            ${iconButton({ icon: "close", label: "Close dialog", id: "cal-close", tip: null })}
          </div>
          <p class="muted" id="cal-dialog-date"></p>
          ${textField({ id: "cal-desc", label: "Description", autocomplete: "off", list: "tk-desc-suggest-dialog" })}
          ${descDatalist()}
          ${selectField({ id: "cal-project", label: "Project", options: projectSelectOptions() })}
          ${checkboxField({ id: "cal-billable", label: "Billable", checked: true })}
          <div class="cal-time-row">
            ${textField({ id: "cal-start", label: "Start", type: "time", required: true })}
            ${textField({ id: "cal-end", label: "End", type: "time", required: true })}
            <span id="cal-dur"></span>
          </div>
          <p class="muted tiny" id="cal-locked" hidden></p>
          <p class="error tiny" id="cal-error" role="alert" hidden></p>
          <div class="cal-dialog-actions">
            ${button({ label: "Delete entry", variant: "ghost", danger: true, id: "cal-delete", attrs: "hidden" })}
            <span class="cal-spacer"></span>
            ${button({ label: "Cancel", variant: "ghost", id: "cal-cancel" })}
            ${button({ label: "Save entry", variant: "primary", id: "cal-save" })}
          </div>
        </div>
      </div>`;
  }

  /** #903: entry edit form fields — shared by the full edit page and the
      timer-page edit dialog, so both stay in sync (#709 label wiring). */
  function editEntryFields(e: Entry, dis: string): string {
    return `
        ${textField({ id: "ee-desc", label: "Description", name: "description", value: e.description, attrs: dis ? "disabled" : undefined })}
        ${selectField({ id: "ee-project", label: "Project", name: "project_id", value: e.project_id ? String(e.project_id) : "", disabled: !!dis, options: projectSelectOptions() })}
        ${dis ? "" : `<input type="hidden" name="billable" value="0">`}${checkboxField({ id: "ee-billable", label: "Billable", name: "billable", value: "1", checked: e.billable !== 0, disabled: !!dis })}
        ${textField({ id: "ee-start", label: "Start", name: "start_time", type: "datetime-local", required: true, attrs: `data-iso="${esc(e.start_time)}"${dis}` })}
        ${textField({ id: "ee-end", label: "End (blank = still running)", name: "end_time", type: "datetime-local", attrs: `data-iso="${esc(e.end_time || "")}"${dis}` })}
        <input type="hidden" name="entry_tz" value="${esc(validTz(e.tz) ?? "")}">`;
  }

  /** #1081: the edit forms' wall-time behavior, shared by the page and the
      dialog. Prefill shows the entry's own wall clock (its zone, else the
      browser's for legacy rows). On save the typed wall times go as-is with
      entry_tz naming their zone, and the server resolves the instant — so an
      8am entry logged in California saves as 8am California from anywhere,
      and a July date edited in November keeps July's offset. Without any
      zone (very old browsers) it falls back to today's offset suffix.
      Returns a function that, given a setter, writes the submit values. */
  const EDIT_WALL_JS = `
        var p2=function(n){return String(n).padStart(2,"0");};
        var y4=function(y){return y>=0&&y<=9999?String(y).padStart(4,"0"):String(y);};
        var BTZ=""; try{ BTZ=Intl.DateTimeFormat().resolvedOptions().timeZone||""; }catch(x){}
        function toLocalInput(iso,zone){var d=new Date(iso);
          if(zone){try{var p={};new Intl.DateTimeFormat("en-US",{timeZone:zone,hourCycle:"h23",year:"numeric",era:"short",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"})
            .formatToParts(d).forEach(function(x){p[x.type]=x.value;});
            return y4(p.era==="BC"?1-(+p.year):+p.year)+"-"+p.month+"-"+p.day+"T"+p2(+p.hour%24)+":"+p.minute;}catch(x){}}
          return y4(d.getFullYear())+"-"+p2(d.getMonth()+1)+"-"+p2(d.getDate())+"T"+p2(d.getHours())+":"+p2(d.getMinutes());}
        function suffix(){var o=-new Date().getTimezoneOffset(),s=o<0?"-":"+",a=Math.abs(o);
          return s+p2(Math.floor(a/60))+":"+p2(a%60);}
        function wireWall(form){
          var tzIn=form.querySelector('input[name="entry_tz"]');
          var zone=(tzIn&&tzIn.value)||BTZ;
          if(tzIn) tzIn.value=zone;
          var els=form.querySelectorAll('input[type=datetime-local][data-iso]');
          for(var i=0;i<els.length;i++){var iso=els[i].getAttribute("data-iso");if(iso)els[i].value=toLocalInput(iso,zone);}
          return function(set){for(var j=0;j<els.length;j++){if(els[j].value) set(els[j],zone?els[j].value:els[j].value+suffix());}};
        }`;

  /** #256: datetime-local inputs are prefilled client-side from the ISO instant
      (data-iso) — the server can't know the client's zone on a full page load.
      On submit, the offset is appended via hidden inputs (a raw ±HH:MM suffix
      is not a valid datetime-local value and would be sanitized to ""). */
  function editPage(id: number): string | null {
    const e = qOne.get(id) as Entry | null;
    if (!e) return null;
    const locked = entryIsLocked(e); /* #334: sent/paid time opens read-only */
    const dis = locked ? " disabled" : "";
    return layout(locked ? "Entry" : "Edit entry", `
      <h2 class="ui-page-title" data-enter="2">${locked ? "Entry" : "Edit entry"}</h2>
      ${locked ? `<p class="muted">Zinvoiced on ${esc(e.invoice_number || "")} — this time can\u2019t be edited.</p>` : ""}
      <form method="post" action="/entries/${e.id}" class="form" id="edit-entry-form">
        ${editEntryFields(e, dis)}
        <div class="row">
          ${locked ? "" : button({ label: "Save entry", variant: "primary", type: "submit" })}
          ${linkButton({ label: locked ? "Back" : "Cancel", href: "/calendar", variant: "ghost" })}
        </div>
      </form>
      <script>(function(){${EDIT_WALL_JS}
        var form=document.getElementById("edit-entry-form");
        var values=wireWall(form);
        form.addEventListener("submit",function(ev){
          ev.preventDefault();
          values(function(el,v){
            var h=document.createElement("input");h.type="hidden";h.name=el.name;h.value=v;
            form.appendChild(h);el.disabled=true;});
          form.submit();
        });
      })();</script>`);
  }

  /** #903: entry edit dialog fragment for the timer page — served to htmx
      GET /entries/:id/edit and swapped into #entry-dialog-body. The form posts
      via htmx; the server answers HX-Trigger so #today-list refreshes in
      place and the dialog script closes the modal. */
  function editEntryDialog(id: number): string | null {
    const e = qOne.get(id) as Entry | null;
    if (!e) return null;
    const locked = entryIsLocked(e); /* #334: sent/paid time opens read-only */
    const dis = locked ? " disabled" : "";
    return `
      <div class="cal-dialog-head">
        <h2 class="ui-dialog-title" id="entry-dialog-title">${locked ? "Entry" : "Edit entry"}</h2>
        ${iconButton({ icon: "close", label: "Close dialog", tip: null, attrs: "data-close-entry" })}
      </div>
      ${locked ? `<p class="muted">Zinvoiced on ${esc(e.invoice_number || "")} — this time can\u2019t be edited.</p>` : ""}
      <form hx-post="/entries/${e.id}" hx-swap="none" class="form" id="edit-entry-form">
        ${editEntryFields(e, dis)}
        <div class="cal-dialog-actions">
          <span class="cal-spacer"></span>
          ${button({ label: locked ? "Back" : "Cancel", variant: "ghost", attrs: "data-close-entry" })}
          ${locked ? "" : button({ label: "Save entry", variant: "primary", type: "submit" })}
        </div>
      </form>
      <script>(function(){${EDIT_WALL_JS}
        var form=document.getElementById("edit-entry-form");
        var values=wireWall(form);
        /* htmx posts the form — write the datetime params before htmx
           gathers them. #975: assign unconditionally — detail.parameters is
           a Proxy over FormData with no has trap. */
        form.addEventListener("htmx:configRequest",function(ev){
          values(function(el,v){ ev.detail.parameters[el.name]=v; });
        });
      })();</script>`;
  }

  return { calendarPage, calDays, calWeek, editPage, editEntryDialog };
}
