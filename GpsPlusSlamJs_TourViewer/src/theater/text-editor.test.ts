/**
 * Why these tests matter: a text is typed over minutes, on a phone that may
 * end the page at any of them, and it brings figures onto the stage. What is
 * typed must neither be lost nor get into the play before it can be used.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openLast,
  startOf,
  theaterBed,
  writeScene,
} from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { MOST_ACTORS } from "../theater-document";
import { castView } from "./cast-view";
import { MOST_TYPED } from "./play-script";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
const state = () => director.getState();
const scene = () => state().theater.document.scene;
const steps = () => state().theater.document.past.map((step) => step.kind);
const view = () => castView(state())!;
const names = () => scene().actors.map((actor) => actor.name);
const words = () =>
  scene().parts?.flatMap(({ lines }) => lines.map((line) => line.text));
const settled = () =>
  vi.waitFor(async () => {
    const before = phone.page.steps.length;
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(phone.page.steps.length).toBe(before);
    expect(director.isWriting()).toBe(false);
  });
async function openPage(): Promise<void> {
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, "");
  await director.open();
}
/** The page ends without a word, and is opened again. */
async function reload(): Promise<void> {
  await settled();
  phone.page.die();
  await openPage();
}
const refuse = () => Promise.reject(new DOMException("no", "NotAllowedError"));

