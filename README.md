<div align="center">

<img src="docs/assets/readme-banner.webp" alt="zimer — timer → invoice" />

# Zimer

Self-hostable time tracker, from timer to invoice. One Bun server, one SQLite file; your data never leaves the machine.

[![runtime: bun](https://img.shields.io/badge/runtime-bun-1a1c1e?logo=bun&logoColor=white)](https://bun.sh)
[![ui: htmx](https://img.shields.io/badge/ui-htmx-1a1c1e?logo=htmx&logoColor=white)](https://htmx.org)
[![database: sqlite](https://img.shields.io/badge/database-sqlite-1a1c1e?logo=sqlite&logoColor=white)](https://sqlite.org)
[![license: Elastic 2.0](https://img.shields.io/badge/license-Elastic%202.0-1a1c1e)](license.txt)

<img src="docs/assets/screenshot-timer.png" alt="Zimer timer page" />

</div>

## Features

- **Timer**: one-tap start/stop with a description and project, next to today's entries and your today / week / unbilled totals.
- **Calendar**: a week grid in client colors. Drag to log, move, or resize time; on phones it becomes a day-by-day agenda.
- **Zinvoices**: pick a period, edit line items, move each one draft → sent → paid, and download a PDF with your logo and payment details. Sent Zinvoices are frozen snapshots.
- **Public links**: a read-only page per Zinvoice for your client, with an optional Stripe payment link.
- **Clients**: hours this month, unbilled, outstanding, and last tracked in one table; billing, projects, and contact details in each client's dialog.
- **Non-billable time** counts toward your day and week but never lands on a Zinvoice.
- **Time zones stick**: 8–5 worked in California still reads 8–5 when you open Zimer in Florida.
- **Your data**: one SQLite file, with full backup and CSV export from Settings.
- **Browser extension** for Chrome, Edge, and Brave. No build step.
- **Works on phones**, and checks a signed release feed for updates.

<details>
<summary><b>More screenshots</b> (fictional demo data; the app ships with a one-click sample workspace)</summary>

![Zimer calendar page](docs/assets/screenshot-calendar.png)
![Zimer Zinvoices page](docs/assets/screenshot-invoices.png)
![Zimer clients page](docs/assets/screenshot-clients.png)
![Zimer client dialog](docs/assets/screenshot-client-dialog.png)

<p>
  <img src="docs/assets/screenshot-mobile-timer.png" alt="Zimer timer on a phone" width="250" />
  <img src="docs/assets/screenshot-mobile-calendar.png" alt="Zimer calendar agenda on a phone" width="250" />
  <img src="docs/assets/screenshot-mobile-invoices.png" alt="Zimer Zinvoices on a phone" width="250" />
</p>

</details>

## Install

Needs [Bun](https://bun.sh), `curl`, `tar`, and `sha256sum`.

```sh
curl -fsSL https://invoices.tristonarmstrong.com/releases/install.sh | bash
```

Installs to `/opt/timekeep` (needs root; set `INSTALL_DIR` to change it). Re-run the same command to update; your data, token, and `start.sh` are kept.

Or run from source:

```sh
bun run dev   # http://127.0.0.1:3000
```

The first run prints your API token. Save it: the login page and the extension both need it.

## Config

| Var               | Default        | What                                                  |
|-------------------|----------------|-------------------------------------------------------|
| `PORT`            | `3000`         | HTTP port                                             |
| `HOST`            | `127.0.0.1`    | Bind address (localhost only by default)              |
| `DATA_DIR`        | `site/data`    | Where `timekeep.db` and the token live                |
| `TIMEKEEP_TOKEN`  | auto-generated | Shared secret for the API and login                   |
| `PUBLIC_BASE_URL` | request origin | Base URL for shared Zinvoice links (set behind a proxy) |
| `TZ`              | system zone    | When "today" and "this week" start                    |

If you host in a different time zone than you work in, set `TZ` (e.g. `TZ=America/Chicago`).

Back up `timekeep.db` in `DATA_DIR`; it's the entire app state.

Hosted, multi-account mode (`HOSTED=1`, Stripe billing, backups) is covered in [docs/hosted-ops.md](docs/hosted-ops.md).

## Browser extension

1. Open `chrome://extensions`, enable Developer mode, click **Load unpacked**, and pick the `extension/` folder.
2. Click the Zimer icon, enter your site URL (e.g. `http://localhost:3000`) and API token, then **Save**.

## Development

Bun only: no npm, npx, yarn, pnpm, or Docker.

```sh
bun run dev       # the app on :3000
bun run zandbox   # component workbench on :8935
bun test          # must pass with 0 failures
```

Start with [AGENTS.md](AGENTS.md) (rules and conventions), then:

- [DESIGN.md](DESIGN.md): the design system
- [PLAN.md](PLAN.md): architecture, data model, API contract
- [docs/workflow.md](docs/workflow.md): the issue → PR → merge process
- [CHANGELOG.md](CHANGELOG.md): release notes

## License

[Elastic License 2.0](license.txt) © 2026 Triston Armstrong

Source-available, not open source. You can use, copy, modify, and redistribute Zimer, but you may not offer it to third parties as a hosted or managed service, circumvent its license-key functionality, or remove its licensing and copyright notices.
