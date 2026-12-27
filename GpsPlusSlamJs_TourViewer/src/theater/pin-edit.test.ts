/**
 * Why these tests matter: a person changes one thing at a time with a finger
 * on the figure. Nothing else about the pin may change with it, and an undo
 * has to show them the moment that it is about.
 */
import { describe, expect, it } from "vitest";
import {
  NEW_SCENE,
  theaterDocumentActions,
  theaterDocumentReducer,
  type ActorBase,
  type NewTake,
  type TheaterDocumentState,
  type TheaterScene,
} from "../theater-document";
import { withTake } from "../test-support/theater-bed";
import {
  lookingAt,
  momentOf,
  movedTo,
  pinAt,
  pinsOf,
  SIZE_MOST,
  sized,
  TILT_MOST,
  tilted,
  turnedBy,
} from "./pin-edit";
import type { Standing } from "./pins";

const STANDING: Standing = {
  around: [1, 0, 2],
  pin: {
    ...{ shift: [0.5, 0, 0], turn: 0.3, size: 2, nod: 0.1, roll: -0.1 },
    lookAt: "jester",
  },
  turn: 1.1,
};
const { pin: BEFORE } = STANDING;

describe("a hand on a figure", () => {
  it("changes one thing and leaves the others", () => {
    const shift = [2, 0.45, 1];
    expect(movedTo(STANDING, [3, 0.45, 3])).toEqual({ ...BEFORE, shift });
    expect(sized(STANDING, 0.75)).toEqual({ ...BEFORE, size: 1.5 });
    expect(tilted(STANDING, 0.2, 0.3)).toEqual({
      ...{ ...BEFORE, nod: 0.2, roll: 0.3 },
    });
    expect(lookingAt(STANDING, "king")).toEqual({ ...BEFORE, lookAt: "king" });
  });

  it("goes on from where a look had turned it, and ends the look", () => {
    // Why this test matters: a figure that springs back to where it looked
    // before cannot be turned a little.
    const turned = { ...BEFORE, turn: expect.closeTo(1.5, 9), lookAt: null };
    expect(turnedBy(STANDING, 0.4)).toEqual(turned);
    expect(lookingAt(STANDING, null)).toMatchObject({ turn: 1.1 });
  });

  it("goes no further than a body or a room allows", () => {
    expect(sized(STANDING, 100).size).toBe(SIZE_MOST);
    expect(sized(STANDING, 0.001).size).toBe(1 / SIZE_MOST);
    const { nod, roll } = tilted(STANDING, 3, 4);
    expect(Math.hypot(nod, roll)).toBeCloseTo(TILT_MOST, 9);
    expect(nod / roll).toBeCloseTo(3 / 4, 9);
  });
});

