/**
 * The woods governor's link knobs and its `?perf=1` readout.
 *
 * WHY THIS EXISTS. The governor (`osm-h3/three`'s
 * `woods-governor.ts`) steps the forests down a rung ladder
 * (`forest-rungs.ts`) on a phone that draws a frame in more than 50 ms.
 * Nobody has measured a phone yet, so a tester reads this line on one:
 * whether the trees push it over 50 ms at all, which rung and setting it
 * settles at, and whether the worthwhile test fires (the mode reads
 * `resting`).
 *
 * THE RUNG IS THE FOREST RENDERER'S SETTING (`forestSetting`): the ladder's
 * rung, with the `forestnear` ring as the full forests' near radius.
 *
 * THE KNOBS ARE READ-ONLY BOOT OVERRIDES (`url-state.ts`): `woodsauto=off`
 * switches the governor off for a measurement, `treeform=trunk` or
 * `crown` picks the trees with trunks or the crowns alone (without it a phone
 * draws the crowns, a computer the trunks), `perf=1` shows this readout, `forestdensity` (trees
 * a hectare in a wood), `forestnear` (the near ring, metres), `forestfar`
 * (how far from the eye the far trees are drawn, metres) and `forestreach`
 * (how far around the camera's target trees are planted, metres) run the phone
 * sweeps without a build, `trees=plain` draws the plain crowns in
 * place of the default detail crown set (close-up crowns near the eye) and
 * `treedetail` (metres) sweeps its radius. There is no app control for any
 * of them and
 * nothing writes them back.
 *
 * PURE, like `gps-plus-slam-app-framework/utils/draw-cost`: the view supplies
 * the numbers, the sentence is built here, so it can be pinned without a GPU.
 *
 * @see woods-readout.ts.md
 */

import { percentileOfSorted } from "gps-plus-slam-app-framework/utils/percentile";
import {
  createWoodsGovernor,
  FOREST_DETAIL_M,
  FOREST_DRAW_M,
  FOREST_FAR_M,
  FOREST_NEAR_M,
  FOREST_RUNGS,
  forestRung,
  type ForestCrownSet,
  type ForestRung,
  type TreeForm,
  type WoodsGovernorMode,
  type WoodsGovernorState,
} from "osm-h3/three";

import {
  describeDrawCost,
  type DrawCost,
} from "gps-plus-slam-app-framework/utils/draw-cost";
import type { PerfRecorder } from "./perf-log.js";

export interface WoodsKnobs {
  /** Whether the governor may thin the woods: a phone, and not switched off. */
  readonly auto: boolean;
  readonly treeForm: TreeForm;
  /** Whether the readout is shown. */
  readonly perf: boolean;
  /** Trees a hectare in a wood; undefined for the tile generator's default. */
  readonly forestDensityPerHa: number | undefined;
  /** The full forests' near ring, metres. */
  readonly forestNearM: number;
  /** How far from the eye the stand-ins are drawn, metres (`forestfar`). */
  readonly forestFarM: number;
  /** How far around the camera's target tiles are asked for, metres. */
  readonly forestReachM: number;
  /** The crown set: the detail crowns, the plain ones for `trees=plain`. */
  readonly forestCrowns: ForestCrownSet;
  /** The detail set's close radius, metres (`treedetail`). */
  readonly forestDetailM: number;
}

/** The `forestdensity` range the tile generator accepts: (0, 2000]. */
const MAX_FOREST_DENSITY = 2000;
/**
 * The `forestreach` range. Its low end is also the widest `forestnear` and
 * `treedetail` ring and the shortest `forestfar` edge, so no ring outgrows
 * the planted ground or the drawing edge (the renderer throws on that). At
 * its high end the tiles of an all-forest place still fit the worker's cache.
 */
const MIN_FOREST_REACH_M = 2500;
const MAX_FOREST_REACH_M = 4800;
/** The shortest `forestnear` ring. */
const MIN_FOREST_NEAR_M = 50;
/** The shortest `treedetail` radius. */
const MIN_FOREST_DETAIL_M = 10;
/** The longest `forestfar` edge. */
const MAX_FOREST_DRAW_M = 10_000;

/**
 * A knob's number when it is finite and inside (low, high], or [low, high]
 * with `lowIncluded`.
 */
