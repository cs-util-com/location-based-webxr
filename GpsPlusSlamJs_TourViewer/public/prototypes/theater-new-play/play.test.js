// What a person prepared must survive every way of changing it: the page has
// several, and all of them end here.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import * as P from "./play.js";
import { readText } from "./text.js";

const made = (text) => P.setText(P.emptyPlay(), text);
const idsOf = (play) => play.rows.filter((r) => r.kind !== "gap").map((r) => r.id);
const nameOf = (play, row) => P.figureOf(play, row.who)?.name;

describe("setText", () => {
  // Why this test matters: writing first is one of the two ways to begin, and
  // its figures come from nowhere else.
  it("makes one figure for each name, however it is written", () => {
    const play = made("König: a\nFuchs: b\nKÖNIG: c");
    expect(play.figures.map((f) => [f.name, f.pic])).toEqual([["König", null], ["Fuchs", null]]);
    expect(play.rows.map((r) => nameOf(play, r))).toEqual(["König", "Fuchs", "König"]);
  });

  // Why this test matters: a recorded voice hangs on the id. A line that got
  // a new one because a word changed would have lost its voice.
  it("keeps the id of a line with new words, a new name, or in a new place", () => {
    const play = made("A: one\nB: two\nA: three\nB: four");
    const [a, b, c, d] = idsOf(play);
    expect(idsOf(P.setText(play, "A: one\nB: two and a half\nA: three\nB: four"))).toEqual([a, b, c, d]);
    expect(idsOf(P.setText(play, "A: one\nC: two\nA: three\nB: four"))).toEqual([a, b, c, d]);
    expect(idsOf(P.setText(play, "B: four\nA: one\nB: two\nA: three"))).toEqual([d, a, b, c]);
    const more = idsOf(P.setText(play, "A: one\nB: new\nB: two, I said\nA: three\nB: four"));
    expect([more[0], more[2], more[3], more[4]]).toEqual([a, b, c, d]);
    expect([a, b, c, d]).not.toContain(more[1]);
  });

  // Why this test matters: the text is read with every letter, so "Kin" and
  // "King" would both stay on the stage.
  it("drops a figure that only half a name had made, and none a person touched", () => {
    let play = made("Kin: hello");
    play = P.setText(play, "King: hello");
    expect(play.figures.map((f) => f.name)).toEqual(["King"]);
    play = P.changeFigure(play, play.figures[0].id, { heightM: 1.2 });
    expect(P.setText(play, "").figures).toHaveLength(1);
  });

  // Why this test matters: opening the text and closing it again must not
  // cost a voice, a figure or a line without a speaker.
  it("changes nothing when the text comes back as it was written", () => {
    const row = fc.oneof(
      fc.constantFrom("A: one", "B (low): two", "C: one: two", "", "nobody says this", "A (b: c", "A: one"),
    );
    fc.assert(
      fc.property(fc.array(row, { size: "max", maxLength: 30 }), (rows) => {
        const play = made(rows.join("\n"));
        expect(P.setText(play, P.textOf(play))).toEqual(play);
      }),
    );
  });

  it("never gives one id to two rows, whatever is edited", () => {
    const text = fc.array(fc.constantFrom("A: x", "A: y", "B: x", "B: y z", "", "lost"), { size: "max", maxLength: 12 }).map((r) => r.join("\n"));
    fc.assert(
      fc.property(fc.array(text, { minLength: 2, maxLength: 5 }), (texts) => {
        const play = texts.reduce(P.setText, P.emptyPlay());
        const ids = [...play.rows, ...play.figures].map((r) => r.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(readText(P.textOf(play))).toEqual(readText(texts.at(-1)));
      }),
    );
  });
});

describe("figures", () => {
  // Why this test matters: a name is written once and shown in every line.
  it("renames in all lines, but not to a name that is taken", () => {
    const play = made("Fox: a\nOwl: b");
    const [fox] = play.figures;
    expect(P.textOf(P.changeFigure(play, fox.id, { name: "Red (Fox)" }))).toBe("Red Fox: a\nOwl: b");
    expect(P.changeFigure(play, fox.id, { name: "OWL" })).toBe(play);
  });

  // Why this test matters: taking a figure away is one tap. Its lines are
  // work, and one with a colon must not become a figure called "Look".
  it("keeps the lines of a figure that left, until somebody else says them", () => {
    const play = made("Fox (low): Look: a star\nOwl: b");
    const [fox, owl] = play.figures;
    let left = P.removeFigure(play, fox.id);
    expect(P.factsOf(left).noSpeaker).toBe(1);
    left = P.setText(left, P.textOf(left));
    expect(left.figures).toEqual([owl]);
    const given = P.giveLine(left, idsOf(play)[0], owl.id);
    expect(P.textOf(given)).toBe("Owl (low): Look: a star\nOwl: b");
    expect(idsOf(given)).toEqual(idsOf(play));
  });
});

describe("a figure without a name", () => {
  // Why this test matters: a picture alone is enough to begin with. When it
  // speaks, the text has to say who it is, or the line would lose its figure.
  it("gets one when it speaks, and cannot lose it while it has lines", () => {
    let play = P.addFigure(P.addFigure(P.emptyPlay(), { name: "somebody" }));
    const { id } = play.figures[1];
    play = P.addLine(play, id, "Hello");
    expect(P.textOf(play)).toBe("Somebody 2: Hello");
    expect(P.changeFigure(play, id, { name: " " })).toBe(play);
    expect(P.setText(play, P.textOf(play))).toEqual(play);
  });
});

describe("lines", () => {
  it("adds one with its note, and none without words", () => {
    let play = P.addFigure(P.emptyPlay(), { name: "Fox" });
    const { id } = play.figures[0];
    play = P.addLine(play, id, " (sly)  Hello\nthere ");
    expect(P.textOf(play)).toBe("Fox (sly): Hello there");
    expect(P.addLine(play, id, "  ")).toBe(play);
    // Why this matters: a field is empty for a moment while it is retyped.
    expect(P.changeLine(play, idsOf(play)[0], { words: " " })).toEqual(play);
  });

  it("starts and joins parts, and leaves no empty one behind", () => {
    let play = made("A: 1\nA: 2\nA: 3");
    const [, second] = idsOf(play);
    play = P.setPart(play, second, true);
    expect(P.textOf(play)).toBe("A: 1\n\nA: 2\nA: 3");
    expect(P.textOf(P.setPart(play, second, false))).toBe("A: 1\nA: 2\nA: 3");
    expect(P.textOf(P.removeLine(play, idsOf(play)[0]))).toBe("A: 2\nA: 3");
  });
});

describe("a voice and words that changed", () => {
  // Why this test matters: the mark sends a person back to speak again, so it
  // must come when the words differ and only then, and the voice must stay.
  it("marks a line, keeps its voice, and takes the mark back three ways", () => {
    const play = P.spokenOnce();
    const row = play.rows.find(P.isChanged);
    expect(P.factsOf(play)).toMatchObject({ spoken: 2, changed: 1 });
    expect(row.take.words).toBe("One acorn. Only one. Nobody will miss it.");
    const isMarked = (next) => P.isChanged(next.rows.find((r) => r.id === row.id));
    expect(isMarked(P.changeLine(play, row.id, { words: row.take.words }))).toBe(false);
    const kept = P.keepVoice(play, row.id);
    expect(isMarked(kept)).toBe(false);
    expect(isMarked(P.changeLine(kept, row.id, { words: "Something else" }))).toBe(true);
    expect(isMarked(P.setText(play, P.textOf(play).replace(row.words, "Three acorns.")))).toBe(true);
  });
});

describe("handedOver", () => {
  // Why this test matters: it stands for what a game gives, all filled in.
  it("has four figures, one without a picture, and about 20 lines in parts", () => {
    const play = P.handedOver();
    expect(play.figures.map((f) => [f.name, f.pic?.id])).toEqual([["King", "king"], ["Jester", "jester"], ["Squirrel", "squirrel"], ["Narrator", undefined]]);
    expect(P.factsOf(play)).toEqual({ lines: 21, parts: 3, noSpeaker: 0, changed: 0, spoken: 0 });
  });
});
