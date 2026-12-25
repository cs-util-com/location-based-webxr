/**
 * Why these tests matter: the person holds the phone and thinks of their
 * part. Each state has to offer what is possible, no more, and to say what is
 * not saved, not heard or not decided before it is lost.
 */
import { describe, expect, it } from "vitest";
import { NEW_SCENE, type NewTake, type Pin } from "../theater-document";
import { withTake } from "../test-support/theater-bed";
import { pageActions, pageReducer, type PageRootState } from "./page-slice";
import {
  dockView,
  playedTakes,
  startView,
  stripModel,
  takingView,
} from "./page-view";
import { bubbleView, refusalOf, selectedOf, waitWords } from "./pin-view";
import {
  purgeBegun,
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
const PIN: Pin = {
  ...{ atS: 1, shift: [1, 0, 0], turn: 0, size: 1 },
  ...{ nod: 0, roll: 0, lookAt: null },
};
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

describe("a take that goes on from another", () => {
  const old = [
    takeOf("a", { lengthS: 10 }),
    takeOf("b", { startS: 20, lengthS: 5 }),
    takeOf("j", { actorId: "jester" }),
  ];
  const FROM_4: FlowEvent[] = [
    ...IN_AR,
    { type: "select", takeId: "a" },
    { type: "continue", headS: 4 },
  ];
  const TAKING_ON: FlowEvent[] = [
    ...FROM_4,
    { type: "mic opened" },
    { type: "record", headS: 4 },
    { type: "countdown end", takeId: "new" },
  ];
  const WAITS: FlowEvent[] = [...TAKING_ON, { type: "stop", lengthS: 3 }];

  it("plays with the scene it would be kept in", () => {
    // Why this test matters: the person decides by what they see. The old rest
    // would speak at the same time as the new take.
    const lengths = (s: PageRootState) =>
      playedTakes(s).map(({ takeId, lengthS }) => [takeId, lengthS]);
    expect(lengths(pageOf(WAITS, old))).toEqual([
      ["a", 4],
      ["j", 12],
      ["new", 3],
    ]);
    expect(lengths(pageOf(TAKING_ON, old))).toEqual([["j", 12]]);
    // Before that nothing is changed.
    expect(lengths(pageOf(FROM_4, old))).toEqual([
      ["a", 10],
      ["b", 5],
      ["j", 12],
    ]);
  });

  it("is offered while the play head is in the picked take or at its end", () => {
    // Why this test matters: it is the way to do only the end again. Where it
    // would begin is said before the tap; the buttons stay where they are, or
    // one would be made anew under a finger that moves the line.
    const s = pageOf([...IN_AR, { type: "select", takeId: "a" }], old);
    const [go, ...others] = dockView(s, 4).acts;
    expect(go).toMatchObject({ label: "Continue here", look: "main" });
    expect(others.map(({ label, look }) => [label, look])).toEqual([
      ["Retake", ""],
      ["Delete", ""],
    ]);
    expect(dockView(s, 4).text).toContain("goes on from 0:04");
    expect(dockView(s, 10).acts).toEqual(dockView(s, 4).acts);
    for (const headS of [0, 10.2, 21]) {
      const { text, acts } = dockView(s, headS);
      expect(acts.map(({ label }) => label)).toEqual([
        ...["Continue here", "Retake", "Delete"],
      ]);
      expect(acts[0]).toMatchObject({ isDisabled: true, look: "" });
      expect(acts[1]).toMatchObject({ isDisabled: false, look: "main" });
      expect(text).toContain("Move the line into it to go on from there.");
    }
  });

  it("says that nothing is cut yet, and is an ordinary take elsewhere", () => {
    const s = pageOf(FROM_4, old);
    expect(dockView(s, 4)).toMatchObject({
      text: "The King goes on from 0:04, while the Jester plays. The old take stays as it is until you keep the new one. Tap a figure to move it.",
      acts: [{ label: "Record the King", look: "main record" }],
    });
    expect(dockView(s, 15).text).toBe("From 0:15. Tap a figure to move it.");
    const again: FlowEvent[] = [...WAITS, { type: "retake" }];
    expect(dockView(pageOf(again, old), 4).text).toContain("goes on from 0:04");
  });

  it("says where the figure stands while it is counted down", () => {
    // Why this test matters: it goes on from its own place, not from the
    // person's, who would otherwise walk over to it or wonder why it jumps.
    const { count } = takingView(pageOf(TAKING_ON.slice(0, -1), old), 2, 0);
    expect(count?.words).toBe(
      "You are the King. The King goes on from where it stands.",
    );
  });

  it.each<[string, FlowEvent[], NewTake[], string]>([
    [
      "the rest and all later takes",
      WAITS,
      [...old, takeOf("c", { startS: 30, lengthS: 5 })],
      "It goes on from 0:04 and replaces the rest of the take before it and 2 later takes.",
    ],
    [
      "nothing, at the end of a take",
      WAITS,
      [takeOf("a", { lengthS: 4 })],
      "It goes on from 0:04.",
    ],
  ])("says before it is kept that it replaces %s", (_, steps, kept, words) => {
    // Why this test matters: Keep changes takes that nobody looks at just now.
    const { text } = dockView(pageOf(steps, kept), 4);
    expect(text).toContain(`Not kept yet. ${words} Step back`);
  });

  it("says that another try replaces the one before, and nothing later", () => {
    const kept: PageAction = theaterStepped({ type: "done", takeId: "new" });
    const steps = [
      ...[...WAITS, { type: "keep" } as const, kept],
      { type: "open" } as const,
      { type: "select", takeId: "new" } as const,
      { type: "retake" } as const,
      { type: "record", headS: 4 } as const,
      { type: "countdown end", takeId: "newer" } as const,
      { type: "stop", lengthS: 2 } as const,
    ];
    expect(dockView(pageOf(steps, old), 4).text).toContain(
      "It goes on from 0:04 and replaces the old one. Step back",
    );
  });

  it("offers the rest of a take that was cut, and says what that replaces", () => {
    // Why this test matters: the recording is still whole. Without this only
    // an undo leads back to it, and that is gone with the page.
    const read = (lengthS: number) =>
      pageActions.takeRead({ takeId: "a", status: "ready", lengthS });
    const picked = [...IN_AR, { type: "select", takeId: "a" } as const];
    const cut = [
      takeOf("a", { lengthS: 4 }),
      takeOf("n", { startS: 4, lengthS: 3 }),
    ];
    const s = pageOf([...picked, read(10)], cut);
    expect(labels(s)).toEqual([
      ...["Continue here", "Retake", "Delete", "Bring back the rest"],
    ]);
    expect(dockView(s, 0).text).toContain(
      "It was recorded up to 0:10. Its rest would replace 1 other take.",
    );
    const alone = pageOf([...picked, read(10)], cut.slice(0, 1));
    expect(dockView(alone, 0).text).toContain("recorded up to 0:10.");
    expect(dockView(alone, 0).text).not.toContain("would replace");
    // Not for a rounding, and not while the recording was not read.
    for (const steps of [picked, [...picked, read(4.04)]]) {
      expect(labels(pageOf(steps, cut))).not.toContain("Bring back the rest");
    }
  });

  it("shows on the strip what it would leave", () => {
    const blocks = (steps: FlowEvent[]) =>
      stripModel(pageOf(steps, old)).blocks.map(({ take, look }) => [
        take.takeId,
        take.lengthS,
        look,
      ]);
    const others = [
      ["a", 4, ""],
      ["b", 5, "fades"],
      ["j", 12, ""],
    ];
    expect(blocks(TAKING_ON)).toEqual(others);
    expect(blocks(WAITS)).toEqual([...others, ["new", 3, "draft"]]);
  });
});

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
      "The King's take of 1:05 waits for your decision.",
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
    expect(labels(pageOf(kept))).toEqual(["Next character"]);
    const told = pageOf([...kept, pageActions.persistAnswered(false)]);
    expect(dockView(told, 0).text).toContain("may clear recordings");
    expect(labels(told)).toEqual(["Next character", "Export the scene"]);
    const after = pageOf([
      ...kept,
      pageActions.persistAnswered(false),
      pageActions.clearingTold(),
    ]);
    expect(labels(after)).toEqual(["Next character"]);
  });

  it("leads to the next character until everybody has a take", () => {
    // Why this test matters: a scene of three is one person's work, one
    // character after the other. The one main action has to lead there.
    const rest = ["jester", "squirrel"].map((actorId) =>
      takeOf(actorId, { actorId }),
    );
    const kept = [
      ...RECORDED,
      { type: "keep" },
      { type: "done", takeId: "new" },
    ] as FlowEvent[];
    expect(labels(pageOf(kept, rest.slice(0, 1)))).toEqual(["Next character"]);
    expect(labels(pageOf(kept, rest))).toEqual(["Another take"]);
  });

  it("says who plays along, and only who is still to be heard", () => {
    const others = [
      takeOf("j", { actorId: "jester", lengthS: 5 }),
      takeOf("q", { actorId: "squirrel", startS: 4, lengthS: 6 }),
      takeOf("q2", { actorId: "squirrel", startS: 12, lengthS: 6 }),
      takeOf("k", { startS: 30 }),
    ];
    const s = pageOf(CHOSEN, others);
    const textAt = (headS: number) => dockView(s, headS).text;
    expect(textAt(0)).toBe(
      "From 0:00, while the Jester and the Squirrel play. Tap a figure to move it.",
    );
    expect(textAt(5)).toBe(
      "From 0:05, while the Squirrel plays. Tap a figure to move it.",
    );
    // His own take is replaced, not heard.
    expect(textAt(31)).toBe(
      "From 0:31. The old take stays until you keep the new one. Tap a figure to move it.",
    );
  });

  it.each([
    ["missing", "From 0:00, while the Squirrel plays."],
    ["voiceless", "From 0:00, while the Squirrel plays."],
    ["mute", "From 0:00, while the Jester and the Squirrel play."],
    ["reading", "From 0:00, while the Jester and the Squirrel play."],
  ] as const)("names a take that is %s only if it plays", (status, words) => {
    // Why this test matters: a person who waits for a jester that never
    // speaks has lost the take. One without a sound is still seen.
    const s = pageOf(
      [...CHOSEN, pageActions.takeRead({ takeId: "j", status })],
      [
        takeOf("j", { actorId: "jester" }),
        takeOf("q", { actorId: "squirrel" }),
      ],
    );
    expect(dockView(s, 0).text).toBe(`${words} Tap a figure to move it.`);
  });

  it("warns of what a take replaces before it is kept", () => {
    const old = [
      takeOf("a", { lengthS: 5 }),
      takeOf("b", { startS: 6, lengthS: 5 }),
      takeOf("j", { actorId: "jester" }),
    ];
    const textWith = (n: number) =>
      dockView(pageOf(RECORDED, old.slice(0, n)), 0).text;
    expect(textWith(0)).not.toContain("replaces");
    expect(textWith(1)).toContain("It replaces the old one.");
    // The jester's take stays.
    expect(textWith(3)).toContain("It replaces 2 old ones.");
  });

  it("says once that a small figure found no surface", () => {
    const floored = pageActions.floored("new");
    expect(dockView(pageOf([...RECORDED, floored]), 0).text).toContain(
      "No surface was seen below the King, so it stands on the floor.",
    );
    const later = [pageActions.floored("before"), ...RECORDED, floored];
    expect(dockView(pageOf(later), 0).text).not.toContain("No surface");
  });

  it("offers to take back and to do again what was changed last", () => {
    // Why this test matters: a delete is one tap on a small block. The way
    // back has to say what it brings back.
    const old = takeOf("old", { actorId: "jester" });
    const deleted: FlowEvent[] = [
      ...IN_AR,
      { type: "select", takeId: "old" },
      { type: "delete" },
    ];
    expect(labels(pageOf(deleted, [old]))).toEqual(["Undo delete Jester"]);
    const undone = [...deleted, { type: "undo" } as const];
    expect(labels(pageOf(undone, [old]))).toEqual([
      "Export the scene",
      "Redo delete Jester",
    ]);
    const kept: FlowEvent[] = [
      ...RECORDED,
      { type: "keep" },
      { type: "done", takeId: "new" },
    ];
    expect(labels(pageOf([...kept, { type: "next" }]))).toEqual([
      "Undo keep King",
    ]);
    // Meanwhile a tap would lead nowhere.
    const s = pageOf([...deleted, purgeBegun()], [old]);
    expect(dockView(s, 0).acts[0]).toMatchObject({ isDisabled: true });
  });

  /** The page after a reload: `kept`, and `binned` in the bin. */
  function reloaded(
    binned: readonly NewTake[],
    kept: readonly NewTake[] = [],
    ...steps: readonly (FlowEvent | PageAction)[]
  ): PageRootState {
    const start = pageOf([], kept);
    const scene = binned.reduce(
      (s, take) => withTake(s, take, "replaced"),
      start.theater.document.scene,
    );
    const opened = theaterDocumentActions.sceneOpened(scene);
    return pageOf([opened, ...IN_AR, ...steps]);
  }
  const BIN = "Bring back a take";

  it("offers the bin where the takes are, and not beside an undo of it", () => {
    // Why this test matters: a reload ends the undo list. A take that was
    // replaced before it could then only be deleted for good.
    const old = takeOf("old");
    const now = takeOf("now");
    expect(labels(reloaded([], [now]))).toEqual(["Export the scene"]);
    const s = reloaded([old], [now]);
    expect(labels(s)).toEqual(["Export the scene", BIN]);
    expect(labels(reloaded([old]))).toEqual(["Move the stage", BIN]);
    const select = { type: "select", takeId: "now" } as const;
    expect(labels(reloaded([old], [now], select))).toEqual([
      "Continue here",
      "Retake",
      "Delete",
    ]);
    // What was deleted just now comes back by its own undo.
    const deleted = pageOf(
      [...IN_AR, { type: "select", takeId: "now" }, { type: "delete" }],
      [now],
    );
    expect(labels(deleted)).toEqual(["Undo delete King"]);
    // Also where the strip is open and nothing is kept.
    const strip: FlowEvent[] = [
      { type: "choose", actorId: "king", headS: 0 },
      { type: "open" },
    ];
    const bare = reloaded([old], [], ...strip);
    expect(dockView(bare, 0).text).toContain("No takes.");
    expect(labels(bare)).toEqual([BIN]);
    const purging = dockView(reloaded([old], [now], purgeBegun()), 0);
    expect(purging.acts.at(-1)).toMatchObject({ label: BIN, isDisabled: true });
  });

  it("keeps the undo of the only take over a pause outside of AR", () => {
    // Why this test matters: the question who plays first reads as if nothing
    // had ever been recorded.
    const s = pageOf(
      [
        ...IN_AR,
        { type: "select", takeId: "now" },
        { type: "delete" },
        { type: "ar ended", lengthS: 0 },
        ...IN_AR,
      ],
      [takeOf("now")],
    );
    expect(dockView(s, 0).text).toContain("Who do you play first?");
    expect(labels(s)).toEqual(["Move the stage", "Undo delete King"]);
  });

  it("leads through the bin, past a take without a sound or without files", () => {
    // Why this test matters: one take that cannot be kept must not stand
    // before all the others.
    const bin = [takeOf("a"), takeOf("b")];
    const now = [takeOf("now")];
    const open = { type: "open bin" } as const;
    const s = reloaded(bin, now, open);
    expect(s.theater.document.draft?.takeId).toBe("b");
    const EARLIER = "Bring back an earlier take";
    expect(labels(s)).toEqual(["Keep", "Retake", EARLIER]);
    expect(dockView(s, 0).text).toContain("It replaces the old one.");
    const mute = pageActions.takeRead({ takeId: "b", status: "voiceless" });
    expect(labels(reloaded(bin, now, open, mute))).toEqual(["Retake", EARLIER]);
    const next = reloaded(bin, now, open, mute, { type: "undo" });
    expect(next.theater.document.draft?.takeId).toBe("a");
    // Only the one without a sound is left.
    expect(labels(next)).toEqual(["Keep", "Retake"]);
    // Names without files, as a crash while the bin is emptied leaves them.
    const gone = ["a", "b"].map((takeId) =>
      pageActions.takeRead({ takeId, status: "missing" }),
    );
    expect(labels(reloaded(bin, now, open, ...gone))).toEqual(["Retake"]);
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
    expect(labels(s)).toEqual(["Retake", "Delete"]);
    expect(stripModel(s).blocks).toEqual([
      { take: expect.objectContaining(gone), look: "picked", isMissing: true },
    ]);
  });

  it("shows why a step failed in place of its words", () => {
    const s = pageOf([...RECORDED, pageActions.ended({ reason: "Full." })]);
    expect(dockView(s, 0)).toMatchObject({ text: "Full.", isBad: true });
  });
});

