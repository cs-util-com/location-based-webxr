/**
 * Why these tests matter: this is where a person makes a play their own. A
 * play that names a picture which is not on the disk, an undo that does not
 * lead back, or a failure that changes half of it costs them that work.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  openLast,
  startOf,
  storedScene,
  theaterBed,
} from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { MOST_ACTORS, NEW_SCENE } from "../theater-document";
import { castView } from "./cast-view";
import { figureFile, MOST_FIGURES } from "./own-figure";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
const cast = () => director.getState().cast;
const doc = () => director.getState().theater.document;
const scene = () => doc().scene;
const names = () => scene().actors.map((actor) => actor.name);
const view = () => castView(director.getState())!;
const sceneId = () => director.getState().page.sceneId!;
const settled = () =>
  vi.waitFor(async () => {
    const before = phone.page.steps.length;
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(phone.page.steps.length).toBe(before);
    expect(director.isWriting()).toBe(false);
  });

async function openPage(unreadable: RegExp | null = null): Promise<void> {
  phone = theaterPhone(bed.page());
  phone.page.unreadable = unreadable;
  director = createTheaterDirector(phone.device, "");
  await director.open();
}
const file = () => new Blob(["a picture"]);
/** Somebody drawn by a picture file is on the stage and open. */
async function addAda(name = "Ada"): Promise<void> {
  director.cast.ask("new");
  await director.cast.pick({ is: "file", file: file() });
  director.cast.type(name);
  await director.cast.add();
}
async function addKing(): Promise<void> {
  director.cast.ask("new");
  await director.cast.pick({ is: "painted", libraryId: "builtin:king" });
  await director.cast.add();
}
/** The king of the open play acts for a second and is kept. */
async function perform(): Promise<void> {
  await director.start({} as HTMLElement);
  phone.run(0.1);
  director.act("place");
  director.pick(scene().actors[0]!.actorId);
  director.act("record");
  const until = (wanted: string) =>
    vi.waitFor(() =>
      expect(director.getState().theater.session.state).toBe(wanted),
    );
  await until("countdown");
  phone.run(4.1);
  phone.speak();
  director.take.press();
  phone.run(0.6);
  director.act("keep");
  await until("kept");
  phone.leaveAr();
  await settled();
}

beforeEach(async () => {
  bed = theaterBed();
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a new play", () => {
  it("has an empty stage, and leaves no scene behind when it stays so", async () => {
    await perform();
    await director.cast.begin();
    expect(view()).toMatchObject({ title: "New play", stage: [], does: "add" });
    // Whoever wants no text is told of none.
    expect(view().hint).toBe("");
    const empty = sceneId();
    director.cast.back();
    await settled();
    expect(scene().actors).toEqual(NEW_SCENE.actors);
    const [other] = director
      .getState()
      .page.scenes!.filter((one) => one.sceneId !== empty);
    await director.cards.open(other!.sceneId);
    expect((await bed.disk.list("")).folders).toEqual([other!.sceneId]);
  });

  it("leaves none either when somebody was added and taken back", async () => {
    await director.cast.begin();
    await addAda();
    director.cast.undo();
    expect(view()).toMatchObject({ figure: null, stage: [] });
    await settled();
    phone.page.die();
    await openPage();
    expect(director.getState().page.scenes).toEqual([]);
    expect(names()).toEqual(["King", "Jester", "Squirrel"]);
  });

  it("is there after a reload with who was added", async () => {
    await director.cast.begin();
    await addAda();
    await addKing();
    await settled();
    const id = sceneId();
    phone.page.die();
    await openPage();
    expect(sceneId()).toBe(id);
    expect(names()).toEqual(["Ada", "King"]);
  });
});

describe("the figures that a height is compared with", () => {
  it("stand beside a king who has a picture of his own by now", async () => {
    // Why this test matters: he stands there as he looks, next to the king of
    // the page. Taken for one, there is nobody left to compare with.
    director.cast.open();
    director.cast.show("king");
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: file() });
    director.cast.tab("height");
    const { beside } = view().figure!;
    expect(beside.map((one) => one.libraryId)).toEqual([
      ...["builtin:king", "builtin:squirrel", expect.stringMatching(/^own:/)],
    ]);
    expect(new Set(beside.map((one) => one.actorId)).size).toBe(3);
    // The slider moves the one that is open.
    expect(beside.at(-1)!.actorId).toBe("king");
  });
});

