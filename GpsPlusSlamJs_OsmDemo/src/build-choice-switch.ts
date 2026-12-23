/**
 * A header checkbox whose choice rebuilds the city (the invented roofs, the
 * zebras and pedestrian areas): shows the switch in progress, ends it on the
 * mesh built with the choice, and reverts a switch whose own build failed.
 *
 * It follows the colour-scheme dropdown (`colour-scheme-switch.ts`) on
 * purpose, so the header controls behave alike:
 *
 * - "Done" is the ECHO, not the dispatch: the switch is a full rebuild in the
 *   worker, and a pass already in flight with the old choice also ends in a
 *   full mesh, so the in-progress state clears only on a drawn mesh built with
 *   the chosen value (absent meaning on, every such choice defaulting on).
 * - A refresh without data or a failed city build ends the switch; only a
 *   failed city build WITH the chosen value reverts it to what is drawn. A
 *   notice of another flow stops no rebuild and is not reported here. The
 *   error itself goes to the page's
 *   existing error channel.
 *
 * @see build-choice-switch.ts.md
 */

export interface BuildChoiceSwitchOptions {
  /** Names the switch in its errors. */
  readonly name: string;
  readonly box: HTMLInputElement;
  /** A polite live region beside the box. */
  readonly status: HTMLElement;
  /**
   * Where the choice lives: `selected` reads it (at boot, from the link) and
   * `subscribe` calls back on every store change.
   */
  readonly store: {
    readonly selected: () => boolean;
    readonly subscribe: (listener: () => void) => unknown;
  };
  /** Records the choice (the store dispatch). */
  readonly choose: (on: boolean) => void;
  /**
   * Starts the rebuild. The switch calls it on every change of the store's
   * choice, so no switch can be wired without its rebuild.
   */
  readonly rebuild: () => void;
  /** The status while a choice is applied, e.g. "Applying flat roofs...". */
  readonly applying: (on: boolean) => string;
}

export interface BuildChoiceSwitch {
  /** The whole city is drawn, built with `on` (absent means on). */
  meshDrawn(on: boolean | undefined): void;
  /**
   * The rebuild will not come. `failedOn` is the choice the failed city build
   * used, absent when the refresh got no data.
   */
  failed(failedOn?: boolean): void;
  /** The choice being applied, or `undefined` when none is. */
  pending(): boolean | undefined;
}

/** Wires the checkbox; the caller keeps it in the page. */
export function attachBuildChoiceSwitch(
  options: BuildChoiceSwitchOptions,
): BuildChoiceSwitch {
  const { box, status, store, choose, rebuild, applying } = options;
  const initial = store.selected();
  if (typeof initial !== "boolean") {
    throw new TypeError(
      `${options.name}: the store's choice must be a boolean`,
    );
  }
  box.checked = initial;

  let chosen = initial;
  /** The choice the drawn city was built with: what a failed switch reverts to. */
  let drawn = initial;
  let waitingFor: boolean | undefined;

  const paint = (): void => {
    box.disabled = waitingFor !== undefined;
    status.textContent = waitingFor === undefined ? "" : applying(waitingFor);
  };

  box.addEventListener("change", () => {
    const on = box.checked;
    if (on === chosen) return;
    waitingFor = on;
    paint();
    choose(on);
  });

  const show = (on: boolean): void => {
    chosen = on;
    box.checked = on;
  };
  // The store's choice changed (this box, a revert, anything else): the box
  // follows it and the city is rebuilt with it.
  store.subscribe(() => {
    const on = store.selected();
    if (on === chosen) return;
    show(on);
    rebuild();
  });

  paint();
  return {
    meshDrawn(on) {
      if (on !== undefined && typeof on !== "boolean") return;
      drawn = on ?? true;
      if (waitingFor !== undefined && drawn === waitingFor) {
        waitingFor = undefined;
        paint();
      }
    },
    failed(failedOn) {
      if (waitingFor === undefined) return;
      const ownBuild = failedOn === waitingFor;
      waitingFor = undefined;
      paint();
      if (!ownBuild) return;
      box.checked = drawn;
      choose(drawn);
    },
    pending() {
      return waitingFor;
    },
  };
}
