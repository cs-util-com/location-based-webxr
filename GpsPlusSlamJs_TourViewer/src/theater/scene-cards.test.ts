/**
 * Why these tests matter: these are the taps by which a person goes from one
 * evening's scene to another's and takes in one that was sent. Each may take
 * a while on a phone, can be refused, and must end with words and with the
 * right scene on the page.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storedScene, theaterBed } from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { startView } from "./start-view";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;

const OFTEN = { interval: 5 };
const page = () => director.getState().page;
const scene = () => director.getState().theater.document.scene;
const until = (wanted: string) =>
  vi.waitFor(
    () => expect(director.getState().theater.session.state).toBe(wanted),
    OFTEN,
  );
const settled = () =>
  vi.waitFor(async () => {
    const before = phone.page.steps.length;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(phone.page.steps.length).toBe(before);
  }, OFTEN);

async function openPage(): Promise<void> {
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, "");
  await director.open();
}
/** The king acts for a second and the take is kept. */
async function perform(): Promise<void> {
  await director.start({} as HTMLElement);
  phone.run(0.1);
  director.act("place");
  director.pick("king");
  director.act("record");
  await until("countdown");
  phone.run(3.1);
  phone.run(1);
  phone.speak();
  director.take.press();
  phone.run(0.6);
  director.act("keep");
  await until("kept");
  phone.leaveAr();
  await settled();
}
/** A file with a scene that is open now and stays. */
async function savedFile(): Promise<Blob> {
  await perform();
  await director.saveZip();
  return phone.files.at(-1)!.blob;
}
const idsListed = () => page().scenes?.map((one) => one.sceneId);

