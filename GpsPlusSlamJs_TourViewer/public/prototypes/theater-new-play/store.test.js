// The rules of going through the page.
import { describe, expect, it } from "vitest";

import { linesOf, removeFigure } from "./play.js";
import { firstState, isWriting, reduce, topOf } from "./store.js";

const run = (state, ...actions) => actions.reduce(reduce, state);

describe("the page's state", () => {
  // Why this test matters: "+" opens a figure at once, and whoever only
  // looked and went back must not find a nameless one on the stage.
  it("forgets a new figure that got neither a name nor a picture", () => {
    const opened = run(firstState(), { type: "newFigure" });
    expect(topOf(opened)).toMatchObject({ view: "figure", id: opened.play.figures[0].id });
    expect(run(opened, { type: "back" }).play.figures).toEqual([]);
    expect(run(opened, { type: "dir", dir: "text" }).play.figures).toEqual([]);
    const { id } = opened.play.figures[0];
    const named = run(opened, { type: "play", run: (p) => ({ ...p, figures: [{ ...p.figures[0], name: "Fox" }] }) });
    expect(run(named, { type: "back" }).play.figures.map((f) => f.id)).toEqual([id]);
  });

  // Why this test matters: both directions are judged on the same play.
  it("keeps the play when the direction changes, and not when the start does", () => {
    const handed = run(firstState(), { type: "start", start: "handed" });
    expect(run(handed, { type: "dir", dir: "text" }).play).toBe(handed.play);
    expect(run(handed, { type: "start", start: "nothing" }).play.figures).toEqual([]);
    expect([isWriting(firstState("text")), isWriting(handed)]).toEqual([true, false]);
  });

  // Why this test matters: taking a figure away is one tap without a
  // question, so the way back has to be complete.
  it("undoes what was told, once", () => {
    const handed = firstState("cast", "handed");
    const [king] = handed.play.figures;
    const gone = run(handed, { type: "play", run: (p) => removeFigure(p, king.id), says: "King left" });
    expect(linesOf(gone.play, king.id)).toEqual([]);
    const again = run(gone, { type: "undo" });
    expect(again.play).toBe(handed.play);
    expect(run(again, { type: "undo" })).toBe(again);
  });

  // Why this test matters: the offer to undo stays for seconds, and what is
  // written in them would go with it, without a way back.
  it("does not offer to undo a step once something else has changed", () => {
    const handed = firstState("cast", "handed");
    const [king, jester] = handed.play.figures;
    const gone = run(handed, { type: "play", run: (p) => removeFigure(p, king.id), says: "King left" });
    const later = run(gone, { type: "play", run: (p) => removeFigure(p, jester.id) });
    expect(later.says).toBe(null);
    expect(run(later, { type: "undo" })).toBe(later);
  });

  // Why this test matters: the phone's back gesture ends here, and on the
  // first page it must not leave an empty stack.
  it("goes back step by step and stays on the first page", () => {
    const deep = run(firstState(), { type: "open", view: { view: "words" } }, { type: "open", view: { view: "line", id: "l1" } });
    expect(topOf(run(deep, { type: "back" })).view).toBe("words");
    expect(topOf(run(deep, { type: "back", depth: 1 })).view).toBe("home");
    const home = firstState();
    expect(run(home, { type: "back" })).toBe(home);
  });
});