describe("a stage that was emptied", () => {
  // Why these tests matter: who is out of the play is what a take from its
  // bin, and an undo, lead back to. A stage that is empty and forgets them
  // loses a recording for good, or the work of a person.
  /** Ada acted, was removed with her take, and the take was looked at again
   *  when the page ended. */
  async function endOverOldTake(): Promise<string> {
    await director.cast.begin();
    await addAda();
    await perform();
    director.cast.open();
    director.cast.show(scene().actors[0]!.actorId);
    director.cast.remove();
    director.cast.confirmRemove();
    director.cast.close();
    await settled();
    phone.page.die();
    await openPage();
    await director.start({} as HTMLElement);
    phone.run(0.1);
    director.act("place");
    phone.run(0.1);
    director.act("open bin");
    const { takeId } = doc().draft!;
    phone.leaveAr();
    await settled();
    phone.page.die();
    return takeId;
  }

  it("keeps who is needed for a take that waits", async () => {
    const takeId = await endOverOldTake();
    await openPage();
    expect(doc().draft).toMatchObject({ takeId });
    expect(scene().figures).toHaveLength(1);
    expect(director.getState().page.unusable).toEqual([]);
    // Another visit, after an ordinary change.
    director.cast.open();
    await addAda("Bob");
    await settled();
    phone.page.die();
    await openPage();
    expect(doc().draft).toMatchObject({ takeId });
  });

  it("keeps them for one that cannot be read right now", async () => {
    const takeId = await endOverOldTake();
    await openPage(new RegExp(`${takeId}/`));
    expect(director.getState().page.unread).toMatchObject([{ takeId }]);
    director.cast.open();
    director.cast.back();
    director.cast.open();
    await addAda("Bob");
    await settled();
    phone.page.die();
    await openPage();
    expect(doc().draft).toMatchObject({ takeId });
    expect(scene().figures).toHaveLength(2);
  });

  it("can be undone after going back, and after New play", async () => {
    await director.cast.begin();
    await addAda();
    director.cast.remove();
    director.cast.back();
    expect(cast().isOpen).toBe(false);
    director.cast.open();
    director.cast.undo();
    expect(names()).toEqual(["Ada"]);
    director.cast.undo();
    director.cast.back();
    const id = sceneId();
    await director.cast.begin();
    expect(sceneId()).toBe(id);
    expect(view().stage).toEqual([]);
    director.cast.redo();
    expect(names()).toEqual(["Ada"]);
  });

  it.each([
    ["added", addAda],
    [
      "renamed",
      () => {
        director.cast.show("king");
        director.cast.rename("Bea");
      },
    ],
  ])(
    "is what New play shows after somebody was %s and that undone",
    async (_, change) => {
      // Why this test matters: whoever taps "New play" saw three strangers on
      // a stage of that name, only because something had been tried before.
      director.cast.open();
      await change();
      director.cast.undo();
      director.cast.back();
      expect(names()).toEqual(["King", "Jester", "Squirrel"]);
      await director.cast.begin();
      const isOff = { isDisabled: true };
      expect(view()).toMatchObject({
        ...{ title: "New play", stage: [], undo: isOff, redo: isOff },
      });
      // Left alone it counts as a new one again.
      director.cast.back();
      expect(scene()).toEqual(NEW_SCENE);
      await settled();
      phone.page.die();
      await openPage();
      expect(director.getState().page.scenes).toEqual([]);
    },
  );

  it("is a new one beside a play that somebody is in", async () => {
    director.cast.open();
    await addAda();
    await settled();
    const id = sceneId();
    director.cast.back();
    await director.cast.begin();
    expect(sceneId()).not.toBe(id);
    expect(view().stage).toEqual([]);
    await director.cards.open(id);
    expect(names()).toContain("Ada");
  });
});

