/**
 * Why these tests matter: the person holds the phone and thinks of their
 * part. Each state has to offer what is possible, no more, and to say what is
 * not saved, not heard or not decided before it is lost.
 */
import { describe, expect, it } from "vitest";
import { NEW_SCENE, type NewTake } from "../theater-document";
import { withTake } from "../test-support/theater-bed";
import { pageActions, pageReducer, type PageRootState } from "./page-slice";
import { dockView, startView, stripModel, takingView } from "./page-view";
import {
  theaterReducer,
  theaterStepped,
  type FlowEvent,
} from "./theater-session-slice";
import { theaterDocumentActions } from "../theater-document";

const takeOf = (takeId: string, over: Partial<NewTake> = {}): NewTake => ({
  takeId,
  actorId: "king",
  startS: 0,
  lengthS: 12,
  againId: null,
  ...over,
});
type PageAction = Parameters<typeof pageReducer>[1];

/** The page after `steps`, its scene open with `kept` in it. */
function pageOf(
  steps: readonly (FlowEvent | PageAction)[],
  kept: readonly NewTake[] = [],
): PageRootState {
  const scene = kept.reduce((s, take) => withTake(s, take), NEW_SCENE);
  let theater = theaterReducer(
    undefined,
    theaterDocumentActions.sceneOpened(scene),
  );
  let page = pageReducer(
    undefined,
    pageActions.sceneChanged({ scene: { is: "open" } }),
  );
  page = pageReducer(page, pageActions.arProbed(true));
  for (const step of steps) {
    if (step.type.includes("/")) {
      page = pageReducer(page, step);
      theater = theaterReducer(theater, step);
    } else {
      theater = theaterReducer(theater, theaterStepped(step as FlowEvent));
    }
  }
  return { theater, page };
}
const IN_AR: FlowEvent[] = [{ type: "enter ar" }, { type: "place" }];
const CHOSEN: FlowEvent[] = [
  ...IN_AR,
  { type: "choose", actorId: "king", headS: 0 },
];
const RECORDED: FlowEvent[] = [
  ...CHOSEN,
  { type: "mic opened" },
  { type: "record", headS: 0 },
  { type: "countdown end", takeId: "new" },
  { type: "stop", lengthS: 12.4 },
];
const labels = (s: PageRootState): string[] =>
  dockView(s, 0).acts.map((act) => act.label);

