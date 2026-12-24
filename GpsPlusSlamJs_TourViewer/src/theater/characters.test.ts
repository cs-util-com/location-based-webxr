// @vitest-environment jsdom
/**
 * Why these tests matter: a scene names its characters by an id. One that
 * this page cannot draw would leave a lane nobody can record in, and two that
 * look alike could not be told apart on the stage or on the strip.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NEW_SCENE } from "../theater-document";
import { characterOf, isOffered } from "./characters";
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

it("offers everybody a new scene names, each in its own colour", () => {
  expect(everybody).toHaveLength(3);
  expect(everybody.filter(isOffered)).toEqual(everybody);
  const colours = everybody.map((id) => characterOf(id).colour);
  expect(new Set(colours).size).toBe(3);
});

it("makes two of them as tall as a person and one small", () => {
  const sizes = everybody.map((id) => characterOf(id).size.sizeM);
  expect(sizes).toEqual([1.7, 1.7, 0.3]);
  for (const id of everybody) {
    const { sizeM, headM } = characterOf(id).size;
    expect(headM).toBeLessThan(sizeM);
    expect(headM).toBeGreaterThan(sizeM * 0.7);
  }
});

it("draws nobody like another, and each mouth in its own way", () => {
  const all = everybody.flatMap((id) => picturesOf(characterOf(id).paint()));
  expect(all).toHaveLength(9);
  expect(new Set(all).size).toBe(9);
});

it("draws one it does not know as the king: its takes still play", () => {
  expect(isOffered("builtin:dragon")).toBe(false);
  expect(characterOf("builtin:dragon")).toBe(characterOf("builtin:king"));
});
