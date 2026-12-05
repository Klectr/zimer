/** #444: the tab-title ticker is site-wide, not card-scoped.
 *
 *  #440's ticker lived in the timer card's inline script, so full page loads
 *  (e.g. opening the Calendar) wiped its interval. The ticker now lives in
 *  shortcut.js, which loads on every app page:
 *   - layout() renders body[data-timer-start] from the running entry;
 *   - shortcut.js starts the ticker from it on load, and re-arms/stops it on
 *     /timer/start|stop swaps;
 *   - the timer card keeps its own elapsed display but never touches
 *     document.title, and still clears its display interval on re-renders so
 *     no zombie setInterval is left on a detached node.
 */
import { describe, expect, test } from "bun:test";
import type { Database, Statement } from "bun:sqlite";
import { Database as BunDatabase } from "bun:sqlite";
import { createTimerViews } from "./timer.ts";
import { createLayoutViews } from "./layout.ts";

const stubQuery = () => ({
  get: (..._a: unknown[]) => null,
  all: (..._a: unknown[]) => [],
  run: (..._a: unknown[]) => {},
});
const stubDb = { query: (_sql: string) => stubQuery() } as unknown as Database;

const baseDeps = {
  db: stubDb,
  qRange: { all: () => [] } as unknown as Statement,
  layout: (_t: string, b: string) => b,
  demoBanner: () => "",
  projectOptions: () => "",
  projectOptionRows: () => [],
  dayTargetSecs: () => 8 * 3600, /* #908: per-request getter */
};

const runningEntry = {
  id: 1, start_time: "2026-09-23T10:00:00.000Z", end_time: null,
  description: "deep work", project_name: null, client_name: null,
  client_color: null, invoice_id: null, invoice_status: null,
};

function partial(running: boolean) {
  const deps = {
    ...baseDeps,
    qRunning: { get: () => (running ? runningEntry : null) } as unknown as Statement,
  };
  return createTimerViews(deps as any).timerPartial();
}

function layoutHtml(running: boolean) {
  const views = createLayoutViews(
    { get: () => (running ? runningEntry : null) } as unknown as Statement
  );
  return views.layout("Timer", "<p>body</p>", "timer");
}

describe("timer card scripts (#444)", () => {
  test("running card never touches the tab title", () => {
    const html = partial(true);
    expect(html).not.toContain("document.title");
    expect(html).not.toContain("__tkBaseTitle");
  });

  test("running card still retires its own display interval on re-render", () => {
    const html = partial(true);
    expect(html).toContain("clearInterval(window.__tkTick)");
    // exactly one display interval is ever armed per render
    expect(html.match(/setInterval\(tick,1000\)/g)?.length).toBe(1);
  });

  test("stopped card retires the display interval but leaves the title alone", () => {
    const html = partial(false);
    expect(html).toContain("clearInterval(window.__tkTick)");
    expect(html).not.toContain("document.title");
    expect(html).not.toContain("__tkBaseTitle");
    expect(html).not.toContain("setInterval(tick");
  });
});

describe("layout timer attributes (#444)", () => {
  test("emits data-timer-start with the running entry's start instant", () => {
    const html = layoutHtml(true);
    expect(html).toContain('data-timer-running="1"');
    expect(html).toContain('data-timer-start="2026-09-23T10:00:00.000Z"');
  });

  test("no data-timer-start when nothing is tracking", () => {
    const html = layoutHtml(false);
    expect(html).toContain('data-timer-running="0"');
    expect(html).not.toContain("data-timer-start");
  });
});

describe("shortcut.js site-wide ticker (#444)", () => {
  test("starts from body[data-timer-start] on page load", async () => {
    const js = await Bun.file("site/static/shortcut.js").text();
    expect(js).toContain('document.body.dataset.timerRunning === "1"');
    expect(js).toContain("document.body.dataset.timerStart");
  });

  test("re-arms on /timer/start and stops + restores on /timer/stop", async () => {
    const js = await Bun.file("site/static/shortcut.js").text();
    expect(js).toContain('"/timer/start"');
    expect(js).toContain("armTicker()");
    expect(js).toContain('"/timer/stop"');
    expect(js).toContain("disarmTicker()");
    expect(js).toContain("document.title = baseTitle");
    expect(js).toContain('" · Zimer"');
  });

  test("the t shortcut drives the ticker directly (no htmx:afterRequest on raw fetch)", async () => {
    const js = await Bun.file("site/static/shortcut.js").text();
    const toggleBody = js.slice(js.indexOf("async function toggle()"), js.indexOf("document.addEventListener(\"keydown\""));
    expect(toggleBody).toContain("disarmTicker()");
    expect(toggleBody).toContain("armTicker()");
  });
});

