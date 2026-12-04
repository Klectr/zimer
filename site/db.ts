/** Database layer: SQLite init, schema, idempotent migrations, demo seeding,
 *  and the shared prepared queries. Everything is created inside createDb()
 *  so server.ts owns DATA_DIR and passes it in; the returned bundle keeps all
 *  existing call sites (db, qRunning, seedDemoData, ...) working unchanged.
 *  Demo seeding/banner will move to lib/demo.ts in a later slice (#167). */

import { Database } from "bun:sqlite";
import { join } from "node:path";

/* #745: file-addressed variant — the schema/migration body lives here so
   hosted tenants can live at DATA_DIR/<user_id>.db instead of a directory. */
export function createDb(dataDir: string) {
  return createDbAt(join(dataDir, "timekeep.db"));
}

export function createDbAt(dbPath: string) {
  const db = new Database(dbPath, { create: true });
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA cache_size = -8000;");
  db.exec("PRAGMA temp_store = MEMORY;");
  /* NOTE: the ON DELETE actions declared below are NOT enforced by SQLite
     (no PRAGMA foreign_keys). Delete routes null out / clean up referencing
     rows explicitly — see the client/project/invoice delete handlers. */
  db.exec(`
CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#fb923c'
);
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS time_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '',
  start_time TEXT NOT NULL,
  end_time TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_entries_start ON time_entries(start_time);
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  number TEXT NOT NULL UNIQUE,
  issue_date TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  tax_rate REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS invoice_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  hours REAL NOT NULL,
  rate REAL NOT NULL,
  amount REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_invoice ON invoice_items(invoice_id);
/* Issue #956: proof-of-payment attachments — evidence backing an invoice's
   paid status (bank screenshot, QuickBooks confirmation, ...). Stored as
   BLOBs in the tenant DB like pdf_snapshot: tenant isolation and backups
   come for free, no orphaned files on delete. */
CREATE TABLE IF NOT EXISTS invoice_payment_proofs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_proofs_invoice ON invoice_payment_proofs(invoice_id);
`);
/* Issue #243: per-line dates for best-practice invoice line items
   (Date | Description | Hours | Rate | Amount). Nullable so existing
   rows degrade gracefully. */
for (const col of ["date_from", "date_to"]) {
  try { db.exec(`ALTER TABLE invoice_items ADD COLUMN ${col} TEXT`); }
  catch { /* column already exists */ }
}
/* Issue #197: estimates removed — drop the orphaned tables so
   existing databases are cleaned up. */
db.exec(`DROP TABLE IF EXISTS estimate_items; DROP TABLE IF EXISTS estimates;`);
/* Issue #199: per-client rounding removed in favor of a fixed 5-minute rule —
   drop the orphaned column so existing databases are cleaned up. */
try { db.exec("ALTER TABLE clients DROP COLUMN rounding_minutes"); }
catch { /* column already gone */ }
/* Issue #201: project budgets removed — drop the orphaned columns so
   existing databases are cleaned up. */
try { db.exec("ALTER TABLE projects DROP COLUMN budget_hours"); }
catch { /* column already gone */ }
try { db.exec("ALTER TABLE projects DROP COLUMN budget_amount"); }
catch { /* column already gone */ }
/* Issue #195: recurring invoices removed — drop the orphaned table so
   existing databases are cleaned up. */
db.exec(`DROP TABLE IF EXISTS recurring_schedules;`);
  /* Issue #1209: recurring flat charges per client (e.g. a $100
     subscription stipend). Each active row pre-fills a fixed line on every
     new Zinvoice for that client; deleting the row stops it. */
  db.exec(`CREATE TABLE IF NOT EXISTS client_charges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  );
  CREATE INDEX IF NOT EXISTS idx_client_charges_client ON client_charges(client_id);`);
  /* Milestone 11: meta table backing demo onboarding (see lib/demo.ts). */
  db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);`);


  /* idempotent column additions for DBs created before invoicing landed */
  for (const [tbl, col, def] of [
    ["clients", "rate", "REAL NOT NULL DEFAULT 0"],
    /* Issue #289: per-client payment terms (nullable — blank falls back to
       the global business_payment_terms meta). */
    ["clients", "payment_terms", "TEXT"],
    /* Issue #627: client contact details — email, phone, website, address
       (multi-line). Nullable; blank fields store NULL. */
    ["clients", "email", "TEXT"],
    ["clients", "phone", "TEXT"],
    ["clients", "website", "TEXT"],
    ["clients", "address", "TEXT"],
    ["time_entries", "invoice_id", "INTEGER REFERENCES invoices(id) ON DELETE SET NULL"],
    /* Issue #1082: billable flag. Default 1, so every existing entry stays
       billable and today's invoicing is unchanged. Non-billable time can
       never land on a Zinvoice. */
    ["time_entries", "billable", "INTEGER NOT NULL DEFAULT 1"],
    /* Issue #1081: the IANA zone an entry was logged in. Every display and
       day-bucketing reads it, so 8am logged in California stays 8am viewed
       from Florida. NULL on entries logged before it existed — those keep
       rendering in the viewer's zone (lib/wall.ts). */
    ["time_entries", "tz", "TEXT"],
    ["invoices", "template", "TEXT NOT NULL DEFAULT 'classic'"],
    ["invoices", "stripe_payment_link", "TEXT"],
    /* Issue #645: payment-link ID (plink_...) for webhook matching — Stripe
       does not propagate payment-link metadata to checkout sessions, so the
       webhook matches session.payment_link against this instead. */
    ["invoices", "stripe_payment_link_id", "TEXT"],
    ["invoices", "paid_via_stripe", "INTEGER NOT NULL DEFAULT 0"],
    ["invoices", "public_token", "TEXT"],
    ["invoices", "paid_at", "TEXT"],
    /* Issue #302: internal-only invoice notes — never rendered on the PDF,
       HTML sheet, or public /i/ page. */
    ["invoices", "internal_notes", "TEXT NOT NULL DEFAULT ''"],
    /* Issue #301: immutable invoices — rendered output frozen at send time
       (re-frozen at the paid milestone for the status badge). Served verbatim
       afterwards, so re-downloads are byte-identical. */
    ["invoices", "pdf_snapshot", "BLOB"],
    ["invoices", "html_snapshot", "TEXT"],
    /* Issue #1350: the billing period chosen in the wizard (YYYY-MM-DD,
       inclusive). Billing periods don't start on the first worked day (e.g.
       Saturday → second Friday), so it can't be derived from the entries.
       NULL on older Zinvoices: surfaces fall back to the line-item dates. */
    ["invoices", "period_from", "TEXT"],
    ["invoices", "period_to", "TEXT"],
    /* The day the Zinvoice was sent (YYYY-MM-DD, like paid_at). NULL on
       drafts and on Zinvoices sent before it was recorded — surfaces fall
       back to the issue date and say "Issued", never inventing a send. */
    ["invoices", "sent_at", "TEXT"],
    /* Issue #1209: line kind — 'hourly' (hours x rate) or 'fixed' (a flat
       charge: hours 0, rate 0, amount = the charge). Default keeps every
       existing line hourly. */
    ["invoice_items", "kind", "TEXT NOT NULL DEFAULT 'hourly'"],
  ] as const) {
    try { db.exec(`ALTER TABLE ${tbl} ADD COLUMN ${col} ${def}`); }
    catch { /* column already exists */ }
  }
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_public_token ON invoices(public_token)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_entries_invoice ON time_entries(invoice_id)");
  /* #996: the remaining hot-path indexes from the perf audit — projects by
     client (unbilled-span lookup, client delete), the invoice list's
     ordering, the Stripe webhook's payment-link match, the running-timer
     lookup that runs on every app page (partial: only open entries), and
     description suggestions (grouping). */
  db.exec("CREATE INDEX IF NOT EXISTS idx_projects_client ON projects(client_id)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_invoices_issue ON invoices(issue_date, id)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_invoices_plink ON invoices(stripe_payment_link_id)");
  db.exec("CREATE INDEX IF NOT EXISTS idx_entries_running ON time_entries(start_time) WHERE end_time IS NULL");
  db.exec("CREATE INDEX IF NOT EXISTS idx_entries_desc ON time_entries(description, start_time)");
  /* Issue #293: payment terms become a fixed option list. Migrate existing
     free-text values to enum keys. Idempotent — reruns only touch values
     that still aren't keys. */
  {
    const valid = ["due_on_receipt", "net_7", "net_15", "net_30", "net_45", "net_60", "pay_when_paid"];
    const toKey = (v: string): string => {
      const t = v.trim();
      if (valid.includes(t)) return t;
      if (/pay.when.paid/i.test(t)) return "pay_when_paid";
      const m = /^(\d+)$/.exec(t);
      if (m && valid.includes("net_" + m[1])) return "net_" + m[1];
      return "net_30";
    };
    for (const row of db.query("SELECT id, payment_terms FROM clients WHERE payment_terms IS NOT NULL").all() as { id: number; payment_terms: string }[]) {
      const k = toKey(row.payment_terms);
      if (k !== row.payment_terms) db.query("UPDATE clients SET payment_terms = ? WHERE id = ?").run(k, row.id);
    }
    const g = getMeta(db, "business_payment_terms");
    if (!g) setMeta(db, "business_payment_terms", "net_30");
    else if (!valid.includes(g.trim())) setMeta(db, "business_payment_terms", toKey(g));
  }
  /* Issue #203: client portal removed — drop the orphaned token column/index. */
  db.exec("DROP INDEX IF EXISTS idx_clients_portal_token");
  try { db.exec("ALTER TABLE clients DROP COLUMN portal_token"); }
  catch { /* column already gone */ }

  const ENTRY_SELECT = `
  SELECT e.id, e.project_id, e.description, e.start_time, e.end_time, e.invoice_id, e.billable, e.tz,
         p.name AS project_name, c.name AS client_name, c.color AS client_color, c.rate AS client_rate,
         i.number AS invoice_number, i.status AS invoice_status
  FROM time_entries e
  LEFT JOIN projects p ON p.id = e.project_id
  LEFT JOIN clients c ON c.id = p.client_id
  LEFT JOIN invoices i ON i.id = e.invoice_id`;

  const qRunning = db.query(`${ENTRY_SELECT} WHERE e.end_time IS NULL ORDER BY e.start_time DESC LIMIT 1`);
  const qOne = db.query(`${ENTRY_SELECT} WHERE e.id = ?`);
  const qRange = db.query(`${ENTRY_SELECT} WHERE e.start_time >= ? AND e.start_time < ? ORDER BY e.start_time DESC`);

  const qInvoice = db.query(
    `SELECT i.*, c.name AS client_name, c.color AS client_color,
            c.payment_terms AS client_payment_terms,
            c.email AS client_email, c.phone AS client_phone,
            c.website AS client_website, c.address AS client_address
   FROM invoices i LEFT JOIN clients c ON c.id = i.client_id WHERE i.id = ?`);
  const qInvoiceItems = db.query("SELECT * FROM invoice_items WHERE invoice_id = ? ORDER BY id");
  const qInvoices = db.query(
    `SELECT i.id, i.client_id, i.number, i.issue_date, i.due_date, i.status,
          i.tax_rate, i.paid_at, i.sent_at, i.period_from, i.period_to,
          c.name AS client_name, c.color AS client_color,
          c.payment_terms AS client_payment_terms,
          (SELECT p.name FROM time_entries e JOIN projects p ON p.id = e.project_id
            WHERE e.invoice_id = i.id AND e.project_id IS NOT NULL LIMIT 1) AS project_name,
          COALESCE((SELECT SUM(amount) FROM invoice_items WHERE invoice_id = i.id), 0) AS subtotal
   FROM invoices i LEFT JOIN clients c ON c.id = i.client_id ORDER BY i.issue_date DESC, i.id DESC`);

  const qRevenueRows = db.query(
    `SELECT i.id, i.number, i.due_date, i.status, i.tax_rate, i.issue_date, i.client_id,
          c.name AS client_name, c.color AS client_color,
          c.payment_terms AS client_payment_terms,
          COALESCE((SELECT SUM(amount) FROM invoice_items WHERE invoice_id = i.id), 0) AS subtotal
   FROM invoices i LEFT JOIN clients c ON c.id = i.client_id`);

  return {
    db,
    ENTRY_SELECT,
    qRunning, qOne, qRange, qInvoice, qInvoiceItems, qInvoices, qRevenueRows,
  };
}

export type DbBundle = ReturnType<typeof createDb>;

/* #233: tiny key/value helpers over the meta table (business profile, etc.). */
export function getMeta(db: Database, key: string): string {
  const row = db.query("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | null;
  return row?.value ?? "";
}

export function setMeta(db: Database, key: string, value: string): void {
  db.query("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run(key, value);
}
