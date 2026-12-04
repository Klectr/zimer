/** #730: ops baseline — GET /health (no auth), GET /privacy, hosted terms
 *  content, and the support mailto in settings. Wires the real web router
 *  with the real public views so the rendered content is exercised, not
 *  stubs of it. */
import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createDb } from "../db.ts";
import { createWebRouter } from "./web.ts";
import { createPublicViews } from "../views/public.ts";
import { createLayoutViews } from "../views/layout.ts";

function setup(authed = true, withTenant = true) {
  const db = createDb(mkdtempSync(join(tmpdir(), "tk-ops-"))).db;
  const noop = () => "";
  const views = createPublicViews({
    getInvoice: () => null,
    invoiceTotals: () => ({ subtotal: 0, tax: 0, total: 0 }),
    businessName: () => "Acme Studio",
    ensurePublicToken: () => "",
  });
  /* #733: data deps resolve per request through getTenant now. */
  const tenant = {
    db, dbPath: "",
    qRunning: { get: () => null } as any,
    qOne: { get: () => null } as any,
    qRange: { all: () => [] } as any,
    qInvoice: { get: () => null } as any,
    qInvoices: { all: () => [] } as any,
    notFoundPage: noop, errorPage: noop,
    dashboardPage: noop,
    timerPartial: noop, todayPartial: noop, calDays: noop, calWeek: noop,
    calendarPage: noop, editPage: () => null,
    managePage: noop, clientSelection: () => null,
    clientDialogBody: noop, clientDialogProjects: noop, manageListsOob: noop,
    bizProfileSection: () => "<section>profile</section>",
    dailyTargetSection: () => "<section>target</section>", /* #908 */
    themeSectionHtml: () => "<section>theme</section>", preferencesSection: () => "", dailyTargetControl: () => "", themeDotsHtml: () => "", /* #884 */
    clientSettingsForm: noop, settingsPage: (b: string) => b,
    invoicesPage: noop, invoiceNewPage: noop,
    defaultNewInvParams: () => ({}), invoiceStep2: noop,
    invoiceDetailBody: noop, invoiceListOob: noop, invoiceDoc: noop,
    publicInvoicePage: noop,
    getInvoice: () => null, invoiceTotals: () => ({ subtotal: 0, tax: 0, total: 0 }),
    nextInvoiceNumber: () => "INV-0001",
    stripeLinkFor: async () => ({}),
    unbilledEntries: () => [], groupToLineItems: () => [],
    clientRestFrom: () => null, clientCharges: () => [], ensurePublicToken: () => "",
    getPublicToken: () => null, mintPublicToken: () => "",
    invoicePdfInput: () => ({} as any),
    freezeInvoiceSnapshots: () => {},
  };
  const { handleWeb } = createWebRouter({
    getTenant: () => (withTenant ? (tenant as any) : null),
    STATIC_DIR: "", TOKEN: "t",
    authedPage: () => authed,
    tokensEqual: (a: string, b: string) => a === b,
    html: (body: string, status = 200) => new Response(body, { status }),
    json: (data: unknown, status = 200) => Response.json(data, { status }),
    isHtmx: (req: Request) => req.headers.get("HX-Request") === "true",
    csvResponse: (f: string) => new Response(f),
    shareOrigin: () => "",
    PORT: 3000,
    HOSTED: false, accounts: null,
    loginPage: noop, signupPage: noop, hostedLoginPage: noop,
    changelogPage: () => [],
    termsPage: (s: any, origin: any) => views.termsPage(s, origin),
    privacyPage: (origin: any) => views.privacyPage(origin),
    notFoundPage: noop, noSuchInvoicePage: noop,
    rateLimitPage: noop, errorPage: noop,
    invoicePdf: () => new Uint8Array(), stripeConfigured: () => false,
    workspaceEmpty: () => false, demoIds: () => [], seedDemoData: () => {},
    removeDemoData: () => {}, entryToJson: (e: any) => e,
  });
  return { handleWeb };
}

const get = (handleWeb: any, path: string, authed = true, htmx = false) =>
  handleWeb(
    new Request(`http://x${path}`, { headers: htmx ? { "HX-Request": "true" } : {} }),
    new URL(`http://x${path}`),
    path,
    "GET"
  );

describe("GET /health", () => {
  test("200 JSON {ok:true} only, with no auth (#989)", async () => {
    /* authed=false: the whole point is monitoring needs no session. */
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/health", false);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    const body = await res.json();
    expect(body).toEqual({ ok: true });
  });
});

describe("GET /privacy", () => {
  test("200, no auth, covers storage/deletion/no-sale", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/privacy", false);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Privacy policy");
    expect(html).toContain('<link rel="canonical" href="/privacy">');
    expect(html).toContain("support@klectr.dev");
    expect(html.toLowerCase()).toContain("sell your data");
    expect(html).toContain("/terms");
  });
});

describe("GET /terms (hosted fitness)", () => {
  test("describes the subscription, not the retired license key", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/privacy", false);
    expect(res.status).toBe(200); /* sanity: router wired */
    const terms = await (await get(handleWeb, "/terms", false)).text();
    expect(terms).toContain('<link rel="canonical" href="/terms">');
    expect(terms).toContain("$12/month");
    expect(terms).toContain("14 days");
    expect(terms).not.toContain("$59");
    expect(terms.toLowerCase()).not.toContain("license key");
  });
});

