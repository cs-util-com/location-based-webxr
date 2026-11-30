import { describe, expect, it } from "vitest";

import {
  DEFAULT_SETTINGS,
  EMPTY_PLAN,
  isOldPlan,
  parsePlan,
  planPhotoIds,
  planReducer,
  planRetakes,
  planText,
  runStartedAt,
  type PhotoMeta,
  type PlanAction,
  type RunPlan,
} from "./run-plan";

const photo = (id: string, greyMean = 120): PhotoMeta => ({
  id,
  width: 640,
  height: 480,
  source: { width: 1280, height: 960 },
  greyMean,
});

const run = (actions: readonly PlanAction[], start = EMPTY_PLAN) =>
  actions.reduce(planReducer, start);

const shoot = (shot: string, id: string, grey = 120): PlanAction => ({
  type: "photo",
  shot,
  photo: photo(id, grey),
});

describe("the run plan by shots", () => {
  // Why: a photo of the current shot moves the run on to the next open
  // shot, so the tester never has to press "next".
  it("stores a photo as take 1 and moves on to the next open shot", () => {
    const p = run([shoot("light-s1/L1", "p1")]);
    expect(p.shots["light-s1/L1"]).toEqual({ photo: photo("p1"), take: 1 });
    expect(p.current).toBe(1);
    expect(planRetakes(p)).toBe(0);
  });

  // Why: a retake raises the take (it names the file, never reused) and
  // replaces the photo; the old one is gone from the plan.
  it("raises the take on a retake", () => {
    const p = run([
      shoot("light-s1/L1", "p1"),
      { type: "move", index: 0 },
      shoot("light-s1/L1", "p2"),
    ]);
    expect(p.shots["light-s1/L1"]?.take).toBe(2);
    expect(planPhotoIds(p)).toEqual(["p2"]);
    expect(planRetakes(p)).toBe(1);
  });

  // Why: the summary's retake count must not count a photo the browser
  // lost (after a reload) as a retake: the tester did not retake it.
  it("counts retakes as the takes past the first, never a lost photo", () => {
    const p = run([
      shoot("light-s1/L1", "p1"),
      { type: "lost", shot: "light-s1/L1" },
      { type: "move", index: 0 },
      shoot("light-s1/L1", "p2"),
      shoot("light-s1/L2", "p3"),
      { type: "move", index: 1 },
      shoot("light-s1/L2", "p4"),
      { type: "move", index: 1 },
      shoot("light-s1/L2", "p5"),
    ]);
    expect(p.shots["light-s1/L1"]?.take).toBe(1);
    expect(p.shots["light-s1/L2"]?.take).toBe(3);
    expect(planRetakes(p)).toBe(2);
  });

  // Why: a failed light check keeps the shot current so the tester
  // retakes it at once; a passing retake then moves on.
  it("stays on a shot whose light check fails", () => {
    const p = run([
      shoot("light-s1/L1", "p1", 100),
      shoot("light-s1/L2", "p2", 40),
    ]);
    expect(p.current).toBe(1);
    expect(run([shoot("light-s1/L2", "p3", 100)], p).current).toBe(2);
  });

  // Why: a photo of another shot (a retake picked from the list) must not
  // move the run away from where the tester is.
  it("does not move when the photo is not the current shot", () => {
    const p = run([{ type: "move", index: 5 }, shoot("light-s1/L1", "p1")]);
    expect(p.current).toBe(5);
  });

  // Why: the run wraps to an earlier open shot, and with every shot taken
  // it stays where it is (the end).
  it("wraps to an earlier open shot and stays once all are taken", () => {
    const p = run([{ type: "move", index: 12 }, shoot("deep-s1/D3", "p1")]);
    expect(p.current).toBe(0);
    const rest = [
      "light-s1/L1",
      "light-s1/L2",
      "light-s1/L3",
      "light-s1/L4",
      "flat-s1/F1",
      "flat-s1/F2",
      "flat-s1/F3",
      "flat-s1/F4",
      "flat-s1/F5",
      "flat-s1/F6",
      "deep-s1/D1",
      "deep-s1/D2",
    ];
    // Light checks pass with equal means except L3/L4, kept darker.
    const grey = (s: string) =>
      s.endsWith("L3") ? 60 : s.endsWith("L4") ? 30 : 120;
    const all = run(
      rest.map((s, i) => shoot(s, `q${String(i)}`, grey(s))),
      p,
    );
    expect(Object.keys(all.shots)).toHaveLength(13);
    expect(all.current).toBe(11);
  });

  // Why: a shot outside the list or a broken photo must never be stored.
  it("refuses an unknown shot and a bad photo", () => {
    for (const a of [
      shoot("light-s2/L1", "p1"),
      shoot("nope/F1", "p1"),
      shoot("flat-s1/F1", ""),
      {
        type: "photo",
        shot: "flat-s1/F1",
        photo: { ...photo("p"), greyMean: 300 },
      },
      { type: "photo", shot: "flat-s1/F1", photo: { ...photo("p"), width: 0 } },
      {
        type: "photo",
        shot: "flat-s1/F1",
        photo: { ...photo("p"), greySd: Number.NaN },
      },
      {
        type: "photo",
        shot: "flat-s1/F1",
        photo: { ...photo("p"), greySd: -1 },
      },
    ] as PlanAction[]) {
      expect(planReducer(EMPTY_PLAN, a)).toBe(EMPTY_PLAN);
    }
  });

  // Why: a photo whose pixels the database lost is removed from the plan.
  it("forgets a lost photo, and refuses one it does not hold", () => {
    const p = run([shoot("flat-s1/F1", "p1")]);
    expect(run([{ type: "lost", shot: "flat-s1/F1" }], p).shots).toEqual({});
    expect(planReducer(p, { type: "lost", shot: "flat-s1/F2" })).toBe(p);
  });

  // Why: places and own scenes grow the list; shrinking it must never drop
  // a scene that holds a photo.
  it("sizes the run and refuses to drop a scene with a photo", () => {
    const p = run([
      { type: "size", spots: 2, extra: 1 },
      shoot("own-1/X1", "p1"),
    ]);
    expect([p.spots, p.extra]).toEqual([2, 1]);
    expect(planReducer(p, { type: "size", spots: 2, extra: 0 })).toBe(p);
    expect(run([{ type: "size", spots: 1, extra: 1 }], p).spots).toBe(1);
    expect(planReducer(p, { type: "size", spots: 9, extra: 99 }).spots).toBe(3);
  });

  // Why: the shot index comes from a tap; outside the list it is refused.
  it("moves inside the list only", () => {
    expect(run([{ type: "move", index: 12 }]).current).toBe(12);
    for (const index of [-1, 13, 1.5, Number.NaN]) {
      expect(planReducer(EMPTY_PLAN, { type: "move", index })).toBe(EMPTY_PLAN);
    }
  });

  // Why: the settings come from form controls; an unknown key or value is
  // refused whole, and the save mode is gone.
  it("changes known settings only", () => {
    expect(
      run([{ type: "settings", settings: { countdown: 5 } }]).settings,
    ).toEqual({
      ...DEFAULT_SETTINGS,
      countdown: 5,
    });
    for (const s of [{ countdown: 4 }, { save: "end" }, { capture: "x" }]) {
      expect(planReducer(EMPTY_PLAN, { type: "settings", settings: s })).toBe(
        EMPTY_PLAN,
      );
    }
  });

  // Why: a new run keeps how the tester likes to shoot, and has no start
  // until its first shot: its zip is never named by the dropped run.
  it("resets to an empty run with the settings kept", () => {
    const p = run([
      { type: "settings", settings: { countdown: 0 } },
      { type: "size", spots: 2, extra: 2 },
      shoot("light-s1/L1", "p1"),
      { type: "reset" },
    ]);
    expect(p).toEqual({
      ...EMPTY_PLAN,
      settings: { ...DEFAULT_SETTINGS, countdown: 0 },
    });
  });
});

