/**
 * Why these tests matter: the settings come from a file. A broken one must
 * cost only itself, and a character nobody has changed is held upright.
 */
import { expect, it } from "vitest";
import {
  movementSettingsIn,
  movesAlike,
  USUAL_MOVEMENT,
} from "./movement-settings";

it.each([
  [undefined, USUAL_MOVEMENT, []],
  [{}, USUAL_MOVEMENT, []],
  [{ upright: false, smooth: 0.4 }, { upright: false, smooth: 0.4 }, []],
  [{ upright: false }, { upright: false, smooth: 0 }, []],
  [{ upright: 1, smooth: 1 }, { upright: true, smooth: 1 }, ["upright"]],
  [{ upright: false, smooth: 1.1 }, { upright: false, smooth: 0 }, ["smooth"]],
  [{ smooth: NaN }, USUAL_MOVEMENT, ["smooth"]],
  [7, USUAL_MOVEMENT, ["movement"]],
])("reads %j", (stored, settings, missing) => {
  const leftOut: string[] = [];
  expect(movementSettingsIn(stored, (what) => leftOut.push(what))).toEqual(
    settings,
  );
  expect(leftOut).toEqual(missing);
});

it("knows whether two of them move a figure alike", () => {
  expect(movesAlike(USUAL_MOVEMENT, { ...USUAL_MOVEMENT })).toBe(true);
  expect(movesAlike(USUAL_MOVEMENT, { upright: true, smooth: 0.1 })).toBe(
    false,
  );
  expect(movesAlike(USUAL_MOVEMENT, { upright: false, smooth: 0 })).toBe(false);
});