beforeEach(async () => {
  bed = theaterBed();
  await openPage();
  director.cast.open();
});
afterEach(() => {
  phone.leaveAr();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const text = () => director.cast.text;
/** The page of the text is open with this typed. */
function type(typed: string): void {
  text().open();
  text().type(typed);
}

describe("a play without a text", () => {
  it("has one quiet way to it, and asks nothing on the way into AR", () => {
    // Why this test matters: whoever never wants a text must not notice it.
    expect(view().entry).toEqual({
      ...{ label: "Write or paste a text", note: "", hasText: false },
    });
    expect(view()).toMatchObject({ does: "act", said: null, sheet: null });
    expect(JSON.stringify(view().hint)).not.toMatch(/text/i);
    text().open();
    director.cast.back();
    expect(steps()).toEqual([]);
    expect(scene()).not.toHaveProperty("parts");
  });
});

describe("what is typed", () => {
  it("is the text of the play once the page is left, as one step", async () => {
    type("King: Who?");
    text().type("King: Who?\nJester: Me.");
    expect(view().text).toMatchObject({ status: "2 lines.", does: "leave" });
    expect(steps()).toEqual([]);
    director.cast.back();
    expect(view()).toMatchObject({
      text: null,
      entry: { label: "King: Who?", note: "2 lines", hasText: true },
      undo: { label: "Undo adding the text" },
    });
    expect(steps()).toEqual(["text"]);
    await reload();
    expect(words()).toEqual(["Who?", "Me."]);
  });

  it("can be undone while it is typed, with words for each step", () => {
    type("King: One.");
    director.cast.back();
    type("King: Two.");
    expect(view().undo).toMatchObject({
      ...{ label: "Undo what is typed", isDisabled: false },
    });
    director.cast.undo();
    expect(view().text?.text).toBe("King: One.");
    expect(view().redo.label).toBe("Redo changing the text");
    director.cast.redo();
    expect(view().text?.text).toBe("King: Two.");
    text().takeOut();
    expect(view()).toMatchObject({
      text: { isEmpty: true, said: { isBad: false } },
      undo: { label: "Undo taking out the text" },
    });
    director.cast.undo();
    expect(words()).toEqual(["Two."]);
  });

  // Why these tests matter: an empty line says nothing, so it makes no step.
  // The undo of it must not take back whatever was done before instead: a
  // whole text, or somebody who came on the stage.
  it("is undone alone when it says nothing new, behind a text", () => {
    type("King: One.");
    director.cast.back();
    type("King: One.\n");
    expect(view().undo.label).toBe("Undo what is typed");
    director.cast.undo();
    expect(view().text).toMatchObject({
      ...{ text: "King: One.", said: { text: "Undone: what was typed." } },
    });
    expect([steps(), words()]).toEqual([["text"], ["One."]]);
    expect(view().undo.label).toBe("Undo adding the text");
    director.cast.undo();
    expect([steps(), words()]).toEqual([[], undefined]);
  });

  it("is undone alone when it says nothing new, behind somebody who came", async () => {
    director.cast.ask("new");
    await director.cast.pick({ is: "painted", libraryId: "builtin:king" });
    director.cast.type("Bob");
    await director.cast.add();
    director.cast.back();
    const before = names();
    expect([steps(), before]).toEqual([
      ["add"],
      expect.arrayContaining(["Bob"]),
    ]);
    type("\n");
    director.cast.undo();
    expect(view().text).toMatchObject({ text: "", isEmpty: true });
    expect([steps(), names()]).toEqual([["add"], before]);
    expect(scene()).not.toHaveProperty("typed");
  });

  it("is undone alone when it says nothing new, after a reload", async () => {
    type("King: One.");
    director.cast.back();
    await reload();
    director.cast.open();
    type("King:  One.\n");
    director.cast.undo();
    expect(view().text?.text).toBe("King: One.");
    expect(view().undo.isDisabled).toBe(true);
    // The page goes on as before.
    text().type("King: Two.");
    director.cast.undo();
    expect(view().redo.label).toBe("Redo changing the text");
    // What could be done again still can be.
    text().type("King: One.\n");
    director.cast.redo();
    expect(view().text?.text).toBe("King: One.");
    director.cast.redo();
    expect(words()).toEqual(["Two."]);
  });

  it("waits beside the play while somebody is not known", async () => {
    // Why this test matters: a back gesture is no answer, and no reason to
    // lose what was pasted.
    type("Ada: Me.");
    expect(view().text).toMatchObject({
      ...{ status: "Ada is new here.", does: "ask" },
    });
    expect(view().undo.isDisabled).toBe(true);
    director.cast.back();
    expect(view().said).toEqual({
      ...{ text: "The text waits. Ada is new here.", isBad: false },
    });
    expect(view().entry).toEqual({
      ...{ label: "Ada: Me.", note: "Not used yet", hasText: true },
    });
    expect(steps()).toEqual([]);
    await reload();
    director.cast.open();
    text().open();
    expect(view().text?.text).toBe("Ada: Me.");
  });

  it("is stored soon after the last key", () => {
    // Why this test matters: a page can end while nobody has left it.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("King: Who?\nAda: M");
    text().type("King: Who?\nAda: Me.");
    vi.advanceTimersByTime(600);
    expect(scene().typed).toBeUndefined();
    vi.advanceTimersByTime(200);
    expect(scene().typed).toBe("King: Who?\nAda: Me.");
    vi.useRealTimers();
    expect(view().text?.text).toBe("King: Who?\nAda: Me.");
  });

  it("is used when the cast is opened after a page that ended meanwhile", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("King: Who?");
    vi.advanceTimersByTime(800);
    vi.useRealTimers();
    await reload();
    expect(words()).toBeUndefined();
    director.cast.open();
    expect(words()).toEqual(["Who?"]);
  });

  it("is taken when the page is hidden, and stays as it is typed", () => {
    type("king: Who?");
    director.left();
    expect(words()).toEqual(["Who?"]);
    expect(view().text?.text).toBe("king: Who?");
    director.cast.back();
    expect(steps()).toEqual(["text"]);
  });

  it("goes when all of it is deleted", () => {
    type("King: Who?");
    director.cast.back();
    type("");
    director.cast.back();
    expect(scene()).not.toHaveProperty("parts");
    director.cast.undo();
    expect(words()).toEqual(["Who?"]);
  });

  it("does not come back half typed after all of it was deleted", () => {
    // Why this test matters: what was stored on the way is no text that
    // anybody left.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("King: Who?");
    director.cast.back();
    type("King: Wh");
    vi.advanceTimersByTime(800);
    text().type("");
    director.cast.back();
    director.cast.undo();
    text().open();
    expect(view().text?.text).toBe("King: Who?");
  });

  it("comes back as it waited when all of it was deleted", () => {
    // Why this test matters: a text that waits is nowhere else. A page left
    // with an empty paper would be the end of it, without a way back.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("Ada: Me.");
    director.cast.back();
    type("Ada: M");
    vi.advanceTimersByTime(800);
    text().type("");
    vi.advanceTimersByTime(800);
    expect(scene().typed).toBe("Ada: Me.");
    director.cast.back();
    expect(view().entry.hasText).toBe(false);
    director.cast.undo();
    expect(scene().typed).toBe("Ada: Me.");
  });

  // Why these tests matter: a text that somebody took out is gone for them. It
  // must not wait beside the play again, to be used once its name is known.
  it("does not wait again once it was taken out and more was deleted", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("Ada: Me.");
    director.cast.back();
    text().open();
    text().takeOut();
    text().type("Bob: No.");
    text().type("");
    vi.advanceTimersByTime(800);
    expect(scene().typed).toBeUndefined();
    director.cast.back();
    expect(view().entry.hasText).toBe(false);
    expect(steps()).toEqual(["text"]);
  });

  it("waits again when the undo has brought it back", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type("Ada: Me.");
    director.cast.back();
    text().open();
    text().takeOut();
    director.cast.undo();
    text().type("Bob: No.");
    text().type("");
    vi.advanceTimersByTime(800);
    expect(scene().typed).toBe("Ada: Me.");
  });

  it("stays on the page while the play cannot be changed", async () => {
    // Why this test matters: recordings are deleted in the background once the
    // page is opened. A text that somebody has typed by then would be gone.
    type("King: One.");
    director.cast.back();
    await settled();
    phone.page.die();
    // It ended before anybody spoke.
    const other = bed.page();
    await (await openLast(other)).begin(startOf());
    other.die();
    phone = theaterPhone(bed.page());
    phone.page.holdOf = /remove/;
    director = createTheaterDirector(phone.device, "");
    await director.open();
    const isPurging = () => state().theater.session.isPurging;
    await vi.waitFor(() => expect(isPurging()).toBe(true));
    director.cast.open();
    type("King: One.\nAda: Me.");
    const said = {
      ...{ text: "The text cannot be changed right now. Try again." },
      isBad: true,
    };
    for (const typed of ["King: One.\nAda: Me.", "King: Two.", ""]) {
      text().type(typed);
      director.cast.back();
      expect(view().text).toMatchObject({ text: typed, said });
    }
    // One that nobody has changed holds nobody up.
    text().type("King: One.");
    director.cast.back();
    expect(view()).toMatchObject({ text: null, said: null });
    type("King: Two.");
    phone.page.release();
    await vi.waitFor(() => expect(isPurging()).toBe(false));
    director.cast.back();
    expect(view()).toMatchObject({ text: null, said: null });
    expect(words()).toEqual(["Two."]);
  });

  it("stays on the page when it is too long to be kept", () => {
    // Why this test matters: it is stored nowhere, so leaving would end it.
    const long = "King: Oh.\n".repeat(MOST_TYPED / 10 + 1);
    type(long);
    const why = `This text has ${long.length.toLocaleString("en")} characters. A play can have 200,000.`;
    for (const leave of [director.cast.back, director.cast.undo]) {
      leave();
      expect(view()).toMatchObject({
        text: { text: long, said: { text: why, isBad: true } },
      });
    }
    text().takeOut();
    expect(view().text).toMatchObject({ isEmpty: true, said: null });
    director.cast.back();
    expect(view()).toMatchObject({ text: null, said: null });
  });

  it("of which there is too much is kept, and it says so", () => {
    type("King: Oh.\n".repeat(2001));
    const why = "This text has 2,001 lines. A play can have 2,000.";
    expect(view().text?.status).toBe(why);
    director.cast.back();
    expect(view().said).toEqual({ text: why, isBad: true });
    expect(scene().typed).toHaveLength(20010);
  });
});

