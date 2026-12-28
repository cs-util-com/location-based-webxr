import { describe, expect, it } from "vitest";

import { isWalkedLine } from "../splat-view/splat-package-format.js";
import { facts, planOf } from "../test-support/kept-stretches-bed.js";
import { CENSUS } from "../test-support/splat-trainer-fixtures.js";
import {
  JOB_READERS,
  judgeRecord,
  RECORD_VERSION,
  STRETCH_READERS,
} from "./kept-records.js";

const stretch = {
  version: RECORD_VERSION,
  ply: "a.ply",
  plyBytes: 3,
  look: "a.jpg",
  lookBytes: 2,
  ...facts(),
};
const job = {
  version: RECORD_VERSION,
  name: "walk.zip",
  census: CENSUS,
  plans: [
    { id: "p", stretches: ["0".repeat(64)], startedAt: 5, line: planOf().line },
  ],
};
const judgeStretch = (value: unknown) =>
  judgeRecord(JSON.stringify(value), STRETCH_READERS).kind;
const judgeJob = (value: unknown) =>
  judgeRecord(JSON.stringify(value), JOB_READERS).kind;

describe("judgeRecord", () => {
  // A stored result can supply the positions in a saved file, even after a reload.
  it("checks positions when present and accepts earlier measurements", () => {
    const metrics = { atCameraDb: 20, heldOutDb: null, photosUsed: 3 };
    for (const positions of [undefined, "recorded", "corrected", "other", 1]) {
      expect(
        judgeStretch({ ...stretch, metrics: { ...metrics, positions } }),
      ).toBe(positions === "other" || positions === 1 ? "damaged" : "ok");
    }
  });

  // Why this test matters: a record the page wrote itself must come back
  // as it was, or every finished stretch is trained again.
  it("reads back a whole record, and keeps fields it does not know", () => {
    const more = { ...stretch, addedLater: 1 };
    expect(judgeRecord(JSON.stringify(more), STRETCH_READERS)).toEqual({
      kind: "ok",
      record: more,
    });
    expect(judgeRecord(JSON.stringify(job), JOB_READERS)).toEqual({
      kind: "ok",
      record: job,
    });
  });

  // Why this test matters: the count of photos of another size joined the
  // census later. A job kept without it must stay readable, or its finished
  // stretches are lost for one number the page only shows; a wrong value is
  // still a damaged record.
  it("reads a job kept before photos of another size were counted", () => {
    // JSON drops an undefined field.
    const before = {
      ...job,
      census: { ...CENSUS, otherSizeFrames: undefined },
    };
    expect(judgeRecord(JSON.stringify(before), JOB_READERS)).toEqual({
      kind: "ok",
      record: { ...job, census: { ...CENSUS, otherSizeFrames: 0 } },
    });
    const counted = { ...job, census: { ...CENSUS, otherSizeFrames: 3 } };
    expect(judgeRecord(JSON.stringify(counted), JOB_READERS)).toEqual({
      kind: "ok",
      record: counted,
    });
    for (const otherSizeFrames of ["3", null]) {
      expect(judgeJob({ ...job, census: { ...CENSUS, otherSizeFrames } })).toBe(
        "damaged",
      );
    }
  });

  // Why this test matters: a damaged record may be replaced, a newer one
  // never. A newer page's record may hold none of today's fields, so the
  // version is asked before any field is.
  it("asks for JSON first, then the version, then the fields", () => {
    expect(judgeRecord("{ torn", STRETCH_READERS).kind).toBe("damaged");
    expect(judgeRecord("", STRETCH_READERS).kind).toBe("damaged");
    expect(judgeStretch({ version: RECORD_VERSION + 1 })).toBe("newer");
    expect(judgeJob({ version: RECORD_VERSION + 1, other: [] })).toBe("newer");
    expect(judgeStretch({ version: RECORD_VERSION })).toBe("damaged");
    for (const noVersion of [null, 7, [], {}, { version: "2" }]) {
      expect(judgeStretch(noVersion)).toBe("damaged");
    }
  });

  // Why this test matters: "newer" closes a job for good to every page
  // there is, and "older" keeps a record from ever being replaced. A torn
  // or edited version must do neither.
  it("calls a version that is no whole number of 0 or more damaged", () => {
    for (const version of [1.5, -1, 0.5, "2", null, undefined, true, [2]]) {
      expect(judgeStretch({ ...stretch, version }), String(version)).toBe(
        "damaged",
      );
      expect(judgeJob({ ...job, version }), String(version)).toBe("damaged");
    }
    // JSON can hold a number that is read as infinity.
    expect(judgeRecord('{"version":1e999}', STRETCH_READERS).kind).toBe(
      "damaged",
    );
    expect(judgeRecord('{"version":-1e999}', JOB_READERS).kind).toBe("damaged");
  });

  // Why this test matters: a damaged record's stretch is trained again. A
  // later page must read what an earlier one kept by the earlier rules, and
  // a version nobody left a reader for must not pass for damage.
  it("reads an older version by that version's rules, never as damaged", () => {
    const readers = {
      1: (raw: Readonly<Record<string, unknown>>) =>
        typeof raw["old"] === "string" ? { now: raw["old"] } : null,
      2: () => null,
    };
    expect(judgeRecord('{"version":1,"old":"x"}', readers, 2)).toEqual({
      kind: "ok",
      record: { now: "x" },
    });
    expect(judgeRecord('{"version":1}', readers, 2).kind).toBe("damaged");
    expect(judgeStretch({ version: RECORD_VERSION - 1 })).toBe("older");
    expect(judgeJob({ version: RECORD_VERSION - 1 })).toBe("older");
  });

  // Why this test matters: a field that is missing or of the wrong kind
  // must not reach the page as a number it draws or a file it opens.
  it("calls a record with any field missing or wrong damaged", () => {
    for (const field of Object.keys(stretch)) {
      if (field === "version") continue;
      expect(judgeStretch({ ...stretch, [field]: undefined }), field).toBe(
        "damaged",
      );
      expect(judgeStretch({ ...stretch, [field]: true }), field).toBe(
        "damaged",
      );
    }
    for (const field of ["name", "census", "plans"]) {
      expect(judgeJob({ ...job, [field]: undefined }), field).toBe("damaged");
    }
    for (const field of Object.keys(CENSUS)) {
      // The one count a kept job may lack: see the test above.
      if (field === "otherSizeFrames") continue;
      const census = { ...CENSUS, [field]: undefined };
      expect(judgeJob({ ...job, census }), field).toBe("damaged");
    }
    for (const field of ["id", "stretches", "startedAt", "line"]) {
      const plans = [{ ...job.plans[0], [field]: undefined }];
      expect(judgeJob({ ...job, plans }), field).toBe("damaged");
    }
    expect(judgeStretch({ ...stretch, ply: "../a.ply" })).toBe("damaged");
    expect(judgeStretch({ ...stretch, plyBytes: 0 })).toBe("damaged");
    expect(judgeStretch({ ...stretch, outcome: "failed" })).toBe("damaged");
  });

  // Why this test matters: these are normal results (nothing held out, no
  // picture, a walk of one photo), not damage.
  it("takes the fields that may be null as null", () => {
    expect(
      judgeStretch({
        ...stretch,
        look: null,
        lookBytes: null,
        metrics: null,
        trainingS: null,
        decision: "discard",
        judgement: { ...stretch.judgement, retryHelps: false },
      }),
    ).toBe("ok");
    expect(
      judgeStretch({
        ...stretch,
        metrics: { atCameraDb: 20, heldOutDb: null, photosUsed: 3 },
      }),
    ).toBe("ok");
    expect(
      judgeJob({
        ...job,
        census: { ...CENSUS, medianSpacingM: null },
        plans: [{ ...job.plans[0], line: null }],
      }),
    ).toBe("ok");
  });
});