describe("somebody new", () => {
  beforeEach(() => director.cast.begin());

  it("has the picture on the disk before the play names it", async () => {
    await addAda();
    await settled();
    const [figure] = scene().figures!;
    const { steps } = phone.page;
    const picture = steps.indexOf(
      `write ${sceneId()}/${figureFile(figure!.figureId)}`,
    );
    expect(picture).toBeGreaterThan(0);
    expect(steps.lastIndexOf(`write ${sceneId()}/play.json`)).toBeGreaterThan(
      picture,
    );
    expect(view().figure).toMatchObject({ name: "Ada", tab: "picture" });
  });

  it("is called as in the library, with a number when that is taken", async () => {
    phone.device.characters.list.mockResolvedValue([{ id: "c1", name: "Fox" }]);
    for (const name of ["Fox", "Fox 2"]) {
      director.cast.ask("new");
      await vi.waitFor(() => expect(cast().library.is).toBe("ready"));
      await director.cast.pick({ is: "saved", id: "c1" });
      expect(view().sheet).toMatchObject({ is: "name", name });
      await director.cast.add();
    }
    expect(names()).toEqual(["Fox", "Fox 2"]);
  });

  it("is not added under a name that somebody has, or none", async () => {
    await addAda();
    director.cast.back();
    await addAda("ada");
    expect(cast().said).toEqual({
      text: "There is already somebody called ada.",
      isBad: true,
    });
    director.cast.type(" ");
    await director.cast.add();
    expect(cast().said?.isBad).toBe(true);
    expect(names()).toEqual(["Ada"]);
    expect(cast().sheet?.is).toBe("name");
  });

  it("is not called like somebody whose take is in the bin", async () => {
    // Why this test matters: the take brings its actor back. There are two of
    // one name then, and no sentence tells whom it is about.
    await addAda();
    await perform();
    director.cast.open();
    director.cast.show(scene().actors[0]!.actorId);
    director.cast.remove();
    director.cast.confirmRemove();
    await addAda("ada");
    expect(cast().said).toEqual({
      text: "Ada is out of the play, but has a take in the bin. Choose another name.",
      isBad: true,
    });
    expect(names()).toEqual([]);
    director.cast.type("Bob");
    await director.cast.add();
    director.cast.rename("Ada");
    expect(cast().said?.text).toMatch(/^Ada is out of the play, but has/);
    expect(names()).toEqual(["Bob"]);
  });

  it("may be called like somebody who left without a take", async () => {
    await addAda();
    director.cast.remove();
    await addAda();
    expect(cast().said).toBeNull();
    expect(names()).toEqual(["Ada"]);
  });

  it("is not there when the picture cannot be read, which is said", async () => {
    phone.device.castPictures.make.mockRejectedValueOnce(
      new Error("There is nobody in this picture."),
    );
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: file() });
    expect(cast()).toMatchObject({
      ...{ busy: null, sheet: { is: "add" } },
      said: { text: "There is nobody in this picture.", isBad: true },
    });
    expect(names()).toEqual([]);
  });

  it("is not there when the phone is full, and can be tried again", async () => {
    phone.page.failOf = /figure-/;
    await addAda();
    expect(cast()).toMatchObject({ busy: null, sheet: { is: "name" } });
    expect(cast().said?.text).toMatch(/no room left/);
    expect(names()).toEqual([]);
    phone.page.failOf = null;
    await director.cast.add();
    expect(names()).toEqual(["Ada"]);
  });

  it("is forgotten when the person goes back while it is read", async () => {
    let done: (made: never) => void = () => undefined;
    phone.device.castPictures.make.mockReturnValueOnce(
      new Promise((resolve) => (done = resolve)),
    );
    director.cast.ask("new");
    const picking = director.cast.pick({ is: "file", file: file() });
    await vi.waitFor(() => expect(cast().busy).toBe("reading"));
    director.cast.back();
    done({} as never);
    await picking;
    expect(cast()).toMatchObject({ sheet: null, busy: null, isOpen: true });
  });

  it("cannot be put there twice, nor left halfway", async () => {
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: file() });
    director.cast.type("Ada");
    const both = [director.cast.add(), director.cast.add()];
    director.cast.back();
    expect(cast().sheet?.is).toBe("name");
    await Promise.all(both);
    expect(names()).toEqual(["Ada"]);
  });

  it("shows the neck at once where that was a guess", async () => {
    phone.device.castPictures.make.mockResolvedValueOnce({
      ...{ file: file(), sure: "guess" },
      look: { crownTop: 0, neck: 0.3 },
    });
    await addAda();
    expect(view().figure?.tab).toBe("head");
    expect(view().said?.text).toMatch(/^No neck can be seen/);
    // Of a photo with its wall that would be said of a rectangle.
    phone.device.castPictures.behind.mockResolvedValueOnce("plain");
    phone.device.castPictures.make.mockResolvedValueOnce({
      ...{ file: file(), sure: "guess" },
      look: { crownTop: 0, neck: 0.3 },
    });
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: file() });
    expect(view()).toMatchObject({ said: null, figure: { tab: "picture" } });
  });
});