beforeEach(async () => {
  bed = theaterBed();
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the scenes on the page", () => {
  it("are listed when it opens, and none is on the first visit", async () => {
    expect(page().scenes).toEqual([]);
    expect(page().sceneId).toMatch(/^[0-9a-z]{9}-/);
    await perform();
    phone.page.die();
    await openPage();
    expect(idsListed()).toEqual([page().sceneId]);
  });

  // Why this test matters: who is told that there is nothing, or nothing at
  // all, takes the scenes for lost.
  it("are asked for again when they cannot be read", async () => {
    await perform();
    phone.page.die();
    phone = theaterPhone(bed.page());
    director = createTheaterDirector(phone.device, "");
    const { files } = phone.page;
    const list = files.list.bind(files);
    let isBad = true;
    vi.spyOn(files, "list").mockImplementation((path) =>
      isBad && path === "" && page().scene.is === "open"
        ? Promise.reject(new Error("bad sector"))
        : list(path),
    );
    await director.open();
    expect(page()).toMatchObject({ scenes: null, reason: null });
    expect(page().unlisted).toBe("failed");
    expect(director.logText()).toContain("bad sector");
    const trying = director.cards.refresh();
    expect(page().unlisted).toBe("trying");
    await trying;
    expect(page().unlisted).toBe("failed");
    isBad = false;
    await director.cards.refresh();
    expect(page().unlisted).toBeNull();
    expect(idsListed()).toEqual([page().sceneId]);
  });

  // Why this test matters: a card shows a scene that is not open, whose
  // pictures lie in its own folder. The open one may have a figure of the same
  // name, from the same file.
  it("show an own figure by the picture in its own scene", async () => {
    const figure = { figureId: "ada", heightM: 1, crownTop: 0, neck: 0.3 };
    const [here, there] = [new Blob(["here"]), new Blob(["there"])];
    const { files } = phone.page;
    await files.write(`${page().sceneId}/figure-ada.png`, here);
    await files.write("other/figure-ada.png", there);
    const { readFigure, pictureOf } = phone.device;
    readFigure.mockResolvedValue({ idle: {} as HTMLCanvasElement });
    const own = { sceneId: "other", name: "Ada", figure };
    const picture = await director.pictureOf("own:ada", own);
    expect(picture).toEqual({ src: "picture:own:ada", isOutline: false });
    expect(await readFigure.mock.lastCall![0].text()).toBe("there");
    const look = pictureOf.mock.lastCall![1]!;
    expect(look.size.sizeM).toBe(1);
    // One that is lost is drawn as well, and can be told from it.
    const lost = { ...own, sceneId: "third" };
    expect(await director.pictureOf("own:ada", lost)).toEqual({
      ...{ src: "picture:own:ada", isOutline: true },
    });
    expect(readFigure).toHaveBeenCalledOnce();
    expect(director.logText()).toContain("picture of figure ada");
    // A painted one needs no file.
    await director.pictureOf("builtin:king");
    expect(pictureOf).toHaveBeenLastCalledWith("builtin:king");
  });

  // Why this test matters: a tap that shows nothing is tapped again, and the
  // second one lands on what has come up there meanwhile.
  it("show which one is on its way, and then have it", async () => {
    await perform();
    const first = page().sceneId!;
    const making = director.cards.begin();
    expect(page().goingTo).toEqual({ is: "new" });
    // A second tap changes nothing.
    await director.cards.open(first);
    await making;
    expect(page().goingTo).toBeNull();
    expect(page().sceneId).not.toBe(first);
    expect(idsListed()).toEqual([first]);
    expect(scene().takes).toEqual([]);

    const opening = director.cards.open(first);
    expect(page().goingTo).toEqual({ is: "scene", sceneId: first });
    await opening;
    expect(page()).toMatchObject({ goingTo: null, sceneId: first });
    expect(scene().takes).toHaveLength(1);
  });

  it("say why one cannot be opened, and keep the one before", async () => {
    await perform();
    const first = page().sceneId;
    await director.cards.open("000000000-gone");
    expect(page()).toMatchObject({ goingTo: null, sceneId: first });
    expect(page().reason).toMatch(/not on this phone any more/);
  });

  it("are listed anew after one is deleted", async () => {
    await perform();
    const first = page().sceneId!;
    await director.cards.begin();
    await perform();
    const second = page().sceneId!;
    await director.cards.open(first);
    expect(idsListed()).toEqual([second, first]);
    director.ask("scene");
    await director.confirm();
    expect(idsListed()).toEqual([second]);
    expect(page()).toMatchObject({
      sceneId: second,
      said: "The scene is deleted.",
    });
  });

  // Why this test matters: what can be deleted is offered by what the list
  // says, and by nothing at all while that is old.
  it("are listed anew after AR and after the bin is emptied", async () => {
    await perform();
    await vi.waitFor(() => expect(idsListed()).toEqual([page().sceneId]));
    await director.start({} as HTMLElement);
    phone.run(0.1);
    director.act("place");
    director.select(scene().takes[0]!.takeId);
    director.act("delete");
    phone.leaveAr();
    const lanes = () => page().scenes?.map((one) => one.lanes.length);
    await vi.waitFor(() => expect(lanes()).toEqual([0]));
    director.ask("bin");
    await director.confirm();
    expect(page().scenes).toEqual([]);
    expect(page().said).toBe("The bin is empty.");
  });

  // Why this test matters: another tab lets go of a scene while this one lies
  // behind it. What the tile says of that is old.
  it("are listed anew when the page is seen again, but not in AR", async () => {
    await perform();
    const before = page().scenes;
    director.returned();
    await vi.waitFor(() => expect(page().scenes).not.toBe(before), OFTEN);
    const last = page().scenes;
    await director.start({} as HTMLElement);
    director.returned();
    await settled();
    expect(page().scenes).toBe(last);
  });
});