describe("shortcut.js t toggle parity (#454)", () => {
  test("t toggle fires timer-updated like the button path", async () => {
    const js = await Bun.file("site/static/shortcut.js").text();
    const toggleBody = js.slice(js.indexOf("async function toggle()"), js.indexOf("document.addEventListener(\"keydown\""));
    // the button path fires this via the server's HX-Trigger header; the
    // raw-fetch shortcut must fire the same event so the today list refreshes
    expect(toggleBody).toContain('htmx.trigger(document.body, "timer-updated")');
  });
});

describe("running entry row delete guard (#462)", () => {
  const stoppedEntry = { ...runningEntry, end_time: "2026-09-23T11:30:00.000Z" };
  function row(entry: typeof runningEntry) {
    return createTimerViews({ ...baseDeps, qRunning: stubQuery() } as any).entryRow(entry as any);
  }
  test("running entry keeps Edit but hides Delete (the card owns it)", () => {
    const html = row(runningEntry);
    expect(html).toContain('data-edit-entry="1"');
    expect(html).not.toContain("hx-delete");
  });
  test("finished entry keeps both Edit and Delete", () => {
    const html = row(stoppedEntry);
    expect(html).toContain('data-edit-entry="1"');
    expect(html).toContain("hx-delete");
  });
  test("Edit opens the dialog instead of navigating (#903)", () => {
    const html = row(stoppedEntry);
    expect(html).toContain('<button type="button" class="ui-icon-btn" data-edit-entry="1"');
    expect(html).toContain('aria-label="Edit entry, deep work" data-tip="Edit"');
    expect(html).not.toContain("/entries/1/edit");
  });
});

describe("running entry row live duration (#469)", () => {
  const stoppedEntry = { ...runningEntry, end_time: "2026-09-23T11:30:00.000Z" };
  function row(entry: typeof runningEntry) {
    return createTimerViews({ ...baseDeps, qRunning: stubQuery() } as any).entryRow(entry as any);
  }
  test("running entry row carries data-live-duration for the card ticker", () => {
    expect(row(runningEntry)).toContain("data-live-duration");
  });
  test("finished entry row has no live duration hook", () => {
    expect(row(stoppedEntry)).not.toContain("data-live-duration");
  });
  test("card tick script updates the live row with a fmtDur mirror", () => {
    const html = partial(true);
    expect(html).toContain("querySelector('#today-list [data-live-duration]')");
    // mirror of site/lib/format.ts fmtDur: "1h" / "1h 02m" / "3m 24s" / "3m" / "45s"
    expect(html).toContain("return m>0?h+'h '+String(m).padStart(2,'0')+'m':h+'h'");
    expect(html).toContain("return m+'m'+(sec>0?' '+String(sec).padStart(2,'0')+'s':'')");
    expect(html).toContain("return sec+'s'");
  });
  test("stopped card renders no live ticker", () => {
    // the stopped card only retires the old interval — no row-ticking logic
    expect(partial(false)).not.toContain("data-live-duration");
  });
});

