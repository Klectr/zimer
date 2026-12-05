/** App chrome views: layout, public shell, styled error pages, account menu.
 *  layout() reads the running-timer flag through the prepared qRunning
 *  statement passed in; createLayoutViews() keeps every existing call site
 *  working unchanged. */

import { errorPage } from "../ui/error-page.ts";
import { navDrawer } from "../ui/nav-drawer.ts";
import type { Statement } from "bun:sqlite";
import { esc } from "../lib/format.ts";
import { staticUrl } from "../lib/static-assets.ts";
import { logo } from "../lib/icons.ts";
import { appSidebar, navItemsHtml, type NavItem } from "../ui/app-sidebar.ts";
import { logoLockup } from "../ui/logo-lockup.ts";
import { iconButton } from "../ui/icon-button.ts";
import { button, linkButton } from "../ui/button.ts";
import { TRIAL_NUDGE_DAYS, trialDaysLeft, type Billing } from "../lib/billing.ts";

/** #928: PostHog product analytics snippet. Rendered in <head> only when
 *  POSTHOG_KEY is set (self-hosters opt in by configuring it; the hosted
 *  instance sets it in start.sh). In the app, autocapture and pageviews are
 *  off — we only send the explicit timer → invoice funnel events from
 *  analytics.js. The user is identified by stable account ID (never email);
 *  posthog.reset() fires on logout so the next browser user doesn't inherit
 *  the identity. #998: landing mode flips pageview + autocapture on so ad
 *  arrivals and CTA clicks are visible, with no person profiles for
 *  anonymous visitors. #1001: session recording is enabled in landing
 *  mode (owner decision) so landing visits produce replays. #1239: app
 *  mode sets disable_session_recording: true in the init config, so the
 *  PostHog project's remote settings cannot turn replay on inside the
 *  app, where screens hold client names, hours and invoice amounts.
 *  #1438 (#995): surveys, dead-click capture and performance/web-vitals
 *  capture are pinned off in the init config in both modes — the product
 *  sends none of those events, and leaving them to the remote config let
 *  PostHog load their remote modules on every page. Accepted trade-off:
 *  capture_performance: false also drops the network-timing data session
 *  replay can carry; landing replay itself still records (#1001). */
export function posthogSnippet(key: string, host: string, userId: number | null, opts?: { landing?: boolean }): string {
  const landing = opts?.landing === true;
  /* JSON.stringify alone doesn't neutralize </script> inside the key — escape
     angle brackets so a malicious key can't break out of the script block. */
  const jsStr = (s: string) => JSON.stringify(s).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return `<script>
!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPrompt getFeatureFlags getFeatureFlagResult isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey canRenderSurveyAsync getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
posthog.init(${jsStr(key)}, {
  api_host: ${jsStr(host)},
  defaults: "2026-05-30",
  request_batching: false,
  autocapture: ${landing},
  capture_pageview: ${landing},
  capture_exceptions: true, /* #1023: error tracking — unhandled errors + rejections become $exception events */
  disable_surveys: true, /* #1438: no surveys product-side; keep surveys.js from loading */
  capture_dead_clicks: false, /* #1438: dead-click capture unused; keep its module from loading */
  capture_performance: false, /* #1438: no web-vitals events product-side; see header note on replay network timing */
${landing ? `  disable_session_recording: false,
  person_profiles: "identified_only",
` : `  disable_session_recording: true,
`}  loaded: function(ph) { ${userId !== null ? `ph.identify(${jsStr(String(userId))}); try { var u = JSON.parse(localStorage.getItem("zimer_utm") || "null"); if (u) { localStorage.removeItem("zimer_utm"); if (u.p && Date.now() - (u.t || 0) < 2592000000) ph.capture("$set", { $set_once: u.p }); } } catch (e) {}` : ""} },
});
</script>`;
}

/** #923: trial-expiry nudge for the app layout — hosted pre-checkout trials
 *  with ≤3 days left. Dismissible (localStorage; the trial ends in days
 *  anyway, so the dismissal only needs to outlive the window). The
 *  Subscribe CTA posts straight to /billing/checkout: GET /billing 302s
 *  entitled users back to the app, so the wall can't be the link target.
 *  Pure function of its inputs — the per-tenant thunk in server.ts supplies
 *  the user. Returns "" when the banner must not show. */
