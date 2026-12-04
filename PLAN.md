# Timekeep — Plan

Self-hostable Toggl replacement. You own the server, you own the data (one SQLite file).
MVP goal: **start tracking time from the extension or the site, and see it on a calendar.**

## Architecture

```
┌──────────────────┐      JSON + Bearer token      ┌─────────────────────────┐
│ Browser extension │ ◄──────────────────────────► │ Site (Bun)              │
│ Manifest V3       │                               │  · REST API (JSON)      │
│ vanilla JS,       │      cookie session           │  · HTMX pages (HTML)    │
│ no build step     │ ◄──────────────────────────► │  · SQLite (bun:sqlite)  │
└──────────────────┘                               └─────────────────────────┘
```

One deployment: `bun server.ts` + one `timekeep.db` file. The extension points at
whatever URL you self-host (localhost, home server, VPS — runtime host permission).

## Tech choices

| Piece     | Choice                        | Why                                                        |
|-----------|-------------------------------|------------------------------------------------------------|
| Site      | **Bun** (`Bun.serve`)         | Runtime + server + SQLite driver in one binary, zero deps |
| UI        | **HTMX** (CDN)                | Server-rendered HTML partials, no frontend build          |
| DB        | **bun:sqlite** (WAL mode)     | Single file, zero config, survives restarts                |
| Extension | **Vanilla JS, Manifest V3**   | Lightest option: no bundler, no framework, load unpacked   |
| Auth      | Shared token                  | `TIMEKEEP_TOKEN` env or auto-generated; Bearer for API, HttpOnly cookie for pages |

## Data model

- `clients(id, name, color, rate)` — e.g. BYTEBOT, Upwork clients; `rate` = default hourly $
- `projects(id, client_id, name)`
- `time_entries(id, project_id, description, start_time, end_time, invoice_id)` — `end_time NULL` = running; `invoice_id` marks billed entries
- `invoices(id, client_id, number UNIQUE, issue_date, due_date, status, tax_rate, notes, template)` — status: draft → sent → paid; `template` picks the PDF/HTML render (classic default); `stripe_payment_link` holds the Stripe payment URL; `paid_via_stripe` flags webhook-paid invoices
- `invoice_items(id, invoice_id, description, hours, rate, amount, kind)` — snapshot at creation so sent invoices never change; `kind` is `hourly` or `fixed` (flat charge: hours 0, rate 0, amount = the charge)
- `client_charges(id, client_id, description, amount)` — recurring flat charges, pre-filled as fixed lines on every new Zinvoice for that client (#1209)

## API contract (all under `/api`, Bearer token)

- `GET /api/status` → `{ running: entry | null }`; while a timer runs, the entry also carries `client_rate` (null when the entry has no client) and the payload adds `today_seconds` — tracked seconds in the caller's day window (`?from=ISO&to=ISO`, #255-style; the server's day when absent/invalid)
- `POST /api/timer/start` `{ description?, project_id? }` → `201 entry` (`409` if one running)
- `POST /api/timer/stop` → `200 entry` (`404` if none running)
- `GET /api/entries?from=ISO&to=ISO` → `entry[]` (each with `duration_seconds`)
- `PATCH /api/entries/:id` `{ description?, project_id?, start_time?, end_time? }` — 409 `{ error }` if the new times overlap another entry (#1581); an edit that keeps the times is never refused
- `DELETE /api/entries/:id` → `204`
- `GET/POST /api/clients`, `DELETE /api/clients/:id`
- `GET/POST /api/projects`, `DELETE /api/projects/:id`
- `GET /api/invoices` → `invoice[]` (each with `subtotal`, `total`)
- `POST /api/invoices` `{ client_id, from, to, rate?, number?, issue_date?, due_date?, tax_rate?, notes? }`
  or `{ items: [{ description, hours, rate, entry_ids? } | { kind: "fixed", description, amount }] }` → `201 invoice` with items + totals.
  The from/to form also adds the client's recurring charges as fixed lines.
- `GET /api/invoices/:id` → invoice with items, `subtotal`, `tax`, `total`
- `PATCH /api/invoices/:id` `{ status }` — forward only: draft → sent → paid
- `DELETE /api/invoices/:id` → `204` (drafts only; entries become unbilled again)

Entry shape: `{ id, project_id, description, start_time, end_time, duration_seconds,
project_name, client_name, client_color }`.

## Pages (HTMX, cookie session)

- `/` — dashboard: timer card (start/stop) + today's entries
- `/calendar` — week view (Mon–Sun), entries per day, day/week totals, prev/next week
- `/entries/:id/edit` — fix a description, project, or times after the fact
- `/manage` — clients & projects CRUD (clients carry a default hourly rate)
- `/invoices` — invoice list with status pills, outstanding total
- `/invoices/new` — pick client + date range → preview unbilled entries grouped by project → edit line items → create
- `/invoices/:id` — invoice detail with PDF download, mark sent → paid, delete drafts
- `/login` — paste the token once, get a session cookie

## Milestones

- **M0 — scaffold (this commit):** repo, plan, running site, loadable extension,
  start/stop round-trips end to end.
- **M1 — trackable:** calendar week view polished, entry editing solid, extension
  shows running timer reliably. → *"ready to start tracking time on a calendar."*
- **M2 — useful:** per-client/project weekly reports, CSV export, extension badge
  shows running state, keyboard shortcut to start/stop.
- **M3 — billable:** invoicing MVP — clients get hourly rates, unbilled entries
  group into line items by project, invoices go draft → sent → paid, PDF download
  generated server-side by a hand-rolled zero-dependency writer, full JSON API.
  → *"ready to bill a client from tracked time."*
- **M4 — later, maybe:** multi-user, PWA/mobile, idle detection.

## Non-goals for MVP

Teams, native mobile apps, desktop apps, idle detection,
screenshot monitoring (never). Email sending is out —
download the PDF and send it yourself.

## Self-hosting

```sh
cd site
bun server.ts            # -> http://localhost:3000, token printed on first run
```

`PORT`, `DATA_DIR`, `TIMEKEEP_TOKEN` env vars. For a server: run under systemd
(or `docker` later), put Caddy/nginx in front for HTTPS, point the extension at
your URL. Back up `data/timekeep.db` — that's everything.

## Code structure

`site/server.ts` is a thin bootstrap (~115 lines): env, database, domain wiring,
then route dispatch (`handleApi` → `handleWeb` → 404). Everything else is a
module with an explicit dependency interface:

- `site/lib/` — leaf utilities: `format`, `icons`, `types`, `http`, `auth`,
  `revenue`, `recurring`, `budgets`, `demo`, `domain` (shared invoice/estimate/
  token/Stripe helpers via `createDomain`)
- `site/views/` — page fragments: `layout`, `public`, `timer`, `calendar`,
  `manage`, `invoices`, `estimates` (each a `createXViews(deps)` factory)
- `site/routes/` — `api` (`createApiRouter` → `handleApi`) and `web`
  (`createWebRouter` → `handleWeb`)