describe("repeat entry (#473)", () => {
  const finished = {
    id: 2, start_time: "2026-09-23T10:00:00.000Z", end_time: "2026-09-23T18:00:00.000Z",
    description: "deep work", project_id: 7, project_name: "Acme",
    client_name: null, client_color: null, invoice_id: null, invoice_status: null,
  };
  function row(entry: typeof finished, canRepeat: boolean) {
    return createTimerViews({ ...baseDeps, qRunning: stubQuery() } as any).entryRow(entry as any, 0, canRepeat);
  }
  test("finished unlocked entry offers repeat when nothing is running", () => {
    const html = row(finished, true);
    expect(html).toContain('hx-post="/timer/start"');
    expect(html).toContain('name="description" value="deep work"');
    expect(html).toContain('name="project_id" value="7"');
    expect(html).toContain('aria-label="Repeat entry, deep work"');
    expect(html).toContain('hx-target="#timer-card"');
  });
  test("repeat button names the entry it restarts (#1681)", () => {
    const a = row(finished, true);
    const b = row({ ...finished, description: "client call" }, true);
    expect(a).toContain('aria-label="Repeat entry, deep work"');
    expect(b).toContain('aria-label="Repeat entry, client call"');
  });
  test("repeat button keeps the plain name when the entry has no description (#1681)", () => {
    const html = row({ ...finished, description: "" }, true);
    expect(html).toContain('aria-label="Repeat entry"');
    expect(html).not.toContain('aria-label="Repeat entry,');
  });
  test("repeat button keeps the plain name for a whitespace-only description (#1681)", () => {
    const html = row({ ...finished, description: "   " }, true);
    expect(html).toContain('aria-label="Repeat entry"');
    expect(html).not.toContain('aria-label="Repeat entry,');
  });
  test("repeat label escapes a hostile description (#1681)", () => {
    const html = row({ ...finished, description: `Bob's "big" call` }, true);
    expect(html).toContain('aria-label="Repeat entry, Bob&#39;s &quot;big&quot; call"');
  });
  test("repeat values survive quotes and apostrophes in the description", () => {
    const tricky = { ...finished, description: `Bob's "big" call`, project_id: null };
    const html = row(tricky, true);
    expect(html).toContain('value="Bob&#39;s &quot;big&quot; call"');
    expect(html).toContain('name="project_id" value=""');
  });
  test("running row never offers repeat", () => {
    const html = row({ ...runningEntry, project_id: 7 } as any, true);
    expect(html).not.toContain('hx-post="/timer/start"');
  });
  test("no repeat while another timer is running", () => {
    const html = row(finished, false);
    expect(html).not.toContain('hx-post="/timer/start"');
    // edit + delete stay put
    expect(html).toContain('data-edit-entry="2"');
    expect(html).toContain("hx-delete");
  });
  test("locked (invoiced) entries offer no repeat", () => {
    const html = row({ ...finished, invoice_status: "sent" }, true);
    expect(html).not.toContain('hx-post="/timer/start"');
  });
});

describe("today list repeat wiring (#473)", () => {
  const finishedRow = {
    id: 2, start_time: "2026-09-23T10:00:00.000Z", end_time: "2026-09-23T11:30:00.000Z",
    description: "deep work", project_id: 7, project_name: null,
    client_name: null, client_color: null, invoice_id: null, invoice_status: null,
  };
  function today(running: boolean) {
    const deps = {
      ...baseDeps,
      qRunning: { get: () => (running ? runningEntry : null) } as unknown as Statement,
      qRange: { all: () => [finishedRow] } as unknown as Statement,
    };
    return createTimerViews(deps as any).todayPartial();
  }
  test("today list shows repeat on finished rows when idle", () => {
    expect(today(false)).toContain('hx-post="/timer/start"');
  });
  test("today list hides repeat while a timer is running", () => {
    expect(today(true)).not.toContain('hx-post="/timer/start"');
  });
});

describe("timer card stop button (#475)", () => {
  test("running card's stop button keeps the stop positioning class", () => {
    const html = partial(true);
    // .timer-top-row .stop positions the button top-right; without the
    // class it drops below the TRACKING label in normal flow.
    expect(html).toContain('class="ui-btn ui-btn-primary" hx-post="/timer/stop"');
  });
  test("idle card has no stop button", () => {
    expect(partial(false)).not.toContain("/timer/stop");
  });
});

