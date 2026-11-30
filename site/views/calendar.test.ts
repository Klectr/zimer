/** #462: deleting the running entry orphans the timer card (ghost TRACKING +
 *  ticking tab-title until Stop is hit). The card owns the running entry, so
 *  the calendar entry dialog must not offer Delete on it — same rule as the
 *  Today list's entry row (see timer.test.ts).
 */
import { describe, expect, setSystemTime, test } from "bun:test";
import type { Database, Statement } from "bun:sqlite";
import { createCalendarViews } from "./calendar.ts";

describe("calendar dialog delete guard (#462)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  test("openEdit hides Delete for running entries, not just locked ones", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const openEdit = src.slice(src.indexOf("function openEdit(el)"), src.indexOf("function close(){"));
    expect(openEdit).toContain("classList.contains('is-running')");
    expect(openEdit).toMatch(/delBtn\.hidden\s*=\s*!!locked\s*\|\|\s*running/);
  });

  test("grid marks running entries so openEdit can find them", () => {
    const running = {
      id: 13, description: "live work", project_id: null, project_name: null,
      client_name: null, client_color: null, invoice_id: null,
      invoice_number: null, invoice_status: null,
      start_time: "2026-09-21T15:00:00.000Z", end_time: null,
    };
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [running] }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    const html = views.weekInner("2026-09-20", "America/Chicago");
    const tags = html.match(/<div class="ui-viz-block[^>]*>/g) || [];
    const tag = tags.find((t) => t.includes('data-id="13"'));
    expect(tag).toBeDefined();
    expect(tag!).toContain("is-running");
  });
});

/** #479: untitled entries render "No description" in <em> markup — the week
 *  grid's aria-label is a plain-text accessible name and must not carry it. */
describe("calendar entry aria-label (#479)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });

  const untitled = {
    id: 11, description: null, project_id: null, project_name: null,
    client_name: null, client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
  };
  const titled = {
    id: 12, description: 'fix "quotes" & ampersands', project_id: null, project_name: null,
    client_name: null, client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-21T17:00:00.000Z", end_time: "2026-09-21T18:00:00.000Z",
  };

  function weekInnerHtml(entries: unknown[]) {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => entries }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    return views.weekInner("2026-09-20", "America/Chicago");
  }

  test("entry dialog actions render ui button classes (no unresolved variant)", () => {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    const html = views.weekGrid();
    expect(html).not.toContain('class="undefined"');
    expect(html).toContain('class="ui-btn ui-btn-ghost ui-btn-danger" id="cal-delete" hidden');
    expect(html).toContain('class="ui-btn ui-btn-primary" id="cal-save"');
    /* #1217: dialog buttons are verb + noun, never bare Save/Delete. */
    expect(html).toContain(">Save entry</button>");
    expect(html).toContain(">Delete entry</button>");
    expect(html).not.toContain(">Save</button>");
    expect(html).not.toContain(">Delete</button>");
    expect(html).toContain("tkConfirm('Delete this entry? This cannot be undone.', 'Delete entry')");
  });

  function labelFor(html: string, id: number): string {
    const m = html.match(new RegExp(`data-id="${id}"[^>]*aria-label="([^"]*)"`));
    if (!m) throw new Error(`no cal-entry with data-id=${id}`);
    return m[1];
  }

  test("untitled entry's label is plain text, not <em> markup", () => {
    const html = weekInnerHtml([untitled, titled]);
    const label = labelFor(html, 11);
    expect(label).not.toContain("<");
    expect(label).toContain("No description");
    expect(label).toContain("1h"); /* #817: whole hours drop the 00m */
  });

  test("described entry keeps its (escaped) description in the label", () => {
    const html = weekInnerHtml([untitled, titled]);
    const label = labelFor(html, 12);
    expect(label).toContain("fix &quot;quotes&quot; &amp; ampersands");
  });
});

/** #486: finish the data-tip sweep — week-nav chevrons used the OS-native
 *  title= tooltip while the rest of the app shows plain tooltips. */
describe("week-nav tooltips (#486)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  function headerHtml() {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    // the week-nav chevrons render in weekInner's header
    return views.weekInner("2026-09-20", "America/Chicago");
  }
  test("prev/next chevrons use data-tip, not the native title", () => {
    const html = headerHtml();
    expect(html).toContain('data-tip="Previous week"');
    expect(html).toContain('data-tip="Next week"');
    expect(html).not.toContain('title="Previous week"');
    expect(html).not.toContain('title="Next week"');
  });
});

/** #554: the next chevron sits at the summary pane's right edge — its
 *  centered tooltip hangs past the edge and the pane (overflow-y: auto)
 *  renders a horizontal scrollbar. Right-edge buttons use tip-right,
 *  the same class the invoice actions already use. */
describe("calendar nav edge tooltips (#554, #572)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  function views() {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    return createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }
  test("week mode: next-week chevron right-aligns its tooltip", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    expect(html).toContain('class="ui-icon-btn tip-right" href="/calendar?week=2026-09-27"');
    expect(html).not.toContain('class="ui-icon-btn tip-right" href="/calendar?week=2026-09-13"');
  });
  test("carousel: chevrons step a full week in each direction", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    expect(html).toContain('href="/calendar?week=2026-09-13"');
    expect(html).toContain('href="/calendar?week=2026-09-27"');
    expect(html).toContain('hx-push-url="/calendar?week=2026-09-13"');
    expect(html).toContain('hx-push-url="/calendar?week=2026-09-27"');
  });
});

/** #572: the week carousel — three pre-rendered week strips (prev/current/next)
 *  in an overflow-hidden viewport; chevron pans translate the track ±100%.
 *  The chevrons carry a data-slide direction the client script intercepts;
 *  hrefs stay as the no-JS fallback. */
describe("calendar week carousel (#572)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  function views() {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    return createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }
  const stripCount = (html: string) => (html.match(/class="cal-strip"/g) || []).length;
  const laneCount = (html: string) => (html.match(/class="ui-viz-col/g) || []).length;

  test("weekInner renders three strips tagged with their Sundays", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    expect(stripCount(html)).toBe(3);
    expect(html).toContain('data-sun="2026-09-13"');
    expect(html).toContain('data-sun="2026-09-20"');
    expect(html).toContain('data-sun="2026-09-27"');
  });
  test("each strip renders seven day lanes", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    expect(laneCount(html)).toBe(21);
  });
  test("the track starts centered on the current week", async () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    expect(html).toContain("cal-track");
    // the resting position lives in the stylesheet (initCarousel also sets it)
    const css = await Bun.file("site/static/style.css").text();
    expect(css).toMatch(/\.cal-track\s*\{[^}]*transform:\s*translateX\(-100%\)/);
  });
  test("chevrons carry slide directions and keep htmx fallbacks", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    expect(html).toContain('data-slide="prev" data-tip="Previous week"');
    expect(html).toContain('data-slide="next" data-tip="Next week"');
    expect(html).toContain('hx-get="/partial/week?week=2026-09-13"');
    expect(html).toContain('hx-push-url="/calendar?week=2026-09-13"');
  });
  test("each strip carries its week's pane in a template", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    expect((html.match(/class="cal-pane-tpl"/g) || []).length).toBe(3);
  });
  test("the supporting pane sits outside the moving track", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    const asideAt = html.indexOf('class="cal-supporting"');
    const trackAt = html.indexOf('class="cal-track"');
    expect(asideAt).toBeGreaterThan(-1);
    expect(trackAt).toBeGreaterThan(-1);
    expect(asideAt).toBeLessThan(trackAt);
  });
  test("weekStrip renders one week's inner HTML", () => {
    const html = views().weekStrip("2026-09-20", "America/Chicago");
    expect(laneCount(html)).toBe(7);
    expect(html).toContain('data-date="2026-09-20"');
    expect(html).toContain('data-date="2026-09-26"');
    expect(html).not.toContain('class="cal-strip"');
    expect(html).toContain('class="cal-pane-tpl"');
  });
});