describe("the run plan across reloads", () => {
  // Why: the plan is the tester's run; it must come back as it was, and a
  // damaged or foreign text must never break the page.
  it("reads back what it wrote, and nothing from bad text", () => {
    const p = run([
      { type: "size", spots: 2, extra: 1 },
      shoot("light-s2/L3", "p1", 60),
      { type: "settings", settings: { capture: "tap" } },
      { type: "move", index: 4 },
    ]);
    expect(parsePlan(planText(p))).toEqual(p);
    for (const bad of [null, "", "{", "[]", '{"v":3}', "null"]) {
      expect(parsePlan(bad)).toBeUndefined();
    }
  });

  // Why: a stored pair-slot plan is not migrated; the store discards it
  // with one log line, so it must be told apart from no plan at all.
  it("reads no old version-1 plan and recognises one", () => {
    const old = JSON.stringify({
      v: 1,
      spots: 1,
      extra: 0,
      slots: {},
      kept: [],
    });
    expect(parsePlan(old)).toBeUndefined();
    expect(isOldPlan(old)).toBe(true);
    for (const t of [null, "{", planText(EMPTY_PLAN)]) {
      expect(isOldPlan(t)).toBe(false);
    }
  });

  // Why: one bad record must not lose the rest of the run.
  it("drops a bad record or setting and keeps the others", () => {
    const p = run([shoot("light-s1/L1", "p1"), shoot("light-s1/L2", "p2")]);
    const raw = JSON.parse(planText(p)) as {
      shots: Record<string, unknown>;
      current: number;
      settings: Record<string, unknown>;
    };
    raw.shots["light-s1/L2"] = { photo: photo("p2"), take: 0 };
    raw.shots["light-s3/L1"] = raw.shots["light-s1/L1"];
    raw.current = 999;
    raw.settings = { save: "each", sound: false };
    const back = parsePlan(JSON.stringify(raw));
    expect(Object.keys(back?.shots ?? {})).toEqual(["light-s1/L1"]);
    expect(back?.current).toBe(0);
    expect(back?.settings).toEqual({ ...DEFAULT_SETTINGS, sound: false });
  });
});