export function trialBannerHtml(opts: {
  hosted: boolean;
  billing: Billing;
  userId: number;
  userCreatedAtMs: number | null;
  nowMs?: number;
}): string {
  if (!opts.hosted) return "";
  const daysLeft = trialDaysLeft(
    opts.billing,
    opts.userId,
    opts.userCreatedAtMs,
    opts.nowMs
  );
  if (daysLeft === null || daysLeft > TRIAL_NUDGE_DAYS) return "";
  const when = daysLeft === 1 ? "tomorrow" : `in ${daysLeft} days`;
  return `<div class="trial-banner" id="trial-banner" role="region" aria-label="Trial expiring soon">
    <p class="trial-banner-text">Your trial ends ${when} — subscribe to keep Zimer running.</p>
    <form class="trial-banner-cta" method="POST" action="/billing/checkout">
      <button class="ui-btn ui-btn-primary" type="submit">Subscribe · $12/month</button>
    </form>
    ${iconButton({ icon: "close", label: "Dismiss trial reminder", tip: null, attrs: "data-trial-banner-close" })}
  </div>
  <script>(function(){
    var KEY="zimer-trial-banner-dismissed", el=document.getElementById("trial-banner");
    if(!el) return;
    try { if(localStorage.getItem(KEY)==="1") { el.remove(); return; } } catch(e){}
    el.addEventListener("click", function(e){
      var t = e.target && e.target.closest ? e.target.closest("[data-trial-banner-close]") : null;
      if(!t) return;
      try { localStorage.setItem(KEY,"1"); } catch(e){}
      el.remove();
    });
  })();</script>`;
}

/* #1602: browser chrome follows the Appearance setting — the values are
   the --color-bg-layout tokens (dark #08090a, light #ffffff in style.css).
   "system" emits both, media-scoped, so the OS picks. Public shells keep
   the dark value: they are dark by design. */
export function themeColorMeta(scheme: string): string {
  const s = String(scheme).toLowerCase();
  if (s === "light") return `<meta name="theme-color" content="#ffffff">`;
  if (s === "system")
    return `<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">` +
      `<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#08090a">`;
  return `<meta name="theme-color" content="#08090a">`;
}