describe("a sheet of poses that is chosen as a picture", () => {
  /** What was made of the sheet, and of a whole picture. */
  const cutFile = new Blob(["the figure alone"]);
  const poses = (n: 4 | 8 = 8) => ({
    ...{ poses: n },
    made: {
      ...{ file: cutFile, sure: "neck" as const },
      look: { crownTop: 0, neck: 0.25, hasMouths: true as const },
    },
  });
  const ofSheet = () => phone.device.castPictures.ofSheet;
  const make = () => phone.device.castPictures.make;
  const cutLine = () => {
    const { sheet, figure } = view();
    return sheet?.is === "name" ? sheet.cutFrom : figure?.cutFrom;
  };
  const isCut = () => scene().figures?.at(-1)?.hasMouths === true;
  const sheet = file();

  beforeEach(async () => {
    await director.cast.begin();
    ofSheet().mockResolvedValueOnce(poses());
  });

  it("is one figure with mouths, and is said to be cut", async () => {
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: sheet });
    expect(cutLine()).toMatchObject({
      text: "Cut from a sheet of 8 poses.",
      whole: { label: "Use the whole picture", isDisabled: false },
    });
    expect(make()).not.toHaveBeenCalled();
    director.cast.type("Ada");
    await director.cast.add();
    expect(isCut()).toBe(true);
    expect(cutLine()?.text).toBe("Cut from a sheet of 8 poses.");
    // Nobody but the play has it.
    expect(phone.device.characters.list).toHaveBeenCalledTimes(1);
    expect(view().figure?.notice).toBeNull();
  });

  it("can be taken whole before it has a name, which stays", async () => {
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: sheet });
    director.cast.type("All four");
    await director.cast.useWhole();
    expect(make()).toHaveBeenCalledExactlyOnceWith({ picture: sheet });
    expect(view().sheet).toMatchObject({ name: "All four", cutFrom: null });
    await director.cast.add();
    expect(isCut()).toBe(false);
    expect(cutLine()).toBeNull();
  });

  it("can be taken whole later, by one step that can be undone", async () => {
    await addAda();
    const cut = scene().actors;
    await director.cast.useWhole();
    expect(isCut()).toBe(false);
    expect(cutLine()).toBeNull();
    director.cast.undo();
    expect(scene().actors).toEqual(cut);
    expect(cutLine()).not.toBeNull();
  });

  it("is cut for another picture as well", async () => {
    ofSheet().mockReset().mockResolvedValueOnce(null);
    ofSheet().mockResolvedValueOnce(poses(4));
    await addAda();
    expect(cutLine()).toBeNull();
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: sheet });
    expect(isCut()).toBe(true);
    expect(cutLine()?.text).toBe("Cut from a sheet of 4 poses.");
  });

  it("is spoken of only where it is about that figure", async () => {
    await addAda();
    director.cast.back();
    await addAda("Bob");
    expect(cutLine()).toBeNull();
    director.cast.back();
    director.cast.show(scene().actors[0]!.actorId);
    expect(cutLine()).not.toBeNull();
    // Nor of somebody for whom it was only tried.
    ofSheet().mockResolvedValueOnce(poses());
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: sheet });
    director.cast.back();
    await director.cast.pick({ is: "painted", libraryId: "builtin:king" });
    expect(cutLine()).toBeNull();
  });

  // Why this test matters: the first one is still what it was. Its way back
  // must not go with a second sheet that nobody was made of.
  it("keeps its way back when a second sheet is not taken", async () => {
    const first = new Blob(["the first sheet"]);
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: first });
    director.cast.type("Ada");
    await director.cast.add();
    const { actorId } = scene().actors[0]!;
    director.cast.back();
    ofSheet().mockResolvedValueOnce(poses(4));
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: sheet });
    expect(cutLine()?.text).toBe("Cut from a sheet of 4 poses.");
    director.cast.back();
    director.cast.back();
    director.cast.show(actorId);
    expect(cutLine()?.text).toBe("Cut from a sheet of 8 poses.");
    await director.cast.useWhole();
    expect(make()).toHaveBeenCalledExactlyOnceWith({ picture: first });
  });

  it("has its way back again when a second sheet is undone", async () => {
    const first = new Blob(["the first sheet"]);
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: first });
    director.cast.type("Ada");
    await director.cast.add();
    ofSheet().mockResolvedValueOnce(poses(4));
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: sheet });
    expect(cutLine()?.text).toBe("Cut from a sheet of 4 poses.");
    director.cast.undo();
    expect(cutLine()?.text).toBe("Cut from a sheet of 8 poses.");
    await director.cast.useWhole();
    expect(make()).toHaveBeenCalledExactlyOnceWith({ picture: first });
  });

  it("is not looked for in a picture whose background was taken away", async () => {
    ofSheet().mockReset().mockResolvedValue(null);
    await addAda();
    ofSheet().mockClear();
    await director.cast.takeBehindAway();
    expect(ofSheet()).not.toHaveBeenCalled();
  });

  // Why this test matters: the cut runs for seconds on a phone. A figure that
  // comes after the person has left takes the place of what they chose since.
  it("is called off by going back while it is cut", async () => {
    let done: (made: ReturnType<typeof poses>) => void = () => undefined;
    let signal: AbortSignal | undefined;
    ofSheet()
      .mockReset()
      .mockImplementationOnce((_, of) => {
        ({ signal } = of);
        of.onFound();
        return new Promise((resolve) => (done = resolve));
      });
    director.cast.ask("new");
    const picking = director.cast.pick({ is: "file", file: sheet });
    expect(view()).toMatchObject({
      ...{ mayClose: true, sheet: { reads: "Cutting the poses" } },
    });
    expect(signal?.aborted).toBe(false);
    director.cast.back();
    expect(signal?.aborted).toBe(true);
    done(poses());
    await picking;
    expect(cast()).toMatchObject({
      ...{ sheet: null, busy: null, said: null, cuts: {}, isOpen: true },
    });
    expect(make()).not.toHaveBeenCalled();
  });

  // Why this test matters: a text that opens over a running cut would lose
  // its page to the name of the figure, and a figure that is picked while a
  // text comes in would end the wait for that text.
  it("and the text of the play wait for one another", async () => {
    const { text } = director.cast;
    let signal: AbortSignal | undefined;
    ofSheet()
      .mockReset()
      .mockImplementationOnce((_, of) => {
        ({ signal } = of);
        of.onFound();
        return new Promise(() => undefined);
      });
    director.cast.ask("new");
    void director.cast.pick({ is: "file", file: sheet });
    text.open();
    await text.paste();
    expect(cast()).toMatchObject({ isText: false, busy: "posing" });
    expect(phone.device.clipboard.read).not.toHaveBeenCalled();
    director.cast.close();
    expect(signal?.aborted).toBe(true);

    ofSheet().mockClear();
    director.cast.open();
    text.open();
    let give = (_text: string): void => undefined;
    phone.device.clipboard.read.mockReturnValueOnce(
      new Promise((resolve) => (give = resolve)),
    );
    const pasting = text.paste();
    director.cast.ask("new");
    await director.cast.pick({ is: "file", file: sheet });
    expect(cast()).toMatchObject({ sheet: null, busy: "pasting" });
    expect(ofSheet()).not.toHaveBeenCalled();
    give("King: Who?");
    await pasting;
    expect(view().text?.text).toBe("King: Who?");
  });

  // Why this test matters: the way back to the whole picture is a step of the
  // play like the text. Each has to be undone alone, from the page of either.
  it("keeps its way back beside a text that is typed", async () => {
    await addAda();
    const { actorId, libraryId: cut } = scene().actors[0]!;
    const drawnBy = () => scene().actors[0]!.libraryId;
    await director.cast.useWhole();
    const whole = drawnBy();
    expect(whole).not.toBe(cut);
    director.cast.text.open();
    director.cast.text.type("Ada: Me.");
    director.cast.undo();
    expect(drawnBy()).toBe(whole);
    expect(view().text?.text).toBe("");
    director.cast.undo();
    expect(drawnBy()).toBe(cut);
    director.cast.show(actorId);
    expect(cutLine()?.text).toBe("Cut from a sheet of 8 poses.");
    await director.cast.useWhole();
    expect(drawnBy()).not.toBe(cut);
  });

  it("does not speak of a cut that the person has left", () => {
    let found: () => void = () => undefined;
    ofSheet()
      .mockReset()
      .mockImplementationOnce((_, of) => {
        found = of.onFound;
        return new Promise(() => undefined);
      });
    director.cast.ask("new");
    void director.cast.pick({ is: "file", file: sheet });
    director.cast.close();
    found();
    expect(cast().busy).toBeNull();
  });

  it("stays a whole picture where nothing can be cut", async () => {
    ofSheet().mockReset().mockRejectedValueOnce(new Error("no worker"));
    await addAda();
    expect(names()).toEqual(["Ada"]);
    expect(isCut()).toBe(false);
    expect(make()).toHaveBeenCalledTimes(1);
  });

  it("stays cut when the whole picture cannot be kept", async () => {
    await addAda();
    const before = scene();
    make().mockRejectedValueOnce(new Error("No room."));
    await director.cast.useWhole();
    expect(cast().said).toEqual({ text: "No room.", isBad: true });
    expect(scene()).toBe(before);
    expect(cutLine()?.whole.isDisabled).toBe(false);
  });
});

