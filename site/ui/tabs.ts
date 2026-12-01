import { esc } from "../lib/format";
import { tag } from "./tag";

export interface TabItem {
  id: string;
  label: string;
  /** Optional count shown as a neutral tag after the label. */
  count?: number;
}

export interface TabsOptions {
  /** Prefix for the tab, panel and count ids. */
  id: string;
  /** Accessible name for the tablist. */
  label: string;
  items: TabItem[];
  /** Selected item id; defaults to the first. */
  selected?: string;
}

const tabId = (id: string, item: string) => `${id}-${item}-tab`;
export const tabPanelId = (id: string, item: string) => `${id}-${item}-panel`;
export const tabCountId = (id: string, item: string) => `${id}-${item}-count`;

/** The count badge, also used alone as an htmx out-of-band swap when the
 *  count changes after the tabs render. */
export function tabCount(id: string, item: string, count: number, oob = false): string {
  return `<span class="ui-tab-count" id="${tabCountId(id, item)}"${oob ? ` hx-swap-oob="true"` : ""}>${tag({ label: String(count) })}</span>`;
}

/** WAI-ARIA tablist. Switching and arrow-key navigation live in
 *  /static/controls.js; panels come from tabPanel() with the same id. */
export function tabs(opts: TabsOptions): string {
  const selected = opts.selected ?? opts.items[0]?.id;
  const buttons = opts.items.map((item) => {
    const on = item.id === selected;
    const count = item.count === undefined ? "" : tabCount(opts.id, item.id, item.count);
    return `<button type="button" role="tab" class="ui-tab" id="${tabId(opts.id, item.id)}" aria-controls="${tabPanelId(opts.id, item.id)}" aria-selected="${on}" tabindex="${on ? 0 : -1}">${esc(item.label)}${count}</button>`;
  }).join("");
  return `<div class="ui-tabs" role="tablist" aria-label="${esc(opts.label)}" data-tabs>${buttons}</div>`;
}

export interface TabPanelOptions {
  /** The tabs() id this panel belongs to. */
  id: string;
  /** The TabItem id it shows. */
  item: string;
  selected: boolean;
  content: string;
}

export function tabPanel(opts: TabPanelOptions): string {
  return `<div class="ui-tab-panel" role="tabpanel" id="${tabPanelId(opts.id, opts.item)}" aria-labelledby="${tabId(opts.id, opts.item)}" tabindex="0"${opts.selected ? "" : " hidden"}>${opts.content}</div>`;
}
