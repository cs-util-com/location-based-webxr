/**
 * Why these tests matter: this file is all that says which part of a
 * recording plays when. A play that is read back a little different, or a
 * file that is taken for less than it holds, changes what somebody acted.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NEW_SCENE, type TheaterScene } from "../theater-document";
import { NO_FIGURE, OtherVersion, playIn, playText } from "./play-file";

const NOTHING = { playId: "play-1", recorded: new Map<string, number>() };
const loud = (where: string): void => {
  throw new Error(`left out: ${where}`);
};
const ADA = { figureId: "ada1", heightM: 1.7, crownTop: 0.1, neck: 0.3 };
const again = (scene: TheaterScene) =>
  playIn(JSON.parse(playText(scene, NOTHING)), loud).scene;

const LINES = [
  { lineId: "l1", fromS: 1, toS: 2.5, words: "Hello", by: "voice" },
];
const PLAY = {
  version: 2,
  playId: "talk-7",
  name: "Ada at the loom",
  importedFrom: "0mjwe5ig0-abcd",
  cast: [
    { actorId: "ada", name: "Ada" },
    { actorId: "king", libraryId: "builtin:king", name: "King" },
  ],
  takes: [
    {
      ...{ takeId: "a1", actorId: "ada", recordedS: 9.5, againId: null },
      lines: LINES,
    },
    {
      ...{ takeId: "a2", actorId: "ada", againId: null },
      ...{ continuesId: "a1", leftAtS: 6 },
    },
    { takeId: "k1", actorId: "king", recordedS: 3, againId: null },
  ],
  clips: [
    {
      ...{ clipId: "c1", takeId: "a1", fromS: 1, toS: 6, startS: 0.5 },
      status: "kept",
      pauses: [{ fromS: 3, toS: 4, lengthS: 2.5 }],
    },
    {
      ...{ clipId: "a2", takeId: "a2", fromS: 0, toS: 2, startS: 7 },
      status: "kept",
    },
    {
      ...{ clipId: "k1", takeId: "k1", fromS: 0, toS: 3, startS: 2 },
      status: "deleted",
    },
  ],
  parts: [
    {
      lines: [
        { id: "l1", actorId: "ada", text: "Hello", to: "king", pauseS: 0.4 },
        { id: "l2", actorId: "king", text: "Yes?", note: "bored" },
      ],
    },
  ],
};
type Play = typeof PLAY;
type Fields = Readonly<Record<string, unknown>>;
const with_ = (
  over: Partial<Record<keyof Play | "figures" | "removed", unknown>>,
) => ({
  ...PLAY,
  ...over,
});
const clip = (over: object) => ({ ...PLAY.clips[0]!, ...over });

describe("the file of a play", () => {
  it("is read as the takes with their clips, and written as it was", () => {
    const { scene, playId, recorded } = playIn(PLAY, loud);
    expect(playId).toBe("talk-7");
    expect([...recorded]).toEqual([
      ["a1", 9.5],
      ["k1", 3],
    ]);
    expect(scene.takes[0]).toEqual({
      ...{ takeId: "a1", actorId: "ada", againId: null, clipId: "c1" },
      // Five seconds of the recording, and a rest a second and a half longer.
      ...{ startS: 0.5, fromS: 1, lengthS: 6.5, status: "kept" },
      pauses: [{ fromS: 3, toS: 4, lengthS: 2.5 }],
      lines: LINES,
    });
    expect(scene.takes[2]).toMatchObject({ lengthS: 3, status: "deleted" });
    expect(scene.actors[0]).toMatchObject({ libraryId: NO_FIGURE });
    const text = playText(scene, { playId: "talk-7", recorded });
    expect(JSON.parse(text)).toEqual(PLAY);
  });

  // Why this test matters: a take of which nobody has decided is in no bin and
  // does not play. Taken for either, it would be deleted or heard unasked.
  it("holds the takes that wait beside the scene", () => {
    const clips = [
      PLAY.clips[0]!,
      { ...PLAY.clips[1]!, status: "waiting", over: ["a1", "x"] },
      { ...PLAY.clips[2]!, status: "waiting" },
    ];
    const { scene, playId, ...facts } = playIn(with_({ clips }), loud);
    expect(scene.takes.map((take) => take.takeId)).toEqual(["a1"]);
    const [first, second] = facts.waiting;
    expect(first).toMatchObject({ takeId: "a2", over: ["a1", "x"] });
    expect(second).toEqual({
      ...{ takeId: "k1", actorId: "king", againId: null },
      ...{ startS: 2, lengthS: 3 },
    });
    expect([...facts.recorded.keys()]).toEqual(["a1", "k1"]);
    const text = playText(scene, { ...facts, playId: playId! });
    expect(JSON.parse(text)).toEqual(with_({ clips }));
  });

  it("offers a take whose list of others is spoilt, and says so", () => {
    const over = [1];
    const clips = PLAY.clips.map((o) => ({ ...o, status: "waiting", over }));
    const told: string[] = [];
    const { waiting } = playIn(with_({ clips }), (where) => told.push(where));
    expect(waiting.map((take) => "over" in take)).toEqual([
      false,
      false,
      false,
    ]);
    expect(told).toEqual(["a1", "a2", "k1"].map((id) => `over of take ${id}`));
  });

  // Why this test matters: an actor that was taken out has its recordings in
  // the bin, and its picture is deleted once no play names it. A file that
  // forgot either would lose both with the next start of the page.
  it("holds the own figures, and the actors that were taken out", () => {
    const own = { libraryId: "own:ada1", name: "Ada" };
    const scene: TheaterScene = {
      actors: [{ actorId: "king", ...own }],
      removed: [
        { actorId: "ada", ...own, place: 1 },
        { actorId: "bob", libraryId: NO_FIGURE, name: "Bob", place: 0 },
      ],
      figures: [ADA, { ...ADA, figureId: "b2", neckX: 0.1, hasMouths: true }],
      takes: [
        {
          ...{ takeId: "a1", actorId: "ada", startS: 0, lengthS: 3 },
          ...{ againId: null, status: "deleted" },
        },
      ],
    };
    const text = playText(scene, NOTHING);
    expect(playIn(JSON.parse(text), loud).scene).toEqual(scene);
    expect(text).not.toContain(NO_FIGURE);
  });

  // Why this test matters: without its figure an actor is an outline, and
  // whoever drew it wants to know. Everything else of the play is right.
  it("is taken without an own figure that is broken, which is lost", () => {
    const figures = [ADA, { ...ADA, figureId: "../x" }, ADA, 7];
    const heard: string[] = [];
    const play = playIn(with_({ version: 3, figures }), (o) => heard.push(o));
    expect(play.scene.figures).toEqual([ADA]);
    expect(play.lost).toEqual(["figure 2", "figure 3", "figure 4"]);
    expect(heard).toEqual(play.lost);
    expect(play.scene.takes).toHaveLength(3);
    const none = playIn(with_({ version: 3, figures: "x" }), () => {});
    expect(none.lost).toEqual(["figures"]);
  });

  it("may have no take at all", () => {
    const { scene } = playIn(with_({ takes: [], clips: [] }), loud);
    expect(scene).toMatchObject({ takes: [], parts: PLAY.parts });
    const { scene: bare } = playIn(
      { version: 2, playId: "x", cast: [], takes: [], clips: [] },
      loud,
    );
    expect(bare).toEqual({ actors: [], takes: [] });
    expect(again(NEW_SCENE)).toEqual(NEW_SCENE);
  });

  // Why this test matters: every stored play goes through this once. A
  // second that comes back with another last digit is another play.
  it("gives a play without rests back to the last bit", () => {
    const second = fc.double({ min: 0, max: 3000, noNaN: true });
    const length = fc.double({ min: 0.001, max: 600, noNaN: true });
    fc.assert(
      fc.property(fc.array(fc.tuple(second, length)), (times) => {
        const takes = times.map(([startS, lengthS], i) => ({
          ...{ takeId: `t${i}`, actorId: "king", startS, lengthS },
          ...{ againId: null, status: "deleted" as const },
        }));
        const scene = { ...NEW_SCENE, takes };
        expect(again(scene)).toEqual(scene);
      }),
    );
  });

  // Why this test matters: a play is stored again with each change. One that
  // moved a little each time would drift apart.
  it("does not move a clip with rests, however often it is stored", () => {
    const some = fc.double({ min: 0.1, max: 20, noNaN: true });
    fc.assert(
      fc.property(some, some, some, some, some, (a, b, c, d, e) => {
        const pauses = [{ fromS: a + b, toS: a + b + c, lengthS: d }];
        const take = {
          ...{ takeId: "t", actorId: "king", startS: e, againId: null },
          ...{ fromS: a, lengthS: b + d + e, status: "kept" as const, pauses },
        };
        let scene: TheaterScene = { ...NEW_SCENE, takes: [take] };
        for (let n = 0; n < 20; n++) scene = again(scene);
        const [last] = scene.takes;
        expect(last).toEqual({
          ...take,
          lengthS: expect.closeTo(take.lengthS, 9) as number,
        });
      }),
    );
  });

  // Why these tests matter: a clip that is only nearly right would play
  // another part of the recording, at another time.
  it.each<[string, unknown]>([
    ["no object", 7],
    ["no version", with_({ version: undefined })],
    ["no cast", with_({ cast: null })],
    ["no takes", with_({ takes: {} })],
    ["no clips", with_({ clips: undefined })],
    ["a take that is none", with_({ takes: [...PLAY.takes, 7] })],
    ["a take twice", with_({ takes: [...PLAY.takes, PLAY.takes[0]] })],
    ["an actor that is none", with_({ cast: [...PLAY.cast, { actorId: "" }] })],
    [
      "two clips of one actor at a time",
      with_({ clips: [PLAY.clips[0], { ...PLAY.clips[1]!, startS: 3 }] }),
    ],
  ])("is refused with %s", (_, value) => {
    expect(() => playIn(value, () => undefined)).toThrow();
    expect(() => playIn(value, () => undefined)).not.toThrow(OtherVersion);
  });

  // Why these tests matter: a clip that is only nearly right would play
  // another part of the recording, at another time. Nor may one of them take
  // all the others along: its recording is still there to be offered.
  const [first, second, third] = PLAY.clips;
  it.each<[string, object | number]>([
    ["is none", 7],
    ["is of no take", clip({ takeId: "zz" })],
    ["has no name", clip({ clipId: "" })],
    ["ends first", clip({ toS: 0.5 })],
    ["has no end", clip({ toS: null })],
    ["is before its take", clip({ fromS: -1 })],
    ["has no start", clip({ startS: "0" })],
    ["is in no state", clip({ status: "lost" })],
    ["has rests that are none", clip({ pauses: 3 })],
    [
      "has rests that lie over each other",
      clip({
        pauses: [
          { fromS: 2, toS: 4, lengthS: 1 },
          { fromS: 3, toS: 5, lengthS: 1 },
        ],
      }),
    ],
  ])("is taken without a clip that %s, or refused from elsewhere", (_, one) => {
    const value = with_({ clips: [one, second, third] });
    const told: string[] = [];
    const { scene } = playIn(value, (where) => told.push(where));
    expect(scene.takes.map((take) => take.takeId)).toEqual(["a2", "k1"]);
    expect(told.filter((where) => where.includes("clip 1"))).toHaveLength(1);
    expect(() => playIn(value, () => undefined, true)).toThrow();
    expect(() => playIn(value, () => undefined, true)).not.toThrow(
      OtherVersion,
    );
    if (typeof one === "number" || "lost" === (one as Fields)["status"]) return;
    // One in the bin is none that anybody would miss.
    const inBin = { ...one, status: "deleted" };
    const bin = with_({ clips: [inBin, second, third] });
    expect(playIn(bin, () => undefined, true).scene).toEqual(scene);
  });

  it("is taken without the second clip of one name", () => {
    const value = with_({ clips: [first, third, { ...second, clipId: "k1" }] });
    const { scene } = playIn(value, () => undefined);
    expect(scene.takes.map((take) => take.takeId)).toEqual(["a1", "k1"]);
    expect(() => playIn(value, () => undefined, true)).toThrow("clip 3");
  });

  // Why these tests matter: whoever takes such a file for a broken one puts
  // it aside, and whoever takes it for a whole one writes over what a later
  // page knows and this one does not.
  it.each<[string, unknown]>([
    ["of a later version", { version: 99 }],
    [
      "in which one take plays twice",
      with_({
        clips: [
          clip({ toS: 3, pauses: [] }),
          clip({ clipId: "c2", fromS: 5, startS: 20, pauses: [] }),
        ],
      }),
    ],
  ])("is one of a newer page %s", (_, value) => {
    expect(() => playIn(value, () => undefined)).toThrow(
      new OtherVersion("newer"),
    );
  });

  // Why this test matters: another tab may still have the page of before, and
  // the site may go back to it. It opens every play that it can hold, and none
  // that it would store without a figure or without a removed actor.
  it("says a version that a page without own figures reads, where it can", () => {
    const versionOf = (scene: TheaterScene): unknown =>
      (JSON.parse(playText(scene, NOTHING)) as { version: unknown }).version;
    const [king, ...actors] = NEW_SCENE.actors;
    const removed = [{ ...king!, place: 0 }];
    expect(versionOf(NEW_SCENE)).toBe(2);
    expect(versionOf({ ...NEW_SCENE, removed: [], figures: [] })).toBe(2);
    expect(versionOf({ actors, takes: [], removed })).toBe(3);
    expect(versionOf({ ...NEW_SCENE, figures: [ADA] })).toBe(3);
  });

  // Why this test matters: a page that knows figures and no back would take
  // such a play and store it without the word of the back. Then the picture
  // file is one that does not fit, and the figure an outline for good.
  it("says a higher one only where a figure is drawn from behind", () => {
    const back = { ...ADA, figureId: "b2", hasBack: true } as const;
    const scene = { ...NEW_SCENE, figures: [ADA, back] };
    const text = playText(scene, NOTHING);
    expect(JSON.parse(text)).toMatchObject({ version: 5 });
    expect(playIn(JSON.parse(text), loud).scene).toEqual(scene);
    // Without it every page that knows figures can open the play again.
    const front = playText({ ...scene, figures: [ADA] }, NOTHING);
    expect(JSON.parse(front)).toMatchObject({ version: 3 });
  });

  // Why this test matters: a page of before leaves out what it does not know,
  // and stores the play without it. What somebody typed is nowhere else.
  it("says one that no page of before reads while a text waits", () => {
    const written = (scene: TheaterScene) =>
      JSON.parse(playText(scene, NOTHING)) as { version: unknown };
    const typed = "Ada: Me.";
    for (const more of [{}, { figures: [ADA] }]) {
      const scene = { ...NEW_SCENE, ...more, typed };
      expect(written(scene).version).toBe(4);
      expect(playIn(written(scene), loud).scene).toEqual(scene);
    }
    // Once it is used or gone, any page can have the play again.
    const { scene } = playIn(written({ ...NEW_SCENE, typed }), loud);
    const { typed: _, ...used } = scene;
    expect(written(used).version).toBe(2);
  });

  // Why this test matters: a page that knows a text that waits and no back
  // takes version 4, and would store such a play without the back.
  it("says the one of the back for a play that has a text as well", () => {
    const back = { ...ADA, hasBack: true } as const;
    const scene = { ...NEW_SCENE, figures: [back], typed: "Ada: Me." };
    const text = playText(scene, NOTHING);
    expect(JSON.parse(text)).toMatchObject({ version: 5 });
    expect(playIn(JSON.parse(text), loud).scene).toEqual(scene);
  });

  // Why this test matters: a page of before would play such a take with the
  // figure carried, and store it without the word that it was led. Then nobody
  // would notice any more that its way is missing.
  it("says the highest one for a take that was led, wherever that is", () => {
    const back = { ...ADA, hasBack: true } as const;
    const take = {
      ...{ takeId: "a", actorId: "king", againId: null, startS: 1 },
      ...{ lengthS: 2, isLed: true as const },
    };
    const versionIn = (text: string): unknown =>
      (JSON.parse(text) as { version: unknown }).version;
    for (const status of ["kept", "deleted"] as const) {
      const takes = [{ ...take, status }];
      const scene = { ...NEW_SCENE, figures: [back], takes };
      expect(versionIn(playText(scene, NOTHING))).toBe(6);
      expect(again(scene)).toEqual(scene);
    }
    const text = playText(NEW_SCENE, { ...NOTHING, waiting: [take] });
    expect(versionIn(text)).toBe(6);
    expect(playIn(JSON.parse(text), loud).waiting).toEqual([take]);
    const { isLed: _, ...carried } = take;
    const takes = [{ ...carried, status: "kept" as const }];
    expect(versionIn(playText({ ...NEW_SCENE, takes }, NOTHING))).toBe(2);
    // One that says it in another way is a take all the same.
    const left: string[] = [];
    const odd = JSON.parse(text) as { takes: object[] };
    odd.takes = odd.takes.map((one) => ({ ...one, isLed: 1 }));
    const read = playIn(odd, (where) => void left.push(where));
    expect(read.waiting).toEqual([carried]);
    expect(left).toEqual(["isLed of take a"]);
  });

  // Why this test matters: a play without own figures is the same in all
  // versions. Refused, it would take its recordings along.
  it("is read with any version while it has no own figures", () => {
    for (const version of [3, 4, 5]) {
      const { scene } = playIn(with_({ version }), loud);
      expect(scene).toEqual(playIn(PLAY, loud).scene);
    }
  });

  // Why this test matters: whoever has such a scene has to hear that it is no
  // use to try again, and not to load the page anew.
  it("is one of an older page with a version of before", () => {
    const value = with_({ version: 1 });
    expect(() => playIn(value, () => undefined)).toThrow(
      new OtherVersion("older"),
    );
  });

  // Why this test matters: what only lacks something plays all the same, and
  // the log says what it is without.
  it("is taken without what is not usable, which is told", () => {
    const told: string[] = [];
    const { scene, playId, recorded, lost } = playIn(
      with_({
        playId: "../x",
        takes: [
          { ...PLAY.takes[0]!, recordedS: "long", lines: [{ lineId: 1 }] },
          { takeId: "lone", actorId: "ada", againId: null },
        ],
        clips: [PLAY.clips[0]],
        parts: [{ lines: [{ id: "l1", actorId: "ada", text: 4 }] }],
      }),
      (where) => told.push(where),
    );
    expect(playId).toBeNull();
    // What is said of that take, and what the words were, is said nowhere else.
    expect(lost).toEqual([
      "take lone without a clip",
      "line 1 of part 1 of the script",
      "line 1 of take a1",
    ]);
    expect(recorded.size).toBe(0);
    expect(scene.takes.map((take) => take.takeId)).toEqual(["a1"]);
    expect(scene.takes[0]).not.toHaveProperty("lines");
    expect(told.sort()).toEqual([
      "line 1 of part 1 of the script",
      "line 1 of take a1",
      "playId",
      "recordedS of take a1",
      "take lone without a clip",
    ]);
  });
});
