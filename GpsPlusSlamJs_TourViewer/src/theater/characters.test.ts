// @vitest-environment jsdom
/**
 * Why these tests matter: a scene names its characters by an id. One that
 * this page cannot draw would leave a lane nobody can record in, and two that
 * look alike could not be told apart on the stage or on the strip.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NEW_SCENE } from "../theater-document";
import { characterOf, isOffered, PERSON, sizeIn } from "./characters";
import type { FigureSheet } from "./sheet-paint";

/** What was drawn on each canvas, in words. */
const drawn = new Map<HTMLCanvasElement, string[]>();

beforeEach(() => {
  drawn.clear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      const words: string[] = [];
      drawn.set(this, words);
      return new Proxy(
        {},
        {
          get:
            (_, name) =>
            (...args: unknown[]) =>
              void words.push(`${String(name)}(${args.join()})`),
          set: (_, name, value) => {
            words.push(`${String(name)}=${value}`);
            return true;
          },
        },
      ) as never;
    },
  );
});
afterEach(() => vi.restoreAllMocks());

const everybody = NEW_SCENE.actors.map((actor) => actor.libraryId);
const picturesOf = ({ pictures }: FigureSheet): string[] =>
  Object.values(pictures).map((canvas) => drawn.get(canvas)!.join("\n"));

it("offers everybody a new scene names", () => {
  expect(everybody).toHaveLength(3);
  expect(everybody.filter((id) => isOffered(id))).toEqual(everybody);
});

it("makes two of them as tall as a person and one small", () => {
  const sizes = everybody.map((id) => sizeIn(undefined, id).sizeM);
  expect(sizes).toEqual([1.7, 1.7, 0.3]);
  for (const id of everybody) {
    const { sizeM, headM } = sizeIn(undefined, id);
    expect(headM).toBeLessThan(sizeM);
    expect(headM).toBeGreaterThan(sizeM * 0.7);
  }
});

it("draws nobody like another, and each mouth in its own way", () => {
  const all = everybody.flatMap((id) => picturesOf(characterOf(id)!.paint()));
  expect(all).toHaveLength(9);
  expect(new Set(all).size).toBe(9);
});

// Why this test matters: takes were acted by it all the same. Another
// character in its place would play a part that is not its own.
it("paints nobody in place of one it does not know", () => {
  expect(isOffered("builtin:dragon")).toBe(false);
  expect(characterOf("builtin:dragon")).toBeUndefined();
  expect(sizeIn(undefined, "builtin:dragon")).toEqual(PERSON);
});

// Why this test matters: a small figure is held in front of the phone and a
// person is acted from inside. What is asked with the wrong size is recorded
// at the wrong place.
it("knows the play's own figures, each as large as the play says", () => {
  const mouse = { figureId: "m1", heightM: 0.2, crownTop: 0.2, neck: 0.5 };
  expect(isOffered("own:m1", [mouse])).toBe(true);
  expect(isOffered("own:m2", [mouse])).toBe(false);
  expect(isOffered("own:m1")).toBe(false);
  // The picture reaches over the crown.
  expect(sizeIn([mouse], "own:m1").sizeM).toBeCloseTo(0.25, 9);
  expect(sizeIn([mouse], "own:m2")).toEqual(PERSON);
  expect(sizeIn([mouse], "builtin:squirrel").sizeM).toBe(0.3);
});