describe("the dock", () => {
  it("offers one main thing in every state that asks for something", () => {
    const states = [
      [{ type: "enter ar" }],
      CHOSEN,
      RECORDED,
      [...RECORDED, { type: "keep" }],
      [...RECORDED, { type: "keep" }, { type: "done", takeId: "new" }],
    ] as FlowEvent[][];
    for (const steps of states) {
      const { acts } = dockView(pageOf(steps), 0);
      expect(acts.filter((act) => act.look.startsWith("main"))).toHaveLength(1);
    }
  });

  it("puts the stage only where the phone sees the floor", () => {
    const [place] = dockView(pageOf([{ type: "enter ar" }]), 0).acts;
    expect(place).toMatchObject({ id: "place", isDisabled: true });
    const seen = pageOf([{ type: "enter ar" }, pageActions.surfaceSeen(true)]);
    expect(dockView(seen, 0).acts[0]!.isDisabled).toBe(false);
  });

  it("says while the microphone opens, and offers nothing else then", () => {
    const opening = pageOf([...CHOSEN, pageActions.begun("microphone")]);
    expect(dockView(opening, 0).acts).toEqual([
      expect.objectContaining({
        label: "Opening the microphone",
        isBusy: true,
        isDisabled: true,
      }),
    ]);
  });

  it("does not offer to keep a take without a voice", () => {
    // Why this test matters: a kept take takes the place of the old one.
    expect(labels(pageOf(RECORDED))).toEqual(["Keep", "Retake"]);
    const status = { takeId: "new", status: "voiceless" } as const;
    const silent = pageOf([...RECORDED, pageActions.takeRead(status)]);
    expect(labels(silent)).toEqual(["Retake"]);
    expect(dockView(silent, 0).text).toContain("no sound");
  });

  it("lets a take be kept whose voice cannot be played here", () => {
    const status = { takeId: "new", status: "mute" } as const;
    const s = pageOf([...RECORDED, pageActions.takeRead(status)]);
    expect(labels(s)).toEqual(["Keep", "Retake"]);
    expect(dockView(s, 0).text).toContain("cannot be played");
  });

  it("says why a take was cut off, and what was found from before", () => {
    const cut = pageOf([
      ...RECORDED.slice(0, -1),
      { type: "interrupt", lengthS: 7 },
      pageActions.cutOff("The page was left."),
    ]);
    expect(dockView(cut, 0)).toMatchObject({
      text: "The page was left. The King's take is safe up to there: 0:07.",
      isBad: false,
    });
    const old = takeOf("old", { lengthS: 65 });
    const found = pageOf([
      pageActions.sceneChanged({ scene: { is: "open" }, waiting: [old] }),
      theaterDocumentActions.takeRecorded(old),
      pageActions.offered(),
      ...IN_AR,
    ]);
    expect(dockView(found, 0).text).toBe(
      "The King's take of 1:05 was never decided.",
    );
    expect(labels(found)).toEqual(["Watch it", "Discard"]);
  });

  it("calls no take safe for a reason that is not its end", () => {
    // Why this test matters: a stage that may have moved says nothing about
    // where a take ended.
    const lost = pageOf([
      ...RECORDED.slice(0, -1),
      { type: "interrupt", lengthS: 7 },
      pageActions.cutOff("The page was left."),
      pageActions.warned("The phone lost its place."),
    ]);
    expect(dockView(lost, 0)).toMatchObject({
      text: "The phone lost its place.",
      isBad: true,
    });
    expect(labels(lost)).toEqual(["Watch it", "Discard"]);
  });

  it.each([
    ["voiceless", "The microphone gave no sound, so this take cannot be kept."],
    ["missing", "The files of the King's take cannot be read."],
  ] as const)(
    "does not call a take safe that is %s, now or from before",
    (status, text) => {
      // Why this test matters: a person who reads "safe" stops worrying and
      // goes on. This take is gone, and they may still act it again.
      const read = pageActions.takeRead({ takeId: "new", status });
      const from: (FlowEvent | PageAction)[] = [
        ...RECORDED.slice(0, -1),
        { type: "interrupt", lengthS: 7 },
        read,
      ];
      const before = pageOf(from);
      expect(dockView(before, 0)).toMatchObject({ text, isBad: false });
      expect(labels(before)).toEqual(["Discard"]);
      const cut = pageOf([...from, pageActions.cutOff("The page was left.")]);
      expect(dockView(cut, 0).text).toBe(`The page was left. ${text}`);
      expect(labels(cut)).toEqual(["Discard"]);
    },
  );

  it("says that the microphone was silent before the take is kept", () => {
    // Why this test matters: a phone call in the middle of a take leaves a
    // hole in the voice that nobody notices while they act.
    const silent = "The microphone was silent for at least part of the take.";
    expect(dockView(pageOf(RECORDED), 0).text).not.toContain(silent);
    const other = pageOf([...RECORDED, pageActions.muted("other")]);
    expect(dockView(other, 0).text).not.toContain(silent);
    const muted = pageOf([...RECORDED, pageActions.muted("new")]);
    expect(dockView(muted, 0).text).toContain(silent);
    expect(labels(muted)).toEqual(["Keep", "Retake"]);
  });

  it("tells once that the browser may clear the recordings", () => {
    const kept = [
      ...RECORDED,
      { type: "keep" },
      { type: "done", takeId: "new" },
    ] as FlowEvent[];
    expect(labels(pageOf(kept))).toEqual(["Another take"]);
    const told = pageOf([...kept, pageActions.persistAnswered(false)]);
    expect(dockView(told, 0).text).toContain("may clear recordings");
    expect(labels(told)).toEqual(["Another take", "Export the scene"]);
    const after = pageOf([
      ...kept,
      pageActions.persistAnswered(false),
      pageActions.clearingTold(),
    ]);
    expect(labels(after)).toEqual(["Another take"]);
  });

  it("shows a kept take whose files are gone, and how to replace it", () => {
    const gone = takeOf("gone");
    const s = pageOf(
      [
        ...IN_AR,
        { type: "select", takeId: "gone" },
        pageActions.takeRead({ takeId: "gone", status: "missing" }),
      ],
      [gone],
    );
    expect(dockView(s, 0).text).toContain(
      "its files cannot be read on this phone",
    );
    expect(labels(s)).toEqual(["Retake"]);
    expect(stripModel(s).blocks).toEqual([
      { take: expect.objectContaining(gone), look: "picked", isMissing: true },
    ]);
  });

  it("shows why a step failed in place of its words", () => {
    const s = pageOf([...RECORDED, pageActions.ended({ reason: "Full." })]);
    expect(dockView(s, 0)).toMatchObject({ text: "Full.", isBad: true });
  });
});

