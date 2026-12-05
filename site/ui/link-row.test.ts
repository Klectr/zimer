import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { linkRow } from "./link-row";
import { zinvoiceLinkCard } from "../views/zinvoice-detail";

/* #1652: ad-block cosmetic lists (Fanboy Social: ##.share-line,
   ##.share-label …) hide any element with a share-* class, so the client
   link vanished in Ladybird and uBlock. The link markup must never use one. */
const SHARE_CLASS = /class="[^"]*\bshare-[\w-]+/;

describe("client link row survives ad-block lists (#1652)", () => {
  test("no share-* class in the row or the card", () => {
    const rows = [
      linkRow({ label: "Client link", url: "https://x/i/t", actionsHtml: "<button></button>" }),
      linkRow({ label: "Client link", actionsHtml: "<button></button>" }),
      linkRow({ label: "Payment link", warn: true, text: "Couldn't create it" }),
      linkRow({ label: "How to pay", warn: true, note: "Your client won't see how to pay." }),
    ];
    const card = zinvoiceLinkCard({ canPay: true, linesHtml: rows.join("") });
    expect(card).not.toMatch(SHARE_CLASS);
    expect(card).toContain('class="link-row"');
  });
  test("no share-* selector in the stylesheet", () => {
    const css = readFileSync(join(import.meta.dir, "../static/style.css"), "utf8");
    expect(css).not.toMatch(/\.share-[\w-]+/);
  });
});
