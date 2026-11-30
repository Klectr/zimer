import type { Story } from "../.zandbox/story";
import { colorSwatches } from "../site/ui/color-swatches";
import { CLIENT_SWATCHES } from "../site/lib/format";

/* Fictional data only. The custom swatch's picker needs /static/controls.js,
   which Zandbox doesn't load. */
const col = (inner: string) => `<div style="max-width:480px;display:flex;flex-direction:column;gap:24px">${inner}</div>`;

export const colorSwatchesStories: Story[] = [
  {
    id: "color-swatches",
    group: "Fields",
    title: "Color swatches — preset selected, custom selected",
    render: () => col(
      colorSwatches({ name: "zb-color-a", label: "Color", value: "#60a5fa", options: CLIENT_SWATCHES }) +
      colorSwatches({ name: "zb-color-b", label: "Color (custom)", value: "#14b8a6", options: CLIENT_SWATCHES }),
    ),
  },
];
