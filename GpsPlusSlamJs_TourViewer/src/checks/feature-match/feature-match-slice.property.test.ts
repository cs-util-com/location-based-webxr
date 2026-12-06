import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  currentShot,
  currentSurface,
  featureMatchActions as A,
  featureMatchReducer,
  flatPhase,
  initialFeatureMatchState,
  measureProgress,
  planResultKeys,
  type FeatureMatchAction,
  type FeatureMatchState,
} from "./feature-match-slice";
import { POSES, SURFACE_CLASSES } from "./flat-target";

const start = (): FeatureMatchState =>
  initialFeatureMatchState({ session: "s" });

/** Every state on the way, the start included. */
const states = (
  actions: readonly FeatureMatchAction[],
): FeatureMatchState[] => {
  const out = [start()];
  for (const a of actions) {
    out.push(featureMatchReducer(out.at(-1) ?? start(), a));
  }
  return out;
};

const planPhoto = fc.record({
  id: fc.constantFrom("p1", "p2", "p3"),
  width: fc.oneof(fc.integer({ min: 1, max: 2000 }), fc.constant(0)),
  height: fc.integer({ min: 1, max: 2000 }),
  source: fc.constant({ width: 1920, height: 1080 }),
  greyMean: fc.oneof(
    fc.double({ min: 0, max: 255, noNaN: true }),
    fc.constant(-1),
  ),
});

const SHOTS = ["light-s1/L1", "light-s1/L2", "light-s1/L3", "flat-s1/F1"];

/** An action, or one made from the state it is applied to. */
type Step = FeatureMatchAction | ((s: FeatureMatchState) => FeatureMatchAction);

/** Every state on the way, a step made from the state before it. */
const stepStates = (steps: readonly Step[]): FeatureMatchState[] => {
  const out = [start()];
  for (const step of steps) {
    const s = out.at(-1) ?? start();
    out.push(
      featureMatchReducer(s, typeof step === "function" ? step(s) : step),
    );
  }
  return out;
};

/** The i-th ready pair's result key (wrapping), or a key no pair has. */
const keyAt = (s: FeatureMatchState, i: number): string => {
  const keys = [...planResultKeys(s.plan).keys()];
  return keys[i % Math.max(1, keys.length)] ?? "no-pair";
};

/** Results of the ready pairs, measured or read back by the restore. */
const resultStep: fc.Arbitrary<Step> = fc.oneof(
  fc
    .nat(3)
    .map(
      (i) => (s: FeatureMatchState) =>
        A.resultStored({ key: keyAt(s, i), text: "ok" }),
    ),
  fc.nat(3).map(
    (i) => (s: FeatureMatchState) =>
      A.restoreFinished({
        stored: [],
        results: {
          [keyAt(s, i)]: { status: "done", text: "ok", persisted: true },
        },
        log: [],
      }),
  ),
);

/** Every action of runs, saves and shot photos, valid or not. */
const busyAction: fc.Arbitrary<Step> = fc.oneof(
  fc
    .record({ shot: fc.constantFrom(...SHOTS), photo: planPhoto })
    .map((p) => A.planShotTaken(p)),
  fc.constantFrom(...SHOTS).map((s) => A.planShotLost(s)),
  fc
    .constantFrom("synthetic" as const, "speed" as const)
    .map((k) => A.runStarted(k)),
  fc.string({ maxLength: 4 }).map((t) => A.runProgressed(t)),
  fc.constant(A.runFinished({ text: "done" })),
  fc.constant(A.runZipStarted()),
  fc.constant(A.runZipCounted()),
  fc
    .constantFrom("idle" as const, "saved" as const, "failed" as const)
    .map((phase) => A.runZipEnded({ phase, text: phase })),
  fc.constant(A.planReset()),
  resultStep,
);

