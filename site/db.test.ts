import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createDbAt } from "./db.ts";

function seededBundle() {
  const bundle = createDb(mkdtempSync(join(tmpdir(), "tk-db-")));
  const { db } = bundle;
  db.query("INSERT INTO clients (id, name, payment_terms) VALUES (1, 'Acme', 'net_15')").run();
  db.query(
    `INSERT INTO invoices (id, client_id, number, issue_date, due_date, status, tax_rate, notes,
       internal_notes, html_snapshot, pdf_snapshot, public_token, stripe_payment_link, paid_at, period_from, period_to)
     VALUES (1, 1, 'INV-0001', '2026-11-01', '2026-11-16', 'paid', 10, 'client note',
       'internal secret', '<html>frozen</html>', X'25504446', 'tok_secret', 'https://pay.example/x', '2026-11-10', '2026-10-19', '2026-10-30')`
  ).run();
  db.query("INSERT INTO invoice_items (invoice_id, description, hours, rate, amount) VALUES (1, 'Work', 2, 50, 100)").run();
  return bundle;
}

describe("invoice list query (#1293, slice of #992)", () => {
  test("list rows carry the columns list + API consumers read, with the item subtotal", () => {
    const { qInvoices } = seededBundle();
    const rows = qInvoices.all() as any[];
    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r.id).toBe(1);
    expect(r.client_id).toBe(1);
    expect(r.number).toBe("INV-0001");
    expect(r.issue_date).toBe("2026-11-01");
    expect(r.due_date).toBe("2026-11-16");
    expect(r.status).toBe("paid");
    expect(r.tax_rate).toBe(10);
    expect(r.paid_at).toBe("2026-11-10");
    expect(r.period_from).toBe("2026-10-19");
    expect(r.period_to).toBe("2026-10-30");
    expect(r.client_name).toBe("Acme");
    expect(r.client_payment_terms).toBe("net_15");
    expect("client_color" in r).toBe(true);
    expect("project_name" in r).toBe(true);
    expect(r.subtotal).toBe(100);
  });

  test("list rows do not load snapshots, internal notes, or tokens", () => {
    const { qInvoices } = seededBundle();
    const r = qInvoices.all()[0] as any;
    for (const col of ["html_snapshot", "pdf_snapshot", "internal_notes", "notes", "public_token", "stripe_payment_link", "stripe_payment_link_id", "paid_via_stripe", "template", "created_at"])
      expect(col in r).toBe(false);
  });

  test("the single-invoice query stays full-width for the detail view", () => {
    const { qInvoice } = seededBundle();
    const inv = qInvoice.get(1) as any;
    expect(inv.html_snapshot).toBe("<html>frozen</html>");
    expect(inv.internal_notes).toBe("internal secret");
    expect(inv.public_token).toBe("tok_secret");
    expect(inv.notes).toBe("client note");
    expect(inv.template).toBe("classic");
    expect(inv.stripe_payment_link).toBe("https://pay.example/x");
    expect(inv.pdf_snapshot).not.toBeNull();
  });
});

describe("entries-by-invoice index (slice of #996)", () => {
  test("time_entries(invoice_id) is indexed and the invoice lookup uses it", () => {
    const { db } = createDb(mkdtempSync(join(tmpdir(), "tk-db-")));
    const idx = db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_entries_invoice'").get();
    expect(idx).not.toBeNull();
    const plan = db.query("EXPLAIN QUERY PLAN SELECT * FROM time_entries WHERE invoice_id = ?").all(1) as { detail: string }[];
    expect(plan.map((r) => r.detail).join(" ")).toContain("idx_entries_invoice");
  });

  test("createDbAt (the hosted tenant path) carries the same index", () => {
    const { db } = createDbAt(join(mkdtempSync(join(tmpdir(), "tk-db-")), "tenant.db"));
    const idx = db.query("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_entries_invoice'").get();
    expect(idx).not.toBeNull();
  });
});

