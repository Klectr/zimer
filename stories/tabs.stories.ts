import type { Story } from "../.zandbox/story";
import { tabPanel, tabs } from "../site/ui/tabs";

/* Fictional data only. Switching needs /static/controls.js, which Zandbox
   doesn't load: each state is shown as its own static render. */
const col = (inner: string) => `<div style="max-width:480px;display:flex;flex-direction:column;gap:32px">${inner}</div>`;
const items = [
  { id: "billing", label: "Billing" },
  { id: "projects", label: "Projects", count: 4 },
  { id: "contact", label: "Contact" },
];
const panel = (id: string, item: string, selected: boolean, text: string) =>
  tabPanel({ id, item, selected, content: `<p class="ui-settings-note" style="padding-top:16px">${text}</p>` });

export const tabsStories: Story[] = [
  {
    id: "tabs",
    group: "Navigation",
    title: "Tabs — first selected, later selected, with a count",
    render: () => col(
      `<div>${tabs({ id: "zb-tabs-a", label: "Client sections", items })}` +
      panel("zb-tabs-a", "billing", true, "Billing panel for Harbor Dental.") +
      panel("zb-tabs-a", "projects", false, "") + panel("zb-tabs-a", "contact", false, "") + `</div>` +
      `<div>${tabs({ id: "zb-tabs-b", label: "Client sections", items, selected: "projects" })}` +
      panel("zb-tabs-b", "billing", false, "") +
      panel("zb-tabs-b", "projects", true, "Projects panel: Website rebuild, Brand refresh, and two more.") +
      panel("zb-tabs-b", "contact", false, "") + `</div>` +
      `<div>${tabs({ id: "zb-tabs-c", label: "Report range", items: [{ id: "week", label: "Week" }, { id: "month", label: "Month" }], selected: "month" })}` +
      panel("zb-tabs-c", "week", false, "") + panel("zb-tabs-c", "month", true, "Two tabs, no counts.") + `</div>`,
    ),
  },
];
