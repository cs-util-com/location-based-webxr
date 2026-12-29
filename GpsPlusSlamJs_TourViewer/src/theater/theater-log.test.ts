/**
 * Why these tests matter: this file is sent to other people. What it may hold
 * is written down here a second time, so that a new field is a decision and
 * not a slip.
 */
import { describe, expect, it } from "vitest";
import { logged, trackOf } from "../test-support/theater-bed";
import {
  createTheaterLog,
  errorFields,
  trackFacts,
  type TheaterLog,
} from "./theater-log";

type Kind = Parameters<TheaterLog["add"]>[0];

const FIELDS: Record<Kind, readonly string[]> = {
  page: ["build", "userAgent", "phone"],
  permission: ["name", "answer"],
  "ar started": ["features"],
  "ar ended": ["reason"],
  "space reset": [],
  step: ["from", "event", "to"],
  refused: ["state", "event", "reason"],
  microphone: [
    "echoCancellation",
    "noiseSuppression",
    "autoGainControl",
    "outputDevice",
    "sampleRate",
  ],
  "take started": [
    "takeId",
    "mimeType",
    "sliceS",
    "voiceS",
    "poseMs",
    "baseLatencyS",
    "outputLatencyS",
  ],
  "recorder started": ["takeId", "offsetS", "outputLatencyS"],
  "counted again": ["isLost", "offsetS"],
  surface: ["takeId", "isFound"],
  "take led": [
    "takeId",
    "framesPerS",
    "standsOn",
    "meshAgeAtStartS",
    "meshAgeAtEndS",
    "surfaceS",
    "surfaceFrom",
  ],
  "take stopped": [
    "takeId",
    "lengthS",
    "voiceChunks",
    "voiceS",
    "poseMs",
    "clockDriftS",
    "poseSpanS",
    "losses",
    "longestLossS",
    "frameMsP50",
    "frameMsP95",
    "frameMsMax",
  ],
  "take mutes": ["takeId", "timesMuted", "mutedAtEnd"],
  "take cancelled": ["takeId"],
  "voice decoded": ["takeId", "voiceLengthS", "poseSpanS", "driftS"],
  "clock broken": ["takeId", "lengthS"],
  "take found": ["takeId", "isWhole", "lengthS", "voiceChunks", "poseChunks"],
  "picture deleted": ["file"],
  "take unusable": ["takeId", "reason", "detail"],
  "takes purged": ["asked", "gone", "failed"],
  "scene deleted": ["isAllGone"],
  "room touch": ["state", "is", "met", "others", "part", "refused"],
  "room gesture": ["actorId", "changes", "isMade"],
  "pin changed": ["words", "sceneS"],
  "speech changed": ["takeId", "end", "byS"],
  "pauses tidied": ["pauses"],
  "voice changed": ["actorId", "pitch", "size", "rough", "tremble"],
  "voice failed": ["actorId", "name", "message"],
  "movement changed": ["actorId", "upright", "smooth"],
  "value left out": ["where"],
  "scene put aside": ["file", "reason"],
  "scene of another version": ["sceneId", "is"],
  "file opened": ["outcome", "skipped"],
  visibility: ["state"],
  storage: ["usedBytes", "quotaBytes", "persisted"],
  "write failed": ["file", "name", "message"],
  "writes work again": [],
  error: ["where", "name", "message", "stack"],
};
const KINDS = Object.keys(FIELDS) as Kind[];

const newLog = (clockMs = (): number => 0): TheaterLog =>
  createTheaterLog(new Date(0), clockMs);

interface Read {
  readonly version: number;
  readonly pages: readonly {
    readonly startedAt: string;
    readonly dropped: number;
    readonly entries: readonly Record<string, unknown>[];
  }[];
}
const read = (log: TheaterLog): Read => JSON.parse(log.text()) as Read;

