import type { Story } from "../.zandbox/story";
import { segmented } from "../site/ui/segmented";

/* Fictional data only. */
const views = [
  { id: "day", label: "Day", href: "#day" },
  { id: "week", label: "Week", href: "#week" },
];

export const segmentedStories: Story[] = [
  {
    id: "segmented",
    group: "Navigation",
    title: "Segmented — first selected, second selected, three options",
    render: () => `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:24px">` +
      segmented({ label: "Calendar view", items: views }) +
      segmented({ label: "Calendar view", items: views, selected: "week" }) +
      segmented({ label: "Report range", items: [
        { id: "week", label: "Week", href: "#w" },
        { id: "month", label: "Month", href: "#m" },
        { id: "year", label: "Year", href: "#y" },
      ], selected: "month" }) +
      `</div>`,
  },
];
