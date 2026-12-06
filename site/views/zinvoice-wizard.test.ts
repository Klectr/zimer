import { describe, expect, test } from "bun:test";
import { lineItemsHeadRow, wizardLineItemsHeadRow, wizardLinesSection, ZINVOICE_WIZARD_SCRIPT } from "./zinvoice-wizard.ts";

describe("wizard lines table structure (#1556)", () => {
  test("the wizard head row leads with a screen-reader-only Include column; the shared row is unchanged", () => {
    const head = wizardLineItemsHeadRow();
    expect(head.startsWith('<tr><th scope="col"><span class="ui-sr-only">Include</span></th><th scope="col">Date</th>')).toBe(true);
    expect(head.match(/<th/g)?.length).toBe(6);
    expect(lineItemsHeadRow().match(/<th/g)?.length).toBe(5);
    expect(lineItemsHeadRow()).not.toContain("Include");
  });

  test("the include checkbox sits in its own cell, apart from the date range", () => {
    const html = wizardLinesSection({ lines: [{ description: "Design work", hours: 2, rate: 85, amount: "$170.00", dateFrom: "2026-11-24", dateTo: "2026-11-24", dateLabel: "Nov 24", entryIds: [7] }] });
    expect(html).toContain('aria-label="Include Design work"></label></td>');
    expect(html).toContain('<td><span class="inv-cell-dates">Nov 24</span>');
    expect(html).not.toContain('</label><span class="inv-cell-dates">');
  });

  test("a rendered line row has six cells in header order: include, date, description, hours, rate, amount", () => {
    const html = wizardLinesSection({ lines: [{ description: "Design work", hours: 2, rate: 85, amount: "$170.00", dateFrom: "2026-11-24", dateTo: "2026-11-24", dateLabel: "Nov 24", entryIds: [7] }] });
    const row = html.slice(html.indexOf("<tbody>"), html.indexOf("</tbody>"));
    expect(row.match(/<td/g)?.length).toBe(6);
    const order = ['aria-label="Include Design work"', 'inv-cell-dates', 'name="g0_desc"', 'name="g0_hours"', 'name="g0_rate"', "inv-row-amount"];
    const idx = order.map((s) => row.indexOf(s));
    expect(idx.every((n) => n >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });

  test("unchecking a line marks its row excluded, and manual lines use the same cell split", () => {
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("tr.classList.toggle('is-excluded',!t.checked)");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain('aria-label="Include line item"></label></td>');
  });
});

describe("wizard line inputs name their line (#1679)", () => {
  test("hourly line inputs are labelled for their description, not generically", () => {
    const html = wizardLinesSection({ lines: [{ description: "Design work", hours: 2, rate: 85, amount: "$170.00", dateFrom: "2026-11-24", dateTo: "2026-11-24", dateLabel: "Nov 24", entryIds: [7] }] });
    expect(html).toContain('aria-label="Item description for Design work"');
    expect(html).toContain('aria-label="Hours for Design work"');
    expect(html).toContain('aria-label="Rate for Design work"');
    expect(html).not.toContain('aria-label="Item description"');
    expect(html).not.toContain('aria-label="Hours"');
    expect(html).not.toContain('aria-label="Rate"');
  });

  test("charge line inputs are labelled for their description, not generically", () => {
    const html = wizardLinesSection({ lines: [{ description: "Hosting", hours: 0, rate: 0, amount: "$50.00", entryIds: [], kind: "fixed" }] });
    expect(html).toContain('aria-label="Charge description for Hosting"');
    expect(html).toContain('aria-label="Charge amount for Hosting"');
    expect(html).not.toContain('aria-label="Charge description"');
    expect(html).not.toContain('aria-label="Charge amount"');
  });

  test("a hostile description is escaped inside the labels, not raw markup", () => {
    const html = wizardLinesSection({ lines: [{ description: '"><script>alert(1)</script>', hours: 1, rate: 10, amount: "$10.00", entryIds: [9] }] });
    expect(html).toContain('aria-label="Hours for &quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"');
    expect(html).not.toContain('aria-label="Hours for "><script>');
  });

  test("two lines with different descriptions get different input labels", () => {
    const html = wizardLinesSection({ lines: [
      { description: "Design work", hours: 2, rate: 85, amount: "$170.00", entryIds: [7] },
      { description: "Development", hours: 3, rate: 85, amount: "$255.00", entryIds: [8] },
    ] });
    expect(html).toContain('aria-label="Hours for Design work"');
    expect(html).toContain('aria-label="Hours for Development"');
  });
});

describe("wizard line names follow the description (#1686)", () => {
  test("the script syncs a row's labels from its description", () => {
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("function syncLineLabels(tr)");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("'Include '+desc");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("'Item description for '+desc");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("'Hours for '+desc");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("'Rate for '+desc");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("'Charge description for '+desc");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("'Charge amount for '+desc");
  });

  test("a blank description falls back to the generic names", () => {
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("desc?'Include '+desc:(fixed?'Include charge':'Include line item')");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("desc?'Hours for '+desc:'Hours'");
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("desc?'Charge amount for '+desc:'Charge amount'");
  });

  test("description edits trigger the sync", () => {
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("if(t.name&&/_desc$/.test(t.name)) syncLineLabels(t.closest('tr'));");
  });
});

/* The script used to live in a TS template literal where "\B" and "\d" lost
   their backslash, shipping /B(?=(d{3})+(?!d))/ — no thousands separators
   in the live preview. Pin the real regex. */
describe("wizard script money format", () => {
  test("ships the thousands-separator regex intact and it formats correctly", () => {
    expect(ZINVOICE_WIZARD_SCRIPT).toContain("/\\B(?=(\\d{3})+(?!\\d))/g");
    const fmt = (n: number) => "$" + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    expect(fmt(1234567.5)).toBe("$1,234,567.50");
  });
});

/* #1083: the new-Zinvoice form calculates from the selected client only.
   No DOM in the test runner (zero-dependency rule), so run the wizard
   script against a minimal stand-in of the elements it touches and drive
   the client <select>. */
describe("wizard follows the selected client (#1083)", () => {
  type Listener = (ev: any) => void;
  function fakeEl(props: Record<string, any> = {}) {
    const listeners: Record<string, Listener[]> = {};
    return Object.assign({
      dataset: {} as Record<string, string>, value: "", textContent: "", disabled: false, checked: true,
      addEventListener(t: string, f: Listener) { (listeners[t] ??= []).push(f); },
      fire(t: string, ev: any = {}) { for (const f of listeners[t] ?? []) f(ev); },
      querySelector: () => null, querySelectorAll: () => [], remove() { this.removed = true; },
      removed: false,
    }, props);
  }
  function run(issueYmd = "2026-11-24") {
    const clients = [
      { value: "", text: "Choose a client…", dataset: {} },
      { value: "1", text: "Acme", dataset: { rate: "40", termsDays: "30" } },
      { value: "2", text: "Northwind", dataset: { rate: "85" } }, /* pay when paid: no due date */
      { value: "3", text: "Bluefin", dataset: { rate: "0", termsDays: "15" } },
    ];
    const sel = fakeEl({ options: clients, selectedIndex: 0 });
    Object.defineProperty(sel, "value", { get: () => clients[sel.selectedIndex]!.value });
    const rate = fakeEl(), due = fakeEl(), issue = fakeEl({ value: issueYmd });
    const timeRow = fakeEl({ querySelector: (q: string) => q.includes("_ids") ? { value: "7,8" } : null });
    const manualRow = fakeEl({ querySelector: (q: string) => q.includes("_ids") ? { value: "" } : null });
    const rows = [timeRow, manualRow];
    const form = fakeEl({ querySelectorAll: (q: string) => q.includes("tbody tr") ? rows.filter(r => !r.removed) : [] });
    const sub = fakeEl(), to = fakeEl();
    const els: Record<string, any> = { "inv-client": sel, "inv-rate": rate, "inv-create-form": form, "inv-due": due, "inv-issue": issue, "inv-new-sub": sub, "inv-to": to };
    const ajax: string[] = [];
    const doc = { getElementById: (id: string) => els[id] ?? null, addEventListener() {}, body: fakeEl() };
    const win = { htmx: { ajax: (m: string, url: string) => { ajax.push(`${m} ${url}`); return Promise.resolve(); } } };
    const body = ZINVOICE_WIZARD_SCRIPT.replace(/^<script>/, "").replace(/<\/script>$/, "");
    new Function("document", "window", body)(doc, win);
    const pick = (i: number) => { sel.selectedIndex = i; sel.fire("change"); };
    return { pick, rate, due, rows, ajax, sub, to };
  }

  test("switching clients replaces the rate instead of keeping the previous client's", () => {
    const { pick, rate } = run();
    pick(1); expect(rate.value).toBe("40");
    pick(2); expect(rate.value).toBe("85");
    pick(3); expect(rate.value).toBe(""); /* no rate: blank to fill, not Northwind's 85 */
  });

  test("the due date follows the client's terms and clears for pay-when-paid", () => {
    const { pick, due } = run();
    pick(1); expect(due.value).toBe("2026-12-24");
    pick(2); expect(due.value).toBe("");
    pick(3); expect(due.value).toBe("2026-12-09");
  });

  test("the subtitle formats a year-0000 range end instead of blanking it (#1542)", () => {
    const { pick, sub, to } = run();
    to.value = "0000-01-20";
    pick(1);
    expect(sub.textContent).toBe("Acme · unbilled through Jan 20");
    to.value = "2026-13-20";
    pick(1);
    expect(sub.textContent).toBe("Acme · unbilled through ");
  });

  test("years 0-99 stay their own years in the due date, padded to 4 digits (#1540)", () => {
    const { pick, due } = run("0099-03-01");
    pick(1); expect(due.value).toBe("0099-03-31");
  });

  test("clearing the client drops its time lines, keeps manual lines, and loads nothing", () => {
    const { pick, rows, ajax } = run();
    pick(1);
    const before = ajax.length;
    pick(0);
    expect(rows[0]!.removed).toBe(true);
    expect(rows[1]!.removed).toBe(false);
    expect(ajax.length).toBe(before);
  });

  test("picking a client loads that client's range, then its preview", async () => {
    const { pick, ajax } = run();
    pick(2);
    await Promise.resolve();
    expect(ajax).toEqual(["GET /partial/invoice-rest?client_id=2", "POST /invoices/preview"]);
  });
});