function numberIn(
  text: string | null,
  low: number,
  high: number,
  lowIncluded = false,
): number | undefined {
  if (text === null || text.trim() === "") return undefined;
  const value = Number(text);
  const aboveLow = lowIncluded ? value >= low : value > low;
  return Number.isFinite(value) && aboveLow && value <= high
    ? value
    : undefined;
}

/**
 * The tree form a link names, else the device's: trunks on a computer,
 * crowns alone on a phone, where the trunks' frame time is unmeasured.
 */
function treeFormOf(named: string | null, coarsePointer: boolean): TreeForm {
  if (named === "trunk" || named === "crown") return named;
  return coarsePointer ? "crown" : "trunk";
}

/**
 * The knobs from a query string (`window.location.search`) and whether the
 * pointer is coarse (`matchMedia("(pointer: coarse)")`, the phone signal the
 * editor's globe uses for its quality tier). Unknown values read as the
 * default, so an old or mistyped link still opens.
 */
export function readWoodsKnobs(
  search: string,
  coarsePointer: boolean,
): WoodsKnobs {
  const params = new URLSearchParams(search);
  return {
    auto: coarsePointer && params.get("woodsauto") !== "off",
    treeForm: treeFormOf(params.get("treeform"), coarsePointer),
    perf: params.get("perf") === "1",
    forestDensityPerHa: numberIn(
      params.get("forestdensity"),
      0,
      MAX_FOREST_DENSITY,
    ),
    forestNearM:
      numberIn(
        params.get("forestnear"),
        MIN_FOREST_NEAR_M,
        MIN_FOREST_REACH_M,
        true,
      ) ?? FOREST_NEAR_M,
    forestFarM:
      numberIn(
        params.get("forestfar"),
        MIN_FOREST_REACH_M,
        MAX_FOREST_DRAW_M,
        true,
      ) ?? FOREST_DRAW_M,
    forestReachM:
      numberIn(
        params.get("forestreach"),
        MIN_FOREST_REACH_M,
        MAX_FOREST_REACH_M,
        true,
      ) ?? FOREST_FAR_M,
    forestCrowns: params.get("trees") === "plain" ? "plain" : "detail",
    forestDetailM:
      numberIn(
        params.get("treedetail"),
        MIN_FOREST_DETAIL_M,
        MIN_FOREST_REACH_M,
        true,
      ) ?? FOREST_DETAIL_M,
  };
}

/**
 * What `rung` draws with a near ring of `nearM` for the full forests: rung
 * 0 takes `nearM`, every lower rung keeps its own rings but no near ring
 * wider than `nearM`, so each step still shrinks or keeps the ring.
 */
export function forestSetting(rung: number, nearM: number): ForestRung {
  const setting = forestRung(rung);
  const ringM = rung === 0 ? nearM : Math.min(setting.nearM, nearM);
  return ringM === setting.nearM ? setting : { ...setting, nearM: ringM };
}

/** The counted-frame intervals of the last `windowMs`, for a percentile. */
export interface FrameWindow {
  /** One counted interval `ms` ending at `atMs`; ignored unless positive. */
  add(atMs: number, ms: number): void;
  /** The 95th percentile (nearest rank), undefined while empty. */
  p95(): number | undefined;
}

export function createFrameWindow(windowMs = 10_000): FrameWindow {
  const entries: { atMs: number; ms: number }[] = [];
  let newest = Number.NEGATIVE_INFINITY;
  return {
    add(atMs, ms) {
      if (!Number.isFinite(atMs) || !Number.isFinite(ms) || !(ms > 0)) return;
      newest = Math.max(newest, atMs);
      entries.push({ atMs, ms });
      while (
        entries.length > 0 &&
        (entries[0]?.atMs ?? newest) < newest - windowMs
      ) {
        entries.shift();
      }
    },
    p95() {
      if (entries.length === 0) return undefined;
      const sorted = entries.map((entry) => entry.ms).sort((a, b) => a - b);
      return percentileOfSorted(sorted, 0.95);
    },
  };
}

export interface WoodsReadout {
  readonly averageMs: number | undefined;
  readonly p95Ms: number | undefined;
  readonly rung: number;
  readonly setting: ForestRung;
  readonly mode: WoodsGovernorMode;
  readonly inventedTrees: number;
  readonly drawCost: DrawCost | undefined;
}