describe("tracking label project name (#718)", () => {
  function partialWithProject(name: string | null) {
    const entry = { ...runningEntry, project_name: name };
    const deps = {
      ...baseDeps,
      qRunning: { get: () => entry } as unknown as Statement,
    };
    return createTimerViews(deps as any).timerPartial();
  }
  test("project name rides in the no-wrap context span, never bare text", () => {
    // the context span keeps the label from splitting the name mid-phrase
    // on narrow screens — style.css ellipsizes .ui-timer-context instead.
    expect(partialWithProject("Brand refresh")).toContain(
      '<span class="ui-timer-context">Brand refresh · deep work</span>');
  });
  test("no project leaves the context to the description alone", () => {
    expect(partialWithProject(null)).toContain(
      '<span class="ui-timer-context">deep work</span>');
  });
});

describe("running card description ellipsis (#761)", () => {
  test("description rides in the ellipsizing context span", () => {
    // .ui-timer-context is one no-wrap line with an ellipsis, so a long
    // description truncates cleanly instead of wrapping the panel.
    expect(partial(true)).toContain(
      '<span class="ui-timer-context">deep work</span>');
  });
  test("blank description still gets the context span", () => {
    const entry = { ...runningEntry, description: "" };
    const deps = {
      ...baseDeps,
      qRunning: { get: () => entry } as unknown as Statement,
    };
    expect(createTimerViews(deps as any).timerPartial()).toContain(
      '<span class="ui-timer-context">No description</span>');
  });
});

describe("timer card annotation hygiene (#477)", () => {
  // A /* ... */ note once sat inside the template literal and rendered as
  // visible text between the TRACKING label and the Stop button. Inline
  // <script> blocks legitimately contain JS comments, so strip them before
  // asserting the HTML carries no comment text.
  const noScripts = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, "");
  test("running card emits no JS-style comment text", () => {
    expect(noScripts(partial(true))).not.toContain("/*");
  });
  test("idle card emits no JS-style comment text", () => {
    expect(noScripts(partial(false))).not.toContain("/*");
  });
});

describe("entry row edit/delete names (#1683)", () => {
  const finished = {
    id: 2, start_time: "2026-09-23T10:00:00.000Z", end_time: "2026-09-23T11:30:00.000Z",
    description: "deep work", project_id: null, project_name: null,
    client_name: null, client_color: null, invoice_id: null, invoice_status: null,
  };
  function row(entry: typeof finished) {
    return createTimerViews({ ...baseDeps, qRunning: stubQuery() } as any).entryRow(entry as any);
  }
  test("edit and delete buttons name the entry they act on", () => {
    const html = row(finished);
    expect(html).toContain('aria-label="Edit entry, deep work"');
    expect(html).toContain('aria-label="Delete entry, deep work"');
  });
  test("each row's buttons name that row's entry", () => {
    const a = row(finished);
    const b = row({ ...finished, description: "client call" });
    expect(a).toContain('aria-label="Edit entry, deep work"');
    expect(b).toContain('aria-label="Edit entry, client call"');
    expect(a).toContain('aria-label="Delete entry, deep work"');
    expect(b).toContain('aria-label="Delete entry, client call"');
  });
  test("plain names when the entry has no description", () => {
    const html = row({ ...finished, description: "" });
    expect(html).toContain('aria-label="Edit entry" data-tip="Edit"');
    expect(html).toContain('aria-label="Delete entry" data-tip="Delete entry"');
    expect(html).not.toContain('aria-label="Edit entry,');
    expect(html).not.toContain('aria-label="Delete entry,');
  });
  test("plain names for a whitespace-only description", () => {
    const html = row({ ...finished, description: "   " });
    expect(html).toContain('aria-label="Edit entry" data-tip="Edit"');
    expect(html).toContain('aria-label="Delete entry" data-tip="Delete entry"');
    expect(html).not.toContain('aria-label="Edit entry,');
    expect(html).not.toContain('aria-label="Delete entry,');
  });
  test("plain names for a null description (the DB allows it)", () => {
    const html = row({ ...finished, description: null } as any);
    expect(html).toContain('aria-label="Edit entry" data-tip="Edit"');
    expect(html).toContain('aria-label="Delete entry" data-tip="Delete entry"');
    expect(html).not.toContain('aria-label="Edit entry,');
    expect(html).not.toContain('aria-label="Delete entry,');
  });
  test("labels escape a hostile description", () => {
    const html = row({ ...finished, description: `Bob's "big" call` });
    expect(html).toContain('aria-label="Edit entry, Bob&#39;s &quot;big&quot; call"');
    expect(html).toContain('aria-label="Delete entry, Bob&#39;s &quot;big&quot; call"');
  });
  test("visible tooltips and the delete confirm stay generic", () => {
    const html = row(finished);
    expect(html).toContain('data-tip="Edit"');
    expect(html).toContain('data-tip="Delete entry"');
    expect(html).toContain('data-confirm="Delete this entry? This cannot be undone."');
    expect(html).toContain('data-confirm-label="Delete entry"');
  });
});