describe("an entry", () => {
  // Why this test matters: a caller may hand over more than the type allows,
  // a whole pose or a sound. None of it may reach the file.
  it.each(KINDS)("%s has the fields of its kind and no other", (kind) => {
    const log = newLog();
    const more = {
      pose: { position: [1, 2, 3], rotation: [0, 0, 0, 1] },
      position: [1, 2, 3],
      voice: new Uint8Array([1, 2, 3]),
    };
    log.add(kind, more);
    const entry = read(log).pages[0]!.entries[0]!;
    expect(Object.keys(entry)).toEqual(["at", "kind", ...FIELDS[kind]]);
    for (const field of FIELDS[kind]) expect(entry[field]).toBeNull();
  });

  // Why this test matters: a list or an object in a field that is named could
  // carry a track all the same.
  it("has null for a value of the wrong type", () => {
    const log = newLog();
    log.add("take started", {
      takeId: [1, 2, 3],
      mimeType: { position: [1, 2, 3] },
      sliceS: "1",
      voiceS: NaN,
      poseMs: Infinity,
      baseLatencyS: true,
      outputLatencyS: new Float32Array(3),
    } as never);
    log.add("storage", { persisted: 1, usedBytes: 5, quotaBytes: -1 } as never);
    log.add("ar started", { features: ["hit-test", 7, [1, 2]] } as never);
    const [started, storage, ar] = logged({ log });
    const { kind: _kind, ...values } = started!;
    expect(Object.values(values).every((v) => v === null)).toBe(true);
    expect(storage).toMatchObject({ persisted: null, usedBytes: 5 });
    expect(ar?.["features"]).toEqual(["hit-test"]);
  });

  // Why this test matters: a text without an end would be a way in, too, and
  // a stack that is cut like a name says nothing.
  it("has its texts cut, a stack later than the others", () => {
    const log = newLog();
    const long = "x".repeat(9000);
    const thrown = Object.assign(new Error(long), { stack: long });
    log.add("error", errorFields("mic", thrown));
    log.add("ar started", { features: Array<string>(50).fill("f") });
    const [error, ar] = logged({ log });
    expect(error?.["message"]).toHaveLength(300);
    expect(error?.["stack"]).toHaveLength(4000);
    expect(ar?.["features"]).toHaveLength(20);
  });

  it("says when it was, in seconds since the page began", () => {
    let ms = 5000;
    const log = newLog(() => ms);
    ms = 6234.4;
    log.add("space reset", {});
    ms = NaN;
    log.add("space reset", {});
    const { entries } = read(log).pages[0]!;
    expect(entries.map(({ at }) => at)).toEqual([1.234, 0]);
  });
});

describe("a long log", () => {
  // Why this test matters: a page that is open for an evening must not fill
  // the disk with its log, and what went wrong is at the end of it.
  it("keeps the newest entries and says how many are gone", () => {
    const log = newLog();
    for (let i = 0; i < 2003; i++) {
      log.add("take unusable", { takeId: `t${i}`, reason: null, detail: null });
    }
    const [page] = read(log).pages;
    expect(page?.dropped).toBe(3);
    expect(page?.entries).toHaveLength(2000);
    expect(page?.entries[0]).toMatchObject({ takeId: "t3" });
    expect(page?.entries.at(-1)).toMatchObject({ takeId: "t2002" });
  });

  // Why this test matters: a crash is seen in the log of the page before.
  it("holds the pages before this one, ten in all", () => {
    let file: string | null = null;
    for (let i = 0; i < 12; i++) {
      const log = newLog();
      log.continueFrom(file);
      log.add("visibility", { state: `page ${i}` });
      file = log.text();
    }
    const { pages } = JSON.parse(file!) as Read;
    expect(pages.map(({ entries }) => entries[0]?.["state"])).toEqual(
      Array.from({ length: 10 }, (_, i) => `page ${i + 2}`),
    );
  });

  // Why this test matters: the file could have been written by a page with
  // other rules. What it hands on follows the rules of this one.
  it("takes over of an earlier page only what the list allows", () => {
    const log = newLog();
    const earlier = {
      startedAt: "1970",
      secret: 1,
      entries: [
        { at: 1, kind: "ar ended", reason: "x", position: [1, 2, 3] },
        { at: 2, kind: "poses", values: [1, 2, 3] },
        { at: "x", kind: "toString" },
        7,
      ],
    };
    log.continueFrom(JSON.stringify({ version: 1, pages: [earlier, 3] }));
    expect(read(log).pages.slice(0, -1)).toEqual([
      {
        startedAt: "1970",
        dropped: 0,
        entries: [{ at: 1, kind: "ar ended", reason: "x" }],
      },
    ]);
  });

  // Why this test matters: a log that is broken is no reason not to record.
  it.each([null, "", "{", "7", '{"pages":7}'])(
    "begins anew after %j",
    (file) => {
      const log = newLog();
      log.continueFrom('{"pages":[{"entries":[]}]}');
      expect(read(log).pages).toHaveLength(2);
      log.continueFrom(file);
      expect(read(log).pages).toHaveLength(1);
    },
  );
});

