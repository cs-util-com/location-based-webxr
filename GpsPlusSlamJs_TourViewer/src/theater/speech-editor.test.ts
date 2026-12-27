/**
 * Why these tests matter: a person corrects a play by ear. What they pull has
 * to be stored once and heard at once, and never while a take is made or the
 * scene is on its way to the disk.
 */
import type { UnknownAction } from "@reduxjs/toolkit";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sceneOpened } from "../test-support/speech-play";
import { theaterDocumentReducer } from "../theater-document";
import { pageActions, pageReducer, type PageRootState } from "./page-slice";
import type { ScenePlayer } from "./scene-player";
import type { SpeechBlocks } from "./speech-lanes";
import { createSpeechEditor, type SpeechEditor } from "./speech-editor";
import {
  theaterReducer,
  theaterStepped,
  type FlowEvent,
} from "./theater-session-slice";

/** The king says two things in the first 6 s, and the jester two in the 6 s
 *  from second 5 on. */
const said = [
  { fromS: 1, toS: 2 },
  { fromS: 3, toS: 5 },
];
const JESTER = { takeId: "j", index: 0 };

let s: PageRootState;
let editor: SpeechEditor;
let blocks: SpeechBlocks;
let calls: string[];
let shown: UnknownAction | null;
const changed = vi.fn<() => void>();
const log = { add: vi.fn() };

const dispatch = (action: UnknownAction): void => {
  s = {
    theater: theaterReducer(s.theater, action),
    page: pageReducer(s.page, action),
  };
};
const step = (event: FlowEvent): boolean => {
  const before = s.theater;
  dispatch(theaterStepped(event));
  return s.theater !== before;
};
const document = () => s.theater.document;
const startOf = (takeId: string) =>
  document().scene.takes.find((take) => take.takeId === takeId)!.startS;
const isRead = (takeId: string, status: "ready" | "reading" = "ready") =>
  dispatch(pageActions.takeRead({ takeId, status }));

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  shown = null;
  blocks = { k: said, j: said };
  s = {
    theater: theaterReducer(undefined, sceneOpened()),
    page: pageReducer(undefined, { type: "" }),
  };
  step({ type: "enter ar" });
  step({ type: "place" });
  for (const takeId of ["k", "j"]) isRead(takeId);
  const player = {
    speeches: () => blocks,
    preview: (action: UnknownAction | null) => void (shown = action),
    pause: () => void calls.push("pause"),
    headS: () => 4.5,
    seek: (at: number) => void calls.push(`seek ${at.toFixed(2)}`),
    playAt: (at: number) => void calls.push(`play ${at.toFixed(2)}`),
  };
  editor = createSpeechEditor({
    ...{ state: () => s, dispatch, step, changed, log },
    player: () => player as unknown as ScenePlayer,
    begins: () => void calls.push("begins"),
  });
});

