import { esc } from "../lib/format";

export interface SegmentedItem {
  id: string;
  label: string;
  /** Where the option leads; the control works as plain links without JS. */
  href: string;
  /** Extra attributes on the option (e.g. hx-post to save it). Trusted markup. */
  attrs?: string;
}

export interface SegmentedOptions {
  /** Accessible name for the group. */
  label: string;
  items: SegmentedItem[];
  /** Selected item id; defaults to the first. */
  selected?: string;
  /** Extra attributes on the group (e.g. a data hook for a page script). */
  attrs?: string;
}

/** A segmented control: two to four mutually exclusive views, one selected.
 *  The selected option reads as a raised surface inside a sunken track. */
export function segmented(o: SegmentedOptions): string {
  const selected = o.selected ?? o.items[0]?.id;
  const items = o.items.map((it) => {
    const on = it.id === selected;
    return `<a class="ui-segmented-item${on ? " is-selected" : ""}" href="${esc(it.href)}" data-segment="${esc(it.id)}"${on ? ` aria-current="page"` : ""}${it.attrs ? ` ${it.attrs}` : ""}>${esc(it.label)}</a>`;
  }).join("");
  return `<div class="ui-segmented" role="group" aria-label="${esc(o.label)}"${o.attrs ? ` ${o.attrs}` : ""}>${items}</div>`;
}
