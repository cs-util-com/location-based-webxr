/**
 * The page side of the forests: which zoom-16 tiles to ask the worker for,
 * handing the replies to the library's forest renderer, and the settled
 * state the switch and the e2e tests wait on.
 *
 * - WANTED: the tiles within `farM` of the camera target, minus those the
 *   worker answered `outside-window` (never drawable from this window) or
 *   `not-ready` (a covering fetch cell is not loaded; counted as pending),
 *   minus a tile whose generation failed. All three are asked again after
 *   new data (`dataChanged`), and a failed tile also when the switch turns
 *   on again (the user's retry). That is what makes `ready` always
 *   reachable: a cell the user never reached never loads, and must not
 *   block it.
 * - SETTLED FOR THE SWITCH: on, once the tiles within `nearM` of the target
 *   are each drawn or answered (the far ring may still be coming), or at
 *   once while paused, where nothing is asked; off at once.
 * - NEW DATA RE-ASKS THE PROVISIONAL TILES TOO: those with invented trees in
 *   a park or cemetery that reaches into a map cell still to come. The old
 *   tile stays drawn until the answer is there.
 * - OFF FREES, PAUSE KEEPS. The switch off removes every tile and cancels
 *   every request; AR pauses (hidden, no requests) and keeps the tiles, so
 *   leaving AR does not refetch them.
 * - A TERRAIN CHANGE RE-ASKS, nearest first, and each old tile stays drawn
 *   until its re-heighted replacement arrives, so the forest never blanks.
 *
 * `data-forests` (`off`, `loading`, `ready`), `data-forest-tiles` (tiles
 * held), `data-forest-pending` (wanted tiles waiting for data) and
 * `data-forest-requests` (tiles asked since boot) are kept on the pane.
 *
 * @see forest-layer.ts.md
 */

import type { EnuFrame } from "../mesh/enu.js";
import type { ForestTileReply } from "../mesh/forest-provider.js";
import {
  forestTileCentre,
  forestTilesAround,
  type ForestTile,
} from "../mesh/forest-tiles.js";
import type { LatLng } from "../model/osm-feature.js";
import { distanceMetres as distanceM } from "../spatial/distance.js";

/** The worker call, as the layer needs it. */
export interface ForestClient {
  forestTile(
    key: string,
    priority: number,
    signal: AbortSignal,
  ): Promise<ForestTileReply>;
}

/** The part of the library's forest renderer the layer drives. */
export interface ForestDrawer {
  addTile(tile: ForestTile): void;
  removeTile(key: string): boolean;
  setVisible(on: boolean): void;
  setFrame(frame: EnuFrame): void;
}

export type ForestLayerState = "off" | "loading" | "ready";

export interface ForestLayerOptions {
  readonly client: ForestClient;
  readonly drawer: ForestDrawer;
  /** Where the `data-forest*` attributes go (the 3D pane). */
  readonly pane: { readonly dataset: Record<string, string | undefined> };
  /** For an app that draws on demand: asked after every change the eye could see. */
  readonly requestRender: () => void;
  readonly farM: number;
  /** The near ring's radius, for the time to the first near trees. */
  readonly nearM: number;
  /** A monotonic clock in ms. */
  readonly now: () => number;
  /** A tile whose generation failed (the switch reverts on it). */
  readonly onFailure?: (error: unknown) => void;
  /**
   * Every change of `state`, with the tiles held and pending at that moment
   * (a `ready` can come with nothing drawn while every tile waits for data).
   */
  readonly onState?: (
    state: ForestLayerState,
    counts: ForestLayerCounts,
  ) => void;
  /**
   * The forests are as drawn as the switch asks for now, `on` its value:
   * off, or on with the near tiles drawn or answered, or on while paused.
   * Called on every update while that holds.
   */
  readonly onSettled?: (on: boolean) => void;
}

/** The tiles held (drawn) and pending (waiting for a cell to load). */
export interface ForestLayerCounts {
  readonly tiles: number;
  readonly pending: number;
}

/** What the perf report reads. */
export interface ForestLayerStats {
  readonly requests: number;
  readonly pending: number;
  /** Generation times of the tiles the worker built, ms, newest last. */
  readonly generationMs: readonly number[];
  /**
   * Clock in ms when the drawer accepted its first tile that holds a tree
   * and whose box comes within `nearM` of the first target. The tree itself
   * can stand farther away than `nearM`. Undefined until then.
   */
  readonly firstNearMs: number | undefined;
  /** The worker cache's bytes, as of the last reply. */
  readonly cacheBytes: number;
}

