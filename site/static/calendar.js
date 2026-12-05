/* Calendar page (#1579): the Day timeline and the Week, plus the entry
   dialog. Vanilla JS, no build step. The views arrive as HTML from
   /partial/cal/days and /partial/cal/week in the browser's zone (#256).

   Model: an entry is one interval [a, b) in absolute wall-clock minutes
   (day index × 1440 + minute); every lane carries data-t0 (its first
   minute) and data-span. A card is drawn as one piece per lane it crosses,
   all pieces sharing data-eid, data-a and data-b. */
(function () {
  "use strict";
  var root = document.querySelector("[data-cal]");
  if (!root) return;

  var SNAP = 15, CHUNK = 14, MAXDAYS = 70;
  var SUNUP = +root.dataset.sunup || 360, SUNDOWN = +root.dataset.sundown || 1200;
  var TZ = ""; try { TZ = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) {}
  var still = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };

  var tl = root.querySelector(".tl"), track = root.querySelector(".tl-track");
  var wkHost = root.querySelector(".wk-host");
  var titleEl = document.getElementById("cal-title"), subEl = document.getElementById("cal-sub");
  var mode = root.dataset.view === "week" ? "week" : "day";
  var weekSun = "", first = "", last = "", loading = { start: false, end: false }, moved = false;
  var gen = 0; /* bumped on every reload of the strip; stale chunks are dropped */

  /* ---------- dates ---------- */
  function pad(n) { return String(n).padStart(2, "0"); }
  function idxOf(ymd) { var p = ymd.split("-"); var d = new Date(Date.UTC(2000, +p[1] - 1, +p[2])); d.setUTCFullYear(+p[0]); return Math.round(d.getTime() / 864e5); }
  function ymdOf(i) { var d = new Date(i * 864e5); return String(d.getUTCFullYear()).padStart(4, "0") + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); }
  function shift(ymd, n) { return ymdOf(idxOf(ymd) + n); }
  function todayYmd() { var d = new Date(); return String(d.getFullYear()).padStart(4, "0") + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function nowAbs() { var d = new Date(); return idxOf(todayYmd()) * 1440 + d.getHours() * 60 + d.getMinutes(); }
  function sundayOf(ymd) { var i = idxOf(ymd); return ymdOf(i - ((i + 4) % 7 + 7) % 7); } /* 1970-01-01 was a Thursday */
  function hm(abs) { var m = ((abs % 1440) + 1440) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
  function clock(abs) { var m = ((abs % 1440) + 1440) % 1440, h = Math.floor(m / 60), mm = m % 60;
    return (h % 12 || 12) + (mm ? ":" + pad(mm) : "") + (h < 12 ? " AM" : " PM"); }
  function dur(mins) { if (mins <= 0) return "0m"; var h = Math.floor(mins / 60), m = mins % 60; return h ? (m ? h + "h " + pad(m) + "m" : h + "h") : m + "m"; }
  function withTz(u) { return TZ ? u + (u.indexOf("?") < 0 ? "?" : "&") + "tz=" + encodeURIComponent(TZ) : u; }

  /* ---------- fetching ---------- */
  /* #1595: raw fetch is not HTMX, so nothing else honors the guard's
     HX-Redirect bounce (expired session → /login, billing gate →
     /billing). Send HX-Request so the guard answers 401 + HX-Redirect
     instead of a 302 the fetch silently follows, and follow the
     redirect by hand instead of swapping that page into the calendar. */
  var navigating = false;
  function bounceTarget(r) {
    var redir = r.headers && r.headers.get ? r.headers.get("HX-Redirect") : null;
    if (redir) return redir;
    return r.status === 401 ? "/login" : null;
  }
  function bounced(r) { var t = bounceTarget(r); if (t) { navigating = true; location.href = t; } return !!t; }
  function bailIfBounced(r) { if (bounced(r)) throw "zimer-bounced"; }
  function isBail(ex) { return ex === "zimer-bounced"; }
  var HX = { "HX-Request": "true" };
  function getHtml(u) { return fetch(withTz(u), { headers: HX }).then(function (r) { bailIfBounced(r); if (!r.ok) throw new Error(String(r.status)); return r.text(); }); }
  function daysUrl(from, n) { return "/partial/cal/days?from=" + from + "&n=" + n; }

  /* ---------- the Day timeline ---------- */
  function days() { return Array.prototype.slice.call(track.querySelectorAll(".tl-day")); }
  function dayEl(date) { return track.querySelector('.tl-day[data-date="' + date + '"]'); }
  function after(html) { markShort(track); placeNow(); return html; }

  function loadAround(date) {
    var g = ++gen, f = shift(date, -CHUNK);
    return getHtml(daysUrl(f, 2 * CHUNK + 1)).then(function (h) {
      if (g !== gen) return;
      first = f; last = shift(date, CHUNK); track.innerHTML = h; after();
    });
  }
  /* the day under the left third of the strip is the day in view */
  function inView() {
    var ds = days(), x = tl.scrollLeft + tl.clientWidth / 3, best = ds[0];
    for (var i = 0; i < ds.length; i++) if (ds[i].offsetLeft <= x) best = ds[i];
    return best;
  }
  function trim(side) {
    var ds = days(), extra = ds.length - MAXDAYS;
    for (var k = 0; k < extra; k++) {
      var d = side === "start" ? ds[k] : ds[ds.length - 1 - k], n = d.nextElementSibling;
      var w = d.offsetWidth + (n && n.classList.contains("tl-night") ? n.offsetWidth : 0);
      if (n && n.classList.contains("tl-night")) n.remove();
      d.remove();
      if (side === "start") tl.scrollLeft -= w;
    }
    ds = days(); if (ds.length) { first = ds[0].dataset.date; last = ds[ds.length - 1].dataset.date; }
  }
  /* days load two weeks at a time as either edge comes within a screen and a
     half; far days drop so the strip stays ~10 weeks wide */
  function extend() {
    if (navigating || mode !== "day" || !tl.clientWidth || !first) return;
    var sl = tl.scrollLeft, cw = tl.clientWidth;
    if (!loading.end && tl.scrollWidth - (sl + cw) < cw * 1.5) {
      loading.end = true; var from = shift(last, 1), g = gen;
      getHtml(daysUrl(from, CHUNK)).then(function (h) {
        if (g !== gen || shift(last, 1) !== from) return;
        track.insertAdjacentHTML("beforeend", h); last = shift(last, CHUNK); trim("start"); after();
      }).catch(function () {}).then(function () { loading.end = false; requestAnimationFrame(extend); });
    } else if (!loading.start && sl < cw * 1.5) {
      loading.start = true; var from2 = shift(first, -CHUNK), g2 = gen;
      getHtml(daysUrl(from2, CHUNK)).then(function (h) {
        if (g2 !== gen || shift(first, -CHUNK) !== from2) return;
        var before = tl.scrollWidth, at = tl.scrollLeft;
        track.insertAdjacentHTML("afterbegin", h); first = from2;
        tl.scrollLeft = at + (tl.scrollWidth - before); trim("end"); after();
      }).catch(function () {}).then(function () { loading.start = false; requestAnimationFrame(extend); });
    }
  }
  function goDay(date, smooth) {
    var d = dayEl(date);
    var go = function () {
      d = dayEl(date); if (!d) return;
      var start = d.offsetLeft, end = start + d.offsetWidth, left = start - 48;
      if (date === todayYmd()) {
        /* bring now into view, but keep today the day in view: after
           sundown its evening sits at the left third */
        var f = Math.max(0, Math.min(1, (nowAbs() % 1440 - SUNUP) / (SUNDOWN - SUNUP)));
        var x = start + f * d.offsetWidth;
        if (x > start + tl.clientWidth * 0.75) left = Math.min(x - tl.clientWidth / 3, end - tl.clientWidth / 3 - 1);
      }
      tl.scrollTo({ left: Math.max(0, left), behavior: smooth && !still.matches ? "smooth" : "auto" });
      setTimeout(syncDay, smooth ? 400 : 0);
    };
    if (d) go(); else loadAround(date).then(go);
  }
  function syncDay() {
    if (mode !== "day") return;
    var d = inView(); if (!d) return;
    var date = d.dataset.date, today = date === todayYmd();
    titleEl.textContent = today ? "Today" : (d.dataset.name || "").split(",")[0];
    subEl.textContent = d.dataset.name || "";
    showStats(d.querySelector(".cal-stats-tpl"));
    setUrl(today ? "/calendar" : "/calendar?day=" + date);
  }

  /* a night slides between its folded band and full width */
  function slideNight(n, open) {
    var tog = n.querySelector(".tl-night-toggle");
    var fold = n.querySelector(".tl-night-fold");
    var from = n.getBoundingClientRect().width;
    if (n._anim) { n._anim.cancel(); n._anim = null; }
    if (n._timer) { clearTimeout(n._timer); n._timer = null; }
    var finish = function () {
      if (n._timer) { clearTimeout(n._timer); n._timer = null; }
      if (n._anim) { var a = n._anim; n._anim = null; a.cancel(); }
      n.classList.remove("is-closing");
      if (!open) { n.classList.remove("is-open"); tog.setAttribute("aria-expanded", "false"); fold.setAttribute("aria-expanded", "false"); }
      markShort(n);
    };
    if (open) { n.classList.add("is-open"); tog.setAttribute("aria-expanded", "true"); fold.setAttribute("aria-expanded", "true"); }
    else n.classList.add("is-closing");
    var to = open ? n.querySelector(".tl-night-body").getBoundingClientRect().width : (tog.getBoundingClientRect().width || 36);
    if (still.matches || !n.animate) return finish();
    n._anim = n.animate([{ width: from + "px" }, { width: to + "px" }], { duration: 280, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    n._anim.onfinish = finish;
    n._timer = setTimeout(finish, 400); /* settle even if it never runs (a background tab) */
  }

  /* ---------- the Week ---------- */
  function curWeek() { return wkHost.querySelector(".wk"); }
  function loadWeek(sun) {
    weekSun = sun;
    return getHtml("/partial/cal/week?week=" + sun).then(function (h) {
      if (weekSun !== sun) return;
      /* night bands you opened stay open through saves and week changes */
      var old = curWeek(), early = old && old.classList.contains("open-early"), late = old && old.classList.contains("open-late");
      wkHost.innerHTML = h;
      var w = curWeek();
      if (w) { w.classList.toggle("open-early", !!early); w.classList.toggle("open-late", !!late); syncNightBtns(w); }
      syncWeek(); fitWeek(); markShort(wkHost); placeNow();
    });
  }
  /* #1624: every toggle for a band (axis + one per day column) reports the
     band's open state; keep them all in step with the .wk classes. */
  function syncNightBtns(w) {
    if (!w) return;
    ["early", "late"].forEach(function (h) {
      var open = w.classList.contains("open-" + h);
      w.querySelectorAll('[data-week-night="' + h + '"]').forEach(function (b) {
        b.setAttribute("aria-expanded", String(open));
        /* #1671: the axis fold button is visible in both states, so its name
           flips with the band (Open while closed, Fold while open) — the
           per-day folds are only visible while closed and keep Open. */
        if (b.classList.contains("wk-axis-fold")) {
          var label = b.getAttribute("aria-label");
          if (label) b.setAttribute("aria-label", label.replace(/^(Open|Fold) night/, (open ? "Fold" : "Open") + " night"));
          var tip = b.getAttribute("data-tip");
          if (tip) b.setAttribute("data-tip", tip.replace(/^(Open|Fold) night/, (open ? "Fold" : "Open") + " night"));
        }
      });
    });
  }
  function syncWeek() {
    var w = curWeek(); if (!w || mode !== "week") return;
    titleEl.textContent = w.dataset.title || "";
    subEl.textContent = w.dataset.sub || "";
    showStats(w.querySelector(".cal-stats-tpl"));
    setUrl(w.dataset.week === sundayOf(todayYmd()) ? "/calendar?view=week" : "/calendar?view=week&week=" + w.dataset.week);
  }
  /* the week's visible hours fit the height it has; nights scale with it */
  function fitWeek() {
    var w = curWeek(); if (!w) return;
    var v = w.querySelector(".wkv"), early = w.classList.contains("open-early"), late = w.classList.contains("open-late");
    var hrs = (SUNDOWN - SUNUP) / 60 + (early ? SUNUP / 60 : 0) + (late ? (1440 - SUNDOWN) / 60 : 0);
    var fixed = 48 + (early ? 0 : 24) + (late ? 0 : 24) + 4;
    var fit = (v.clientHeight - fixed) / hrs, ph = Math.max(28, fit);
    v.classList.toggle("is-scrolling", fit < 28);
    v.style.setProperty("--day-h", ph * (SUNDOWN - SUNUP) / 60 + "px");
    v.style.setProperty("--early-h", ph * SUNUP / 60 + "px");
    v.style.setProperty("--late-h", ph * (1440 - SUNDOWN) / 60 + "px");
  }

  /* ---------- views, URL, header ---------- */
  function setUrl(u) { try { if (location.pathname + location.search !== u) history.replaceState(null, "", u); } catch (e) {} }
  /* the view you last picked (Day or Week) comes back when you return to
     the calendar; an explicit ?view=/?day=/?week= link always wins */
  var VIEW_KEY = "zimer.calendar.view";
  function rememberView(m) { try { localStorage.setItem(VIEW_KEY, m); } catch (e) {} }
  function rememberedView() { try { return localStorage.getItem(VIEW_KEY); } catch (e) { return null; } }
  /* #1673: prev/next step a day in Day view and a week in Week view, so
     their names (aria-label and tooltip alike) name the unit they step. */
  function navName(k, m) { return (k === "prev" ? "Previous " : "Next ") + (m === "week" ? "week" : "day"); }
  function syncNavNames(m) {
    root.querySelectorAll('[data-cal-nav="prev"], [data-cal-nav="next"]').forEach(function (b) {
      var name = navName(b.dataset.calNav, m);
      b.setAttribute("aria-label", name);
      b.setAttribute("data-tip", name);
    });
  }
  function setMode(m, date) {
    /* read the day in view before the panels swap (a hidden strip has no layout) */
    var seen = mode === "day" && first && inView() ? inView().dataset.date : null;
    mode = m;
    root.dataset.view = m;
    rememberView(m);
    root.querySelectorAll("[data-cal-view] [data-segment]").forEach(function (a) {
      var on = a.dataset.segment === m;
      a.classList.toggle("is-selected", on);
      if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    });
    root.querySelectorAll("[data-panel]").forEach(function (p) { p.hidden = p.dataset.panel !== m; });
    var today = root.querySelector('[data-cal-nav="today"]'); if (today) today.setAttribute("href", m === "week" ? "/calendar?view=week" : "/calendar");
    syncNavNames(m);
    setPop(statsPop, statsBtn, false);
    if (m === "day") {
      var go = date || (weekSun && !first ? weekSun : null) || todayYmd();
      if (!first) loadAround(go).then(function () { goDay(go, false); });
      else goDay(date || (weekSun ? (sundayOf(todayYmd()) === weekSun ? todayYmd() : weekSun) : todayYmd()), false);
    } else {
      var sun = sundayOf(date || seen || todayYmd());
      var w = curWeek();
      if (w && w.dataset.week === sun) { syncWeek(); fitWeek(); } else loadWeek(sun);
    }
  }

  var statsBtn = document.getElementById("cal-stats-btn"), statsPop = document.getElementById("cal-stats-pop");
  var keyBtn = document.getElementById("cal-key-btn"), keyPop = document.getElementById("cal-key-pop");
  /* #1669: a Show… aria-label flips to Hide… while its pop is open, so the
     button's name matches what clicking it will do (the stats button). */
  function setPop(pop, btn, open) {
    if (!pop) return;
    pop.hidden = !open;
    btn.setAttribute("aria-expanded", String(open));
    var label = btn.getAttribute("aria-label");
    if (label && label.indexOf("Show ") === 0 && open) btn.setAttribute("aria-label", "Hide " + label.slice(5));
    else if (label && label.indexOf("Hide ") === 0 && !open) btn.setAttribute("aria-label", "Show " + label.slice(5));
  }
  /* #1620: on Escape, focus inside a popover returns to that popover's
     button — hiding the popover would otherwise drop it to <body>. */
  function popReturnTarget(active, sPop, kPop, sBtn, kBtn) {
    if (!active) return null;
    if (sPop && sPop.contains(active)) return sBtn;
    if (kPop && kPop.contains(active)) return kBtn;
    return null;
  }
  /* the header button mirrors the stats of what's in view */
  function showStats(tpl) {
    if (!tpl) return;
    document.getElementById("cal-stats-total").textContent = tpl.dataset.total || "";
    document.getElementById("cal-stats-fill").style.width = (tpl.dataset.pct || 0) + "%";
    document.getElementById("cal-stats-target").textContent = tpl.dataset.target ? "of " + tpl.dataset.target : "";
    statsPop.innerHTML = tpl.innerHTML;
  }
  statsBtn.addEventListener("click", function (e) { e.stopPropagation(); setPop(keyPop, keyBtn, false); setPop(statsPop, statsBtn, statsPop.hidden); });
  keyBtn.addEventListener("click", function (e) { e.stopPropagation(); setPop(statsPop, statsBtn, false); setPop(keyPop, keyBtn, keyPop.hidden); });

  /* ---------- clicks ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target;
    /* #1630: pointer side of the #1628 guard — a click on another modal's
       scrim must not close the stats/Key popovers behind that modal. */
    if (!blockedByOtherModal(scrim, document.querySelectorAll(".cal-scrim, .nav-drawer-scrim")) && !t.closest(".cal-pop-anchor")) { setPop(statsPop, statsBtn, false); setPop(keyPop, keyBtn, false); }
    var seg = t.closest("[data-cal-view] [data-segment]");
    if (seg) { e.preventDefault(); if (seg.dataset.segment !== mode) setMode(seg.dataset.segment); return; }
    var nav = t.closest("[data-cal-nav]");
    if (nav) {
      e.preventDefault(); moved = true;
      var k = nav.dataset.calNav;
      if (mode === "day") {
        if (k === "today") goDay(todayYmd(), true);
        else { var cur = inView(); goDay(shift(cur ? cur.dataset.date : todayYmd(), k === "next" ? 1 : -1), true); }
      } else loadWeek(k === "today" ? sundayOf(todayYmd()) : shift(weekSun || sundayOf(todayYmd()), k === "next" ? 7 : -7));
      return;
    }
    var od = t.closest("[data-open-day]");
    if (od) { setMode("day", od.dataset.openDay); return; }
    var wn = t.closest("[data-week-night]");
    if (wn) { var w = wn.closest(".wk"); w.classList.toggle("open-" + wn.dataset.weekNight); syncNightBtns(w); fitWeek(); setTimeout(function () { markShort(w); }, 300); return; }
    var nt = t.closest(".tl-night-toggle");
    if (nt) { slideNight(nt.parentNode, true); return; }
    var nf = t.closest(".tl-night-fold");
    if (nf) { slideNight(nf.closest(".tl-night"), false); return; }
  });

  tl.addEventListener("scroll", function () { requestAnimationFrame(function () { extend(); syncDay(); }); }, { passive: true });
  /* a vertical wheel scrolls the timeline sideways */
  tl.addEventListener("wheel", function (e) {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { tl.scrollLeft += e.deltaY; e.preventDefault(); }
  }, { passive: false });
  ["wheel", "pointerdown", "keydown", "touchstart"].forEach(function (t) { tl.addEventListener(t, function () { moved = true; }, { passive: true }); });
  addEventListener("resize", function () { fitWeek(); markShort(root); });
  if (window.ResizeObserver) new ResizeObserver(function () {
    if (mode === "day" && !moved && first) goDay(root.dataset.day || todayYmd(), false);
    fitWeek();
  }).observe(root);
  if (window.ResizeObserver) new ResizeObserver(function () {
    if (mode === "week") fitWeek();
  }).observe(wkHost);

  /* ---------- card helpers ---------- */
  function contOf(el) { return el.closest(".wk, .tl-track"); }
  function geo(lane) {
    var down = lane.classList.contains("is-down"), r = lane.getBoundingClientRect(), span = +lane.dataset.span;
    return { down: down, span: span, t0: +lane.dataset.t0, R0: down ? r.top : r.left,
      ppm: (down ? r.height : r.width) / span, P: function (ev) { return down ? ev.clientY : ev.clientX; } };
  }
  function minAt(lane, ev) { var g = geo(lane); return g.t0 + (g.P(ev) - g.R0) / g.ppm; }
  /* short cards drop to a single line */
  function markShort(scope) {
    (scope || root).querySelectorAll(".ui-entry-card").forEach(function (c) {
      var r = c.getBoundingClientRect(); if (!r.width && !r.height) return;
      c.classList.toggle("is-short", c.classList.contains("ui-entry-card-down") ? r.height < 36 : r.width < 44);
    });
  }
  /* every saved entry in a view as [a, b) intervals, minus one (never the draft) */
  function busy(cont, skip) {
    var seen = {}, out = [];
    cont.querySelectorAll(".ui-entry-card[data-eid]").forEach(function (p) {
      var id = p.dataset.eid; if (id === skip || id === "draft" || seen[id]) return; seen[id] = 1; out.push([+p.dataset.a, +p.dataset.b]);
    });
    return out;
  }
  /* the free start nearest to `a` for something `len` long; null if none */
  function fit(iv, a, len) {
    var free = function (s) { return iv.every(function (r) { return s + len <= r[0] || s >= r[1]; }); };
    if (free(a)) return a;
    var best = null;
    iv.forEach(function (r) { [r[1], r[0] - len].forEach(function (s) { if (free(s) && (best === null || Math.abs(s - a) < Math.abs(best - a))) best = s; }); });
    return best;
  }
  /* draw an entry [a, b) into every lane of its view it crosses */
  function paint(cont, proto, eid, a, b) {
    cont.querySelectorAll('[data-eid="' + eid + '"]').forEach(function (p) { p.remove(); });
    var down = proto.classList.contains("ui-entry-card-down");
    cont.querySelectorAll(".tl-lane").forEach(function (L) {
      if (L.classList.contains("is-down") !== down) return;
      var t0 = +L.dataset.t0, span = +L.dataset.span, s = Math.max(a, t0), e = Math.min(b, t0 + span);
      if (e <= s) return;
      var el = proto.cloneNode(true);
      el.classList.remove("is-cut-start", "is-cut-end", "is-short");
      if (a < t0) el.classList.add("is-cut-start");
      if (b > t0 + span) el.classList.add("is-cut-end");
      el.style[down ? "top" : "left"] = (s - t0) / span * 100 + "%";
      el.style[down ? "height" : "width"] = (e - s) / span * 100 + "%";
      el.dataset.a = a; el.dataset.b = b;
      var meta = el.querySelector(".ui-entry-card-meta"); if (meta) meta.textContent = clock(a) + " – " + clock(b) + " · " + dur(b - a);
      L.appendChild(el);
    });
    markShort(cont);
  }
  function piecesOf(cont, eid) { return cont.querySelectorAll('[data-eid="' + eid + '"]'); }
  function setDragging(cont, eid, on) { piecesOf(cont, eid).forEach(function (p) { p.classList.toggle("is-dragging", on); p.style.pointerEvents = on ? "none" : ""; }); }

  /* the now line, in every lane that holds now */
  /* now, made easy to find: the line with a head dot, a time tag on the
     ruler, today's elapsed time shaded, and (Week) a faint row across the
     other days at the same time. Moves once a minute; never loops. */
  function nowLabel(abs) { var m = ((abs % 1440) + 1440) % 1440, h = Math.floor(m / 60); return (h % 12 || 12) + ":" + pad(m % 60); }
  function mark(cls) { var e = document.createElement("div"); e.className = cls; e.setAttribute("aria-hidden", "true"); return e; }
  /* the ruler that labels a lane: the day's or night's hour strip, or the Week's axis */
  function rulerFor(L) {
    if (!L.classList.contains("is-down")) return L.parentNode.querySelector(".tl-hours");
    var w = L.closest(".wk"); if (!w) return null;
    var band = L.closest(".wk-band");
    return band ? w.querySelector('.wkv-axis .wk-band[data-half="' + band.dataset.half + '"] .wk-axis-fold') : w.querySelector(".wkv-axis-day");
  }
  function placeNow() {
    var now = nowAbs(), midnight = Math.floor(now / 1440) * 1440, tod = now - midnight;
    root.querySelectorAll(".tl-now, .tl-now-tag, .tl-past, .tl-now-row").forEach(function (n) { n.remove(); });
    root.querySelectorAll(".has-now").forEach(function (n) { n.classList.remove("has-now"); });
    root.querySelectorAll(".tl-lane").forEach(function (L) {
      var t0 = +L.dataset.t0, span = +L.dataset.span, down = L.classList.contains("is-down");
      var side = down ? "top" : "left", size = down ? "height" : "width";
      /* today's elapsed time, shaded under the cards */
      var from = Math.max(t0, midnight), to = Math.min(now, t0 + span);
      if (to > from) {
        var past = mark("tl-past");
        past.style[side] = (from - t0) / span * 100 + "%"; past.style[size] = (to - from) / span * 100 + "%";
        L.insertBefore(past, L.firstChild);
      }
      if (now < t0 || now >= t0 + span) {
        /* Week: the same time of day, faintly, across the other days */
        var lod = ((t0 % 1440) + 1440) % 1440;
        if (down && tod >= lod && tod < lod + span) { var row = mark("tl-now-row"); row.style.top = (tod - lod) / span * 100 + "%"; L.appendChild(row); }
        return;
      }
      var at = (now - t0) / span * 100 + "%";
      var line = mark("tl-now"); line.style[side] = at; L.appendChild(line);
      /* a folded night that holds now shows it on its band */
      var fold = L.closest(".tl-night, .wk-band"); if (fold) fold.classList.add("has-now");
      var ruler = rulerFor(L);
      if (ruler) { var tag = mark("tl-now-tag"); tag.textContent = nowLabel(now); tag.style[side] = at; ruler.appendChild(tag); }
    });
  }
  setInterval(placeNow, 60000);

  /* ---------- saving ---------- */
  function timesOf(a, b, zone, fd) {
    var z = zone || TZ;
    fd.set("start_time", ymdOf(Math.floor(a / 1440)) + "T" + hm(a));
    fd.set("end_time", ymdOf(Math.floor(b / 1440)) + "T" + hm(b));
    if (z) fd.set("entry_tz", z);
  }
  /* re-render what changed: the touched days (and the night before them) or the week */
  function refresh(aMin, bMin) {
    if (navigating) return Promise.resolve();
    if (mode === "week") return loadWeek(weekSun);
    var fromD = ymdOf(Math.floor(aMin / 1440) - 1), toD = ymdOf(Math.floor((bMin - 1) / 1440));
    if (fromD < first) fromD = first; if (toD > last) toD = last;
    var n = Math.min(31, idxOf(toD) - idxOf(fromD) + 1);
    if (n < 1) return Promise.resolve();
    var at = tl.scrollLeft;
    return getHtml(daysUrl(fromD, n)).then(function (h) {
      var tmp = document.createElement("div"); tmp.innerHTML = h;
      tmp.querySelectorAll(".tl-day").forEach(function (nd) {
        var old = dayEl(nd.dataset.date); if (!old) return;
        var oldNight = old.nextElementSibling, newNight = nd.nextElementSibling;
        var keepOpen = oldNight && oldNight.classList.contains("is-open");
        if (newNight && keepOpen) { newNight.classList.add("is-open"); newNight.querySelector(".tl-night-toggle").setAttribute("aria-expanded", "true"); }
        old.replaceWith(nd);
        if (oldNight && oldNight.classList.contains("tl-night") && newNight) oldNight.replaceWith(newNight);
      });
      tl.scrollLeft = at; after(); syncDay();
    });
  }
  function persist(card, a, b, oa, ob, refocus) {
    var fd = new URLSearchParams();
    fd.set("description", card.dataset.desc || "");
    fd.set("project_id", card.dataset.projectId || "");
    timesOf(a, b, card.dataset.tz, fd);
    return fetch("/entries/" + card.dataset.eid, { method: "POST", body: fd, headers: HX }).then(function (r) {
      bailIfBounced(r);
      /* #1581: the server refuses a time that lands on another entry; the
         re-render below puts the card back */
      if (!r.ok) return r.text().then(function (t) { throw new Error(r.status === 409 ? t : "Couldn’t save — try again."); });
    }).catch(function (ex) { if (!isBail(ex) && window.tkSnackbar) window.tkSnackbar(ex.message); }).then(function () { return refresh(Math.min(a, oa), Math.max(b, ob)); }).then(function () {
      /* keyboard edits keep focus on the card through the re-render */
      if (!refocus) return;
      var c = root.querySelector('.ui-entry-card[data-eid="' + card.dataset.eid + '"]');
      if (c) c.focus();
    });
  }

  /* ---------- pointer: hover slot, create, move, resize ---------- */
  var drag = null, slot = null;
  function hideSlot() { if (slot) { slot.remove(); slot = null; } }
  function editable(c) { return !c.dataset.locked && !c.classList.contains("is-running"); }
  /* #1617: a live drag locks text selection page-wide (style.css) and drops
     any selection already made, so nothing highlights — Safari included. */
  function lockSelect(on) {
    document.documentElement.classList.toggle("cal-dragging", on);
    var sel = on && window.getSelection && window.getSelection();
    if (sel && sel.rangeCount) sel.removeAllRanges();
  }
  document.addEventListener("selectstart", function (e) { if (drag) e.preventDefault(); });
  document.addEventListener("pointerdown", function (e) {
    if (e.button !== 0) return;
    var lane = e.target.closest(".tl-lane"); if (!lane || !root.contains(lane)) return;
    e.preventDefault(); /* no selection or native drag starts from a lane */
    var card = e.target.closest(".ui-entry-card"), cont = contOf(lane), g = geo(lane);
    hideSlot();
    if (card) {
      var a = +card.dataset.a, b = +card.dataset.b, p = minAt(lane, e), r = card.getBoundingClientRect();
      /* the card's edge grips resize it (entry-card.ts draws them on uncut edges) */
      var h = e.target.closest(".ui-entry-card-handle"), edge = h ? h.dataset.edge : null;
      drag = { kind: "card", card: card, cont: cont, lane: lane, x0: e.clientX, y0: e.clientY, a: a, b: b, na: a, nb: b, grab: p - a,
        edge: edge, live: false, iv: busy(cont, card.dataset.eid), proto: card.cloneNode(true) };
    } else {
      var s = Math.floor((g.P(e) - g.R0) / g.ppm / SNAP) * SNAP;
      drag = { kind: "new", lane: lane, cont: cont, x0: e.clientX, y0: e.clientY, s: g.t0 + s, live: false };
    }
    try { lane.setPointerCapture(e.pointerId); } catch (x) {}
  });
  function startNew() {
    var iv = busy(drag.cont, null), S = drag.s, lo = -Infinity, hi = Infinity;
    if (iv.some(function (r) { return S >= r[0] && S < r[1]; })) { drag = null; return false; }
    iv.forEach(function (r) { if (r[1] <= S) lo = Math.max(lo, r[1]); if (r[0] > S) hi = Math.min(hi, r[0]); });
    if (hi - S < SNAP) { drag = null; return false; }
    drag.lo = lo; drag.hi = hi;
    var proto = document.createElement("div");
    proto.className = "ui-entry-card ui-entry-card-" + (drag.lane.classList.contains("is-down") ? "down" : "across") + " is-draft";
    proto.innerHTML = '<div class="ui-entry-card-body"><div class="ui-entry-card-title">New entry</div><div class="ui-entry-card-meta"></div></div>';
    proto.dataset.eid = "draft";
    drag.proto = proto;
    return true;
  }
  document.addEventListener("pointermove", function (e) {
    if (drag) {
      if (!drag.live) {
        if (Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) < 5) return;
        if (drag.kind === "card" && !editable(drag.card)) { drag = null; return; }
        if (drag.kind === "new" && !startNew()) return;
        drag.live = true; lockSelect(true);
        if (drag.kind === "card") setDragging(drag.cont, drag.card.dataset.eid, true);
      }
      var hit = document.elementFromPoint(e.clientX, e.clientY), L = hit && hit.closest(".tl-lane");
      if (L && drag.cont.contains(L) && L.classList.contains("is-down") === drag.lane.classList.contains("is-down")) drag.lane = L;
      var p = minAt(drag.lane, e), na, nb;
      if (drag.kind === "new") {
        var c = Math.round(p / SNAP) * SNAP;
        na = Math.max(drag.lo, Math.min(drag.s, c)); nb = Math.min(drag.hi, Math.max(drag.s + SNAP, c));
      } else if (drag.edge) {
        var lo = -Infinity, hi = Infinity, A = drag.a, B = drag.b;
        drag.iv.forEach(function (r) { if (r[1] <= A) lo = Math.max(lo, r[1]); if (r[0] >= B) hi = Math.min(hi, r[0]); });
        var q = Math.round(p / SNAP) * SNAP;
        if (drag.edge === "start") { na = Math.max(lo, Math.min(q, B - SNAP)); nb = B; }
        else { na = A; nb = Math.min(hi, Math.max(q, A + SNAP)); }
      } else {
        var len = drag.b - drag.a, s = fit(drag.iv, Math.round((p - drag.grab) / SNAP) * SNAP, len);
        if (s === null) return;
        na = s; nb = s + len;
      }
      if (na === drag.na && nb === drag.nb && drag.painted) return;
      drag.na = na; drag.nb = nb; drag.painted = true;
      paint(drag.cont, drag.proto, drag.kind === "new" ? "draft" : drag.card.dataset.eid, na, nb);
      if (drag.kind === "card") setDragging(drag.cont, drag.card.dataset.eid, true);
      return;
    }
    /* hover: the 15-minute slot under the cursor, with its time */
    var lane = e.target.closest && e.target.closest(".tl-lane");
    if (!lane || !root.contains(lane) || e.target.closest(".ui-entry-card")) return hideSlot();
    var g = geo(lane), a = Math.max(0, Math.min(g.span - SNAP, Math.floor((g.P(e) - g.R0) / g.ppm / SNAP) * SNAP));
    if (!slot || slot.parentNode !== lane) { hideSlot(); slot = document.createElement("div"); slot.className = "tl-slot"; slot.setAttribute("aria-hidden", "true"); slot.innerHTML = "<span></span>"; lane.appendChild(slot); }
    slot.style[g.down ? "top" : "left"] = a / g.span * 100 + "%";
    slot.style[g.down ? "height" : "width"] = SNAP / g.span * 100 + "%";
    slot.firstChild.textContent = clock(g.t0 + a);
  });
  document.addEventListener("pointerleave", hideSlot);
  document.addEventListener("pointercancel", function () { if (drag && drag.live) { if (drag.kind === "new") clearDraft(); else refresh(drag.a, drag.b); } drag = null; lockSelect(false); });
  document.addEventListener("pointerup", function () {
    var d = drag; drag = null; lockSelect(false); if (!d) return;
    if (!d.live) { if (d.kind === "card") openEdit(d.card); return; }
    if (d.kind === "new") { openCreate(d.na, d.nb); return; }
    setDragging(d.cont, d.card.dataset.eid, false);
    if (d.na !== d.a || d.nb !== d.b) persist(d.card, d.na, d.nb, d.a, d.b);
  });
  function clearDraft() { root.querySelectorAll('[data-eid="draft"]').forEach(function (p) { p.remove(); }); }

  /* ---------- keyboard ---------- */
  /* #1628: another modal above the calendar (the nav drawer, the
     tkConfirm dialog, the entry/client dialogs) owns the keyboard —
     the calendar's keys must not step the view, move cards, or close
     popovers behind it. The scrims are .cal-scrim / .nav-drawer-scrim
     elements; the calendar's own dialog is the one exception, and the
     confirm scrim carries no hidden attribute while it is open. */
  function blockedByOtherModal(own, scrims) {
    for (var i = 0; i < scrims.length; i++) {
      var s = scrims[i];
      if (s && s !== own && !s.hidden) return true;
    }
    return false;
  }
  var kbTimer = null;
  document.addEventListener("keydown", function (e) {
    if (blockedByOtherModal(scrim, document.querySelectorAll(".cal-scrim, .nav-drawer-scrim"))) return;
    if (!scrim.hidden) {
      if (e.key === "Escape") close();
      else if (e.key === "Tab" && window.tkTrapTab) window.tkTrapTab(scrim, e);
      return;
    }
    if (e.key === "Escape") {
      var backBtn = popReturnTarget(document.activeElement, statsPop, keyPop, statsBtn, keyBtn);
      setPop(statsPop, statsBtn, false); setPop(keyPop, keyBtn, false);
      if (backBtn) backBtn.focus();
      return;
    }
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    var card = e.target.closest && e.target.closest(".ui-entry-card[data-eid]");
    /* #530: cards are role="button": Enter/Space opens the editor */
    if (card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openEdit(card); return; }
    if (card && e.key.indexOf("Arrow") === 0) {
      /* arrows along the card's lane move it 15 minutes; Shift resizes its end */
      var down = card.classList.contains("ui-entry-card-down");
      var fwd = down ? "ArrowDown" : "ArrowRight", back = down ? "ArrowUp" : "ArrowLeft";
      if ((e.key !== fwd && e.key !== back) || !editable(card)) return;
      e.preventDefault();
      var cont = contOf(card), eid = card.dataset.eid, a = +card.dataset.a, b = +card.dataset.b, step = e.key === fwd ? SNAP : -SNAP;
      var iv = busy(cont, eid), na = a, nb = b;
      if (e.shiftKey) {
        var hi = Infinity; iv.forEach(function (r) { if (r[0] >= b) hi = Math.min(hi, r[0]); });
        nb = Math.min(hi, Math.max(a + SNAP, b + step));
      } else { var s = fit(iv, a + step, b - a); if (s === null) return; na = s; nb = s + (b - a); }
      if (!card._orig) card._orig = [a, b];
      paint(cont, card.cloneNode(true), eid, na, nb);
      var nc = cont.querySelector('[data-eid="' + eid + '"]'); if (nc) { nc._orig = card._orig; nc.focus(); }
      clearTimeout(kbTimer);
      kbTimer = setTimeout(function () { var c = cont.querySelector('[data-eid="' + eid + '"]'); if (c) persist(c, +c.dataset.a, +c.dataset.b, c._orig[0], c._orig[1], true); }, 700);
      return;
    }
    /* ← → step the view when nothing else wants them */
    if (!card && (e.key === "ArrowLeft" || e.key === "ArrowRight") && !e.metaKey && !e.ctrlKey && !e.altKey) {
      var b2 = root.querySelector('[data-cal-nav="' + (e.key === "ArrowLeft" ? "prev" : "next") + '"]');
      if (b2) { e.preventDefault(); b2.click(); }
    }
  });

  /* ---------- the entry dialog ---------- */
  var scrim = document.getElementById("cal-scrim");
  var dialog = scrim.querySelector(".cal-dialog");
  var dTitle = document.getElementById("cal-dialog-title"), dateLine = document.getElementById("cal-dialog-date");
  var desc = document.getElementById("cal-desc"), project = document.getElementById("cal-project");
  var billable = document.getElementById("cal-billable"); /* #1082 */
  var startI = document.getElementById("cal-start"), endI = document.getElementById("cal-end");
  var durEl = document.getElementById("cal-dur"), err = document.getElementById("cal-error");
  var lockNote = document.getElementById("cal-locked"), delBtn = document.getElementById("cal-delete"), saveBtn = document.getElementById("cal-save");
  var dMode = "create", editCard = null, dayIdx = 0, opener = null, saving = false; /* #930: one save in flight */
  var scrimGen = 0;
  function showScrim() { scrimGen++; scrim.hidden = false; void scrim.offsetWidth; scrim.classList.add("open"); }
  function hideScrim() {
    var gen = ++scrimGen, done = false;
    scrim.classList.remove("open");
    var finish = function () { if (done || gen !== scrimGen) return; done = true; scrim.hidden = true; };
    dialog.addEventListener("transitionend", function onEnd(e) { if (e.target === dialog && e.propertyName === "transform") { dialog.removeEventListener("transitionend", onEnd); finish(); } });
    setTimeout(finish, 400);
  }
  function toMin(t) { var p = (t || "00:00").split(":"); return +p[0] * 60 + +p[1]; }
  /* an end at or before the start runs into the next day */
  function span() { var s = toMin(startI.value), e = toMin(endI.value); return e > s ? [s, e] : [s, e + 1440]; }
  function updDur() { var sp = span(); durEl.textContent = dur(sp[1] - sp[0]) + (sp[1] > 1440 ? " (ends next day)" : ""); }
  startI.addEventListener("input", updDur); endI.addEventListener("input", updDur);
  function lockFields(locked) {
    [desc, project, billable, startI, endI].forEach(function (f) { f.disabled = locked; });
    saveBtn.hidden = locked;
  }
  function openDialog(a, b) {
    dayIdx = Math.floor(a / 1440);
    var d = new Date(dayIdx * 864e5);
    dateLine.textContent = d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
    startI.value = hm(a); endI.value = hm(b); updDur();
    err.hidden = true; saving = false; saveBtn.disabled = false;
    showScrim();
  }
  function openCreate(a, b) {
    dMode = "create"; editCard = null; opener = null;
    dTitle.textContent = "New entry"; delBtn.hidden = true; lockNote.hidden = true;
    desc.value = ""; project.value = ""; billable.checked = true; /* #1082: new time is billable */
    lockFields(false); openDialog(a, b); desc.focus();
  }
  function openEdit(card) {
    dMode = "edit"; editCard = card; opener = card;
    var locked = card.dataset.locked || ""; /* #334: sent/paid time opens read-only */
    var running = card.classList.contains("is-running"); /* #462: the Zimer owns the running entry */
    dTitle.textContent = locked ? "Entry (Zinvoiced)" : "Edit entry";
    delBtn.hidden = !!locked || running;
    desc.value = card.dataset.desc || ""; project.value = card.dataset.projectId || "";
    billable.checked = card.dataset.billable !== "0";
    lockNote.hidden = !locked;
    if (locked) lockNote.textContent = "Zinvoiced on " + locked + " — this time can’t be edited.";
    lockFields(!!locked);
    openDialog(+card.dataset.a, +card.dataset.b);
    if (!locked) desc.focus();
  }
  /* #513: focus returns to the card that opened the dialog */
  function close() {
    hideScrim(); clearDraft();
    if (opener && document.contains(opener)) opener.focus();
    opener = null;
  }
  document.getElementById("cal-cancel").addEventListener("click", close);
  document.getElementById("cal-close").addEventListener("click", close);
  scrim.addEventListener("click", function (e) { if (e.target === scrim) close(); });
  function fail(msg) { err.textContent = msg; err.hidden = false; }
  saveBtn.addEventListener("click", function () {
    if (saving) return;
    var sp = span(), a = dayIdx * 1440 + sp[0], b = dayIdx * 1440 + sp[1];
    if (!(b > a)) return fail("End time must be after start time.");
    var cont = mode === "week" ? curWeek() : track;
    if (cont) {
      var iv = busy(cont, dMode === "edit" ? editCard.dataset.eid : null);
      if (iv.some(function (r) { return a < r[1] && b > r[0]; })) return fail("That overlaps another entry. Pick a free time.");
    }
    saving = true; saveBtn.disabled = true;
    var fd = new URLSearchParams();
    fd.set("description", desc.value);
    fd.set("project_id", project.value);
    fd.set("billable", billable.checked ? "1" : "0");
    var oa = a, ob = b;
    if (dMode === "edit") { timesOf(a, b, editCard.dataset.tz, fd); oa = +editCard.dataset.a; ob = +editCard.dataset.b; }
    else timesOf(a, b, TZ, fd);
    fetch(dMode === "create" ? "/entries" : "/entries/" + editCard.dataset.eid, { method: "POST", body: fd, headers: HX }).then(function (r) {
      bailIfBounced(r);
      if (r.status === 409) return r.text().then(function (t) { throw new Error(t); }); /* #1581 */
      if (!r.ok) throw new Error(r.status === 403 ? "This time is Zinvoiced and can’t be edited." : "Couldn’t save — try again.");
      close(); return refresh(Math.min(a, oa), Math.max(b, ob));
    }).catch(function (ex) { if (isBail(ex)) return; saving = false; saveBtn.disabled = false; fail(ex.message); });
  });
  delBtn.addEventListener("click", function () {
    /* #464: the shared confirm dialog */
    window.tkConfirm("Delete this entry? This cannot be undone.", "Delete entry").then(function (ok) {
      if (!ok) return;
      var a = +editCard.dataset.a, b = +editCard.dataset.b;
      fetch("/entries/" + editCard.dataset.eid, { method: "DELETE", headers: HX }).then(function (r) {
        bailIfBounced(r);
        if (!r.ok && r.status !== 404) throw new Error("Couldn’t delete — try again."); /* #1478: gone already is fine */
        close(); refresh(a, b);
      }).catch(function (ex) { if (!isBail(ex)) fail(ex.message); });
    });
  });

  /* ---------- start ---------- */
  if (!/[?&](view|day|week)=/.test(location.search) && rememberedView() === "week") mode = "week";
  if (mode === "week") setMode("week", root.dataset.week || undefined);
  else loadAround(root.dataset.day || todayYmd()).then(function () { goDay(root.dataset.day || todayYmd(), false); });

  /* exposed for tests */
  window.TkCal = { fit: fit, sundayOf: sundayOf, idxOf: idxOf, ymdOf: ymdOf };
})();