describe("a speech that is pulled", () => {
  it("is only shown until the finger lets go, then one step that is heard", () => {
    const stored = document();
    const moving = editor.grab(JESTER)!;
    // All that comes after it goes along, and the king's last word does not.
    expect(moving.map(({ takeId, index }) => takeId + index)).toEqual([
      "j0",
      "j1",
    ]);
    expect(editor.pull(-0.5, 0)).toMatchObject({ isStopped: false });
    expect(editor.pull(-1, 0)).toMatchObject({ isStopped: false, stop: null });
    expect(document()).toBe(stored);
    // What the figures are shown is what will be made.
    const seen = theaterDocumentReducer(stored, shown!);
    expect(seen.scene.takes[1]!.startS).toBeCloseTo(4, 6);
    expect(editor.play().lanes[1]!.speeches[0]!.at).toBeCloseTo(5, 6);
    editor.drop();
    expect(startOf("j")).toBeCloseTo(4, 6);
    expect(document().past).toHaveLength(1);
    expect(shown).toBeNull();
    expect(changed).toHaveBeenCalledOnce();
    // The king ends at 4.9: 2 s before that.
    expect(calls.at(-1)).toBe("play 2.90");
    expect(calls.filter((call) => call.startsWith("play"))).toHaveLength(1);
  });

  it("moves only its own character when that is asked for", () => {
    const moving = editor.grab({ takeId: "k", index: 1 }, true)!;
    expect(moving.map(({ takeId, index }) => takeId + index)).toEqual(["k1"]);
    expect(editor.pull(2, 0)).toMatchObject({ isStopped: false });
    editor.drop();
    expect(startOf("j")).toBe(5);
    const [king, jester] = editor.play().lanes;
    expect(king!.speeches[1]!.at).toBeCloseTo(5, 6);
    expect(jester!.speeches[0]!.at).toBe(6);
    // The next one takes all others along again.
    expect(editor.grab({ takeId: "k", index: 1 })).toHaveLength(3);
  });

  it("goes to the natural gap when it is near", () => {
    editor.grab(JESTER);
    // 1.2 s now: 0.8 s less is the natural one.
    expect(editor.pull(-0.75, 0.1)).toMatchObject({ isNatural: true });
    editor.drop();
    expect(startOf("j")).toBeCloseTo(4.2, 6);
  });

  it("says who stops it", () => {
    editor.grab(JESTER);
    expect(editor.pull(-9, 0)).toEqual({
      ...{ isNatural: false, isStopped: true },
      stop: { by: "king", passes: true },
    });
  });

  it("is heard again also when nothing came of it", () => {
    editor.grab(JESTER);
    editor.drop();
    expect(document().past).toHaveLength(0);
    expect(changed).not.toHaveBeenCalled();
    expect(calls.at(-1)).toMatch(/^play/);
  });

  it("stays where it was when the finger is taken away", () => {
    const stored = document();
    editor.grab(JESTER);
    editor.pull(-1, 0);
    editor.letBe();
    expect(document()).toBe(stored);
    expect(shown).toBeNull();
    expect(editor.pull(-1, 0)).toBeNull();
    editor.drop();
    expect(document()).toBe(stored);
  });

  it("lets go of the take at hand, so that an undo is offered", () => {
    step({ type: "select", takeId: "k" });
    editor.grab(JESTER);
    expect(s.theater.session.pickedId).toBeNull();
  });
});

it("crops an end, puts it back, and plays its gap", () => {
  const spot = { ...JESTER, end: "end" } as const;
  const speech = () => editor.play().lanes[1]!.speeches[0]!;
  const before = speech();
  expect(editor.grab(spot)).toEqual([]);
  editor.pull(-0.4, 0);
  editor.drop();
  expect(speech().cutB).toBeCloseTo(0.4, 6);
  expect(editor.play().lanes[1]!.speeches[1]!.at).toBeCloseTo(8, 6);
  editor.grab(spot);
  expect(editor.pull(5, 0)).toMatchObject({ isStopped: true });
  editor.drop();
  expect(speech().len).toBeCloseTo(before.len, 6);
  expect(document().past.map((one) => one.kind)).toEqual(["crop", "crop"]);
});