export interface ForestLayer {
  readonly state: ForestLayerState;
  /** The tiles held (drawn), as `data-forest-tiles` says. */
  readonly tiles: number;
  /** The forests switch. Off removes the tiles and cancels every request. */
  setEnabled(on: boolean): void;
  /** AR: hidden and no requests, tiles kept. */
  setPaused(paused: boolean): void;
  /** The camera target; tiles are asked around it (moves under 100 m wait). */
  setTarget(target: LatLng): void;
  /** A re-anchor: the renderer's frame. */
  setFrame(frame: EnuFrame): void;
  /** A new heightfield: re-ask every held tile, nearest first. */
  terrainChanged(): void;
  /** New features or a new window (after a full mesh): re-ask the misses and
   * the tiles whose trees the new features can take away. */
  dataChanged(): void;
  stats(): ForestLayerStats;
}

/** A target that moved less than this keeps its tile list. */
const RETARGET_M = 100;
/** Held tiles are dropped only this far past `farM`, so a jitter keeps them. */
const KEEP_SLACK_M = 300;
/** The generation times kept for the percentiles. */
const GENERATION_SAMPLES = 512;

export function createForestLayer(options: ForestLayerOptions): ForestLayer {
  const { client, drawer, pane, requestRender, farM, nearM, now } = options;
  let enabled = true;
  let paused = false;
  let target: LatLng | undefined;
  let askedAt: LatLng | undefined;
  /**
   * Tiles drawn, whether each stands on the current heights and data, and
   * whether new data can still change it (`ForestTileReply.provisional`).
   */
  const held = new Map<string, { fresh: boolean; provisional: boolean }>();
  const inFlight = new Map<string, AbortController>();
  const notReady = new Set<string>();
  const unwanted = new Set<string>();
  /** Tiles whose generation failed: skipped until new data or a switch on. */
  const failed = new Set<string>();
  let wanted: string[] = [];
  /** The tiles within `nearM` of the target the ring was asked for. */
  let near: string[] = [];
  let state: ForestLayerState | undefined;
  /** How often the data changed: a reply can be older than the last change. */
  let dataChanges = 0;
  let requests = 0;
  let cacheBytes = 0;
  const generationMs: number[] = [];
  let firstNearMs: number | undefined;
  let nearKeys: string[] | undefined;

  const active = (): boolean => enabled && !paused;
  /** Answered for now: drawn fresh, or skipped until something changes. */
  const answered = (key: string): boolean =>
    !inFlight.has(key) &&
    (held.get(key)?.fresh === true ||
      notReady.has(key) ||
      unwanted.has(key) ||
      failed.has(key));

  /** Off, loading while a wanted tile is still to be answered, else ready. */
  function nextState(): ForestLayerState {
    if (!active()) return "off";
    // A stale tile whose re-ask failed or waits for data stays drawn as it
    // is; only one still to be answered keeps the layer loading.
    const stale = wanted.some(
      (key) =>
        held.get(key)?.fresh === false &&
        !notReady.has(key) &&
        !unwanted.has(key) &&
        !failed.has(key),
    );
    return inFlight.size > 0 || stale ? "loading" : "ready";
  }

  function writePane(next: ForestLayerState, pending: number): void {
    pane.dataset["forests"] = next;
    pane.dataset["forestTiles"] = String(held.size);
    pane.dataset["forestPending"] = String(pending);
    pane.dataset["forestRequests"] = String(requests);
  }

  function publish(): void {
    const pending = wanted.filter((key) => notReady.has(key)).length;
    const next = nextState();
    writePane(next, pending);
    if (next !== state) {
      state = next;
      options.onState?.(next, { tiles: held.size, pending });
    }
    if (!enabled) options.onSettled?.(false);
    else if (paused || near.every(answered)) options.onSettled?.(true);
  }

  function cancelAll(): void {
    for (const controller of inFlight.values()) controller.abort();
    inFlight.clear();
  }

  /** Asks for every wanted tile not held fresh nor in flight, nearest first. */
  function ask(): void {
    if (!active() || target === undefined) return;
    for (const key of wanted) {
      if (
        inFlight.has(key) ||
        notReady.has(key) ||
        unwanted.has(key) ||
        failed.has(key)
      ) {
        continue;
      }
      if (held.get(key)?.fresh === true) continue;
      request(key);
    }
  }

  function request(key: string): void {
    const controller = new AbortController();
    inFlight.set(key, controller);
    requests += 1;
    const askedFor = dataChanges;
    /** An answer from before the newest data is used, but not relied on. */
    const askAgainIfOutdated = (): void => {
      if (askedFor === dataChanges) return;
      doubt(key);
      ask();
    };
    const priority = Math.round(distanceM(target!, forestTileCentre(key)));
    client.forestTile(key, priority, controller.signal).then(
      (reply) => {
        if (controller.signal.aborted) return;
        inFlight.delete(key);
        receive(key, reply);
        askAgainIfOutdated();
        publish();
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        inFlight.delete(key);
        failed.add(key);
        options.onFailure?.(error);
        askAgainIfOutdated();
        publish();
      },
    );
  }

  /** Takes back a tile's answer where new data can change it. */
  function doubt(key: string): void {
    notReady.delete(key);
    unwanted.delete(key);
    failed.delete(key);
    const tile = held.get(key);
    if (tile?.provisional === true) tile.fresh = false;
  }

  function receive(key: string, reply: ForestTileReply): void {
    if (reply.status === "not-ready") {
      notReady.add(key);
      return;
    }
    if (reply.status === "outside-window") {
      unwanted.add(key);
      if (held.delete(key)) {
        drawer.removeTile(key);
        requestRender();
      }
      return;
    }
    cacheBytes = reply.cacheBytes;
    if (reply.source === "built") {
      generationMs.push(reply.generationMs);
      if (generationMs.length > GENERATION_SAMPLES) generationMs.shift();
    }
    drawer.addTile(reply.tile);
    held.set(key, { fresh: true, provisional: reply.provisional });
    if (
      firstNearMs === undefined &&
      reply.tile.words.length > 0 &&
      nearKeys?.includes(key)
    ) {
      firstNearMs = now();
    }
    requestRender();
  }

  /** Recomputes the wanted list around the target and drops far tiles. */
  function retarget(): void {
    if (target === undefined) return;
    askedAt = target;
    wanted = forestTilesAround(target, farM);
    near = forestTilesAround(target, nearM);
    nearKeys ??= near;
    const keep = new Set(forestTilesAround(target, farM + KEEP_SLACK_M));
    let dropped = false;
    for (const key of [...held.keys()]) {
      if (!keep.has(key)) {
        held.delete(key);
        drawer.removeTile(key);
        dropped = true;
      }
    }
    if (dropped) requestRender();
    const want = new Set(wanted);
    for (const [key, controller] of [...inFlight]) {
      if (!want.has(key)) {
        controller.abort();
        inFlight.delete(key);
      }
    }
  }

  function dropAll(): void {
    cancelAll();
    for (const key of held.keys()) drawer.removeTile(key);
    held.clear();
  }

  publish();
  return {
    get state() {
      return state ?? "ready";
    },
    get tiles() {
      return held.size;
    },
    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      if (!on) dropAll();
      // Switching on is the user's retry of a tile that failed.
      else failed.clear();
      drawer.setVisible(active());
      if (active()) {
        if (target !== undefined) retarget();
        ask();
      }
      publish();
      requestRender();
    },
    setPaused(next) {
      if (next === paused) return;
      paused = next;
      // A tile asked but not answered is asked again on resume.
      if (next) cancelAll();
      drawer.setVisible(active());
      if (active()) {
        if (target !== undefined) retarget();
        ask();
      }
      publish();
      requestRender();
    },
    setTarget(next) {
      target = next;
      if (!active()) return;
      if (askedAt === undefined || distanceM(askedAt, next) >= RETARGET_M) {
        retarget();
        ask();
      }
      publish();
    },
    setFrame(frame) {
      drawer.setFrame(frame);
      requestRender();
    },
    terrainChanged() {
      for (const h of held.values()) h.fresh = false;
      cancelAll();
      ask();
      publish();
    },
    dataChanged() {
      dataChanges += 1;
      notReady.clear();
      unwanted.clear();
      failed.clear();
      // ONLY THE TILES IT CAN CHANGE. All of them would be a few hundred
      // questions at every map cell that arrives.
      for (const h of held.values()) if (h.provisional) h.fresh = false;
      ask();
      publish();
    },
    stats() {
      return {
        requests,
        pending: wanted.filter((key) => notReady.has(key)).length,
        generationMs: [...generationMs],
        firstNearMs,
        cacheBytes,
      };
    },
  };
}
