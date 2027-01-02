/**
 * The visitor's walk, kept on the phone while its page is gone: a reload in
 * the middle of a walk goes on where it was. One entry per tour and version
 * of its file in the browser's storage, forgotten 12 hours after the
 * visitor's last step. The walk itself lives in the page's store
 * (`visitor-walk-slice.ts`); the two listeners here read it back as a tour
 * opens and write it when it changed.
 *
 * @see walk-keep.ts.md
 */

import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { isJsonObject } from "gps-plus-slam-app-framework/utils/json-guards";

import { keptProgress, walkRoute } from "./station-run.js";
import { textKey } from "./text-key.js";
import { tourDocumentActions } from "./tour-document.js";
import type { TourViewerStore } from "./tour-viewer-session.js";
import type { PrefsStorage } from "./visitor-prefs.js";
import {
  walkCleared,
  walkKeptSet,
  walkOpened,
  type KeptWalk,
  type VisitorWalkState,
} from "./visitor-walk-slice.js";

/** The one versioned key: the walks by `walkKey`. */
export const WALK_KEEP_KEY = "tour-viewer.visitor.walks.v1";

/** How long a walk is kept after its last step: a day out with a long
 *  break, and not the next morning's visit. */
export const WALK_KEEP_MS = 12 * 3_600_000;

interface StoredWalk extends KeptWalk {
  /** When the walk last changed, ms since the epoch. */
  readonly atMs: number;
}

/** The name a tour's walk is kept under: its whole `tour.json` as read,
 *  which carries the tour's id and the ids of its saves. A changed tour has
 *  another name, also one changed by hand without a save. */
function walkKey(manifest: TourManifest): string {
  return textKey(JSON.stringify(manifest));
}

/** The storage's walks that are not past the limit, each unchecked beyond
 *  its time. Nothing readable is none. */
function storedWalks(
  storage: PrefsStorage,
  nowMs: number,
): Record<string, Record<string, unknown>> {
  let all: unknown;
  try {
    all = JSON.parse(storage.getItem(WALK_KEEP_KEY) ?? "null");
  } catch {
    return {};
  }
  if (!isJsonObject(all)) return {};
  const fresh: Record<string, Record<string, unknown>> = {};
  for (const [key, walk] of Object.entries(all)) {
    // A time ahead of the clock counts by its distance too: a clock set
    // back a little keeps the walk, a wild time does not keep it for good.
    if (
      isJsonObject(walk) &&
      typeof walk["atMs"] === "number" &&
      Math.abs(nowMs - walk["atMs"]) < WALK_KEEP_MS
    ) {
      fresh[key] = walk;
    }
  }
  return fresh;
}

/** `walk` as a kept walk of a tour with these stations; null when it marks
 *  none of them. */
function readWalk(
  walk: Record<string, unknown> | undefined,
  ids: readonly string[],
): KeptWalk | null {
  if (walk === undefined) return null;
  const marks = isJsonObject(walk["stations"]) ? walk["stations"] : {};
  const shown = isJsonObject(walk["shownBlocks"]) ? walk["shownBlocks"] : {};
  const stations: Record<string, "found" | "done" | "skipped"> = {};
  const shownBlocks: Record<string, readonly string[]> = {};
  for (const id of ids) {
    const mark = marks[id];
    if (mark === "found" || mark === "done" || mark === "skipped") {
      stations[id] = mark;
    }
    const blocks: unknown = shown[id];
    if (Array.isArray(blocks)) {
      shownBlocks[id] = blocks.filter((b) => typeof b === "string");
    }
  }
  if (Object.keys(stations).length === 0) return null;
  const textOrNull = (value: unknown): string | null =>
    typeof value === "string" ? value : null;
  return {
    stations,
    finished: walk["finished"] === true,
    finishWaitId: textOrNull(walk["finishWaitId"]),
    chosenId: textOrNull(walk["chosenId"]),
    shownBlocks,
  };
}

/** Write the walk under its key, or remove it while every station waits.
 *  The other tours' walks are read anew (another tab may have written
 *  them). False: the browser refused. */
function writeWalk(
  storage: PrefsStorage | null,
  key: string,
  walk: VisitorWalkState & {
    readonly progress: NonNullable<VisitorWalkState["progress"]>;
  },
  nowMs: number,
): boolean {
  if (storage === null) return false;
  const progress = keptProgress(walk.progress);
  try {
    const { [key]: _before, ...others } = storedWalks(storage, nowMs);
    const entry: StoredWalk | null =
      progress === null
        ? null
        : {
            ...progress,
            atMs: nowMs,
            chosenId: walk.chosenId,
            shownBlocks: walk.shownBlocks,
          };
    storage.setItem(
      WALK_KEEP_KEY,
      JSON.stringify(entry === null ? others : { ...others, [key]: entry }),
    );
    return true;
  } catch {
    return false;
  }
}

/** Keep the walks of this page's tours. Wired before any tour opens, on a
 *  visitor's page only. */
export function wireWalkKeep(deps: {
  readonly store: Pick<TourViewerStore, "dispatch" | "listenToDocument">;
  /** The browser's storage; null where it is forbidden. */
  readonly storage: PrefsStorage | null;
  /** Wall time, ms since the epoch: it is compared across page lives. */
  readonly now: () => number;
}): void {
  const { store, storage, now } = deps;
  store.listenToDocument({
    actionCreator: tourDocumentActions.opened,
    effect: ({ payload: { manifest } }) => {
      if (manifest.stations.length === 0) {
        store.dispatch(walkCleared());
        return;
      }
      const keepKey = walkKey(manifest);
      store.dispatch(
        walkOpened({
          keepKey,
          order: manifest.order,
          route: walkRoute(
            manifest.stations,
            new Set(manifest.assets.map((a) => a.id)),
          ),
          kept:
            storage === null
              ? null
              : readWalk(
                  storedWalks(storage, now())[keepKey],
                  manifest.stations.map((s) => s.id),
                ),
        }),
      );
    },
  });
  store.listenToDocument({
    // Not the reading back itself (`resumed`): the limit counts from the
    // visitor's last step, not from the last look at the page.
    predicate: (_action, current, previous) => {
      const walk = current.visitorWalk;
      const before = previous.visitorWalk;
      return (
        walk.keepKey !== null &&
        walk.progress !== null &&
        !walk.resumed &&
        (walk.progress !== before.progress ||
          walk.chosenId !== before.chosenId ||
          walk.shownBlocks !== before.shownBlocks)
      );
    },
    effect: (_action, api) => {
      const walk = api.getState().visitorWalk;
      if (walk.keepKey === null || walk.progress === null) return;
      const { progress } = walk;
      store.dispatch(
        walkKeptSet(
          writeWalk(storage, walk.keepKey, { ...walk, progress }, now()),
        ),
      );
    },
  });
}
