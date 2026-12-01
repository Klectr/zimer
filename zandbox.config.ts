import type { ZandboxConfig } from "./.zandbox/config";
import { buttonStories } from "./stories/button.stories";
import { cardStories } from "./stories/card.stories";
import { fieldStories } from "./stories/field.stories";
import { statusChipStories } from "./stories/status-chip.stories";
import { tokenStories } from "./stories/tokens.stories";
import { iconButtonStories } from "./stories/icon-button.stories";
import { shellStories } from "./stories/shell.stories";
import { dataStories } from "./stories/data.stories";
import { clientsStories } from "./stories/clients.stories";
import { zinvoicesStories } from "./stories/zinvoices.stories";
import { systemStories } from "./stories/system.stories";
import { publicPagesStories } from "./stories/public-pages.stories";
import { indicatorStories } from "./stories/indicators.stories";
import { shareLineStories } from "./stories/share-line.stories";
import { timeBreakdownStories } from "./stories/time-breakdown.stories";
import { entryCardStories } from "./stories/entry-card.stories";
import { segmentedStories } from "./stories/segmented.stories";
import { feedbackStories } from "./stories/feedback.stories";
import { formsStories } from "./stories/forms.stories";
import { surfacesStories } from "./stories/surfaces.stories";
import { tabsStories } from "./stories/tabs.stories";
import { colorSwatchesStories } from "./stories/color-swatches.stories";
import { listStories } from "./stories/list.stories";

const config: ZandboxConfig = {
  name: "Zandbox",
  stories: [
    ...buttonStories,
    ...statusChipStories,
    ...fieldStories,
    ...cardStories,
    ...iconButtonStories,
    ...shellStories,
    ...dataStories,
    ...clientsStories,
    ...zinvoicesStories,
    ...systemStories,
    ...publicPagesStories,
    ...indicatorStories,
    ...shareLineStories,
    ...timeBreakdownStories,
    ...entryCardStories,
    ...segmentedStories,
    ...feedbackStories,
    ...formsStories,
    ...surfacesStories,
    ...tabsStories,
    ...colorSwatchesStories,
    ...listStories,
    ...tokenStories,
  ],
  assets: {
    "/static/style.css": "site/static/style.css",
  },
  designMd: "DESIGN.md",
};

export default config;