describe("a long text", () => {
  // Why these tests matter: a phone takes a while to read one, and with each
  // key it would fall behind the typing. What was not read yet must not be
  // taken for what is there.
  const LONG = "King: Who is there now?\n".repeat(1500).trimEnd();
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    type(LONG);
  });

  it("is read once nobody types for a moment, and at once when it is pasted", () => {
    expect(view().text?.status).toBe("1500 lines.");
    text().type(`${LONG}\nA`);
    text().type(`${LONG}\nAda: Me.`);
    expect(view().text).toMatchObject({
      ...{ text: `${LONG}\nAda: Me.`, status: "1500 lines." },
    });
    vi.advanceTimersByTime(800);
    expect(view().text?.status).toBe("Ada is new here.");
    expect(scene().typed).toBe(`${LONG}\nAda: Me.`);
    text().type(LONG.slice(0, -300));
    expect(view().text?.status).not.toContain("Ada");
  });

  it("leaves what was said alone when it is read", async () => {
    text().type(`${LONG}\nA`);
    await text().copyPrompt();
    vi.advanceTimersByTime(800);
    expect(view().text?.said?.text).toContain("Copied");
  });

  it("is read before anything is done with it", () => {
    text().type(`${LONG}\nAda: Me.`);
    expect(text().asks()).toBe(true);
    text().ask();
    expect(view().sheet).toMatchObject({ rows: [{ name: "Ada" }] });
    director.cast.back();
    text().type(`${LONG}\nKing: Me.`);
    text().ask();
    expect(view().sheet).toBeNull();
    expect(text().asks()).toBe(false);
    text().type(`${LONG}\nBob: Me.`);
    director.cast.back();
    expect(view().said?.text).toBe("The text waits. Bob is new here.");
    type(`${LONG}\nJester: Me.`);
    text().type(`${LONG}\nJester: Me!`);
    director.cast.back();
    expect(words()?.at(-1)).toBe("Me!");
  });

  it("is taken as it was typed when the page is hidden", () => {
    text().type(`${LONG}\nJester: Me.`);
    director.left();
    expect(words()?.at(-1)).toBe("Me.");
  });
});

