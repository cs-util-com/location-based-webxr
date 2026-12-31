/**
 * Why these tests matter: the sliders cut in memory, and one moment decides
 * what becomes the character. Settings that do not cut the picture, a full
 * disk or a figure that was changed for another must not end in a character
 * that nobody has seen, in none, or in two.
 */
import { combineReducers, configureStore } from "@reduxjs/toolkit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CutClient } from "../../characters/cut-client";
import {
  CUT_CHOICE_DEFAULTS,
  type CutChoice,
} from "../../characters/cut-settings";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import { madeSkeleton } from "../../test-support/made-skeleton";
import { createFigureAsking } from "./figure-asking";
import type { FoundFigure } from "./figure-source";
import { createMendingDesk } from "./mending-desk";
import { mendingActions, mendingReducer } from "./mending-slice";
import type { PictureFigures } from "./picture-figures";
import { pageActions, pageReducer } from "./skeleton-slice";

const analysis = (name: string) =>
  ({
    ...{ name, specks: 0, check: { jitter: false, bodyDiff: 0 } },
    first: { x0: 0, x1: name.length, y0: 0, y1: 9 },
  }) as unknown as SheetAnalysis;
const REPLACES = {
  ...{ key: "saved:old", isStillThere: false },
  rest: { crown: 0, feet: 1, middle: 0 },
};
const FILE = new File(["a sheet"], "guard.png");
const soft = (edgeSoft: number): CutChoice => ({
  ...CUT_CHOICE_DEFAULTS,
  edgeSoft,
});
const found = (id: string, more: Partial<FoundFigure> = {}) =>
  ({
    ...{ key: `saved:${id}`, name: "Rita", libraryId: id, news: "done" },
    ...more,
  }) as FoundFigure;

function deskWith(source = { file: FILE, cut: analysis("first") }) {
  const store = configureStore({
    reducer: combineReducers({ page: pageReducer, mending: mendingReducer }),
    middleware: (all) => all({ serializableCheck: false }),
  });
  const state = () => store.getState().page;
  const guess = madeSkeleton();
  const show = (figure: FoundFigure): void => {
    const { key, name, libraryId } = figure;
    const shape = { aspect: 0.5, drawings: [], own: [] };
    const rest = { crown: 0, feet: 1, middle: 0 };
    store.dispatch(
      pageActions.figureShown({
        figure: { ...shape, rest, key, name, libraryId: libraryId! },
        ...{ guess, kept: null },
      }),
    );
    if (figure.replaces === undefined) desk.opened(figure);
  };
  const cut = vi.fn<CutClient["cut"]>((_picture, { edgeSoft }) =>
    Promise.resolve(analysis(`soft ${edgeSoft}`)),
  );
  const close = vi.fn();
  const recut = vi.fn<PictureFigures["recut"]>(() =>
    Promise.resolve(found("new", { replaces: REPLACES })),
  );
  const leaveOut = vi.fn<PictureFigures["leaveOut"]>();
  const [redraw, taken] = [vi.fn(), vi.fn()];
  const said: string[] = [];
  const asking = createFigureAsking<FoundFigure>({
    asked: () => {
      store.dispatch(pageActions.figureAsked());
      return Promise.resolve();
    },
    ...{ tell: () => {}, show },
    failed: (words) => store.dispatch(pageActions.figureFailed(words)),
  });
  const desk = createMendingDesk({
    ...{ state, dispatch: store.dispatch, asking },
    mending: () => store.getState().mending,
    pictures: { recut, leaveOut },
    ...{ storage: null, ownSkeleton: () => null },
    spawnCutter: () => ({ cut, close }),
    ...{ redraw, taken, onRecord: vi.fn() },
    nameOf: () => "Gerd",
    say: (words) => void said.push(words),
  });
  show(found("old", { source }));
  return {
    ...{ state, desk, cut, close, recut, leaveOut, redraw, said, asking, show },
    ...{ taken, mending: () => store.getState().mending },
    picture: () => store.getState().mending.picture!,
    move(choice: CutChoice): void {
      const { id } = desk.cuts()!;
      store.dispatch(mendingActions.cutMoved({ id, cut: choice }));
      desk.cuts()!.change(choice);
    },
    talk(talk: "drawn" | "steady"): void {
      const { id } = desk.cuts()!;
      store.dispatch(mendingActions.talkChosen({ id, talk }));
    },
  };
}
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const quiet = () => vi.advanceTimersByTimeAsync(1000);