describe("an undo", () => {
  it("is heard at the place that it changed", () => {
    const heard = vi.fn();
    editor.onReplay(heard);
    editor.grab(JESTER);
    editor.pull(-1, 0);
    editor.drop();
    const before = editor.play();
    const undone = document().past.at(-1)!;
    step({ type: "undo" });
    editor.went(undone, before);
    expect(heard.mock.lastCall![0]).toMatchObject({ spot: JESTER });
    expect(calls.at(-1)).toBe("play 2.90");
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("of something else plays nothing", () => {
    const before = editor.play();
    const kept = { kind: "keep", actorId: "king", changes: [] } as const;
    editor.went(kept, before);
    expect(calls).toEqual([]);
  });
});

describe("tidying up", () => {
  const { takeRead } = pageActions;
  // The king pauses for 1.2 s, and the jester comes in 1.2 s after him and
  // pauses for 1.2 s, too.
  const known = () => {
    for (const takeId of ["k", "j"])
      dispatch(takeRead({ takeId, status: "ready", speeches: said }));
  };
  const starts = () =>
    editor
      .play()
      .lanes.flatMap((lane) => lane.speeches.map(({ at }) => at.toFixed(1)));

  it("is only shown and heard until it is kept, and is one step then", () => {
    known();
    const stored = document();
    const before = starts();
    editor.tidy();
    expect(document()).toBe(stored);
    expect(changed).not.toHaveBeenCalled();
    // The figures, the strip and the ear have the same play.
    expect(theaterDocumentReducer(stored, shown!).scene).not.toEqual(
      stored.scene,
    );
    const after = starts();
    expect(before).toEqual(["1.0", "3.0", "6.0", "8.0"]);
    expect(after).toEqual(["1.0", "2.2", "4.4", "5.6"]);
    // From 2 s before the first of them, or from the start.
    expect(calls.at(-1)).toBe("play 0.00");
    // Nobody pulls at what is only shown.
    expect(editor.grab(JESTER)).toBeNull();

    editor.keepTidy();
    expect(starts()).toEqual(after);
    expect(document().past.map((one) => one.kind)).toEqual(["tidy"]);
    expect(shown).toBeNull();
    expect(changed).toHaveBeenCalledOnce();
    expect(editor.grab(JESTER)).not.toBeNull();
  });

  it("leaves the very play that was there", () => {
    known();
    const stored = document();
    editor.tidy();
    editor.leaveTidy();
    expect(document()).toBe(stored);
    expect(shown).toBeNull();
    // Where the person was, and not where the shorter play had come to.
    expect(calls.slice(-2)).toEqual(["pause", "seek 4.50"]);
    editor.keepTidy();
    expect(document()).toBe(stored);
    expect(changed).not.toHaveBeenCalled();
  });

  // Why this test matters: the figures would stay in a play that nobody made,
  // and the next take be acted against it.
  it("is over when the person goes elsewhere", () => {
    known();
    editor.tidy();
    step({ type: "choose", actorId: "king", headS: 20 });
    editor.follow();
    expect(shown).toBeNull();
    step({ type: "open" });
    editor.follow();
    expect(shown).toBeNull();
  });

  it("is heard at the first changed pause when it is undone", () => {
    known();
    editor.tidy();
    editor.keepTidy();
    const before = editor.play();
    const undone = document().past.at(-1)!;
    step({ type: "undo" });
    calls = [];
    editor.went(undone, before);
    expect(calls.at(-1)).toBe("play 0.00");
  });

  it("does nothing where nothing is too long", () => {
    editor.tidy();
    expect(calls).toEqual([]);
    expect(shown).toBeNull();
  });
});

describe("nothing is changed", () => {
  // Why these tests matter: the player shows whatever it is given, in any
  // state. A take would be recorded against a play that nobody kept.
  it.each([
    ["while something is written", () => dispatch(pageActions.begun("zip"))],
    ["before every take was read", () => isRead("k", "reading")],
    ["on the way to a next take", () => step({ type: "back" })],
  ])("%s", (_name, happens) => {
    step({ type: "choose", actorId: "king", headS: 20 });
    step({ type: "open" });
    expect(editor.grab(JESTER)).not.toBeNull();
    const stored = document();
    editor.pull(-1, 0);
    happens();
    expect(editor.pull(-1.1, 0)).toBeNull();
    expect(shown).toBeNull();
    editor.drop();
    expect(document()).toBe(stored);
    expect(editor.grab(JESTER)).toBeNull();
  });

  it("nor heard, when something began while the finger stood still", () => {
    const stored = document();
    editor.grab(JESTER);
    editor.pull(-1, 0);
    dispatch(pageActions.begun("zip"));
    calls = [];
    editor.drop();
    expect(document()).toBe(stored);
    expect(shown).toBeNull();
    expect(calls).toEqual([]);
  });

  it("where there is no such speech", () => {
    expect(editor.grab({ takeId: "k", index: 7 })).toBeNull();
    editor.listen({ takeId: "k", index: 7 });
    expect(calls).toEqual([]);
  });
});

it("gives the same play until something of it changes", () => {
  // Why this test matters: it is asked for in every frame, and drawn anew
  // for another one.
  const play = editor.play();
  expect(editor.play()).toBe(play);
  blocks = { ...blocks, j: null };
  expect(editor.play()).not.toBe(play);
  expect(editor.play().lanes[1]!.speeches).toEqual([]);
});
