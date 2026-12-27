/**
 * Why these tests matter: a mute is a matter of listening. One that stays
 * after the sheet is closed silences a character for good without a word, and
 * one that gets into the scene would travel to whoever opens the file.
 */
import { describe, expect, it } from "vitest";
import { IN_AR, pageOf, takeOf } from "../test-support/page-state";
import { isMuted, mutePress } from "./mutes";
import { pageActions, pageReducer, type PageRootState } from "./page-slice";
import { theaterReducer, theaterStepped } from "./theater-session-slice";

const TAKES = [
  takeOf("k"),
  takeOf("j", { actorId: "jester" }),
  takeOf("s", { actorId: "squirrel" }),
];
const OPEN = [...IN_AR, pageActions.figureSelected("squirrel")];
const IN_SHEET = [...OPEN, pageActions.sheetOpened(true)];
const ALL = ["king", "jester", "squirrel"];
const muted = (s: PageRootState): string[] =>
  ALL.filter((actorId) => isMuted(s, actorId));
const after = (
  s: PageRootState,
  action: Parameters<typeof pageReducer>[1],
): PageRootState => ({
  theater: theaterReducer(s.theater, action),
  page: pageReducer(s.page, action),
});
/** `s` after the mute buttons of these were tapped, one after the other. */
const pressed = (s: PageRootState, ...actorIds: string[]): PageRootState =>
  actorIds.reduce((now, actorId) => after(now, mutePress(now, actorId)), s);

describe("a mute button", () => {
  it("silences one character until it is tapped again", () => {
    const s = pageOf(IN_AR, TAKES);
    expect(muted(s)).toEqual([]);
    expect(muted(pressed(s, "king", "squirrel"))).toEqual(["king", "squirrel"]);
    expect(muted(pressed(s, "king", "squirrel", "king"))).toEqual(["squirrel"]);
  });

  it("changes neither the scene nor what can be undone", () => {
    const s = pageOf(IN_AR, TAKES);
    expect(pressed(s, "king").theater).toBe(s.theater);
  });

  it("is forgotten with its scene, and not with AR", () => {
    const s = pressed(pageOf(IN_AR, TAKES), "king");
    const ended = theaterStepped({ type: "ar ended", recordedS: 0 });
    expect(muted(after(s, ended))).toEqual(["king"]);
    const other = pageActions.sceneChanged({ scene: { is: "open" } });
    expect(muted(after(s, other))).toEqual([]);
  });
});

describe("an open sheet", () => {
  it("lets only its character be heard, also one who was muted", () => {
    expect(muted(pageOf(IN_SHEET, TAKES))).toEqual(["king", "jester"]);
    const before = pressed(pageOf(OPEN, TAKES), "squirrel");
    const s = after(before, pageActions.sheetOpened(true));
    expect(muted(s)).toEqual(["king", "jester"]);
  });

  it("lets others in for as long as it is open, then all is as before", () => {
    const before = pressed(pageOf(OPEN, TAKES), "king");
    const open = after(before, pageActions.sheetOpened(true));
    const s = pressed(open, "king", "jester", "squirrel");
    expect(muted(s)).toEqual(["squirrel"]);
    expect(muted(after(s, pageActions.sheetOpened(false)))).toEqual(["king"]);
    // Nobody at hand: the sheet is gone as well.
    expect(muted(after(s, pageActions.figureSelected(null)))).toEqual(["king"]);
    // And the next sheet begins anew.
    const closed = after(s, pageActions.sheetOpened(false));
    const again = after(closed, pageActions.sheetOpened(true));
    expect(muted(again)).toEqual(["king", "jester"]);
  });

  it("that turns to another character lets that one be heard", () => {
    const s = pressed(pageOf(IN_SHEET, TAKES), "king");
    const turned = after(s, pageActions.figureSelected("jester"));
    expect(muted(turned)).toEqual(["king", "squirrel"]);
  });

  it("silences nobody once its character has no take any more", () => {
    // Why: an undo can take the last take away. The sheet is not seen then,
    // and nothing would say why everybody is silent.
    const s = pageOf(IN_SHEET, TAKES);
    const { document } = s.theater;
    const takes = document.scene.takes.filter((t) => t.takeId !== "s");
    const scene = { ...document.scene, takes };
    const theater = { ...s.theater, document: { ...document, scene } };
    const gone = { ...s, theater };
    expect(muted(gone)).toEqual([]);
    expect(muted(pressed(gone, "king"))).toEqual(["king"]);
  });
});
