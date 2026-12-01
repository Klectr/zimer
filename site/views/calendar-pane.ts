/** Page sections for the calendar's supporting pane — single-use view helpers, not Zandbox
 *  components (Zandbox is for small reusable pieces; see AGENTS.md). */
import { esc, safeCssColor } from "../lib/format";
import { icon } from "../lib/icons";
import { button } from "../ui/button";

/** #1579: the calendar stats popover's pieces: totals and delta, the
 *  Zinvoice nudge, the client strip, and the first-run note. */

export interface ZinvoiceNudgeOptions {
  href: string;
  /** "Zinvoice this week" / "Zinvoice this period" (#592). */
  label: string;
  /** e.g. "3h 10m not yet Zinvoiced" — omitted when it's all of the billable time. */
  amount?: string;
}

export function zinvoiceNudge(o: ZinvoiceNudgeOptions): string {
  const cls = `nudge-chip${o.amount ? "" : " nudge-chip--solo"}`;
  return `
      <a class="${cls}" href="${esc(o.href)}">
        ${o.amount ? `<span>${esc(o.amount)}</span>` : ""}
        <span class="nudge-go">${icon("receipt")} ${esc(o.label)}</span>
      </a>`;
}

export interface WeekSummaryOptions {
  total: string;
  billable: string;
  deltaHtml?: string;
  nudgeHtml?: string;
}

export function weekSummary(o: WeekSummaryOptions): string {
  return `
      <div class="cal-summary">
        <div class="ui-page-title cal-summary-total">${esc(o.total)}</div>
        <div class="ui-row-meta cal-summary-sub">${esc(o.billable)} billable${o.deltaHtml ? ` · ${o.deltaHtml}` : ""}</div>
        ${o.nudgeHtml ?? ""}
      </div>`;
}

export function weekClients(rows: { name: string; color?: string | null; dur: string }[]): string {
  if (!rows.length) return "";
  return `
      <div class="week-clients">
        ${rows.map((c) => {
          const color = safeCssColor(c.color ?? undefined);
          return `
          <span class="week-client">
            <span class="week-client-dot"${color ? ` style="background:${esc(color)}"` : ""}></span>
            <span>${esc(c.name)}</span>
            <span class="muted">${esc(c.dur)}</span>
          </span>`;
        }).join("")}
      </div>`;
}

/** #300: first-run note with the sample-data action. */
export function calFirstRun(o: { actionHtml?: string } = {}): string {
  const action = o.actionHtml ?? `<form method="post" action="/demo/load" class="inline">${button({ label: "Load demo data", variant: "ghost", type: "submit" })}</form>`;
  return `<div class="cal-first-run">
        ${icon("info")}
        <p><strong>New here?</strong> Load fictional sample data to explore the calendar.</p>
        ${action}
      </div>`;
}