describe("sliders that are moved", () => {
  it("cut once they rest, and save nothing", async () => {
    const { move, cut, recut, picture, desk } = deskWith();
    for (const edge of [40, 50, 60]) {
      move(soft(edge));
      await vi.advanceTimersByTimeAsync(150);
    }
    // 300 ms after the first one, and a finger is still at it.
    expect(cut).not.toHaveBeenCalled();
    await quiet();
    expect(cut).toHaveBeenCalledTimes(1);
    // The worker gets the picture once.
    expect(cut.mock.calls[0]![0]).toBe(FILE);
    move(soft(70));
    await quiet();
    expect(cut.mock.calls[1]![0]).toBeNull();
    expect(picture()).toMatchObject({ good: soft(70), version: 2 });
    expect(desk.good()!.cut).toEqual(analysis("soft 70"));
    expect(recut).not.toHaveBeenCalled();
  });

  it("that do not cut the picture leave the last good cut, which is saved", async () => {
    const { move, cut, recut, picture, desk } = deskWith();
    move(soft(60));
    await quiet();
    cut.mockRejectedValueOnce(new Error("Nobody is in it."));
    move(soft(120));
    await quiet();
    expect(picture().line).toMatchObject({ is: "bad" });
    expect(desk.good()!.choice).toEqual(soft(60));
    desk.finish();
    await quiet();
    expect(recut.mock.calls.map(([{ cut: one }]) => one)).toEqual([
      analysis("soft 60"),
    ]);
    // The sliders show what there is.
    expect(picture().cut).toEqual(soft(60));
  });
});

describe("a sheet that is closed", () => {
  it("saves the last move, also one that is not cut yet, once", async () => {
    const { move, recut, desk, state } = deskWith();
    move(soft(60));
    desk.finish();
    expect(desk.isSaving("old")).toBe(true);
    // The other sheet closes as well.
    desk.finish();
    await quiet();
    expect(recut).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ...{ libraryId: "old", cut: analysis("soft 60"), talk: "steady" },
        before: analysis("first").first,
      }),
    );
    expect(state().figure!.libraryId).toBe("new");
    desk.finish();
    await quiet();
    expect(recut).toHaveBeenCalledTimes(1);
    expect(desk.isSaving("old")).toBe(false);
    // The next one begins where this one had the drawing.
    move(soft(7));
    await quiet();
    desk.finish();
    await quiet();
    expect(recut.mock.calls[1]![0].before).toEqual(analysis("soft 60").first);
  });

  it("saves nothing when nothing is other than before", async () => {
    const { move, recut, desk, cut, state } = deskWith();
    desk.finish();
    move(soft(60));
    move(CUT_CHOICE_DEFAULTS);
    desk.finish();
    cut.mockRejectedValueOnce(new Error("Nobody is in it."));
    move(soft(120));
    desk.finish();
    await quiet();
    expect(recut).not.toHaveBeenCalled();
    expect(state()).toMatchObject({ isBusy: false, unsaved: null });
  });

  it("saves another way of talking without a new cut", async () => {
    const { talk, recut, desk, cut } = deskWith();
    talk("drawn");
    desk.finish();
    await quiet();
    expect(cut).not.toHaveBeenCalled();
    expect(recut.mock.calls[0]![0]).toMatchObject({
      ...{ talk: "drawn", cut: analysis("first") },
    });
  });

  // Why: a full disk is no reason to move the sliders once more.
  it("says why a cut is not saved, and saves it at the next try", async () => {
    const { move, recut, desk, state } = deskWith();
    recut.mockRejectedValueOnce(new Error("no room"));
    move(soft(60));
    desk.finish();
    await quiet();
    expect(state().figure!.libraryId).toBe("old");
    expect(state()).toMatchObject({
      isBusy: false,
      unsaved: { reason: "no room", isCut: true },
    });
    desk.finish();
    await quiet();
    expect(recut).toHaveBeenCalledTimes(2);
    expect(state()).toMatchObject({
      ...{ figure: { libraryId: "new" }, unsaved: null },
    });
  });

  // Why: a message with a button that does nothing is one that nobody gets rid
  // of. The settings of before are the character that is on the device.
  it.each(["the settings of before", "one that cuts nothing after them"])(
    "that failed is no trouble any more after %s",
    async (way) => {
      const { move, recut, desk, cut, state } = deskWith();
      recut.mockRejectedValueOnce(new Error("no room"));
      move(soft(60));
      desk.finish();
      await quiet();
      expect(state().unsaved).not.toBeNull();
      move(CUT_CHOICE_DEFAULTS);
      if (way !== "the settings of before") {
        await quiet();
        cut.mockRejectedValueOnce(new Error("Nobody is in it."));
        move(soft(120));
      }
      desk.finish();
      await quiet();
      expect(recut).toHaveBeenCalledTimes(1);
      expect(state()).toMatchObject({ isBusy: false, unsaved: null });
    },
  );

  it("is saved also when another figure is asked for right after it", async () => {
    const all = deskWith();
    const { move, cut, recut, desk, said, asking, state, close } = all;
    let isCut!: (done: SheetAnalysis) => void;
    cut.mockReturnValueOnce(new Promise((done) => (isCut = done)));
    move(soft(60));
    desk.finish();
    void asking.ask({ load: () => Promise.resolve(found("king")) });
    await quiet();
    expect(state().figure!.libraryId).toBe("king");
    // The first picture is still being cut.
    expect(close).not.toHaveBeenCalled();
    expect(all.mending().saving).toEqual({ libraryId: "old", name: "Gerd" });
    isCut(analysis("late"));
    await quiet();
    expect(recut).toHaveBeenCalledTimes(1);
    expect(said).toEqual(["done"]);
    expect(state().figure!.libraryId).toBe("king");
    // Only then nobody cuts the first picture any more.
    expect(close).toHaveBeenCalledTimes(1);
    expect(desk.cuts()).toBeNull();
    expect(all.mending().saving).toBeNull();
  });

  // Why: the character that was cut anew is removed. When nothing came of the
  // other figure it is still on the canvas, and points are put right on it.
  it("is handed to the page also when nothing came of the other figure", async () => {
    const { move, desk, asking, state, taken } = deskWith();
    move(soft(60));
    desk.finish();
    void asking.ask({ load: () => Promise.reject(new Error("broken")) });
    await quiet();
    expect(state().figure!.libraryId).toBe("old");
    expect(taken).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        ...{ libraryId: "new" },
        replaces: REPLACES,
      }),
    );
  });
});