export function createLayoutViews(qRunning: Statement, themeCss?: () => string, trialBanner?: () => string, posthogHead?: () => string, demoRow?: () => string, appearance?: () => string) {
  /* #884: per-user accent theme — the override lands after style.css so it
     wins over the :root defaults. Always rendered (with the default theme's
     values when unset) so a theme POST can live-swap it via OOB by id. */
  const themeStyle = () => `<style id="theme-style">${themeCss ? themeCss() : ""}</style>`;
  /* #1119: the mocked ui sidebar frame — destinations as horizontal
     icon+label rows in the sidebar (600px+), a bottom bar on compact
     (<600px), never both. Settings joins the sidebar destinations (the
     mock's fifth row, linking the full settings page); the settings
     dialog keeps its own openers in the sidebar footer and the drawer.
     Labels are one word ("Clients", not "Clients & projects"). */
  const navItems: NavItem[] = [
    { key: "timer", href: "/", label: "Zimer", icon: "timer" },
    { key: "calendar", href: "/calendar", label: "Calendar", icon: "calendar" },
    { key: "invoices", href: "/invoices", label: "Zinvoices", icon: "receipt" },
    { key: "manage", href: "/manage", label: "Clients", icon: "group" },
    { key: "settings", href: "/settings", label: "Settings", icon: "settings" },
  ];
  function layout(title: string, body: string, active?: "timer" | "calendar" | "manage" | "invoices" | "settings", fixed?: boolean): string {
    /* #444: the site-wide tab ticker (shortcut.js) needs the start instant
       of the running timer — the start form can't know it on a cold load. */
    const running = qRunning.get() as { start_time?: string } | null;
    const startAttr = running?.start_time ? ` data-timer-start="${esc(running.start_time)}"` : "";
    /* #928: render the PostHog snippet once; the analytics.js helper only
       loads when the snippet is present. */
    const phHead = posthogHead ? posthogHead() : "";
    /* light mode: the Appearance setting rides on the html element so the first paint
       is already in the right scheme ("system" follows the OS). */
    const scheme = appearance ? appearance() : "dark";
    return `<!DOCTYPE html>
  <html lang="en" data-scheme="${esc(scheme)}">
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${esc(title)} · Zimer</title>
  <script src="https://unpkg.com/htmx.org@2.0.4/dist/htmx.min.js" integrity="sha384-HGfztofotfshcF7+8n44JQL2oJmowVChPTg48S+jvZoztPfvwD79OC/LTtG6dMp+" crossorigin="anonymous"></script>
  ${phHead}
  <link rel="stylesheet" href="${staticUrl("style.css")}">
  ${themeStyle()}
  ${navRailScript()}
  <link rel="icon" type="image/png" sizes="32x32" href="${staticUrl("favicon-32.png")}">
  <link rel="apple-touch-icon" href="${staticUrl("alien-180.png")}">
  <!-- #936: PWA — installable app shell. Manifest + theme color; the service
       worker (scoped to /static/) makes static assets resilient and satisfies
       the installability check. Registration is a no-op when unsupported. -->
  <link rel="manifest" href="/static/manifest.webmanifest">
  ${themeColorMeta(scheme)}
  <script>if("serviceWorker" in navigator){navigator.serviceWorker.register("/static/sw.js").catch(function(){});}</script>
  <script src="${staticUrl("shortcut.js")}" defer></script>
  <script src="${staticUrl("terms.js")}" defer></script>
  <script src="${staticUrl("dialog.js")}" defer></script>
  <script src="${staticUrl("controls.js")}" defer></script>
  ${phHead ? `<script src="${staticUrl("analytics.js")}" defer></script>` : ""}
  </head>
  <body class="app${fixed ? " app-fixed" : ""}" data-timer-running="${running ? 1 : 0}"${startAttr}>
  <!-- #511: skip link — keyboard users jump past the shell straight to content. -->
  <a class="skip-link" href="#main">Skip to content</a>
  <div class="ui-shell">
    ${appSidebar({ items: navItems, active: active ?? "", footer: shellActions(), collapsible: true })}
    <div class="ui-shell-main">
      <header class="ui-mobile-head" data-enter="1">
        ${logoLockup()}
        ${iconButton({ icon: "menu", label: "Open menu", id: "appbar-menu-btn", tip: null, attrs: `aria-haspopup="dialog" aria-expanded="false"` })}
      </header>
      ${/* #923: trial-expiry nudge — strip at the top of the content column;
           the thunk resolves the hosted trial state per user. */ trialBanner ? trialBanner() : ""}
      <main id="main" tabindex="-1"${active ? ` class="page-${active}"` : ""}>${body}</main>
    </div>
  </div>
  <nav class="ui-mobile-nav" aria-label="Primary">
    ${navItemsHtml({ items: navItems.slice(0, 4), active: active ?? "" })}
  </nav>
  ${/* #355: the settings scrim is a direct body child — inside the app bar it
       would be trapped in the header's stacking context and paint below the
       bottom navigation bar. The entry edit scrim rides along for the same
       reason (#903), and so does the #949 navigation drawer. */ appNavDrawer(demoRow ? demoRow() : "", active === "settings")}${toastTrigger()}${clientDayScript()}${entryDialog()}
  </body>
  </html>`;
  }

  /* Minimal public chrome for error pages: no nav, no logout, no app
     structure leaked. Mirrors the public invoice page's head. */
  function publicShell(title: string, body: string): string {
    return `<!DOCTYPE html>
  <html lang="en">
  <head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <meta name="theme-color" content="#08090a">
  <title>${esc(title)} &middot; Zimer</title>
  <link rel="stylesheet" href="${staticUrl("style.css")}">
  <link rel="icon" type="image/png" sizes="32x32" href="${staticUrl("favicon-32.png")}">
  <link rel="apple-touch-icon" href="${staticUrl("alien-180.png")}">
  </head>
  <body>
  <main class="page-public-invoice">
  ${body}
  </main>
  </body>
  </html>`;
  }

  /* Styled 404 page. Authed requests get the app layout with wayfinding;
     anonymous requests (bad /i/:token, logged-out misses) get the minimal
     public chrome — no nav, no logout, no app structure leaked. */
  function notFoundPage(authed: boolean): string {
    const body = errorPage({
      title: "Page not found",
      body: "The page you’re looking for doesn’t exist or was moved.",
      actionsHtml: authed
        ? linkButton({ label: "Zimer", href: "/", variant: "primary" }) +
          linkButton({ label: "Calendar", href: "/calendar", variant: "ghost" }) +
          linkButton({ label: "Zinvoices", href: "/invoices", variant: "ghost" }) +
          linkButton({ label: "Clients", href: "/manage", variant: "ghost" })
        : undefined,
    });
    if (authed) return layout("Page not found", body);
    return publicShell("Page not found", body);
  }

  /* Styled 500 page, rendered by the page-route catch-all. Never includes
     error details — those go to the server log only. */
  function serverErrorPage(authed: boolean): string {
    const body = errorPage({
      title: "Something went wrong",
      body: "An unexpected error occurred. Please try again.",
      actionsHtml: button({ label: "Go back", attrs: 'onclick="history.back()"' }) + linkButton({ label: "Zimer", href: "/", variant: "primary" }),
    });
    if (authed) return layout("Something went wrong", body);
    return publicShell("Something went wrong", body);
  }


  /* Dedicated dead-end for unknown /i/:token links on the public invoice
     subdomain (#305): same minimal public chrome, but the message names the
     situation instead of the generic 404. */
  function noSuchInvoicePage(): string {
    const body = errorPage({
      markHtml: logo(40),
      title: "This Zinvoice doesn’t exist.",
      body: "The link you followed doesn’t match any Zinvoice. Check the address, or ask the sender for a fresh link.",
    });
    return publicShell("Zinvoice not found", body);
  }

  /* Public 429 page (#308): minimal public chrome, no app nav leaked. */
  function rateLimitPage(): string {
    const body = errorPage({ markHtml: logo(40), title: "Too many requests.", body: "Please slow down and try again in a bit." });
    return publicShell("Too many requests", body);
  }

  return { layout, publicShell, notFoundPage, noSuchInvoicePage, rateLimitPage, errorPage: serverErrorPage };
}