describe("a figure at hand", () => {
  // Why these tests matter: the words are all that explains what a finger
  // does in the room, and a menu that stays for another moment changes
  // another pin than the one it was opened at.
  const KING = takeOf("old", { startS: 2, pins: [PIN] });
  const JESTER = takeOf("jest", { actorId: "jester", startS: 2 });
  const { figureSelected, pinAsked, noted } = pageActions;
  const pick = figureSelected("king");
  const handled = (...more: PageAction[]) =>
    pageOf([...IN_AR, pick, ...more], [KING, JESTER]);
  const words = (s: PageRootState, headS: number, isPlaying = false) =>
    dockView(s, headS, isPlaying).text;

  it("has one way out, and says what a finger does at each moment", () => {
    expect(labels(handled())).toEqual(["Done", "Voice"]);
    // One question at a time.
    expect(labels(handled(pinAsked("tilt")))).toEqual([]);
    expect(words(handled(), 1)).toBe("The King is not on yet at 0:01.");
    expect(words(handled(), 5)).toBe(
      "Drag anywhere to put the King where it belongs at 0:05.",
    );
    expect(words(handled(), 3)).toMatch(/^Drag anywhere to move this pin\./);
    expect(words(handled(), 3, true)).toBe("");
    expect(words(handled(noted("Moved it.")), 3)).toBe("Moved it.");
    const fresh = pageOf([...IN_AR, pick], [takeOf("old")]);
    expect(words(fresh, 0)).toMatch(/^Drag anywhere to move the King\./);
  });

  it("is offered what is possible there, and nothing while it plays", () => {
    const at = (s: PageRootState, headS: number) => bubbleView(s, headS, false);
    expect(at(handled(), 1)).toBe(null);
    expect(at(handled(), 5)).toEqual({ is: "free" });
    const pin = { is: "pin", looksAt: null, canLook: true, isTilted: false };
    expect(at(handled(), 3)).toEqual(pin);
    expect(bubbleView(handled(), 3, true)).toBe(null);
    expect(at(handled(pinAsked("tilt")), 3)).toEqual({ is: "tilt" });
    expect(at(handled(pinAsked("look")), 3)).toEqual({
      ...{ is: "look", name: "King" },
      others: [{ actorId: "jester", name: "Jester" }],
    });
    // Nobody is there to be looked at.
    const alone = pageOf([...IN_AR, pick], [KING]);
    expect(at(alone, 3)).toEqual({ ...pin, canLook: false });
  });

  it("is nobody in any state in which a take is made or decided about", () => {
    const steps = [...RECORDED, pick];
    for (let n = CHOSEN.length; n <= RECORDED.length; n++) {
      const s = pageOf([...steps.slice(0, n), pick], [JESTER, KING]);
      expect(selectedOf(s)).toBe(null);
    }
    expect(selectedOf(handled())).toBe("king");
    expect(selectedOf(handled(pageActions.begun("zip")))).toBe(null);
    expect(selectedOf(handled(purgeBegun()))).toBe(null);
    // Whoever has no take has no figure either.
    expect(selectedOf(handled(figureSelected("squirrel")))).toBe(null);
  });

  // Why this test matters: a touch that does nothing, and a page that does not
  // say why, look like a page that is broken.
  it.each<[string, (FlowEvent | PageAction)[], string | null, string | null]>([
    [
      "a take waits",
      RECORDED,
      "reviewing",
      "Keep the take first, then you can move the King.",
    ],
    [
      "that take cannot be kept",
      [
        ...RECORDED,
        pageActions.takeRead({ takeId: "new", status: "voiceless" }),
      ],
      "reviewing",
      "Tap Retake first, then you can move the King.",
    ],
    ["one is counted down", RECORDED.slice(0, -2), "countdown", null],
    ["one is made", RECORDED.slice(0, -1), "recording", null],
    ["a file is made", [...IN_AR, pageActions.begun("zip")], "zip", null],
    ["nothing is in the way", IN_AR, null, null],
  ])("is refused with a reason while %s", (_, steps, reason, said) => {
    const s = pageOf(steps, [KING]);
    expect(refusalOf(s)).toBe(reason);
    expect(waitWords(s, "king")).toBe(said);
  });

  it("can be moved, and the words say so before anybody is at hand", () => {
    const says = (...more: FlowEvent[]) =>
      words(pageOf([...IN_AR, ...more], [KING]), 3);
    expect(says({ type: "open" })).toMatch(/^Tap a figure or its name to move/);
    expect(says({ type: "open" }, { type: "select", takeId: "old" })).toContain(
      "Tap the King to move it.",
    );
    expect(says(...CHOSEN.slice(2))).toContain("Tap a figure to move it.");
    // Nobody is there yet.
    expect(words(pageOf(CHOSEN), 0)).not.toContain("move");
  });

  it("has its pins on the strip, numbered as the scene plays them", () => {
    const { dots } = stripModel(handled());
    const dot = { actorId: "king", takeId: "old", n: 1, sceneS: 3 };
    expect(dots).toEqual([{ ...dot, isPicked: true }]);
    // Its lane is the bright one, whoever was played last.
    const { theater, page } = handled();
    const session = { ...theater.session, actorId: "jester" };
    const { lanes } = stripModel({ theater: { ...theater, session }, page });
    const now = lanes.filter((lane) => lane.isNow);
    expect(now.map((lane) => lane.actorId)).toEqual(["king"]);
    expect(stripModel(handled(figureSelected(null))).dots).toEqual([
      { ...dot, isPicked: false },
    ]);
  });
});