// Why: a note about a full disk goes away. As long as the character is on the
// canvas the cut is still at hand, and only the page can offer another try.
describe("a new cut that fails behind another figure", () => {
  const failing = () => {
    const all = deskWith();
    all.recut.mockRejectedValueOnce(new Error("no room"));
    all.move(soft(60));
    all.desk.finish();
    return all;
  };

  it("can be saved again when nothing came of the other one", async () => {
    const { desk, asking, state, said, recut } = failing();
    void asking.ask({ load: () => Promise.reject(new Error("broken")) });
    await quiet();
    expect(state()).toMatchObject({
      ...{ figure: { libraryId: "old" }, isBusy: false, trouble: "broken" },
      unsaved: { reason: "no room", isCut: true },
    });
    expect(said).toEqual(["The new cut of Gerd was not saved: no room"]);
    desk.finish();
    await quiet();
    expect(recut).toHaveBeenCalledTimes(2);
    expect(state().figure!.libraryId).toBe("new");
  });

  it("leaves the other one on its way, which then is no unsaved one", async () => {
    const { asking, state } = failing();
    let come!: (figure: FoundFigure) => void;
    void asking.ask({ load: () => new Promise((done) => (come = done)) });
    await quiet();
    expect(state()).toMatchObject({
      ...{ isBusy: true, unsaved: { isCut: true } },
    });
    come(found("king"));
    await quiet();
    expect(state()).toMatchObject({
      ...{ figure: { libraryId: "king" }, isBusy: false, unsaved: null },
    });
  });

  it("is only told when the other one is on the canvas", async () => {
    const all = deskWith();
    let fail!: (why: Error) => void;
    all.recut.mockReturnValueOnce(new Promise((_, no) => (fail = no)));
    all.move(soft(60));
    all.desk.finish();
    void all.asking.ask({ load: () => Promise.resolve(found("king")) });
    await quiet();
    fail(new Error("no room"));
    await quiet();
    expect(all.said).toEqual(["The new cut of Gerd was not saved: no room"]);
    expect(all.state().unsaved).toBeNull();
  });
});

describe("a drawing that is marked", () => {
  it("says what went wrong, and the mark stays as it was", async () => {
    const { leaveOut, desk, said, state } = deskWith();
    leaveOut.mockRejectedValueOnce(new Error("no room"));
    const before = state();
    await desk.mark(4, true);
    expect(said).toEqual(["Nothing was changed: no room"]);
    expect(state()).toBe(before);
  });

  it("changes nothing on the canvas when another figure came", async () => {
    const { leaveOut, desk, show, state, redraw } = deskWith();
    leaveOut.mockImplementationOnce(() => {
      show(found("king"));
      return Promise.resolve({ rec: {} as never, figure: {} as never });
    });
    await desk.mark(4, true);
    expect(state().figure!.libraryId).toBe("king");
    expect(redraw).not.toHaveBeenCalled();
  });
});