describe("entry row tooltips (#484)", () => {
  const finished = {
    id: 2, start_time: "2026-09-23T10:00:00.000Z", end_time: "2026-09-23T11:30:00.000Z",
    description: "deep work", project_id: null, project_name: null,
    client_name: null, client_color: null, invoice_id: null, invoice_status: null,
  };
  function row(entry: typeof finished) {
    return createTimerViews({ ...baseDeps, qRunning: stubQuery() } as any).entryRow(entry as any);
  }
  test("edit uses the house data-tip tooltip, not the native title", () => {
    const html = row(finished);
    // the native OS tooltip renders differently from the app's plain tooltips
    // the invoice action buttons use — one house system for all of them.
    expect(html).toContain('data-tip="Edit"');
    expect(html).not.toContain('title="Edit"');
  });
  test("delete gets a data-tip tooltip", () => {
    const html = row(finished);
    expect(html).toContain('data-tip="Delete entry"');
    expect(html).not.toContain('title="Delete"');
  });
  test("running row's edit keeps the tooltip; no delete on running rows", () => {
    const html = row(runningEntry as any);
    expect(html).toContain('data-tip="Edit"');
    expect(html).not.toContain("hx-delete");
    expect(html).not.toContain('data-tip="Delete"');
  });
  test("inv-mark chip uses the house data-tip tooltip, not the native title (#498)", () => {
    const html = row({ ...finished, invoice_number: "INV-0042", invoice_status: "sent" } as any);
    // native title shows an OS-styled tooltip and never fires on touch —
    // the chip joins the plain tooltip system (450ms long-press, #496).
    expect(html).toContain('class="ui-inv-mark"');
    expect(html).toContain('data-tip="Zinvoiced on INV-0042"');
    expect(html).not.toContain('title="Zinvoiced on INV-0042"');
  });
});

describe("skip link (#511)", () => {
  test("layout renders a skip link targeting the main content", () => {
    const html = layoutHtml(false);
    expect(html).toContain('<a class="skip-link" href="#main">Skip to content</a>');
    expect(html).toContain('<main id="main" tabindex="-1"');
  });

  test("skip link is the first focusable thing inside body", () => {
    const html = layoutHtml(false);
    const bodyStart = html.indexOf("<body");
    const linkPos = html.indexOf('<a class="skip-link"');
    expect(linkPos).toBeGreaterThan(bodyStart);
    // nothing focusable precedes it — keyboard users land on it first
    expect(html.slice(bodyStart, linkPos)).not.toMatch(/<(a|button|input|select|textarea)[ >]/);
  });
});

describe("timer shortcut hint (#532)", () => {
  test("Start button advertises the t shortcut in its tooltip", () => {
    const html = partial(false);
    expect(html).toContain('data-tip="Start (t)"');
    expect(html).toContain('aria-keyshortcuts="t"');
  });
  test("Stop button advertises the t shortcut in its tooltip", () => {
    const html = partial(true);
    expect(html).toContain('data-tip="Stop (t)"');
    expect(html).toContain('aria-keyshortcuts="t"');
  });
  test("button tooltip styles exist in the house data-tip system", async () => {
    const css = await Bun.file("site/static/style.css").text();
    expect(css).toContain(".ui-btn[data-tip]");
    expect(css).toContain(".ui-btn[data-tip]:focus-visible::before");
    expect(css).toContain(".ui-btn[data-tip].tip-show::before");
  });
});

/** #546: the stopped card's start form suggests past descriptions through a
 *  browser-native datalist — the 15 most recently used non-blank
 *  descriptions, deduped, HTML-escaped. Zero visual surface until the field
 *  is focused or typed in; the running card has no input and gets none. */