describe("a name that is being written", () => {
  it("is kept by Done, and left as it was by Escape", async () => {
    await perform();
    director.cards.write("  The  nut ");
    expect(page().nameDraft).toBe("  The  nut ");
    expect(scene().name).toBeUndefined();
    director.cards.keepName();
    expect(page().nameDraft).toBeNull();
    expect(scene().name).toBe("The nut");
    director.cards.write("Another");
    director.cards.write(null);
    expect(scene().name).toBe("The nut");
  });

  // Why this test matters: on a phone nobody looks for a button after they
  // have typed. Whatever else is tapped means that the name is done.
  it.each([
    ["another scene", () => director.cards.begin()],
    ["the copy", () => director.saveZip()],
    ["the log", () => director.saveLog()],
    ["AR", () => director.start({} as HTMLElement)],
    ["the question", () => Promise.resolve(director.ask("scene"))],
    ["more", () => Promise.resolve(director.cards.more(true))],
  ])("is kept by a tap for %s", async (_what, tap) => {
    await perform();
    const first = page().sceneId!;
    director.cards.write("The nut");
    await tap();
    phone.leaveAr();
    await settled();
    expect(await storedScene(bed.disk, first)).toMatchObject({
      name: "The nut",
    });
    expect(page().nameDraft).toBeNull();
  });

  // Why this test matters: a phone puts a page away and never brings it back.
  // Who does come back goes on typing, and must find every letter as it was.
  it("is stored when the page is left, and stays as it was typed", async () => {
    await perform();
    const stored = async () => {
      await settled();
      return (await storedScene(bed.disk, page().sceneId!)).name;
    };
    director.cards.write("The ");
    director.left();
    expect(await stored()).toBe("The");
    expect(page().nameDraft).toBe("The ");
    director.returned();
    director.cards.write("The nut");
    director.left();
    expect(await stored()).toBe("The nut");
    // Escape still means the name from before all of that.
    director.cards.write(null);
    expect(scene().name ?? null).toBeNull();
    expect((await stored()) ?? null).toBeNull();

    director.cards.write("The ");
    director.left();
    director.cards.write("The king");
    director.cards.keepName();
    director.cards.write("No");
    director.cards.write(null);
    expect(scene().name).toBe("The king");
  });

  it("is not dropped by a tap that comes while something runs", async () => {
    await perform();
    let saved = (_isSaved: boolean): void => undefined;
    phone.device.handOver.mockReturnValueOnce(
      new Promise((resolve) => (saved = resolve)),
    );
    const saving = director.saveLog();
    await settled();
    director.cards.write("The nut");
    await director.saveZip();
    expect(page().nameDraft).toBe("The nut");
    saved(true);
    await saving;
    director.cards.keepName();
    expect(scene().name).toBe("The nut");
  });
});