/** #1600: the sidebar's icon rail. The viewer's choice lives in
    localStorage and lands as the nav-rail class on the root element in the head, before
    first paint, so a page load never flashes the full sidebar or replays
    the animation. One delegated click handler toggles it; when the width
    settles, a resize event lets width-fitted views (the calendar) refit. */
function navRailScript(): string {
  return `<script>(function(){
    var d=document.documentElement,K='zimer.nav';
    try{if(localStorage.getItem(K)==='rail')d.classList.add('nav-rail');}catch(e){}
    function sync(){
      var r=d.classList.contains('nav-rail');
      document.querySelectorAll('.ui-side-toggle').forEach(function(b){
        b.setAttribute('aria-expanded',r?'false':'true');
        var l=r?'Expand sidebar':'Collapse sidebar';
        b.setAttribute('aria-label',l);b.setAttribute('data-tip',l);
      });
    }
    document.addEventListener('DOMContentLoaded',sync);
    document.addEventListener('click',function(e){
      var b=e.target.closest&&e.target.closest('.ui-side-toggle');
      if(!b)return;
      var r=d.classList.toggle('nav-rail');
      try{localStorage.setItem(K,r?'rail':'full');}catch(e){}
      sync();
      if(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches)window.dispatchEvent(new Event('resize'));
    });
    document.addEventListener('transitionend',function(e){
      if(e.propertyName==='width'&&e.target.classList&&e.target.classList.contains('ui-side'))window.dispatchEvent(new Event('resize'));
    });
  })();</script>`;
}