describe("the strip", () => {
  it("offers the figures this page can draw where one is chosen", () => {
    const names = (s: PageRootState) => stripModel(s).lanes.map((l) => l.name);
    expect(names(pageOf(IN_AR))).toEqual(["King"]);
    expect(stripModel(pageOf(IN_AR)).look).toBe("open");
    // A take of a figure it does not know is shown all the same.
    const jester = takeOf("j", { actorId: "jester" });
    expect(names(pageOf(IN_AR, [jester]))).toEqual(["King", "Jester"]);
  });

  it("fades the takes that the new one would replace", () => {
    const old = takeOf("old", { startS: 3 });
    const looks = (s: PageRootState) =>
      stripModel(s).blocks.map((b) => [b.take.takeId, b.look]);
    const again: FlowEvent[] = [
      ...IN_AR,
      { type: "select", takeId: "old" },
      { type: "retake" },
    ];
    expect(looks(pageOf(again, [old]))).toEqual([["old", "fades"]]);
    const taking: FlowEvent[] = [
      ...again,
      { type: "mic opened" },
      { type: "record", headS: 3 },
      { type: "countdown end", takeId: "new" },
    ];
    expect(stripModel(pageOf(taking, [old]))).toMatchObject({
      look: "line",
      live: { actorId: "king", startS: 3 },
      blocks: [{ look: "fades" }],
    });
    const waits = pageOf([...taking, { type: "stop", lengthS: 5 }], [old]);
    expect(looks(waits)).toEqual([
      ["old", "fades"],
      ["new", "draft"],
    ]);
  });

  it("fades a take that the waiting one covers, though nobody chose it", () => {
    // Why this test matters: keeping takes the covered one out of the scene.
    // The person sees that before they decide.
    const old = takeOf("old", { startS: 3 });
    const over: FlowEvent[] = [
      ...IN_AR,
      { type: "choose", actorId: "king", headS: 3 },
      { type: "mic opened" },
      { type: "record", headS: 3 },
      { type: "countdown end", takeId: "new" },
      { type: "stop", lengthS: 5 },
    ];
    expect(stripModel(pageOf(over, [old])).blocks).toMatchObject([
      { take: { takeId: "old" }, look: "fades" },
      { take: { takeId: "new" }, look: "draft" },
    ]);
  });

  it("cannot be closed before somebody is chosen", () => {
    expect(stripModel(pageOf(IN_AR)).canOpen).toBe(false);
    expect(stripModel(pageOf(CHOSEN)).canOpen).toBe(true);
    // A take that waits for its decision comes first.
    expect(stripModel(pageOf(RECORDED)).canOpen).toBe(false);
  });
});

