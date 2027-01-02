/**
 * Why these tests matter (UI round 1, U3; second plan review #3): the
 * keep-or-replace decision for a STORED code runs inside the visit's
 * settle, where the alignment, its picks and the sightings still exist.
 * The planner must judge the walk through the SAME alignment the code
 * would be re-minted through (else the rule and the saved quality block
 * disagree), hand the settle a measurement only when the code changes,
 * and stay out of the way for a code measured in this visit, a code not
 * seen, and a print answered "second copy".
 */
import { describe, expect, it } from "vitest";
import { Matrix4, Quaternion, Vector3 } from "three";
import { mintQrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { createSlamAppStore } from "gps-plus-slam-app-framework/state";
import { NullStorageBackend } from "gps-plus-slam-app-framework/storage";

import { walkNeededM } from "./code-verdict.js";
import {
  planCodePosition,
  type CodePositionSettleInput,
} from "./code-position-settle.js";
import { odomNueFromWebXr } from "./visit-anchoring.js";
import {
  CORRECTION_MAX_YAW_DEG,
  type CodeSighting,
  type VisitAlignmentPicks,
} from "./visit-settle.js";

createSlamAppStore({ storageBackend: new NullStorageBackend() });

const ZERO = { lat: 47.5, lon: 8.7 };
const INFO = { hasMatrix: true, sampleCount: 5, gpsAccuracyM: 4 };
const LEVEL_ID = "a1b2c3d4e5f6";
const TEXT = "https://gps.csutil.com/tour/?qr=position";

function yawAlignment(deg: number, t: [number, number, number]): number[] {
  const half = (deg * Math.PI) / 360;
  return new Matrix4()
    .compose(
      new Vector3(...t),
      new Quaternion(0, Math.sin(half), 0, Math.cos(half)),
      new Vector3(1, 1, 1),
    )
    .toArray();
}

const CODE: Pose = { position: [0.3, 1.5, -2], rotation: [0, 0, 0, 1] };
const SIGHTING: CodeSighting = {
  text: TEXT,
  levelId: LEVEL_ID,
  odomPose: CODE,
};

/** The stored level, minted through `alignment`, with `extentM` recorded
 *  as its D31 spread (absent: a level from before D31). */
function stored(
  alignment = yawAlignment(0, [0, 400, 0]),
  extentM?: number,
): { id: string; json: string } {
  const result = mintQrLevel({
    odomPose: CODE,
    alignmentMatrix: alignment as never,
    zero: ZERO,
    alignment: INFO,
    sizeM: 0.21,
    nowIso: "2026-10-06T10:00:00.000Z",
  });
  if (!result.ok) throw new Error(result.error);
  const level = JSON.parse(result.json) as {
    qr: { mintQuality?: Record<string, unknown> };
  };
  if (extentM !== undefined) {
    level.qr.mintQuality = {
      ...level.qr.mintQuality,
      alignmentGpsExtentM: extentM,
    };
  }
  return { id: LEVEL_ID, json: JSON.stringify(level) };
}

/** A visit that saw the stored code once, through `alignment`, its pick
 *  resting on `extentM` of GPS spread at 4 m accuracy. */
function input(
  overrides: Partial<CodePositionSettleInput> & {
    alignment?: number[];
    extentM?: number;
  } = {},
): CodePositionSettleInput {
  const alignment = overrides.alignment ?? yawAlignment(2, [1, 400, 0.5]);
  const picks: VisitAlignmentPicks = {
    objects: new Map(),
    measurement: null,
    sightings: [
      {
        atMs: 1_000,
        alignment,
        alignmentInfo: INFO,
        gpsExtentM: overrides.extentM ?? 40,
        walkedM: 3,
        sighting: SIGHTING,
      },
    ],
  };
  return {
    visit: 2,
    mintedLevel: stored(),
    measurement: null,
    sighting: SIGHTING,
    picks,
    alignment,
    zero: ZERO,
    endQuality: { extentM: 0, accuracyM: 4 },
    sizeM: 0.21,
    ...overrides,
  };
}

/** An alignment that sees the code at its stored spot, turned `deg`
 *  about it: what a stored heading `deg` off looks like to a visit. */
function turnedAtCode(deg: number, northM = 0): number[] {
  const c = new Vector3(...odomNueFromWebXr(CODE).position);
  const at = c
    .clone()
    .applyMatrix4(new Matrix4().fromArray(yawAlignment(deg, [0, 0, 0])));
  const want = c
    .clone()
    .applyMatrix4(new Matrix4().fromArray(yawAlignment(0, [0, 400, 0])));
  return yawAlignment(deg, [
    want.x - at.x + northM,
    want.y - at.y,
    want.z - at.z,
  ]);
}

describe("planCodePosition: a stored heading the visit's GPS cannot explain (field test 3, D-F6a)", () => {
  // Why these tests matter: the recording's code was stored about 100
  // degrees off; its visit walked 20.1 m of GPS spread at 5.6 m (short of
  // the 26.5 m the POSITION rule needs), so the code was kept and every
  // object turned 108 degrees with it. Beyond three sigma of the visit's
  // own heading error and 60 degrees, the code is replaced through the
  // usual re-mint, short walk or not.
  const RECORDED = { extentM: 20.14, accuracyM: 5.565 };
  const turned = (deg: number, endQuality = RECORDED, northM = 0) => {
    const alignment = turnedAtCode(deg, northM);
    // The pick's 15 m is short of reliable: the end alignment judges.
    return planCodePosition({
      ...input({ alignment, extentM: 15 }),
      endQuality,
    });
  };

  it("replaces the code at the recording's own numbers", () => {
    const plan = turned(108);
    expect(plan?.decision.kind).toBe("replace");
    expect(
      plan?.decision.kind === "replace" ? plan.decision.turnedDeg : null,
    ).toBeCloseTo(108, 4);
    expect(plan?.candidate).toEqual(RECORDED);
    expect(plan?.measurement?.levelId).toBe(LEVEL_ID);
    expect(plan?.offsetM).toBeLessThan(0.01);
  });

  it("keeps it for a turn the visit's GPS could explain", () => {
    expect(turned(50)?.decision).toMatchObject({
      kind: "keep",
      reason: "not-walked",
    });
  });

  it("keeps it when the walk was too short to know the heading", () => {
    expect(turned(108, { extentM: 5, accuracyM: 5.6 })?.decision).toMatchObject(
      { kind: "keep", reason: "not-walked" },
    );
  });

  it("replaces a code turned beyond the correction's yaw bound at its spot (a re-hung poster, or a heading stored backwards)", () => {
    expect(turned(CORRECTION_MAX_YAW_DEG + 30)?.decision.kind).toBe("replace");
  });

  it("leaves a turned code seen far from its spot to the code-spot rule", () => {
    expect(turned(108, RECORDED, 40)?.decision).toEqual({
      kind: "keep",
      reason: "far",
    });
  });
});

describe("planCodePosition", () => {
  it("replaces a stored position of unknown quality after a reliable walk, through the sighting's own pick", () => {
    const plan = planCodePosition(input());
    expect(plan?.decision).toEqual({ kind: "replace" });
    // 40 m at 4 m accuracy (needs about 19 m): judged through the pick,
    // not the end alignment's 0 m.
    expect(plan?.candidate).toEqual({ extentM: 40, accuracyM: 4 });
    expect(plan?.stored).toEqual({ extentM: null, accuracyM: 4 });
    expect(plan?.measurement).toEqual({
      levelId: LEVEL_ID,
      text: TEXT,
      odomPose: CODE,
      // The size the visit's poses were solved at.
      sizeM: 0.21,
      visit: 2,
    });
    expect(plan?.pick?.alignmentInfo).toEqual(INFO);
    expect(plan?.offsetM).toBeLessThan(15);
  });

  it("measures the offset through the sighting's pick, not the drifted end alignment", () => {
    // Why: the end alignment carries the drift walked after the sighting;
    // through it a code seen right at its saved spot looks 40 m off and
    // would be left to the move question instead of improved.
    const plan = planCodePosition({
      ...input(),
      alignment: yawAlignment(0, [40, 400, 0]),
    });
    expect(plan?.offsetM).toBeLessThan(3);
    expect(plan?.decision).toEqual({ kind: "replace" });
  });

  it("keeps the stored position for the field recording's standing re-measure (R1: 6 m of spread)", () => {
    const plan = planCodePosition(
      input({
        extentM: 6,
        mintedLevel: stored(undefined, undefined),
      }),
    );
    expect(plan?.decision).toMatchObject({
      kind: "keep",
      reason: "not-walked",
    });
    expect(plan?.measurement).toBeNull();
  });

  it("keeps a stored position that was itself walked well", () => {
    const plan = planCodePosition(
      input({ mintedLevel: stored(undefined, 60) }),
    );
    expect(plan?.decision).toEqual({ kind: "keep", reason: "stored-good" });
  });

  it("leaves a code seen far from its saved spot to the automatic code-spot rule", () => {
    const plan = planCodePosition(
      input({ alignment: yawAlignment(0, [40, 400, 0]) }),
    );
    expect(plan?.offsetM).toBeCloseTo(40, 0);
    expect(plan?.decision).toEqual({ kind: "keep", reason: "far" });
  });

  it("applies an automatic move once the walk is reliable, and keeps the code before", () => {
    const far = yawAlignment(0, [40, 400, 0]);
    const moved = planCodePosition(
      input({ alignment: far, automaticMove: true }),
    );
    expect(moved?.decision).toEqual({ kind: "move" });
    expect(moved?.measurement?.odomPose).toEqual(CODE);
    const kept = planCodePosition(
      input({ alignment: far, extentM: 5, automaticMove: true }),
    );
    expect(kept?.decision.kind).toBe("keep");
    expect(kept?.measurement).toBeNull();
  });

  // The automatic code-spot rule mints the move where this plan's
  // candidate lies, so the offset must come out north and east as well.
  it("reports the candidate's offset north and east of the saved spot", () => {
    const plan = planCodePosition(
      input({ alignment: yawAlignment(0, [40, 400, 0]) }),
    );
    expect(plan?.offsetNorthM).toBeCloseTo(40, 0);
    expect(plan?.offsetEastM).toBeCloseTo(0, 0);
  });

  it("decides nothing for a code measured in this visit, or a visit that never saw it", () => {
    expect(
      planCodePosition(
        input({
          measurement: {
            levelId: LEVEL_ID,
            text: TEXT,
            odomPose: CODE,
            sizeM: 0.21,
            visit: 2,
          },
        }),
      ),
    ).toBeNull();
    const unseen = input({ sighting: null });
    expect(
      planCodePosition({
        ...unseen,
        picks: { objects: new Map(), measurement: null, sightings: [] },
      }),
    ).toBeNull();
    expect(planCodePosition(input({ mintedLevel: null }))).toBeNull();
    expect(planCodePosition(input({ zero: null }))).toBeNull();
  });

  it("without a pick's quality block, judges and re-mints through the end alignment, keeping the sighting's walked distance", () => {
    // Why: the settle re-mints through the pick only when it carries its
    // quality block (R7 of D33); the rule must judge that same alignment.
    const base = input();
    const only = base.picks!.sightings[0]!;
    const { alignmentInfo: _dropped, ...withoutInfo } = only;
    const plan = planCodePosition({
      ...base,
      picks: { ...base.picks!, sightings: [withoutInfo] },
      endQuality: { extentM: 30, accuracyM: 4 },
    });
    expect(plan?.candidate).toEqual({ extentM: 30, accuracyM: 4 });
    expect(plan?.decision).toEqual({ kind: "replace" });
    expect(plan?.pick?.alignment).toBeNull();
    expect(plan?.pick?.walkedM).toBe(3);
  });

  // Why (U3 milestone review #1): a pick freezes once its alignment
  // matures at 40 m of GPS spread, but 4.77 x accuracy exceeds 40 m above
  // about 8.4 m accuracy - judged through the pick alone, no walk could
  // ever improve or move the code. The end alignment keeps growing.
  it("judges through the end alignment when the frozen pick is not reliable", () => {
    const base = input();
    const frozen = {
      ...base.picks!.sightings[0]!,
      gpsExtentM: 40,
      alignmentInfo: { ...INFO, gpsAccuracyM: 10 },
    };
    const plan = planCodePosition({
      ...base,
      picks: { ...base.picks!, sightings: [frozen] },
      endQuality: { extentM: 60, accuracyM: 10 },
    });
    expect(plan?.decision).toEqual({ kind: "replace" });
    expect(plan?.candidate).toEqual({ extentM: 60, accuracyM: 10 });
    expect(plan?.pick?.alignment).toBeNull();
  });

  // Why: after a tracking reset the end alignment maps another odometry.
  // Through it the code was seen off by the whole reset, and a walk made after
  // the reset moved a code only seen before it.
  it("judges a code last seen in an earlier odometry frame through its own pick, or not at all", () => {
    const base = input({ extentM: 6 });
    const seen = { ...base.picks!.sightings[0]!, odometryFrame: 0 };
    const after = (sighting: typeof seen) =>
      planCodePosition({
        ...base,
        picks: { ...base.picks!, sightings: [sighting], odometryFrame: 1 },
        alignment: yawAlignment(40, [12, 400, 5]),
        endQuality: { extentM: 60, accuracyM: 4 },
      });
    const plan = after(seen);
    expect(plan?.decision).toMatchObject({
      kind: "keep",
      reason: "not-walked",
    });
    expect(plan?.candidate).toEqual({ extentM: 6, accuracyM: 4 });
    expect(plan?.offsetM).toBeLessThan(3);
    // Seen before the visit had any alignment.
    expect(after({ ...seen, alignment: null })).toBeNull();
  });

  it("can always be reached by walking: swept over GPS accuracy 3-20 m with the pick frozen at 40 m", () => {
    // The verdict across the range the plan named (§7 #4), not at one
    // accuracy: a walk just past the need replaces, just short keeps.
    for (let accuracyM = 3; accuracyM <= 20; accuracyM += 1) {
      const need = Math.max(10, walkNeededM(accuracyM));
      const base = input();
      const frozen = {
        ...base.picks!.sightings[0]!,
        gpsExtentM: 40,
        alignmentInfo: { ...INFO, gpsAccuracyM: accuracyM },
      };
      const at = (extentM: number) =>
        planCodePosition({
          ...base,
          picks: { ...base.picks!, sightings: [frozen] },
          endQuality: { extentM, accuracyM },
        })?.decision.kind;
      expect(at(need + 1), String(accuracyM)).toBe("replace");
      // Just short: the frozen pick decides while it is reliable itself.
      expect(at(need - 1), String(accuracyM)).toBe(
        need > 40 ? "keep" : "replace",
      );
    }
  });

  it("never silently replaces a code beyond the code correction's plausibility bound, even below 15 m", () => {
    // Why (U3 milestone review #11): with 2 m accuracies the bound is
    // about 13.5 m; an offset between it and 15 m is a second print or a
    // moved poster to the settle, never a silent improvement.
    const precise = { ...INFO, gpsAccuracyM: 2 };
    const level = (() => {
      const r = mintQrLevel({
        odomPose: CODE,
        alignmentMatrix: yawAlignment(0, [0, 400, 0]) as never,
        zero: ZERO,
        alignment: precise,
        sizeM: 0.21,
        nowIso: "2026-10-06T10:00:00.000Z",
      });
      if (!r.ok) throw new Error(r.error);
      return { id: LEVEL_ID, json: r.json };
    })();
    const base = input({ alignment: yawAlignment(0, [14, 400, 0]) });
    const plan = planCodePosition({
      ...base,
      mintedLevel: level,
      picks: {
        ...base.picks!,
        sightings: [{ ...base.picks!.sightings[0]!, alignmentInfo: precise }],
      },
    });
    expect(plan?.offsetM).toBeCloseTo(14, 0);
    expect(plan?.decision).toEqual({ kind: "keep", reason: "far" });
  });
});

// Why: in a visit a stored code's votes lined up, the sighting's pick and
// the end alignment are both held by those votes, so the code reads as
// exactly where it is stored. The planner must then judge and re-mint the
// code through the visit's device-only fit instead - at the pose the fit is
// read at - and stamp a change with the device-only quality, never with
// what the vote-held pick carries.
describe("planCodePosition through a device-only fit", () => {
  /** The device-only view: the code 10 m north of its stored spot. */
  const fitAlignment = yawAlignment(0, [10, 400, 0]);
  const DEVICE_INFO = { hasMatrix: true, sampleCount: 40, gpsAccuracyM: 5 };
  /** The pose the fit is read at (a loop closure's midpoint, say). */
  const AT: Pose = { position: [0.5, 1.5, -2.5], rotation: [0, 0, 0, 1] };

  function fitInput(
    overrides: Partial<Omit<CodePositionSettleInput, "alignment">> = {},
  ): CodePositionSettleInput {
    return input({
      // The votes hold every other view at the stored spot.
      alignment: yawAlignment(0, [0, 400, 0]),
      // The GPS spread alone: a door's jumps can make it longer than the
      // walk; the fit's own quality is the shorter of it and the tracking.
      endQuality: { extentM: 60, accuracyM: 5 },
      deviceFit: {
        alignment: fitAlignment,
        codeOdomPose: AT,
        alignmentInfo: DEVICE_INFO,
        quality: { extentM: 40, accuracyM: 5 },
      },
      ...overrides,
    });
  }

  it("judges the code where the fit sees it, not where the votes hold it", () => {
    const plan = planCodePosition(fitInput());
    // At AT the fit sees the code about 10 m north (and the pose's own
    // half metre) of its stored spot; the pick would say 0.
    expect(plan?.offsetNorthM).toBeCloseTo(10.5, 6);
    expect(plan?.offsetEastM).toBeCloseTo(0.2, 6);
    expect(plan?.candidate).toEqual({ extentM: 40, accuracyM: 5 });
    expect(plan?.decision).toEqual({ kind: "replace" });
  });

  it("re-mints a change at the fit's pose, through the fit, with the device-only quality", () => {
    const plan = planCodePosition(fitInput());
    expect(plan?.measurement?.odomPose).toEqual(AT);
    expect(plan?.pick).toEqual({
      atMs: 1_000,
      alignment: fitAlignment,
      alignmentInfo: DEVICE_INFO,
      gpsExtentM: 40,
      walkedM: 3,
    });
  });

  /** The fit seeing the code at its stored spot, turned 80 degrees. */
  const turnedFit = (quality: { extentM: number; accuracyM: number }) => ({
    alignment: turnedAtCode(80),
    codeOdomPose: CODE,
    alignmentInfo: DEVICE_INFO,
    quality,
  });

  // Why: a fit's heading is only as good as its walk. Through the votes a
  // visit's alignment always had the stored code's heading, so a turn was
  // never seen in such a visit; through a fit it is, and the turned rule
  // replaces "whatever the walk or the stored quality". A code stamped by a
  // good walk must not be turned by a weaker one: the turn is then the
  // fit's error as likely as the code's.
  it("never lets a turn replace a stamped code through a fit weaker than the walk that stamped it", () => {
    const stamped = stored(yawAlignment(0, [0, 400, 0]), 60);
    const plan = planCodePosition(
      fitInput({
        mintedLevel: stamped,
        deviceFit: turnedFit({ extentM: 40, accuracyM: 5 }),
      }),
    );
    expect(plan?.offsetM).toBeLessThan(0.01);
    expect(plan?.decision).toEqual({ kind: "keep", reason: "stored-good" });
    expect(plan?.measurement).toBeNull();
  });

  it("lets a turn replace a stamped code through a fit at least as good, and any unstamped code", () => {
    const stamped = stored(yawAlignment(0, [0, 400, 0]), 60);
    const strong = planCodePosition(
      fitInput({
        mintedLevel: stamped,
        deviceFit: turnedFit({ extentM: 80, accuracyM: 4 }),
      }),
    );
    expect(strong?.decision.kind).toBe("replace");
    expect(strong?.decision).toMatchObject({
      turnedDeg: expect.closeTo(80, 3),
    });
    const unstamped = planCodePosition(
      fitInput({ deviceFit: turnedFit({ extentM: 40, accuracyM: 5 }) }),
    );
    expect(unstamped?.decision).toMatchObject({
      kind: "replace",
      turnedDeg: expect.closeTo(80, 3),
    });
  });

  /** The fit seeing the code `northM` north of its stored spot, read at the
   *  code's own pose, after a reliable walk at 5 m accuracy. */
  const offsetFit = (northM: number) => ({
    alignment: yawAlignment(0, [northM, 400, 0]),
    codeOdomPose: CODE,
    alignmentInfo: DEVICE_INFO,
    quality: { extentM: 40, accuracyM: 5 },
  });

  // Why: a fit's own GPS error is a few metres, so a correct code that only
  // lacks a stamp (because earlier visits were lined up by its votes) was
  // replaced by that error and then stamped there for good. Through a fit,
  // an offset under 0.75 times the fit's accuracy (3.75 m at 5 m) is read
  // as the fit's error, not the code's: the code is kept as it is, with no
  // new stamp. The boundary is pinned at the chosen factor.
  it("keeps an unstamped code the fit sees just under 0.75 times its accuracy away", () => {
    const plan = planCodePosition(fitInput({ deviceFit: offsetFit(3.7) }));
    expect(plan?.offsetM).toBeCloseTo(3.7, 6);
    expect(plan?.decision).toEqual({ kind: "keep", reason: "stored-good" });
    expect(plan?.measurement).toBeNull();
    expect(plan?.pick).toBeNull();
  });

  it("replaces an unstamped code the fit sees at 0.75 times its accuracy away", () => {
    const plan = planCodePosition(fitInput({ deviceFit: offsetFit(3.75) }));
    expect(plan?.offsetM).toBeCloseTo(3.75, 6);
    expect(plan?.decision).toEqual({ kind: "replace" });
    expect(plan?.measurement?.odomPose).toEqual(CODE);
  });

  // Why: the guard is the fit's only. A visit lined up by its own GPS
  // replaces an unstamped code after a reliable walk at any offset, as
  // before (here about 1 m at 4 m accuracy).
  it("leaves a visit without a fit to replace a code seen close to its spot", () => {
    const plan = planCodePosition(input());
    expect(plan?.offsetM).toBeLessThan(0.75 * 4);
    expect(plan?.decision).toEqual({ kind: "replace" });
  });
});
