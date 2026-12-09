/**
 * The forests switch in the settings drawer's World section: the shared
 * build-choice switch (`build-choice-switch.ts`) driven by the forest
 * layer instead of a city rebuild.
 *
 * WHY THE SHARED SWITCH. Its busy state, its end on the durable state and
 * its revert on its own failure are what the async-UI rule asks for; the
 * forests differ only in what "drawn" means. Here the layer's `ready` (every
 * wanted tile drawn) ends an "on", and its `off` ends an "off" at once,
 * since switching off only frees tiles. A failed tile generation reverts a
 * pending "on" and is surfaced either way.
 *
 * @see forests-switch.ts.md
 */

import {
  attachBuildChoiceSwitch,
  type BuildChoiceSwitchOptions,
} from "./build-choice-switch.js";
import type { ForestLayerState } from "./forest-layer.js";

export interface ForestsSwitchOptions {
  readonly box: HTMLInputElement;
  readonly status: HTMLElement;
  readonly store: BuildChoiceSwitchOptions["store"];
  /** Records the choice (the store dispatch). */
  readonly choose: (on: boolean) => void;
  /** Shows or frees the forests (`ForestLayer.setEnabled`). */
  readonly setEnabled: (on: boolean) => void;
  /** The app's error channel. */
  readonly onError: (error: unknown) => void;
}

export interface ForestsSwitch {
  /** The forest layer's state changed (`ForestLayerOptions.onState`). */
  layerState(state: ForestLayerState): void;
  /** A tile's generation failed (`ForestLayerOptions.onFailure`). */
  failed(error: unknown): void;
}

export function attachForestsSwitch(
  options: ForestsSwitchOptions,
): ForestsSwitch {
  const { store, setEnabled } = options;
  const control = attachBuildChoiceSwitch({
    name: "forests",
    box: options.box,
    status: options.status,
    store,
    choose: options.choose,
    rebuild: () => setEnabled(store.selected()),
    applying: (on) => (on ? "Planting forests..." : "Removing forests..."),
  });
  return {
    layerState(state) {
      if (state === "ready") control.meshDrawn(true);
      else if (state === "off") control.meshDrawn(false);
    },
    failed(error) {
      options.onError(error);
      if (control.pending() === true) control.failed(true);
    },
  };
}

/**
 * The status line's forest count: `"N forest trees"` drawn, or `""` for none
 * (or a count that is not a positive number), as the line's other counts.
 */
export function forestTreesNote(count: number): string {
  if (!(count > 0)) return "";
  return count === 1 ? "1 forest tree" : `${count} forest trees`;
}