const ms = (value: number | undefined): string =>
  value === undefined ? "-" : value.toFixed(1);

const percent = (share: number): string => `${Math.round(share * 100)} %`;

/**
 * One line: the smoothed counted-frame time, its p95 over the last 10 s, the
 * forests' rung, the governor's mode and the rung's setting, the forest
 * trees drawn (they are invented, from the mapped woods), and the last frame's draws and triangles (`describeDrawCost`,
 * dropped while unmeasured).
 */
export function describeWoodsReadout(readout: WoodsReadout): string {
  return [
    `frame ${ms(readout.averageMs)} ms`,
    `p95 ${ms(readout.p95Ms)} ms`,
    `forests rung ${readout.rung} (${readout.mode})`,
    `near ${readout.setting.nearM} m, far ${percent(readout.setting.farDensity)}, share ${percent(readout.setting.share)}`,
    `${readout.inventedTrees.toLocaleString("en-US")} invented trees`,
    describeDrawCost(readout.drawCost),
  ]
    .filter((part) => part !== "")
    .join(" · ");
}

/** The governor, the percentile window and the readout, as the view uses them. */
export interface WoodsMeter {
  /**
   * One drawn frame at `atMs` (the rAF timestamp); `chained` when it was
   * requested from within the previous frame's callback. `globes` when the
   * globe took part in the frame before, whose time this one measures: the
   * forests are not judged by it; the recorder gets it as chained and unjudged.
   * Returns the rung when the governor just moved it, otherwise undefined.
   */
  frame(atMs: number, chained: boolean, globes?: boolean): number | undefined;
  /**
   * The page's first load has settled: the governor forgets what it judged
   * from the load's frames. The next `frame` returns rung 0 if it had moved;
   * true when it had, so that a page at rest knows to ask for that frame.
   */
  startOver(): boolean;
  /** The rung now, 0 the full forests. */
  rung(): number;
  /** What the rung draws (`forestSetting` with the meter's near ring). */
  setting(): ForestRung;
  /** The readout line for the trees drawn and the last frame's cost. */
  describe(inventedTrees: number, drawCost: DrawCost | undefined): string;
  /** The governor's state now: rung, mode and smoothed interval. */
  state(): WoodsGovernorState;
}

/**
 * The meter; `recorder` (the `?perf=1` log, `perf-log.ts`) receives every
 * frame and every rung change, and is absent when the log is off, so
 * nothing is recorded then. `nearM` is the full forests' near ring (the
 * `forestnear` knob).
 */
export function createWoodsMeter(
  auto: boolean,
  recorder?: PerfRecorder,
  nearM: number = FOREST_NEAR_M,
): WoodsMeter {
  // The ladder is the forests': its length comes from them, so every rung
  // the governor returns has a setting.
  const governor = createWoodsGovernor({ auto, rungs: FOREST_RUNGS.length });
  const intervals = createFrameWindow();
  let lastMs: number | undefined;
  let rung = governor.state().rung;
  return {
    frame(atMs, chained, globes = false) {
      // The same rule as the governor's: only a chained frame's interval is
      // a frame time; the first frame of a burst follows an idle pause.
      const judged = chained && !globes;
      if (judged && lastMs !== undefined) intervals.add(atMs, atMs - lastMs);
      if (Number.isFinite(atMs)) lastMs = atMs;
      recorder?.frame(atMs, chained, !globes);
      governor.frame(atMs, judged);
      const state = governor.state();
      const next = state.rung;
      if (next === rung) return undefined;
      recorder?.rungChange({
        atMs,
        from: rung,
        to: next,
        setting: { ...forestSetting(next, nearM) },
        mode: state.mode,
        averageMs: state.averageMs,
      });
      rung = next;
      return next;
    },
    startOver() {
      recorder?.startOver();
      governor.startOver();
      return rung > 0;
    },
    rung: () => rung,
    setting: () => forestSetting(rung, nearM),
    state: () => governor.state(),
    describe(inventedTrees, drawCost) {
      const state = governor.state();
      return describeWoodsReadout({
        averageMs: state.averageMs,
        p95Ms: intervals.p95(),
        rung: state.rung,
        setting: forestSetting(state.rung, nearM),
        mode: state.mode,
        inventedTrees,
        drawCost,
      });
    },
  };
}
