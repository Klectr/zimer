import { describe, expect, test } from "bun:test";
import { tabCount, tabPanel, tabs } from "./tabs";
import { colorSwatches } from "./color-swatches";
import { tabsStories } from "../../stories/tabs.stories";
import { colorSwatchesStories } from "../../stories/color-swatches.stories";
import config from "../../zandbox.config";

const items = [{ id: "a", label: "Alpha" }, { id: "b", label: "Beta & co", count: 3 }];

describe("tabs", () => {
  test("first item is selected by default; only it is in the tab order", () => {
    const html = tabs({ id: "t", label: "Sections", items });
    expect(html).toContain('<div class="ui-tabs" role="tablist" aria-label="Sections" data-tabs>');
    expect(html).toContain('id="t-a-tab" aria-controls="t-a-panel" aria-selected="true" tabindex="0"');
    expect(html).toContain('id="t-b-tab" aria-controls="t-b-panel" aria-selected="false" tabindex="-1"');
    expect(html).toContain('type="button" role="tab"');
  });

  test("an explicit selection, escaped labels, and the count as a neutral tag", () => {
    const html = tabs({ id: "t", label: "Sections", items, selected: "b" });
    expect(html).toContain('id="t-b-tab" aria-controls="t-b-panel" aria-selected="true"');
    expect(html).toContain("Beta &amp; co");
    expect(html).toContain(tabCount("t", "b", 3));
    expect(tabCount("t", "b", 3)).toBe('<span class="ui-tab-count" id="t-b-count"><span class="ui-tag ui-tag-neutral">3</span></span>');
    expect(tabCount("t", "b", 3, true)).toContain('id="t-b-count" hx-swap-oob="true"');
  });

  test("panels are labelled by their tab and hidden unless selected", () => {
    expect(tabPanel({ id: "t", item: "a", selected: true, content: "<p>x</p>" }))
      .toBe('<div class="ui-tab-panel" role="tabpanel" id="t-a-panel" aria-labelledby="t-a-tab" tabindex="0"><p>x</p></div>');
    expect(tabPanel({ id: "t", item: "b", selected: false, content: "" })).toContain('tabindex="0" hidden>');
  });
});

describe("colorSwatches", () => {
  const options = [{ value: "#fb923c", label: "Orange" }, { value: "#60a5fa", label: "Blue" }];

  test("a preset value checks its swatch; the custom swatch stays unchecked", () => {
    const html = colorSwatches({ name: "color", label: "Color", value: "#60A5FA", options });
    expect(html).toContain('<legend class="ui-field-label">Color</legend>');
    expect(html).toContain('name="color" value="#60a5fa" aria-label="Blue" checked');
    expect(html).toContain('name="color" value="#fb923c" aria-label="Orange">');
    /* The custom swatch carries the current color, never a placeholder: selecting
       it without picking (cancelled picker, arrowing past) changes nothing. */
    expect(html).toContain('value="#60a5fa" aria-label="Custom color" data-swatch-custom>');
    expect(html).not.toContain("#ffffff");
  });

  test("a value outside the presets checks the custom swatch carrying it", () => {
    const html = colorSwatches({ name: "color", label: "Color", value: "#123456", options });
    expect(html).toContain('style="--dot:#123456"');
    expect(html).toContain('value="#123456" aria-label="Custom color" data-swatch-custom checked');
    expect(html).toContain('<input type="color" class="ui-swatch-picker" value="#123456"');
    expect(html).not.toContain('aria-label="Blue" checked');
  });

  test("an unsafe stored value can't inject CSS: it falls back to the default", () => {
    const html = colorSwatches({ name: "color", label: "Color", value: "#fff;position:fixed", options });
    expect(html).not.toContain("position:fixed");
    expect(html).toContain('aria-label="Orange" checked');
  });
});

describe("tabs and color swatch stories", () => {
  test("both are registered and render their states", () => {
    const ids = config.stories.map((s) => s.id);
    expect(ids).toContain("tabs");
    expect(ids).toContain("color-swatches");
    const t = tabsStories.map((s) => s.render()).join("");
    expect((t.match(/role="tablist"/g) || []).length).toBe(3);
    expect(t).toContain('id="zb-tabs-b-projects-tab" aria-controls="zb-tabs-b-projects-panel" aria-selected="true"');
    const c = colorSwatchesStories.map((s) => s.render()).join("");
    expect(c).toContain('aria-label="Blue" checked');
    expect(c).toContain('aria-label="Custom color" data-swatch-custom checked');
  });
});
