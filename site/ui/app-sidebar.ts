import { esc } from "../lib/format";
import { icon, ICONS } from "../lib/icons";
import { logoLockup } from "./logo-lockup";
import { iconButton } from "./icon-button";

export interface NavItem {
  key: string;
  href: string;
  label: string;
  icon: keyof typeof ICONS;
}

export interface NavItemsOptions {
  items: NavItem[];
  active: string;
  /** #1600: label tooltips, shown only while the sidebar is a rail. */
  tips?: boolean;
}

export function navItemsHtml(opts: NavItemsOptions): string {
  return opts.items
    .map((item) => {
      const active = item.key === opts.active;
      return (
        `<a href="${esc(item.href)}" class="ui-navitem${active ? " is-active" : ""}"` +
        `${active ? ` aria-current="page"` : ""}${opts.tips ? ` data-tip="${esc(item.label)}"` : ""}>${icon(item.icon)}<span>${esc(item.label)}</span></a>`
      );
    })
    .join("");
}

export interface AppSidebarOptions {
  items: NavItem[];
  active: string;
  footer?: string;
  /** #1600: render the collapse toggle (the layout's script wires it). */
  collapsible?: boolean;
  /** #1600: render as the icon rail — for stories; the app sets it per
   *  viewer with the nav-rail class on the root element before first paint. */
  collapsed?: boolean;
}

/** #1600: the sidebar collapses to an icon rail. The toggle sits in the
 *  header beside the logo; in the rail there is room for one icon, so the
 *  logo mark gives way to the toggle on hover or focus. Labels and the
 *  wordmark fade as the width animates; in the rail each item shows its
 *  label as a tooltip and keeps it as its accessible name. */
export function appSidebar(opts: AppSidebarOptions): string {
  const links = navItemsHtml({ ...opts, tips: true });
  const rail = !!opts.collapsed;
  const label = rail ? "Expand sidebar" : "Collapse sidebar";
  const toggle = opts.collapsible
    ? iconButton({ icon: "sidebar", label, className: "ui-side-toggle", attrs: `aria-expanded="${rail ? "false" : "true"}"` })
    : "";
  const footer = opts.footer ? `<div class="ui-side-foot">${opts.footer}</div>` : "";
  return `<aside class="ui-side${rail ? " is-rail" : ""}"><div class="ui-side-head">${logoLockup()}${toggle}</div>` +
    `<nav aria-label="Primary">${links}</nav>${footer}</aside>`;
}