/** #1223: the sidebar footer keeps only Log out. Settings is a primary nav
    item, and the exports live labelled in Settings → Your data (one layer
    down, per DESIGN.md) — #654's icon row of all four actions retired. */
function shellActions(): string {
  return `<div class="ui-shell-actions">
    <form method="POST" action="/logout" class="ui-shell-logout">
      ${iconButton({ icon: "logout", label: "Log out", type: "submit" })}
    </form>
  </div>`;
}

/** #949: navigation drawer for compact screens — Settings (the bottom bar
    has no slot for it) and Log out as labeled rows, since icon-only buttons
    are undiscoverable on touch. Rendered as a direct body child (#355
    stacking context). Desktop never shows the hamburger, so the drawer is
    unreachable there. */
function appNavDrawer(demoRowHtml: string = "", settingsCurrent: boolean = false): string {
  return navDrawer({
    rows: [
      { icon: "settings", label: "Settings", href: "/settings", current: settingsCurrent },
      { icon: "logout", label: "Log out", postAction: "/logout" },
    ],
    extraHtml: demoRowHtml,
  });
}

/** #247, #1335: routes confirm an outcome by name with an HX-Trigger
    {"tk-toast": "…"} header; this one listener shows it with the shared ui
    toast. htmx dispatches the event before the swap, on the requesting
    element, so it bubbles here even when the form is replaced. */
function toastTrigger(): string {
  return `<script>(function(){
    document.body.addEventListener('tk-scheme',function(e){
      var v=e.detail&&e.detail.value;
      if(v==='system'||v==='light'||v==='dark'){
        document.documentElement.setAttribute('data-scheme',v);
        /* #1602: rebuild the theme-color metas to match, so a live
           Appearance switch recolors the browser chrome too. */
        document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.remove();});
        var pairs=v==='system'?[['(prefers-color-scheme: light)','#ffffff'],['(prefers-color-scheme: dark)','#08090a']]:[[null,v==='light'?'#ffffff':'#08090a']];
        pairs.forEach(function(p){ var m=document.createElement('meta'); m.name='theme-color'; if(p[0]) m.media=p[0]; m.content=p[1]; document.head.appendChild(m); });
      }
    });
    document.body.addEventListener('tk-toast',function(e){
      var msg=e.detail&&e.detail.value;
      if(typeof msg==='string'&&msg&&window.tkSnackbar) window.tkSnackbar(msg);
    });
  })();</script>`;
}

/** Every POST carries the browser's local day as client_day, so dates the
    server stamps on an action (sent_at, paid_at) are the user's day, not
    the UTC one. htmx requests get it as a parameter; plain form posts get a
    hidden input added at submit. The server validates it (clientDay). */
function clientDayScript(): string {
  return `<script>(function(){
    function day(){ var d=new Date(); return String(d.getFullYear()).padStart(4,'0')+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
    /* #1081: and the browser's IANA zone as client_tz, so a started timer
       records where it was worked. */
    var tz=''; try{ tz=Intl.DateTimeFormat().resolvedOptions().timeZone||''; }catch(x){}
    /* #1658: persist the zone in a cookie, so a plain GET (the new-Zinvoice
       wizard) can default its dates to the viewer's day, not the server's. */
    if(tz){ try{ document.cookie='tk_tz='+encodeURIComponent(tz)+'; Path=/; SameSite=Lax; Max-Age=31536000'; }catch(x){} }
    function put(f,name,val){
      var i=f.querySelector('input[name="'+name+'"]');
      if(!i){ i=document.createElement('input'); i.type='hidden'; i.name=name; f.appendChild(i); }
      i.value=val;
    }
    document.body.addEventListener('htmx:configRequest',function(e){
      if(String(e.detail.verb||'').toLowerCase()!=='post') return;
      e.detail.parameters['client_day']=day();
      if(tz) e.detail.parameters['client_tz']=tz;
    });
    document.addEventListener('submit',function(e){
      var f=e.target;
      if(!f||String(f.method||'').toLowerCase()!=='post'||f.hasAttribute('hx-post')) return;
      put(f,'client_day',day());
      if(tz) put(f,'client_tz',tz);
    },true);
  })();</script>`;
}