describe("a file that was sent", () => {
  it("is open at once, and said to be a copy of one that was there", async () => {
    const file = await savedFile();
    const first = page().sceneId!;
    const opening = director.cards.openFile(file);
    expect(page().goingTo).toEqual({ is: "file", isCalledOff: false });
    await opening;
    expect(page().goingTo).toBeNull();
    expect(page().sceneId).not.toBe(first);
    expect(scene()).toMatchObject({ importedFrom: first });
    expect(scene().takes).toHaveLength(1);
    expect(page().said).toBe(
      "You had this scene already. This is a second copy.",
    );
    expect(idsListed()).toEqual([page().sceneId, first]);
  });

  it("is a new one on another phone, beside what is there or alone", async () => {
    const file = await savedFile();
    phone.page.die();
    bed = theaterBed();
    await openPage();
    await director.cards.openFile(file);
    expect(page().said).toBe("This is the scene from the file.");
    expect(idsListed()).toHaveLength(1);

    phone.page.die();
    bed = theaterBed();
    await openPage();
    await perform();
    await director.cards.openFile(file);
    expect(page().said).toMatch(/It is a new one beside your others\.$/);
  });

  // Why this test matters: this is how a scene reaches the next evening's
  // phone: saved there, opened here, and played on in AR.
  it("goes out and in again, and AR starts with it", async () => {
    director.cards.write("The nut");
    const file = await savedFile();
    phone.page.die();
    bed = theaterBed();
    await openPage();
    await director.cards.openFile(file);
    expect(scene().name).toBe("The nut");
    const [take] = scene().takes;
    await director.start({} as HTMLElement);
    phone.run(0.1);
    director.act("place");
    director.playPause();
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true), OFTEN);
    phone.run(0.2);
    expect(phone.figure.update).toHaveBeenCalled();
    expect(page().takes[take!.takeId]).toBe("ready");
    // And a second character is acted beside it.
    director.playPause();
    director.toggle();
    director.pick("jester");
    director.act("record");
    await until("countdown");
  });

  it("is refused in words, and the scene before stays", async () => {
    await perform();
    const first = page().sceneId;
    await director.cards.openFile(new Blob(["a letter"]));
    expect(page()).toMatchObject({ goingTo: null, sceneId: first });
    expect(page().reason).toMatch(/^There is no scene in this file/);
    phone.page.unreadable = /take-start/;
    await director.cards.openFile(await savedFileOf(first!));
    expect(page().reason).toBe("The file could not be opened. Try again.");
  });
  const savedFileOf = async (_id: string): Promise<Blob> => {
    phone.page.unreadable = null;
    await director.saveZip();
    phone.page.unreadable = /take-start/;
    return phone.files.at(-1)!.blob;
  };

  // Why this test matters: a large file takes long, and it may be the wrong
  // one. Calling it off leaves nothing behind.
  it("is called off by a tap, which shows at once", async () => {
    const file = await savedFile();
    const first = page().sceneId;
    phone.page.holdOf = /write .*voice/;
    const opening = director.cards.openFile(file);
    await vi.waitFor(() => expect(phone.page.steps.at(-1)).toMatch(/voice/));
    director.cards.callOff();
    expect(page().goingTo).toEqual({ is: "file", isCalledOff: true });
    phone.page.release();
    await opening;
    expect(page()).toMatchObject({
      goingTo: null,
      sceneId: first,
      said: "The file was not opened.",
      reason: null,
    });
    expect((await bed.disk.list("")).folders).toHaveLength(1);
    // There is nothing to call off now.
    director.cards.callOff();
    expect(page().goingTo).toBeNull();
  });

  // Why this test matters: a button that says "Stopping" and stops nothing
  // leaves a person with a scene that they never asked for.
  it("says that it was too late, and opens nothing then", async () => {
    const file = await savedFile();
    const first = page().sceneId!;
    phone.page.holdOf = /remove .*scene-importing/;
    const opening = director.cards.openFile(file);
    await vi.waitFor(() =>
      expect(phone.page.steps.at(-1)).toMatch(/scene-importing/),
    );
    director.cards.callOff();
    phone.page.release();
    await opening;
    expect(page()).toMatchObject({ goingTo: null, sceneId: first });
    expect(page().said).toBe(
      "It was too late to stop: the scene from the file is on this phone now, among your others.",
    );
    expect(idsListed()).toHaveLength(2);
  });

  it("offers no way out once it is taken in", async () => {
    const file = await savedFile();
    const offers: (string | null)[] = [];
    director.subscribe(() => {
      const { goingTo } = page();
      if (goingTo?.is !== "file") return;
      offers.push(startView(director.getState()).callOff?.label ?? null);
      if (offers.at(-1) === null) director.cards.callOff();
    });
    await director.cards.openFile(file);
    expect([...new Set(offers)]).toEqual(["Cancel", null]);
    expect(page().said).toMatch(/second copy/);
  });

  it("is there all the same when it cannot be opened at once", async () => {
    const file = await savedFile();
    const first = page().sceneId;
    // The first read of its scene is that of the open; the import has written
    // it and reads the takes only.
    const { files } = phone.page;
    const read = files.read.bind(files);
    vi.spyOn(files, "read").mockImplementation((path) => {
      const isOfNew = !path.startsWith(first!) && path.endsWith("/play.json");
      if (isOfNew && page().goingTo !== null && page().busy === "scenes") {
        return Promise.reject(new Error("bad sector"));
      }
      return read(path);
    });
    await director.cards.openFile(file);
    vi.mocked(files.read).mockRestore();
    expect(page().sceneId).toBe(first);
    expect(page().reason).toBe(
      "The scene from the file is on this phone now, but it could not be opened. Tap it to try again.",
    );
  });
});