describe("timer description suggestions (#546)", () => {
  function dbWith(descs: { d: string; t: string }[]) {
    const db = new BunDatabase(":memory:");
    db.exec(`CREATE TABLE time_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      description TEXT NOT NULL DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT
    )`);
    const ins = db.query("INSERT INTO time_entries (description, start_time) VALUES (?, ?)");
    for (const { d, t } of descs) ins.run(d, t);
    return db;
  }

  function partialWithDb(db: unknown, running: boolean) {
    const deps = {
      ...baseDeps,
      db,
      qRunning: { get: () => (running ? runningEntry : null) } as unknown as Statement,
    };
    return createTimerViews(deps as any).timerPartial();
  }

  test("stopped card lists distinct non-blank descriptions, newest first", () => {
    const db = dbWith([
      { d: "PriceBook work", t: "2026-09-26T08:00:00.000Z" },
      { d: "emails", t: "2026-09-26T09:00:00.000Z" },
      { d: "PriceBook work", t: "2026-09-26T10:00:00.000Z" },
      { d: "  ", t: "2026-09-26T11:00:00.000Z" },
      { d: "", t: "2026-09-26T12:00:00.000Z" },
    ]);
    const html = partialWithDb(db, false);
    expect(html).toContain('list="tk-desc-suggest"');
    expect(html).toContain('<datalist id="tk-desc-suggest">');
    const opts = html.slice(html.indexOf('<datalist id="tk-desc-suggest">'), html.indexOf("</datalist>"));
    expect(opts.match(/<option value="/g)?.length).toBe(2);
    // deduped and ordered by most recent use: PriceBook (10:00) before emails (09:00)
    expect(opts.indexOf('value="PriceBook work"')).toBeLessThan(opts.indexOf('value="emails"'));
  });

  test("suggestions are capped at 15", () => {
    const descs = Array.from({ length: 20 }, (_, i) => ({
      d: `task ${i}`, t: `2026-09-26T${String(i).padStart(2, "0")}:00:00.000Z`,
    }));
    const html = partialWithDb(dbWith(descs), false);
    const opts = html.slice(html.indexOf('<datalist id="tk-desc-suggest">'), html.indexOf("</datalist>"));
    expect(opts.match(/<option value="/g)?.length).toBe(15);
  });

  test("values are HTML-escaped", () => {
    const db = dbWith([{ d: 'Foo & "Bar" <x>', t: "2026-09-26T08:00:00.000Z" }]);
    const html = partialWithDb(db, false);
    expect(html).toContain('value="Foo &amp; &quot;Bar&quot; &lt;x&gt;"');
    expect(html).not.toContain('Foo & "Bar" <x>');
  });

  test("no datalist when nothing has been described yet", () => {
    const html = partialWithDb(dbWith([]), false);
    expect(html).not.toContain("<datalist");
    // the input still renders plainly — nothing visual changes
    expect(html).toContain('name="description"');
  });

  test("running card gets no suggestion list (it has no description input)", () => {
    const db = dbWith([{ d: "PriceBook work", t: "2026-09-26T08:00:00.000Z" }]);
    const html = partialWithDb(db, true);
    expect(html).not.toContain("<datalist");
  });
});

describe("dashboard document title (#798)", () => {
  test("title is the page heading, not the brand (no 'Zimer · Zimer')", () => {
    let captured = "";
    const deps = {
      ...baseDeps,
      qRunning: { get: () => null } as unknown as Statement,
      layout: (t: string, b: string) => { captured = t; return b; },
    };
    createTimerViews(deps as any).dashboardPage();
    expect(captured).toMatch(/^Good (morning|afternoon|evening)$/);
    expect(captured).not.toBe("Zimer");
  });
});

/** #827: the start form's floating labels are wired to their fields — clicking
 *  the label text focuses the field (same completion as #709's invoice labels). */
describe("start-form labels (#827)", () => {
  test("description and project labels are wired via matching id/for", () => {
    const html = partial(false);
    for (const id of ["tm-desc", "tm-project"]) {
      expect(html).toContain(`id="${id}"`);
      expect(html).toContain(`<label class="ui-field-label" for="${id}"`);
    }
  });
});

describe("today pacing bar follows the daily target (#908)", () => {
  function todayHtml(targetSecs: number) {
    const deps = {
      ...baseDeps,
      dayTargetSecs: () => targetSecs,
    };
    return createTimerViews(deps as any).todayPartial();
  }
  test("label reflects the custom target", () => {
    const html = todayHtml(6 * 3600);
    expect(html).toContain("Today · 0s / 6h");
    expect(html).toContain("hours target, 6 hours");
  });
  test("default label is unchanged at 8h", () => {
    expect(todayHtml(8 * 3600)).toContain("Today · 0s / 8h");
  });
});

describe("timer mock parity (#1121)", () => {
  test("running panel shows the started line, rate tag, and live worth tag", () => {
    const entry = {
      ...runningEntry, client_rate: 85,
      project_name: "Website rebuild", client_name: "Acme Studio",
    };
    const deps = {
      ...baseDeps,
      qRunning: { get: () => entry } as unknown as Statement,
    };
    const html = createTimerViews(deps as any).timerPartial();
    expect(html).toContain('Started <time data-ts="2026-09-23T10:00:00.000Z"></time>');
    expect(html).toContain("$85 / hr");
    expect(html).toContain('id="timer-worth" data-rate="85"');
    expect(html).toContain("Worth $");
  });

  test("running panel without a rate renders no meta tags", () => {
    expect(partial(true)).not.toContain('id="timer-worth"');
    expect(partial(true)).not.toContain("ui-timer-meta");
  });

  test("finished rows carry the amount (duration x client rate)", () => {
    const entry = { ...runningEntry, end_time: "2026-09-23T11:30:00.000Z", client_rate: 85 };
    const html = createTimerViews({ ...baseDeps, qRunning: stubQuery() } as any).entryRow(entry as any);
    expect(html).toContain('<div class="ui-row-meta">$127.50</div>');
  });

  test("rows without a rate carry no amount", () => {
    const entry = { ...runningEntry, end_time: "2026-09-23T11:30:00.000Z" };
    const html = createTimerViews({ ...baseDeps, qRunning: stubQuery() } as any).entryRow(entry as any);
    expect(html).not.toContain('ui-row-meta">$');
  });

  test("dashboard composes the mock header, stat row, and entries card", () => {
    const deps = { ...baseDeps, qRunning: { get: () => null } as unknown as Statement };
    const html = createTimerViews(deps as any).dashboardPage();
    expect(html).toContain('<header class="ui-app-head">');
    expect(html).toMatch(/<h1 class="ui-app-title">Good (morning|afternoon|evening)<\/h1>/);
    expect(html).toContain("here's your day so far.");
    expect(html).not.toContain('id="invoice-week"');
    expect(html).not.toContain("Zinvoice this week");
    /* #1273: the header carries no Zinvoice path; the Unbilled stat's
       "Create Zinvoice" is the one link. (The demo banner, stubbed ""
       here, adds its own sample-week link in production by design.) */
    expect(html.split('<div id="today-stats"')[0]).not.toContain("/invoices/new");
    expect(html.split('href="/invoices/new"').length - 1).toBe(1);
    expect(html).toContain('<div id="today-stats" hx-get="/partial/today-stats" hx-trigger="load, timer-updated from:body">');
    expect(html).toContain('<div class="ui-stat-strip">');
    for (const label of ["Today", "This week", "Unbilled"]) {
      expect(html).toContain(`<span class="ui-stat-label">${label}</span>`);
    }
    expect(html).toContain("Create Zinvoice");
    expect(html).toContain('<div class="ui-block-title">Today\'s entries</div>');
    expect(html).not.toContain("page-head");
  });

  test("dashboard is the mock's single column: no supporting revenue rail", () => {
    const deps = { ...baseDeps, qRunning: { get: () => null } as unknown as Statement };
    const html = createTimerViews(deps as any).dashboardPage();
    expect(html).toContain('class="timer-home"');
    /* The whole page scrolls; no pinned viewport or inner scroll region. */
    expect(html).not.toContain("scroll-region");
    expect(html).not.toContain("pane-supporting");
    expect(html).not.toContain(">Revenue</h2>");
  });

  test("stat partial values: today, week window, and rounded unbilled", () => {
    const mk = (start: string, end: string, client: string) => ({
      start_time: start, end_time: end, client_name: client,
      project_name: null, client_color: null, client_rate: null,
      invoice_id: null, invoice_number: null, invoice_status: null,
      id: 1, project_id: 1, description: "",
    });
    const todayEntries = [mk("2026-11-09T09:00:00.000Z", "2026-11-09T10:00:00.000Z", "Acme")];
    const weekEntries = [...todayEntries, mk("2026-11-04T09:00:00.000Z", "2026-11-04T11:00:00.000Z", "Beta")];
    let call = 0;
    const deps = {
      ...baseDeps,
      qRange: { all: () => (++call === 1 ? todayEntries : weekEntries) } as unknown as Statement,
      db: { query: () => ({ all: () => [
        { cid: 1, rate: 100, start_time: "2026-11-02T09:00:00.000Z", end_time: "2026-11-02T09:30:00.000Z" },
        { cid: 1, rate: 100, start_time: "2026-11-03T09:00:00.000Z", end_time: "2026-11-03T09:01:00.000Z" },
      ] }) } as unknown as Database,
    };
    const html = createTimerViews(deps as any).todayStatsPartial(
      "2026-11-09T06:00:00.000Z", "2026-11-10T06:00:00.000Z",
      "2026-11-08T06:00:00.000Z", "2026-11-15T06:00:00.000Z");
    expect(html).toContain('<div class="ui-stat-cell-value">1h');
    expect(html).toContain('<div class="ui-stat-cell-value">3h');
    expect(html).toContain("· 2 clients");
    expect(html).toContain("of 40h");
    /* 30m at rate 100 = $50; the 1-minute entry rounds up to 5m = $8.33 */
    expect(html).toContain('<div class="ui-stat-cell-value">$58.33');
    expect(html).toContain("35m · 1 client");
  });
});

/** #1342: the Zimer card and Today's entries share a grid wrapper so wide
 *  content can lay them side by side (container query on .timer-home). */
describe("timer home side-by-side grid (#1342)", () => {
  /* Checked on the rendered page (the cards are site/views/timer-home.ts
     components now, not literal markup in the view). */
  test("both cards sit inside .timer-home-grid; the inline script stays outside", () => {
    const deps = { ...baseDeps, qRunning: { get: () => null } as unknown as Statement };
    const html = createTimerViews(deps as any).dashboardPage();
    const grid = html.indexOf('<div class="timer-home-grid">');
    const timer = html.indexOf('id="timer-card"', grid);
    const entries = html.indexOf("Today's entries</div>", grid);
    const close = html.indexOf("</section>\n        </div>", grid);
    const script = html.indexOf("<script>(function(){/* #255", grid);
    expect(grid).toBeGreaterThan(-1);
    expect(timer).toBeGreaterThan(grid);
    expect(entries).toBeGreaterThan(timer);
    expect(close).toBeGreaterThan(entries);
    expect(script).toBeGreaterThan(close);
  });

  test("the grid goes two-column only on wide content", async () => {
    const css = await Bun.file("site/static/style.css").text();
    expect(css).toContain(".timer-home { display: flex; flex-direction: column; gap: var(--spacing); container-type: inline-size; }");
    expect(css).toMatch(/@container \(min-width: 960px\) \{\s*\.timer-home-grid \{ display: grid; grid-template-columns: minmax\(0, 5fr\) minmax\(0, 7fr\); align-items: start; \}/);
  });
});

/** The Zimer page scrolls as one page: layout() is not asked for the fixed
 *  viewport (that left a short inner scroll area under pinned stats). */
describe("Zimer page scrolls the document", () => {
  test("dashboardPage does not request the fixed viewport", () => {
    let fixedArg: unknown = "unset";
    const deps = { ...baseDeps, qRunning: { get: () => null } as unknown as Statement, layout: (_t: string, b: string, _a?: string, fixed?: boolean) => { fixedArg = fixed; return b; } };
    createTimerViews(deps as any).dashboardPage();
    expect(fixedArg).toBeFalsy();
  });
});