describe("one who plays", () => {
  beforeEach(async () => {
    await director.cast.begin();
    await addAda();
  });

  it("is changed by steps that each lead back, with their names", async () => {
    const before = scene();
    director.cast.rename("Bea");
    director.cast.setHeight(1.2);
    director.cast.setNeck(0.4, 0.05);
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: file() });
    const after = scene();
    expect(after.figures!.at(-1)).toMatchObject({ heightM: 1.2, neck: 0.25 });
    const labels: string[] = [];
    for (let i = 0; i < 4; i++) {
      labels.push(view().undo.label);
      director.cast.undo();
    }
    expect(labels).toEqual([
      "Undo the picture of Bea",
      "Undo the neck of Bea",
      "Undo the height of Bea",
      "Undo the name Bea for Ada",
    ]);
    expect(scene().actors).toEqual(before.actors);
    for (let i = 0; i < 4; i++) director.cast.redo();
    expect(scene().actors).toEqual(after.actors);
    await settled();
    expect(await storedScene(bed.disk, sceneId())).toMatchObject({
      actors: after.actors,
    });
  });

  it("keeps the name when the new one is taken", async () => {
    director.cast.back();
    await addKing();
    director.cast.rename("Ada");
    expect(cast().said?.isBad).toBe(true);
    expect(names()).toEqual(["Ada", "King"]);
  });

  it("has the name that is in the field when the figure is left", async () => {
    // Why this test matters: a back gesture and a page that is put away end
    // the writing without telling the field. The name was gone then.
    director.cast.write("Bea ");
    expect(names()).toEqual(["Ada"]);
    director.cast.back();
    expect(cast()).toMatchObject({ actorId: null, said: null });
    expect(names()).toEqual(["Bea"]);

    director.cast.show(scene().actors[0]!.actorId);
    director.cast.write("Cleo");
    director.left();
    expect(view().figure?.name).toBe("Cleo");
    await settled();
    phone.page.die();
    await openPage();
    expect(names()).toEqual(["Cleo"]);
  });

  it("is renamed by one step, however often the page is put away", async () => {
    // Why this test matters: a phone puts a page away in the middle of a word.
    // Half a name was a step of its own then, and Escape led back to it.
    const ada = scene().actors[0]!.actorId;
    const steps = doc().past.length;
    const stored = async () => {
      await settled();
      return (await storedScene(bed.disk, sceneId())).actors[0]!.name;
    };
    for (const name of ["Be", "Bea"]) {
      director.cast.write(name);
      director.left();
      director.left();
      expect(await stored()).toBe(name);
    }
    expect(doc().past).toHaveLength(steps + 1);
    director.cast.write("Beate");
    director.cast.back();
    expect(doc().past).toHaveLength(steps + 1);
    expect(view().undo.label).toBe("Undo the name Beate for Ada");
    director.cast.undo();
    expect(names()).toEqual(["Ada"]);
    director.cast.redo();
    expect(names()).toEqual(["Beate"]);

    // Escape means the name from before all of that, and leaves no step.
    director.cast.show(ada);
    director.cast.write("Cl");
    director.left();
    director.cast.write(null);
    expect(view().figure?.name).toBe("Beate");
    expect(await stored()).toBe("Beate");
    expect(doc().past).toHaveLength(steps + 1);
    // So does a name that cannot be had.
    director.cast.write("Cl");
    director.left();
    director.cast.write(" ");
    director.cast.back();
    expect(cast().said?.isBad).toBe(true);
    expect(names()).toEqual(["Beate"]);
    // And one that is written back by hand. The next is a step of its own.
    director.cast.show(ada);
    director.cast.write("Cl");
    director.left();
    director.cast.write("Beate");
    director.left();
    expect(doc().past).toHaveLength(steps + 1);
    director.cast.write("Cleo");
    director.cast.back();
    expect(doc().past).toHaveLength(steps + 2);
  });

  it("has it before anything else is done with the figure", () => {
    const [ada] = scene().actors;
    for (const [i, next] of [
      () => director.cast.ask("open"),
      () => director.cast.setHeight(1.2),
      () => director.cast.show(ada!.actorId),
      () => director.cast.close(),
    ].entries()) {
      director.cast.open();
      director.cast.show(ada!.actorId);
      director.cast.write(`Bea ${i}`);
      next();
      expect(names()).toEqual([`Bea ${i}`]);
    }
  });

  it("says on the stage why a name could not be taken", async () => {
    director.cast.back();
    await addKing();
    director.cast.write("ada");
    // The page is only hidden: whoever comes back goes on writing.
    director.left();
    expect(view()).toMatchObject({ said: null, figure: { name: "ada" } });
    director.cast.back();
    expect(view()).toMatchObject({
      figure: null,
      said: { text: "There is already somebody called ada.", isBad: true },
    });
    expect(names()).toEqual(["Ada", "King"]);
  });

  it("keeps it in the field while takes are being deleted", async () => {
    // Why this test matters: no name is taken in that moment. It was gone from
    // the field without a word.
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
    const isPurging = () => director.getState().theater.session.isPurging;
    await vi.waitFor(() => expect(isPurging()).toBe(true));
    const said = {
      text: "That cannot be changed right now. Try again.",
      isBad: true,
    };
    director.cast.open();
    director.cast.show(scene().actors[0]!.actorId);
    director.cast.write("Bea");
    director.cast.back();
    expect(view()).toMatchObject({ said, figure: { name: "Bea" } });
    director.cast.rename("Cleo");
    director.left();
    expect(view()).toMatchObject({ said, figure: { name: "Cleo" } });
    // Nor does a slider go back without a word.
    director.cast.tab("height");
    director.cast.setHeight(1.2);
    expect(view()).toMatchObject({ said, figure: { name: "Cleo" } });
    // A field that was not changed holds nobody up.
    director.cast.write("Ada");
    director.cast.back();
    expect(view()).toMatchObject({ said: null, figure: null });

    director.cast.show(scene().actors[0]!.actorId);
    director.cast.write("Cleo");
    director.cast.back();
    phone.page.release();
    await vi.waitFor(() => expect(isPurging()).toBe(false));
    director.cast.back();
    expect(view()).toMatchObject({ said: null, figure: null });
    expect(names()).toEqual(["Cleo"]);
  });

  it("keeps a name that is written while a picture is changed", async () => {
    const changing = director.cast.takeBehindAway();
    director.cast.rename("Bea");
    await changing;
    expect(view().figure?.name).toBe("Bea");
    director.cast.back();
    expect(names()).toEqual(["Bea"]);
  });

  it("loses an even background, and gets it back by an undo", async () => {
    const { behind } = phone.device.castPictures;
    behind.mockResolvedValueOnce("plain");
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: file() });
    await vi.waitFor(() => expect(view().figure?.notice?.button).toBeTruthy());
    // A rectangle has no neck.
    expect(view().figure?.tabs.map((tab) => tab.is)).toEqual([
      ...["picture", "height"],
    ]);
    const wall = scene().actors;
    await director.cast.takeBehindAway();
    await vi.waitFor(() => expect(view().figure?.notice).toBeNull());
    expect(scene().actors).not.toEqual(wall);
    director.cast.undo();
    expect(view().figure?.notice).not.toBeNull();
    expect(scene().actors).toEqual(wall);
  });

  it("stays as it was when the background cannot be taken away", async () => {
    const { withoutBehind } = phone.device.castPictures;
    withoutBehind.mockRejectedValueOnce(new Error("No figure was found."));
    const before = scene();
    await director.cast.takeBehindAway();
    expect(cast().said).toEqual({ text: "No figure was found.", isBad: true });
    expect(scene()).toBe(before);
  });

  it("goes at once without takes, and comes back", () => {
    director.cast.remove();
    expect(cast().said?.text).toBe("Ada is out of the play.");
    expect(names()).toEqual([]);
    director.cast.undo();
    expect(names()).toEqual(["Ada"]);
  });

  it("goes with its takes only after an answer that counts them", async () => {
    // Why this test matters: a voice goes with the figure. Whoever only wants
    // the figure away has to read that first.
    await perform();
    // What was acted is told on the start page.
    expect(cast().isOpen).toBe(false);
    director.cast.open();
    director.cast.show(scene().actors[0]!.actorId);
    expect(view().undo.isDisabled).toBe(true);
    director.cast.remove();
    expect(view().sheet).toMatchObject({
      title: "Remove Ada?",
      text: "1 take goes to the bin with Ada. Undo brings all of it back.",
    });
    expect(names()).toEqual(["Ada"]);
    director.cast.confirmRemove();
    expect(names()).toEqual([]);
    expect(cast().said?.text).toContain("1 take is in the bin.");
    director.cast.undo();
    expect(scene().takes[0]?.status).toBe("kept");
  });

  it("stays while a take waits for its decision, which is said", async () => {
    director.cast.back();
    director.cast.back();
    await settled();
    const { actorId } = scene().actors[0]!;
    const waiting = { ...scene(), takes: [] };
    expect(waiting.actors).toHaveLength(1);
    await director.start({} as HTMLElement);
    phone.run(0.1);
    director.act("place");
    director.pick(actorId);
    director.act("record");
    await vi.waitFor(() =>
      expect(director.getState().theater.session.state).toBe("countdown"),
    );
    phone.run(4.1);
    phone.speak();
    phone.leaveAr();
    await settled();
    director.cast.open();
    director.cast.show(actorId);
    director.cast.remove();
    expect(cast().said).toMatchObject({ isBad: true });
    expect(names()).toEqual(["Ada"]);
  });

  it("is an outline when its picture is gone, and the page goes on", async () => {
    const { figureId } = scene().figures![0]!;
    await settled();
    await bed.disk.remove(`${sceneId()}/${figureFile(figureId)}`);
    const look = await director.cast.lookOf(scene().actors[0]!.actorId);
    expect(look.size.sizeM).toBeCloseTo(1.7);
    await director.cast.takeBehindAway();
    expect(cast().said?.isBad).toBe(true);
  });
});