describe("a scene of another version", () => {
  // Why these tests matter: it is deleted without anybody having seen what is
  // in it. Only the one that was asked about may go, and only once asked.
  const FOREIGN = "0000000zz-0001";
  const files = async () => (await bed.disk.list(FOREIGN)).files;
  async function withForeign(text = '{"version":99}'): Promise<void> {
    phone.page.die();
    await bed.disk.write(`${FOREIGN}/play.json`, text);
    await openPage();
    expect(idsListed()).toContain(FOREIGN);
  }

  it("is deleted after one question, and no other one with it", async () => {
    await perform();
    const mine = page().sceneId;
    await withForeign();
    director.cards.askToDelete(FOREIGN);
    expect(page().askingId).toBe(FOREIGN);
    expect(await files()).toEqual(["play.json"]);
    await director.confirm();
    expect(page()).toMatchObject({
      ...{ askingId: null, busy: null, sceneId: mine },
      ...{ said: "The scene is deleted.", reason: null },
    });
    expect(idsListed()).toEqual([mine]);
    expect((await bed.disk.list("")).folders).toEqual([mine]);
  });

  it("stays when the answer is no", async () => {
    await withForeign();
    director.cards.askToDelete(FOREIGN);
    director.ask(null);
    await director.confirm();
    expect(await files()).toEqual(["play.json"]);
  });

  it("is the only kind that is asked about", async () => {
    await perform();
    await director.cards.begin();
    const [other] = page().scenes!.filter(
      (one) => one.sceneId !== page().sceneId,
    );
    director.cards.askToDelete(other!.sceneId);
    expect(page().askingId).toBeNull();
  });

  it("stays while another tab has it open, which is said", async () => {
    await withForeign();
    const other = bed.page();
    let close = (): void => undefined;
    void other.locks.request(`theater/${FOREIGN}`, {}, () => {
      return new Promise<void>((go) => (close = go));
    });
    director.cards.askToDelete(FOREIGN);
    await director.confirm();
    expect(page().reason).toMatch(/open in another tab/);
    // It can be tried again there.
    expect(page().askingId).toBe(FOREIGN);
    expect(await files()).toEqual(["play.json"]);
    close();
    await settled();
    await director.confirm();
    expect(page().said).toBe("The scene is deleted.");
  });

  it("stays when this page can open it by now", async () => {
    await withForeign();
    director.cards.askToDelete(FOREIGN);
    const play = { version: 2, playId: "p", name: "Back" };
    const text = JSON.stringify({ ...play, cast: [], takes: [], clips: [] });
    await bed.disk.write(`${FOREIGN}/play.json`, text);
    await director.confirm();
    expect(page()).toMatchObject({ askingId: null, said: null });
    expect(page().reason).toMatch(/was not deleted/);
    expect(await files()).toEqual(["play.json"]);
  });

  it("stays when the disk refuses, and says so", async () => {
    await withForeign();
    phone.page.failOf = /create .*scene-deleted/;
    director.cards.askToDelete(FOREIGN);
    await director.confirm();
    expect(page().reason).toBe("The scene could not be deleted. Try again.");
    expect(page()).toMatchObject({ busy: null, askingId: FOREIGN });
  });

  it("is not opened any more when some of its files stay", async () => {
    await withForeign();
    phone.page.failOf = /remove .*play/;
    director.cards.askToDelete(FOREIGN);
    await director.confirm();
    expect(page().said).toMatch(/^The scene is deleted. Some of its files/);
    expect(idsListed()).not.toContain(FOREIGN);
  });
});

it("asks nothing and shows nothing more once AR begins", async () => {
  await perform();
  director.cards.more(true);
  expect(page().hasMore).toBe(true);
  director.ask("scene");
  expect(page()).toMatchObject({ hasMore: false, asking: "scene" });
  director.cards.more(false);
  expect(page()).toMatchObject({ hasMore: false, asking: null });
  director.cards.more(true);
  await director.start({} as HTMLElement);
  expect(page().hasMore).toBe(false);
});