describe("names that nobody has", () => {
  it("are asked for on one sheet, and come with the text as one step", () => {
    type("King: Who?\nAda: Me.\nBob: No, me.\nAda: Oh.");
    expect(view().text?.status).toBe("Ada and Bob are new here.");
    text().ask();
    const { sheet } = view();
    expect(sheet).toMatchObject({
      ...{ is: "speakers", trouble: "", use: { isDisabled: false } },
      rows: [
        { key: "ada", name: "Ada", note: "2 lines", answer: "new" },
        { key: "bob", name: "Bob", note: "1 line", answer: "new" },
      ],
    });
    text().answer("bob", "actor:jester");
    text().use();
    expect(view()).toMatchObject({
      ...{ text: null, sheet: null },
      said: { text: "Ada is on the stage now.", isBad: false },
    });
    expect(names()).toEqual(["King", "Jester", "Squirrel", "Ada"]);
    expect(steps()).toEqual(["text"]);
    director.cast.undo();
    expect(names()).toEqual(["King", "Jester", "Squirrel"]);
    expect(scene()).not.toHaveProperty("parts");
  });

  it("have a figure that is only a name, which can get a picture", async () => {
    type("Ada: Me.");
    text().ask();
    text().use();
    const ada = view().stage.at(-1)!;
    expect(ada).toMatchObject({ name: "Ada", libraryId: "none:name" });
    director.cast.show(ada.actorId);
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: new Blob(["a picture"]) });
    expect(view().figure?.figure).not.toBeNull();
    expect(words()).toEqual(["Me."]);
  });

  it("need an answer, also a line before the first name", () => {
    type("A crown\nAda: Me.");
    text().ask();
    expect(view().sheet).toMatchObject({ use: { isDisabled: true } });
    text().use();
    expect(steps()).toEqual([]);
    text().answer("", "out");
    expect(view().sheet).toMatchObject({ use: { isDisabled: false } });
    text().answer("ada", "");
    expect(view().sheet).toMatchObject({ use: { isDisabled: true } });
    director.cast.back();
    expect(view()).toMatchObject({ sheet: null, text: { does: "ask" } });
  });

  it("are asked for also where a line has none, and nothing is lost", async () => {
    // Why this test matters: a line whose name was forgotten would be gone from
    // the play without anybody having seen it go.
    const typed = "King: Who?\n\nI know.\n\nJester: Me.";
    type(typed);
    expect(view().text).toMatchObject({
      ...{ status: "\u201cI know.\u201d has no name.", does: "ask" },
    });
    director.cast.back();
    expect(view().said?.text).toBe(
      "The text waits. \u201cI know.\u201d has no name.",
    );
    await reload();
    director.cast.open();
    text().open();
    expect(view().text?.text).toBe(typed);
    text().ask();
    expect(view().sheet).toMatchObject({
      rows: [{ name: "I know.", note: "No name before it", answer: "out" }],
      use: { isDisabled: false },
    });
    text().use();
    expect(words()).toEqual(["Who?", "Me."]);
    expect(view().said?.text).toBe(
      "The text is in the play. What you left out comes back with Undo.",
    );
    director.cast.undo();
    expect(view().entry.note).toBe("Not used yet");
    text().open();
    expect(view().text?.text).toBe(typed);
  });

  it("are told when they were taken for words of the line above", () => {
    // Why this test matters: the words of one figure would be said by another
    // one, and only the person who wrote them can tell.
    const typed = "King: Who?\nWell, listen: no.";
    type(typed);
    const doubt =
      "\u201cWell, listen\u201d may be a name. It is read as words.";
    expect(view().text).toMatchObject({
      ...{ status: `1 line. ${doubt}`, does: "leave" },
    });
    text().type(`${typed}\nOh no, you: yes.\nAda: Me.`);
    text().ask();
    expect(view().sheet).toMatchObject({
      doubt:
        "\u201cWell, listen\u201d and 1 more may be names. They are read as words.",
      use: { isDisabled: false },
    });
  });

  it("are not more than find room, and it says so", () => {
    const room = MOST_ACTORS - 3;
    const all = Array.from({ length: room + 1 }, (_, i) => `N${i}: Oh.`);
    type(all.join("\n"));
    text().ask();
    expect(view().sheet).toMatchObject({ use: { isDisabled: true } });
    text().answer(`n${room}`, "new");
    expect(view().sheet).toMatchObject({
      ...{ trouble: `A play can have ${MOST_ACTORS} characters.` },
      use: { isDisabled: true },
    });
    text().answer(`n${room}`, "actor:king");
    text().use();
    expect(names()).toHaveLength(MOST_ACTORS);
  });

  // Why this test matters: whoever was taken out and has a take, also one in
  // the bin, has kept their place. A full stage must not keep them out.
  it("find room as somebody who has a place already", async () => {
    const { sceneId } = state().page;
    const { actors } = scene();
    const [king] = actors;
    const some = Array.from({ length: MOST_ACTORS - 3 }, (_, i) => ({
      ...{ ...king!, actorId: `n${i}`, name: `N${i}` },
    }));
    const ada = { actorId: "ada", name: "Ada", libraryId: "none:name" };
    const take = {
      ...{ takeId: "t1", actorId: "ada", startS: 0, lengthS: 1, againId: null },
      status: "dropped" as const,
    };
    await settled();
    phone.page.die();
    await writeScene(bed.disk, sceneId!, {
      ...{ actors: [...actors.slice(1), king!, ...some].slice(0, -1) },
      ...{ removed: [{ ...ada, place: 1 }], takes: [take] },
    });
    await openPage();
    director.cast.open();
    expect(names()).toHaveLength(MOST_ACTORS - 1);
    type("Ada: Me.\nZed: No.");
    text().ask();
    expect(view().sheet).toMatchObject({
      rows: [
        { key: "ada", answer: "new" },
        { key: "zed", answer: "" },
      ],
    });
    text().answer("zed", "new");
    expect(view().sheet).toMatchObject({ use: { isDisabled: true } });
    text().answer("zed", "actor:king");
    expect(view().sheet).toMatchObject({
      ...{ trouble: "", use: { isDisabled: false } },
    });
    text().use();
    expect(names()).toHaveLength(MOST_ACTORS);
    expect(names()).toContain("Ada");
  });

  // Why this test matters: every object has something under this name. Taken
  // for an answer, the row would be empty and the button on, without use.
  it("may be a word that every object knows", () => {
    const room = MOST_ACTORS - 3;
    const all = Array.from({ length: room }, (_, i) => `N${i}: Oh.`);
    type([...all, "Constructor: Me."].join("\n"));
    text().ask();
    const asked = () => {
      const { sheet } = view();
      if (sheet?.is !== "speakers") throw new Error("not asked");
      return sheet;
    };
    expect(asked().rows.at(-1)).toMatchObject({
      key: "constructor",
      answer: "",
    });
    expect(asked().use.isDisabled).toBe(true);
    text().answer("constructor", "actor:king");
    expect(asked().use.isDisabled).toBe(false);
    text().use();
    expect(names()).toHaveLength(MOST_ACTORS);
  });

  it("of the page come by themselves", async () => {
    await director.cast.begin();
    type("Squirrel: Nuts!");
    expect(view().text?.status).toBe(
      "1 line. The Squirrel will come on the stage.",
    );
    director.cast.back();
    expect(names()).toEqual(["Squirrel"]);
    expect(view().stage[0]?.libraryId).toBe("builtin:squirrel");
  });
});