describe("a play with as much as it can have", () => {
  // Why these tests matter: whoever reads only after the picture and the name
  // that there is no room has done all of that for nothing. And a picture that
  // was written before anybody asked takes the room of a recording.
  const FIGURES = `A play can have ${MOST_FIGURES} figures of its own.`;
  const pictures = async () =>
    (await bed.disk.list(sceneId())).files.filter((one) =>
      one.startsWith("figure-"),
    );
  /** All of them drawn by pictures. */
  async function fill(): Promise<void> {
    await director.cast.begin();
    for (let i = 0; i < MOST_FIGURES; i++) await addAda(`Ada ${i}`);
    await settled();
    expect(names()).toHaveLength(MOST_FIGURES);
  }

  it("says before a picture is chosen that only a built-in one fits", async () => {
    await fill();
    const { make } = phone.device.castPictures;
    make.mockClear();
    director.cast.ask("new");
    expect(view().sheet).toMatchObject({ hasRoom: false });
    expect(view().sheet).toHaveProperty(
      "trouble",
      expect.stringContaining(FIGURES),
    );
    await director.cast.pick({ is: "file", file: file() });
    expect(cast()).toMatchObject({
      ...{ busy: null, sheet: { is: "add" } },
      said: { text: FIGURES, isBad: true },
    });
    expect(make).not.toHaveBeenCalled();
    director.cast.back();
    await addKing();
    expect(names().at(-1)).toBe("King");
    // Another picture for him would be one more.
    director.cast.ask("open");
    expect(view().sheet).toMatchObject({ hasRoom: false });
    await director.cast.pick({ is: "file", file: file() });
    expect(cast().said?.text).toBe(FIGURES);
    expect(await pictures()).toHaveLength(MOST_FIGURES);
  });

  it("changes the picture of one of them", async () => {
    await fill();
    const before = scene().actors.at(-1)!;
    director.cast.ask("open");
    expect(view().sheet).toMatchObject({ hasRoom: true, trouble: "" });
    await director.cast.pick({ is: "file", file: file() });
    expect(cast()).toMatchObject({ sheet: null, said: null });
    const [last] = scene().actors.slice(-1);
    expect(last?.libraryId).not.toBe(before.libraryId);
    await director.cast.takeBehindAway();
    expect(cast().said).toBeNull();
    director.cast.undo();
    director.cast.undo();
    expect(scene().actors.at(-1)).toEqual(before);
  });

  it("writes no picture for one whose own figure is needed as well", async () => {
    // The take in the bin needs Ada and her figure.
    await director.cast.begin();
    await addAda();
    await perform();
    director.cast.open();
    director.cast.show(scene().actors[0]!.actorId);
    director.cast.remove();
    director.cast.confirmRemove();
    for (let i = 1; i < MOST_FIGURES; i++) await addAda(`Ada ${i}`);
    await addKing();
    await settled();
    const before = (await pictures()).length;
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: file() });
    expect(cast().said?.text).toBe(FIGURES);
    expect(await pictures()).toHaveLength(before);
  });

  it("offers nobody else once all places are taken, and says why", async () => {
    await director.cast.begin();
    for (let i = 0; i < MOST_ACTORS; i++) {
      expect(view().more.isDisabled).toBe(false);
      await addKing();
    }
    director.cast.back();
    const why = `A play can have ${MOST_ACTORS} characters.`;
    expect(view()).toMatchObject({ more: { isDisabled: true }, hint: why });
    director.cast.ask("new");
    expect(view()).toMatchObject({
      ...{ sheet: null, said: { text: why, isBad: true } },
    });
    // Another picture is nobody else.
    director.cast.show(scene().actors[0]!.actorId);
    director.cast.ask("open");
    await director.cast.pick({ is: "file", file: file() });
    expect(view().figure?.figure).not.toBeNull();
    director.cast.back();
    director.cast.show(scene().actors[1]!.actorId);
    director.cast.remove();
    expect(view()).toMatchObject({ more: { isDisabled: false }, hint: "" });
  });

  it("does not offer to cut a figure that somebody else has, too", async () => {
    phone.device.castPictures.behind.mockResolvedValue("plain");
    await fill();
    director.cast.show(scene().actors[0]!.actorId);
    const offered = () => castView(s)!.figure!.notice!;
    let s = director.getState();
    await vi.waitFor(() => {
      s = director.getState();
      expect(offered().button).toMatchObject({ isDisabled: false });
    });
    const { document } = s.theater;
    const { actors } = document.scene;
    const { libraryId } = actors[0]!;
    const twin = { actorId: "twin", name: "Twin", libraryId };
    const both = { ...document.scene, actors: [...actors, twin] };
    s = {
      ...s,
      theater: { ...s.theater, document: { ...document, scene: both } },
    };
    expect(offered().button).toMatchObject({ isDisabled: true });
    expect(offered().text).toContain(FIGURES);
  });
});

