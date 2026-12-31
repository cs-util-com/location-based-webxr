/**
 * Which worker jobs hold the forest tiles back, and the count that tells
 * the forest provider to go on when the last of them ends.
 *
 * - HELD BY `update`, `cityPart` AND `terrain`: they await tile loads and the
 *   terrain gate, and a build rests so that a tap can go first
 *   (`in-pieces.ts`). A forest tile run in those gaps would stretch the build
 *   the user waits for. Between two cells the forests have their turn.
 * - NOT BY `terrainUpgrade`: it idles in the DEM race (up to the preferred
 *   source's 45 s deadline, and on after an abort) and then describes the
 *   held field in one synchronous turn, which no forest tile can enter.
 *
 * @see forest-hold.ts.md
 */

/** Whether a message of `kind` holds the forest tiles for its whole dispatch. */
export function holdsForestTiles(kind: string): boolean {
  return kind === "update" || kind === "cityPart" || kind === "terrain";
}

export interface ForestHold {
  /** True while a holding job runs (`ForestWorld.busy`). */
  busy: () => boolean;
  /**
   * Counts a job of `kind` when it holds the tiles; the returned release
   * ends it (a second call does nothing) and resumes the forests at zero.
   */
  begin: (kind: string) => () => void;
}

export function createForestHold(resume: () => void): ForestHold {
  let jobs = 0;
  return {
    busy: () => jobs > 0,
    begin: (kind) => {
      if (!holdsForestTiles(kind)) return () => undefined;
      jobs += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        jobs -= 1;
        if (jobs === 0) resume();
      };
    },
  };
}
