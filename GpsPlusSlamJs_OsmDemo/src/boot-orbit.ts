/**
 * When the link's hands-off orbit (`orbit=<seconds>`) starts: once the boot
 * has landed AND a full city mesh is drawn, then once the forests are drawn
 * (`forest-settled.ts`). Until then the view shows `data-orbit="waiting"`.
 *
 * The boot comes first because, with the forests off, nothing else holds
 * the orbit: started with the page, its frames would time the boot's load
 * rather than the drawing a phone sample is for. The drawn city comes too,
 * because the boot resolves without one: its refresh returns normally after
 * a failed city build, a caught fetch error and a superseded run. So the
 * page says when a full mesh lands (`cityDrawn`), and the orbit waits for
 * the later of the two, however late, never for an empty scene. By then a
 * forests-on layer has been asked for the city's tiles (`dataChanged()`
 * with the full mesh), so the forest wait reads the real state.
 *
 * @see boot-orbit.ts.md
 */

import type { OrbitCue } from "./building-view.js";
import type { ForestProgress, ForestSettledQueue } from "./forest-settled.js";

/** The part of `BuildingView` the boot orbit drives. */
interface OrbitView {
  markOrbitWaiting(): void;
  startOrbit(seconds: number, cue?: OrbitCue): void;
}

export interface BootOrbitOptions {
  /** Settles when the boot's first refresh and terrain load have ended. */
  readonly boot: Promise<unknown>;
  /** The queue `main.ts` feeds with the forest layer's state changes. */
  readonly forests: ForestSettledQueue;
  /** The forest layer's progress now; read once boot and city are in. */
  readonly progress: () => ForestProgress;
  readonly view: OrbitView;
  readonly seconds: number;
  /** Run once that many seconds into the turn (`groundswitch`). */
  readonly cue?: OrbitCue;
}

/** What the page tells the waiting orbit. */
export interface BootOrbit {
  /** A full city mesh has landed; calls after the first change nothing. */
  cityDrawn(): void;
}

/**
 * Shows the orbit waiting at once, then starts it once the boot has landed,
 * a city is drawn and the forests are drawn, in whatever order the first two
 * come. A rejected boot never starts it; the failure itself is the boot's
 * own handler's to report, so it is not rethrown here.
 */
export function startOrbitAfterBoot(options: BootOrbitOptions): BootOrbit {
  const { boot, forests, progress, view, seconds, cue } = options;
  view.markOrbitWaiting();
  let booted = false;
  let drawn = false;
  let queued = false;
  const queueOnce = () => {
    if (!booted || !drawn || queued) return;
    queued = true;
    forests.whenSettled(progress(), () => {
      if (cue === undefined) view.startOrbit(seconds);
      else view.startOrbit(seconds, cue);
    });
  };
  void boot.then(
    () => {
      booted = true;
      queueOnce();
    },
    () => undefined,
  );
  return {
    cityDrawn() {
      drawn = true;
      queueOnce();
    },
  };
}
