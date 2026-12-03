import { describe, expect, test } from "bun:test";
import { segmented } from "./segmented";

describe("segmented (#1632)", () => {
  const items = [
    { id: "day", label: "Day", href: "/calendar" },
    { id: "week", label: "Week", href: "/calendar?view=week" },
  ];

  test("the selected option is aria-current=true, never a page claim", () => {
    const html = segmented({ label: "Calendar view", items, selected: "week" });
    expect(html).toContain('data-segment="week" aria-current="true"');
    expect(html).not.toContain('aria-current="page"');
  });

  test("only the selected option carries aria-current", () => {
    const html = segmented({ label: "Calendar view", items, selected: "day" });
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html).toContain('data-segment="day" aria-current="true"');
  });

  test("the first option is selected by default", () => {
    const html = segmented({ label: "Calendar view", items });
    expect(html).toContain('data-segment="day" aria-current="true"');
  });
});