describe("a kept line", () => {
  // Why this test matters: one number that is not finite becomes null in
  // JSON, and the whole job record would come back damaged for a line.
  it("has a point in every piece, finite numbers, directions, and metres that run on", () => {
    const good = { atM: 0, position: [0, 1, 2], look: [0, 0, -1] };
    expect(isWalkedLine([[good], [good, good]])).toBe(true);
    expect(isWalkedLine([])).toBe(true);
    // Rounded to a hundredth, a direction is not exactly of length 1.
    for (const x of [0.91, 1.09]) {
      expect(isWalkedLine([[{ ...good, look: [x, 0, 0] }]])).toBe(true);
    }
    expect(isWalkedLine([[{ ...good, atM: 5 }], [good]])).toBe(true);
    for (const bad of [
      [[{ ...good, atM: Number.NaN }]],
      [[{ ...good, position: [0, Number.NaN, 2] }]],
      [[{ ...good, look: [0, 1, Number.POSITIVE_INFINITY] }]],
      [[{ ...good, look: [0.89, 0, 0] }]],
      [[{ ...good, look: [1.11, 0, 0] }]],
      [[{ ...good, atM: 2 }, good]],
      [[{ ...good, position: [0, 1] }]],
      [[[0, 1, 2]]],
      [[good], []],
      [good],
      null,
    ]) {
      expect(isWalkedLine(bad)).toBe(false);
    }
  });
});