/** #1501: the ?week= params were shape-checked only, so an impossible date
 *  (2026-02-30, month 13) rolled over in the Date math and silently rendered
 *  a different week. A week that is not a real calendar day falls back to
 *  the current week, like a missing/garbled one always did. */
describe("calendar week param must be a real date (#1501)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  function views() {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    return createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }
  test("weekInner with an impossible week renders the current week", () => {
    setSystemTime(new Date("2026-09-23T17:00:00.000Z"));
    try {
      const html = views().weekInner("2026-02-30", "America/Chicago");
      expect(html).toContain('data-sun="2026-09-20"');
      expect(html).not.toContain('data-sun="2026-03-01"');
      expect(html).not.toContain('data-sun="2026-03-08"');
    } finally { setSystemTime(); }
  });
  test("weekStrip with a month-13 week renders the current week", () => {
    setSystemTime(new Date("2026-09-23T17:00:00.000Z"));
    try {
      const html = views().weekStrip("2026-13-01", "America/Chicago");
      expect(html).toContain('data-date="2026-09-20"');
      expect(html).toContain('data-date="2026-09-26"');
    } finally { setSystemTime(); }
  });
  test("weekGrid drops an impossible week from the partial URL, keeps a real one", () => {
    expect(views().weekGrid("2026-02-30")).toContain('hx-get="/partial/week"');
    expect(views().weekGrid("2026-02-30")).not.toContain("2026-02-30");
    expect(views().weekGrid("2026-09-20")).toContain('hx-get="/partial/week?week=2026-09-20"');
  });
});

/** #1505: a valid ?week= that is not a Sunday was treated as the week
 *  start, rendering a Wed–Tue week. It snaps to the Sunday of its
 *  containing week, like ?day= already does; Sundays are unchanged. */
describe("calendar week param snaps to Sunday (#1505)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  function views() {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    return createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }
  test("weekInner with a Wednesday week renders the Sunday-start week", () => {
    const html = views().weekInner("2026-09-23", "America/Chicago");
    expect(html).toContain('data-sun="2026-09-20"');
    expect(html).not.toContain('data-sun="2026-09-23"');
  });
  test("weekStrip with a Saturday week renders the Sunday-start week", () => {
    const html = views().weekStrip("2026-09-26", "America/Chicago");
    expect(html).toContain('data-date="2026-09-20"');
    expect(html).toContain('data-date="2026-09-26"');
  });
  test("weekGrid snaps a mid-week date to Sunday in the partial URL", () => {
    expect(views().weekGrid("2026-09-23")).toContain('hx-get="/partial/week?week=2026-09-20"');
    expect(views().weekGrid("2026-09-20")).toContain('hx-get="/partial/week?week=2026-09-20"');
  });
});

/** #500: finish the data-tip sweep — the calendar entry card's invoiced-mark
 *  info was the last native title= tooltip on the grid. On the ui visualizer
 *  the mark rides the block itself: the is-invoiced class plus the invoice
 *  number in data-locked (sent/paid time is locked), never a native title. */
describe("calendar entry invoiced-mark tooltip (#500)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  const plain = {
    id: 20, description: "plain entry", project_id: null, project_name: null,
    client_name: null, client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
  };
  const invoiced = {
    id: 21, description: "billed work", project_id: null, project_name: null,
    client_name: null, client_color: null, invoice_id: 5,
    invoice_number: "INV-0042", invoice_status: "sent",
    start_time: "2026-09-21T17:00:00.000Z", end_time: "2026-09-21T18:00:00.000Z",
  };
  function weekInnerHtml(entries: unknown[]) {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => entries }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    return views.weekInner("2026-09-20", "America/Chicago");
  }
  function cardTag(html: string, id: number): string {
    const tags = html.match(/<div class="ui-viz-block[^>]*>/g) || [];
    const tag = tags.find((t) => t.includes(`data-id="${id}"`));
    if (!tag) throw new Error(`no ui-viz-block with data-id=${id}`);
    return tag;
  }
  test("invoiced entry block is marked and carries its invoice number, no native title", () => {
    const html = weekInnerHtml([plain, invoiced]);
    const tag = cardTag(html, 21);
    expect(tag).toContain("is-invoiced");
    expect(tag).toContain('data-locked="INV-0042"');
    expect(tag).not.toContain("title=");
  });
  test("plain entries get no mark at all", () => {
    const html = weekInnerHtml([plain, invoiced]);
    const tag = cardTag(html, 20);
    expect(tag).not.toContain("is-invoiced");
    expect(tag).not.toContain("data-tip=");
    expect(tag).not.toContain("data-locked");
    expect(tag).not.toContain("title=");
  });
  test("resize handles carry no native title", () => {
    // both stubs are 1h, not running, not locked → resizable handles render
    const html = weekInnerHtml([plain, invoiced]);
    expect(html).toContain('data-resize="start"');
    expect(html).toContain('data-resize="end"');
    expect(html).not.toContain("title=");
  });
});

/** #572: week-only calendar — the three-day strip is gone; every strip is a
 *  full week, and narrow strips get a seven-section agenda instead of hour
 *  lanes. */
