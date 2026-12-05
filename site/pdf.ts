/**
 * Hand-rolled PDF invoice generator — zero dependencies.
 *
 * Builds a self-contained PDF (Helvetica + Helvetica-Bold, both PDF base-14
 * fonts so no embedding needed). All text is sanitized to ASCII so string
 * lengths equal byte lengths for the xref table.
 *
 * Renders a single invoice design (Modern, #233): dark header band, pumpkin
 * accent rule, status badge, letter-spaced labels, zebra rows, tinted total
 * row. Shared assembly (pages → xref PDF) lives in assemblePdf.
 */

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { resourcePath } from "./lib/paths.ts"; /* #519 */
import { fmtDur } from "./lib/format.ts";

export type PdfLineItem = {
  description: string;
  hours: number;
  rate: number;
  amount: number;
  dateFrom?: string | null; // #243: YYYY-MM-DD, per-line billing dates
  dateTo?: string | null;
  /** #1209: a flat charge — Hours and Rate print as a dash. */
  fixed?: boolean;
};

/** #899: one day of tracked time behind the invoice (YYYY-MM-DD). */
export type PdfTimeDay = { date: string; hours: number };

export type PdfInvoice = {
  number: string;
  status: string;
  clientName: string;
  clientAddress?: string; // #627: multi-line, rendered under the name
  clientEmail?: string; // #627: rendered under the address
  issueDate: string; // YYYY-MM-DD
  dueDate: string | null; // YYYY-MM-DD
  /** #1350: "Nov 7 – Nov 20, 2026" — only when the Zinvoice stores its own
      period; otherwise the per-line Date column says it (#624). */
  period?: string;
  hideDue?: boolean; // #295: pay-when-paid has no fixed due date — suppress the due line
  items: PdfLineItem[];
  subtotal: number;
  tax: number;
  taxRate: number;
  total: number;
  notes: string;
  /** #899: per-day tracked hours behind the invoice — renders as a
      second-page bar chart when present and non-empty. */
  timeBreakdown?: PdfTimeDay[];
  /** #1049: the chart's total when it must equal the billed line items
      (per-day sums can differ by 0.01h); defaults to the day sum. */
  timeBreakdownTotal?: number;
  fromName?: string; // #233: business profile, shown by the modern template
  fromEmail?: string;
  fromAddress?: string;
  terms?: string; // #243: plain-language payment terms near the totals
  payUrl?: string; // #243: public invoice URL — the payment instruction
  /** The page behind payUrl can take a card payment (a Stripe link exists).
      Without it the link only shows the invoice: label it VIEW, not PAY. */
  payByCard?: boolean;
  /** Sent and past its due date: badge OVERDUE (red), "Was due …". */
  overdue?: boolean;
  /** The business's own "how to pay" text (bank transfer, check…), from
      Settings. Printed on unpaid invoices — often the only way to pay. */
  paymentInstructions?: string;
};

/* Widths (units per 1000) for the only glyphs used in right-aligned numerics. */
const NUM_WIDTHS: Record<string, number> = {
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556,
  "6": 556, "7": 556, "8": 556, "9": 556,
  ".": 278, ",": 278, "$": 556, " ": 278, "%": 889, "-": 333,
};

/* Fonts use WinAnsiEncoding, so these typographic characters print as
   themselves (octal codes in the content stream) instead of being flattened
   to ASCII. Anything else outside printable ASCII still becomes "?". */
const WIN_ANSI: Record<string, string> = {
  "–": "\\226", "—": "\\227", "‘": "\\221", "’": "\\222",
  "“": "\\223", "”": "\\224", "•": "\\225", "…": "\\205",
  "·": "\\267", " ": " ", "−": "-", "„": '"', "‚": "'",
};

function escPdf(s: string): string {
  let out = "";
  for (const ch of s) {
    if (WIN_ANSI[ch] !== undefined) out += WIN_ANSI[ch];
    else if (/[\x20-\x7e]/.test(ch)) out += ch === "\\" || ch === "(" || ch === ")" ? "\\" + ch : ch;
    else out += "?";
  }
  return out;
}