describe("public dead ends (#1060)", () => {
  test("unknown path, logged out: 404, not a login bounce", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/nonexistent-page-xyz", false);
    expect(res.status).toBe(404);
  });

  test("trailing slash on a public page: 301 to the canonical URL", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/changelog/", false);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("/changelog");
    const terms = await get(handleWeb, "/terms/", false);
    expect(terms.status).toBe(301);
    expect(terms.headers.get("location")).toBe("/terms");
  });

  test("app paths still bounce logged-out visitors to /login", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/calendar", false);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
    const inv = await get(handleWeb, "/invoices", false);
    expect(inv.status).toBe(302);
    expect(inv.headers.get("location")).toBe("/login");
  });

  test("root still bounces logged-out visitors to /login in self-host mode", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/", false);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });
});

describe("public dead ends, hosted (#1060)", () => {
  /* Production hosted seam: no session, so getTenant resolves null and the
     router falls back to the public-chrome 404 page. */
  function hostedSetup() {
    const noop = () => "";
    const layoutViews = createLayoutViews({ get: () => null } as any);
    const views = createPublicViews({
      getInvoice: () => null,
      invoiceTotals: () => ({ subtotal: 0, tax: 0, total: 0 }),
      businessName: () => "Acme Studio",
      ensurePublicToken: () => "",
    });
    const { handleWeb } = createWebRouter({
      getTenant: () => null,
      STATIC_DIR: "", TOKEN: "t",
      authedPage: () => false,
      tokensEqual: (a: string, b: string) => a === b,
      html: (body: string, status = 200) => new Response(body, { status }),
      json: (data: unknown, status = 200) => Response.json(data, { status }),
      isHtmx: (req: Request) => req.headers.get("HX-Request") === "true",
      csvResponse: (f: string) => new Response(f),
      shareOrigin: () => "https://example.com",
      PORT: 3000,
      loginPage: noop, signupPage: views.signupPage, hostedLoginPage: views.hostedLoginPage,
      HOSTED: true,
      accounts: { sessionUserFromRequest: () => null } as any,
      changelogPage: views.changelogPage, termsPage: views.termsPage, privacyPage: views.privacyPage,
      notFoundPage: layoutViews.notFoundPage, noSuchInvoicePage: layoutViews.noSuchInvoicePage,
      rateLimitPage: layoutViews.rateLimitPage, errorPage: layoutViews.errorPage,
      invoicePdf: () => new Uint8Array(), stripeConfigured: () => false,
      workspaceEmpty: () => false, demoIds: () => [], seedDemoData: () => {},
      removeDemoData: () => {}, entryToJson: (e: any) => e,
    });
    return { handleWeb };
  }

  test("unknown path, hosted with no session: 404 with the public chrome", async () => {
    const { handleWeb } = hostedSetup();
    const res = await get(handleWeb, "/nonexistent-page-xyz", false);
    expect(res.status).toBe(404);
    const body = await res.text();
    expect(body).toContain("Page not found");
    expect(body).not.toContain("/logout");
  });

  test("hosted /signup/ canonicalizes to /signup", async () => {
    const { handleWeb } = hostedSetup();
    const res = await get(handleWeb, "/signup/", false);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("/signup");
  });

  test("the slash redirect keeps the query string", async () => {
    const { handleWeb } = hostedSetup();
    const url = new URL("http://x/login/?logged_out=1");
    const res = await handleWeb(new Request(url), url, url.pathname, "GET");
    expect(res!.status).toBe(301);
    expect(res!.headers.get("location")).toBe("/login?logged_out=1");
  });
});

describe("settings support channel", () => {
  test("settings body ends with one mailto:support@klectr.dev link", async () => {
    const { handleWeb } = setup(true);
    /* htmx fragment (modal) and full page both carry the body. */
    for (const htmx of [true, false]) {
      const res = await get(handleWeb, "/settings", true, htmx);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('href="mailto:support@klectr.dev"');
    }
  });
});

describe("unauthenticated app requests (#1593)", () => {
  test("a plain request for an app page still 302s to /login", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/", false);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  test("a plain request for a partial still 302s to /login", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/partial/today", false);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/login");
  });

  test("an HTMX partial request gets 401 + HX-Redirect, never the login page to swap in", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/partial/today", false, true);
    expect(res.status).toBe(401);
    expect(res.headers.get("hx-redirect")).toBe("/login");
    expect(res.headers.get("location")).toBeNull();
    expect(await res.text()).toBe("");
  });

  test("an HTMX page request gets the same HX-Redirect treatment", async () => {
    const { handleWeb } = setup(false);
    const res = await get(handleWeb, "/calendar", false, true);
    expect(res.status).toBe(401);
    expect(res.headers.get("hx-redirect")).toBe("/login");
  });

  test("an HTMX POST gets the same treatment (hx-post forms are the mutation surface)", async () => {
    const { handleWeb } = setup(false);
    const url = new URL("http://x/timer/start");
    const res = await handleWeb(
      new Request(url, { method: "POST", headers: { "HX-Request": "true" } }),
      url, url.pathname, "POST"
    );
    expect(res!.status).toBe(401);
    expect(res!.headers.get("hx-redirect")).toBe("/login");
  });

  test("authed but tenantless: plain request still 302s, HTMX gets HX-Redirect", async () => {
    const { handleWeb } = setup(true, false);
    const plain = await get(handleWeb, "/", true);
    expect(plain.status).toBe(302);
    expect(plain.headers.get("location")).toBe("/login");
    const hx = await get(handleWeb, "/partial/today", true, true);
    expect(hx.status).toBe(401);
    expect(hx.headers.get("hx-redirect")).toBe("/login");
  });
});