describe("the log of another scene", () => {
  const kindsOf = (log: ReturnType<typeof newLog>): string[] =>
    read(log)
      .pages.at(-1)!
      .entries.map((entry) => String(entry["kind"]));

  // Why this test matters: a page can open one scene after the other, and
  // hands the log over with one of them.
  it("keeps what is said of the phone, and what was added since", () => {
    const log = newLog();
    const phone = { build: null, userAgent: null, phone: null };
    log.add("page", phone);
    log.add("space reset", {});
    // The first scene takes over what was said before it.
    log.continueFrom(null);
    expect(kindsOf(log)).toEqual(["page", "space reset"]);
    log.add("visibility", { state: "hidden" });
    const since = log.count();
    log.add("value left out", { where: "a" });
    log.continueFrom(null, since);
    expect(kindsOf(log)).toEqual(["page", "value left out"]);
    // The same one again loses nothing.
    log.continueFrom(null, 0);
    expect(kindsOf(log)).toEqual(["page", "value left out"]);
    log.continueFrom(null);
    expect(kindsOf(log)).toEqual(["page"]);
  });

  // Why this test matters: entries are left out in the front when there are
  // too many, so their places move.
  it("knows what was added since also when the oldest are left out", () => {
    const log = newLog();
    log.continueFrom(null);
    for (let i = 0; i < 2500; i++) log.add("space reset", {});
    expect(read(log).pages.at(-1)!.dropped).toBe(500);
    const since = log.count();
    log.add("visibility", { state: "hidden" });
    log.continueFrom(null, since);
    expect(kindsOf(log)).toEqual(["visibility"]);
    expect(read(log).pages.at(-1)!.dropped).toBe(0);
  });
});

describe("what the log says of a track", () => {
  // Why this test matters: this is what tells a stutter from a lost phone,
  // and it must tell nothing of the place.
  it("is how long it is, how even, and how often the phone was lost", () => {
    const seen = trackOf(2);
    const isLost = [false, true, true, false, false, false, true, true, true];
    const track = {
      times: seen.times,
      poses: seen.poses.map((pose, i) => (isLost[i] ? null : pose)),
    };
    expect(trackFacts(track)).toEqual({
      poseSpanS: 2,
      losses: 2,
      longestLossS: 0.75,
      frameMsP50: 250,
      frameMsP95: 250,
      frameMsMax: 250,
    });
  });

  it("is nothing for no track, and all of it when the phone never knew", () => {
    expect(trackFacts({ times: [], poses: [] })).toEqual({
      poseSpanS: 0,
      losses: 0,
      longestLossS: 0,
      frameMsP50: null,
      frameMsP95: null,
      frameMsMax: null,
    });
    const lost = { times: [0, 1, 4], poses: [null, null, null] };
    expect(trackFacts(lost)).toMatchObject({ losses: 1, longestLossS: 4 });
  });
});

// Why this test matters: anything can be thrown, and the log is where it is
// looked up.
it("an error says what is known of it", () => {
  expect(errorFields("mic", "no reason")).toEqual({
    where: "mic",
    name: null,
    message: "no reason",
    stack: null,
  });
  const e = new TypeError("bad");
  expect(errorFields("mic", e)).toMatchObject({
    name: "TypeError",
    message: "bad",
    stack: e.stack,
  });
});
