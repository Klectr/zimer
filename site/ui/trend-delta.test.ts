import { describe, expect, test } from "bun:test";
import { trendDelta } from "./trend-delta";

describe("trendDelta (#1645)", () => {
  test("no inert aria-label on the plain span; the visible text carries the direction", () => {
    const html = trendDelta({ pct: 12, vs: "vs prev week" });
    expect(html).toContain('<span class="muted cal-delta">');
    expect(html).toContain("12% up vs prev week");
  });

  test("down and unchanged directions render their words", () => {
    expect(trendDelta({ pct: -3, vs: "vs prev week" })).toContain("3% down vs prev week");
    expect(trendDelta({ pct: 0, vs: "vs prev week" })).toContain("0% unchanged vs prev week");
  });
});
