/**
 * When the link's hands-off orbit (`orbit=<seconds>`) starts: after the
 * boot's first city build has landed, then once the forests are drawn
 * (`forest-settled.ts`). Until then the view shows `data-orbit="waiting"`.
 *
 * The boot comes first because, with the forests off, nothing else holds
 * the orbit: started with the page, its frames would time the boot's load
 * rather than the drawing a phone sample is for. By the time the boot has
 * landed, a forests-on layer has been asked for the city's tiles
 * (`dataChanged()` after the first mesh), so the forest wait reads the
 * real state.
 *
 * @see boot-orbit.ts.md
 */

import type { ForestProgress, ForestSettledQueue } from "./forest-settled.js";

/** The part of `BuildingView` the boot orbit drives. */
export interface OrbitView {
  markOrbitWaiting(): void;
  startOrbit(seconds: number): void;
}

export interface BootOrbitOptions {
  /** Settles when the boot's first city build has landed. */
  readonly boot: Promise<unknown>;
  /** The queue `main.ts` feeds with the forest layer's state changes. */
  readonly forests: ForestSettledQueue;
  /** The forest layer's progress now; read once the boot has landed. */
  readonly progress: () => ForestProgress;
  readonly view: OrbitView;
  readonly seconds: number;
}

/**
 * Shows the orbit waiting at once, then starts it once the boot has landed
 * and the forests are drawn. A failed boot never starts it; the failure
 * itself is the boot's own handler's to report, so it is not rethrown here.
 */
export function startOrbitAfterBoot(options: BootOrbitOptions): void {
  const { boot, forests, progress, view, seconds } = options;
  view.markOrbitWaiting();
  void boot.then(
    () => forests.whenSettled(progress(), () => view.startOrbit(seconds)),
    () => undefined,
  );
}