describe("calendar week-only carousel (#572)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });

  const monEntry = {
    id: 31, description: "monday work", project_id: 5, project_name: "P",
    client_name: "Acme", client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-21T14:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
  };
  const tueEntry = {
    id: 32, description: "tuesday work", project_id: 5, project_name: "P",
    client_name: "Acme", client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-22T14:00:00.000Z", end_time: "2026-09-22T15:00:00.000Z",
  };

  function viewsFor(entries: unknown[], qRangeEntries: unknown[] = []) {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => entries }),
    } as unknown as Database;
    const qr = {
      get: (..._a: unknown[]) => ({ n: 1 }),
      all: (..._a: unknown[]) => qRangeEntries,
    };
    return createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: qr,
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }

  const laneCount = (html: string) => (html.match(/class="ui-viz-col/g) || []).length;
  const agSectionCount = (html: string) => (html.match(/class="ui-agenda-day"/g) || []).length;

  test("weekInner renders three full weeks: 21 lanes and 21 agenda sections", () => {
    const html = viewsFor([monEntry, tueEntry]).weekInner("2026-09-20", "America/Chicago");
    expect(laneCount(html)).toBe(21);
    expect(agSectionCount(html)).toBe(21);
  });

  test("strips cover the previous, current, and next week", () => {
    const html = viewsFor([]).weekInner("2026-09-20", "America/Chicago");
    expect(html).toContain('data-sun="2026-09-13"');
    expect(html).toContain('data-sun="2026-09-20"');
    expect(html).toContain('data-sun="2026-09-27"');
  });

  test("agenda rows carry the entry's data attributes", () => {
    const html = viewsFor([monEntry]).weekInner("2026-09-20", "America/Chicago");
    expect(html).toContain('data-id="31"');
    expect(html).toContain('data-desc="monday work"');
    expect(html).toContain('data-date="2026-09-21"');
    expect(html).toContain('data-start="09:00"');
  });

  test("every agenda day gets an add button", () => {
    const html = viewsFor([]).weekInner("2026-09-20", "America/Chicago");
    // 7 per strip x 3 strips
    expect((html.match(/data-ag-new="/g) || []).length).toBe(21);
    expect(html).toContain('aria-label="Log time Monday"');
  });

  /* #592: the live aside shows the viewed week's chip; the pre-rendered strip
     templates carry their own weeks' chips, so scope assertions to the aside. */
  const asideOf = (html: string) =>
    html.slice(html.indexOf('<aside class="cal-supporting"'), html.indexOf("</aside>"));

  test("the supporting pane stays week-scoped", () => {
    const html = viewsFor([monEntry, tueEntry]).weekInner("2026-09-20", "America/Chicago");
    // 2h monday + 1h tuesday = 3h week total, all billable (#817: no 00m)
    expect(html).toContain("3h");
    expect(html).toContain("Acme");
    // #592: 2026-09-20 is a past week, so the chip invoices "this period"
    const aside = asideOf(html);
    expect(aside).toContain("Zinvoice this period");
    expect(aside).not.toContain("Zinvoice this week");
  });

  test("nudge chip says \"Zinvoice this week\" on the current week (#592)", () => {
    /* "now" is inside the fixtures' week: a week only shows entries whose
       own wall day falls in it (#1081), so the current week must be theirs. */
    setSystemTime(new Date("2026-09-23T17:00:00.000Z"));
    try {
      const aside = asideOf(viewsFor([monEntry, tueEntry]).weekInner(undefined, "America/Chicago"));
      expect(aside).toContain("Zinvoice this week");
      expect(aside).not.toContain("Zinvoice this period");
    } finally { setSystemTime(); }
  });

  test("nudge chip omits the amount when no billable time is invoiced yet (#1035)", () => {
    const aside = asideOf(viewsFor([monEntry, tueEntry]).weekInner("2026-09-20", "America/Chicago"));
    expect(aside).toContain("nudge-chip");
    expect(aside).not.toContain("not yet Zinvoiced");
  });

  test("nudge chip shows the amount once part of the week is invoiced (#1035)", () => {
    const invoicedMon = { ...monEntry, invoice_id: 7, invoice_number: "INV-0001", invoice_status: "sent" };
    const aside = asideOf(viewsFor([invoicedMon, tueEntry]).weekInner("2026-09-20", "America/Chicago"));
    expect(aside).toContain("1h not yet Zinvoiced");
  });

  test("slim chip rides inline in the summary, beside the total (#1041)", () => {
    const aside = asideOf(viewsFor([monEntry, tueEntry]).weekInner("2026-09-20", "America/Chicago"));
    expect(aside).toContain("nudge-chip nudge-chip--solo");
    expect(aside).toMatch(/cal-summary">[\s\S]*?nudge-chip--solo[\s\S]*?<\/a>\s*<\/div>/);
  });

  test("amount chip keeps its full-width row: no solo placement (#1041)", () => {
    const invoicedMon = { ...monEntry, invoice_id: 7, invoice_number: "INV-0001", invoice_status: "sent" };
    const aside = asideOf(viewsFor([invoicedMon, tueEntry]).weekInner("2026-09-20", "America/Chicago"));
    expect(aside).toContain("nudge-chip");
    expect(aside).not.toContain("nudge-chip--solo");
  });

  test("weekGrid loads the week skeleton with no day param", () => {
    const html = viewsFor([]).weekGrid("2026-09-20");
    expect(html).toContain('hx-get="/partial/week?week=2026-09-20"');
    expect(html).toContain("cal-carousel");
    expect(html).not.toContain("/partial/day");
  });

  test("weekStrip fills one recycled strip", () => {
    const html = viewsFor([monEntry]).weekStrip("2026-09-20", "America/Chicago");
    expect(html).toContain("monday work");
    expect(html).toContain('data-date="2026-09-20"');
    expect(laneCount(html)).toBe(7);
    expect(agSectionCount(html)).toBe(7);
  });

});

/** #524:/** #524: the supporting-pane summary's week-over-week delta slot — with no
 *  previous-week billable time, the "· —" placeholder reads like a
 *  half-loaded widget, so the delta (and its separator) is omitted. */
describe("week summary delta (#524)", () => {
  const entry = {
    id: 21, description: "work", project_id: 3, project_name: "p",
    client_name: "Acme", client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
  };

  function summaryHtml(prevRows: unknown[]) {
    const allRows = [entry, ...(prevRows as typeof entry[])];
    const db = {
      query: (_sql: string) => ({
        get: () => ({ n: 1 }),
        /* Window-aware: weekInner now takes the center week's previous-week
           rows from the previous strip's own fetch (#991), so the stub must
           answer each window with the rows inside it, like the real query. */
        all: (...a: unknown[]) => typeof a[0] === "string" && typeof a[1] === "string"
          ? allRows.filter((e) => e.start_time >= (a[0] as string) && e.start_time < (a[1] as string))
          : allRows,
      }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: { get: (..._a: unknown[]) => ({ n: 1 }), all: (..._a: unknown[]) => [] },
      qRange: { get: (..._a: unknown[]) => ({ n: 1 }), all: (..._a: unknown[]) => prevRows },
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    const html = views.weekInner("2026-09-20", "America/Chicago");
    const m = html.match(/<div class="cal-summary">[\s\S]*?cal-summary-sub">[\s\S]*?<\/div>/);
    if (!m) throw new Error("no cal-summary block");
    return m[0];
  }

  test("no previous-week data: billable figure stands alone, no dash", () => {
    const s = summaryHtml([]);
    expect(s).toContain("1h billable"); /* #817: whole hours drop the 00m */
    expect(s).not.toContain("·");
    expect(s).not.toContain("—");
  });

  test("previous-week data present: delta shows with separator", () => {
    const prev = [{ ...entry, start_time: "2026-09-14T15:00:00.000Z", end_time: "2026-09-14T16:00:00.000Z" }];
    const s = summaryHtml(prev);
    expect(s).toContain("vs prev week");
    expect(s).toContain("·");
  });

  /** #542: the delta's trend marker is an icon-system SVG, never a text
   *  glyph — and the direction survives for assistive tech via the span's
   *  accessible label (the svg itself is aria-hidden). */
  test("delta uses an icon, not an arrow glyph; direction in the label", () => {
    const prev = [{ ...entry, start_time: "2026-09-14T15:00:00.000Z", end_time: "2026-09-14T15:30:00.000Z" }];
    const s = summaryHtml(prev);
    expect(s).not.toContain("↑");
    expect(s).not.toContain("↓");
    expect(s).not.toContain("→");
    expect(s).toContain("<svg");
    expect(s).toContain('aria-label="100% up vs prev week"');
    expect(s).toContain("M22 7l-8.5 8.5-5-5L2 17"); /* trend_up path */
  });

  test("flat delta: trend_flat with an unchanged label", () => {
    const prev = [{ ...entry, start_time: "2026-09-14T15:00:00.000Z", end_time: "2026-09-14T16:00:00.000Z" }];
    const s = summaryHtml(prev);
    expect(s).toContain('aria-label="0% unchanged vs prev week"');
    expect(s).toContain("M4 12h16"); /* trend_flat path */
  });

  /** #590: the direction word must appear in the VISIBLE delta text (after
   *  the closing svg), not only in the aria-label — "100% vs prev week"
   *  alone reads ambiguous at a glance. */
  test("direction word is visible text, not label-only", () => {
    const up = summaryHtml([{ ...entry, start_time: "2026-09-14T15:00:00.000Z", end_time: "2026-09-14T15:30:00.000Z" }]);
    expect(up).toMatch(/<\/svg>\s*100% up vs prev week</);
    /* current week is the fixed 1h entry above; a 2h previous week gives
       a -50% delta, i.e. the down case. */
    const down = summaryHtml([{ ...entry, start_time: "2026-09-14T15:00:00.000Z", end_time: "2026-09-14T17:00:00.000Z" }]);
    expect(down).toMatch(/<\/svg>\s*50% down vs prev week</);
  });
});

/** #1219 item 8: on the current week the delta compares against the
 *  previous week only up to the same moment, so an early-week partial total
 *  isn't measured against a full week. Future weeks show no delta. */
describe("week summary delta is pro-rated on the current week (#1219)", () => {
  const entry = {
    id: 21, description: "work", project_id: 3, project_name: "p",
    client_name: "Acme", client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
  };
  function summaryAt(now: string, prevRows: unknown[]) {
    setSystemTime(new Date(now));
    try {
      const allRows = [entry, ...(prevRows as typeof entry[])];
      const db = { query: (_sql: string) => ({
        get: () => ({ n: 1 }),
        /* Window-aware, as in the #524 summary stub (#991). */
        all: (...a: unknown[]) => typeof a[0] === "string" && typeof a[1] === "string"
          ? allRows.filter((e) => e.start_time >= (a[0] as string) && e.start_time < (a[1] as string))
          : allRows,
      }) } as unknown as Database;
      const views = createCalendarViews({
        db,
        qOne: { get: () => ({ n: 1 }), all: () => [] },
        qRange: { get: () => ({ n: 1 }), all: () => prevRows },
        entrySelect: "SELECT",
        layout: (_t: string, b: string) => b,
        projectOptionRows: () => [],
        weekTargetBar: () => "",
        calHourPx: 64,
      } as any);
      return views.weekInner("2026-09-20", "America/Chicago");
    } finally {
      setSystemTime();
    }
  }
  /* Tue 2026-09-22 12:00 Chicago → the cutoff is Tue 2026-09-15 17:00Z. */
  const NOW = "2026-09-22T17:00:00.000Z";
  const monPrev = { ...entry, start_time: "2026-09-14T15:00:00.000Z", end_time: "2026-09-14T16:00:00.000Z" };
  const thuPrev = { ...entry, start_time: "2026-09-17T15:00:00.000Z", end_time: "2026-09-17T17:00:00.000Z" };

  test("previous-week time after the same moment is ignored", () => {
    const html = summaryAt(NOW, [monPrev, thuPrev]);
    expect(html).toContain('aria-label="0% unchanged vs this time last week"');
    expect(html).not.toContain("% down vs this time last week");
  });

  test("an entry spanning the cutoff counts only up to it", () => {
    const spanning = { ...entry, start_time: "2026-09-15T16:30:00.000Z", end_time: "2026-09-15T19:00:00.000Z" };
    const html = summaryAt(NOW, [spanning]);
    /* 30m counted against this week's 1h → +100%. */
    expect(html).toContain('aria-label="100% up vs this time last week"');
  });

  test("past weeks keep full-week vs full-week wording", () => {
    const html = summaryAt("2026-10-05T17:00:00.000Z", [monPrev, thuPrev]);
    expect(html).toContain('aria-label="67% down vs prev week"');
  });

  test("future weeks show no delta", () => {
    const html = summaryAt("2026-09-10T17:00:00.000Z", [monPrev]);
    expect(html).not.toContain("cal-delta");
  });
});

/** #530: entry cards are tabindex="0" role="button" — Enter/Space must
 *  activate them (openEdit), not just land focus on them. */
describe("calendar entry keyboard activation (#530)", () => {
  test("keydown handler opens the dialog on Enter/Space over an entry card", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const handler = src.slice(
      src.indexOf("document.addEventListener('keydown'"),
      src.indexOf("function fail(msg)")
    );
    expect(handler).toContain("e.key==='Enter'");
    expect(handler).toContain("e.key===' '");
    expect(handler).toMatch(/closest\('\.ui-viz-block,\[data-entry-row\]'\)/);
    expect(handler).toContain("openEdit(card)");
    expect(handler).toContain("e.preventDefault()");
  });
});

/** #578: the entry dialog's description field gets the same 15-recent-
 *  descriptions datalist the timer start form has (#546) — zero visual
 *  surface until typed in, own id so it can't collide with the timer page. */
describe("calendar dialog description suggestions (#578)", () => {
  function dialogHtml(descRows: { description: string }[]) {
    const db = {
      query: (sql: string) => ({
        get: () => ({ n: 1 }),
        all: () => (sql.includes("GROUP BY description") ? descRows : []),
      }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: null,
      qRange: null,
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    return views.weekGrid("2026-09-27");
  }

  test("dialog wires a suggestion datalist, values HTML-escaped", () => {
    const s = dialogHtml([
      { description: "deep work" },
      { description: 'fix "quotes" & ampersands' },
    ]);
    expect(s).toContain('list="tk-desc-suggest-dialog"');
    expect(s).toContain('<datalist id="tk-desc-suggest-dialog">');
    expect(s).toContain('<option value="deep work">');
    expect(s).toContain('<option value="fix &quot;quotes&quot; &amp; ampersands">');
  });

  test("no datalist when nothing has been described yet", () => {
    const s = dialogHtml([]);
    expect(s).toContain('list="tk-desc-suggest-dialog"');
    expect(s).not.toContain("<datalist");
  });
});

/** #669: the entry dialog must live OUTSIDE #week. The carousel restructure
 *  nested it inside, so the initial /partial/week htmx swap (and every
 *  refreshWeek) destroyed the scrim while calScript's closures kept pointing
 *  at the detached node — slot clicks then silently did nothing. */
describe("calendar dialog placement (#669)", () => {
  function viewsFor() {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    return createCalendarViews({
      db,
      qOne: { get: (..._a: unknown[]) => ({ n: 1 }) },
      qRange: { get: (..._a: unknown[]) => ({ n: 1 }), all: (..._a: unknown[]) => [] },
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }

  /* Index of the </div> that closes #week (scanning only up to the inline
     <script>, whose JS string literals would confuse the tag walk). */
  function weekCloseIndex(html: string): number {
    const head = html.slice(0, html.indexOf("<script"));
    const re = /<\/?div\b[^>]*>/g;
    let depth = 0, weekDepth = -1, closed = -1, m: RegExpExecArray | null;
    while ((m = re.exec(head))) {
      if (m[0].startsWith("</")) {
        depth--;
        if (weekDepth >= 0 && depth === weekDepth && closed < 0) closed = m.index;
      } else {
        if (m[0].includes('id="week"')) weekDepth = depth;
        depth++;
      }
    }
    return closed;
  }

  test("cal-scrim and the calendar script sit after #week closes, not inside it", () => {
    const html = viewsFor().weekGrid("2026-09-27");
    const closed = weekCloseIndex(html);
    expect(closed).toBeGreaterThan(-1);
    expect(html.indexOf('id="cal-scrim"')).toBeGreaterThan(closed);
    expect(html.indexOf("<script>")).toBeGreaterThan(closed);
  });
});

/** The 30s placeNow tick grows the running block's height as the timer
 *  runs, in the visualizer's geometry (height -4, 22px floor), capped at
 *  the lane's midnight edge so a late-night timer can't stretch past it. */
describe("running entry growth tick (#704, #857)", () => {
  async function placeNowSrc() {
    const src = await Bun.file("site/views/calendar.ts").text();
    return src.slice(src.indexOf("function placeNow(){"), src.indexOf("/* Scroll one strip"));
  }

  test("placeNow grows running blocks on the tick", async () => {
    const s = await placeNowSrc();
    expect(s).toContain("querySelectorAll('.ui-viz-block.is-running')");
    expect(s).toMatch(/var trueH=\(\(nowMin-sm\)\/60\)\*HOUR-4;/);
    expect(s).toMatch(/style\.height=Math\.min\(Math\.max\(trueH,22\),Math\.max\(capH,trueH\)\)/);
  });

  test("placeNow caps the running block's growth at midnight", async () => {
    const s = await placeNowSrc();
    expect(s).toContain("((1440-sm)/60)*HOUR-2");
  });
});

/** #1546 follow-up: toLocalInput's Intl branch must convert BC-era years
 *  back to astronomical years (1 BC = year 0), like wall.ts #1544 — without
 *  era handling a year-0 entry renders as 0001 in the edit dialog. */
describe("toLocalInput year handling (#1546)", () => {
  async function loadToLocalInput() {
    const src = await Bun.file("site/views/calendar.ts").text();
    const js = src.slice(src.indexOf("var p2=function"), src.indexOf("function suffix()"));
    return new Function(`${js}; return toLocalInput;`)() as (iso: string, zone?: string) => string;
  }

  test("year 0 and sub-1000 years survive the zone branch", async () => {
    const toLocalInput = await loadToLocalInput();
    expect(toLocalInput("0000-06-15T12:00:00.000Z", "UTC")).toBe("0000-06-15T12:00");
    expect(toLocalInput("0099-06-15T12:00:00.000Z", "UTC")).toBe("0099-06-15T12:00");
    expect(toLocalInput("2026-06-15T12:00:00.000Z", "UTC")).toBe("2026-06-15T12:00");
  });

  test("the no-zone fallback pads the year too", async () => {
    const toLocalInput = await loadToLocalInput();
    const d = new Date(2000, 5, 15, 12, 0);
    d.setFullYear(99);
    expect(toLocalInput(d.toISOString())).toBe("0099-06-15T12:00");
  });
});

/** #709: the edit-entry page's Description/Project/Start/End fields had
 *  visible floating labels with no for/id wiring and no other accessible
 *  name — screen readers announced nothing and clicking the label did not
 *  focus the field. The calendar dialog already wires for/id; the edit page
 *  must match. */
describe("edit-entry floating labels (#709)", () => {
  function editPageHtml() {
    const entry = {
      id: 7, description: "wired labels", project_id: null,
      start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
      invoice_id: null, invoice_number: null, invoice_status: null,
    };
    const db = { query: (_sql: string) => ({ get: () => null, all: () => [] }) } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: { get: () => entry },
      qRange: { get: () => ({ n: 1 }), all: () => [] },
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    return views.editPage(7) as string;
  }

  test("save button is verb + noun (#1217)", () => {
    expect(editPageHtml()).toContain(">Save entry</button>");
  });

  test("each field's label is wired to its input via matching id/for", () => {
    const html = editPageHtml();
    for (const id of ["ee-desc", "ee-project", "ee-start", "ee-end"]) {
      expect(html).toContain(`id="${id}"`);
      expect(html).toContain(`<label class="ui-field-label" for="${id}">`);
    }
  });
});

/** #903: the timer-page edit dialog fragment — same fields as the full edit
 *  page, but as a dialog head + htmx form for #entry-dialog-body. */
describe("entry edit dialog fragment (#903)", () => {
  function dialogViews() {
    const entry = {
      id: 7, description: "dialog entry", project_id: null,
      start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
      invoice_id: null, invoice_number: null, invoice_status: null,
    };
    const db = { query: (_sql: string) => ({ get: () => null, all: () => [] }) } as unknown as Database;
    return createCalendarViews({
      db,
      qOne: { get: () => entry },
      qRange: { get: () => ({ n: 1 }), all: () => [] },
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }

  test("dialog save button is verb + noun (#1217)", () => {
    const html = dialogViews().editEntryDialog(7) as string;
    expect(html).toContain(">Save entry</button>");
  });

  test("fragment carries the dialog head and an htmx form", () => {
    const html = dialogViews().editEntryDialog(7) as string;
    expect(html).toContain('id="entry-dialog-title"');
    expect(html).toContain('hx-post="/entries/7"');
    expect(html).toContain('hx-swap="none"');
    expect(html).toContain('id="edit-entry-form"');
    expect(html).toContain("data-close-entry");
    expect(html).not.toContain("<!DOCTYPE html>");
  });

  test("fragment keeps the #709 label wiring", () => {
    const html = dialogViews().editEntryDialog(7) as string;
    for (const id of ["ee-desc", "ee-project", "ee-start", "ee-end"]) {
      expect(html).toContain(`id="${id}"`);
      expect(html).toContain(`<label class="ui-field-label" for="${id}">`);
    }
  });

  test("unknown entry is null", () => {
    const db = { query: (_sql: string) => ({ get: () => null, all: () => [] }) } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: { get: () => null },
      qRange: { get: () => ({ n: 1 }), all: () => [] },
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    expect(views.editEntryDialog(999)).toBeNull();
  });
});

/** #766: the "This week" pane hint named the per-day + buttons, which only
 *  render inside the narrow agenda view (display:none above 639px of strip
 *  width) — at desktop widths the hint pointed at a control that was not
 *  there. The hint is now one sentence that is true at every width.
 */
describe("calendar pane hint (#766)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  function views() {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }),
    } as unknown as Database;
    return createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
  }
  test("names no viewport-specific control", () => {
    const html = views().weekInner("2026-09-20", "America/Chicago");
    const hint = html.match(/<p class="muted tiny cal-hint">.*?<\/p>/);
    expect(hint).not.toBeNull();
    /* #781: both variants render unconditionally — the server still branches
       on nothing viewport-specific; the client picks by strip width. */
    expect(hint![0]).toBe(
      '<p class="muted tiny cal-hint"><span class="cal-hint-grid">Drag across the calendar to log time. Click an entry to edit it.</span><span class="cal-hint-agenda">Tap + to log time, tap an entry to edit.</span></p>'
    );
  });
});

/** #946: on mobile, starting a scroll with the finger on a time entry opened
 *  the entry editor instead of scrolling — the pointerdown handler called
 *  openEdit immediately. The fix defers openEdit to pointerup behind a
 *  movement threshold, so a real scroll cancels the pending tap. */
describe("calendar entry tap-vs-scroll (#946)", () => {
  function downHandler(src: string) {
    return src.slice(
      src.indexOf("function startTap("),
      src.indexOf("/* #213: the server's clock")
    );
  }
  test("pointerdown no longer opens the editor immediately", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    expect(downHandler(src)).not.toContain("if(entryEl){ openEdit(entryEl); return; }");
  });
  test("editor opens on pointerup only when the pointer barely moved", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const h = downHandler(src);
    expect(h).toContain("addEventListener('pointerup',tapUp)");
    expect(h).toContain("tapCancel(); openEdit(tapEl);");
    // drift past a small threshold cancels the pending tap
    expect(h).toMatch(/Math\.abs\(ev\.clientX-tapX\)>10/);
    expect(h).toMatch(/Math\.abs\(ev\.clientY-tapY\)>10/);
  });
  test("browser scroll takeover cancels the pending tap", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const h = downHandler(src);
    expect(h).toContain("addEventListener('pointercancel',tapCancel)");
  });
});

describe("mobile week-summary compaction (#945)", () => {
  test("narrow viewports get a compacted summary so the day list has room", async () => {
    const css = await Bun.file("site/static/style.css").text();
    const block = css.match(/@media\s*\(max-width:\s*839px\)\s*\{[^}]*\.cal-supporting[^}]*\}/);
    expect(block).not.toBeNull();
    expect(css).toMatch(/@media\s*\(max-width:\s*839px\)[\s\S]*?\.cal-supporting\s*\{[^}]*gap:\s*6px/);
    /* Hint stays visible but compact — never display:none. The assertion is
       scoped to the 839px block itself: a lazy [\s\S]*? match across the
       whole sheet also matches the 840–1279px block's identical declaration
       and passes vacuously. */
    const compactBlock = css
      .split("@media")
      .find((b) => b.startsWith(" (max-width: 839px)") && b.includes(".cal-hint"));
    expect(compactBlock).toBeDefined();
    expect(compactBlock!).toMatch(/\.cal-supporting\s+\.cal-hint\s*\{[^}]*font-size:\s*0\.6875rem/);
    expect(css).not.toMatch(/\.cal-supporting\s+\.cal-hint\s*\{[^}]*display:\s*none/);
    /* CTA, progress, and clients legend are tightened. */
    expect(css).toMatch(/@media\s*\(max-width:\s*839px\)[\s\S]*?\.cal-supporting\s+\.nudge-chip\s*\{[^}]*padding:\s*4px 10px/);
    expect(css).toMatch(/@media\s*\(max-width:\s*839px\)[\s\S]*?\.cal-supporting\s+\.week-clients\s*\{[^}]*gap:\s*4px 12px/);
  });
  /* The hint lives with the calendar pane sections (site/views/calendar-pane.ts). */
  test("agenda hint text is the short mobile version", async () => {
    const src = await Bun.file("site/views/calendar-pane.ts").text();
    expect(src).toContain("Tap + to log time, tap an entry to edit.");
  });
});

describe("calendar summary pane breakpoint (#1077)", () => {
  test("summary trails beside the grid only from 1280px up", async () => {
    const css = await Bun.file("site/static/style.css").text();
    /* Side-by-side starts at 1280px: beside the 412px pane the strip
       crosses its 639px grid floor around 1231px, and 1280 is the chosen
       breakpoint above that crossing. */
    expect(css).toMatch(/@media\s*\(min-width:\s*1280px\)\s*\{[^}]*\.cal-pane-layout\s*\{[^}]*grid-template-areas:\s*"grid summary"/);
    /* No 840px block may carry the calendar pane (scoped to
       .cal-pane-layout only). */
    expect(css).not.toMatch(/@media\s*\(min-width:\s*840px\)\s*\{[^}]*\.cal-pane-layout/);
    /* The stacked default (summary above grid) remains the base layout. */
    expect(css).toMatch(/\.cal-pane-layout\s*\{[^}]*grid-template-areas:\s*"summary" "grid"/);
  });
});

/** #1121: both calendar project pickers render through selectField,
 *  fed by projectOptionRows — the quick-create dialog's cal-project and
 *  the edit form's ee-project (selected + locked-disabled states). */
describe("calendar project pickers (#1121)", () => {
  const rows = [{ id: 5, name: "Website", client: "Acme" }, { id: 6, name: "Admin", client: null }];
  function viewsFor(entry: any) {
    const stub = () => ({ get: () => entry, all: () => [], run: () => {} });
    const db = { query: () => stub() } as unknown as Database;
    return createCalendarViews({
      db, qOne: stub() as unknown as Statement, qRange: stub() as unknown as Statement,
      entrySelect: "SELECT", layout: (_t: string, b: string) => b,
      projectOptionRows: () => rows, weekTargetBar: () => "", calHourPx: 64,
    } as any);
  }
  const baseEntry = {
    id: 11, description: "Work", project_id: 5, project_name: "Website",
    client_name: "Acme", client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null,
    start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
  };

  test("quick-create dialog picker is a selectField with row labels", () => {
    const html = viewsFor(baseEntry).calendarPage();
    expect(html).toContain('<select class="ui-input ui-select" id="cal-project"><option value="">No project</option><option value="5">Website (Acme)</option><option value="6">Admin</option></select>');
  });

  test("edit picker carries the entry's project as selected", () => {
    const html = viewsFor(baseEntry).editEntryDialog(11)!;
    expect(html).toContain('<select class="ui-input ui-select" id="ee-project" name="project_id">');
    expect(html).toContain('<option value="5" selected>Website (Acme)</option>');
  });

  test("edit picker is disabled for invoiced (locked) entries", () => {
    const html = viewsFor({ ...baseEntry, invoice_id: 42, invoice_status: "sent" }).editEntryDialog(11)!;
    expect(html).toContain('<select class="ui-input ui-select" id="ee-project" name="project_id" disabled>');
  });
});

/** #1132: entries use the ui tint treatment (the viz-block pattern). Dead
 *  CSS (the old night-sky decoration) is caught by css-coverage.test.ts. */
describe("calendar legacy decoration removal (#1132)", () => {
  test("entry blocks are the ui-viz tint treatment", async () => {
    const css = await Bun.file("site/static/style.css").text();
    const block = css.match(/\.ui-viz-block \{[^}]*\}/);
    expect(block).not.toBeNull();
    expect(block![0]).toContain("background: color-mix(in srgb, var(--entry, var(--color-text-tertiary)) 16%, transparent)");
    expect(block![0]).toContain("border: 1px solid color-mix(in srgb, var(--entry, var(--color-text-tertiary)) 45%, transparent)");
    expect(block![0]).toContain("box-sizing: border-box");
    expect(block![0]).toContain("border-radius: var(--radius-sm)");
  });

});

/** The suite mock's legend row under the week grid: billable and invoiced
 *  swatches plus a CSV download scoped to the visible week. */
describe("calendar legend (#1202 parity)", () => {
  test("each week strip carries the legend and a week-scoped CSV export", () => {
    const db = { query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }) } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: { get: () => ({ n: 1 }), all: () => [] } as unknown as Statement,
      qRange: { get: () => ({ n: 1 }), all: () => [] } as unknown as Statement,
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    const html = views.weekInner("2026-11-01", "America/Chicago");
    expect(html).toContain('class="cal-legend"');
    expect(html).toContain("Invoiced");
    expect(html).toContain("Running");
    /* #1216: blocks are client-colored, so the legend names only the states
       that override client color, in the tones they render. */
    const legend = html.match(/<div class="cal-legend">([\s\S]*?)<\/div>/)?.[1] ?? "";
    expect(legend).not.toContain("ui-tag-primary");
    expect(legend).not.toContain("Billable");
    expect(legend).toContain('<span class="ui-tag ui-tag-neutral">Invoiced</span>');
    expect(legend).toContain('<span class="ui-tag ui-tag-success"><span class="ui-tag-dot"></span>Running</span>');
    expect(html).toContain("/export/entries.csv?from=2026-10-25&amp;to=2026-11-01");
  });

  test("grid day headers shorten to weekday + day number so they never collide", () => {
    const db = { query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [] }) } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: { get: () => ({ n: 1 }), all: () => [] } as unknown as Statement,
      qRange: { get: () => ({ n: 1 }), all: () => [] } as unknown as Statement,
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    const html = views.weekInner("2026-11-01", "America/Chicago");
    const head = html.match(/<span class="ui-viz-day-name">([^<]+)<\/span>/)?.[1];
    expect(head).toMatch(/^[SMTWF] \d+$/);
    expect(html).toContain('class="ui-tooltip');
    expect(html).toContain('role="tooltip"');
    expect(html).toMatch(/Sunday (Oct|Nov) \d+ \u00b7 \d+h? ?\d*m? tracked/);
    expect(html).not.toContain('<span class="ui-viz-day-name">Sun Nov');
  });
});

