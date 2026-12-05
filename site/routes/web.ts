/** Web routes: static files, login/logout, public invoice pages,
 *  and every authenticated page and form action (timer, calendar, manage,
 *  invoices, CSV export, backup, demo data).
 *  Returns null when nothing matched so the caller can fall through. */

import { entryDay, entryZone, hmOf, onWallDays, tzFromCookie, validTz, wallDayParam, wallParts, widenedWindow, ymdOf, zoneDay, type WallDay } from "../lib/wall.ts";
import { INVOICE_ZONE } from "../lib/domain.ts";
import { join, normalize, sep } from "node:path";
import type { Database, Statement } from "bun:sqlite";
import { addDays, clientColor, clientDay, csvCell, entryIsLocked, isPaymentTermsKey, round2, termsDays, termsKey, todayStr, validYmd } from "../lib/format.ts";
import type { Entry, Invoice, InvoiceItem } from "../lib/types.ts";
import type { ClientSel } from "../views/manage.ts"; /* #367 */
import type { PdfInvoice } from "../pdf.ts";
import { getMeta, setMeta } from "../db.ts";
import { clientIp, hxTrigger, originMatches, secureCookieAttr } from "../lib/http.ts";
import { createRateLimiter } from "../lib/ratelimit.ts";
import { loadChangelog } from "../lib/changelog.ts"; /* #303 */
import { licenseTerms } from "../lib/license-terms.ts"; /* #341 */
import { updateSectionHtml, checkForUpdates, updateStatusHtml } from "../lib/updates.ts"; /* #340 */
import { APPEARANCES, THEMES, themeCss, themeKey } from "../lib/theme.ts"; /* #884, light mode */
import type { AccountsDb } from "../lib/accounts.ts"; /* #732 */
import { findTenantByPublicToken } from "../lib/tenants.ts"; /* #741 */
import { countProofs, deleteProof, getProof, insertProof, listProofs, sanitizeFilename, validateProofFile, PROOF_MAX_BYTES, PROOF_MAX_PER_INVOICE } from "../lib/payment_proofs.ts"; /* #956 */
import { servedVersion, staticUrl } from "../lib/static-assets.ts"; /* #993 */
import { billableFromForm, endAfterStart, entryFormTimes, entryLinkable, existingClientId, existingProjectId, normalizeEntryTimestamp, nonNegativeRate, stopEndTime, validDayBounds } from "./api.ts"; /* #1434, #1442, #1450, #1452, #1462, #1464, #1516 */
import { OVERLAP_MESSAGE, overlappingEntry, timesChanged } from "../lib/overlap.ts"; /* #1581 */
import { textField } from "../ui/field.ts";
import { card } from "../ui/card.ts";
import { settingsDataList, settingsDataRow, settingsSection } from "../ui/settings-section.ts";
import { button, linkButton } from "../ui/button.ts";
import { inlineAlert } from "../ui/alert.ts";

/* #733: everything derived from one tenant's SQLite bundle. Resolved per
   request from the session (session → user → tenant tree, cached by user
   id); self-host resolves the single global bundle, so behavior there is
   unchanged. */
export interface WebTenant {
  db: Database;
  dbPath: string; /* tenant's timekeep.db file — /backup downloads exactly this */
  qRunning: Statement;
  qOne: Statement;
  qRange: Statement;
  qInvoice: Statement;
  qInvoices: Statement;
  notFoundPage: (authed: boolean) => string;
  errorPage: (authed: boolean) => string;
  dashboardPage: () => string;
  timerPartial: () => string;
  todayPartial: (from?: string, to?: string, wall?: WallDay) => string;
  todayStatsPartial: (from?: string, to?: string, weekFrom?: string, weekTo?: string, wall?: WallDay) => string;
  calendarPage: (q?: { view?: string; day?: string; week?: string }) => string;
  calDays: (from?: string, n?: string, tz?: string) => string | null; /* #1579 */
  calWeek: (week?: string, tz?: string) => string; /* #1579 */
  editPage: (id: number) => string | null;
  editEntryDialog: (id: number) => string | null; /* #903 */
  managePage: () => string;
  clientSelection: (raw: string | null) => ClientSel | null;
  clientDialogBody: (sel: ClientSel) => string;
  clientDialogProjects: (sel: ClientSel, error?: string) => string;
  clientDialogCharges: (clientId: number, error?: string) => string; /* #1209 */
  manageListsOob: () => string;
  bizProfileSection: () => string;
  dailyTargetSection: () => string; /* #908 */
  dailyTargetControl: () => string;
  preferencesSection: () => string;
  clientSettingsForm: (c: any, error?: string) => string; /* #630 */
  settingsPage: (body: string) => string; /* #693 */
  themeSectionHtml: () => string; /* #884 */
  themeDotsHtml: () => string;
  appearanceControlHtml: () => string; /* light mode */
  invoicesPage: (selected: (Invoice & { items: InvoiceItem[] }) | null, origin: string, filters?: { status?: string; q?: string }, tz?: string | null) => string;
  invoiceNewPage: (p: any, preview?: any) => string;
  defaultNewInvParams: (today?: string) => any;
  invoiceStep2: (p: any, preview?: any) => string;
  invoiceDetailBody: (inv: Invoice & { items: InvoiceItem[] }, origin: string, tz?: string | null) => string;
  invoiceListOob: (selectedId: number) => string; /* #364 */
  invoiceListRegion: (filters?: { status?: string; q?: string }) => string;
  invoiceDoc: (inv: Invoice & { items: InvoiceItem[] }) => string;
  publicInvoicePage: (inv: Invoice & { items: InvoiceItem[] }, origin: string, tokenPath: string) => string;
  getInvoice: (id: number) => (Invoice & { items: InvoiceItem[] }) | null;
  invoiceTotals: (items: InvoiceItem[], taxRate: number) => { subtotal: number; tax: number; total: number };
  nextInvoiceNumber: () => string;
  stripeLinkFor: (id: number) => Promise<{ url?: string; error?: string; status?: number }>;
  unbilledEntries: (clientId: number, from: string, to: string) => any[];
  groupToLineItems: (entries: any[], rate: number) => any[];
  clientRestFrom: (clientId: number) => string | null;
  clientCharges: (clientId: number) => import("../lib/types.ts").ClientCharge[]; /* #1209 */
  ensurePublicToken: (id: number) => string;
  getPublicToken: (id: number) => string | null;
  mintPublicToken: (id: number) => string;
  invoicePdfInput: (inv: Invoice & { items: InvoiceItem[] }, origin: string) => PdfInvoice; /* #301 */
  freezeInvoiceSnapshots: (id: number, origin: string) => void; /* #301 */
}