describe("the strip", () => {
  it("offers the figures this page can draw where one is chosen", () => {
    const names = (s: PageRootState) => stripModel(s).lanes.map((l) => l.name);
    expect(names(pageOf(IN_AR))).toEqual(["King", "Jester", "Squirrel"]);
    expect(stripModel(pageOf(IN_AR)).look).toBe("open");
    const strange = (s: PageRootState): PageRootState => ({
      ...s,
      theater: {
        ...s.theater,
        document: {
          ...s.theater.document,
          scene: {
            ...s.theater.document.scene,
            actors: s.theater.document.scene.actors.map((actor) =>
              actor.actorId === "jester"
                ? { ...actor, libraryId: "library:dragon", name: "Dragon" }
                : actor,
            ),
          },
        },
      },
    });
    expect(names(strange(pageOf(IN_AR)))).toEqual(["King", "Squirrel"]);
    // A take of a figure it does not know is shown all the same.
    const take = takeOf("j", { actorId: "jester" });
    expect(names(strange(pageOf(IN_AR, [take])))).toEqual([
      "King",
      "Dragon",
      "Squirrel",
    ]);
  });

  it("has a thin lane for everybody who has a take, and for who is next", () => {
    const king = takeOf("k");
    const next: FlowEvent[] = [
      ...IN_AR,
      { type: "choose", actorId: "squirrel", headS: 0 },
    ];
    const { look, lanes } = stripModel(pageOf(next, [king]));
    expect(look).toBe("thin");
    expect(
      lanes.map(({ name, isUsed, isNow }) => [name, isUsed, isNow]),
    ).toEqual([
      ["King", true, false],
      ["Squirrel", false, true],
    ]);
    // Who is not shown leaves a gap: nobody changes colour.
    expect(lanes.map(({ n }) => n)).toEqual([0, 2]);
  });

  it("lets the others play while a take is made, and nobody meet themselves", () => {
    // Why this test matters: whoever acts the jester answers the king. An
    // earlier take of the jester would stand in their way and talk over them.
    const takes = [
      takeOf("k", { lengthS: 5 }),
      takeOf("j", { actorId: "jester", startS: 20 }),
    ];
    const played = (steps: readonly FlowEvent[]) =>
      playedTakes(pageOf(steps, takes)).map((take) => take.takeId);
    const jester: FlowEvent[] = [
      ...IN_AR,
      { type: "choose", actorId: "jester", headS: 0 },
    ];
    expect(played(jester)).toEqual(["k", "j"]);
    const count: FlowEvent[] = [
      ...jester,
      { type: "mic opened" },
      { type: "record", headS: 0 },
    ];
    expect(played(count)).toEqual(["k"]);
    const taking = [...count, { type: "countdown end", takeId: "n" } as const];
    expect(played(taking)).toEqual(["k"]);
    const waits = [...taking, { type: "stop", lengthS: 3 } as const];
    expect(played(waits)).toEqual(["k", "j", "n"]);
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
          unusable: ["lost"],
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

  /** A scene with a kept take and two in the bin, one take that waits, and
   *  two folders that cannot be read. */
  const FULL = [
    pageActions.sceneChanged({
      scene: { is: "open" },
      waiting: [takeOf("waits")],
      unusable: ["lost-1", "lost-2"],
    }),
  ];
  const fullOf = (...more: Parameters<typeof pageOf>[0]) => {
    const s = pageOf(
      [...FULL, ...more],
      [takeOf("a"), takeOf("b"), takeOf("c")],
    );
    const { document } = s.theater;
    const takes = document.scene.takes.map((take, i) =>
      i === 0 ? take : { ...take, status: "deleted" as const },
    );
    const scene = { ...document.scene, takes };
    return {
      ...s,
      theater: { ...s.theater, document: { ...document, scene } },
    };
  };

  it("offers to delete only what there is", () => {
    // Why this test matters: a button that has nothing to delete makes a
    // person wonder what they are about to lose.
    const labels = (s: PageRootState) =>
      startView(s).deletes.map(({ asks }) => asks);
    expect(labels(pageOf([]))).toEqual([]);
    expect(labels(pageOf([], [takeOf("a")]))).toEqual(["scene"]);
    expect(labels(fullOf())).toEqual(["bin", "lost", "scene"]);
    const closed = pageActions.sceneChanged({ scene: { is: "busy" } });
    expect(labels(pageOf([closed], [takeOf("a")]))).toEqual([]);
  });

  it.each([
    [
      "bin",
      "This deletes 2 takes that you dropped, replaced or deleted, with voice and movement. The file you can save here does not hold them. This cannot be undone.",
      false,
    ],
    [
      "lost",
      "This deletes 2 recordings that cannot be read here, with whatever voice and movement is in there. First try to close this page and open it again: it may be able to read them then. The file does not hold the takes that you dropped, replaced or deleted. This cannot be undone.",
      true,
    ],
    [
      "scene",
      "This deletes the whole scene: 1 take of the scene, 1 take you have not decided about, 2 takes that you dropped, replaced or deleted, and 2 recordings that cannot be read here, with voice and movement. The file does not hold the takes that you dropped, replaced or deleted. This cannot be undone.",
      true,
    ],
  ] as const)(
    "says what goes before it empties the %s, and offers the file first",
    (asks, words, hasZip) => {
      // Why this test matters: nothing brings a voice back. A person has to
      // know what it is about, and to be able to take it along.
      const view = startView(fullOf(pageActions.asked(asks)));
      expect(view.question?.text).toBe(words);
      expect(view.question?.yes).toMatchObject({
        label: "Delete for good",
        isDisabled: false,
      });
      const zip = view.question?.zip ?? null;
      expect(zip?.label ?? null).toBe(hasZip ? "Save the recordings" : null);
      // One thing at a time.
      expect(view.deletes).toEqual([]);
    },
  );

  it.each<[string, Partial<NewTake>[], boolean]>([
    ["had a pin", [{ pins: [PIN] }, {}], true],
    ["had none", [{}, {}], false],
    ["held to a pin of one before it", [{ pins: [PIN] }, {}, {}], true],
  ])(
    "says that a figure may stand differently without a take that %s",
    (_name, older, isSaid) => {
      // Why this test matters: a take that goes on from a deleted one is held
      // by its pins. Emptying the bin looks as if it changed nothing.
      const chain = older.map((more, i) =>
        takeOf(`t${i}`, {
          startS: 5 * i,
          ...more,
          ...(i > 0 && { continuesId: `t${i - 1}` }),
        }),
      );
      const s = pageOf([pageActions.asked("bin")], chain);
      const { document } = s.theater;
      const takes = chain.map((take, i) => ({
        ...take,
        status: i === chain.length - 1 ? ("kept" as const) : "deleted",
      }));
      const scene = { ...document.scene, takes } as typeof document.scene;
      const text = startView({
        ...s,
        theater: { ...s.theater, document: { ...document, scene } },
      }).question!.text;
      const words =
        "1 take goes on from there: its figure may stand differently afterwards.";
      expect(text.includes(words)).toBe(isSaid);
      expect(text.includes("differently")).toBe(isSaid);
    },
  );

  it("speaks of the bin in a question only when something is in it", () => {
    // Why this test matters: a sentence about takes that nobody dropped makes
    // a person look for them.
    const textOf = (s: PageRootState) => startView(s).question?.text;
    const scene = pageOf([pageActions.asked("scene")], [takeOf("a")]);
    expect(textOf(scene)).toBe(
      "This deletes the whole scene: 1 take of the scene, with voice and movement. This cannot be undone.",
    );
    const lost = pageActions.sceneChanged({
      scene: { is: "open" },
      unusable: ["lost-1"],
    });
    expect(textOf(pageOf([lost, pageActions.asked("lost")]))).toBe(
      "This deletes 1 recording that cannot be read here, with whatever voice and movement is in there. First try to close this page and open it again: it may be able to read it then. This cannot be undone.",
    );
  });

  it.each([
    ["1 take", { a: 20, b: 12 }],
    ["2 takes", { a: 20, b: 13 }],
  ])("says that what was cut off is not in the file: %s", (cut, lengths) => {
    // Why this test matters: the words behind a cut are on this phone alone.
    // Whoever saves the file and deletes the scene would never miss them
    // until it is too late.
    const pageWith = (known: Readonly<Record<string, number>>) =>
      startView(
        pageOf(
          [pageActions.lengthsRead(known), pageActions.asked("scene")],
          [takeOf("a"), takeOf("b")],
        ),
      );
    const said = `What was recorded behind the end of ${cut} is not in`;
    const view = pageWith(lengths);
    expect(view.zipNote).toContain(`${said} it either.`);
    expect(view.question?.text).toContain(`${said} the file.`);
    for (const whole of [{}, { a: 12, b: 12.04 }]) {
      const { zipNote, question } = pageWith(whole);
      expect(`${zipNote} ${question?.text}`).not.toContain("behind the end");
    }
  });

  it("keeps the question while the file is written and while it deletes", () => {
    // Why this test matters: the file is the last chance. A question that went
    // away with it would have to be looked for again.
    const { asked, begun, ended } = pageActions;
    const saved = fullOf(asked("scene"), begun("zip"), ended({ said: "Ok" }));
    expect(startView(saved).question?.yes.isDisabled).toBe(false);
    const saving = startView(fullOf(asked("scene"), begun("zip")));
    expect(saving.question?.zip).toMatchObject({ isBusy: true });
    expect(saving.question?.yes).toMatchObject({ isDisabled: true });
    const deleting = startView(fullOf(asked("scene"), begun("scene")));
    expect(deleting.question).toMatchObject({
      yes: { label: "Deleting", isBusy: true, isDisabled: true },
      no: { label: "Keep it", isDisabled: true },
    });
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
      [-1, "0"],
      [-1.9, "0"],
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

  it("says that a small figure stands in front of the phone", () => {
    const steps: FlowEvent[] = [
      ...IN_AR,
      { type: "choose", actorId: "squirrel", headS: 0 },
      { type: "mic opened" },
      { type: "record", headS: 0 },
    ];
    expect(takingView(pageOf(steps), 2, 0).count?.words).toBe(
      "You are the Squirrel. The Squirrel will stand in front of your phone.",
    );
  });

  it("says what is missing when the count is over and nothing begins", () => {
    // Why this test matters: the takes that play along may need a second to
    // be heard. The phone knows its place then, and somebody who shakes it
    // about leaves the mark.
    expect(takingView(COUNTING, -2.1, 0).count).toEqual({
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
