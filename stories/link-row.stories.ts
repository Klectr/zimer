import type { Story } from "../.zandbox/story";
import { linkRow } from "../site/ui/link-row";
import { iconButton } from "../site/ui/icon-button";
import { button, linkButton } from "../site/ui/button";

/* Fictional data. Shown in a card-width column, as it sits in a rail. */
const icons = iconButton({ icon: "copy", label: "Copy link" }) + iconButton({ icon: "refresh", label: "Regenerate link" }) + iconButton({ icon: "delete", label: "Revoke link", danger: true });

export const linkRowStories: Story[] = [
  {
    id: "link-row",
    group: "Data",
    title: "Link row — link, action only, warning, wrapping note",
    render: () =>
      `<div class="ui-card inv-link-card" style="max-width:360px">` +
      linkRow({ label: "Client link", url: "https://zimer.example/i/x7f2demo-token-123456", actionsHtml: icons }) +
      linkRow({ label: "Client link", actionsHtml: button({ label: "Create client link", icon: "add" }) }) +
      linkRow({ label: "Payment link", warn: true, text: "Couldn't create it — the client won't see a Pay button", actionsHtml: iconButton({ icon: "refresh", label: "Retry" }) }) +
      linkRow({ label: "How to pay", warn: true, note: "Your client won't see how to pay.", actionsHtml: linkButton({ label: "Add payment instructions", href: "#", size: "sm" }) }) +
      `</div>`,
  },
];