describe("the pins of an actor", () => {
  const takeOf = (
    takeId: string,
    startS: number,
    lengthS: number,
  ): NewTake => ({
    ...{ takeId, startS, lengthS, actorId: "king", againId: null },
  });
  const { pinSet, pinRemoved, takeDeleted } = theaterDocumentActions;
  const reduce = (
    s: TheaterDocumentState,
    action: Parameters<typeof theaterDocumentReducer>[1],
  ) => theaterDocumentReducer(s, action);
  const setAt = (takeId: string, atS: number, size = 1) =>
    pinSet({ takeId, around: [0, 0, 0], pin: { ...BEFORE, atS, size } });
  const start = theaterDocumentReducer(undefined, { type: "" });
  const two = withTake(
    withTake(NEW_SCENE, takeOf("b", 10, 4)),
    takeOf("a", 2, 3),
  );
  const opened = reduce(start, theaterDocumentActions.sceneOpened(two));
  // The third lies where `b` plays already.
  const pinned = [
    ...[setAt("b", 1), setAt("a", 2), setAt("a", 9), setAt("a", 5)],
  ].reduce<TheaterDocumentState>(reduce, opened);

  it("are counted in the order of the scene, the base among them", () => {
    const about = pinsOf(pinned.scene, "king");
    expect(about.map(({ n, takeId, sceneS }) => [n, takeId, sceneS])).toEqual([
      [1, "a", 4],
      [2, "a", 7],
      [3, "b", 11],
    ]);
    expect(pinsOf(pinned.scene, "jester")).toEqual([]);
  });

  // Why this test matters: a pin belongs to a word. When a rest before that is
  // made longer the pin has to come later in the scene with it.
  it("move in the scene with the recording they are set in", () => {
    const pauses = [{ fromS: 1, toS: 1.5, lengthS: 2.5 }];
    const takes = pinned.scene.takes.map((take) =>
      take.takeId === "a" ? { ...take, lengthS: 5, pauses } : take,
    );
    const scene = { ...pinned.scene, takes };
    expect(pinsOf(scene, "king").map(({ sceneS }) => sceneS)).toEqual([
      ...[6, 9, 11],
    ]);
    expect(pinAt(scene, "king", 9)).toMatchObject({ takeId: "a", atS: 5 });
    const step = { kind: "pin", actorId: "king", changes: [] } as const;
    const set = { takeId: "a", from: [], to: [{ ...BEFORE, atS: 2 }] };
    expect(momentOf(scene, { ...step, pinned: set })).toBe(6);
  });

  // Why this test matters: a base whose take is gone is reached at the start
  // of the first take that it moves. Where a pin holds by then it moves none.
  it("have a base without its take where that moves a take at its start", () => {
    const base: ActorBase = {
      ...{ ...BEFORE, atS: 1, takeId: "gone" },
      around: [0, 0, 0],
    };
    const later = {
      ...{ ...takeOf("on", 6, 3), continuesId: "a", leftAtS: 3 },
      ...{ pins: [{ ...BEFORE, atS: 0.5 }], status: "kept" as const },
    };
    const sceneOf = (fromS: number): TheaterScene => ({
      ...NEW_SCENE,
      actors: [{ ...NEW_SCENE.actors[0]!, base }],
      takes: [
        { ...takeOf("a", 3, 3), status: "deleted" },
        { ...later, fromS },
      ],
    });
    const taken = (fromS: number) =>
      pinsOf(sceneOf(fromS), "king").map(({ takeId }) => takeId);
    expect(taken(0)).toEqual(["gone", "on"]);
    expect(taken(1)).toEqual(["on"]);
  });

  it("are found near a moment, the nearest first", () => {
    expect(pinAt(pinned.scene, "king", 7.3)).toBeNull();
    expect(pinAt(pinned.scene, "king", 7.3, 0.5)?.n).toBe(2);
    expect(pinAt(pinned.scene, "king", 5.4, 9)?.n).toBe(1);
  });

  it("are what an undo or a redo leads to", () => {
    // Why this test matters: a change that is taken back out of sight looks
    // as if the button did nothing.
    const moment = ({ scene, past }: TheaterDocumentState) =>
      momentOf(scene, past.at(-1)!);
    expect(moment(pinned)).toBe(7);
    expect(moment(reduce(opened, setAt("b", 1)))).toBe(11);
    expect(moment(reduce(pinned, setAt("a", 5, 2)))).toBe(7);
    const without = reduce(pinned, pinRemoved({ takeId: "a", atS: 2 }));
    expect(moment(without)).toBe(4);
    const noBase = reduce(pinned, pinRemoved({ takeId: "b", atS: 1 }));
    expect(moment(noBase)).toBe(11);
    const deleted = reduce(pinned, takeDeleted({ takeId: "b" }));
    expect(moment(deleted)).toBeNull();
    const [base] = deleted.past;
    expect(momentOf(deleted.scene, base!)).toBeNull();
  });

  // Why these tests matter: a base goes on moving the other takes after the
  // one it was set in is deleted. Without a dot nobody sees why a figure
  // stands beside its place, and nobody can end that.
  describe("whose base is set in a take that is gone", () => {
    const three = withTake(two, takeOf("c", 20, 4));
    const { sceneOpened } = theaterDocumentActions;
    const based = [setAt("a", 1), takeDeleted({ takeId: "a" })].reduce(
      reduce,
      reduce(start, sceneOpened(three)),
    );
    const spots = (doc: TheaterDocumentState) =>
      pinsOf(doc.scene, "king").map(({ on, n, sceneS }) => [on, n, sceneS]);

    it("have it at the start of the first take that it moves", () => {
      expect(spots(based)).toEqual([["b", 1, 10]]);
      expect(pinAt(based.scene, "king", 10)).toMatchObject({ takeId: "a" });
      // With a pin of its own `b` is not moved by it.
      const own = reduce(based, setAt("b", 1));
      expect(spots(own)).toEqual([
        ["b", 1, 11],
        ["c", 2, 20],
      ]);
      const both = reduce(own, setAt("c", 0));
      expect(spots(both)).toEqual([
        ["b", 1, 11],
        ["c", 2, 20],
      ]);
      expect(pinAt(both.scene, "king", 20)).toMatchObject({ takeId: "c" });
    });

    it("have it where a take goes on from one that it moves", () => {
      const on = { ...takeOf("d", 12, 9), continuesId: "b" };
      const cut = withTake(
        withTake(withTake(NEW_SCENE, takeOf("a", 2, 3)), takeOf("b", 10, 2)),
        on,
      );
      const goesOn = [
        ...[setAt("a", 1), takeDeleted({ takeId: "a" })],
        ...[takeDeleted({ takeId: "b" })],
      ].reduce(reduce, reduce(start, sceneOpened(cut)));
      expect(spots(goesOn)).toEqual([["d", 1, 12]]);
    });

    it("lose it by a hand, and an undo leads back to it", () => {
      const { takeId, atS } = pinAt(based.scene, "king", 10)!;
      const without = reduce(based, pinRemoved({ takeId, atS }));
      expect(spots(without)).toEqual([]);
      expect(without.scene.actors[0]!.base).toBeUndefined();
      const undone = reduce(without, theaterDocumentActions.undone());
      expect(spots(undone)).toEqual([["b", 1, 10]]);
      expect(momentOf(undone.scene, without.past.at(-1)!)).toBe(10);
    });
  });
});
