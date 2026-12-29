/**
 * Why these tests matter: the person holds the phone and thinks of their
 * part. Each state has to offer what is possible, no more, and to say what is
 * not saved, not heard or not decided before it is lost.
 */
import { describe, expect, it } from "vitest";
import {
  CHOSEN,
  IN_AR,
  pageOf,
  PIN,
  RECORDED,
  takeOf,
} from "../test-support/page-state";
import { withTake } from "../test-support/theater-bed";
import { pageActions, pageReducer, type PageRootState } from "./page-slice";
import { undoWords } from "./cast-words";
import { dockView, playedTakes, stripModel, takingView } from "./page-view";
import { bubbleView, refusalOf, selectedOf, waitWords } from "./pin-view";
import {
  purgeBegun,
  theaterStepped,
  type FlowEvent,
} from "./theater-session-slice";
import { theaterDocumentActions, type NewTake } from "../theater-document";

type PageAction = Parameters<typeof pageReducer>[1];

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
  const WAITS: FlowEvent[] = [...TAKING_ON, { type: "stop", recordedS: 3 }];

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
      { type: "stop", recordedS: 2 } as const,
    ];
    expect(dockView(pageOf(steps, old), 4).text).toContain(
      "It goes on from 0:04 and replaces the old one. Step back",
    );
  });

  it("offers the rest of a take that was cut, and says what that replaces", () => {
    // Why this test matters: the recording is still whole. Without this only
    // an undo leads back to it, and that is gone with the page.
    const read = (lengthS: number) =>
      pageActions.takeRead({
        takeId: "a",
        status: "ready",
        recordedS: lengthS,
      });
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

  it("knows nothing of a take by a word that every object has", () => {
    // Why this test matters: the id of a take can come from anybody's file.
    // This one would be "recorded up to NaN:NaN".
    const takeId = "constructor";
    const picked = [...IN_AR, { type: "select", takeId } as const];
    const s = pageOf(picked, [takeOf(takeId)]);
    expect(dockView(s, 0).text).not.toContain("recorded up to");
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

  it("says that the scene is seen as it will stand, with its figures", () => {
    // Why this test matters: nobody knows that walking turns the scene, and
    // that the ring is its middle, unless it is said.
    const entering = [
      { type: "enter ar" } as const,
      pageActions.surfaceSeen(true),
    ];
    const text = (...more: PageAction[]) =>
      dockView(pageOf([...entering, ...more], [takeOf("a")]), 0).text;
    expect(text(pageActions.ghostsSeen(true))).toBe(
      "Your scene will stand like this. Walk around the ring to turn it.",
    );
    // Its files are gone: there is nobody to be seen.
    expect(text()).toBe("The ring is your stage. All takes share it.");
    expect(
      text(pageActions.ghostsSeen(false), pageActions.surfaceSeen(false)),
    ).toBe("Point the phone at the floor and move it a little.");
  });

  it("offers to move the stage under a scene, with a way back", () => {
    const takes = [takeOf("a")];
    const move = "Move the stage";
    expect(labels(pageOf(IN_AR, takes))).toEqual(["Export the scene", move]);
    const moving = [...IN_AR, { type: "move stage" } as const];
    expect(labels(pageOf(moving, takes))).toEqual([
      "Put the stage here",
      "Leave it where it was",
    ]);
    // The first time there is no place to leave it at.
    expect(labels(pageOf([{ type: "enter ar" }], takes))).toEqual([
      "Put the stage here",
    ]);
    // Not while a take is picked, a figure is at hand, or a take waits.
    const picked = [...IN_AR, { type: "select", takeId: "a" } as const];
    expect(labels(pageOf(picked, takes))).not.toContain(move);
    const atHand = [...IN_AR, pageActions.figureSelected("king")];
    expect(labels(pageOf(atHand, takes))).not.toContain(move);
    expect(labels(pageOf(RECORDED, takes))).not.toContain(move);
    const next = [...RECORDED, { type: "keep" }] as FlowEvent[];
    const kept = [...next, { type: "done", takeId: "new" }] as FlowEvent[];
    expect(labels(pageOf(kept, takes))).not.toContain(move);
    expect(labels(pageOf([...kept, { type: "next" }], takes))).toContain(move);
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
      { type: "interrupt", recordedS: 7 },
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
      { type: "interrupt", recordedS: 7 },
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
        { type: "interrupt", recordedS: 7 },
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

  it("says in one sentence that some of how a figure was led is missing", () => {
    // Why this test matters: the figure is seen all the same, and moves as it
    // never did. Nobody could tell why.
    const lost =
      "Some of how the King was led is missing: from there on it is carried along.";
    const read = (isWayShort: boolean) =>
      pageActions.takeRead({ takeId: "new", status: "ready", isWayShort });
    const textOf = (...more: Parameters<typeof pageOf>) =>
      dockView(pageOf(...more), 0).text;
    expect(textOf([...RECORDED, read(false)])).not.toContain("led");
    expect(textOf([...RECORDED, read(true)])).toContain(lost);
    expect(textOf([...RECORDED, read(true), read(false)])).not.toContain("led");
    const s = pageOf([...RECORDED, read(true)]);
    expect(labels(s)).toEqual(["Keep", "Retake"]);
    // Also of one that is in the scene.
    const select: FlowEvent = { type: "select", takeId: "new" };
    const picked = textOf([...IN_AR, select, read(true)], [takeOf("new")]);
    expect(picked).toContain(lost);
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
      "Move the stage",
      "Redo delete Jester",
    ]);
    const kept: FlowEvent[] = [
      ...RECORDED,
      { type: "keep" },
      { type: "done", takeId: "new" },
    ];
    expect(labels(pageOf([...kept, { type: "next" }]))).toEqual([
      "Move the stage",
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

  // Why this test matters: an undo changes who is in the scene without a word
  // on the way. The button has to say whom it is about, also one who is gone.
  it("says what an undo does to the characters, also when nobody is left", () => {
    const { actorRemoved, actorRenamed } = theaterDocumentActions;
    const ids = ["squirrel", "jester", "king"];
    const kept = [takeOf("a")];
    const out = ids.map((actorId) => actorRemoved({ actorId }));
    const { text, acts } = dockView(pageOf([...IN_AR, ...out], kept), 0);
    expect(text).toBe("No takes. This scene has no characters.");
    expect(acts.map((act) => act.label)).toEqual(["Undo removing the King"]);
    const none = dockView(pageOf([...out, ...IN_AR]), 0);
    expect(none.text).toBe("This scene has no characters.");
    expect(none.acts.map((act) => act.label)).toContain(
      "Undo removing the King",
    );
    const { actorAdded, figureChanged } = theaterDocumentActions;
    const figure = { figureId: "f", heightM: 1, crownTop: 0, neck: 0.3 };
    const added = actorAdded({ actorId: "bob", name: "Bob", figure });
    const change = { heightM: 2 };
    for (const [steps, label] of [
      [
        [actorRenamed({ actorId: "king", name: "Ada" })],
        "Undo the name Ada for the King",
      ],
      [[added], "Undo adding Bob"],
      [
        [added, figureChanged({ actorId: "bob", change })],
        "Undo the height of Bob",
      ],
    ] as const) {
      const s = pageOf([...IN_AR, ...steps], kept);
      expect(labels(s)).toContain(label);
      // The page on which that was done calls it the same.
      const { scene, past } = s.theater.document;
      expect(label).toBe(`Undo ${undoWords(scene, past.at(-1)!)}`);
    }
  });

  it("offers the bin where the takes are, and not beside an undo of it", () => {
    // Why this test matters: a reload ends the undo list. A take that was
    // replaced before it could then only be deleted for good.
    const old = takeOf("old");
    const now = takeOf("now");
    expect(labels(reloaded([], [now]))).toEqual([
      "Export the scene",
      "Move the stage",
    ]);
    const s = reloaded([old], [now]);
    expect(labels(s)).toEqual(["Export the scene", "Move the stage", BIN]);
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
        { type: "ar ended", recordedS: 0 },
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
      {
        take: expect.objectContaining(gone),
        look: "picked",
        isMissing: true,
        hasSound: false,
      },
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

  // Why this test matters: an own figure whose name were not offered could
  // never be played.
  it("offers a figure of the play's own, however it was named", () => {
    const figure = { figureId: "ada", heightM: 1, crownTop: 0, neck: 0.3 };
    const added = theaterDocumentActions.actorAdded({
      ...{ actorId: "a", name: "Ada", figure },
    });
    const names = stripModel(pageOf([...IN_AR, added])).lanes.map(
      (lane) => lane.name,
    );
    expect(names).toEqual(["King", "Jester", "Squirrel", "Ada"]);
  });

  it("knows whose sound can be drawn and who is muted, wherever it is", () => {
    const steps = [
      ...IN_AR,
      pageActions.takeRead({ takeId: "k", status: "ready", recordedS: 12 }),
      pageActions.takeRead({ takeId: "j", status: "mute", recordedS: 12 }),
      pageActions.muteToggled("jester"),
    ];
    const takes = [takeOf("k"), takeOf("j", { actorId: "jester" })];
    const { blocks, lanes } = stripModel(pageOf(steps, takes));
    expect(blocks.map((b) => b.hasSound)).toEqual([true, false]);
    expect(lanes.map((lane) => lane.isMuted)).toEqual([false, true, false]);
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
    const waits = [...taking, { type: "stop", recordedS: 3 } as const];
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
    const waits = pageOf([...taking, { type: "stop", recordedS: 5 }], [old]);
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
      { type: "stop", recordedS: 5 },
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

  // Why this test matters: a take that is not read yet has no speeches. It
  // would be moved as a whole, and nobody could tell why.
  it("lets speeches be changed once every take was read, and nobody is busy", () => {
    const { takeRead, begun } = pageActions;
    const old = [takeOf("a"), takeOf("j", { actorId: "jester" })];
    const page = (s: PageRootState, ...actions: PageAction[]) => ({
      ...s,
      page: actions.reduce(pageReducer, s.page),
    });
    const isRead = (takeId: string, status: "ready" | "missing" | "reading") =>
      takeRead({ takeId, status });
    const canEdit = (s: PageRootState): boolean => stripModel(s).canEdit;
    const some = page(pageOf(IN_AR, old), isRead("a", "ready"));
    expect(canEdit(some)).toBe(false);
    expect(canEdit(page(some, isRead("j", "reading")))).toBe(false);
    // One whose files are gone is known, too.
    const all = page(some, isRead("j", "missing"));
    expect(canEdit(all)).toBe(true);
    expect(canEdit(page(all, begun("zip")))).toBe(false);
    const ready = pageOf(CHOSEN, old);
    expect(canEdit({ ...ready, page: all.page })).toBe(false);
    const waits = page(pageOf(RECORDED), isRead("new", "ready"));
    expect(canEdit(waits)).toBe(true);
    // Why this matters: those behind the one being asked about do not move
    // with the play, and would be offered in the wrong place.
    const more = { ...waits.page, waiting: [waits.theater.document.draft!] };
    expect(canEdit({ ...waits, page: more })).toBe(false);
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

  it("calls a person by the name, without an article", () => {
    // Why this test matters: "You are the Ada" is read by whoever acts in a
    // play with figures of its own, in the three seconds before the take.
    const add = theaterDocumentActions.actorAdded({
      ...{ actorId: "ada", name: "Ada", libraryId: "builtin:king" },
    });
    const steps = [
      ...IN_AR,
      add,
      { type: "choose", actorId: "ada", headS: 0 } as const,
    ];
    const take = [takeOf("k")];
    expect(dockView(pageOf(steps, take), 0)).toMatchObject({
      text: expect.stringContaining("while the King plays"),
      acts: [{ label: "Record Ada" }],
    });
    const counting = [
      ...steps,
      { type: "mic opened" } as const,
      { type: "record", headS: 0 } as const,
    ];
    expect(takingView(pageOf(counting), 2, 0).count?.words).toBe(
      "You are Ada. Ada will stand where you are.",
    );
  });

  it("says that a small figure stands in front of the phone", () => {
    const steps: FlowEvent[] = [
      ...IN_AR,
      { type: "choose", actorId: "squirrel", headS: 0 },
      { type: "mic opened" },
      { type: "record", headS: 0 },
    ];
    expect(takingView(pageOf(steps), 2, 0).count?.words).toBe(
      "You are the Squirrel. The Squirrel will stand in front of your phone. Lead it with your phone: press down to duck, swing up to jump.",
    );
  });

  it("sends the person to where a led figure stood when it goes on", () => {
    // Why this test matters: its way is joined to the one of its last take.
    // Begun elsewhere, all of it plays beside where it was led.
    const steps: FlowEvent[] = [
      ...IN_AR,
      { type: "select", takeId: "q" },
      { type: "continue", headS: 4 },
      { type: "mic opened" },
      { type: "record", headS: 4 },
    ];
    const s = pageOf(steps, [takeOf("q", { actorId: "squirrel" })]);
    expect(takingView(s, 2, 0).count?.words).toBe(
      "You are the Squirrel. The Squirrel goes on from where it stood, so begin there. Lead it with your phone: press down to duck, swing up to jump.",
    );
  });

  it("says nothing of leading where nobody is led", () => {
    // Why this test matters: a person who presses down a figure that is
    // carried stiffly waits for a duck that never comes.
    const steps: FlowEvent[] = [
      ...IN_AR,
      { type: "choose", actorId: "squirrel", headS: 0 },
      { type: "mic opened" },
      { type: "record", headS: 0 },
    ];
    const s = pageOf(steps);
    const carried = { ...s, page: { ...s.page, isLeading: false } };
    expect(takingView(carried, 2, 0).count?.words).not.toMatch(/Lead it/);
  });

  // Why this test matters: where somebody has to stand goes by how large the
  // figure is, which only the play knows of its own ones.
  it.each([
    [0.25, "in front of your phone"],
    [1.9, "where you are"],
  ])("says where an own figure of %d m will stand", (heightM, where) => {
    const figure = { figureId: "ada", heightM, crownTop: 0, neck: 0.3 };
    const steps = [
      theaterDocumentActions.actorAdded({
        ...{ actorId: "a", name: "Ada", figure },
      }),
      ...IN_AR,
      { type: "choose", actorId: "a", headS: 0 } as const,
      { type: "mic opened" } as const,
      { type: "record", headS: 0 } as const,
    ];
    expect(takingView(pageOf(steps), 2, 0).count?.words).toContain(
      `will stand ${where}.`,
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

describe("tidying up the pauses", () => {
  const { takeRead, tidyShown, begun } = pageActions;
  const said = [
    { fromS: 1, toS: 2 },
    { fromS: 4, toS: 6 },
  ];
  const old = [takeOf("a", { lengthS: 8 })];
  const isRead = takeRead({ takeId: "a", status: "ready", speeches: said });
  const main = (s: PageRootState) =>
    dockView(s, 0)
      .acts.filter(({ look }) => look.startsWith("main"))
      .map((act) => act.label);

  // Why this test matters: a button that would change nothing is a riddle, and
  // one that is there while a take is made or written would change what is on
  // its way.
  it("is offered with how many there are, and only where it can be done", () => {
    const open = pageOf([...IN_AR, isRead], old);
    expect(labels(open)).toContain("Tidy up 1 pause");
    expect(main(open)).toEqual(["Export the scene"]);
    const again: FlowEvent[] = [
      { type: "choose", actorId: "king", headS: 9 },
      { type: "open" },
    ];
    expect(labels(pageOf([...IN_AR, isRead, ...again], old))).toContain(
      "Tidy up 1 pause",
    );
    const short = takeRead({
      ...{ takeId: "a", status: "ready" as const },
      speeches: said.slice(0, 1),
    });
    for (const steps of [
      [...IN_AR, short],
      // Nobody knows yet what is said in it.
      [...IN_AR],
      [...IN_AR, isRead, begun("zip")],
      [...IN_AR, isRead, { type: "select", takeId: "a" } as const],
      [...CHOSEN, isRead],
      [...IN_AR, isRead, pageActions.figureSelected("king")],
    ]) {
      expect(labels(pageOf(steps, old)).join()).not.toContain("Tidy up");
    }
  });

  it("asks what to do with what is shown, and lets nothing else be touched", () => {
    const s = pageOf([...IN_AR, isRead, tidyShown(true)], old);
    const { text } = dockView(s, 0);
    expect(text).toBe(
      "1 pause gets shorter, 1.8\u00a0s in all. Nothing is changed yet.",
    );
    expect(labels(s)).toEqual(["Keep", "Leave it as it was"]);
    expect(main(s)).toEqual(["Keep"]);
    const strip = stripModel(s);
    expect(strip).toMatchObject({ look: "desk", canEdit: false });
    expect(strip.tidied).toHaveLength(1);
    expect(strip.canOpen).toBe(false);
    // A figure that is taken now would be put into a play that is not there.
    expect(refusalOf(s)).not.toBeNull();
    const taken = pageReducer(s.page, pageActions.figureSelected("king"));
    expect(selectedOf({ ...s, page: taken })).toBeNull();
  });

  it("is over with the next step, and says what an undo takes back", () => {
    const s = pageOf(
      [...IN_AR, isRead, tidyShown(true), { type: "select", takeId: "a" }],
      old,
    );
    expect(s.page.isTidying).toBe(false);
    // Else "Keep" would be back under a finger when the disk is done.
    const writes = pageOf([...IN_AR, isRead, tidyShown(true), begun("writes")]);
    expect(writes.page.isTidying).toBe(false);
    const blocks = { a: said };
    const { pausesTidied } = theaterDocumentActions;
    const kept = pageOf([...IN_AR, isRead, pausesTidied({ blocks })], old);
    expect(labels(kept)).toContain("Undo tidying up");
    expect(labels(kept).join()).not.toContain("Tidy up");
  });
});
