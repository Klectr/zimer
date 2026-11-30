import { esc } from "../lib/format";

export interface ListOptions {
  /** Row markup, one per item — clientRow(), entryRow() or similar. */
  rows: string[];
  /** Shown instead of the list when there are no rows. */
  emptyText?: string;
  /** Scroll vertically inside a height-constrained parent (a dialog panel,
   *  a pane). The list never scrolls sideways, and row-action tooltips
   *  anchor to their button's right edge so they stay inside it. */
  scroll?: boolean;
  id?: string;
  /** Extra classes on the list. */
  className?: string;
}

export function list(opts: ListOptions): string {
  if (!opts.rows.length && opts.emptyText) {
    return `<p class="ui-empty-note"${opts.id ? ` id="${esc(opts.id)}"` : ""}>${esc(opts.emptyText)}</p>`;
  }
  const cls = "ui-list" + (opts.scroll ? " ui-list-scroll" : "") + (opts.className ? ` ${opts.className}` : "");
  return `<div class="${cls}"${opts.id ? ` id="${esc(opts.id)}"` : ""}>${opts.rows.join("")}</div>`;
}