// Why this test matters: the grey spread (sd) goes into the frames JSON for
// the PC's contrast reading; a plan stored before it existed must still be
// read, or its photos would be dropped and then swept from storage.
describe("greySd", () => {
  it("keeps a photo's grey spread, and reads a stored photo without one", () => {
    const withSd = planReducer(EMPTY_PLAN, {
      type: "photo",
      shot: "flat-s1/F1",
      photo: { ...photo("p1"), greySd: 33.5 },
    });
    expect(parsePlan(planText(withSd))?.shots["flat-s1/F1"]?.photo.greySd).toBe(
      33.5,
    );
    const without = planReducer(EMPTY_PLAN, {
      type: "photo",
      shot: "flat-s1/F1",
      photo: photo("p2"),
    });
    const back = parsePlan(planText(without));
    expect(back?.shots["flat-s1/F1"]?.photo.id).toBe("p2");
    expect(back?.shots["flat-s1/F1"]?.photo.greySd).toBeUndefined();
  });
});

describe("skipped shots", () => {
  // Why: "Skip photo" must move the run on without a photo, and the next
  // photo must not walk back into the skipped shot: the tester chose to
  // leave it for later.
  it("skips the current shot and moves on past it", () => {
    const p = run([{ type: "skip", shots: ["light-s1/L1"] }]);
    expect(p.skipped).toEqual(["light-s1/L1"]);
    expect(p.current).toBe(1);
    const q = run(
      [shoot("light-s1/L2", "p2"), shoot("light-s1/L3", "p3", 60)],
      p,
    );
    expect(q.current).toBe(3);
  });

  // Why: "Skip scene" skips every open shot of the scene at once and
  // lands on the next scene's first shot.
  it("skips a scene's open shots and lands on the next scene", () => {
    const p = run([
      shoot("light-s1/L1", "p1"),
      {
        type: "skip",
        shots: ["light-s1/L2", "light-s1/L3", "light-s1/L4"],
      },
    ]);
    expect(p.skipped).toHaveLength(3);
    expect(p.current).toBe(4);
  });

  // Why: a skip of a shot with a photo, of an unknown shot or of one
  // already skipped changes nothing, so a double tap is harmless.
  it("refuses a skip of a taken, unknown or already skipped shot", () => {
    const p = run([shoot("light-s1/L1", "p1")]);
    expect(planReducer(p, { type: "skip", shots: ["light-s1/L1"] })).toBe(p);
    expect(planReducer(p, { type: "skip", shots: ["nope/L9"] })).toBe(p);
    expect(planReducer(p, { type: "skip", shots: [] })).toBe(p);
    const q = run([{ type: "skip", shots: ["light-s1/L2"] }], p);
    expect(planReducer(q, { type: "skip", shots: ["light-s1/L2"] })).toBe(q);
  });

  // Why: the current shot can be one already skipped (the last open shot
  // was skipped, then Back); "Skip photo" there must not be a dead button:
  // it moves on to the next open shot.
  it("moves on when the current shot is already skipped", () => {
    const p: RunPlan = { ...EMPTY_PLAN, skipped: ["light-s1/L1"], current: 0 };
    const q = planReducer(p, { type: "skip", shots: ["light-s1/L1"] });
    expect(q.current).toBe(1);
    expect(q.skipped).toEqual(["light-s1/L1"]);
  });

  // Why: tapping a skipped shot in the strip takes it now: moving to it
  // un-skips it, and a photo of it does too.
  it("un-skips a shot moved to or photographed", () => {
    const p = run([{ type: "skip", shots: ["light-s1/L1"] }]);
    expect(run([{ type: "move", index: 0 }], p).skipped).toEqual([]);
    expect(run([shoot("light-s1/L1", "p1")], p).skipped).toEqual([]);
  });

  // Why: every shot taken or skipped leaves no open shot; the run stays
  // on the last one instead of jumping into a skipped shot.
  it("stays put when every other shot is taken or skipped", () => {
    const p = run([
      { type: "size", spots: 1, extra: 0 },
      {
        type: "skip",
        shots: [
          "light-s1/L1",
          "light-s1/L2",
          "light-s1/L3",
          "light-s1/L4",
          "flat-s1/F1",
          "flat-s1/F2",
          "flat-s1/F3",
          "flat-s1/F4",
          "flat-s1/F5",
          "flat-s1/F6",
          "deep-s1/D1",
          "deep-s1/D2",
        ],
      },
    ]);
    expect(p.current).toBe(12);
    const q = run([shoot("deep-s1/D3", "p13")], p);
    expect(q.current).toBe(12);
  });

  // Why: the skips survive a reload; a stored skip of a shot that has a
  // photo or is not in the list is dropped alone; reset clears them.
  it("stores the skips and drops a bad one on read", () => {
    const p = run([
      shoot("light-s1/L1", "p1"),
      { type: "skip", shots: ["light-s1/L2"] },
    ]);
    expect(parsePlan(planText(p))?.skipped).toEqual(["light-s1/L2"]);
    const raw = JSON.parse(planText(p)) as Record<string, unknown>;
    raw.skipped = ["light-s1/L1", "nope/X", 7, "light-s1/L3"];
    expect(parsePlan(JSON.stringify(raw))?.skipped).toEqual(["light-s1/L3"]);
    delete raw.skipped;
    expect(parsePlan(JSON.stringify(raw))?.skipped).toEqual([]);
    expect(run([{ type: "reset" }], p).skipped).toEqual([]);
  });
});