describe("one run or save at a time, properties", () => {
  // Why: these are the rules the page's buttons rely on; any action order
  // a user can produce must keep them.
  it("keeps busy, the run kind and the zip consistent", () => {
    fc.assert(
      fc.property(fc.array(busyAction, { maxLength: 40 }), (steps) => {
        for (const s of stepStates(steps)) {
          expect(s.busy === "running").toBe(s.running !== null);
          // "saving" is exactly the run zip in preparation.
          expect(s.busy === "saving").toBe(s.runZip.phase === "preparing");
          // The end view's "lacks N results" counts pairs of this plan.
          const m = s.runZip.missingKeys.length;
          expect(Number.isInteger(m) && m >= 0).toBe(true);
          const z = s.runZip;
          expect(z.phase !== "preparing" || m <= measureProgress(s).total).toBe(
            true,
          );
          // The results the zip holds are results this plan still has, so
          // the results done since never count below zero.
          expect(
            z.phase !== "preparing" ||
              z.doneKeys.length <= measureProgress(s).done,
          ).toBe(true);
          expect(z.phase !== "idle" || z.text !== "" || m === 0).toBe(true);
        }
      }),
    );
  });

  /** The one step that may add done keys to a zip in preparation. */
  const counted: Step = A.runZipCounted();

  /** A valid photo for one of the shots. */
  const shotTaken: fc.Arbitrary<Step> = fc
    .record({
      shot: fc.constantFrom(...SHOTS),
      id: fc.constantFrom("p1", "p2", "p3"),
    })
    .map(({ shot, id }) =>
      A.planShotTaken({
        shot,
        photo: {
          id,
          width: 640,
          height: 480,
          source: { width: 1920, height: 1080 },
          greyMean: 120,
        },
      }),
    );

  /** Only valid photos, lost photos, the zip and results: pairs come and go while a zip is prepared. */
  const zipStep: fc.Arbitrary<Step> = fc.oneof(
    shotTaken,
    fc.constantFrom(...SHOTS).map((s) => A.planShotLost(s)),
    fc.constant(A.runZipStarted()),
    fc.constant(counted),
    fc.constant(A.runZipEnded({ phase: "saved", text: "saved" })),
    resultStep,
  );

  /** Photos, often enough for a pair, then the zip, then steps while it is prepared. */
  const zipRun: fc.Arbitrary<Step[]> = fc
    .tuple(
      fc.array(shotTaken, { minLength: 2, maxLength: 6 }),
      fc.array(zipStep, { maxLength: 20 }),
    )
    .map(([photos, rest]) => [...photos, A.runZipStarted(), ...rest]);

  // Why: the end view says what a saved zip lacks from the keys it keeps;
  // a pair dropped, a result read back or one measured during the packing
  // must never leave them naming a pair the plan does not have, or a
  // result the plan does not hold as done.
  it("keeps the zip's keys within the plan while it is prepared", () => {
    fc.assert(
      fc.property(zipRun, (steps) => {
        for (const s of stepStates(steps)) {
          const z = s.runZip;
          if (z.phase !== "preparing") {
            continue;
          }
          const ready = planResultKeys(s.plan);
          const kept = [...z.missingKeys, ...z.doneKeys];
          expect({
            unknown: kept.filter((k) => !ready.has(k)),
            twice: kept.length - new Set(kept).size,
            notDone: z.doneKeys.filter((k) => s.results[k]?.status !== "done"),
          }).toEqual({ unknown: [], twice: 0, notDone: [] });
        }
      }),
      { numRuns: 1000 },
    );
  });

  // Why: a result measured while the zip is packed is not in it; only the
  // zip reading the state it packs may add keys, anything else (a drop, a
  // result stored or read back) may only take keys away.
  it("only lets the zip's read of its state add keys while it is prepared", () => {
    fc.assert(
      fc.property(zipRun, (steps) => {
        const seq = stepStates(steps);
        steps.forEach((step, i) => {
          const [a, b] = [seq[i]?.runZip, seq[i + 1]?.runZip];
          if (
            step === counted ||
            a?.phase !== "preparing" ||
            b?.phase !== "preparing"
          ) {
            return;
          }
          expect({
            grewMissing: b.missingKeys.filter(
              (k) => !a.missingKeys.includes(k),
            ),
            grewDone: b.doneKeys.filter((k) => !a.doneKeys.includes(k)),
          }).toEqual({ grewMissing: [], grewDone: [] });
        });
      }),
      { numRuns: 1000 },
    );
  });
});

const cls = fc.constantFrom(...SURFACE_CLASSES.map((c) => c.id));
const point = fc.record({
  x: fc.double({ min: 0, max: 400, noNaN: true }),
  y: fc.double({ min: 0, max: 300, noNaN: true }),
});