describe("the ids of the lines", () => {
  const ids = () =>
    scene().parts?.flatMap(({ lines }) => lines.map(({ id }) => id));
  const TWO = "King: One.\nJester: Two.";
  beforeEach(() => {
    type(TWO);
    director.cast.back();
  });

  it("are the same after the page was hidden while some of them were cut out", () => {
    // Why this test matters: somebody cuts a line, looks something up in
    // another app and pastes it elsewhere. Another id for it, and the voice
    // that says it belongs to no line.
    const [one, two] = ids()!;
    type("Jester: Two.");
    director.left();
    director.returned();
    text().type("Jester: Two!\nKing: One.");
    director.cast.back();
    expect(ids()).toEqual([two, one]);
  });

  it("are the same after the text was taken out and pasted again", () => {
    const before = ids();
    text().open();
    text().takeOut();
    text().type(`${TWO}\nKing: Three.`);
    director.cast.back();
    expect(ids()?.slice(0, 2)).toEqual(before);
  });

  it("are those of the text to which an undo on the page has led", () => {
    const first = ids();
    type("King: Quite another thing.");
    director.cast.back();
    text().open();
    director.cast.undo();
    text().type("Jester: Two.\nKing: One.");
    director.cast.back();
    expect(ids()).toEqual([...first!].reverse());
  });

  it("stay when an emptied paper is only hidden", async () => {
    // Why this test matters: who fetches another text from an app empties the
    // paper first. A page that ends meanwhile has nobody say that the text is
    // to go, and the undo is gone with the page.
    const before = ids();
    type("");
    director.left();
    expect(ids()).toEqual(before);
    await reload();
    expect(ids()).toEqual(before);
    director.cast.open();
    type("");
    director.cast.back();
    expect(ids()).toBeUndefined();
  });
});

