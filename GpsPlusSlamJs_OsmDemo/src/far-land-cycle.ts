/**
 * When the land around the city is asked for, and when it is taken away.
 *
 * It belongs to one ground: the worker stitches it to the edge of the height
 * grid it holds. So it goes the moment the ground under the city is another
 * one, and is asked for again once the new ground stands.
 *
 * @see far-land-cycle.ts.md
 */

import type { HeightfieldData, LatLng } from "osm-h3";

import { latestOnly } from "./latest-only.js";
import type { FarLandMesh } from "./worker/far-land-mesh.js";

/** Narrowed so a test can drive this without a worker. */
interface FarLandWorker {
  call(
    kind: "farLand",
    payload: { readonly frameOrigin: LatLng },
    options: { signal: AbortSignal },
  ): Promise<FarLandMesh | undefined>;
}

/** The ground as the page draws it. */
export interface DrawnGround {
  readonly frameOrigin: LatLng;
  readonly field: HeightfieldData | undefined;
}

export interface FarLandCycle {
  /** The page has put this ground under the city. */
  groundChanged(ground: DrawnGround): void;
  /** The city stands: from now on the land may be fetched. */
  cityStands(): void;
  /** In AR there is no far land: it goes, with any request for it. */
  setAr(on: boolean): void;
}

/** Whether the browser was told to save data. */
export function savesData(navigator: object): boolean {
  const { connection } = navigator as {
    connection?: { saveData?: unknown };
  };
  return connection?.saveData === true;
}

export function createFarLandCycle(options: {
  readonly worker: FarLandWorker;
  /** Draws the land, or takes it away. */
  readonly apply: (land: FarLandMesh | undefined) => void;
  readonly warn: (message: string, error: unknown) => void;
}): FarLandCycle {
  const { worker, apply, warn } = options;
  let cityStands = false;
  let ar = false;
  let ground: DrawnGround | undefined;
  /** The ground the drawn land was stitched to. */
  let drawnFor: DrawnGround | undefined;

  /** Stops the request in flight. */
  let stop = (): void => undefined;

  const clear = (): void => {
    if (drawnFor === undefined) return;
    drawnFor = undefined;
    apply(undefined);
  };

  const load = latestOnly(
    async (asked: DrawnGround, newer) => {
      // Asked for before the session started, and waiting since.
      if (ar) return;
      const own = new AbortController();
      const { signal } = own;
      stop = () => own.abort();
      newer.addEventListener("abort", stop, { once: true });
      let land: FarLandMesh | undefined;
      try {
        land = await worker.call(
          "farLand",
          { frameOrigin: asked.frameOrigin },
          { signal },
        );
      } catch (error) {
        // Keep the view without it; nothing is owed to the user.
        if (!signal.aborted) warn("the far land did not load", error);
      }
      if (signal.aborted || ground !== asked) return;
      // The worker may already hold the next ground: its edge would not fit.
      if (land === undefined || !fits(land, asked)) {
        clear();
        return;
      }
      drawnFor = asked;
      apply(land);
    },
    (error) => warn("the far land could not be drawn", error),
  );

  const ask = (): void => {
    if (cityStands && !ar && ground?.field !== undefined) void load(ground);
  };

  return {
    groundChanged(next) {
      ground = next;
      if (drawnFor !== undefined && !samePlace(drawnFor, next)) clear();
      ask();
    },
    cityStands() {
      cityStands = true;
      ask();
    },
    setAr(on) {
      ar = on;
      if (on) {
        stop();
        clear();
      } else ask();
    },
  };
}

function fits(land: FarLandMesh, { field }: DrawnGround): boolean {
  return (
    field !== undefined &&
    land.datum === field.datum &&
    land.centreEnu.x === field.centreEnu.x &&
    land.centreEnu.y === field.centreEnu.y
  );
}

/** The same ground with better heights at most: the land stays meanwhile. */
function samePlace(a: DrawnGround, b: DrawnGround): boolean {
  return (
    a.frameOrigin.lat === b.frameOrigin.lat &&
    a.frameOrigin.lng === b.frameOrigin.lng &&
    a.field?.datum === b.field?.datum &&
    a.field?.extentM === b.field?.extentM &&
    a.field?.centreEnu.x === b.field?.centreEnu.x &&
    a.field?.centreEnu.y === b.field?.centreEnu.y
  );
}
