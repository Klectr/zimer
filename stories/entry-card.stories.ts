import type { Story } from "../.zandbox/story";
import { entryCard, type EntryCardOptions } from "../site/ui/entry-card";

/* Fictional data only. Each card sits in its own positioned box standing in
   for a lane: "down" lanes run time top to bottom (Week), "across" lanes run
   it left to right (the Day timeline). */
const SAMPLES: { name: string; o: Partial<EntryCardOptions> }[] = [
  { name: "Billable", o: {} },
  { name: "Zinvoiced", o: { state: { invoiced: true, locked: true } } },
  { name: "Non-billable", o: { state: { nonBillable: true } } },
  { name: "Running", o: { state: { running: true }, meta: "9:45 AM – now · 55m" } },
  { name: "Continues", o: { cutEnd: true, meta: "6:30 – 9:45 PM · 3h 15m" } },
  { name: "Draft", o: { state: { draft: true }, title: "New entry", meta: "2 – 3 PM", color: null } },
];

const card = (flow: "across" | "down", name: string, o: Partial<EntryCardOptions>) => entryCard({
  flow, start: 0, size: 1, title: "Harbor Dental — intake form", meta: "9 – 11:30 AM · 2h 30m",
  color: "#60a5fa", label: `Harbor Dental — intake form, ${name}`, ...o,
});

const grid = (flow: "across" | "down", w: number, h: number) =>
  `<div style="display:grid;grid-template-columns:repeat(3,${w}px);gap:20px 16px">` +
  SAMPLES.map(({ name, o }) => `<div style="display:flex;flex-direction:column;gap:6px">` +
    `<div style="position:relative;width:${w}px;height:${h}px">${card(flow, name, o)}</div>` +
    `<span class="muted tiny">${name}</span></div>`).join("") + `</div>`;

export const entryCardStories: Story[] = [
  {
    id: "entry-card",
    group: "Data display",
    title: "Entry card — every state, in a Week lane (down)",
    render: () => grid("down", 180, 72),
  },
  {
    id: "entry-card-across",
    group: "Data display",
    title: "Entry card — every state, on the Day timeline (across)",
    render: () => grid("across", 96, 220),
  },
];
