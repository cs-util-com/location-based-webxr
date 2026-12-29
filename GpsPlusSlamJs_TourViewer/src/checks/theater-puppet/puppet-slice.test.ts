/**
 * Why these tests matter: the page has one button and one line of words at a
 * time. These hold which ones, so that nobody stands before a button that
 * does nothing or a hint about something that is over.
 */
import { expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../theater/lead-settings";
import {
  pageActions as a,
  pageReducer,
  pageStart,
  roomButton,
  roomWords,
  startButton,
  startWords,
  TEXT,
  type PuppetPageState,
} from "./puppet-slice";

const after = (
  actions: readonly Parameters<typeof pageReducer>[1][],
  from: PuppetPageState = pageStart(DEFAULT_SETTINGS),
) => actions.reduce(pageReducer, from);
const inAr = after([
  a.arFound(true),
  a.arStarting(),
  a.entered(after([a.arFound(true)]), "ar"),
]);

it("offers AR once the browser said that it is there", () => {
  expect(startButton(after([])).isDisabled).toBe(true);
  const there = after([a.arFound(true)]);
  expect(startButton(there)).toMatchObject({
    ...{ label: TEXT.start, isDisabled: false },
  });
  const starting = after([a.arStarting()], there);
  expect(startButton(starting)).toMatchObject({ isBusy: true });
  const failed = after([a.failed(TEXT.arFailed)], starting);
  expect(startWords(failed)).toBe(TEXT.arFailed);
  expect(startButton(failed)).toMatchObject({ isDisabled: false });
});

it("offers the made room where there is no AR", () => {
  const none = after([a.arFound(false)]);
  expect(startButton(none).label).toBe(TEXT.desk);
  expect(startWords(none)).toBe(TEXT.noAr);
});

it("says one thing at a time", () => {
  expect(roomWords(inAr)).toBe(TEXT.noRoom);
  expect(roomWords(after([a.noticed({ hasNoDepth: true })], inAr))).toBe(
    TEXT.noDepth,
  );
  const known = after([a.noticed({ hasRoom: true })], inAr);
  expect(roomWords(known)).toBe(TEXT.how);
  const jumped = after([a.noticed({ hasJumped: true })], known);
  expect(roomWords(jumped)).toBe("");
  expect(roomWords(after([a.noticed({ isStuck: true })], jumped))).toBe(
    TEXT.stuck,
  );
});

it("replays only what there is, and leads anew after it", () => {
  expect(roomButton(inAr).isDisabled).toBe(true);
  expect(after([a.replayToggled()], inAr).isReplaying).toBe(false);
  const playing = after(
    [a.noticed({ canReplay: true }), a.replayToggled()],
    inAr,
  );
  expect(roomButton(playing).label).toBe(TEXT.lead);
  const again = after([a.replayToggled()], playing);
  expect(again).toMatchObject({ isReplaying: false, canReplay: false });
});

// The coordinates of the room are others: an old way would play in the wall.
it("ends a replay when the phone finds its place anew", () => {
  const playing = after(
    [a.noticed({ canReplay: true, hasRoom: true }), a.replayToggled()],
    inAr,
  );
  expect(after([a.placeLost()], playing)).toMatchObject({
    ...{ isReplaying: false, canReplay: false, hasRoom: false },
  });
});

it("keeps how far ahead it is within reach, and through a new start", () => {
  const set = after([a.aheadSet(0.9), a.aheadSet(7), a.aheadSet(NaN)], inAr);
  expect(set.settings.aheadM).toBe(0.9);
  const next = after([a.failed(""), a.entered(set, "ar")], set);
  expect(next.settings.aheadM).toBe(0.9);
});
