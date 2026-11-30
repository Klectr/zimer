import { describe, expect, test } from "bun:test";
import { list } from "./list";
import { listStories } from "../../stories/list.stories";
import config from "../../zandbox.config";

describe("list", () => {
  test("wraps rows in a plain list by default", () => {
    expect(list({ rows: ["<div>a</div>", "<div>b</div>"] })).toBe('<div class="ui-list"><div>a</div><div>b</div></div>');
  });

  test("scroll adds the scroll variant; id and classes pass through", () => {
    expect(list({ rows: ["<div>a</div>"], scroll: true, id: "p&l", className: "x" }))
      .toBe('<div class="ui-list ui-list-scroll x" id="p&amp;l"><div>a</div></div>');
  });

  test("an empty list shows its escaped empty text, or an empty list without one", () => {
    expect(list({ rows: [], emptyText: "No <projects> yet." })).toBe('<p class="ui-empty-note">No &lt;projects&gt; yet.</p>');
    expect(list({ rows: [] })).toBe('<div class="ui-list"></div>');
  });

  test("in a scroll list, row-action tooltips sit beside the button, not below it (no extra height)", () => {
    const css = require("node:fs").readFileSync(require("node:path").join(import.meta.dir, "../static/style.css"), "utf8") as string;
    expect(css).toContain(".ui-list-scroll .ui-row-actions .ui-btn[data-tip]::before, .ui-list-scroll .ui-row-actions .ui-icon-btn[data-tip]::before { top: 50%; left: auto; right: calc(100% + var(--spacing-xs)); transform: translate(2px, -50%); }");
  });

  test("stories are registered and cover default, scroll and empty", () => {
    const ids = config.stories.map((s) => s.id);
    for (const id of ["list", "list-scroll", "list-empty"]) expect(ids).toContain(id);
    const all = listStories.map((s) => s.render()).join("");
    expect(all).toContain('class="ui-list ui-list-scroll"');
    expect(all).toContain('<p class="ui-empty-note">No projects yet. Add one above.</p>');
  });
});