it("says what happened on the page on which it happened", async () => {
  // Why this test matters: "Tap Act it to try again" is wrong where there is
  // no such button, and a file that was saved is no news about the stage.
  const { openAr } = phone.device;
  openAr.mockRejectedValueOnce(new Error("no AR"));
  await director.start({} as HTMLElement);
  const reason = () => director.getState().page.reason;
  expect(reason()).toContain("Tap Start AR");
  director.cast.open();
  expect(view().said).toBeNull();
  expect(reason()).toBeNull();
  openAr.mockRejectedValueOnce(new Error("no AR"));
  await director.start({} as HTMLElement);
  expect(view().said).toMatchObject({ isBad: true });
  // Nor is it said of a figure, or of whom to choose.
  director.cast.show("king");
  expect(view().said).toBeNull();
  director.cast.back();
  director.cast.ask("new");
  expect(view().said).toBeNull();
  director.cast.back();
  director.cast.back();
  expect(reason()).toBeNull();
});

describe("the undo of the page", () => {
  it("does not touch what was done elsewhere", async () => {
    // Why this test matters: a take that goes by an undo on this page is
    // gone without anybody seeing it.
    await perform();
    director.cast.open();
    director.cast.undo();
    expect(scene().takes[0]?.status).toBe("kept");
  });
});

it("has the built-in three in a scene that was not made here", () => {
  director.cast.open();
  expect(view().stage.map((one) => one.name)).toEqual([
    ...["King", "Jester", "Squirrel"],
  ]);
  expect(view()).toMatchObject({ does: "act", main: { label: "Act it" } });
});