describe("the page before AR", () => {
  it("counts what is there, what waits and what cannot be read", () => {
    const s = pageOf(
      [
        pageActions.sceneChanged({
          scene: { is: "open" },
          waiting: [takeOf("a"), takeOf("b")],
          unusable: 1,
        }),
      ],
      [takeOf("kept")],
    );
    expect(startView(s).text).toBe(
      "The scene has 1 take. 2 takes wait for your decision. 1 recording cannot be read here. The saved file holds what is there.",
    );
    expect(startView(s).zipNote).toBe(
      "It holds 1 take of the scene, 2 takes you have not decided about, and 1 recording that cannot be read here, with voice and movement. Takes you dropped or replaced are not in it.",
    );
  });

  it("starts AR only with an open scene and a phone that has it", () => {
    expect(startView(pageOf([])).start.isDisabled).toBe(false);
    const without = startView(pageOf([pageActions.arProbed(false)]));
    expect(without.start.isDisabled).toBe(true);
    expect(without.text).toContain("no AR here");
    const opening = pageOf([
      pageActions.sceneChanged({ scene: { is: "opening" } }),
    ]);
    expect(startView(opening).start.isDisabled).toBe(true);
  });

  it.each([
    ["busy", { is: "busy" }, "another tab"],
    ["failed", { is: "failed", why: "No storage here." }, "No storage here."],
  ] as const)("offers another try when the scene is %s", (_, scene, words) => {
    const view = startView(pageOf([pageActions.sceneChanged({ scene })]));
    expect(view).toMatchObject({ does: "retry", isBad: true });
    expect(view.start).toMatchObject({ label: "Try again", isDisabled: false });
    expect(view.text).toContain(words);
    // The log is part of the scene.
    expect(view.zip.isDisabled).toBe(true);
  });

  it("does one thing at a time and says which", () => {
    const view = startView(pageOf([pageActions.begun("log")]));
    expect(view.log).toMatchObject({ label: "Writing the log", isBusy: true });
    expect(view.start).toMatchObject({ isBusy: false, isDisabled: true });
    expect(view.zip.isDisabled).toBe(true);
  });

  it("has nothing to save in a new scene", () => {
    expect(startView(pageOf([]))).toMatchObject({
      zip: { isDisabled: true },
      zipNote: "",
    });
    expect(startView(pageOf([], [takeOf("a")]))).toMatchObject({
      zip: { isDisabled: false },
      zipNote:
        "It holds 1 take of the scene, with voice and movement. Takes you dropped or replaced are not in it.",
    });
  });

  it("offers no file when every take was dropped", () => {
    // Why this test matters: a file without a recording in it, saved as "the
    // recordings", is found out only when the phone is empty.
    const dropped = pageOf([...RECORDED, { type: "retake" }]);
    expect(dropped.theater.document.scene.takes).toHaveLength(1);
    expect(startView(dropped)).toMatchObject({
      zip: { isDisabled: true },
      zipNote: "",
    });
  });
});

describe("while a take is made", () => {
  // Why these tests matter: the person walks and acts. They see the screen
  // for a moment, from an arm's length.
  const COUNTING = pageOf(RECORDED.slice(0, -2));
  const RUNNING = pageOf(RECORDED.slice(0, -1));

  it("counts whole seconds, and says who the person is", () => {
    for (const [leftS, big] of [
      [3, "3"],
      [2.01, "3"],
      [0.2, "1"],
      [0, "0"],
      [-0.9, "0"],
    ] as const) {
      expect(takingView(COUNTING, leftS, 0)).toEqual({
        count: {
          big,
          words: "You are the King. The King will stand where you are.",
        },
        running: null,
        thumb: "Tap to cancel",
      });
    }
  });

  it("says what is missing when the count is over and nothing begins", () => {
    expect(takingView(COUNTING, -1.1, 0).count).toEqual({
      big: "",
      words: "Move the phone a little, so that it finds its place.",
    });
  });

  it("shows how long the take runs, and its last five seconds", () => {
    const timeAt = (ranS: number) =>
      takingView(RUNNING, null, ranS).running?.time;
    expect(timeAt(12)).toBe("0:12");
    expect(timeAt(174.9)).toBe("2:54");
    expect(timeAt(175.1)).toBe("2:55, ends in 5");
    expect(timeAt(179.5)).toBe("2:59, ends in 1");
    const { running, count, thumb } = takingView(RUNNING, null, 1);
    expect(running?.name).toBe("King");
    expect(count).toBe(null);
    expect(thumb).toBe("Hold to end");
  });

  it("shows nothing of that at any other time", () => {
    for (const s of [pageOf([]), pageOf(CHOSEN), pageOf(RECORDED)]) {
      expect(takingView(s, null, 0)).toEqual({
        count: null,
        running: null,
        thumb: null,
      });
    }
  });
});

describe("what is not on the disk", () => {
  it("is said with a way to write it, also while that runs", () => {
    expect(startView(pageOf([])).trouble).toBe(null);
    const full = pageActions.troubled("No room.");
    expect(startView(pageOf([full])).trouble).toEqual({
      text: "No room.",
      again: { label: "Write it again", isBusy: false, isDisabled: false },
    });
    const writing = pageOf([full, pageActions.begun("writes")]);
    expect(startView(writing).trouble?.again).toEqual({
      label: "Writing",
      isBusy: true,
      isDisabled: true,
    });
  });
});
