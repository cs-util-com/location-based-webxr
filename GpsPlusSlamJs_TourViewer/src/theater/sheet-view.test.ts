/**
 * Why these tests matter: these words are all that tells a person what a
 * slider does before they hear it, and an undo beside a voice must take back
 * a voice and not a pin.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  NEW_SCENE,
  theaterDocumentActions,
  type NewTake,
} from "../theater-document";
import { storedVoice } from "./actor-settings";
import { USUAL_MOVEMENT } from "./movement-settings";
import { pageActions, pageReducer, type PageRootState } from "./page-slice";
import { dockView, stripModel } from "./page-view";
import { bubbleView } from "./pin-view";
import { sheetView, wordsOf } from "./sheet-view";
import { theaterReducer, theaterStepped } from "./theater-session-slice";
import { READY_VOICES, VOICE_RANGES } from "./voice/voice-settings";

const take: NewTake = {
  ...{ takeId: "one", actorId: "king", startS: 2, lengthS: 5, againId: null },
};
const { sceneOpened, settingsSet, pinSet } = theaterDocumentActions;
const scene = { ...NEW_SCENE, takes: [{ ...take, status: "kept" as const }] };
const high = READY_VOICES[1]!;

/** The king's open sheet, after `actions`. */
function opened(...actions: Parameters<typeof theaterReducer>[1][]) {
  const all = [
    sceneOpened(scene),
    theaterStepped({ type: "enter ar" }),
    theaterStepped({ type: "place" }),
    ...actions,
    pageActions.figureSelected("king"),
    pageActions.sheetOpened(true),
  ];
  return all.reduce<PageRootState>(
    (s, action) => ({
      theater: theaterReducer(s.theater, action),
      page: pageReducer(s.page, action),
    }),
    {
      theater: theaterReducer(undefined, { type: "" }),
      page: pageReducer(undefined, { type: "" }),
    },
  );
}
const setTo = (actorId: string) =>
  settingsSet({ actorId, of: "voice", settings: storedVoice(high.settings) });

it("shows the voice of the one at hand", () => {
  const s = opened(setTo("king"));
  expect(sheetView(s)).toMatchObject({
    ...{ name: "King", readyId: high.id, voice: high.settings },
    ...{ canCompare: true, canUndo: true, canRedo: false, trouble: "" },
  });
  expect(sheetView(opened())).toMatchObject({
    ...{ readyId: "unchanged", canCompare: false, canUndo: false },
  });
});

it("shows how its movement is corrected, and whose undo that is", () => {
  expect(sheetView(opened())!.movement).toEqual(USUAL_MOVEMENT);
  const movement = { upright: false, smooth: 0.5 };
  const moved = settingsSet({
    ...{ actorId: "king", of: "movement" as const, settings: movement },
  });
  expect(sheetView(opened(moved))).toMatchObject({
    ...{ movement, canUndo: true, readyId: "unchanged" },
  });
});

it("is the only one that says and offers anything while it is open", () => {
  const s = opened(setTo("king"));
  expect(dockView(s, 3)).toEqual({ text: "", acts: [], isBad: false });
  expect(bubbleView(s, 3, false)).toBeNull();
});

it("has the strip below it, to jump to a word and to hear others", () => {
  // Why this test matters: a voice is tried at one word again and again. The
  // person finds it by its sound on the strip.
  const jester = { ...take, takeId: "two", actorId: "jester" };
  const both = {
    ...scene,
    takes: [...scene.takes, { ...jester, status: "kept" as const }],
  };
  const s = opened();
  const { document } = s.theater;
  const with2 = { ...s.theater, document: { ...document, scene: both } };
  const pin = {
    ...{ atS: 1, shift: [1, 0, 0] as const, turn: 0, size: 1 },
    ...{ nod: 0, roll: 0, lookAt: null },
  };
  const pinned = pinSet({ takeId: "one", pin, around: [0, 0, 0] });
  const model = stripModel({ ...s, theater: theaterReducer(with2, pinned) });
  expect(model).toMatchObject({ look: "desk", canOpen: false, dots: [] });
  // Whoever has no take has no sound: only those who can be heard are there.
  expect(
    model.lanes.map(({ name, isNow, isMuted }) => [name, isNow, isMuted]),
  ).toEqual([
    ["King", true, false],
    ["Jester", false, true],
  ]);
});

it("says in which way voices are changed, for every character", () => {
  expect(sheetView(opened())).toMatchObject({ way: "B" });
  const s = opened(pageActions.wayChosen("A"));
  expect(sheetView(s)).toMatchObject({ way: "A", canUndo: false });
  const jester = pageReducer(
    s.page,
    pageActions.sceneChanged({
      scene: { is: "open" },
    }),
  );
  expect(jester.voiceWay).toBe("A");
});

it("offers to undo what was changed in it, and nothing else", () => {
  const pin = {
    ...{ atS: 1, shift: [1, 0, 0] as const, turn: 0, size: 1 },
    ...{ nod: 0, roll: 0, lookAt: null },
  };
  const pinned = pinSet({ takeId: "one", pin, around: [0, 0, 0] });
  expect(sheetView(opened(setTo("king"), pinned))).toMatchObject({
    canUndo: false,
  });
  expect(sheetView(opened(setTo("jester")))).toMatchObject({ canUndo: false });
  const undone = opened(setTo("king"), theaterStepped({ type: "undo" }));
  expect(sheetView(undone)).toMatchObject({ canUndo: false, canRedo: true });
});

it("is gone with its figure, and says what went wrong meanwhile", () => {
  const s = opened();
  const page = pageReducer(s.page, pageActions.warned("Lost."));
  expect(sheetView({ ...s, page })!.trouble).toBe("Lost.");
  const left = pageReducer(s.page, pageActions.figureSelected(null));
  expect(sheetView({ ...s, page: left })).toBeNull();
  expect(left.hasSheet).toBe(false);
  // Another one's sheet takes its place.
  const other = pageReducer(s.page, pageActions.figureSelected("jester"));
  expect(other.hasSheet).toBe(true);
});

it("tells a voice that is being made from the others", () => {
  const s = opened();
  const making = (...actorIds: string[]) =>
    sheetView({
      ...s,
      page: pageReducer(s.page, pageActions.makingVoices(actorIds)),
    })!.isMaking;
  expect(making("king", "fox")).toBe(true);
  expect(making("fox")).toBe(false);
});

describe("the words of a slider", () => {
  it("name the recorded voice only where nothing is changed", () => {
    expect(wordsOf("pitch", 0)).toBe("as you speak");
    expect(wordsOf("size", 0)).toBe("your size");
    expect(wordsOf("rough", 0)).toBe("clear");
    expect(wordsOf("smooth", 0)).toBe("as you moved");
  });

  it("are there for every place, and say the direction", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("pitch" as const, "size" as const, "rough" as const),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (key, part) => {
          const { min, max } = VOICE_RANGES[key];
          const value = min + part * (max - min);
          const words = wordsOf(key, value);
          expect(words).not.toBe("");
          fc.pre(value !== 0);
          expect(words).not.toBe(wordsOf(key, 0));
        },
      ),
    );
    expect(wordsOf("pitch", -0.5)).toBe("a little deeper");
    expect(wordsOf("pitch", 12)).toBe("squeaky");
    expect(wordsOf("size", -6)).toBe("giant");
    expect(wordsOf("size", 7)).toBe("small animal");
    expect(wordsOf("rough", 1)).toBe("growling");
  });
});