describe("hot-path indexes (slice of #996)", () => {
  const NAMES = ["idx_projects_client", "idx_invoices_issue", "idx_invoices_plink", "idx_entries_running", "idx_entries_desc"];
  test("all five indexes exist on a fresh DB", () => {
    const { db } = createDb(mkdtempSync(join(tmpdir(), "tk-db-")));
    const rows = db.query("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[];
    for (const n of NAMES) expect(rows.map((r) => r.name)).toContain(n);
  });

  test("createDbAt (the hosted tenant path) carries the same indexes", () => {
    const { db } = createDbAt(join(mkdtempSync(join(tmpdir(), "tk-db-")), "tenant.db"));
    const rows = db.query("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[];
    for (const n of NAMES) expect(rows.map((r) => r.name)).toContain(n);
  });

  test("an old-schema DB upgrades: ALTER-added columns land before the indexes that use them", () => {
    const path = join(mkdtempSync(join(tmpdir(), "tk-db-")), "old.db");
    const old = new Database(path, { create: true });
    old.exec(`CREATE TABLE clients (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#fb923c');
      CREATE TABLE projects (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, name TEXT NOT NULL);
      CREATE TABLE time_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, description TEXT NOT NULL DEFAULT '', start_time TEXT NOT NULL, end_time TEXT, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL, number TEXT NOT NULL UNIQUE, issue_date TEXT NOT NULL, due_date TEXT, status TEXT NOT NULL DEFAULT 'draft', tax_rate REAL NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')));
      CREATE TABLE invoice_items (id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE, description TEXT NOT NULL, hours REAL NOT NULL, rate REAL NOT NULL, amount REAL NOT NULL);`);
    old.close();
    const { db, qInvoices, qRunning } = createDbAt(path);
    const rows = db.query("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[];
    for (const n of NAMES) expect(rows.map((r) => r.name)).toContain(n);
    expect(qInvoices.all()).toEqual([]);
    expect(qRunning.get()).toBeNull();
  });

  test("the audited queries plan through their indexes", () => {
    const { db } = createDb(mkdtempSync(join(tmpdir(), "tk-db-")));
    const plan = (sql: string, ...args: any[]) =>
      (db.query(`EXPLAIN QUERY PLAN ${sql}`).all(...args) as { detail: string }[]).map((r) => r.detail).join(" ");
    expect(plan("SELECT * FROM projects WHERE client_id = ?", 1)).toContain("idx_projects_client");
    expect(plan("SELECT * FROM invoices ORDER BY issue_date DESC, id DESC")).toContain("idx_invoices_issue");
    expect(plan("SELECT id FROM invoices WHERE stripe_payment_link_id = ?", "plink_x")).toContain("idx_invoices_plink");
    expect(plan("SELECT * FROM time_entries WHERE end_time IS NULL ORDER BY start_time DESC LIMIT 1")).toContain("idx_entries_running");
    expect(plan("SELECT description, MAX(start_time) FROM time_entries GROUP BY description")).toContain("idx_entries_desc");
  });
});

describe("sqlite busy timeout (#1319, slice of #996)", () => {
  test("tenant DB is created with a 5000ms busy timeout", () => {
    const { db } = createDb(mkdtempSync(join(tmpdir(), "tk-db-")));
    const row = db.query("PRAGMA busy_timeout").get() as { timeout: number };
    expect(row.timeout).toBe(5000);
  });
});

describe("sqlite pragma profile (#996)", () => {
  test("tenant DB uses NORMAL sync, an 8000 KiB cache, and in-memory temp storage", () => {
    const { db } = createDb(mkdtempSync(join(tmpdir(), "tk-db-")));
    const sync = db.query("PRAGMA synchronous").get() as { synchronous: number };
    expect(sync.synchronous).toBe(1);
    const cache = db.query("PRAGMA cache_size").get() as { cache_size: number };
    expect(cache.cache_size).toBe(-8000);
    const temp = db.query("PRAGMA temp_store").get() as { temp_store: number };
    expect(temp.temp_store).toBe(2);
  });

  test("createDbAt (the hosted tenant path) carries the same profile", () => {
    const { db } = createDbAt(join(mkdtempSync(join(tmpdir(), "tk-db-")), "tenant.db"));
    const sync = db.query("PRAGMA synchronous").get() as { synchronous: number };
    expect(sync.synchronous).toBe(1);
    const cache = db.query("PRAGMA cache_size").get() as { cache_size: number };
    expect(cache.cache_size).toBe(-8000);
    const temp = db.query("PRAGMA temp_store").get() as { temp_store: number };
    expect(temp.temp_store).toBe(2);
  });
});
