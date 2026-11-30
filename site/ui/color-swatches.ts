import { clientColor, esc } from "../lib/format";
import { icon } from "../lib/icons";

export interface ColorSwatchesOptions {
  /** Form field name; the checked swatch submits its #rrggbb value. */
  name: string;
  /** Visible legend. */
  label: string;
  /** Current color; one outside the presets selects the custom swatch. */
  value: string;
  options: { value: string; label: string }[];
}

/** Radio swatches for picking a color, styled like the theme dots, plus a
 *  custom swatch wrapping a native color picker (wired in /static/controls.js:
 *  picking a color checks the custom swatch and carries the value). */
export function colorSwatches(opts: ColorSwatchesOptions): string {
  const value = clientColor(opts.value).toLowerCase();
  const isPreset = opts.options.some((o) => o.value.toLowerCase() === value);
  const presets = opts.options.map((o) => {
    const on = o.value.toLowerCase() === value;
    return `<label class="ui-swatch" style="--dot:${clientColor(o.value)}"><input type="radio" class="ui-swatch-input" name="${esc(opts.name)}" value="${clientColor(o.value)}" aria-label="${esc(o.label)}"${on ? " checked" : ""}><span class="ui-swatch-dot" aria-hidden="true">${icon("check")}</span></label>`;
  }).join("");
  /* The custom swatch always carries the current color: selecting it without
     picking (a cancelled picker, arrowing past it) changes nothing. */
  const custom = value;
  const customSwatch =
    `<label class="ui-swatch ui-swatch-custom" style="--dot:${custom}">` +
    `<input type="radio" class="ui-swatch-input" name="${esc(opts.name)}" value="${custom}" aria-label="Custom color" data-swatch-custom${isPreset ? "" : " checked"}>` +
    `<span class="ui-swatch-dot" aria-hidden="true">${icon("palette")}</span>` +
    `<input type="color" class="ui-swatch-picker" value="${custom}" aria-label="Pick a custom color" data-swatch-picker tabindex="-1">` +
    `</label>`;
  return `<fieldset class="ui-swatches"><legend class="ui-field-label">${esc(opts.label)}</legend><div class="ui-swatches-row">${presets}${customSwatch}</div></fieldset>`;
}
