/** #1579: the calendar's Day timeline and Week, rendered against a real
 *  database. Times are wall-clock minutes in each entry's own zone (#1081);
 *  every lane knows its first minute (data-t0) and an entry is drawn as one
 *  piece per lane it crosses. */
import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../db.ts";
import { createCalendarViews, dayIndex, clock12, SUNUP, SUNDOWN, TL_HOUR_PX } from "./calendar.ts";

const CHI = "America/Chicago";

function setup() {
  const b = createDb(mkdtempSync(join(tmpdir(), "tk-cal-")));
  const db = b.db;
  db.query("INSERT INTO clients (name, color) VALUES ('Harbor Dental', '#60a5fa')").run();
  db.query("INSERT INTO projects (client_id, name) VALUES (1, 'Intake')").run();
  const add = (start: string, end: string | null, o: { desc?: string; tz?: string | null; billable?: number; project?: number | null; invoice?: number | null } = {}) =>
    Number(db.query("INSERT INTO time_entries (project_id, description, start_time, end_time, billable, tz, invoice_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(o.project === undefined ? 1 : o.project, o.desc ?? "Intake form", start, end, o.billable ?? 1, o.tz === undefined ? CHI : o.tz, o.invoice ?? null).lastInsertRowid);
  const views = createCalendarViews({
    db, qOne: b.qOne, qRange: b.qRange, entrySelect: b.ENTRY_SELECT,
    layout: (_t: string, body: string) => body,
    projectOptionRows: () => [],
    weekTargetBar: (s: number) => `<div class="wtb" data-secs="${s}"></div>`,
    dayTargetSecs: () => 8 * 3600,
  });
  return { db, add, views };
}

/** All tags of entry pieces for one entry id. */
const pieces = (html: string, id: number) =>
  (html.match(/<div class="ui-entry-card[^>]*>/g) ?? []).filter((t) => t.includes(`data-eid="${id}"`));
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];

describe("Day timeline chunks (/partial/cal/days)", () => {
  test("n days, each a day lane (sun-up to sundown) followed by its folded night", () => {
    const { views } = setup();
    const html = views.calDays("2026-09-20", 3, CHI)!;
    expect(html.match(/<section class="tl-day/g)!.length).toBe(3);
    expect(html.match(/<div class="tl-night[" ]/g)!.length).toBe(3);
    const d0 = dayIndex("2026-09-20") * 1440;
    expect(html).toContain(`data-t0="${d0 + SUNUP}" data-span="${SUNDOWN - SUNUP}"`);
    expect(html).toContain(`data-t0="${d0 + SUNDOWN}" data-span="${1440 - (SUNDOWN - SUNUP)}"`);
    expect(html).toContain(`width:${((SUNDOWN - SUNUP) / 60) * TL_HOUR_PX}px`);
    /* nights start folded */
    expect(html).toContain(`aria-expanded="false"`);
    expect(html).not.toContain("tl-night is-open");
  });

  test("every night fold button starts aria-expanded=\"true\" (#1665)", () => {
    const { views } = setup();
    const html = views.calDays("2026-09-20", 3, CHI)!;
    const btns = html.match(/<button[^>]*class="tl-night-fold"[^>]*>/g) ?? [];
    expect(btns.length).toBe(3); /* one per night; only visible while that night is open */
    for (const b of btns) expect(b).toContain('aria-expanded="true"');
  });

  test("each night toggle and fold names the night by the day it follows (#1688)", () => {
    const { views } = setup();
    const html = views.calDays("2026-09-20", 3, CHI)!;
    const togs = html.match(/<button[^>]*class="tl-night-toggle"[^>]*>/g) ?? [];
    expect(togs.length).toBe(3);
    expect(togs[0]).toContain('aria-label="Open night after Sunday, September 20, 8 PM to 6 AM"');
    expect(togs[1]).toContain('aria-label="Open night after Monday, September 21,');
    expect(togs[2]).toContain('aria-label="Open night after Tuesday, September 22,');
    const folds = html.match(/<button[^>]*class="tl-night-fold"[^>]*>/g) ?? [];
    expect(folds.length).toBe(3);
    expect(folds[0]).toContain('aria-label="Fold night after Sunday, September 20, 8 PM to 6 AM"');
    expect(folds[1]).toContain('aria-label="Fold night after Monday, September 21,');
    expect(folds[2]).toContain('aria-label="Fold night after Tuesday, September 22,');
  });

  test("a night toggle with logged work keeps its count after the day name (#1688)", () => {
    const { add, views } = setup();
    add("2026-09-21T23:30:00.000Z", "2026-09-22T02:45:00.000Z"); /* 6:30–9:45 PM CDT, crosses sundown */
    const html = views.calDays("2026-09-21", 1, CHI)!;
    const [tog] = html.match(/<button[^>]*class="tl-night-toggle"[^>]*>/g) ?? [];
    expect(tog).toContain('aria-label="Open night after Monday, September 21, 8 PM to 6 AM, 1 logged"');
  });

  test("rejects a bad date or a chunk outside 1–31 days", () => {
    const { views } = setup();
    expect(views.calDays("2026-02-30", 7, CHI)).toBeNull();
    expect(views.calDays("2026-09-20", 0, CHI)).toBeNull();
    expect(views.calDays("2026-09-20", 32, CHI)).toBeNull();
    expect(views.calDays(undefined, 7, CHI)).toBeNull();
  });

  test("an entry sits at its wall time: 9:00–10:30 AM is a piece at 9 AM in the day lane", () => {
    const { add, views } = setup();
    const id = add("2026-09-21T14:00:00.000Z", "2026-09-21T15:30:00.000Z"); /* 9:00–10:30 CDT */
    const html = views.calDays("2026-09-21", 1, CHI)!;
    const [p] = pieces(html, id);
    const d0 = dayIndex("2026-09-21") * 1440;
    expect(attr(p!, "data-a")).toBe(String(d0 + 540));
    expect(attr(p!, "data-b")).toBe(String(d0 + 630));
    expect(p).toContain(`left:${+(((540 - SUNUP) / (SUNDOWN - SUNUP)) * 100).toFixed(4)}%`);
    expect(p).toContain("ui-entry-card-across");
    expect(html).toContain("9 AM – 10:30 AM · 1h 30m");
  });

  test("#1081: an entry logged in another zone keeps its own wall clock", () => {
    const { add, views } = setup();
    /* 8–11 AM in Los Angeles = 15:00–18:00 UTC; viewed from Chicago it still reads 8 AM */
    const id = add("2026-09-21T15:00:00.000Z", "2026-09-21T18:00:00.000Z", { tz: "America/Los_Angeles" });
    const [p] = pieces(views.calDays("2026-09-21", 1, CHI)!, id);
    expect(attr(p!, "data-a")).toBe(String(dayIndex("2026-09-21") * 1440 + 480));
    expect(attr(p!, "data-tz")).toBe("America/Los_Angeles");
  });

  test("an entry running past sundown is one entry in two pieces: day cut at the end, night cut at the start", () => {
    const { add, views } = setup();
    const id = add("2026-09-21T23:30:00.000Z", "2026-09-22T02:45:00.000Z"); /* 6:30–9:45 PM CDT */
    const html = views.calDays("2026-09-21", 1, CHI)!;
    const ps = pieces(html, id);
    expect(ps.length).toBe(2);
    expect(ps[0]).toContain("is-cut-end");
    expect(ps[1]).toContain("is-cut-start");
    expect(attr(ps[0]!, "data-a")).toBe(attr(ps[1]!, "data-a"));
    expect(html).toContain('class="tl-night has-items"');
    expect(html).toContain('<i class="tl-dot"');
  });

  test("early-morning work lands in the night before it", () => {
    const { add, views } = setup();
    const id = add("2026-09-22T10:00:00.000Z", "2026-09-22T10:45:00.000Z"); /* 5:00–5:45 AM CDT on the 22nd */
    const html = views.calDays("2026-09-21", 1, CHI)!;
    const nightAt = html.indexOf('<div class="tl-night');
    const at = html.indexOf(`data-eid="${id}"`);
    expect(at).toBeGreaterThan(nightAt);
  });

  test("card states: running, non-billable, and Zinvoiced (sent → locked)", () => {
    const { db, add, views } = setup();
    db.query("INSERT INTO invoices (client_id, number, issue_date, status) VALUES (1, 'Z-1041', '2026-09-30', 'sent')").run();
    const run = add("2026-09-21T14:00:00.000Z", null);
    const nb = add("2026-09-21T13:00:00.000Z", "2026-09-21T13:30:00.000Z", { billable: 0 });
    const inv = add("2026-09-21T12:00:00.000Z", "2026-09-21T12:30:00.000Z", { invoice: 1 });
    const html = views.calDays("2026-09-21", 1, CHI)!;
    const [r] = pieces(html, run), [n] = pieces(html, nb), [i] = pieces(html, inv);
    expect(r).toContain("is-running");
    expect(attr(r!, "aria-label")).toMatch(/, Running$/);
    expect(n).toContain("is-nonbillable");
    expect(attr(n!, "data-billable")).toBe("0");
    expect(i).toContain("is-invoiced");
    expect(i).toContain("is-locked");
    expect(attr(i!, "data-locked")).toBe("Z-1041");
  });

  test("escapes descriptions in attributes and text", () => {
    const { add, views } = setup();
    const id = add("2026-09-21T14:00:00.000Z", "2026-09-21T15:00:00.000Z", { desc: 'fix "quotes" & <tags>' });
    const html = views.calDays("2026-09-21", 1, CHI)!;
    expect(attr(pieces(html, id)[0]!, "data-desc")).toBe("fix &quot;quotes&quot; &amp; &lt;tags&gt;");
    expect(html).not.toContain("<tags>");
  });

  test("each day carries its stats for the header button: total and share of the daily target", () => {
    const { add, views } = setup();
    add("2026-09-21T14:00:00.000Z", "2026-09-21T18:00:00.000Z"); /* 4h */
    const html = views.calDays("2026-09-21", 1, CHI)!;
    const tpl = html.match(/<template class="cal-stats-tpl"[^>]*>/)![0];
    expect(attr(tpl, "data-for")).toBe("2026-09-21");
    expect(attr(tpl, "data-total")).toBe("4h");
    expect(attr(tpl, "data-pct")).toBe("50.0");
    expect(attr(tpl, "data-target")).toBe("8h");
  });
});

describe("Week (/partial/cal/week)", () => {
  test("seven columns from the week's Sunday, each midnight to midnight in three lanes", () => {
    const { add, views } = setup();
    const id = add("2026-09-21T14:00:00.000Z", "2026-09-21T15:00:00.000Z");
    const html = views.calWeek("2026-09-23", CHI);
    expect(pieces(html, id)[0]).toContain("ui-entry-card-down"); /* a Wednesday snaps to Sunday the 20th */
    expect(html).toContain('data-week="2026-09-20"');
    expect(html.match(/<div class="wk-col/g)!.length).toBe(7);
    const d0 = dayIndex("2026-09-20") * 1440;
    expect(html).toContain(`data-t0="${d0}" data-span="${SUNUP}"`);
    expect(html).toContain(`data-t0="${d0 + SUNUP}" data-span="${SUNDOWN - SUNUP}"`);
    expect(html).toContain(`data-t0="${d0 + SUNDOWN}" data-span="${1440 - SUNDOWN}"`);
    /* night bands start folded */
    expect(html).toMatch(/<div class="wk"[^>]*>/);
    expect(html).not.toMatch(/class="wk open-/);
  });

  test("every night-band toggle starts with aria-expanded=\"false\" (#1624)", () => {
    const { views } = setup();
    const html = views.calWeek("2026-09-20", CHI);
    const btns = html.match(/<button[^>]*data-week-night="[^"]*"[^>]*>/g) ?? [];
    expect(btns.length).toBe(18); /* per half: 2 axis toggles + 1 per day column */
    for (const b of btns) expect(b).toContain('aria-expanded="false"');
  });

  test("the week axis fold button names the action it takes while closed: Open night (#1671)", () => {
    const { views } = setup();
    const html = views.calWeek("2026-09-20", CHI);
    const btns = html.match(/<button[^>]*class="wk-axis-fold"[^>]*>/g) ?? [];
    expect(btns.length).toBe(2); /* one per half, in the axis column */
    for (const b of btns) {
      expect(b).toContain('aria-label="Open night,');
      expect(b).toContain('data-tip="Open night"');
      expect(b).not.toContain("Fold night");
    }
  });

  test("the week's stats: totals, the target bar, a Zinvoice nudge for unbilled time, and the CSV export", () => {
    const { add, views } = setup();
    add("2026-09-21T14:00:00.000Z", "2026-09-21T16:00:00.000Z");
    const html = views.calWeek("2026-09-20", CHI);
    const tpl = html.match(/<template class="cal-stats-tpl"[^>]*>/)![0];
    expect(attr(tpl, "data-for-week")).toBe("2026-09-20");
    expect(attr(tpl, "data-total")).toBe("2h");
    expect(html).toContain('class="wtb" data-secs="7200"');
    expect(html).toContain("/invoices/new?from=2026-09-20&amp;to=2026-09-27");
    expect(html).toContain("/export/entries.csv?from=2026-09-20&amp;to=2026-09-27");
  });
});

describe("calendar page", () => {
  test("Day is the default; the header holds stats, the Key, Day | Week and navigation", () => {
    const { views } = setup();
    const html = views.calendarPage();
    expect(html).toContain('data-view="day"');
    expect(html).toMatch(/class="ui-segmented-item is-selected"[^>]*data-segment="day"/);
    expect(html).toContain('id="cal-stats-btn"');
    expect(html).toContain('id="cal-key-pop"');
    expect(html.match(/cal-key-sample/g)!.length).toBe(6);
    expect(html).toContain('data-cal-nav="prev"');
    expect(html).toContain('data-cal-nav="next"');
    expect(html).toMatch(/<script src="\/static\/calendar\.js[^"]*" defer>/);
    expect(html).toContain('id="cal-scrim"');
  });

  test("prev/next name the unit they step: day in Day view, week in Week view (#1673)", () => {
    const { views } = setup();
    const day = views.calendarPage();
    expect(day).toContain('aria-label="Previous day"');
    expect(day).toContain('aria-label="Next day"');
    expect(day).toContain('data-tip="Previous day"');
    expect(day).toContain('data-tip="Next day"');
    const week = views.calendarPage({ view: "week" });
    expect(week).toContain('aria-label="Previous week"');
    expect(week).toContain('aria-label="Next week"');
    expect(week).toContain('data-tip="Previous week"');
    expect(week).toContain('data-tip="Next week"');
  });

  test("the focusable Day timeline carries a group role, so its label is announced (#1639)", () => {
    const { views } = setup();
    const html = views.calendarPage();
    expect(html).toContain('<div class="tl" tabindex="0" role="group" aria-label="Timeline of days">');
  });

  test("the entry dialog error carries role=alert, so a failed save is announced (#1650)", () => {
    const { views } = setup();
    const html = views.calendarPage();
    expect(html).toContain('<p class="error tiny" id="cal-error" role="alert" hidden></p>');
  });

  test("?view=week opens the Week, and a day or week carries through", () => {
    const { views } = setup();
    const wk = views.calendarPage({ view: "week", week: "2026-09-20" });
    expect(wk).toContain('data-view="week" data-day="" data-week="2026-09-20"');
    expect(wk).toMatch(/class="ui-segmented-item is-selected"[^>]*data-segment="week"/);
    const day = views.calendarPage({ day: "2026-09-21" });
    expect(day).toContain('data-view="day" data-day="2026-09-21"');
    expect(views.calendarPage({ day: "nope" })).toContain('data-day=""');
  });
});

describe("clock12", () => {
  test("drops :00 and wraps past midnight", () => {
    expect(clock12(540)).toBe("9 AM");
    expect(clock12(750)).toBe("12:30 PM");
    expect(clock12(0)).toBe("12 AM");
    expect(clock12(1440 + 75)).toBe("1:15 AM");
  });
});

/** #1595: the calendar's raw fetches are not HTMX — bounceTarget decides
 *  when a response is the guard's bounce (HX-Redirect header, or a bare
 *  401) and the page must navigate instead of swapping the body in. */
describe("bounceTarget (calendar.js, #1595)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  const body = src.slice(src.indexOf("function bounceTarget(r)"), src.indexOf("function bounced(r)"));
  const bounceTarget = new Function(`${body}; return bounceTarget;`)() as
    (r: { status: number; headers: { get: (n: string) => string | null } }) => string | null;
  const res = (status: number, redir: string | null = null) =>
    ({ status, headers: { get: (n: string) => (n === "HX-Redirect" ? redir : null) } });
  test("an HX-Redirect header wins, whatever the status", () => {
    expect(bounceTarget(res(401, "/login"))).toBe("/login");
    expect(bounceTarget(res(401, "/billing"))).toBe("/billing");
  });
  test("a bare 401 falls back to /login", () => expect(bounceTarget(res(401))).toBe("/login"));
  test("ordinary responses do not bounce", () => {
    expect(bounceTarget(res(200))).toBeNull();
    expect(bounceTarget(res(403))).toBeNull();
    expect(bounceTarget(res(409))).toBeNull();
  });
  test("every calendar fetch carries the HX-Request header set", () => {
    /* getHtml (days + week fragments), persist, dialog save, delete */
    expect(src.match(/headers: HX/g)!.length).toBe(4);
  });
});

/** #1620: Escape closes the stats/Key popovers; focus inside one (the
 *  stats pop's Zinvoice / Export links) must return to its button instead
 *  of being dropped to <body> when the popover hides. */
describe("popReturnTarget (calendar.js, #1620)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  const body = src.slice(src.indexOf("function popReturnTarget("), src.indexOf("/* the header button mirrors"));
  const popReturnTarget = new Function(`${body}; return popReturnTarget;`)() as
    (active: unknown, sPop: unknown, kPop: unknown, sBtn: unknown, kBtn: unknown) => unknown;
  const sBtn = { id: "stats" }, kBtn = { id: "key" };
  const link = { id: "link" };
  const popWith = (el: unknown) => ({ contains: (x: unknown) => x === el });
  test("focus inside the stats pop returns to the stats button", () => {
    expect(popReturnTarget(link, popWith(link), popWith(null), sBtn, kBtn)).toBe(sBtn);
  });
  test("focus inside the Key pop returns to the Key button", () => {
    expect(popReturnTarget(link, popWith(null), popWith(link), sBtn, kBtn)).toBe(kBtn);
  });
  test("focus outside both pops, or none, returns nowhere", () => {
    expect(popReturnTarget(link, popWith(null), popWith(null), sBtn, kBtn)).toBeNull();
    expect(popReturnTarget(null, popWith(link), popWith(link), sBtn, kBtn)).toBeNull();
    expect(popReturnTarget(link, null, null, sBtn, kBtn)).toBeNull();
  });
  test("the Escape handler closes both pops and focuses the returned button", () => {
    const at = src.indexOf("var backBtn = popReturnTarget(document.activeElement, statsPop, keyPop, statsBtn, keyBtn);");
    expect(at).toBeGreaterThan(-1);
    const esc = src.slice(at, at + 300);
    expect(esc).toContain("setPop(statsPop, statsBtn, false); setPop(keyPop, keyBtn, false);");
    expect(esc).toContain("if (backBtn) backBtn.focus();");
  });
});

/** #1669: the stats button's aria-label starts as "Show stats"; while the
 *  popover is open the button hides it, so setPop must flip the label to
 *  "Hide stats" in step with aria-expanded (the night folds already flip
 *  theirs, #1624/#1665). Buttons without a Show…/Hide… label (the Key
 *  button's name is its visible text) stay untouched. */
describe("setPop stats label (calendar.js, #1669)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  const start = src.indexOf("function setPop("), end = src.indexOf("/* #1620:");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const body = src.slice(start, end);
  const setPop = new Function(`${body}; return setPop;`)() as
    (pop: unknown, btn: unknown, open: boolean) => void;
  const fakeBtn = (label: string | null) => {
    const attrs = new Map<string, string>();
    if (label !== null) attrs.set("aria-label", label);
    return {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
    };
  };
  const fakePop = () => ({ hidden: true });
  test("opening the stats pop flips its label to Hide stats", () => {
    const btn = fakeBtn("Show stats"), pop = fakePop();
    setPop(pop, btn, true);
    expect(pop.hidden).toBe(false);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe("Hide stats");
  });
  test("closing the stats pop restores Show stats", () => {
    const btn = fakeBtn("Hide stats"), pop = fakePop();
    pop.hidden = false;
    setPop(pop, btn, false);
    expect(pop.hidden).toBe(true);
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(btn.getAttribute("aria-label")).toBe("Show stats");
  });
  test("a button with no Show/Hide aria-label keeps its name", () => {
    const btn = fakeBtn(null), pop = fakePop();
    setPop(pop, btn, true);
    expect(btn.getAttribute("aria-label")).toBeNull();
    expect(btn.getAttribute("aria-expanded")).toBe("true");
  });
  test("repeated calls in the same state never strand the label", () => {
    const btn = fakeBtn("Show stats"), pop = fakePop();
    setPop(pop, btn, false);
    setPop(pop, btn, false);
    expect(btn.getAttribute("aria-label")).toBe("Show stats");
    setPop(pop, btn, true);
    setPop(pop, btn, true);
    expect(btn.getAttribute("aria-label")).toBe("Hide stats");
    setPop(pop, btn, false);
    expect(btn.getAttribute("aria-label")).toBe("Show stats");
  });
  test("the real stats button renders with the Show stats label setPop flips", () => {
    const { views } = setup();
    const html = views.calendarPage();
    const tag = html.match(/<button[^>]*id="cal-stats-btn"[^>]*>/)![0];
    expect(tag).toContain('aria-label="Show stats"');
    expect(tag).toContain('aria-expanded="false"');
  });
});

/** #1673: prev/next step one day in Day view and one week in Week view, and
 *  the view switches in-page — navName names the unit for the current view
 *  and setMode re-syncs the buttons' names (and tooltips) on every switch,
 *  like it already re-points the Today link. */
describe("navName (calendar.js, #1673)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  const start = src.indexOf("function navName("), end = src.indexOf("function setMode(");
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const body = src.slice(start, end);
  const navName = new Function(`${body}; return navName;`)() as
    (k: string, m: string) => string;
  test("day view names name the day", () => {
    expect(navName("prev", "day")).toBe("Previous day");
    expect(navName("next", "day")).toBe("Next day");
  });
  test("week view names name the week", () => {
    expect(navName("prev", "week")).toBe("Previous week");
    expect(navName("next", "week")).toBe("Next week");
  });
  const fakeNavBtn = (k: string) => {
    const attrs = new Map<string, string>();
    return {
      dataset: { calNav: k },
      setAttribute: (key: string, v: string) => attrs.set(key, v),
      getAttribute: (key: string) => attrs.get(key) ?? null,
    };
  };
  test("syncNavNames rewrites both buttons' aria-label and data-tip for the view", () => {
    const prev = fakeNavBtn("prev"), next = fakeNavBtn("next");
    const fakeRoot = { querySelectorAll: () => [prev, next] };
    const syncNavNames = new Function("root", `${body}; return syncNavNames;`)(fakeRoot) as
      (m: string) => void;
    syncNavNames("week");
    expect(prev.getAttribute("aria-label")).toBe("Previous week");
    expect(prev.getAttribute("data-tip")).toBe("Previous week");
    expect(next.getAttribute("aria-label")).toBe("Next week");
    expect(next.getAttribute("data-tip")).toBe("Next week");
    syncNavNames("day");
    expect(prev.getAttribute("aria-label")).toBe("Previous day");
    expect(prev.getAttribute("data-tip")).toBe("Previous day");
    expect(next.getAttribute("aria-label")).toBe("Next day");
    expect(next.getAttribute("data-tip")).toBe("Next day");
  });
  test("setMode re-syncs the nav names on a view switch", () => {
    const setModeSrc = src.slice(src.indexOf("function setMode("), src.indexOf("var statsBtn"));
    expect(setModeSrc).toContain("syncNavNames(m);");
  });
});

/** #1628: the calendar's keys (arrows step the view / move cards, Escape
 *  closes the popovers) must not act behind another open modal — the nav
 *  drawer, the tkConfirm dialog, or the entry/client dialogs. #1611 fixed
 *  the same leak for the t shortcut; the calendar handler is guarded by
 *  blockedByOtherModal, which ignores the calendar's own dialog and any
 *  scrim still carrying [hidden]. */
describe("blockedByOtherModal (calendar.js, #1628)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  const body = src.slice(src.indexOf("function blockedByOtherModal("), src.indexOf("var kbTimer = null;"));
  const blockedByOtherModal = new Function(`${body}; return blockedByOtherModal;`)() as
    (own: unknown, scrims: unknown[]) => boolean;
  const own = { hidden: true };
  test("no other scrim, or only hidden ones, does not block", () => {
    expect(blockedByOtherModal(own, [])).toBe(false);
    expect(blockedByOtherModal(own, [own])).toBe(false);
    expect(blockedByOtherModal(own, [{ hidden: true }, { hidden: true }])).toBe(false);
    expect(blockedByOtherModal(own, [null, undefined])).toBe(false);
  });
  test("the calendar's own open dialog does not block itself", () => {
    const open = { hidden: false };
    expect(blockedByOtherModal(open, [open])).toBe(false);
  });
  test("any other open scrim blocks", () => {
    expect(blockedByOtherModal(own, [{ hidden: false }])).toBe(true);
    expect(blockedByOtherModal(own, [{ hidden: true }, { hidden: false }])).toBe(true);
  });
  test("stacked: another open scrim blocks even while the calendar's own dialog is open", () => {
    const open = { hidden: false };
    expect(blockedByOtherModal(open, [open, { hidden: false }])).toBe(true);
    expect(blockedByOtherModal(open, [{ hidden: false }, open])).toBe(true);
  });
  test("#1630: the click handler guards the popover-closing line the same way", () => {
    const line = 'if (!blockedByOtherModal(scrim, document.querySelectorAll(".cal-scrim, .nav-drawer-scrim")) && !t.closest(".cal-pop-anchor")) { setPop(statsPop, statsBtn, false); setPop(keyPop, keyBtn, false); }';
    expect(src).toContain(line);
  });
  test("the keydown handler checks the guard before its own dialog handling", () => {
    const guard = 'if (blockedByOtherModal(scrim, document.querySelectorAll(".cal-scrim, .nav-drawer-scrim"))) return;';
    const at = src.indexOf(guard);
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(src.indexOf("if (!scrim.hidden) {"));
  });
});

/** The client's no-overlap placement (site/static/calendar.js): a moved
 *  entry lands at the nearest free start that fits its whole length. */
describe("no-overlap fit (calendar.js)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  const body = src.slice(src.indexOf("function fit(iv, a, len)"), src.indexOf("/* draw an entry"));
  const fit = new Function(`${body}; return fit;`)() as (iv: number[][], a: number, len: number) => number | null;
  const busy = [[540, 720], [780, 930], [960, 990]]; /* 9–12, 1–3:30, 4–4:30 */
  test("a free spot is kept", () => expect(fit(busy, 720, 60)).toBe(720));
  test("dropped onto a neighbour, it settles against the nearest edge", () => {
    expect(fit(busy, 660, 150)).toBe(390);  /* 2.5h onto 9–12: before it at 6:30 */
    expect(fit(busy, 900, 60)).toBe(990); /* no hour free at 3–4: after 4:30 is nearest */
  });
  test("no gap long enough anywhere near: the closest that fits", () => {
    expect(fit(busy, 735, 60)).toBe(720);
  });
});

/** #1607: loadWeek sized the grid before syncWeek filled the header's date
 *  line, so the grid was fit for a taller box than it ended up in and the
 *  bottom night band hung below the container; and nothing re-fit when the
 *  Week box's own height changed later. */
describe("week night-band aria-expanded sync (calendar.js, #1624)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  test("syncNightBtns mirrors the open-early/open-late classes onto every toggle for the half", () => {
    const body = src.slice(src.indexOf("function syncNightBtns(w)"), src.indexOf("function syncWeek()"));
    expect(body).toContain('w.classList.contains("open-" + h)');
    expect(body).toContain('b.setAttribute("aria-expanded", String(open))');
  });
  test("syncNightBtns flips the axis fold button's name between Open and Fold night (#1671)", () => {
    const body = src.slice(src.indexOf("function syncNightBtns(w)"), src.indexOf("function syncWeek()"));
    const syncNightBtns = new Function(`${body}; return syncNightBtns;`)() as (w: unknown) => void;
    const fakeBtn = (cls: string, half: string, label: string, tip: string) => {
      const attrs = new Map([["aria-label", label], ["data-tip", tip], ["aria-expanded", "false"]]);
      return {
        half,
        classList: { contains: (c: string) => c === cls },
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        getAttribute: (k: string) => attrs.get(k) ?? null,
      };
    };
    const axis = fakeBtn("wk-axis-fold", "early", "Open night, 12 AM to 5 AM", "Open night");
    const fold = fakeBtn("wk-fold", "early", "Open night, 12 AM to 5 AM", "Open night \u00b7 12 AM to 5 AM");
    const fakeW = (open: boolean) => ({
      classList: { contains: (c: string) => c === "open-early" && open },
      querySelectorAll: (sel: string) => [axis, fold].filter((b) => sel.includes(`"${b.half}"`)),
    });
    syncNightBtns(fakeW(true));
    expect(axis.getAttribute("aria-expanded")).toBe("true");
    expect(axis.getAttribute("aria-label")).toBe("Fold night, 12 AM to 5 AM");
    expect(axis.getAttribute("data-tip")).toBe("Fold night");
    /* the per-day fold is only visible while closed — its name stays Open */
    expect(fold.getAttribute("aria-label")).toBe("Open night, 12 AM to 5 AM");
    syncNightBtns(fakeW(false));
    expect(axis.getAttribute("aria-expanded")).toBe("false");
    expect(axis.getAttribute("aria-label")).toBe("Open night, 12 AM to 5 AM");
    expect(axis.getAttribute("data-tip")).toBe("Open night");
    /* repeated calls in the same state never strand the name */
    syncNightBtns(fakeW(false));
    expect(axis.getAttribute("aria-label")).toBe("Open night, 12 AM to 5 AM");
  });
  test("the band click handler and loadWeek both sync after toggling", () => {
    expect(src).toContain('w.classList.toggle("open-" + wn.dataset.weekNight); syncNightBtns(w);');
    const load = src.slice(src.indexOf("function loadWeek(sun)"), src.indexOf("function syncNightBtns(w)"));
    expect(load).toContain('w.classList.toggle("open-late", !!late); syncNightBtns(w);');
  });
});

describe("day night fold aria-expanded sync (calendar.js, #1665)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  test("slideNight mirrors the open state onto the fold button as well as the toggle", () => {
    const body = src.slice(src.indexOf("function slideNight(n, open)"), src.indexOf("/* ---------- the Week"));
    expect(body).toContain('n.querySelector(".tl-night-fold")');
    expect(body).toContain('fold.setAttribute("aria-expanded", "true")');
    expect(body).toContain('fold.setAttribute("aria-expanded", "false")');
  });
});

describe("week fit ordering (calendar.js, #1607)", async () => {
  const src = await Bun.file("site/static/calendar.js").text();
  test("loadWeek syncs the header before fitting the grid", () => {
    const body = src.slice(src.indexOf("function loadWeek(sun)"), src.indexOf("function syncWeek()"));
    expect(body.indexOf("syncWeek();")).toBeGreaterThan(-1);
    expect(body.indexOf("syncWeek();")).toBeLessThan(body.indexOf("fitWeek();"));
  });
  test("setMode's week branch also syncs before fitting", () => {
    expect(src).toContain("if (w && w.dataset.week === sun) { syncWeek(); fitWeek(); }");
  });
  test("a ResizeObserver on the Week box re-fits it", () => {
    expect(src).toContain("}).observe(wkHost);");
  });
});
