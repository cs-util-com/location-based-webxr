/**
 * What a geo-event search actually cost (DEC-G7, W7).
 *
 * WHY MEASURE BEFORE OPTIMISING, stated as the decision rather than as a slogan.
 * The session offered three explanations for "5–10 s on the phone with the data
 * already cached" — no early stop, climbs wandering too far, no parallelism —
 * and they predict DIFFERENT profiles, so one measurement picks the lever and
 * two of the three cost nothing to reject. One of them is already disproved on
 * the code alone: `newGeoEventFor` produces at most one pick per tile (minus
 * the same-spot merges since 2026-09-05) and `bestPickForTile` returns at
 * the first passing batch, so there is no post-sixth probing to remove.
 *
 * THE PREDICTION THIS EXISTS TO TEST, stated up front so a null result is still
 * a result. `affordance-index.ts` sizes one candidate batch at ~190 chunks and
 * concludes that against its 488-chunk cap "that cannot happen" — but a
 * geo-event pins the union over up to SEVEN tiles, on the order of ~1300. So
 * `pinnedOverCap` should be non-zero, and a zero is the interesting outcome,
 * because it would mean the reach is far smaller than the arithmetic says and
 * the cost is somewhere else entirely.
 *
 * WHY LOOKUPS RATHER THAN CLIMB COUNT ALONE. A climb that starts on unscored
 * ground returns after ONE lookup; a climb with somewhere to go does five steps
 * of seven-neighbour reads. So "how many climbs" and "how much work" are
 * different numbers by two orders of magnitude, and only the second one
 * explains a wall-clock figure.
 *
 * @see geo-event-stats.ts.md
 */

import type { GeoEvent } from "osm-h3";

/** One search's counters and timings. Plain data — it crosses a worker. */
export interface GeoEventStats {
  /** Cells whose heat the search read: the ground its climbs looked at. */
  readonly reachCells: number;
  /** Tiles that had to be downloaded before the climbs could start. */
  readonly tilesFetched: number;
  /**
   * Climbs started: one per candidate, ten for each batch that was tried. A
   * neighbour left out for missing ground adds those before it was given up.
   */
  readonly climbsStarted: number;
  /**
   * Heat lookups, the honest measure of climb work.
   *
   * A climb starting on unscored ground costs one; a climb with somewhere to
   * go costs `steps × neighbours` — so this and {@link climbsStarted} differ by
   * two orders of magnitude, and only this one explains a wall-clock number.
   */
  readonly heatLookups: number;
  /**
   * Chunks THIS search read, counted by pinning them all at its end.
   *
   * NOT the index's `stats.chunksPinnedPeak`, which is a session-lifetime
   * maximum that is deliberately never reset — reading that made every search
   * after the first report the largest one so far, which is exactly wrong for
   * a number whose purpose is comparing searches.
   */
  readonly chunksPinnedPeak: number;
  /**
   * How far THIS search's pinned set went past the cap in force, or zero.
   *
   * NOT the index's `stats.pinnedOverCap`, and that field cannot answer this
   * question at all: `evictBeyond` runs from `update()` and nowhere else, so
   * the cap is never tested while a search's pins are held — by the next
   * eviction they are released. It is sticky too, so a search inherited a
   * value produced by the refresh that followed the previous one.
   *
   * A geo-event exceeding the cap is the PREDICTION this file exists to test
   * (see the module header), so a figure the search could not have caused
   * would be worse than no figure at all.
   */
  readonly pinnedOverCap: number;
  /**
   * Searching the user's tile for its downloads, and scoring the ground of the
   * batches of both searches before their climbs, ms.
   */
  readonly ensureMs: number;
  /**
   * The last search over all tiles, rests included, ms. Only the scoring before
   * the climbs of a batch is left out. What the house checks score is in it.
   */
  readonly climbMs: number;
}

/** What a search answers. Plain data, it crosses a worker. */
export interface GeoEventAnswer {
  readonly event: GeoEvent;
  readonly stats: GeoEventStats;
  /**
   * The map tile that the player's own ground needs and that did not load, or
   * `undefined` when all of it was there. With one, an event without a pick
   * says nothing about whether there is a quest.
   */
  readonly missingTile?: string | undefined;
}

/** Milliseconds, rounded for display — sub-millisecond precision is noise. */
function ms(value: number): string {
  return `${Math.round(value)} ms`;
}

/**
 * One line for the status bar and the console.
 *
 * PHASES FIRST, because the whole point is which of the two dominates: if it
 * is `ensure`, the lever is how much ground is scored; if it is `climb`, it is the
 * step count or parallelism; if it is neither, the 5–10 s is somewhere this does
 * not measure and the next round instruments that instead.
 */
export function describeGeoEventStats(stats: GeoEventStats): string {
  const overCap =
    stats.pinnedOverCap > 0 ? ` · ${stats.pinnedOverCap} OVER CAP` : "";
  return [
    `geo-event: ensure ${ms(stats.ensureMs)}`,
    `climb ${ms(stats.climbMs)}`,
    `${stats.reachCells} cells`,
    `${stats.tilesFetched} tiles fetched`,
    `${stats.climbsStarted} climbs / ${stats.heatLookups} lookups`,
    `${stats.chunksPinnedPeak} pinned${overCap}`,
  ].join(" · ");
}
