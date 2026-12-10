/**
 * The forests switch in the settings drawer's World section: the shared
 * build-choice switch (`build-choice-switch.ts`) driven by the forest
 * layer instead of a city rebuild.
 *
 * WHY THE SHARED SWITCH. Its busy state, its end on the durable state and
 * its revert on its own failure are what the async-UI rule asks for; the
 * forests differ only in what "drawn" means. Here the layer's settled
 * signal ends the switch: on once the trees around the view are drawn (the
 * far ring may still be coming), or at once while AR pauses the layer
 * (nothing is asked until AR ends); off at once, since switching off only
 * frees tiles. A failed tile generation reverts a pending "on" and is
 * surfaced either way.
 *
 * @see forests-switch.ts.md
 */

import {
  attachBuildChoiceSwitch,
  type BuildChoiceSwitchOptions,
} from "./build-choice-switch.js";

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
  /** The forest layer settled with `on` (`ForestLayerOptions.onSettled`). */
  settled(on: boolean): void;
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
    settled(on) {
      control.meshDrawn(on);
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

export interface TreeCountFollowerOptions {
  /** The forest trees drawn now. */
  readonly count: () => number;
  /** Rewrites the status line. */
  readonly write: () => void;
  readonly delayMs: number;
  /** Runs `run` after `ms` (`setTimeout`). */
  readonly schedule: (run: () => void, ms: number) => unknown;
}

/**
 * The status line's forest count, following the tiles: the returned call is
 * made on every tile landing or leaving; the line is rewritten at most once
 * per `delayMs`, and only when the count changed.
 */
export function createTreeCountFollower(
  options: TreeCountFollowerOptions,
): () => void {
  const { count, write, delayMs, schedule } = options;
  let written: number | undefined;
  let waiting = false;
  return () => {
    if (waiting) return;
    waiting = true;
    schedule(() => {
      waiting = false;
      const now = count();
      if (now === written) return;
      written = now;
      write();
    }, delayMs);
  };
}
