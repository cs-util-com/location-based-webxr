/**
 * Test-only: a live run's start and splats as the page would store them, and
 * what a tab finds in the browser's storage.
 */
import type { KeptSplat } from "../splat-live/kept-run.js";
import type { RunSource, RunStart } from "../splat-live/kept-run-format.js";
import { liveSwitches } from "../splat-live/live-switches.js";
import {
  createRunKeeper,
  type Look,
  type RunKeeperDeps,
} from "../splat-live/run-keeper.js";
import { splatCamera } from "../splat-trainer/splat-inputs.js";
import type { Tab } from "./kept-stretches-bed.js";

/** The live page's own namespace. */
export const LIVE_DIR = "splat-live";

const SOURCE: RunSource = {
  census: { frames: 3, pathM: 4, frameWidth: 48, frameHeight: 80 },
  line: [[{ atM: 0, position: [0, 0, 0], look: [0, 0, -1] }]],
  stretch: { id: "w0", index: 0, fromM: 0, toM: 4, frames: 3 },
  ...{ positions: "corrected", file: "{}", poses: "poses" },
};

/** A run of three photos of the recording `name`. */
export function runStart(name = "walk.zip"): RunStart {
  const pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as const;
  const lens = { fx: 50, fy: 50, cx: 24, cy: 40 };
  return {
    name,
    setup: { switches: liveSwitches(""), maxSplats: 1000 },
    job: {
      photos: [0, 1, 2].map((i) => ({
        ...{ name: `f${String(i)}`, entry: `f${String(i)}.jpg` },
        ...{ train: i > 0, pose, depth: [], shell: i === 0 },
        camera: splatCamera(`f${String(i)}`, pose, lens, 48, 80),
      })),
      evalFrames: ["f0"],
      ...{ maxIters: 8000, deadlineMs: 1, prepareCapMs: 1, keepM: 30 },
      trainPositions: [[0, 0, 0]],
      ...{ seedVoxelM: 0.05, shellVoxelM: 1, shellDistanceM: 40 },
      ...{ shellGridPx: 16, etaMinIterations: 1 },
    },
    bend: { k: 0.1, k2: 0 },
    photos: ["a", "bb", "ccc"].map((t) => new Blob([`${t} of ${name}`])),
    source: SOURCE,
    pieces: 3,
  };
}

export const runSplat = (
  step: number,
  over: Partial<KeptSplat> = {},
): KeptSplat => ({
  ...{ ply: new Blob([`splat ${String(step)}`]), step, over: null },
  ...{ carry: { radius: 3, lastRefine: 0 }, result: null },
  ...over,
});

/** The page's keeper in `tab`, with what it told. */
export function keeperIn(tab: Tab, over: Partial<RunKeeperDeps> = {}) {
  const lines: string[] = [];
  const kept: boolean[] = [];
  const clock = { ms: 0 };
  const keeper = createRunKeeper({
    ...{ nav: tab.nav, now: () => clock.ms, log: (t) => void lines.push(t) },
    ...{ logText: () => lines.join("\n"), onKept: (k) => void kept.push(k) },
    ...over,
  });
  return { ...keeper, lines, kept, clock };
}

/** Lets everything asked of a keeper come to its end. Not with timers: on
 *  Windows the shortest one takes 15 ms. */
export const idle = async (): Promise<void> => {
  for (let i = 0; i < 40; i++)
    await new Promise((resolve) => setImmediate(resolve));
};

/** The step and the bytes of what was found, or why there is nothing. */
export async function told(look: Look) {
  if (look.kind !== "found") return look.kind;
  const { start, splat, stopped } = look.run;
  const texts = await Promise.all(start.photos.map((p) => p.text()));
  if (texts.some((t) => !t.endsWith(` of ${start.name}`)))
    throw new Error("the photos are not the run's own");
  return `${start.name} ${await splat.ply.text()} ${String(splat.over)} ${String(stopped)}`;
}
