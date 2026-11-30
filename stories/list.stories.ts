import type { Story } from "../.zandbox/story";
import { list } from "../site/ui/list";
import { clientRow, entryRow } from "../site/ui/rows";
import { iconButton } from "../site/ui/icon-button";

/* Fictional data only. */
const projects = ["Website rebuild", "Brand refresh", "Mobile app", "Annual report", "Signage", "Newsletter", "Onboarding guide", "Pitch deck"];
const projectRows = projects.map((name) => clientRow({
  name,
  actions: iconButton({ icon: "delete", label: `Delete project ${name}`, tip: "Delete project", danger: true }),
}));
const col = (inner: string) => `<div style="max-width:440px;display:flex;flex-direction:column;gap:24px">${inner}</div>`;

export const listStories: Story[] = [
  {
    id: "list",
    group: "Data",
    title: "List — rows with actions, and entry rows",
    render: () => col(
      list({ rows: projectRows.slice(0, 3) }) +
      list({ rows: [
        entryRow({ title: "Website rebuild", meta: "Harbor Dental · 9:00 AM – 11:30 AM", duration: "2h 30m", dot: "#fb923c" }),
        entryRow({ title: "Brand refresh", meta: "Quill & Ledger · 1:00 PM – 2:15 PM", duration: "1h 15m", dot: "#60a5fa" }),
      ] }),
    ),
  },
  {
    id: "list-scroll",
    group: "Data",
    title: "List — scroll inside a fixed-height parent (hover a delete: the tooltip stays inside)",
    render: () => col(
      `<div style="height:240px;display:flex;flex-direction:column;border:1px solid var(--color-border-secondary);border-radius:var(--radius-lg);padding:var(--spacing-xs)">` +
      list({ rows: projectRows, scroll: true }) +
      `</div>`,
    ),
  },
  {
    id: "list-empty",
    group: "Data",
    title: "List — empty",
    render: () => col(list({ rows: [], emptyText: "No projects yet. Add one above." })),
  },
];