describe("calendar grid day totals (#1287)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });

  function weekInnerHtml(entries: unknown[]) {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => entries }),
    } as unknown as Database;
    const views = createCalendarViews({
      db,
      qOne: stubQuery(),
      qRange: stubQuery(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    return views.weekInner("2026-09-20", "America/Chicago");
  }

  test("empty days render no header total; the tooltip still says 0h tracked", () => {
    const html = weekInnerHtml([]);
    const totals = [...html.matchAll(/<span class="ui-viz-day-total" data-day-total>([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(totals.length).toBeGreaterThan(0);
    expect(totals.every((t) => t === "")).toBe(true);
    expect(html).toContain("0h tracked");
  });

  test("a day with time shows its total; the other days stay blank", () => {
    const entry = {
      id: 21, description: "work", project_id: null, project_name: null,
      client_name: null, client_color: null, invoice_id: null,
      invoice_number: null, invoice_status: null,
      start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
    };
    const html = weekInnerHtml([entry]);
    const totals = [...html.matchAll(/<span class="ui-viz-day-total" data-day-total>([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(totals.length).toBeGreaterThan(0);
    expect(totals.filter((t) => t !== "")).toEqual(["1h"]);
    expect(totals[8]).toBe("1h");
    expect(html).toContain("1h tracked");
  });

  test("a sub-minute day still shows its total in header and tooltip", () => {
    const entry = {
      id: 22, description: "blip", project_id: null, project_name: null,
      client_name: null, client_color: null, invoice_id: null,
      invoice_number: null, invoice_status: null,
      start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T15:00:30.000Z",
    };
    const html = weekInnerHtml([entry]);
    const totals = [...html.matchAll(/<span class="ui-viz-day-total" data-day-total>([^<]*)<\/span>/g)].map((m) => m[1]);
    expect(totals.filter((t) => t !== "")).toEqual(["30s"]);
    expect(html).toContain("30s tracked");
  });
});

/** The stacked breakpoint (840–1279) has the full content width but no
 *  side rail. Keep the summary to one compact band: total and billable
 *  inline, the zinvoice action beside the arrows, no tall empty block. */
describe("intermediate week summary (#1202 parity)", () => {
  test("840–1279 compacts the summary and moves the zinvoice action to the nav", async () => {
    const css = await Bun.file("site/static/style.css").text();
    expect(css).toContain("@media (min-width: 840px) and (max-width: 1279px)");
    expect(css).toContain(".week-nav-actions .nudge-nav { display: none; }");
    expect(css).toContain(".week-nav-actions .nudge-nav { display: inline-flex;");
    expect(css).toContain(".cal-supporting .cal-summary { display: flex;");
    expect(css).toContain(".cal-supporting .cal-summary .nudge-chip { display: none; }");
    expect(css).toContain(".cal-supporting { gap: 6px;");
  });
});

describe("calendar client color (#1212)", () => {
  const stubQuery = () => ({
    get: (..._a: unknown[]) => ({ n: 1 }),
    all: (..._a: unknown[]) => [],
  });
  test("grid block and agenda row carry the client's color; no-client stays neutral", () => {
    const colored = {
      id: 21, description: "brand work", project_id: 3, project_name: "Brand",
      client_name: "Brightline Co", client_color: "#60a5fa", invoice_id: null,
      invoice_number: null, invoice_status: null,
      start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
    };
    const plain = { ...colored, id: 22, client_name: null, client_color: null, project_id: null, project_name: null };
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [colored, plain] }),
    } as unknown as Database;
    const views = createCalendarViews({
      db, qOne: stubQuery(), qRange: stubQuery(), entrySelect: "SELECT",
      layout: (_t: string, b: string) => b, projectOptionRows: () => [],
      weekTargetBar: () => "", calHourPx: 64,
    } as any);
    const html = views.weekInner("2026-09-20", "America/Chicago");
    const tags = html.match(/<div class="ui-viz-block[^>]*>/g) || [];
    expect(tags.find((t) => t.includes('data-id="21"'))!).toContain("--entry:#60a5fa");
    expect(tags.find((t) => t.includes('data-id="22"'))!).toContain("--entry:var(--color-text-tertiary)");
    expect(html).toContain('class="ui-row-dot" style="background:#60a5fa"');
  });

  test("legacy gold maps to the primary var; a malicious stored color renders neutral with no injection", () => {
    const gold = {
      id: 23, description: "gold work", project_id: 3, project_name: "Brand",
      client_name: "Old Co", client_color: "#f2c14e", invoice_id: null,
      invoice_number: null, invoice_status: null,
      start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T16:00:00.000Z",
    };
    const evil = { ...gold, id: 24, client_color: "#60a5fa;position:fixed;inset:0" };
    const db = {
      query: (_sql: string) => ({ get: () => ({ n: 1 }), all: () => [gold, evil] }),
    } as unknown as Database;
    const views = createCalendarViews({
      db, qOne: stubQuery(), qRange: stubQuery(), entrySelect: "SELECT",
      layout: (_t: string, b: string) => b, projectOptionRows: () => [],
      weekTargetBar: () => "", calHourPx: 64,
    } as any);
    const html = views.weekInner("2026-09-20", "America/Chicago");
    const tags = html.match(/<div class="ui-viz-block[^>]*>/g) || [];
    expect(tags.find((t) => t.includes('data-id="23"'))!).toContain("--entry:var(--color-primary)");
    expect(tags.find((t) => t.includes('data-id="24"'))!).toContain("--entry:var(--color-text-tertiary)");
    expect(html).not.toContain("position:fixed");
  });
});

/** #1219 (item 1): past/future weeks opened at midnight — hours of empty
 *  grid above the first entry. The strip script now opens on the week's
 *  earliest entry (30 min headroom), 8 AM for an empty week, and keeps
 *  now-line centring only while now is inside the entry range. */
describe("calendar initial scroll (#1219)", () => {
  test("initStripScroll no longer parks lineless strips at midnight", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const init = src.slice(src.indexOf("function initStripScroll"), src.indexOf("function centerVisible"));
    expect(init).not.toContain("scrollTop=0");
    expect(init).toContain("stripOpenMin(range)");
    expect(init).toContain("stripEntryRange(strip)");
  });

  test("open target: earliest entry minus 30 min, 8 AM when the week is empty", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    expect(src).toContain("function stripOpenMin(range){ return range?Math.max(0,range.first-30):480; }");
    expect(src).toContain("function stripEntryRange(strip){");
    expect(src).toContain("getAttribute('data-start')");
    expect(src).toContain("getAttribute('data-end')");
  });

  test("now-line centring is gated on now inside the entry range, in both scroll paths", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    expect(src).toContain("function nowOutsideRange(line,range){");
    const cvStart = src.indexOf("function centerVisible");
    const cv = src.slice(cvStart, src.indexOf("placeNow();", cvStart));
    expect(cv).toContain("nowOutsideRange(line,range)");
    expect(cv).toContain("stripOpenMin(range)");
  });
});

/** #1219 follow-up: a running block's data-end is a render-time snapshot
 *  (start+15), so stripEntryRange must extend it to now — otherwise the
 *  now-line gate treats a live timer as long finished and opens the week
 *  on the earliest entry with the running block off-screen. */
describe("calendar initial scroll — running entries (#1219)", () => {
  test("stripEntryRange extends running blocks to now", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const fn = src.slice(src.indexOf("function stripEntryRange"), src.indexOf("function stripOpenMin"));
    expect(fn).toContain("classList.contains('is-running')");
    expect(fn).toContain("nowMin>em");
  });
});

/** #1219: the live drag/resize paint and the dialog duration readout format
 *  durations with the inline fmtD, while the server renders the same figures
 *  with fmtDur. fmtD drifted: "1h 5m" / "1h 0m" / "0m" where a reload shows
 *  "1h 05m" / "1h" / blank — totals changed format after any drag, and an
 *  emptied day gained a "0m" the server never renders. */
describe("calendar live duration format (#1219)", () => {
  test("fmtD mirrors fmtDur: padded minutes, no 00m, blank at zero", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const start = src.indexOf("function fmtD");
    const fnSrc = src.slice(start, src.indexOf("function fmt12", start));
    const fmtD = new Function(`${fnSrc}; return fmtD;`)() as (mins: number) => string;
    expect(fmtD(0)).toBe("");
    expect(fmtD(5)).toBe("5m");
    expect(fmtD(30)).toBe("30m");
    expect(fmtD(60)).toBe("1h");
    expect(fmtD(65)).toBe("1h 05m");
    expect(fmtD(125)).toBe("2h 05m");
    expect(fmtD(600)).toBe("10h");
  });

  test("fmtD matches fmtDur across every whole minute in a day", async () => {
    const { fmtDur } = await import("../lib/format.ts");
    const src = await Bun.file("site/views/calendar.ts").text();
    const start = src.indexOf("function fmtD");
    const fnSrc = src.slice(start, src.indexOf("function fmt12", start));
    const fmtD = new Function(`${fnSrc}; return fmtD;`)() as (mins: number) => string;
    /* Zero is the one deliberate difference: fmtDur(0) is "0s", and the
       server call sites guard it to blank — fmtD mirrors the rendering. */
    for (let m = 1; m < 1440; m++) expect(fmtD(m)).toBe(fmtDur(m * 60));
  });
});

/** #1219: the pan flags the track while it slides (phones collapse the
 *  neighbour strips at rest) and clears it once the track is back at rest. */
describe("carousel pan marks the track while sliding (#1219)", () => {
  test("pan adds is-panning; settlePan removes it after the no-anim reset", async () => {
    const src = await Bun.file("site/views/calendar.ts").text();
    const pan = src.indexOf("function pan(dir){");
    expect(src.indexOf("trackEl.classList.add('is-panning');", pan)).toBeGreaterThan(pan);
    const settle = src.indexOf("function settlePan(dir){");
    const reset = src.indexOf("trackEl.classList.remove('no-anim');", settle);
    const clear = src.indexOf("trackEl.classList.remove('is-panning');", settle);
    expect(reset).toBeGreaterThan(settle);
    expect(clear).toBeGreaterThan(reset);
  });
});

/** #1348: one weekInner render must not compute the current week twice
 *  (pane + its own carousel strip) or re-run workspaceEmpty's COUNT
 *  queries in every pane. Three distinct weeks are rendered, so the
 *  entry query and the COUNT batch each run exactly three times total
 *  (once per week / once per render), and the output is unchanged. */
describe("weekInner shares week data and the empty check (#1348)", () => {
  test("current week computed once; workspaceEmpty counted once", () => {
    let entryQueries = 0;
    let countQueries = 0;
    const db = {
      query: (sql: string) => {
        if (sql.includes("COUNT(*)")) countQueries++;
        else if (sql.includes("WHERE e.start_time")) entryQueries++;
        return { get: () => ({ n: 1 }), all: () => [] };
      },
    } as unknown as Database;
    const stub = () => ({ get: () => null, all: () => [] });
    const views = createCalendarViews({
      db,
      qOne: stub(),
      qRange: stub(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    entryQueries = 0;
    countQueries = 0;
    const html = views.weekInner("2026-09-20", "America/Chicago");
    expect(entryQueries).toBe(3);
    expect(countQueries).toBe(3);
    expect(html.match(/cal-strip"/g)).toHaveLength(3);
    expect(html).toContain("cal-pane-layout");
  });
});

describe("weekInner first-run hint follows the shared empty check (#1348)", () => {
  function render(n: number) {
    const db = {
      query: (_sql: string) => ({ get: () => ({ n }), all: () => [] }),
    } as unknown as Database;
    const stub = () => ({ get: () => null, all: () => [] });
    const views = createCalendarViews({
      db,
      qOne: stub(),
      qRange: stub(),
      entrySelect: "SELECT",
      layout: (_t: string, b: string) => b,
      projectOptionRows: () => [],
      weekTargetBar: () => "",
      calHourPx: 64,
    } as any);
    return views.weekInner("2026-09-20", "America/Chicago");
  }

  test("empty workspace: hint in the live pane and all three strip templates", () => {
    expect(render(0).match(/cal-first-run/g)).toHaveLength(4);
  });

  test("non-empty workspace: no hint anywhere", () => {
    expect(render(1)).not.toContain("cal-first-run");
  });
});

/** #991: weekInner renders three strips; each strip's week-over-week delta
 *  needs the previous week's rows, which are the neighboring strip's own
 *  rows. Only the earliest strip has no neighbor to reuse, so one qRange
 *  lookback per weekInner render — not three. */
describe("weekInner prev-week lookbacks (#991)", () => {
  const base = {
    description: "work", project_id: 3, project_name: "p",
    client_name: "Acme", client_color: null, invoice_id: null,
    invoice_number: null, invoice_status: null, billable: 1, tz: null,
  };
  const prev = { ...base, id: 31, start_time: "2026-09-14T15:00:00.000Z", end_time: "2026-09-14T16:00:00.000Z" };
  const cur = { ...base, id: 32, start_time: "2026-09-21T15:00:00.000Z", end_time: "2026-09-21T17:00:00.000Z" };
  const nxt = { ...base, id: 33, start_time: "2026-09-28T15:00:00.000Z", end_time: "2026-09-28T15:30:00.000Z" };
  const rows = [prev, cur, nxt];
  const inWindow = (a: unknown[]) => rows.filter((e) => e.start_time >= (a[0] as string) && e.start_time < (a[1] as string));

  test("one qRange call for three strips; deltas computed from reused rows", () => {
    setSystemTime(new Date("2026-10-05T17:00:00.000Z"));
    try {
      let qRangeCalls = 0;
      const db = {
        query: (_sql: string) => ({ get: () => ({ n: 1 }), all: (...a: unknown[]) => inWindow(a) }),
      } as unknown as Database;
      const views = createCalendarViews({
        db,
        qOne: { get: () => ({ n: 1 }), all: () => [] },
        qRange: { get: () => ({ n: 1 }), all: (...a: unknown[]) => { qRangeCalls++; return inWindow(a).reverse(); } },
        entrySelect: "SELECT",
        layout: (_t: string, b: string) => b,
        projectOptionRows: () => [],
        weekTargetBar: () => "",
        calHourPx: 64,
      } as any);
      const html = views.weekInner("2026-09-20", "America/Chicago");
      expect(qRangeCalls).toBe(1);
      /* Center: 2h against the previous strip's 1h. Next strip (in its
         template pane): 30m against the center strip's 2h — a mis-wired
         reuse of the 1h rows would read 50% down instead of 75%. */
      expect(html).toContain('aria-label="100% up vs prev week"');
      expect(html).toContain('aria-label="75% down vs prev week"');
    } finally {
      setSystemTime();
    }
  });
});
