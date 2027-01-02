/**
 * The Tour Viewer puts no odometry SEGMENT into its store.
 *
 * Why this test matters: `visit-alignment-picks.ts` keeps one pick per
 * object, measurement and sighting, each an odometry-to-GPS alignment, and
 * `walked-distance-tracker.ts` sums odometry steps. A pick knows the
 * odometry frame it belongs to, so a move of the origin is told apart. The
 * walked distance is only correct while a restart or a loop closure is no
 * segment of the store: after one it gains a jump. Nothing in the tracker
 * models that, and it is safe only because the Tour Viewer
 * never puts a restart or a loop closure into its store: it neither
 * dispatches the two actions nor wires the session hooks that would
 * (`onRestarted`, the framework's live loop-closure handler; the Recorder
 * does both). No type check or behavioural test sees that invariant, so
 * the source is read: the day the Tour Viewer starts handling either, this
 * fails, and the walked distance needs a segment notion first (see the
 * sidecar).
 *
 * Narrowed with the owner's yes (2026-10-13, follow-up F11): the session
 * hook `onRestarted` may be wired in `ar-mode.ts` alone, where it only
 * TELLS the app (the mesh cursor clears its raw-WebXR grid). What keeps
 * the store free of segments is not that file's test (it checks only the
 * wrapper): `ar-mode.ts` drops the restart's payload and hands the app a
 * `() => void`, so nothing can build the action from it, and the two
 * actions and the loop-closure handler, which would put a segment into
 * the store, stay banned by name everywhere (r837 review #4).
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = dirname(fileURLToPath(import.meta.url));

/** What would bring a new odometry segment into the Tour Viewer's store. */
const SEGMENTING = [
  "odometryTrackingRestarted",
  "arLoopClosureDetected",
  "createLoopClosureHandler",
];

/** The session hook that only tells, and the one file that may wire it. */
const RESTART_HOOK = "onRestarted";
const RESTART_HOOK_HOME = "ar-mode.ts";

function productionFiles(): string[] {
  return readdirSync(SRC).filter(
    (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"),
  );
}

describe("the Tour Viewer never starts a new odometry segment (R8 of D33)", () => {
  it("neither dispatches a tracking restart or loop closure nor wires their hooks", () => {
    const files = productionFiles();
    // A guard that reads nothing passes for nothing.
    expect(files).toContain("visit-alignment-picks.ts");
    const hits = files.flatMap((f) => {
      const source = readFileSync(join(SRC, f), "utf8");
      const banned =
        f === RESTART_HOOK_HOME ? SEGMENTING : [...SEGMENTING, RESTART_HOOK];
      return banned
        .filter((name) => source.includes(name))
        .map((name) => `${f}: ${name}`);
    });
    expect(hits).toEqual([]);
  });
});
