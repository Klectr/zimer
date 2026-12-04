/** Pure formatting helpers: escaping, money, dates, durations, CSV. No dependencies
 *  except the shared types (for entryToJson). */

import type { Entry } from "./types.ts";

/* ---------------- escaping / text ---------------- */
export function esc(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** #330: "Invoiced" / "Draft" mark for time entries attached to an invoice.
 *  Returns null when the entry isn't on any invoice. Draft-attached time can
 *  still be freed (deleting the draft), so it gets the quieter treatment. */
export function entryInvoiceMark(e: { invoice_number: string | null; invoice_status: string | null }): {
  cls: string; label: string; title: string;
} | null {
  if (!e.invoice_number) return null;
  const draft = e.invoice_status === "draft";
  return {
    cls: draft ? "draft" : "",
    label: draft ? "Draft" : "Zinvoiced",
    title: draft
      ? `In draft ${e.invoice_number} — not billed yet`
      : `Zinvoiced on ${e.invoice_number}`,
  };
}

/**
 * #334: time on a sent/paid invoice is a frozen record — no edit, resize,
 * or delete. Draft-attached time stays editable (drafts are work-in-progress).
 */
export function entryIsLocked(e: { invoice_status: string | null }): boolean {
  return e.invoice_status === "sent" || e.invoice_status === "paid";
}

/** #990: client colors render inside a style attribute. Anything that is
 *  not a plain #rrggbb falls back to the brand default, so a stored value
 *  can never inject extra CSS declarations via `;`. */
export function clientColor(v: unknown): string {
  const c = String(v ?? "").trim();
  return /^#[0-9a-f]{6}$/i.test(c) ? c : "#fb923c";
}

/** Preset client colors offered as swatches in the client dialog. Client
 *  colors are user data (any #rrggbb is valid), not theme tokens. */
export const CLIENT_SWATCHES: { value: string; label: string }[] = [
  { value: "#fb923c", label: "Orange" },
  { value: "#fbbf24", label: "Amber" },
  { value: "#34d399", label: "Green" },
  { value: "#60a5fa", label: "Blue" },
  { value: "#a78bfa", label: "Violet" },
  { value: "#f472b6", label: "Pink" },
  { value: "#f87171", label: "Red" },
];

/** Milestone 10: quote a CSV cell when it contains a comma, quote, or newline.
 * #914: a cell whose first non-whitespace char is =, +, - or @ executes as a
 * formula when the CSV is opened in Excel/Sheets. Prefix it with a single
 * quote so spreadsheet apps treat the whole cell as text.
 * #1526: a lone \r is a row terminator to CSV parsers too — quote it like \n. */
export function csvCell(v: string): string {
  const safe = /^[=+\-@]/.test(v.trimStart()) ? "'" + v : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function csvResponse(body: string, filename: string): Response {
  return new Response("\ufeff" + body + "\n", { status: 200, headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${filename}"`,
  } });
}

/* ---------------- money ---------------- */
export const round2 = (n: number) => Math.round(n * 100) / 100;

export function money(n: number): string {
  return "$" + round2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/* ---------------- dates ---------------- */
/* #243: "Sep 11" or "Aug 31 – Sep 11" for invoice line-item dates.
   Parses YYYY-MM-DD manually — new Date("2026-09-11") is UTC midnight and
   renders the previous day in US timezones. */
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function shortYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (Number.isNaN(y) || !m || !d || m < 1 || m > 12) return ymd;
  return `${SHORT_MONTHS[m - 1]} ${d}`;
}
export function shortDateRange(from: string | null | undefined, to: string | null | undefined): string {
  if (!from) return "";
  if (!to || to === from) return shortYmd(from);
  return `${shortYmd(from)} – ${shortYmd(to)}`;
}
/* #582: year-aware variant of shortDateRange for the invoice detail billing
   period — the PDF prints the year ("Aug 31 - Sep 11, 2026") and the detail
   header should match, so a period is never ambiguous across year
   boundaries. "Sep 1 – Sep 28, 2026"; "Dec 20, 2026 – Jan 5, 2027". */
export function shortDateRangeYear(from: string | null | undefined, to: string | null | undefined): string {
  if (!from) return "";
  const y1 = from.slice(0, 4);
  if (!to || to === from) return `${shortYmd(from)}, ${y1}`;
  const y2 = to.slice(0, 4);
  return y1 === y2
    ? `${shortYmd(from)} – ${shortYmd(to)}, ${y1}`
    : `${shortYmd(from)}, ${y1} – ${shortYmd(to)}, ${y2}`;
}

export function todayStr(at: Date = new Date()): string {
  const yy = at.getFullYear();
  const yStr = yy >= 0 && yy <= 9999 ? String(yy).padStart(4, "0") : String(yy);
  return `${yStr}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

export function greeting(at: Date = new Date()): string {
  const h = at.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

/** Local-day bounds as ISO strings: YYYY-MM-DD in server-local time. */
export function dayBounds(dateStr: string): [string, string] {
  const [y, m, d] = dateStr.split("-").map(Number);
  const start = new Date(2000, m - 1, d, 0, 0, 0);
  start.setFullYear(y);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime());
  end.setDate(end.getDate() + 1);
  return [start.toISOString(), end.toISOString()];
}

/** Sunday of the week containing dateStr (or today). Returns YYYY-MM-DD. */
export function sundayOf(dateStr?: string): string {
  const base = dateStr ? new Date(dateStr + "T12:00:00") : new Date();
  const day = base.getDay(); // 0 = Sunday
  const sun = new Date(base.getTime());
  sun.setDate(sun.getDate() - day);
  const yy = sun.getFullYear();
  const yStr = yy >= 0 && yy <= 9999 ? String(yy).padStart(4, "0") : String(yy);
  return `${yStr}-${String(sun.getMonth() + 1).padStart(2, "0")}-${String(sun.getDate()).padStart(2, "0")}`;
}

export function utcWeekday(y: number, m: number, d: number): number {
  const dt = new Date(Date.UTC(2000, m - 1, d, 12));
  dt.setUTCFullYear(y);
  return dt.getUTCDay();
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(2000, m - 1, d);
  dt.setFullYear(y);
  dt.setDate(dt.getDate() + n);
  const yy = dt.getFullYear();
  const yStr = yy >= 0 && yy <= 9999 ? String(yy).padStart(4, "0") : String(yy);
  return `${yStr}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Whole days between two YYYY-MM-DD dates (local). */
export function daysBetween(a: string, b: string): number {
  const p = (s: string) => { const [y, m, d] = s.split("-").map(Number); const dt = new Date(2000, m - 1, d); dt.setFullYear(y); dt.setHours(0, 0, 0, 0); return dt; };
  return Math.round((p(b).getTime() - p(a).getTime()) / 86400000);
}

/* #293: payment terms are a fixed option list, not free text. Single source
 *  of truth: key → { label, days (null = no fixed window), description
 *  printed on invoices }. */
export const PAYMENT_TERMS = {
  due_on_receipt: { label: "Due on receipt", days: 0, description: "Payment is due upon receipt of this Zinvoice." },
  net_7: { label: "Net 7", days: 7, description: "Payment is due within 7 days of the Zinvoice date." },
  net_15: { label: "Net 15", days: 15, description: "Payment is due within 15 days of the Zinvoice date." },
  net_30: { label: "Net 30", days: 30, description: "Payment is due within 30 days of the Zinvoice date." },
  net_45: { label: "Net 45", days: 45, description: "Payment is due within 45 days of the Zinvoice date." },
  net_60: { label: "Net 60", days: 60, description: "Payment is due within 60 days of the Zinvoice date." },
  pay_when_paid: { label: "Pay-when-paid", days: null, description: "Due within 5 business days after the client receives customer payment." },
} as const;
export type PaymentTermsKey = keyof typeof PAYMENT_TERMS;
export const DEFAULT_PAYMENT_TERMS: PaymentTermsKey = "net_30";

export function isPaymentTermsKey(v: string | null | undefined): v is PaymentTermsKey {
  return typeof v === "string" && v.trim() in PAYMENT_TERMS;
}

/** Effective terms key: client terms → global terms → default. */
export function termsKey(clientTerms: string | null | undefined, globalTerms: string | null | undefined): PaymentTermsKey {
  if (isPaymentTermsKey(clientTerms)) return (clientTerms as string).trim() as PaymentTermsKey;
  if (isPaymentTermsKey(globalTerms)) return (globalTerms as string).trim() as PaymentTermsKey;
  return DEFAULT_PAYMENT_TERMS;
}

/** #291: terms key → numeric days, or null when the terms name no fixed
 *  window (pay-when-paid) or are unknown/blank (can't know → don't flag). */
export function termsDays(terms: string | null | undefined): number | null {
  const t = (terms ?? "").trim();
  return isPaymentTermsKey(t) ? PAYMENT_TERMS[t as PaymentTermsKey].days : null;
}

/** Canned description printed on the invoice for a terms key. */
export function termsDescription(terms: string | null | undefined): string {
  const t = (terms ?? "").trim();
  return isPaymentTermsKey(t) ? PAYMENT_TERMS[t as PaymentTermsKey].description : PAYMENT_TERMS[DEFAULT_PAYMENT_TERMS].description;
}

/** The terms sentence as a client reads it (PDF, sheet, public page).
 *  "Zinvoice" is our product word for the user; a client's document just
 *  says "invoice". */
export function clientTermsDescription(terms: string | null | undefined): string {
  return termsDescription(terms).replace(/Zinvoice/g, "invoice");
}

/* ---------------- durations ---------------- */
export function durationSeconds(startIso: string, endIso: string | null): number {
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  return Math.max(0, Math.round((end - new Date(startIso).getTime()) / 1000));
}

export function fmtDur(totalSecs: number): string {
  const h = Math.floor(totalSecs / 3600);
  const m = Math.floor((totalSecs % 3600) / 60);
  const s = totalSecs % 60;
  /* #817: whole-hour durations drop the pointless 00m ("15h", not
     "15h 00m") — same logic as #596 below, which dropped the 00s. */
  if (h > 0) return m > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
  /* #596: whole-minute durations drop the pointless 00s ("30m", not "30m
     00s") — the legend and entry rows read cleaner; nonzero seconds stay. */
  if (m > 0) return s > 0 ? `${m}m ${String(s).padStart(2, "0")}s` : `${m}m`;
  return `${s}s`;
}

/* ---------------- API serialization ---------------- */
export function entryToJson(e: Entry) {
  return {
    id: e.id,
    project_id: e.project_id,
    description: e.description,
    start_time: e.start_time,
    end_time: e.end_time,
    duration_seconds: durationSeconds(e.start_time, e.end_time),
    billable: e.billable !== 0, /* #1082 */
    tz: e.tz ?? null, /* #1081 */
    project_name: e.project_name,
    client_name: e.client_name,
    client_color: e.client_color,
  };
}

/** #841: rows stored under the legacy gold default (#f2c14e) render with the
 *  current theme primary, so a scheme change needs no data migration.
 *  Explicitly chosen colors pass through untouched. The returned
 *  var(--color-primary) is safe in inline style attributes and in
 *  --c custom properties (both resolve at use time). */
export function schemeColor(color: string | null | undefined): string | null | undefined {
  if (typeof color === "string" && color.toLowerCase() === "#f2c14e")
    return "var(--color-primary)";
  if (color == null) return color;
  return safeCssColor(color);
}

export function safeCssColor(color: string | null | undefined): string | undefined {
  if (typeof color !== "string") return undefined;
  const c = color.trim();
  if (c === "var(--color-primary)") return c;
  return /^#[0-9a-f]{6}$/i.test(c) ? c : undefined;
}

/** The user's local calendar day, as sent by their browser ("client_day"),
 *  for dates stamped on an action (sent_at, paid_at). SQLite's date('now')
 *  is the UTC day, which is tomorrow in the evening across the Americas.
 *  Accepts a well-formed YYYY-MM-DD within one day of the UTC date (the most
 *  any timezone differs); anything else returns null, and the caller falls
 *  back to UTC. */
export function clientDay(value: unknown, now: Date = new Date()): string | null {
  const v = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v) return null;
  const utc = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  return Math.abs(t - utc) <= 86_400_000 ? v : null;
}

/** A real calendar day in YYYY-MM-DD form, else null. Like clientDay but
 *  with no proximity window — for stored dates such as a billing period,
 *  where any genuine day is acceptable and impossible ones (2026-02-30,
 *  month 13) must not slip through on shape alone. */
export function validYmd(value: unknown): string | null {
  const v = typeof value === "string" ? value.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v ? null : v;
}

/** #1209: a fixed (flat-charge) invoice line has no hours or rate to show. */
export function isFixedItem(it: { kind?: string | null }): boolean {
  return it.kind === "fixed";
}