/* Helvetica / Helvetica-Bold advance widths (AFM, per 1000 em) for ASCII
   32–126, plus the WinAnsi extras above. Right-aligned text (From block,
   invoice number, totals, labels) is placed with these, so edges line up. */
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
const EXTRA_W: Record<string, [number, number]> = {
  "–": [556, 556], "—": [1000, 1000], "‘": [222, 278], "’": [222, 278],
  "“": [333, 500], "”": [333, 500], "•": [350, 350], "…": [1000, 1000], "·": [278, 278],
};

function textWidth(s: string, size: number, bold = false): number {
  const table = bold ? HELV_B : HELV;
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    w += c >= 32 && c <= 126 ? table[c - 32] : EXTRA_W[ch]?.[bold ? 1 : 0] ?? 556;
  }
  return (w * size) / 1000;
}

/* Kept name for the numeric call sites. */
function numWidth(s: string, size: number): number {
  return textWidth(s, size);
}

function money(n: number): string {
  const r = Math.round(n * 100) / 100;
  return "$" + r.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (Number.isNaN(y) || !m || !d || m < 1 || m > 12) return ymd;
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

/* #243: short date forms for line items ("Sep 11") and ranges. */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDateShort(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (Number.isNaN(y) || !m || !d || m < 1 || m > 12) return ymd;
  return `${MONTHS[m - 1]} ${d}`;
}
/** #243: per-line date cell — "Sep 11" or "Aug 31 – Sep 11". */
function lineDate(it: PdfLineItem): string {
  if (!it.dateFrom) return "";
  return it.dateTo && it.dateTo !== it.dateFrom
    ? `${fmtDateShort(it.dateFrom)} – ${fmtDateShort(it.dateTo)}`
    : fmtDateShort(it.dateFrom);
}
/** #243: simple word-wrap paragraph for short blocks like payment terms. */
function para(doc: PdfDoc, text: string, size: number) {
  let line = "";
  for (const w of text.split(/\s+/)) {
    const trial = line ? line + " " + w : w;
    if (trial.length * size * 0.5 > RIGHT - M && line) {
      doc.text(M, doc.y, size, line);
      doc.y -= size + 4;
      if (doc.y < 80) doc.newPage();
      line = w;
    } else line = trial;
  }
  if (line) { doc.text(M, doc.y, size, line); doc.y -= size + 4; }
}

const PAGE_W = 612; // Letter
const PAGE_H = 792;
const M = 56; // margin
const RIGHT = PAGE_W - M;

/** Drawing context: templates emit PDF content-stream commands into pages. */
class PdfDoc {
  pages: string[][] = [[]];
  y = PAGE_H - M;
  private get cmds(): string[] { return this.pages[this.pages.length - 1]; }
  text(x: number, yy: number, size: number, s: string, bold = false, gray = false, rgb?: [number, number, number]) {
    /* #233: always emit an explicit fill color — fill() leaves the graphics
       state dirty, and text would otherwise inherit the last fill color. */
    const fillRgb = Array.isArray(rgb) ? rgb : null;
    const color = fillRgb ? `${fillRgb[0].toFixed(3)} ${fillRgb[1].toFixed(3)} ${fillRgb[2].toFixed(3)} rg ` : gray ? "0.45 0.45 0.45 rg " : "0 0 0 rg ";
    this.cmds.push(`BT ${color}/F${bold ? 2 : 1} ${size} Tf ${x.toFixed(1)} ${yy.toFixed(1)} Td (${escPdf(s)}) Tj ET`);
  }
  /** Letter-spaced caps label. The spacing is the PDF's character spacing
      (Tc), so the text itself stays "BILL TO" — copy, search and screen
      readers read the word, not one letter per word. */
  label(x: number, yy: number, size: number, s: string, rgb: [number, number, number] | "gray" = "gray", alignRight = false) {
    const color = rgb === "gray" ? "0.45 0.45 0.45 rg " : `${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg `;
    const tc = trackedTc(size);
    const xx = alignRight ? x - labelWidth(s, size) : x;
    this.cmds.push(`BT ${color}/F2 ${size} Tf ${tc.toFixed(2)} Tc ${xx.toFixed(1)} ${yy.toFixed(1)} Td (${escPdf(s)}) Tj 0 Tc ET`);
  }
  rtext(rightX: number, yy: number, size: number, s: string, bold = false, gray: boolean | [number, number, number] = false) {
    this.text(rightX - textWidth(s, size, bold), yy, size, s, bold, gray === true, Array.isArray(gray) ? gray : undefined);
  }
  /** #233: filled rectangle — bands, zebra rows, badges, tinted totals. */
  fill(x: number, yy: number, w: number, h: number, rgb: [number, number, number]) {
    this.cmds.push(`${rgb[0].toFixed(3)} ${rgb[1].toFixed(3)} ${rgb[2].toFixed(3)} rg ${x.toFixed(1)} ${yy.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
  }
  rule(yy: number, w = 1) {
    this.cmds.push(`${w} w ${M} ${yy} m ${RIGHT} ${yy} l S`);
  }
  /** Push a raw content-stream command (for vector art like the logo). */
  raw(s: string) {
    this.cmds.push(s);
  }
  newPage() {
    this.pages.push([]);
    this.y = PAGE_H - M;
  }
}

/* ---------------- brand logo (#241) ----------------
 * The logo lives in site/static/logo.svg — the single source of truth.
 * Its artwork is stroked paths using absolute M/L/C commands plus one filled
 * circle, which map directly onto PDF path operators (m/l/c + S for strokes,
 * 4-bezier circle + f for the dot). Parsed once and cached; if the SVG ever
 * can't be parsed the invoice simply renders without the mark. */

interface LogoCmd { op: string; pts: number[] }
interface LogoArt { strokeW: number; strokes: LogoCmd[][]; dots: { cx: number; cy: number; r: number }[] }

let logoArt: LogoArt | null | undefined;

function tokenizePath(d: string): LogoCmd[] {
  const toks = d.match(/[MLCZ]|-?\d*\.?\d+/gi) || [];
  const cmds: LogoCmd[] = [];
  const need: Record<string, number> = { M: 2, L: 2, C: 6, Z: 0 };
  for (const t of toks) {
    if (/^[MLCZ]$/i.test(t)) cmds.push({ op: t.toUpperCase(), pts: [] });
    else if (cmds.length) cmds[cmds.length - 1].pts.push(parseFloat(t));
  }
  return cmds.filter(c => (need[c.op] ?? -1) === c.pts.length && c.op !== "Z");
}

function loadLogoArt(): LogoArt | null {
  if (logoArt !== undefined) return logoArt;
  logoArt = null;
  try {
    const svg = readFileSync(
      /* #519: logo ships in the exe-relative resources dir in a compiled binary */
      join(resourcePath("static", resolve(import.meta.dir, "static")), "logo.svg"),
      "utf8",
    );
    const strokeW = parseFloat(svg.match(/stroke-width="([\d.]+)"/)?.[1] || "4") || 4;
    const strokes: LogoCmd[][] = [];
    for (const m of svg.matchAll(/<path\b[^>]*?d="([^"]*)"[^>]*?>/g)) {
      const cmds = tokenizePath(m[1]);
      if (cmds.length) strokes.push(cmds);
    }
    const dots: LogoArt["dots"] = [];
    for (const m of svg.matchAll(/<circle\b[^>]*?>/g)) {
      const tag = m[0];
      const num = (n: string) => { const v = tag.match(new RegExp(`${n}="([\\d.]+)"`))?.[1]; return v === undefined ? null : parseFloat(v); };
      const cx = num("cx"), cy = num("cy"), r = num("r");
      if (cx !== null && cy !== null && r !== null) dots.push({ cx, cy, r });
    }
    if (strokes.length || dots.length) logoArt = { strokeW, strokes, dots };
  } catch {
    /* missing/unparseable logo: invoice renders without the mark */
  }
  return logoArt;
}

/** Draw the brand mark with its top-left at (x, topY), `size` pt tall,
    in the given color. SVG is y-down; PDF is y-up, so Y flips. */
function drawLogo(doc: PdfDoc, x: number, topY: number, size: number, rgb: [number, number, number]) {
  const art = loadLogoArt();
  if (!art) return;
  const s = size / 64;
  const X = (v: number) => (x + s * v).toFixed(2);
  const Y = (v: number) => (topY - s * v).toFixed(2);
  const col = rgb.map(c => c.toFixed(3)).join(" ");
  const parts: string[] = ["q"];
  if (art.strokes.length) {
    parts.push(`${col} RG ${(art.strokeW * s).toFixed(2)} w 1 J 1 j`);
    for (const p of art.strokes) {
      parts.push(p.map(c =>
        c.pts.map((v, i) => (i % 2 === 0 ? X(v) : Y(v))).join(" ") + " " + c.op.toLowerCase()
      ).join(" "));
    }
    parts.push("S");
  }
  for (const d of art.dots) {
    /* filled circle as 4 cubic beziers (kappa = 0.5523) */
    const k = 0.5523 * d.r;
    const seg = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number) =>
      `${X(x1)} ${Y(y1)} m ${X(x2)} ${Y(y2)} ${X(x3)} ${Y(y3)} ${X(x4)} ${Y(y4)} c`;
    parts.push(`${col} rg ` + seg(d.cx + d.r, d.cy, d.cx + d.r, d.cy + k, d.cx + k, d.cy + d.r, d.cx, d.cy + d.r)
      + " " + seg(d.cx, d.cy + d.r, d.cx - k, d.cy + d.r, d.cx - d.r, d.cy + k, d.cx - d.r, d.cy)
      + " " + seg(d.cx - d.r, d.cy, d.cx - d.r, d.cy - k, d.cx - k, d.cy - d.r, d.cx, d.cy - d.r)
      + " " + seg(d.cx, d.cy - d.r, d.cx + k, d.cy - d.r, d.cx + d.r, d.cy - k, d.cx + d.r, d.cy) + " f");
  }
  parts.push("Q");
  doc.raw(parts.join(" "));
}

/* ---------------- modern (#233) ----------------
 * Dark header band with a pumpkin accent rule, status as a filled badge,
 * letter-spaced labels, zebra-striped line items, tinted total row. */
const PUMPKIN: [number, number, number] = [0.984, 0.573, 0.235]; // #fb923c
const INK: [number, number, number] = [0.11, 0.11, 0.13];
const PAPER: [number, number, number] = [0.965, 0.965, 0.967];
const TINT: [number, number, number] = [1.0, 0.961, 0.882];
const WHITE: [number, number, number] = [1, 1, 1];
const SOFT: [number, number, number] = [0.72, 0.72, 0.74];

function capsWidth(s: string, size: number): number {
  return textWidth(s, size, true);
}

/* Tracking for caps labels: ~0.28em between letters — the same rhythm the
   old space-between-letters labels had. */
function trackedTc(size: number): number { return size * 0.28; }
/* Rendered width of a tracked label: glyphs plus Tc after every character
   but the last (Tc also applies to the word space). */
function labelWidth(s: string, size: number): number {
  return capsWidth(s, size) + trackedTc(size) * Math.max(0, [...s].length - 1);
}

/** Word-wrap to a character budget (Helvetica ~0.5em per char at the cell's
 *  size); words longer than a line are split. */
function wrapChars(text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (let w of text.trim().split(/\s+/)) {
    while (w.length > max) {
      if (line) { out.push(line); line = ""; }
      out.push(w.slice(0, max)); w = w.slice(max);
    }
    const trial = line ? `${line} ${w}` : w;
    if (trial.length > max && line) { out.push(line); line = w; } else line = trial;
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

/* #831: the PDF badge agrees with the list's status pill — a draft was never
   sent, so it reads DRAFT on a neutral gray instead of the amber UNPAID
   reserved for sent invoices awaiting payment. */
const DRAFT_GRAY: [number, number, number] = [0.62, 0.63, 0.65];
const OVERDUE_RED: [number, number, number] = [0.86, 0.25, 0.25];
function statusBadge(doc: PdfDoc, rightX: number, yy: number, inv: PdfInvoice) {
  const paid = inv.status === "paid";
  const draft = inv.status === "draft";
  /* The badge only says something the page doesn't: PAID, DRAFT, OVERDUE.
     A sent invoice that isn't late gets none — its due date is stated once,
     under the total ("UNPAID" before the due date read like a demand). A
     sent invoice with no due date (pay-when-paid) keeps UNPAID. */
  const hasDue = !!inv.dueDate && !inv.hideDue;
  if (!paid && !draft && !inv.overdue && hasDue) return;
  const label = paid ? "PAID" : draft ? "DRAFT" : inv.overdue ? "OVERDUE" : "UNPAID";
  const pw = textWidth(label, 9, true) + 20, ph = 20;
  const x = rightX - pw;
  const fill = paid ? [0.16, 0.55, 0.28] as [number, number, number] : draft ? DRAFT_GRAY : inv.overdue ? OVERDUE_RED : PUMPKIN;
  doc.fill(x, yy - 6, pw, ph, fill);
  doc.text(x + 10, yy, 9, label, true, false, paid || inv.overdue ? WHITE : INK);
}

function drawModern(inv: PdfInvoice, doc: PdfDoc) {
  /* ---- dark header band (page 1) ---- */
  const bandH = 104;
  doc.fill(0, PAGE_H - bandH, PAGE_W, bandH, INK);
  /* #241: brand lockup — logo mark left of the title, white on the band */
  const logoSize = 40;
  drawLogo(doc, M, PAGE_H - 28, logoSize, WHITE);
  const titleX = M + logoSize + 14;
  doc.text(titleX, PAGE_H - 62, 30, "INVOICE", true, false, WHITE);
  doc.fill(titleX, PAGE_H - 74, 72, 3.5, PUMPKIN);
  doc.rtext(RIGHT, PAGE_H - 52, 15, inv.number, true, WHITE);
  statusBadge(doc, RIGHT, PAGE_H - 74, inv);
  doc.y = PAGE_H - bandH - 36;

  /* ---- bill-to (left) / from (right) ---- */
  const colsY = doc.y;
  doc.label(M, colsY, 8.5, "BILL TO");
  doc.text(M, colsY - 17, 13, inv.clientName || "-", true);
  /* #627: client address (multi-line) + email under the name. */
  let billY = colsY - 17 - 16;
  const billLines = [
    ...(inv.clientAddress ? inv.clientAddress.split("\n").map(l => l.trim()).filter(Boolean) : []),
    ...(inv.clientEmail ? [inv.clientEmail.trim()] : []),
  ].slice(0, 4);
  for (const line of billLines) { doc.text(M, billY, 10, line, false, true); billY -= 15; }
  let colsBottom = billY - 17;
  const hasFrom = inv.fromName || inv.fromEmail || inv.fromAddress;
  if (hasFrom) {
    let fy = colsY;
    doc.label(RIGHT, fy, 8.5, "FROM", "gray", true); fy -= 17;
    /* #637: From block mirrors the Bill-to order — name, address lines,
       then email last. */
    if (inv.fromName) { doc.rtext(RIGHT, fy, 12, inv.fromName, true); fy -= 16; }
    if (inv.fromAddress) {
      for (const line of inv.fromAddress.split("\n").slice(0, 6)) {
        if (!line.trim()) continue;
        doc.rtext(RIGHT, fy, 10, line.trim(), false, true); fy -= 15;
      }
    }
    if (inv.fromEmail) { doc.rtext(RIGHT, fy, 10, inv.fromEmail, false, true); fy -= 15; }
    colsBottom = Math.min(colsBottom, fy - 20);
  }
  doc.y = colsBottom;

  /* #615: issued/billing dates sit directly above the table headers —
     below the parties row, not above it.
     #624: no Billing period summary line — the table's per-line Date
     column already states it. */
  let datesStr = `Issued ${fmtDate(inv.issueDate)}`;
  /* A sent invoice states its due date once — "Due by …" under the total,
     next to the amount it applies to. Drafts and paid invoices have no such
     line, so theirs stays here. */
  if (inv.dueDate && !inv.hideDue && inv.status !== "sent") datesStr += `   |   Due ${fmtDate(inv.dueDate)}`;
  /* #1350: a stored billing period can start before the first worked day,
     which the per-line dates can't show — print it. */
  if (inv.period) datesStr += `   |   Billing period ${inv.period}`;
  doc.text(M, doc.y, 10, datesStr, false, SOFT);
  doc.y -= 28;

  /* ---- line-item table ---- */
  const C_DATE = M, C_DESC = 150, C_HOURS = 400, C_RATE = 480, C_AMT = RIGHT;
  const RH = 24;
  const tableHead = () => {
    doc.fill(M, doc.y - 8, RIGHT - M, 24, INK);
    doc.label(C_DATE + 10, doc.y, 9, "DATE", WHITE);
    doc.label(C_DESC + 10, doc.y, 9, "DESCRIPTION", WHITE);
    doc.label(C_HOURS, doc.y, 9, "HOURS", WHITE, true);
    doc.label(C_RATE, doc.y, 9, "RATE", WHITE, true);
    doc.label(C_AMT - 10, doc.y, 9, "AMOUNT", WHITE, true);
    doc.y -= 8 + 24;
  };
  tableHead();

  if (!inv.items.length) {
    doc.text(M + 10, doc.y - 4, 10, "No line items.", false, true);
    doc.y -= RH;
  }
  /* Descriptions wrap (never truncate — the client must see what they're
     paying for). Extra lines grow the row; the figures sit on line one. */
  const LINE_H = 13;
  inv.items.forEach((it, i) => {
    const descLines = wrapChars(it.description, 44);
    const extra = (descLines.length - 1) * LINE_H;
    if (doc.y - extra < 150) {
      doc.newPage();
      tableHead();
    }
    if (i % 2 === 1) doc.fill(M, doc.y - 8 - extra, RIGHT - M, RH + extra, PAPER);
    doc.text(C_DATE + 10, doc.y - 2, 10, lineDate(it));
    descLines.forEach((l, k) => doc.text(C_DESC + 10, doc.y - 2 - k * LINE_H, 10, l));
    const hours = it.fixed ? "—" : (Math.round(it.hours * 100) / 100).toFixed(2);
    doc.rtext(C_HOURS, doc.y - 2, 10, hours);
    doc.rtext(C_RATE, doc.y - 2, 10, it.fixed ? "—" : money(it.rate));
    doc.rtext(C_AMT - 10, doc.y - 2, 10, money(it.amount));
    doc.y -= RH + extra;
  });
  doc.y -= 10;

  /* ---- totals ---- */
  const totalRow = (label: string, val: string, bold = false, size = 11, tint = false) => {
    if (tint) doc.fill(C_RATE - 150, doc.y - 9, RIGHT - (C_RATE - 150), size + 18, TINT);
    /* Right-align the label so it ends clear of the value — at 14pt "TOTAL
       DUE" is wider than the C_RATE..C_AMT gap. */
    const lr = tint ? C_AMT - 10 - textWidth(val, size, bold) - 16 : C_RATE;
    doc.text(lr - textWidth(label, size, bold), doc.y, size, label, bold);
    doc.rtext(C_AMT - 10, doc.y, size, val, bold);
    doc.y -= size + 12;
  };
  totalRow("Subtotal", money(inv.subtotal));
  if (inv.taxRate) totalRow(`Tax (${inv.taxRate}%)`, money(inv.tax));
  doc.y -= 4;
  /* #859: only a sent zinvoice has something due — a draft's total reads
     TOTAL like a paid one's. */
  totalRow(inv.status === "sent" ? "TOTAL DUE" : "TOTAL", money(inv.total), true, 14, true);
  /* "How much, and by when" in one place. */
  if (inv.status === "sent" && inv.dueDate && !inv.hideDue) {
    doc.y += 2;
    doc.rtext(C_AMT - 10, doc.y, 10, `${inv.overdue ? "Was due" : "Due by"} ${fmtDate(inv.dueDate)}`, true, inv.overdue ? OVERDUE_RED : true);
    doc.y -= 16;
  }

  /* ---- payment (#243): online payment link + plain-language terms ---- */
  if (inv.payUrl) {
    doc.y -= 8;
    /* Only a card payment link makes the page payable — otherwise the link
       just shows the invoice, and "PAY ONLINE" would send the client to a
       page with no Pay button. */
    doc.label(M, doc.y, 8.5, inv.payByCard ? "PAY ONLINE" : "VIEW ONLINE");
    doc.y -= 15;
    doc.text(M, doc.y, 10, inv.payUrl);
    doc.y -= 14;
  }
  /* The business's own payment instructions (bank transfer, check…). On an
     emailed PDF this is often the client's only way to pay. */
  if (inv.status !== "paid" && inv.paymentInstructions?.trim()) {
    doc.y -= 8;
    doc.label(M, doc.y, 8.5, "HOW TO PAY");
    doc.y -= 15;
    for (const l of inv.paymentInstructions.trim().split("\n")) {
      if (l.trim()) para(doc, l.trim(), 10); else doc.y -= 6;
    }
    doc.y -= 4;
  }
  /* #875: paid invoices have nothing due — drop the terms block, like the
     pay-online link (#639). */
  if (inv.status !== "paid" && inv.terms?.trim()) {
    doc.y -= 8;
    doc.label(M, doc.y, 8.5, "PAYMENT TERMS");
    doc.y -= 15;
    para(doc, inv.terms.trim(), 10);
    doc.y -= 8;
  }

  /* ---- notes ---- */
  if (inv.notes.trim()) {
    doc.y -= 14;
    doc.label(M, doc.y, 8.5, "NOTES");
    doc.y -= 16;
    const words = inv.notes.split(/\s+/);
    let lineText = "";
    for (const w of words) {
      const trial = lineText ? lineText + " " + w : w;
      if (trial.length * 5 > RIGHT - M && lineText) {
        doc.text(M, doc.y, 10, lineText);
        doc.y -= 14;
        if (doc.y < 80) doc.newPage();
        lineText = w;
      } else {
        lineText = trial;
      }
    }
    if (lineText) {
      doc.text(M, doc.y, 10, lineText);
      doc.y -= 14;
    }
  }

  /* ---- time breakdown (#899): second page, tracked hours per day ---- */
  drawTimeBreakdown(inv, doc);

  /* ---- footers ---- */
  doc.pages.forEach((p, i) => {
    p.push(`BT 0.45 0.45 0.45 rg /F1 9 Tf ${M} 40 Td (${escPdf(`${inv.number} · Generated by Zimer`)}) Tj ET`);
    const pg = `Page ${i + 1} of ${doc.pages.length}`;
    p.push(`BT 0.45 0.45 0.45 rg /F1 9 Tf ${(RIGHT - numWidth(pg, 9)).toFixed(1)} 40 Td (${escPdf(pg)}) Tj ET`);
  });
}

/* ---------------- time breakdown chart (#899) ----------------
 * Second page of the invoice: a vertical bar chart of the tracked hours
 * behind the invoice, one bar per day. Gives the client insight into how
 * the billed total was reached. Renders only when the input carries
 * per-day breakdown data. */
function fmtHrs(h: number): string {
  return fmtDur(Math.round(h * 3600));
}

function drawTimeBreakdown(inv: PdfInvoice, doc: PdfDoc) {
  const days = (inv.timeBreakdown ?? []).filter(d => d.hours > 0);
  if (!days.length) return;
  doc.newPage();
  doc.label(M, doc.y, 8.5, "TIME BREAKDOWN");
  doc.y -= 24;
  const total = inv.timeBreakdownTotal ?? days.reduce((a, d) => a + d.hours, 0);
  doc.text(M, doc.y, 13, `Tracked time by day  -  ${fmtHrs(total)} total`, true);
  doc.y -= 36;

  const chartW = RIGHT - M;
  const areaH = 150, baseY = doc.y - areaH;
  const max = Math.max(...days.map(d => d.hours));
  const slot = chartW / days.length;
  const bw = Math.min(28, slot * 0.62);
  /* baseline rule */
  doc.fill(M, baseY - 0.75, chartW, 1, SOFT);
  for (let i = 0; i < days.length; i++) {
    const h = Math.max(2, (days[i].hours / max) * areaH);
    const x = M + i * slot + (slot - bw) / 2;
    doc.fill(x, baseY - h, bw, h, PUMPKIN);
  }
  /* day labels — every kth day so they never collide */
  const step = Math.max(1, Math.ceil(days.length / 8));
  days.forEach((d, i) => {
    if (i % step !== 0 && i !== days.length - 1) return;
    const label = fmtDateShort(d.date);
    const cx = M + i * slot + slot / 2;
    doc.text(cx - numWidth(label, 8) / 2, baseY + 16, 8, label, false, true);
  });
  doc.y = baseY - 40;
}

/** Render an invoice PDF. There is a single template (Modern, #233/#239);
    the stored template value is ignored. */
export function invoicePdf(inv: PdfInvoice): Uint8Array {
  const doc = new PdfDoc();
  drawModern(inv, doc);
  return assemblePdf(doc.pages);
}

/* ---------------- assembly (shared by all templates) ---------------- */

function assemblePdf(pages: string[][]): Uint8Array {
  const n = pages.length;
  const font1 = 3 + n * 2;
  const font2 = 4 + n * 2;
  const objs: string[] = [];
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Count ${n} >>`;
  pages.forEach((p, i) => {
    objs[3 + i * 2] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 ${font1} 0 R /F2 ${font2} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`;
    const stream = p.join("\n");
    objs[4 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });
  objs[font1] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objs[font2] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 1; i <= font2; i++) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
  }
  const xrefPos = out.length;
  out += `xref\n0 ${font2 + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= font2; i++) {
    out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${font2 + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return new TextEncoder().encode(out);
}