// Why this test matters: each photo keeps what the camera reported (focus
// distance, zoom) for the desk; a stored plan with a mangled report must
// not bring it back as a photo, and one without a report is still read.
describe("the camera report of a photo", () => {
  it("keeps a report through storage and only its known fields", () => {
    const camera = { focusDistance: 0.42, zoom: 1, focusMode: "continuous" };
    const p = planReducer(EMPTY_PLAN, {
      type: "photo",
      shot: "flat-s1/F1",
      photo: { ...photo("p1"), camera },
    });
    expect(parsePlan(planText(p))?.shots["flat-s1/F1"]?.photo.camera).toEqual(
      camera,
    );
    // A field this build does not know (a newer browser, a later build)
    // costs the report that field only, never the photo; a report with
    // nothing known left, an empty one included, is stored as absent.
    const cameraOf = (camera: unknown) =>
      planReducer(EMPTY_PLAN, {
        type: "photo",
        shot: "flat-s1/F1",
        photo: { ...photo("p2"), camera },
      } as unknown as PlanAction).shots["flat-s1/F1"]?.photo;
    expect(cameraOf({ zoom: 2, deviceId: "x" })?.camera).toEqual({ zoom: 2 });
    for (const bad of [{}, { deviceId: "x" }, { zoom: "1" }, [], "x"]) {
      const ph = cameraOf(bad);
      expect(ph?.id).toBe("p2");
      expect(ph).not.toHaveProperty("camera");
    }
    const stored = JSON.parse(planText(p)) as {
      shots: Record<string, { photo: Record<string, unknown> }>;
    };
    stored.shots["flat-s1/F1"]!.photo.camera = { zoom: 1, lens: "wide" };
    expect(
      parsePlan(JSON.stringify(stored))?.shots["flat-s1/F1"]?.photo.camera,
    ).toEqual({ zoom: 1 });
  });
});

