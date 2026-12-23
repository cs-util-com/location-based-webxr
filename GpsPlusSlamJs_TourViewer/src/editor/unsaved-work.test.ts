/**
 * Why these tests matter: the page asks three questions about the work that
 * is not in the file. Is there something to save, would leaving lose
 * something, must a save wait. One text that the tour refused must be yes
 * for the second and no for the others: a save can never put it into the
 * file, so waiting for it would stop every autosave and Share for good.
 */
import { describe, expect, it } from "vitest";

import {
  holdsSave,
  leavingLoses,
  toSave,
  type OpenWork,
} from "./unsaved-work.js";

const NONE: OpenWork = {
  saving: false,
  undelivered: false,
  changes: 0,
  waiting: false,
  typing: false,
  keptText: false,
  undoOffered: false,
  gesture: false,
};

describe("the work not in the file", () => {
  it.each([
    [{}, { save: false, leave: false, hold: false }],
    [{ saving: true }, { save: true, leave: true, hold: false }],
    [{ undelivered: true }, { save: true, leave: true, hold: false }],
    [{ changes: 2 }, { save: true, leave: true, hold: false }],
    [{ waiting: true }, { save: true, leave: true, hold: false }],
    [{ typing: true }, { save: true, leave: true, hold: true }],
    [{ keptText: true }, { save: false, leave: true, hold: false }],
    [{ undoOffered: true }, { save: false, leave: false, hold: true }],
    [{ gesture: true }, { save: false, leave: false, hold: true }],
  ] as const)("answers for %j", (some, want) => {
    // Why this test matters: each line is one of the page's states, alone.
    const work = { ...NONE, ...some };
    expect({
      save: toSave(work),
      leave: leavingLoses(work),
      hold: holdsSave(work),
    }).toEqual(want);
  });
});
