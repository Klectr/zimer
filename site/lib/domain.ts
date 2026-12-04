/** Shared domain helpers: invoice numbering, line-item grouping (fixed
 *  5-minute billable rounding), public invoice tokens, Stripe payment links, project
 *  options and progress bars. Wired once in
 *  server.ts and injected into the route and view factories that need them. */

import { targetBar } from "../ui/target-bar.ts";
import { randomBytes } from "node:crypto";
import type { Database, Statement } from "bun:sqlite";
import { addDays, durationSeconds, esc, fmtDur, round2 } from "./format.ts";
import type { ClientCharge, Invoice, InvoiceItem } from "./types.ts";
import { createPaymentLink, stripeConfigured } from "../stripe.ts";
import { getMeta } from "../db.ts";
import { entryDay, onWallDays, widenedWindow } from "./wall.ts";

/** #1081: invoicing has no viewer, so legacy entries with no recorded zone
    keep the UTC day they always had. Entries with a zone use their own. */
export const INVOICE_ZONE = "UTC";

export interface DomainDeps {
  db: Database;
  qInvoice: Statement;
  qInvoiceItems: Statement;
  TOKEN: string;
}

/** Daily hours target: 8h, matching the calendar's under-8h-day pacing (#22).
    The default only — #908 reads the user's setting from the meta table. */
export const DAY_TARGET_SECS = 8 * 3600;

/** #908: user-configurable daily hours target, stored as `day_target_hours`
    in the meta table (no migration needed). Missing, non-numeric, or
    out-of-range values fall back to the 8h default. The 1–24h range keeps
    the pacing bars meaningful; halves are allowed. */
export function dayTargetSecs(db: Database): number {
  const h = Number(getMeta(db, "day_target_hours").trim());
  if (!Number.isFinite(h) || h < 1 || h > 24) return DAY_TARGET_SECS;
  return Math.round(h * 3600);
}