describe("somebody with lines who is taken out", () => {
  beforeEach(() => {
    type("King: One.\nJester: Two.\nKing: Three.");
    director.cast.back();
    director.cast.show("king");
    director.cast.remove();
  });

  it("leaves them in the text, for another one or for the undo", () => {
    expect(view().entry.note).toBe("3 lines, 2 without anybody");
    text().open();
    expect(view().text).toMatchObject({
      left: { label: "2 lines without anybody. Choose who" },
      does: "leave",
    });
    text().ask();
    text().answer("king", "actor:jester");
    text().use();
    expect(view().entry.note).toBe("3 lines");
    director.cast.undo();
    director.cast.undo();
    expect(names()).toEqual(["King", "Jester", "Squirrel"]);
    expect(view().entry.note).toBe("3 lines");
  });

  it("can stay with nobody when that is all there was to choose", () => {
    text().open();
    text().ask();
    text().use();
    expect(view()).toMatchObject({
      ...{ text: null, sheet: null },
      said: { text: "The text is in the play.", isBad: false },
    });
  });

  it("is still named after a reload, and no word is lost", async () => {
    await reload();
    expect(words()).toEqual(["One.", "Two.", "Three."]);
    director.cast.open();
    text().open();
    text().ask();
    text().answer("king", "new");
    text().use();
    expect(names()).toContain("King");
    expect(view().entry.note).toBe("3 lines");
  });
});