/** #912: the CSRF rejection page — minimal public chrome, no app nav leaked. */
function csrfBlockedPage(): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#08090a">
  <meta name="robots" content="noindex">
  <title>Request blocked · Zimer</title>
  <link rel="stylesheet" href="${staticUrl("style.css")}">
  <link rel="icon" type="image/png" sizes="32x32" href="${staticUrl("favicon-32.png")}"><link rel="apple-touch-icon" href="${staticUrl("alien-180.png")}"></head>
  <body><main class="login">
  ${card({ content: `<h1 class="ui-page-title" style="margin-top:0">Request blocked</h1>
  <p class="muted">This action was refused because it didn't come from the app itself. If you reached this page from inside Zimer, please try again.</p>` })}
  </main></body></html>`;
}

export interface WebDeps {
  /* #733: per-request tenant resolution. Null = hosted mode with no session
     (public paths only); self-host always returns the global tree. */
  getTenant: (req: Request) => WebTenant | null;
  STATIC_DIR: string;
  TOKEN: string;
  authedPage: (req: Request, token: string) => boolean;
  tokensEqual: (a: string, b: string) => boolean;
  html: (body: string, status?: number, extra?: Record<string, string>) => Response;
  json: (data: unknown, status?: number) => Response;
  isHtmx: (req: Request) => boolean;
  csvResponse: (filename: string, rows: string[][]) => Response;
  shareOrigin: (req: Request) => string;
  PORT: number;
  loginPage: (error?: string) => string;
  signupPage: (error?: string) => string; /* #732 */
  hostedLoginPage: (error?: string) => string; /* #732 */
  HOSTED: boolean; /* #732 */
  accounts: AccountsDb | null; /* #732 */

  changelogPage: (entries: import("../lib/changelog.ts").ChangelogEntry[], origin: string) => string;
  termsPage: (sections: import("../lib/license-terms.ts").TermsSection[], origin: string) => string; /* #341 */
  privacyPage: (origin: string) => string; /* #730 */
  noSuchInvoicePage: () => string;
  rateLimitPage: () => string;
  /* #733: public-chrome 404/500 for the pre-auth paths — no tenant, no app
     layout. The tenant tree carries the authed (app-layout) variants. */
  notFoundPage: (authed: boolean) => string;
  errorPage: (authed: boolean) => string;
  invoicePdf: (inv: PdfInvoice) => Uint8Array;
  stripeConfigured: () => boolean;
  workspaceEmpty: (db: Database) => boolean;
  demoIds: (db: Database) => number[];
  seedDemoData: (db: Database) => void;
  removeDemoData: (db: Database) => void;
  entryToJson: (e: Entry) => any;
  /* #736: hosted subscription gate — true when the request's session user
     is authenticated but past entitlement. Optional so older callers keep
     compiling; server.ts always passes it in hosted mode. */
  inactiveAuthedUser?: (req: Request) => boolean;
  /* #1121: hosted Billing section for the settings body; absent on
     self-host, where the route renders no billing section. */
  billingSectionHtml?: (req: Request) => string;
  /* #741: hosted cross-tenant public-invoice routing. When set (hosted),
     /i/:token resolves by scanning the tenant DBs instead of using the
     session tenant; self-host never sets them. */
  dataDir?: string;
  tenantById?: (userId: number) => WebTenant | null;
}

export function createWebRouter(deps: WebDeps) {
  const {
    getTenant, STATIC_DIR, TOKEN, authedPage, tokensEqual, html, json, csvResponse, isHtmx,
    shareOrigin, PORT, loginPage, signupPage, hostedLoginPage, HOSTED, accounts,
    changelogPage, termsPage, privacyPage, noSuchInvoicePage, rateLimitPage,
    notFoundPage: publicNotFound, errorPage: publicError,
    invoicePdf, stripeConfigured, billingSectionHtml,
    workspaceEmpty, demoIds, seedDemoData, removeDemoData, entryToJson,
    inactiveAuthedUser, /* #736 */
    dataDir, tenantById, /* #741 */
  } = deps;
  /** #1581: 409 for a time that lands on another entry — a toast for htmx
      callers (the timer's edit dialog), the plain message otherwise (the
      calendar reads it into its dialog). */
  const overlapResponse = (req: Request) => new Response(OVERLAP_MESSAGE, {
    status: 409,
    headers: isHtmx(req) ? { "HX-Trigger": hxTrigger({ "tk-toast": OVERLAP_MESSAGE }) } : {},
  });

  /* #308: rate limits for the public surface — in-memory, per client IP.
     A page view pulls ~4 subrequests (html, css, logo). */
  const invoiceLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });
  const loginLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 10 });
  /* #987: password-change attempts are throttled per user, like logins
     are per IP (#308) — a held session must not become an offline-speed
     guessing oracle for the account password. */
  const passwordLimiter = createRateLimiter({ windowMs: 5 * 60_000, max: 10 });

  /* #732: page auth in hosted mode is a valid account session; self-host
     keeps the single shared token. */
  const pageAuthed = (req: Request): boolean =>
    HOSTED ? accounts!.sessionUserFromRequest(req) !== null : authedPage(req, TOKEN);

  /** Serve a web request, or null when the path is not a web route. */
  async function handleWeb(req: Request, url: URL, path: string, method: string): Promise<Response | null> {
        /* #912: CSRF — mutating web routes are same-origin only. The request's
           Origin (or Referer) must name this host; a forged cross-site request
           carries the attacker's origin and is rejected before anything else
           runs. /api/* and /billing/* are dispatched before handleWeb and are
           exempt here (Bearer tokens / Stripe signatures aren't forgeable). */
        if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && !originMatches(req)) {
          return html(csrfBlockedPage(), 403);
        }
        /* #733: resolve this request's tenant up front. Null = hosted mode
           with no session — only the public paths below may run. Self-host
           always resolves the single global tree. */
        const tenant = getTenant(req);
        /* Pre-auth paths render through the tenant when there is one, else
           the pure public-chrome pages (no app layout, no tenant reads). */
        const pages = tenant ?? { notFoundPage: publicNotFound, errorPage: publicError };
        /* static + login (no auth) */
        if (path.startsWith("/static/")) {
          const p = normalize(join(STATIC_DIR, path.slice("/static/".length)));
          if (!p.startsWith(STATIC_DIR + sep) && p !== STATIC_DIR) return new Response("Forbidden", { status: 403 });
          if (/\.test\.[^/]+$/i.test(path)) return html(pages.notFoundPage(authedPage(req, TOKEN)), 404);
          const f = Bun.file(p);
          if (!(await f.exists())) return html(pages.notFoundPage(authedPage(req, TOKEN)), 404);
          /* #374/#993: unversioned URLs revalidate every load (ETag from
             size+mtime; If-None-Match gets a 304 carrying the same ETag and
             Cache-Control the 200 would) so a deploy's new CSS/JS always
             reaches clients. A ?v= carrying the file's current content
             hash is content-addressed: serve it immutable. */
          const etag = `"${f.size.toString(36)}-${Math.floor(f.lastModified).toString(36)}"`;
          const v = url.searchParams.get("v");
          const cacheControl = v && v === servedVersion(p)
            ? "public, max-age=31536000, immutable"
            : "public, no-cache";
          if (req.headers.get("if-none-match") === etag) {
            return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": cacheControl } });
          }
          return new Response(f, { headers: { ETag: etag, "Cache-Control": cacheControl } });
        }
        if (path === "/login") {
          if (method === "GET") {
            /* #379: already logged in — bounce to the timer. */
            if (pageAuthed(req)) {
              return new Response(null, { status: 302, headers: { Location: "/" } });
            }
            return html(HOSTED ? hostedLoginPage() : loginPage());
          }
          if (method === "POST") {
            /* #308: slow down credential brute-forcing. */
            const rl = loginLimiter.check(clientIp(req));
            if (!rl.allowed) {
              return html(rateLimitPage(), 429, { "Retry-After": String(rl.retryAfterSec) });
            }
            const form = await req.formData();
            if (HOSTED) {
              /* #732: email + password against the accounts control plane. */
              const { token, error } = await accounts!.login(
                String(form.get("email") || ""),
                String(form.get("password") || "")
              );
              if (token) {
                return new Response(null, {
                  status: 302,
                  headers: { Location: "/", "Set-Cookie": accounts!.sessionCookie(req, token) },
                });
              }
              return html(hostedLoginPage(error), 401);
            }
            if (tokensEqual(String(form.get("token") || ""), TOKEN)) {
              return new Response(null, {
                status: 302,
                headers: {
                  Location: "/",
                  "Set-Cookie": `tk=${encodeURIComponent(TOKEN)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=31536000${secureCookieAttr(req)}`,
                },
              });
            }
            return html(loginPage("Wrong token."), 401);
          }
        }
        /* #732: hosted signup — 404 in self-host mode. */
        if (HOSTED && path === "/signup") {
          if (method === "GET") {
            if (pageAuthed(req)) {
              return new Response(null, { status: 302, headers: { Location: "/" } });
            }
            return html(signupPage());
          }
          if (method === "POST") {
            const rl = loginLimiter.check(clientIp(req));
            if (!rl.allowed) {
              return html(rateLimitPage(), 429, { "Retry-After": String(rl.retryAfterSec) });
            }
            const form = await req.formData();
            const { user, error } = await accounts!.signup(
              String(form.get("email") || ""),
              String(form.get("password") || "")
            );
            if (user) {
              const token = accounts!.createSession(user.id);
              const cookie = accounts!.sessionCookie(req, token);
              /* #791: no card up front — the 14-day trial starts the moment
                 the account exists (local trial grant + billing wall at
                 expiry). Signup drops straight into the app; Stripe only
                 enters at the billing wall, after the user has felt the
                 product. */
              return new Response(null, {
                status: 302,
                headers: { Location: "/", "Set-Cookie": cookie },
              });
            }
            return html(signupPage(error), 400);
          }
        }
        /* #912: logout is POST-only — a GET logout is CSRF-able via an <img>
           tag, and a forged click logs the victim out of their own app. */
        if (path === "/logout" && method === "POST") {
          if (HOSTED) {
            /* #732 */
            const t = accounts!.sessionTokenFromRequest(req);
            if (t) accounts!.destroySession(t);
            return new Response(null, {
              status: 302,
              headers: { Location: "/login?logged_out=1", "Set-Cookie": accounts!.clearSessionCookie(req) },
            });
          }
          return new Response(null, {
            status: 302,
            headers: { Location: "/login?logged_out=1", "Set-Cookie": `tk=; HttpOnly; Path=/; Max-Age=0${secureCookieAttr(req)}` },
          });
        }
        if (path === "/logout") {
          return new Response(null, { status: 405, headers: { Allow: "POST" } });
        }

        /* #730: health check for external uptime monitoring. No auth, no rate
           limit — monitoring services hit this every few minutes, and it
           must answer even when the app is otherwise idle. */
        if (path === "/health" && method === "GET") {
          /* #989: ok only — version, backup timestamps, and tenant counts
             are reconnaissance, and freshness enumeration cost a directory
             scan per hit. backupFreshness() remains for internal use. */
          return json({ ok: true });
        }

        /* #1050: crawler files — hosted is the public site; self-hosted
           serves only the invoice surface, so it disallows everything. */
        if (path === "/robots.txt" && method === "GET") {
          const body = HOSTED
            ? `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${shareOrigin(req)}/sitemap.xml\n`
            : "User-agent: *\nDisallow: /\n";
          return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
        if (path === "/sitemap.xml" && method === "GET" && HOSTED) {
          const origin = shareOrigin(req);
          const entries = await loadChangelog();
          const latest = entries.reduce((m, e) => (/^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.date > m ? e.date : m), "");
          const urls = [`  <url><loc>${origin}/</loc></url>`];
          if (latest) urls.push(`  <url><loc>${origin}/changelog</loc><lastmod>${latest}</lastmod></url>`);
          urls.push(`  <url><loc>${origin}/terms</loc></url>`);
          urls.push(`  <url><loc>${origin}/privacy</loc></url>`);
          return new Response(
            `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
            { headers: { "Content-Type": "application/xml; charset=utf-8" } });
        }

        /* #1050: the content pages below are indexable only on the hosted
           marketing site; the self-hosted instance serves them on the
           invoice domain, where they stay noindexed by header. */
        const pubRobots = HOSTED ? {} : { "X-Robots-Tag": "noindex" };

        /* #341: public terms page — no auth, same rate limit as the public
           invoice surface. */
        if (path === "/terms" && method === "GET") {
          const rl = invoiceLimiter.check(clientIp(req));
          if (!rl.allowed) {
            return html(rateLimitPage(), 429, { "Retry-After": String(rl.retryAfterSec) });
          }
          return html(termsPage(licenseTerms(), shareOrigin(req)), 200, pubRobots);
        }

        /* #730: public privacy policy — no auth, same rate limit and chrome
           as /terms. */
        if (path === "/privacy" && method === "GET") {
          const rl = invoiceLimiter.check(clientIp(req));
          if (!rl.allowed) {
            return html(rateLimitPage(), 429, { "Retry-After": String(rl.retryAfterSec) });
          }
          return html(privacyPage(shareOrigin(req)), 200, pubRobots);
        }

        /* #303: public changelog — no auth, same rate limit as the public
           invoice surface. Linked from the public invoice footer. */
        if (path === "/changelog" && method === "GET") {
          const rl = invoiceLimiter.check(clientIp(req));
          if (!rl.allowed) {
            return html(rateLimitPage(), 429, { "Retry-After": String(rl.retryAfterSec) });
          }
          return html(changelogPage(await loadChangelog(), shareOrigin(req)), 200, pubRobots);
        }

        /* Public client invoice page: no auth, read-only. The token is a
           credential — it is never logged, and unknown tokens 404. */

        const pub = path.match(/^\/i\/([A-Za-z0-9_-]{16,64})$/);
        if (pub && method === "GET") {
          /* #308: rate-limit before the DB lookup. */
          const rl = invoiceLimiter.check(clientIp(req));
          if (!rl.allowed) {
            return html(rateLimitPage(), 429, { "Retry-After": String(rl.retryAfterSec) });
          }
          /* #741: hosted public links carry no session — route the token to
             its tenant by scanning the tenant DBs (no routing map in the
             control plane). The token is a credential: never logged. In
             self-host the session/singleton tenant serves as before. */
          let t = tenant;
          if (HOSTED && dataDir && tenantById) {
            const userId = findTenantByPublicToken(dataDir, pub[1]);
            t = userId !== null ? tenantById(userId) : null;
          }
          if (!t) return html(noSuchInvoicePage(), 404);
          const idRow = t.db.query("SELECT id FROM invoices WHERE public_token = ?").get(pub[1]) as { id: number } | null;
          const inv = idRow ? t.getInvoice(idRow.id) : null;
          return inv ? html(t.publicInvoicePage(inv, shareOrigin(req), `/i/${pub[1]}`)) : html(noSuchInvoicePage(), 404);
        }
        /* #1291: PDF download for the client holding the link — same token
           lookup, rate limit and tenant routing as the page above. Fresh
           PDF from current data, like the authed download (#609): no stored
           snapshot is served. */
        const pubPdf = path.match(/^\/i\/([A-Za-z0-9_-]{16,64})\.pdf$/);
        if (pubPdf && method === "GET") {
          const rl = invoiceLimiter.check(clientIp(req));
          if (!rl.allowed) {
            return html(rateLimitPage(), 429, { "Retry-After": String(rl.retryAfterSec) });
          }
          let t = tenant;
          if (HOSTED && dataDir && tenantById) {
            const userId = findTenantByPublicToken(dataDir, pubPdf[1]);
            t = userId !== null ? tenantById(userId) : null;
          }
          if (!t) return html(noSuchInvoicePage(), 404);
          const idRow = t.db.query("SELECT id FROM invoices WHERE public_token = ?").get(pubPdf[1]) as { id: number } | null;
          const inv = idRow ? t.getInvoice(idRow.id) : null;
          /* The PDF embeds the invoice's current public token as its pay
             link — never serve one minted for a rotated/revoked token. */
          if (!inv || inv.public_token !== pubPdf[1]) return html(noSuchInvoicePage(), 404);
          const pdf = invoicePdf(t.invoicePdfInput(inv, shareOrigin(req)));
          const filename = inv.number.replace(/[^A-Za-z0-9._-]+/g, "_") + ".pdf";
          return new Response(pdf, {
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition": `attachment; filename="${filename}"`,
              "Cache-Control": "private, no-store",
            },
          });
        }
        /* Malformed /i/ paths (too short, bad chars): same dead-end. */
        if (method === "GET" && (path === "/i" || path === "/i/" || path.startsWith("/i/"))) {
          return html(noSuchInvoicePage(), 404);
        }

        /* ---- JSON API is handled by routes/api.ts via handleApi; web routes continue below. ---- */

        /* #1060: public-surface dead ends. A trailing slash on a public
           page canonicalizes to the slashless URL instead of falling into
           the login bounce below, and a logged-out request for a path no
           app route owns gets the public 404 rather than a login redirect.
           Paths the app owns keep bouncing to /login, so a bookmarked app
           page still lands on sign-in. */
        if ((method === "GET" || method === "HEAD") && path.length > 1 && path.endsWith("/")) {
          const trimmed = path.slice(0, -1);
          const slashPages = HOSTED
            ? ["/changelog", "/terms", "/privacy", "/login", "/signup"]
            : ["/changelog", "/terms", "/privacy", "/login"];
          if (slashPages.includes(trimmed)) {
            return new Response(null, { status: 301, headers: { Location: trimmed + url.search } });
          }
        }
        if ((method === "GET" || method === "HEAD") && !pageAuthed(req)) {
          const first = path.split("/")[1] ?? "";
          const appSegments = ["", "partial", "timer", "calendar", "entries", "demo", "backup", "export", "manage", "business-profile", "daily-target", "settings", "check-updates", "clients", "projects", "invoices", "api", "billing"];
          if (!appSegments.includes(first)) {
            return html(pages.notFoundPage(authedPage(req, TOKEN)), 404);
          }
        }

        /* ---- pages ---- */
        try {
          /* #1593: an HTMX request must not get the 302 — the XHR follows
             it and HTMX swaps the login page into whatever region the
             request was feeding. 401 + HX-Redirect makes HTMX navigate
             the whole page to sign-in instead. Plain requests keep 302. */
          const loginBounce = () =>
            isHtmx(req)
              ? new Response(null, { status: 401, headers: { "HX-Redirect": "/login" } })
              : new Response(null, { status: 302, headers: { Location: "/login" } });
          if (!pageAuthed(req)) return loginBounce();
          /* #733: the session gate above guarantees a tenant in hosted mode
             (session → user → tenant tree); self-host always has one. */
          if (!tenant) return loginBounce();
          /* #736: hosted subscription gate — a session user past entitlement
             302s to the billing wall. The auth/billing/legal/pricing/health
             surface is all handled above (before this section), and /billing
             is served by the billing router, so nothing allowlisted is
             reachable from here; everything else redirects. Self-host never
             gates. */
          if (HOSTED && inactiveAuthedUser && inactiveAuthedUser(req)) {
            /* #1595: same failure as the login bounce above — an HTMX
               request follows the 302 and swaps the billing wall into
               whatever region it was feeding. 401 + HX-Redirect makes
               HTMX navigate the whole page instead. */
            return isHtmx(req)
              ? new Response(null, { status: 401, headers: { "HX-Redirect": "/billing" } })
              : new Response(null, { status: 302, headers: { Location: "/billing" } });
          }
          const {
            db, dbPath, qRunning, qOne, qRange, qInvoice, qInvoices,
            notFoundPage, errorPage,
            dashboardPage, timerPartial, todayPartial, todayStatsPartial, calDays, calWeek,
            calendarPage, editPage, editEntryDialog, managePage, clientSelection, clientDialogBody, clientDialogProjects, clientDialogCharges, manageListsOob, bizProfileSection, dailyTargetSection, dailyTargetControl, preferencesSection, clientSettingsForm, settingsPage, themeSectionHtml, themeDotsHtml, appearanceControlHtml, invoicesPage, invoiceNewPage, invoiceListRegion,
            defaultNewInvParams, invoiceStep2, invoiceDetailBody, invoiceListOob, invoiceDoc, publicInvoicePage,
            getInvoice, invoiceTotals,
            nextInvoiceNumber, stripeLinkFor, unbilledEntries,
            groupToLineItems, clientRestFrom, clientCharges, ensurePublicToken, getPublicToken, mintPublicToken,
            invoicePdfInput, freezeInvoiceSnapshots,
          } = tenant;

          /* #1209: the client's recurring charges join the wizard preview as
             fixed lines after the grouped time — each stays editable and
             uncheckable for this one Zinvoice. With no unbilled time the
             charges alone still make a Zinvoice (the empty message stays). */
          function withCharges(clientId: number, preview: { items: any[]; emptyMsg?: string; rounding?: number }) {
            const charges = clientCharges(clientId).map(c => ({
              kind: "fixed", description: c.description, hours: 0, rate: 0, amount: round2(c.amount),
              entry_ids: [], date_from: null, date_to: null,
            }));
            return charges.length ? { ...preview, items: [...preview.items, ...charges] } : preview;
          }

          /* #1658: the viewer's calendar day, from the tk_tz cookie the
             layout sets; the server's day when there is no usable cookie. */
          const viewerToday = (): string => zoneDay(tzFromCookie(req)) ?? todayStr();

          /* #1048: the "invoice the rest" To date — the latest of today, the
             client's latest unbilled day, and From itself, so the range never
             inverts and always covers future-dated unbilled entries. */
          function restRangeTo(clientId: number, from: string): string {
            let to = viewerToday();
            if (from > to) to = from;
            /* #1081: the client's latest unbilled wall day. */
            const rows = db.query(
              `SELECT e.start_time, e.tz FROM time_entries e
               JOIN projects p ON p.id = e.project_id
               WHERE p.client_id = ? AND e.invoice_id IS NULL AND e.end_time IS NOT NULL AND e.billable = 1`
            ).all(clientId) as { start_time: string; tz: string | null }[];
            for (const r of rows) { const d = entryDay(r, INVOICE_ZONE); if (d > to) to = d; }
            return to;
          }

          if (path === "/" && method === "GET") return html(dashboardPage());
          if (path === "/partial/timer" && method === "GET") return html(timerPartial());
          /* #1579: a chunk of the Day timeline (?from=YYYY-MM-DD&n=days) and
             one Week (?week=), both in the client's zone (?tz=, #256). */
          if (path === "/partial/cal/days" && method === "GET") {
            const frag = calDays(url.searchParams.get("from") || undefined, url.searchParams.get("n") || undefined, url.searchParams.get("tz") || undefined);
            return frag === null ? new Response("from must be a date and n 1–31", { status: 400 }) : html(frag);
          }
          if (path === "/partial/cal/week" && method === "GET")
            return html(calWeek(url.searchParams.get("week") || undefined, url.searchParams.get("tz") || undefined));
          /* #255: the client passes its own day bounds as UTC instants
             (?from=&to=, from client-local midnight); validate strictly,
             fall back to the server's day. */
          if (path === "/partial/today" && method === "GET") {
            /* #1516: validDayBounds rejects impossible dates (Date.parse
               rolls 2026-02-30 to Mar 2) and reversed pairs — both fall
               back to the server day. */
            const bounds = validDayBounds(url.searchParams.get("from") || "", url.searchParams.get("to") || "");
            /* #1081: ?day=&tz= picks entries by their own wall day. */
            const wall = wallDayParam(url.searchParams.get("day"), url.searchParams.get("tz")) ?? undefined;
            return html(bounds ? todayPartial(bounds[0], bounds[1], wall) : todayPartial(undefined, undefined, wall));
          }
          /* #1121: the dashboard stat row with the client's day + week
             bounds, validated the same way; each pair falls back to the
             server's bounds independently. */
          if (path === "/partial/today-stats" && method === "GET") {
            /* #1516: as /partial/today — impossible or reversed bounds
               fall back per pair instead of shifting the window. */
            const day = validDayBounds(url.searchParams.get("from") || "", url.searchParams.get("to") || "");
            const week = validDayBounds(url.searchParams.get("wfrom") || "", url.searchParams.get("wto") || "");
            return html(todayStatsPartial(
              day?.[0], day?.[1],
              week?.[0], week?.[1],
              wallDayParam(url.searchParams.get("day"), url.searchParams.get("tz")) ?? undefined)); /* #1081 */
          }
          /* #328: "invoice the rest" for the new-invoice client picker — returns the
             #inv-range fields with from/to filled from the client's billing
             history (day after its last invoice through-date, else its earliest
             unbilled entry, else the default range). */
          if (path === "/partial/invoice-rest" && method === "GET") {
            const cid = url.searchParams.get("client_id") || "";
            let from = defaultNewInvParams(viewerToday()).from;
            let to = viewerToday();
            if (/^\d+$/.test(cid)) {
              const restFrom = clientRestFrom(Number(cid));
              if (restFrom) from = restFrom;
              to = restRangeTo(Number(cid), from);
            } else if (from > to) {
              to = from;
            }
            return html(textField({ id: "inv-from", label: "From", name: "from", type: "date", value: from, required: true })
            + textField({ id: "inv-to", label: "To", name: "to", type: "date", value: to, required: true }));
          }
          if (path === "/timer/start" && method === "POST") {
            if (qRunning.get()) return html(timerPartial(), 409);
            const form = await req.formData();
            const pidRaw = form.get("project_id");
            const pid = pidRaw ? existingProjectId(db, String(pidRaw)) : null;
            if (pidRaw && pid === null) return new Response("project_id not found", { status: 400, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That project no longer exists" }) } });
            /* #1081: the timer records the zone you started it in. */
            db.query("INSERT INTO time_entries (project_id, description, start_time, tz) VALUES (?, ?, ?, ?)")
              .run(pid, String(form.get("description") || ""), new Date().toISOString(), validTz(form.get("client_tz")));
            return html(timerPartial(), 200, { "HX-Trigger": "timer-updated, timer-started" });
          }
          if (path === "/timer/stop" && method === "POST") {
            const running = qRunning.get() as Entry | null;
            if (running) db.query("UPDATE time_entries SET end_time = ? WHERE id = ?").run(stopEndTime(running.start_time), running.id);
            return html(timerPartial(), 200, { "HX-Trigger": "timer-updated, timer-stopped" });
          }
          if (path === "/calendar" && method === "GET") {
            /* #1579: Day (the timeline, default; ?day= opens on that day) or
               ?view=week. An old ?week= link (#572) opens that week. */
            const sp = url.searchParams;
            const week = sp.get("week") || undefined;
            const view = sp.get("view") === "week" || (week && !sp.get("view")) ? "week" : "day";
            return html(calendarPage({ view, day: sp.get("day") || undefined, week }));
          }

          if (path === "/entries" && method === "POST") {
            const form = await req.formData();
            const endRaw = String(form.get("end_time") || "");
            const pidRaw = form.get("project_id");
            const pid = pidRaw ? existingProjectId(db, String(pidRaw)) : null;
            if (pidRaw && pid === null) return new Response("project_id not found", { status: 400 });
            const desc = String(form.get("description") || "");
            const startRaw = String(form.get("start_time"));
            /* #964: bare datetimes parse as UTC — reject them loudly instead
               of silently corrupting the entry's times. #1434: impossible
               calendar dates are rejected too (Feb 30 rolled to Mar 2;
               month 13 threw) — same validator as the API (#1432). */
            const times = entryFormTimes(form); /* #1081 */
            const startIso = times.toIso(startRaw);
            const endIso = endRaw ? times.toIso(endRaw) : null;
            if (!startIso || (endRaw && !endIso))
              return new Response("start_time/end_time must be a valid timestamp with a timezone offset", { status: 400 });
            if (!endAfterStart(startIso, endIso))
              return new Response("end_time must be after start_time", { status: 400 });
            /* #930: idempotent against rapid re-submits (double-tap on save) —
               an identical entry created seconds ago is returned, not duplicated. */
            const dupe = db.query(
              `SELECT id FROM time_entries
               WHERE project_id IS ? AND description = ? AND start_time = ?
                 AND end_time IS ?
                 AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-10 seconds')`
            ).get(pid, desc, startIso, endIso) as { id: number } | null;
            if (dupe) return json({ ok: true, id: dupe.id }, 200);
            /* #1581: entries never overlap — after the duplicate guard, so a
               double-tapped save still returns the first entry. */
            if (overlappingEntry(db, startIso, endIso))
              return overlapResponse(req);
            const ins = db.query("INSERT INTO time_entries (project_id, description, start_time, end_time, billable, tz) VALUES (?, ?, ?, ?, ?, ?)")
              .run(pid, desc, startIso, endIso, billableFromForm(form, 1), times.zone);
            return json({ ok: true, id: Number(ins.lastInsertRowid) }, 201);
          }

          let m = path.match(/^\/entries\/(\d+)\/edit$/);
          if (m && method === "GET") {
            /* #903: htmx gets the dialog fragment for the timer-page modal;
               direct visits keep the full edit page. */
            if (isHtmx(req)) {
              const frag = editEntryDialog(Number(m[1]));
              return frag ? html(frag) : new Response("Not found", { status: 404 });
            }
            const page = editPage(Number(m[1]));
            return page ? html(page) : html(notFoundPage(authedPage(req, TOKEN)), 404);
          }
        m = path.match(/^\/entries\/(\d+)$/);
        if (m && method === "POST") {
          const id = Number(m[1]);
          /* #334: sent/paid time is a frozen record — edit form and calendar
             resize both land here. */
          const cur = qOne.get(id) as Entry | null;
          if (!cur) /* #1472: stale edit (entry deleted elsewhere) — toast for htmx, themed 404 for a plain post, never a silent success */
            return isHtmx(req)
              ? new Response("Entry not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That entry no longer exists" }) } })
              : html(notFoundPage(authedPage(req, TOKEN)), 404);
          if (entryIsLocked(cur))
            return new Response("This time is invoiced and can't be edited.", { status: 403 });
          const form = await req.formData();
          const endRaw = String(form.get("end_time") || "");
          const pidRaw = form.get("project_id");
          const pid = pidRaw ? existingProjectId(db, String(pidRaw)) : null;
          if (pidRaw && pid === null) return new Response("project_id not found", { status: 400 });
          const startRaw = String(form.get("start_time"));
          /* #964: bare datetimes parse as UTC — reject them loudly instead
             of silently corrupting the entry's times. #1434: impossible
             calendar dates are rejected too — same validator as the API
             (#1432). */
          const times = entryFormTimes(form); /* #1081 */
          const startIso = times.toIso(startRaw);
          const endIso = endRaw ? times.toIso(endRaw) : null;
          if (!startIso || (endRaw && !endIso))
            return new Response("start_time/end_time must be a valid timestamp with a timezone offset", { status: 400 });
          if (!endAfterStart(startIso, endIso))
            return new Response("end_time must be after start_time", { status: 400 });
          /* #1581: a move that lands on another entry is refused; an edit
             that keeps the times never is (old overlaps stay editable). */
          if (timesChanged(cur, startIso, endIso) && overlappingEntry(db, startIso, endIso, id))
            return overlapResponse(req);
          db.query("UPDATE time_entries SET description = ?, project_id = ?, start_time = ?, end_time = ?, billable = ?, tz = COALESCE(?, tz) WHERE id = ?")
            .run(
              String(form.get("description") || ""),
              pid,
              startIso,
              endIso,
              billableFromForm(form, cur.billable === 0 ? 0 : 1), /* #1082: absent (calendar drag/resize) keeps it */
              times.zone, /* #1081: the zone the wall times were entered in; absent keeps the entry's */
              id);
          return isHtmx(req)
            /* #903: the timer edit dialog posts via htmx — answer HX-Trigger
               so #today-list refreshes in place; no-JS keeps the 302. */
            ? new Response(null, { status: 200, headers: { "HX-Trigger": "timer-updated" } })
            : new Response(null, { status: 302, headers: { Location: "/calendar" } });
        }
        if (m && method === "DELETE") {
          const cur = qOne.get(Number(m[1])) as Entry | null; /* #334 */
          if (!cur) /* #1478: stale delete (entry deleted elsewhere) — 404 + toast, never a silent success */
            return new Response("Entry not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That entry no longer exists" }) } });
          if (entryIsLocked(cur))
            return new Response("This time is invoiced and can't be deleted.", { status: 403 });
          db.query("DELETE FROM time_entries WHERE id = ?").run(Number(m[1]));
          return new Response("", { status: 200 });
        }

        if (path === "/demo/load" && method === "POST") {
          if (demoIds(db) || !workspaceEmpty(db)) return new Response("Workspace is not empty.", { status: 400 });
          seedDemoData(db);
          return new Response(null, { status: 302, headers: { Location: "/" } });
        }
        if (path === "/demo/reset" && method === "POST") {
          if (!demoIds(db)) return new Response("No demo data to remove.", { status: 400 });
          removeDemoData(db);
          return new Response(null, { status: 302, headers: { Location: "/" } });
        }

        /* Milestone 9: one-click database backup. Checkpoint WAL so the
           downloaded file contains the latest writes, then serve it with a
           timestamped filename. */
        if (path === "/backup" && method === "GET") {
          db.exec("PRAGMA wal_checkpoint(TRUNCATE);");
          /* #733: dbPath is the tenant's own file in hosted mode. */
          const now = new Date();
          const ts = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
          const bytes = await Bun.file(dbPath).bytes();
          return new Response(bytes, { status: 200, headers: {
            "Content-Type": "application/x-sqlite3",
            "Content-Disposition": `attachment; filename="zimer-backup-${ts}.db"`,
          } });
        }

        /* Milestone 10: CSV exports — accountant-friendly columns, UTF-8 BOM so
           Excel detects the encoding. */
        if (path === "/export/entries.csv" && method === "GET") {
          /* #1507: a present from/to must be a real calendar date in order —
             string-comparing garbage filtered out every row and returned a
             header-only CSV that read as "no entries that week". Mirror the
             API entries list (#1494) and the invoice preview (#1490): 400.
             Absent params keep the full export; to stays exclusive. */
          const fromRaw = (url.searchParams.get("from") || "").trim();
          const toRaw = (url.searchParams.get("to") || "").trim();
          const from = fromRaw ? validYmd(fromRaw) : "";
          const to = toRaw ? validYmd(toRaw) : "";
          if ((fromRaw && !from) || (toRaw && !to))
            return new Response("Export range must be valid dates (YYYY-MM-DD).", { status: 400 });
          if (from && to && from > to)
            return new Response("Export range must start on or before it ends.", { status: 400 });
          const rows = db.query(`
            SELECT e.description, e.start_time, e.end_time, e.billable, e.tz,
                   p.name AS project, c.name AS client, c.rate AS rate
            FROM time_entries e
            LEFT JOIN projects p ON p.id = e.project_id
            LEFT JOIN clients c ON c.id = p.client_id
            ORDER BY e.start_time`).all() as any[];
          /* The calendar's week export passes from/to (to exclusive), so
             "Export week CSV" downloads that week instead of the whole file.
             from/to were parsed and validated above (#1507). */
          const out = ["date,client,project,description,start,end,hours,billable,rate,amount"];
          for (const r of rows) {
            /* #1081: dates and times are the entry's own wall clock (legacy
               rows with no zone: UTC, as before). */
            const zone = entryZone(r, INVOICE_ZONE);
            const sp = wallParts(r.start_time, zone);
            const day = ymdOf(sp);
            if (from && day < from) continue;
            if (to && day >= to) continue;
            const start = new Date(r.start_time);
            const end = r.end_time ? new Date(r.end_time) : null;
            const hours = end ? (end.getTime() - start.getTime()) / 3600000 : 0;
            /* #1082: billable = the entry's flag, and it needs a project
               (hence a client) to be billed at all. Non-billable time
               carries no amount. */
            const isBillable = !!r.project && r.billable !== 0;
            const billable = isBillable ? "yes" : "no";
            const rate = Number(r.rate || 0);
            const amount = isBillable ? (hours * rate).toFixed(2) : "0.00";
            const cells = [
              day, r.client || "", r.project || "",
              r.description || "", hmOf(sp),
              end ? hmOf(wallParts(end, zone)) : "",
              hours.toFixed(2), billable, rate.toFixed(2), amount,
            ];
            out.push(cells.map(csvCell).join(","));
          }
          return csvResponse(out.join("\n"), "zimer-entries.csv");
        }

        if (path === "/export/invoices.csv" && method === "GET") {
          const rows = db.query(`
            SELECT i.number, i.issue_date, i.due_date, i.status, i.tax_rate, i.paid_at, i.sent_at,
                   c.name AS client,
                   (SELECT COUNT(*) FROM invoice_items WHERE invoice_id = i.id) AS items,
                   (SELECT COALESCE(SUM(amount), 0) FROM invoice_items WHERE invoice_id = i.id) AS subtotal
            FROM invoices i LEFT JOIN clients c ON c.id = i.client_id
            ORDER BY i.issue_date DESC`).all() as any[];
          const out = ["number,client,issue_date,due_date,status,sent_date,paid_date,items,subtotal,tax,total"];
          for (const r of rows) {
            const subtotal = Number(r.subtotal || 0);
            const tax = subtotal * Number(r.tax_rate || 0) / 100;
            const cells = [r.number, r.client || "", r.issue_date, r.due_date || "",
              r.status, r.sent_at || "", r.paid_at || "", String(r.items), subtotal.toFixed(2), tax.toFixed(2),
              (subtotal + tax).toFixed(2)];
            out.push(cells.map(csvCell).join(","));
          }
          return csvResponse(out.join("\n"), "zimer-invoices.csv");
        }

        if (path === "/clients" && method === "GET") {
          return new Response(null, { status: 301, headers: { Location: "/manage" } });
        }
        if (path === "/manage" && method === "GET") {
          return html(managePage());
        }
        /* #233: business profile for the Modern PDF template's FROM block.
           #245: rendered inside the settings modal (GET) and saved from it
           (POST); no longer part of the Manage page. */
        if (path === "/business-profile" && method === "GET") return html(bizProfileSection());
        if (path === "/business-profile" && method === "POST") {
          const form = await req.formData();
          /* #243: payment terms. #293: fixed option list — reject anything
             that isn't a known key. #1524: validate before any setMeta —
             a rejected save must write nothing, not partially apply the
             fields above the check. */
          const gterms = String(form.get("business_payment_terms") || "").trim();
          if (!isPaymentTermsKey(gterms)) return new Response("Unknown payment terms.", { status: 400 });
          setMeta(db, "business_name", String(form.get("business_name") || "").trim());
          setMeta(db, "business_email", String(form.get("business_email") || "").trim());
          setMeta(db, "business_address", String(form.get("business_address") || "").trim());
          setMeta(db, "business_payment_instructions", String(form.get("business_payment_instructions") || "").replace(/\r\n/g, "\n").trim());
          setMeta(db, "business_payment_terms", gterms);
          if (isHtmx(req)) return html(bizProfileSection(), 200, { "HX-Trigger": JSON.stringify({ "tk-toast": "Business profile saved" }) });
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }
        /* #908: daily hours target — pacing bars + calendar short-day tint.
           Validates to 1–24h (halves allowed); rejects anything else with
           400 and leaves the stored value untouched. */
        if (path === "/daily-target" && method === "POST") {
          const form = await req.formData();
          const hours = Number(String(form.get("day_target_hours") || "").trim());
          if (!Number.isFinite(hours) || hours < 1 || hours > 24)
            return new Response("Enter a daily target between 1 and 24 hours.", { status: 400 });
          setMeta(db, "day_target_hours", String(hours));
          if (isHtmx(req)) return html(dailyTargetControl(), 200, { "HX-Trigger": JSON.stringify({ "tk-toast": "Daily target saved" }) });
          return new Response(null, { status: 302, headers: { Location: "/settings" } });
        }
        /* #987: hosted-only Account section — the signed-in email and the
           change-password form. Self-host has no password (token auth), so
           the section never renders there. */
        function accountSectionHtml(user: { email: string }, error?: string): string {
          const body =
            (error ? inlineAlert({ tone: "error", text: error }) : "") +
            `<form method="post" action="/settings/password" class="ui-settings-form" hx-post="/settings/password" hx-target="#account" hx-swap="outerHTML">` +
            `<div class="ui-settings-form-2col">` +
            textField({ id: "acct-current-password", label: "Current password", name: "current_password", type: "password", required: true, autocomplete: "current-password" }) +
            textField({ id: "acct-new-password", label: "New password", name: "new_password", type: "password", required: true, autocomplete: "new-password" }) +
            `</div>` +
            `<div class="ui-settings-actions">${button({ label: "Change password", type: "submit" })}</div>` +
            `</form>`;
          return settingsSection({
            level: 2, id: "account", title: "Account",
            hint: `Signed in as ${user.email}. Changing your password signs out your other devices.`,
            bodyHtml: body,
          });
        }
        /* #883: settings modal body — business profile, theme, Updates
           section, support channel. The License section left with the
           retired $59 key. */
        if (path === "/settings" && method === "GET") {
          const billingHtml = billingSectionHtml ? billingSectionHtml(req) : "";
          const accountUser = HOSTED && accounts ? accounts.sessionUserFromRequest(req) : null;
          const accountHtml = accountUser ? accountSectionHtml(accountUser) : "";
          /* #1223: self-hosted gets one merged About & updates card (the
             About card takes the plan slot); hosted keeps the plain
             Updates card under the Billing card. */
          const updates = billingHtml
            ? updateSectionHtml()
            : updateSectionHtml({ aboutActionsHtml:
                linkButton({ label: "Changelog", href: "/changelog", variant: "ghost", size: "sm" }) +
                linkButton({ label: "Install guide", href: "https://github.com/Klectr/zimer#self-hosting", external: true, variant: "ghost", size: "sm" }) });
          const support = `<p class="ui-settings-support">Need help? <a href="mailto:support@klectr.dev">support@klectr.dev</a></p>`;
          /* The suite mock's "Your data" card, in the same two-column
             grid as the profile and billing sections. */
          const dataRow = (ic: "database" | "table" | "receipt", title: string, desc: string, href: string, aria: string) =>
            settingsDataRow({ icon: ic, title, desc, actionHtml: linkButton({ label: "Download", href, download: true, icon: "download", size: "sm", ariaLabel: aria }) });
          const dataSection = settingsSection({
            level: 2, id: "your-data", title: "Your data",
            hint: "Leaving is allowed, so the exports actually work: clients, entries and Zinvoices come with you.",
            bodyHtml: settingsDataList([
              dataRow("database", "Full backup", "The whole SQLite file. Restore it anywhere.", "/backup", "Download backup"),
              dataRow("table", "Entries CSV", "Every time entry, for spreadsheets.", "/export/entries.csv", "Download entries CSV"),
              dataRow("receipt", "Zinvoices CSV", "Every Zinvoice with its totals.", "/export/invoices.csv", "Download Zinvoices CSV"),
            ]),
          });
          /* One column, in order of use: what prints on Zinvoices, the
             hosted plan, everyday preferences, exports, then about/updates. */
          const body =
            `<div class="ui-settings-stack">` +
            bizProfileSection() + billingHtml + accountHtml + preferencesSection() + dataSection + updates +
            support + `</div>`;
          if (isHtmx(req)) return html(body);
          /* #693: direct visits get the full app layout — the bare fragment
             renders unstyled. */
          return html(settingsPage(body));
        }
        /* #987/#1421: change password — hosted accounts only (self-host
           uses the token, there is no password to change). Every session
           is revoked and a fresh one is set on the response. */
        if (path === "/settings/password" && method === "POST") {
          if (!HOSTED || !accounts) return new Response("Not found.", { status: 404 });
          const user = accounts.sessionUserFromRequest(req);
          if (!user) return new Response(null, { status: 302, headers: { Location: "/login" } });
          const rl = passwordLimiter.check(`pw:${user.id}`);
          if (!rl.allowed) {
            const msg = "Too many attempts. Wait a few minutes and try again.";
            if (isHtmx(req)) return html(accountSectionHtml(user, msg), 429);
            return new Response(msg, { status: 429 });
          }
          const form = await req.formData();
          const r = await accounts.changePassword(
            user.id,
            String(form.get("current_password") || ""),
            String(form.get("new_password") || "")
          );
          if (r.error) {
            if (isHtmx(req)) return html(accountSectionHtml(user, r.error), 422);
            return new Response(r.error, { status: 400 });
          }
          const cookie = accounts.sessionCookie(req, r.token!);
          if (isHtmx(req)) return html(accountSectionHtml(user), 200, { "HX-Trigger": JSON.stringify({ "tk-toast": "Password changed" }), "Set-Cookie": cookie });
          return new Response(null, { status: 302, headers: { Location: "/settings", "Set-Cookie": cookie } });
        }
        /* #884: accent theme. Unknown keys are rejected — the dots only ever
           post known keys, so this guards hand-built requests. The OOB
           <style> swaps the layout's theme override live behind the modal. */
        /* light mode: System / Light / Dark. Unknown keys are rejected; the
           response re-renders the control and fires tk-scheme so the page
           (and the one behind the settings modal) switches on the spot. */
        if (path === "/settings/appearance" && method === "POST") {
          const form = await req.formData();
          const key = String(form.get("appearance") || "").trim().toLowerCase();
          if (!APPEARANCES.some((a) => a.key === key)) return new Response("Unknown appearance.", { status: 400 });
          setMeta(db, "appearance", key);
          if (isHtmx(req)) return html(appearanceControlHtml(), 200, { "HX-Trigger": hxTrigger({ "tk-scheme": key }) });
          return new Response(null, { status: 303, headers: { Location: "/settings" } });
        }
        if (path === "/settings/theme" && method === "POST") {
          const form = await req.formData();
          const key = String(form.get("theme") || "").trim().toLowerCase();
          if (!THEMES.some((t) => t.key === key)) return new Response("Unknown theme.", { status: 400 });
          setMeta(db, "theme", key);
          if (isHtmx(req)) return html(themeDotsHtml() +
            `<style id="theme-style" hx-swap-oob="true">${themeCss(key)}</style>`);
          return new Response(null, { status: 302, headers: { Location: "/settings" } });
        }
        /* #340: manual update check — fetches the release feed server-side
           and swaps the result into the Updates section. Authed like the
           rest of settings; never called automatically. */
        if (path === "/check-updates" && method === "POST") {
          return html(updateStatusHtml(await checkForUpdates()));
        }
        if (path === "/clients" && method === "POST") {
          const form = await req.formData();
          /* #1454: mirror the settings route — a name is required; trim it
             so a blank, whitespace-only, or missing field stores nothing
             (a missing field would otherwise store the string "null", and
             a non-string part would store "[object File]"). */
          const nameRaw = form.get("name");
          const name = typeof nameRaw === "string" ? nameRaw.trim() : "";
          if (!name)
            return new Response("Client name is required.", { status: 400 });
          /* #1442: mirror the settings route's rate rule — a provided rate
             must be finite and at or above 0 (blank/absent → 0).
             #1528: the rounded value must stay finite too, as on invoice
             rates — round2(1e308) overflows and could never be invoiced. */
          const rate = nonNegativeRate(form.get("rate"));
          if (rate === null || !Number.isFinite(round2(rate)))
            return new Response("Hourly rate must be a number at or above 0.", { status: 400 });
          /* #1160: the add form collects email at creation (the page-manage
             mock always had it) — trimmed, blank stored as NULL, same rule
             as the settings route's contact fields. */
          const email = String(form.get("email") || "").trim();
          const r = db.query("INSERT INTO clients (name, color, rate, email) VALUES (?, ?, ?, ?) RETURNING id")
            .get(name, clientColor(form.get("color")),
                 rate, email || null) as any;
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }
        m = path.match(/^\/clients\/(\d+|none)\/dialog$/);
        if (m && method === "GET") {
          const sel = clientSelection(m[1]);
          if (!sel) return new Response("Client not found.", { status: 404 });
          return html(clientDialogBody(sel));
        }
        /* #630: client settings modal — all eight editable client fields
           (#1160 added color). Replaces the old inline /name, /contact,
           /rate, and /terms routes. Name is required; rate must be a number
           at or above 0 (blank → 0, the column is NOT NULL); payment terms
           are blank (NULL → global fallback) or a known key; contact fields
           are trimmed with blanks stored as NULL; textarea newlines arrive
           as CRLF (multipart normalization) — store plain LF. #1160: an
           HTMX save that fails validation answers 422 with the form
           re-rendered around the error and the submitted values (htmx
           swaps it via the manage page's beforeSwap hook, so the error
           shows inline in the dialog); plain posts keep the 400 text. */
        m = path.match(/^\/clients\/(\d+)\/settings$/);
        if (m && method === "GET") {
          const sel = clientSelection(m[1]);
          if (!sel || sel.kind !== "client") return new Response("Client not found.", { status: 404 });
          return html(clientSettingsForm(sel.client));
        }
        if (m && method === "POST") {
          const form = await req.formData();
          const name = String(form.get("name") || "").trim();
          const rateRaw = String(form.get("rate") || "").trim();
          const rate = rateRaw === "" ? 0 : Number(rateRaw);
          const terms = String(form.get("payment_terms") || "").trim();
          const existingSel = clientSelection(m[1]);
          if (!existingSel || existingSel.kind !== "client")
            return new Response("Client not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That client no longer exists" }) } });
          const existingColor = existingSel.client.color;
          const fail = (msg: string) => {
            if (!isHtmx(req)) return new Response(msg, { status: 400 });
            const sel = clientSelection(m[1]);
            const base = sel && sel.kind === "client" ? sel.client : { id: Number(m[1]) };
            const submitted = {
              ...base,
              name: String(form.get("name") || ""), rate: rateRaw, payment_terms: terms,
              email: String(form.get("email") || ""), phone: String(form.get("phone") || ""),
              website: String(form.get("website") || ""), address: String(form.get("address") || ""),
              color: form.has("color") ? String(form.get("color")) : (base as any).color,
            };
            return html(clientSettingsForm(submitted, msg), 422);
          };
          if (!name) return fail("Client name is required.");
          if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(round2(rate)))
            return fail("Hourly rate must be a number at or above 0.");
          if (terms !== "" && !isPaymentTermsKey(terms)) return fail("Unknown payment terms.");
          const clean = (v: unknown) => { const s = String(v || "").trim(); return s || null; };
          const addr = clean(form.get("address"));
          db.query("UPDATE clients SET name = ?, rate = ?, payment_terms = ?, email = ?, phone = ?, website = ?, address = ?, color = ? WHERE id = ?")
            .run(name, rate, terms || null, clean(form.get("email")), clean(form.get("phone")),
                 clean(form.get("website")), addr && addr.replace(/\r\n/g, "\n"), form.has("color") ? clientColor(form.get("color")) : (existingColor ?? clientColor(null)), Number(m[1]));
          if (isHtmx(req)) {
            const sel = clientSelection(m[1]);
            return html(sel && sel.kind === "client" ? clientSettingsForm(sel.client) + manageListsOob() : "");
          }
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }
        m = path.match(/^\/clients\/(\d+)\/delete$/);
        if (m && method === "POST") {
          const doomed = db.query("SELECT id, name FROM clients WHERE id = ?").get(Number(m[1])) as { id: number; name: string } | null;
          if (!doomed)
            return new Response("Client not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That client no longer exists" }) } });
          /* FK actions in the schema are not enforced (no PRAGMA foreign_keys):
             null these out explicitly so nothing dangles. */
          db.transaction(() => {
            db.query("UPDATE projects SET client_id = NULL WHERE client_id = ?").run(Number(m[1]));
            db.query("UPDATE invoices SET client_id = NULL WHERE client_id = ?").run(Number(m[1]));
            db.query("DELETE FROM client_charges WHERE client_id = ?").run(Number(m[1])); /* #1209 */
            db.query("DELETE FROM clients WHERE id = ?").run(Number(m[1]));
          })();
          /* HTMX (the client dialog): no reload — the client table and counts
             swap out of band, the toast names the client, and the page closes
             the dialog on success. */
          if (isHtmx(req))
            return html(manageListsOob(), 200, { "HX-Trigger": hxTrigger({ "tk-toast": `${doomed.name} deleted` }) });
          /* #367: plain POST — the selection is gone, so land on the bare list. */
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }
        /* #1209: recurring client charges — add from the client dialog's
           Charges tab, remove per row. Same HTMX shape as projects: the
           block re-renders; an invalid add answers 422 with the error
           inline (the manage page's beforeSwap hook swaps it); plain posts
           keep 400 and land on /manage. */
        m = path.match(/^\/clients\/(\d+)\/charges$/);
        if (m && method === "POST") {
          const clientId = existingClientId(db, m[1]);
          if (clientId === null)
            return new Response("Client not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That client no longer exists" }) } });
          const form = await req.formData();
          const description = String(form.get("description") || "").trim();
          const amountRaw = nonNegativeRate(form.get("amount"));
          const fail = (msg: string) => isHtmx(req) ? html(clientDialogCharges(clientId, msg), 422) : new Response(msg, { status: 400 });
          if (!description) return fail("Charge description is required.");
          if (amountRaw === null || !Number.isFinite(round2(amountRaw)) || round2(amountRaw) <= 0)
            return fail("Charge amount must be a number above 0.");
          db.query("INSERT INTO client_charges (client_id, description, amount) VALUES (?, ?, ?)").run(clientId, description, round2(amountRaw));
          if (isHtmx(req)) return html(clientDialogCharges(clientId));
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }
        m = path.match(/^\/client-charges\/(\d+)\/delete$/);
        if (m && method === "POST") {
          const c = db.query("SELECT client_id FROM client_charges WHERE id = ?").get(Number(m[1])) as { client_id: number } | null;
          if (!c) return new Response("Charge not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That charge no longer exists" }) } });
          db.query("DELETE FROM client_charges WHERE id = ?").run(Number(m[1]));
          if (isHtmx(req)) return html(clientDialogCharges(c.client_id));
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }
        if (path === "/projects" && method === "POST") {
          const form = await req.formData();
          /* #1454: same name rule as client create — trimmed, required.
             The add form is HTMX, which never swaps a bare 400, so an HTMX
             rejection answers 422 with the projects fragment re-rendered
             around the error (the manage page's beforeSwap hook swaps 422s
             for this route, same as client settings); plain posts keep 400. */
          const nameRaw = form.get("name");
          const name = typeof nameRaw === "string" ? nameRaw.trim() : "";
          const cid = form.get("client_id");
          if (!name) {
            if (isHtmx(req)) {
              const sel = clientSelection(cid ? String(cid) : "none");
              if (sel) return html(clientDialogProjects(sel, "Project name is required."), 422);
            }
            return new Response("Project name is required.", { status: 400 });
          }
          const clientId = cid ? existingClientId(db, String(cid)) : null;
          if (cid && clientId === null) {
            if (isHtmx(req)) {
              const sel = clientSelection("none");
              if (sel) return html(clientDialogProjects(sel, "That client no longer exists."), 422);
            }
            return new Response("That client no longer exists.", { status: 400 });
          }
          db.query("INSERT INTO projects (name, client_id) VALUES (?, ?)")
            .run(name, clientId);
          const sel = clientSelection(clientId ? String(clientId) : "none");
          if (isHtmx(req)) {
            return html(clientDialogProjects(sel!) + manageListsOob());
          }
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }
        m = path.match(/^\/projects\/(\d+)\/delete$/);
        if (m && method === "POST") {
          /* Which detail pane owns this project — needed before the delete. */
          const p = db.query("SELECT client_id FROM projects WHERE id = ?").get(Number(m[1])) as any;
          if (!p) return new Response("Project not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That project no longer exists" }) } });
          /* Schema FK is not enforced: null entries explicitly. */
          db.transaction(() => {
            db.query("UPDATE time_entries SET project_id = NULL WHERE project_id = ?").run(Number(m[1]));
            db.query("DELETE FROM projects WHERE id = ?").run(Number(m[1]));
          })();
          const sel = clientSelection(p && p.client_id ? String(p.client_id) : "none");
          if (isHtmx(req)) return html(clientDialogProjects(sel!) + manageListsOob());
          return new Response(null, { status: 302, headers: { Location: "/manage" } });
        }

        /* #299: one-click "invoice this period". /invoices/new?from=YYYY-MM-DD&to=YYYY-MM-DD
           prefills the range; when exactly one client has finished, unbilled entries in
           the range, that client is preselected (rate + due date from its payment terms)
           and step 2 renders immediately with the grouped line items.
           #328: ?client_id=N (without from/to) is "invoice the rest" — preselects the
           client and fills the range from the day after its last invoice through-date
           (or its earliest unbilled entry) through its latest unbilled
           day — never before today and never before From (#1048). */
        function prefillNewInvoice(sp: URLSearchParams): { p: any; preview?: any } {
          const p: any = defaultNewInvParams(viewerToday());
          /* #1510: real calendar dates only — a shape-only check let
             2026-02-30 render verbatim and roll over in addDays; a
             single-day range (from == to) is valid, as in preview/create. */
          const from = validYmd(sp.get("from")), to = validYmd(sp.get("to"));
          if (from && to && from <= to) {
            p.from = from; p.to = to;
            const f = from + "T00:00:00", t = to + "T00:00:00";
            /* #1081: clients with unbilled time on these wall days. */
            const [wf, wt] = widenedWindow(from, addDays(to, 1));
            const inRange = onWallDays(db.query(`
            SELECT c.id, c.rate, c.payment_terms, e.start_time, e.tz
            FROM time_entries e
            JOIN projects pr ON pr.id = e.project_id
            JOIN clients c ON c.id = pr.client_id
            WHERE e.invoice_id IS NULL AND e.end_time IS NOT NULL AND e.billable = 1
              AND e.start_time >= ? AND e.start_time < ?`).all(wf, wt) as any[], from, addDays(to, 1), INVOICE_ZONE);
            const billable = [...new Map(inRange.map((r: any) => [r.id, r])).values()];
            if (billable.length !== 1) return { p };
            const c = billable[0];
            p.client_id = String(c.id);
            if (c.rate !== null && c.rate !== "") p.rate = String(c.rate);
            /* Mirror the client-side deriveDue (#293): due date follows the client's terms. */
            const days = termsDays(termsKey(c.payment_terms, getMeta(db, "business_payment_terms")));
            if (days !== null) p.due_date = addDays(p.issue_date, days);
            const entries = unbilledEntries(Number(c.id), f, t);
            const preview = withCharges(Number(c.id), entries.length
              ? { items: groupToLineItems(entries, Number(p.rate) || 0), rounding: 5 }
              : { items: [], emptyMsg: "No unbilled, finished entries on this client's projects in that range." });
            return { p, preview };
          }
          const cid = sp.get("client_id");
          if (cid && /^\d+$/.test(cid)) {
            const c = db.query("SELECT id, rate, payment_terms FROM clients WHERE id = ?").get(Number(cid)) as any;
            if (c) {
              p.client_id = String(c.id);
              const restFrom = clientRestFrom(Number(c.id));
              if (restFrom) p.from = restFrom;
              p.to = restRangeTo(Number(c.id), p.from);
              if (c.rate !== null && c.rate !== "") p.rate = String(c.rate);
              const days = termsDays(termsKey(c.payment_terms, getMeta(db, "business_payment_terms")));
              if (days !== null) p.due_date = addDays(p.issue_date, days);
            }
          }
          return { p };
        }

        /* ---- invoicing pages ---- */
        /* ?invoice=<id> selects the standalone detail view; fragment=detail
           is the HTMX swap the detail view's own actions request. The list
           honors ?status= and ?q= filters (the mock's chips + search). */
        if (path === "/invoices" && method === "GET") {
          const sp = new URL(req.url).searchParams;
          const selRaw = sp.get("invoice");
          const selId = selRaw && /^\d+$/.test(selRaw) ? Number(selRaw) : null;
          if (sp.get("fragment") === "detail" && isHtmx(req)) {
            const inv = selId ? getInvoice(selId) : null;
            if (!inv) return new Response("Zinvoice not found.", { status: 404 });
            /* #364: the OOB list carries the selected row — the pushed-URL
               history snapshot then restores the right selection on back. */
            return html(invoiceDetailBody(inv, shareOrigin(req), tzFromCookie(req)) + invoiceListOob(inv.id), 200,
              { "HX-Push-Url": `/invoices?invoice=${inv.id}` });
          }
          const selected = selId ? getInvoice(selId) : null;
          const filters = { status: sp.get("status") || "all", q: sp.get("q") || "" };
          /* Filter chips and the search field swap the list region in place;
             a full page load still gets the shell. */
          if (isHtmx(req) && !selected) return html(invoiceListRegion(filters));
          return html(invoicesPage(selected, shareOrigin(req), filters, tzFromCookie(req)));
        }
        if (path === "/invoices/new" && method === "GET") {
          const sp = new URL(req.url).searchParams;
          const { p, preview } = prefillNewInvoice(sp);
          return html(invoiceNewPage(p, preview));
        }
        if (path === "/invoices/preview" && method === "POST") {
          const form = await req.formData();
          const p: NewInvParams = {
            client_id: String(form.get("client_id") || ""),
            from: String(form.get("from") || ""),
            to: String(form.get("to") || ""),
            rate: String(form.get("rate") || ""),
            number: String(form.get("number") || nextInvoiceNumber()),
            issue_date: String(form.get("issue_date") || clientDay(form.get("client_day")) || viewerToday()),
            due_date: String(form.get("due_date") || ""),
            tax_rate: String(form.get("tax_rate") || "0"),
            notes: String(form.get("notes") || ""),
            internal_notes: String(form.get("internal_notes") || ""),
          };
          if (!p.client_id || !p.from || !p.to) {
            if (isHtmx(req)) return html(`<div class="ui-card form-card"><p class="error">Pick a client and a date range first.</p></div>`, 400); // #71
            return html(invoiceNewPage(p), 400);
          }
          /* #1444: validate rate/tax like the create route — a negative or
             non-finite value must not render into step 2. HTMX gets the
             error fragment (a bare 400 is never swapped in); other callers
             get the plain response, as the create route answers. */
          const previewFail = (msg: string) => isHtmx(req)
            ? html(`<div class="ui-card form-card"><p class="error">${msg}</p></div>`, 400)
            : new Response(msg, { status: 400 });
          const previewRate = nonNegativeRate(form.get("rate"));
          if (previewRate === null || !Number.isFinite(round2(previewRate)))
            return previewFail("Rate must be a number at or above 0.");
          const previewTax = nonNegativeRate(form.get("tax_rate"));
          if (previewTax === null || !Number.isFinite(round2(previewTax)))
            return previewFail("Tax rate must be a number at or above 0.");
          /* #1490: the preview queries by client and range — validate both
             like the create route does (#1468, #1486). A stale or tampered
             client_id, or a garbage or reversed from/to, would otherwise
             render the "no unbilled entries" empty message, claiming a
             client has no billable time when the query itself was invalid. */
          const previewClientId = existingClientId(db, p.client_id);
          if (previewClientId === null)
            return previewFail("That client no longer exists.");
          const rangeFrom = validYmd(form.get("from"));
          const rangeTo = validYmd(form.get("to"));
          if (!rangeFrom || !rangeTo)
            return previewFail("Date range must be valid dates (YYYY-MM-DD).");
          if (rangeFrom > rangeTo)
            return previewFail("Date range must start on or before it ends.");
          p.client_id = String(previewClientId);
          p.from = rangeFrom;
          p.to = rangeTo;
          /* #1488: mirror the create route's date rule (#1486) — a provided
             issue_date or due_date must be a real calendar day, or the
             preview renders step 2 with a garbage date that only fails at
             final submit. Absent issue_date defaults to today in p;
             absent due_date stays blank. */
          const previewIssue = form.get("issue_date") ? validYmd(form.get("issue_date")) : null;
          if (form.get("issue_date") && !previewIssue)
            return previewFail("Issue date must be a valid date (YYYY-MM-DD).");
          if (previewIssue) p.issue_date = previewIssue;
          const previewDue = form.get("due_date") ? validYmd(form.get("due_date")) : null;
          if (form.get("due_date") && !previewDue)
            return previewFail("Due date must be a valid date (YYYY-MM-DD).");
          if (previewDue) p.due_date = previewDue;
          const entries = unbilledEntries(previewClientId, p.from + "T00:00:00", p.to + "T00:00:00");
          const preview = withCharges(previewClientId, !entries.length
            ? { items: [], emptyMsg: "No unbilled, finished entries on this client's projects in that range." }
            : { items: groupToLineItems(entries, previewRate), rounding: 5 });
          if (preview.items.some(it => !Number.isFinite(it.amount)))
            return previewFail("Rate must be a number at or above 0.");
          if (isHtmx(req)) return html(invoiceStep2(p, preview)); // #71: swap step 2 in place
          return html(invoiceNewPage(p, preview));
        }
        if (path === "/invoices" && method === "POST") {
          const form = await req.formData();
          /* #1442: mirror the settings/API rate rule — a provided tax_rate
             must be finite and at or above 0 (blank/absent → 0). */
          const taxRate = nonNegativeRate(form.get("tax_rate"));
          if (taxRate === null || !Number.isFinite(round2(taxRate)))
            return new Response("Tax rate must be a number at or above 0.", { status: 400 });
          /* #1486: mirror the API rule (#1436) — a provided issue_date or
             due_date must be a real calendar day; verbatim garbage would
             feed ordering, overdue math, the PDF and the CSV export.
             Absent issue_date defaults to today; absent due_date stays null. */
          const issueDate = form.get("issue_date") ? validYmd(form.get("issue_date")) : (clientDay(form.get("client_day")) ?? viewerToday());
          if (!issueDate)
            return new Response("Issue date must be a valid date (YYYY-MM-DD).", { status: 400 });
          const dueDate = form.get("due_date") ? validYmd(form.get("due_date")) : null;
          if (form.get("due_date") && !dueDate)
            return new Response("Due date must be a valid date (YYYY-MM-DD).", { status: 400 });
          /* #1512: groups is the line-item loop bound — Infinity would
             spin it forever and a huge integer (1e12) nearly as long, on a
             single-threaded server; non-integers are rejected as invalid
             input. The wizard emits one line per project plus manual
             lines, so 1000 is far above any real invoice. */
          const groups = Number(form.get("groups") || 0);
          if (!Number.isInteger(groups) || groups < 0 || groups > 1000)
            return new Response("Line item count must be a whole number from 0 to 1000.", { status: 400 });
          const items: { kind: "hourly" | "fixed"; description: string; hours: number; rate: number; amount: number; entry_ids: number[]; date_from: string | null; date_to: string | null }[] = [];
          let totalEntryIds = 0;
          for (let i = 0; i < groups; i++) {
            /* #1209: a fixed line is a flat charge — no hours, rate, entries
               or dates; only a description and an amount. A blank or zero
               amount drops the row, as zero hours drop an hourly one. */
            if (String(form.get(`g${i}_kind`) || "") === "fixed") {
              const amountRaw = nonNegativeRate(form.get(`g${i}_amount`));
              if (amountRaw === null || !Number.isFinite(round2(amountRaw)))
                return new Response("Charge amount must be a number at or above 0.", { status: 400 });
              const amount = round2(amountRaw);
              if (amount <= 0) continue;
              items.push({ kind: "fixed", description: String(form.get(`g${i}_desc`) || "Charge"), hours: 0, rate: 0, amount, entry_ids: [], date_from: null, date_to: null });
              continue;
            }
            const hours = round2(Number(form.get(`g${i}_hours`) || 0));
            const ids = String(form.get(`g${i}_ids`) || "").split(",").map(Number).filter(n => n > 0);
            /* #1444: non-finite hours (NaN from garbage, Infinity) drop the
               row, mirroring the API clean step — NaN evades hours <= 0 and
               would orphan the invoice header on the item insert. */
            if (!Number.isFinite(hours) || hours <= 0) continue;
            /* #1522: entry ids get the same aggregate bound as the API
               (#1514) — each surviving id gets a per-id linkable check
               below, so an unbounded id list across the groups would
               defeat the #1512 groups bound. */
            totalEntryIds += ids.length;
            if (totalEntryIds > 1000)
              return new Response("Entry ids must contain at most 1000 entries in total.", { status: 400 });
            /* #1442: per-group rates follow the same rule, checked on the
               rows that survive the hours filter (as #1440 does in the API);
               the rounded value must stay finite too (round2 can overflow). */
            const rateRaw = nonNegativeRate(form.get(`g${i}_rate`));
            if (rateRaw === null || !Number.isFinite(round2(rateRaw)))
              return new Response("Rate must be a number at or above 0.", { status: 400 });
            const rate = round2(rateRaw);
            /* #1444: finite hours and rate can still multiply to Infinity —
               never store a non-finite amount. */
            if (!Number.isFinite(round2(hours * rate)))
              return new Response("Rate must be a number at or above 0.", { status: 400 });
            /* #1488: per-line billing dates are stored dates — mirror the
               API rule (#1436): a provided one on a surviving row must be a
               real calendar day; verbatim garbage would feed the PDF and
               the period fallback. Blank stays null. */
            const dateFromRaw = form.get(`g${i}_date_from`);
            const dateFrom = dateFromRaw ? validYmd(dateFromRaw) : null;
            if (dateFromRaw && !dateFrom)
              return new Response("Date from must be a valid date (YYYY-MM-DD).", { status: 400 });
            const dateToRaw = form.get(`g${i}_date_to`);
            const dateTo = dateToRaw ? validYmd(dateToRaw) : null;
            if (dateToRaw && !dateTo)
              return new Response("Date to must be a valid date (YYYY-MM-DD).", { status: 400 });
            items.push({
              kind: "hourly",
              /* #668: manual rows carry no entry ids (one-time work with no
                 tracked time) — their description defaults to "Item" while
                 auto rows keep the "Time" default. */
              description: String(form.get(`g${i}_desc`) || (ids.length ? "Time" : "Item")),
              hours, rate, amount: round2(hours * rate), entry_ids: ids,
              /* #243: per-line billing dates from the grouped entries */
              date_from: dateFrom,
              date_to: dateTo,
            });
          }
          if (!items.length) return new Response("No line items — nothing to Zinvoice.", { status: 400 });
          /* #1448: per-row amounts are finite, but the derived totals can
             still overflow when rows sum past the finite range or a finite
             subtotal meets a huge tax rate — never store those. */
          const subtotal = round2(items.reduce((a, it) => a + it.amount, 0));
          const tax = round2(subtotal * taxRate / 100);
          if (!Number.isFinite(subtotal) || !Number.isFinite(tax) || !Number.isFinite(round2(subtotal + tax)))
            return new Response("Invoice total is too large.", { status: 400 });
          const number = String(form.get("number") || nextInvoiceNumber());
          if (db.query("SELECT 1 FROM invoices WHERE number = ?").get(number))
            return new Response("Zinvoice number already exists.", { status: 400 });
          /* #1468: a provided client_id must name a real client, as on
             project create — a stale or tampered id would store an invoice
             that renders client-less. Absent stays client-less. */
          const cidRaw = form.get("client_id");
          const clientId = cidRaw ? existingClientId(db, String(cidRaw)) : null;
          if (cidRaw && clientId === null)
            return new Response("That client no longer exists.", { status: 400 });
          /* #1470: the wizard's entry ids come back as form fields — each
             one must still be billable to this invoice (finished, not on
             another invoice, this client's time), or a stale preview would
             steal the entry onto this invoice. */
          for (const it of items) {
            for (const eid of it.entry_ids) {
              if (!entryLinkable(db, eid, clientId))
                return new Response("One of those entries is no longer available to invoice.", { status: 400 });
            }
          }
          /* #1350: keep the wizard's From/To as the Zinvoice's billing period.
             Only a well-formed, ordered pair is stored; anything else stays
             NULL and the surfaces fall back to the line-item dates. */
          const pFrom = validYmd(form.get("from")), pTo = validYmd(form.get("to"));
          const [periodFrom, periodTo] = pFrom && pTo && pFrom <= pTo ? [pFrom, pTo] : [null, null];
          const inv = db.query(
            `INSERT INTO invoices (client_id, number, issue_date, due_date, tax_rate, notes, internal_notes, period_from, period_to)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`)
            .get(clientId, number, issueDate,
                 dueDate, taxRate, String(form.get("notes") || ""),
                 String(form.get("internal_notes") || ""), periodFrom, periodTo) as any;
          const insItem = db.query(
            "INSERT INTO invoice_items (invoice_id, description, hours, rate, amount, date_from, date_to, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
          const linkEntry = db.query("UPDATE time_entries SET invoice_id = ? WHERE id = ?");
          db.transaction(() => {
            for (const it of items) {
              insItem.run(inv.id, it.description, it.hours, it.rate, it.amount, it.date_from, it.date_to, it.kind);
              for (const eid of it.entry_ids) linkEntry.run(inv.id, eid);
            }
          })();
          mintPublicToken(inv.id); /* #227: client link exists from birth */
          /* The wizard's Send Zinvoice submits intent=send: create + send in
             one step, with the same side effects as the status route's
             draft → sent transition (freeze, then the Stripe link). */
          if (String(form.get("intent") || "") === "send") {
            db.query("UPDATE invoices SET status = 'sent', sent_at = COALESCE(?, date('now')) WHERE id = ?").run(clientDay(form.get("client_day")), inv.id);
            freezeInvoiceSnapshots(inv.id, shareOrigin(req));
            if (stripeConfigured()) { await stripeLinkFor(inv.id); }
          }
          return new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${inv.id}` } }); /* #364 */
        }
        m = path.match(/^\/invoices\/(\d+)$/);
        if (m && method === "GET") {
          /* #364: the standalone detail page is gone — old URLs land on the
             list-detail with the invoice selected. */
          const inv = getInvoice(Number(m[1]));
          return inv
            ? new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${inv.id}` } })
            : html(notFoundPage(authedPage(req, TOKEN)), 404);
        }
        m = path.match(/^\/invoices\/(\d+)\.pdf$/);
        if (m && method === "GET") {
          const inv = getInvoice(Number(m[1]));
          if (!inv) return html(notFoundPage(authedPage(req, TOKEN)), 404);
          /* #609: the download button always generates a fresh PDF from the
             current invoice data. Any stored snapshot is deleted, not served. */
          const pdf = invoicePdf(invoicePdfInput(inv, shareOrigin(req)));
          db.query("UPDATE invoices SET pdf_snapshot = NULL WHERE id = ?").run(inv.id);
          const filename = inv.number.replace(/[^A-Za-z0-9._-]+/g, "_") + ".pdf";
          return new Response(pdf, {
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition": `attachment; filename="${filename}"`,
            },
          });
        }
        m = path.match(/^\/invoices\/(\d+)\/status$/);
        if (m && method === "POST") {
          const form = await req.formData();
          const inv = qInvoice.get(Number(m[1])) as Invoice | null;
          const want = String(form.get("status") || "");
          if (!inv) return new Response("Invoice not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That invoice no longer exists" }) } });
          const ok = (inv.status === "draft" && want === "sent") || (inv.status === "sent" && want === "paid");
          if (!ok) return new Response("Invalid status transition.", { status: 400 });
          /* The user's local day (their browser sends client_day), else UTC. */
          db.query(want === "paid"
            ? "UPDATE invoices SET status = 'paid', paid_at = COALESCE(?, date('now')) WHERE id = ?"
            : "UPDATE invoices SET status = 'sent', sent_at = COALESCE(?, date('now')) WHERE id = ?").run(clientDay(form.get("client_day")), inv!.id);
          /* #301: freeze the rendered document at send (re-frozen at paid for
             the status badge) — served verbatim from here on. */
          freezeInvoiceSnapshots(inv!.id, shareOrigin(req));
          /* #227: a sent invoice collects by default — create the Stripe payment
             link now. A Stripe failure never blocks the status transition; the
             detail page offers a retry. */
          if (want === "sent" && stripeConfigured()) { await stripeLinkFor(inv!.id); }
          if (isHtmx(req)) { const full = getInvoice(inv!.id); if (full) return html(invoiceDetailBody(full, shareOrigin(req), tzFromCookie(req)) + invoiceListOob(full.id)); } // #71, #364: +OOB list refresh
          return new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${inv!.id}` } });
        }
        m = path.match(/^\/invoices\/(\d+)\/stripe-link$/);
        if (m && method === "POST") {
          const r = await stripeLinkFor(Number(m[1]));
          if (r.url) {
            if (isHtmx(req)) { const full = getInvoice(Number(m[1])); if (full) return html(invoiceDetailBody(full, shareOrigin(req), tzFromCookie(req))); } // #71
            return new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${m[1]}` } });
          }
          return new Response(r.error || "Stripe error", { status: r.status || 500 });
        }
        /* #956: proof-of-payment attachments — evidence backing paid status.
           Upload is a plain (non-htmx) multipart form; files are validated
           server-side (type allowlist + magic bytes + size cap) and stored
           as BLOBs in the tenant DB. */
        m = path.match(/^\/invoices\/(\d+)\/payment-proof$/);
        if (m && method === "POST") {
          const inv = qInvoice.get(Number(m[1])) as Invoice | null;
          if (!inv || (inv.status !== "sent" && inv.status !== "paid")) return new Response("Not found.", { status: 404 });
          /* #985: count cap first — reject before the body is even parsed. */
          if (countProofs(db, inv.id) >= PROOF_MAX_PER_INVOICE)
            return new Response(`This invoice already has the maximum of ${PROOF_MAX_PER_INVOICE} payment proofs. Delete one before adding another.`, { status: 400 });
          let form: FormData;
          try { form = await req.formData(); } catch { return new Response("Bad upload.", { status: 400 }); }
          const file = form.get("proof");
          if (!(file instanceof File) || file.size === 0) return new Response("Choose a file first.", { status: 400 });
          /* #985: reject oversize from the declared size before buffering. */
          if (file.size > PROOF_MAX_BYTES)
            return new Response(`The file is too large (max ${PROOF_MAX_BYTES / 1024 / 1024} MB).`, { status: 400 });
          const bytes = new Uint8Array(await file.arrayBuffer());
          const err = validateProofFile(bytes, file.type);
          if (err) return new Response(err, { status: 400 });
          /* #985: re-checked synchronously at insert — the pre-parse check
             alone races under concurrent uploads (every in-flight request
             reads the same pre-cap count across the awaits above). No await
             between this check and the insert, so it is atomic. */
          if (countProofs(db, inv.id) >= PROOF_MAX_PER_INVOICE)
            return new Response(`This invoice already has the maximum of ${PROOF_MAX_PER_INVOICE} payment proofs. Delete one before adding another.`, { status: 400 });
          insertProof(db, inv.id, sanitizeFilename(file.name), file.type, bytes);
          /* Fetch upload (no-refresh): return 200, client swaps the proof section */
          if (req.headers.get("X-Proof-Upload")) {
            return new Response("ok", { status: 200 });
          }
          return new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${inv.id}#proof` } });
        }
        m = path.match(/^\/invoices\/(\d+)\/payment-proof\/(\d+)$/);
        if (m && method === "GET") {
          const proof = getProof(db, Number(m[1]), Number(m[2]));
          if (!proof) return html(pages.notFoundPage(authedPage(req, TOKEN)), 404);
          return new Response(proof.data as unknown as BodyInit, {
            headers: {
              "Content-Type": proof.mime,
              "Content-Length": String(proof.size),
              "Content-Disposition": `inline; filename="${proof.filename.replace(/"/g, "")}"`,
              "Cache-Control": "private, max-age=3600",
            },
          });
        }
        m = path.match(/^\/invoices\/(\d+)\/payment-proof\/(\d+)\/delete$/);
        if (m && method === "POST") {
          const inv = qInvoice.get(Number(m[1])) as Invoice | null;
          if (!inv || !deleteProof(db, inv.id, Number(m[2]))) return new Response("Not found.", { status: 404 });
          return new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${inv.id}#proof` } });
        }
        m = path.match(/^\/invoices\/(\d+)\/public-token\/regenerate$/);
        if (m && method === "POST") {
          if (!qInvoice.get(Number(m[1]))) return new Response("Invoice not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That invoice no longer exists" }) } });
          mintPublicToken(Number(m[1]));
          freezeInvoiceSnapshots(Number(m[1]), shareOrigin(req)); /* #606: new token -> re-freeze */
          if (isHtmx(req)) { const full = getInvoice(Number(m[1])); if (full) return html(invoiceDetailBody(full, shareOrigin(req), tzFromCookie(req))); } // #71
          return new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${m[1]}` } });
        }
        m = path.match(/^\/invoices\/(\d+)\/public-token\/revoke$/);
        if (m && method === "POST") {
          if (!qInvoice.get(Number(m[1]))) return new Response("Invoice not found.", { status: 404, headers: { "HX-Trigger": JSON.stringify({ "tk-toast": "That invoice no longer exists" }) } });
          db.query("UPDATE invoices SET public_token = NULL WHERE id = ?").run(Number(m[1]));
          freezeInvoiceSnapshots(Number(m[1]), shareOrigin(req)); /* #606: revoked link must leave the PDF */
          if (isHtmx(req)) { const full = getInvoice(Number(m[1])); if (full) return html(invoiceDetailBody(full, shareOrigin(req), tzFromCookie(req))); } // #71
          return new Response(null, { status: 302, headers: { Location: `/invoices?invoice=${m[1]}` } });
        }
        m = path.match(/^\/invoices\/(\d+)\/delete$/);
        if (m && method === "POST") {
          const inv = qInvoice.get(Number(m[1])) as Invoice | null;
          if (!inv) return html(notFoundPage(authedPage(req, TOKEN)), 404);
          if (inv.status !== "draft") return new Response("Only draft Zinvoices can be deleted.", { status: 400 });
          db.transaction(() => {
            db.query("UPDATE time_entries SET invoice_id = NULL WHERE invoice_id = ?").run(inv.id);
            db.query("DELETE FROM invoice_items WHERE invoice_id = ?").run(inv.id);
            db.query("DELETE FROM invoices WHERE id = ?").run(inv.id);
          })();
          return new Response(null, { status: 302, headers: { Location: "/invoices" } });
        }

          return html(notFoundPage(authedPage(req, TOKEN)), 404);
        } catch (err) {
          console.error(`[zimer] page ${method} ${path} threw:`, err);
          /* #733: tenant error page when there is one, else public chrome. */
          return html((tenant?.errorPage ?? publicError)(authedPage(req, TOKEN)), 500);
        }

    return null;
  }

  return { handleWeb };
}