export function createDomain(deps: DomainDeps) {
  const { db, qInvoice, qInvoiceItems, TOKEN } = deps;

  /* ---------------- invoicing helpers ---------------- */

  function getInvoice(id: number): (Invoice & { items: InvoiceItem[] }) | null {
    const inv = qInvoice.get(id) as Invoice | null;
    if (!inv) return null;
    const items = qInvoiceItems.all(id) as InvoiceItem[];
    return { ...inv, items };
  }

  /** #1209: a client's recurring flat charges, oldest first — each one
   *  pre-fills a fixed line on every new Zinvoice for that client. */
  function clientCharges(clientId: number): ClientCharge[] {
    return db.query("SELECT * FROM client_charges WHERE client_id = ? ORDER BY id").all(clientId) as ClientCharge[];
  }

  /** Random public share token: 24 bytes = 192 bits of entropy, URL-safe. */
  function newPublicToken(): string {
    return randomBytes(24).toString("base64url");
  }

  /** Mint and persist a public share token for an invoice if it lacks one. */
  function ensurePublicToken(id: number): string {
    return getPublicToken(id) ?? mintPublicToken(id);
  }

  /** Current public share token for an invoice, or null if none (never mints). */
  function getPublicToken(id: number): string | null {
    return (db.query("SELECT public_token FROM invoices WHERE id = ?").get(id) as any)?.public_token ?? null;
  }

  /** Mint a fresh public share token, replacing any existing one. */
  function mintPublicToken(id: number): string {
    for (let i = 0; i < 5; i++) {
      const tok = newPublicToken();
      try {
        db.query("UPDATE invoices SET public_token = ? WHERE id = ?").run(tok, id);
        return tok;
      } catch { /* token collision — retry */ }
    }
    throw new Error("could not mint public token");
  }

  /* Milestone 20: publicOrigin lives in lib/http.ts. */



  function invoiceTotals(items: InvoiceItem[], taxRate: number) {
    const subtotal = round2(items.reduce((a, it) => a + it.amount, 0));
    const tax = round2(subtotal * taxRate / 100);
    return { subtotal, tax, total: round2(subtotal + tax) };
  }

  function nextInvoiceNumber(): string {
    const r = db.query("SELECT COALESCE(MAX(id), 0) + 1 AS n FROM invoices").get() as any;
    return "INV-" + String(r.n).padStart(4, "0");
  }

  /** Create (or regenerate) a Stripe payment link for a sent invoice.
      Disabled on hosted instances (#962): the platform key would collect
      payments meant for the user. Self-hosted only until Stripe Connect. */
  async function stripeLinkFor(id: number): Promise<{ url?: string; error?: string; status?: number }> {
    const inv = qInvoice.get(id) as Invoice | null;
    if (!inv) return { error: "not found", status: 404 };
    if (inv.status !== "sent") return { error: "only sent invoices can collect via Stripe", status: 400 };
    if (process.env.HOSTED === "1") return { error: "Stripe payments are not available on hosted Zimer yet", status: 503 };
    if (!stripeConfigured()) return { error: "STRIPE_SECRET_KEY not configured", status: 503 };
    const full = getInvoice(id)!;
    const t = invoiceTotals(full.items, full.tax_rate);
    if (t.total <= 0) return { error: "invoice total must be greater than zero", status: 400 };
    try {
      const link = await createPaymentLink({
        invoiceId: id,
        number: inv.number,
        clientName: inv.client_name || "",
        totalCents: Math.round(t.total * 100),
      });
      db.query("UPDATE invoices SET stripe_payment_link = ?, stripe_payment_link_id = ? WHERE id = ?").run(link.url, link.id, id);
      return { url: link.url };
    } catch (e: any) {
      return { error: e?.message || "Stripe request failed", status: 502 };
    }
  }

  /* Milestone 20: revenue domain logic lives in lib/revenue.ts. */

  /** Unbilled, finished entries for a client's projects inside [from, to] (#598:
      the end date is inclusive — entries starting on the to-date count). */
  function unbilledEntries(clientId: number, from: string, to: string) {
    /* #1081: the range is wall days — an entry counts on the day it was
       worked in its own zone (legacy NULL-zone rows: UTC, as before). */
    const fromDay = from.slice(0, 10), toNext = addDays(to.slice(0, 10), 1);
    const [f, t] = widenedWindow(fromDay, toNext);
    const rows = db.query(
      `SELECT e.id, e.project_id, e.description, e.start_time, e.end_time, e.tz,
              p.name AS project_name
       FROM time_entries e
       JOIN projects p ON p.id = e.project_id
       WHERE e.invoice_id IS NULL AND e.end_time IS NOT NULL AND e.billable = 1
         AND p.client_id = ? AND e.start_time >= ? AND e.start_time < ?
       ORDER BY e.start_time`).all(clientId, f, t) as any[];
    return onWallDays(rows, fromDay, toNext, INVOICE_ZONE);
  }

  /** #1081: first and last wall day of a client's unbilled, billable,
      finished time; null when there is none. */
  function clientUnbilledSpan(clientId: number): { first: string; last: string } | null {
    const rows = db.query(
      `SELECT e.start_time, e.tz FROM time_entries e
       JOIN projects p ON p.id = e.project_id
       WHERE p.client_id = ? AND e.invoice_id IS NULL AND e.end_time IS NOT NULL AND e.billable = 1`
    ).all(clientId) as { start_time: string; tz: string | null }[];
    if (!rows.length) return null;
    const days = rows.map((r) => entryDay(r, INVOICE_ZONE)).sort();
    return { first: days[0]!, last: days[days.length - 1]! };
  }

  /** "Invoice the rest" (#328): the from-date for a client's next invoice —
      the day after its last invoice's through-date (its stored period end,
      #1350, else MAX invoice_items.date_to,
      all statuses — a draft's entries are attached too). First invoice: the
      earliest finished, unbilled entry date. Null when the client has neither.
      #1560: entries the user excluded from that invoice stay unbilled and
      can predate the continuation day — the range reaches back to the
      earliest unbilled day instead of skipping them for good. */
  function clientRestFrom(clientId: number): string | null {
    /* #1350: an invoice's stored period end wins over its last line date —
       a period ending Friday continues Saturday, not the day after the last
       worked day. */
    const last = db.query(
      `SELECT MAX(COALESCE(i.period_to, ii.date_to)) AS last_to FROM invoice_items ii
       JOIN invoices i ON i.id = ii.invoice_id
       WHERE i.client_id = ?`).get(clientId) as any;
    const firstUnbilled = clientUnbilledSpan(clientId)?.first ?? null; /* #1081: wall day */
    if (last?.last_to) {
      const after = addDays(String(last.last_to), 1);
      return firstUnbilled && firstUnbilled < after ? firstUnbilled : after;
    }
    return firstUnbilled;
  }

  /** Per-client finished, unbilled time with invoice rounding applied (#328).
      #992: aggregated in SQL instead of loading every unbilled entry into JS.
      The per-entry math mirrors durationSeconds + roundUpSeconds for the
      canonical toISOString() timestamps the app stores: whole milliseconds,
      rounded to the nearest second (clamped at 0), then rounded UP to the
      increment with integer division — a .5s remainder rounds up, an exact
      multiple stays. */
  function unbilledByClient(): { id: number; name: string; secs: number }[] {
    const inc = ROUNDING_MINUTES * 60;
    const rows = db.query(
      `SELECT c.id, c.name, SUM(
         CASE WHEN d.secs <= 0 THEN d.secs
              ELSE ((d.secs + ${inc - 1}) / ${inc}) * ${inc} END
       ) AS secs
       FROM (
         SELECT p.client_id AS client_id,
                MAX(0, CAST(ROUND(
                  (CAST(ROUND(unixepoch(e.end_time, 'subsec') * 1000) AS INTEGER)
                   - CAST(ROUND(unixepoch(e.start_time, 'subsec') * 1000) AS INTEGER)) / 1000.0
                ) AS INTEGER)) AS secs
         FROM time_entries e
         JOIN projects p ON p.id = e.project_id
         WHERE e.invoice_id IS NULL AND e.end_time IS NOT NULL AND e.billable = 1
       ) d
       JOIN clients c ON c.id = d.client_id
       GROUP BY c.id, c.name
       HAVING secs > 0
       ORDER BY c.name, c.id`).all() as any[];
    return rows.map(r => ({ id: r.id, name: r.name, secs: r.secs }));
  }

  /** Fixed billable rounding, minutes. Every invoice rounds each entry's
      duration UP to the next increment (issue #199). */
  const ROUNDING_MINUTES = 5;

  /** Group entries by project into draft line items. */
  function groupToLineItems(entries: any[], rate: number) {
    /* #243: track each group's date range — invoice lines carry their
       billing dates (Date | Description | Hours | Rate | Amount). */
    const groups = new Map<number, { project: string; ids: number[]; secs: number; from: string; to: string }>();
    for (const e of entries) {
      const day = entryDay(e, INVOICE_ZONE); /* #1081: the day it was worked */
      const g = groups.get(e.project_id) ?? { project: e.project_name, ids: [], secs: 0, from: day, to: day };
      g.ids.push(e.id);
      g.secs += roundUpSeconds(durationSeconds(e.start_time, e.end_time), ROUNDING_MINUTES);
      if (day < g.from) g.from = day;
      if (day > g.to) g.to = day;
      groups.set(e.project_id, g);
    }
    return [...groups.values()].map(g => {
      const hours = round2(g.secs / 3600);
      return { description: g.project, hours, rate, amount: round2(hours * rate), entry_ids: g.ids, date_from: g.from, date_to: g.to };
    });
  }

  /* Milestone 20: the invoice status chip lives in ui/status-chip.ts. */

  /* Milestone 20: auth lives in lib/auth.ts. */

  /* ---------------- views ---------------- */
  function projectOptionRows(): { id: number; name: string; client: string | null }[] {
    return db.query(
      `SELECT p.id, p.name, c.name AS client FROM projects p
       LEFT JOIN clients c ON c.id = p.client_id ORDER BY p.name`).all() as any[];
  }

  function projectOptions(selected: number | null = null): string {
    return projectOptionRows().map(r =>
      `<option value="${r.id}"${r.id === selected ? " selected" : ""}>${esc(r.name)}${r.client ? ` (${esc(r.client)})` : ""}</option>`
    ).join("");
  }










  /* Milestone 20: sundayOf/addDays live in lib/format.ts. */

  /** Slim pacing bar under the week header: tracked hours vs the week target
      (five days at the user's daily target, #908). */
  function weekTargetBar(weekTotalSecs: number): string {
    const target = 5 * dayTargetSecs(db);
    return targetBar({
      inline: true,
      pct: (weekTotalSecs / target) * 100,
      label: `${fmtDur(weekTotalSecs)} / ${fmtDur(target)}`,
      over: weekTotalSecs >= target,
      ariaLabel: `Weekly hours target, ${target / 3600} hours`,
    });
  }











  /** /invoices — list of invoices with status pills and totals. */
  /* Issue #199: round a duration UP to the next increment (per-entry billing).
     Fixed 5-minute increments; minutes <= 0 or null => no rounding. */
  function roundUpSeconds(secs: number, minutes: number | null | undefined): number {
    const m = Number(minutes) || 0;
    if (m <= 0 || secs <= 0) return secs;
    const inc = m * 60;
    return Math.ceil(secs / inc) * inc;
  }


  return {
    getInvoice, invoiceTotals, nextInvoiceNumber, stripeLinkFor, clientCharges,
    unbilledEntries, groupToLineItems, clientRestFrom, clientUnbilledSpan, unbilledByClient,
    projectOptions, projectOptionRows, weekTargetBar,
    newPublicToken, ensurePublicToken, getPublicToken, mintPublicToken,
  };
}