describe("a text that waits", () => {
  // Why this test matters: it is still waiting while the stage is changed, and
  // each of its lines hangs on a name of that stage.
  it("says the same after somebody got another name, or was taken out", async () => {
    type("King: Who?\nZed: Me.");
    director.cast.back();
    director.cast.show("king");
    director.cast.rename("Karl");
    director.cast.back();
    text().open();
    expect(view().text).toMatchObject({
      ...{ text: "Karl: Who?\nZed: Me.", status: "Zed is new here." },
    });
    director.cast.back();
    director.cast.show("king");
    director.cast.remove();
    await reload();
    director.cast.open();
    text().open();
    expect(view().text).toMatchObject({
      text: "Karl: Who?\nZed: Me.",
      status: "Karl and Zed are new here.",
    });
    text().ask();
    text().use();
    expect(names()).toEqual(["Jester", "Squirrel", "Karl", "Zed"]);
    expect(words()).toEqual(["Who?", "Me."]);
  });
});

describe("a text from outside", () => {
  it("is pasted with one tap, or it says how else", async () => {
    text().open();
    expect(view().text).toMatchObject({ does: "paste", isEmpty: true });
    phone.device.clipboard.read.mockImplementationOnce(refuse);
    await text().paste();
    expect(view().text?.said).toMatchObject({ isBad: true });
    expect(view().text?.said?.text).toContain("choose Paste");
    await text().paste();
    expect(view().text?.said?.text).toContain("no text to paste");
    phone.device.clipboard.read.mockResolvedValueOnce("King: Who?");
    const pasting = text().paste();
    expect(view().text?.main).toEqual({
      ...{ label: "Pasting", isBusy: true, isDisabled: true },
    });
    await pasting;
    expect(view().text).toMatchObject({ text: "King: Who?", does: "leave" });
  });

  it("does not come any more once the page was left", async () => {
    // Why this test matters: the browser may ask for long whether the page
    // may paste.
    let give = (_text: string): void => undefined;
    phone.device.clipboard.read.mockReturnValueOnce(
      new Promise((done) => (give = done)),
    );
    text().open();
    const pasting = text().paste();
    director.cast.back();
    give("King: Who?");
    await pasting;
    expect(view()).toMatchObject({ text: null, said: null });
    expect(scene()).not.toHaveProperty("typed");
  });

  it("comes out of a file, or it says why not", async () => {
    text().open();
    await text().openFile(new Blob([""]));
    expect(view().text?.said).toEqual({
      ...{ text: "There is nothing in this file.", isBad: true },
    });
    await text().openFile(new Blob(["Jester: Me."]));
    expect(view().text?.text).toBe("Jester: Me.");
  });

  it("can be asked for with a prompt that has the cast in it", async () => {
    text().open();
    await text().copyPrompt();
    const [[prompt]] = phone.device.clipboard.write.mock.calls as [[string]];
    expect(prompt).toContain("King, Jester, Squirrel");
    expect(view().text?.said).toMatchObject({ isBad: false });
    phone.device.clipboard.write.mockImplementationOnce(refuse);
    await text().copyPrompt();
    expect(view().text?.said).toMatchObject({ isBad: true });
  });
});