/** #903: entry edit dialog for the timer page. The .cal-scrim pattern: the shell is a direct body child, the form
    lazy-loads via htmx on open, Escape/scrim-click close it, Tab is trapped
    via the shared tkTrapTab, and focus returns to the edit button. */
function entryDialog(): string {
  return `<div class="cal-scrim ui-scrim" id="entry-scrim" hidden>
    <div class="cal-dialog ui-dialog" role="dialog" aria-modal="true" aria-labelledby="entry-dialog-title">
      <div id="entry-dialog-body"><p class="muted">Loading…</p></div>
    </div>
  </div>
  <script>(function(){
    var scrim=document.getElementById('entry-scrim');
    var body=document.getElementById('entry-dialog-body');
    if(!scrim||!body) return;
    var open_=false, opener=null;
    var loadGen=0;
    function open(id){
      open_=true; opener=document.activeElement; loadGen++;
      body.innerHTML='<p class="muted">Loading…</p>';
      scrim.hidden=false; void scrim.offsetWidth; scrim.classList.add('open');
      htmx.ajax('GET','/entries/'+id+'/edit','#entry-dialog-body');
      document.addEventListener('keydown',onKey,true);
    }
    function closeDialog(refocus){
      if(!open_) return; open_=false; loadGen++;
      scrim.classList.remove('open');
      document.removeEventListener('keydown',onKey,true);
      var gen=loadGen, done=false, finish=function(){ if(done||gen!==loadGen) return; done=true; scrim.hidden=true; };
      var onEnd=function(e){ if(e.target===scrim&&e.propertyName==='opacity'){ scrim.removeEventListener('transitionend',onEnd); finish(); } };
      scrim.addEventListener('transitionend',onEnd); setTimeout(finish,300);
      if(refocus&&opener&&document.contains(opener)) opener.focus();
    }
    /* #456: trap Tab inside the modal while it's open. onKey only runs
       while open (attached on open, detached on close). */
    function onKey(e){ if(e.key==='Escape'){ e.preventDefault(); closeDialog(true); }
      else if(e.key==='Tab'&&window.tkTrapTab){ window.tkTrapTab(scrim,e); } }
    /* focus the first field once the form lands */
    body.addEventListener('htmx:afterSwap',function(){
      var f=body.querySelector('input:not([disabled]),select:not([disabled])'); if(f) f.focus();
    });
    document.body.addEventListener('htmx:beforeRequest',function(e){
      var cfg=e.detail.requestConfig||{};
      var pi=e.detail.pathInfo||{};
      if(e.detail.target===body&&(cfg.verb||'').toLowerCase()==='get'&&/^\\/entries\\/[^/]+\\/edit$/.test(pi.requestPath||cfg.path||''))
        e.detail.xhr.tkEntryGen=loadGen;
    });
    body.addEventListener('htmx:beforeSwap',function(e){
      var cfg=e.detail.requestConfig||{};
      if((cfg.verb||'').toLowerCase()!=='get') return;
      var g=e.detail.xhr?e.detail.xhr.tkEntryGen:null;
      if(g!=null&&g!==loadGen) e.detail.shouldSwap=false;
    });
    scrim.addEventListener('pointerdown',function(e){ if(e.target===scrim) closeDialog(false); });
    /* edit buttons + the dialog's own close/cancel — delegated so today-list
       re-renders keep working without rebinding */
    document.addEventListener('click',function(e){
      var t=e.target&&e.target.closest?e.target.closest('[data-edit-entry],[data-close-entry]'):null;
      if(!t) return;
      if(t.hasAttribute('data-edit-entry')) open(t.getAttribute('data-edit-entry'));
      else closeDialog(true);
    });
    /* the dialog form posts via htmx — a successful save closes the modal;
       the server's HX-Trigger refreshes #today-list behind it */
    document.body.addEventListener('htmx:afterRequest',function(e){
      var elt=e.detail.elt;
      if(elt&&elt.id==='edit-entry-form'&&e.detail.successful) closeDialog(false);
    });
  })();</script>`;
}