const flatAction: fc.Arbitrary<FeatureMatchAction> = fc.oneof(
  fc.constant(A.flatOpened()),
  fc.constant(A.flatClosed()),
  fc.record({ cls, original: fc.boolean() }).map((p) => A.flatSurfaceAdded(p)),
  fc.integer({ min: 1, max: 3 }).map((id) => A.flatSurfaceSelected(id)),
  fc.constant(A.flatOverview()),
  fc.constantFrom(...POSES.map((p) => p.id)).map((p) => A.flatPoseChosen(p)),
  fc.constant(A.flatReferenceTaken({ id: "f1", width: 400, height: 300 })),
  fc.constant(A.flatReferenceDropped()),
  point.map((p) => A.flatTapped(p)),
  fc.constant(A.flatPreviewMade({ id: "f2", width: 200, height: 150 })),
  fc.constant(A.flatCornersRedone()),
  fc.constant(A.flatReferenceAccepted()),
  fc.double({ min: 0, max: 255, noNaN: true }).map((m) => A.flatShotTaken(m)),
  fc.constant(A.flatShotRemoved()),
  fc.constant(A.flatSavingStarted()),
  fc
    .record({
      surface: fc.integer({ min: 1, max: 3 }),
      shots: fc.integer({ min: 0, max: 6 }),
    })
    .map((p) =>
      A.flatSavingEnded({
        prepared: { ...p, urlId: "u1", name: "z.zip", text: "t" },
        status: "ready",
      }),
    ),
  fc.constant(A.flatSaved()),
);

describe("flat target capture properties", () => {
  // Why: a prepared zip is offered only for the surface on screen and the
  // shots it holds; anything else is a Save link to stale photos.
  it("keeps a prepared zip only for the current surface and its shots", () => {
    fc.assert(
      fc.property(fc.array(flatAction, { maxLength: 50 }), (actions) => {
        for (const s of states(actions)) {
          const f = s.flat;
          expect(f.taps.length).toBeLessThanOrEqual(4);
          // A preview only from four taps.
          expect(f.preview === null || f.taps.length === 4).toBe(true);
          const cur = currentSurface(f);
          expect(
            f.prepared === null ||
              (flatPhase(f) === "poses" &&
                f.prepared.surface === cur?.id &&
                f.prepared.shots === cur.shots.length),
          ).toBe(true);
        }
      }),
    );
  });
});

describe("guided capture state properties", () => {
  const guidedPhoto = fc.record({
    id: fc.constantFrom("g1", "g2"),
    width: fc.constant(640),
    height: fc.constant(480),
    source: fc.constant({ width: 1280, height: 720 }),
    greyMean: fc.double({ min: 0, max: 255, noNaN: true }),
  });
  const guidedAction: fc.Arbitrary<FeatureMatchAction> = fc.oneof(
    fc
      .record({ shot: fc.constantFrom(...SHOTS), photo: guidedPhoto })
      .map((p) => A.planShotTaken(p)),
    fc.integer({ min: -1, max: 14 }).map((i) => A.planMoved(i)),
    fc
      .option(
        fc.record({
          shot: fc.constantFrom(...SHOTS),
          left: fc.integer({ min: 0, max: 5 }),
        }),
      )
      .map((c) => A.guidedCountSet(c)),
    fc
      .constantFrom("synthetic" as const, "speed" as const)
      .map((k) => A.runStarted(k)),
    fc.constant(A.runFinished({ text: "done" })),
    fc.constant(A.planReset()),
  );

  // Why: the camera button trusts the countdown; a countdown for a shot
  // that is not on screen, or during a run, would take the wrong photo.
  it("keeps the countdown on the current shot, idle and at least 1", () => {
    fc.assert(
      fc.property(fc.array(guidedAction, { maxLength: 40 }), (actions) => {
        for (const s of states(actions)) {
          const { count } = s.guided;
          expect(
            count && {
              shot: count.shot,
              atLeast1: count.left >= 1,
              busy: s.busy,
            },
          ).toEqual(
            count && {
              shot: currentShot(s.plan)?.id,
              atLeast1: true,
              busy: "idle",
            },
          );
        }
      }),
    );
  });
});