// Why this test matters: the run zip's name starts with the local time the
// run started, so runs saved into one folder are told apart and sort by
// when they were taken. The start must outlive a reload (a resumed run
// keeps its name), and a plan stored before the start was recorded must
// still give a valid name.
describe("the run's start time", () => {
  const T0 = new Date(2026, 0, 2, 3, 4).getTime();
  const T1 = new Date(2026, 5, 7, 8, 9).getTime();

  const at = (a: PlanAction, t: number): PlanAction =>
    ({ ...a, at: t }) as PlanAction;

  it("is stored with the plan and read back; a bad value is dropped alone", () => {
    const started = run([at(shoot("light-s1/L1", "p1"), T0)]);
    expect(started.startedAt).toBe(T0);
    expect(parsePlan(planText(started))).toEqual(started);
    for (const bad of ["x", -1, 0, 1e300, null, true]) {
      const raw = JSON.parse(planText(started)) as Record<string, unknown>;
      raw.startedAt = bad;
      const back = parsePlan(JSON.stringify(raw));
      expect(back?.startedAt).toBeUndefined();
      expect(Object.keys(back?.shots ?? {})).toEqual(["light-s1/L1"]);
    }
  });

  // Why: a tab opened in the morning and shot in the evening must be named
  // by the evening; the first accepted photo or skip starts the run, and
  // nothing after it moves the start.
  it("is stamped by the first accepted shot or skip, and kept after it", () => {
    expect(run([shoot("light-s1/L1", "p1")]).startedAt).toBeUndefined();
    const shot = run([
      at(shoot("light-s1/L1", "p1"), T0),
      at(shoot("light-s1/L2", "p2"), T1),
    ]);
    expect(shot.startedAt).toBe(T0);
    const skipped = run([
      at({ type: "skip", shots: ["light-s1/L1"] }, T0),
      at(shoot("light-s1/L2", "p2"), T1),
    ]);
    expect(skipped.startedAt).toBe(T0);
    // A refused action stamps nothing: the very same plan comes back.
    expect(run([at(shoot("no-such-shot", "p1"), T0)])).toBe(EMPTY_PLAN);
    // A non-time stamps nothing; the next shot with a time does not either,
    // since the run has started by then.
    const noTime = run([at(shoot("light-s1/L1", "p1"), Number.NaN)]);
    expect(noTime.startedAt).toBeUndefined();
  });

  // Why: a stored plan with shots but no start was saved before the start
  // was recorded; a later shot must not name it by today, so its zip keeps
  // the save-time fallback.
  it("names the stored start, else the save time for a plan stored before it", () => {
    const resumed = run([at(shoot("light-s1/L1", "p1"), T0)]);
    expect(runStartedAt(resumed, T1)).toBe(T0);
    const older = run([shoot("light-s1/L1", "p1")]);
    const later = run([at(shoot("light-s1/L2", "p2"), T1)], older);
    expect(later.startedAt).toBeUndefined();
    expect(runStartedAt(later, T1)).toBe(T1);
  });

  // Why: Start over begins a new run; its start is the next first shot,
  // not the moment the button was pressed.
  it("is cleared by a reset, so the next first shot stamps it", () => {
    const p = run([at(shoot("light-s1/L1", "p1"), T0)]);
    const reset = run([{ type: "reset" }], p);
    expect(reset.startedAt).toBeUndefined();
    expect(run([at(shoot("light-s1/L1", "p2"), T1)], reset).startedAt).toBe(T1);
  });
});
