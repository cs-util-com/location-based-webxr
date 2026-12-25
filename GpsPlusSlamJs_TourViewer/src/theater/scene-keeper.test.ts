/**
 * Why these tests matter: a phone holds several scenes, and a page shows one.
 * Whatever belongs to the one before, its history, its takes, what was said
 * of it, must neither be seen in the next nor be written into it; and no take
 * may be lost on the way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bytesOf,
  logged,
  openLast,
  record,
  startOf,
  theaterBed,
} from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { keptTakes } from "../theater-document";
import { startView } from "./page-view";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";
import type { FlowState } from "./theater-session-slice";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;

const OFTEN = { interval: 5 };
const s = () => director.getState();
const state = (): FlowState => s().theater.session.state;
const document = () => s().theater.document;
const keptIds = () => keptTakes(document().scene).map((take) => take.takeId);
const start = () => startView(s());
const until = (wanted: FlowState) =>
  vi.waitFor(() => expect(state()).toBe(wanted), OFTEN);
/** What the page wrote so far is on the disk. */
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
/** The scenes of the phone, as the page lists them. */
async function listed() {
  const scenes = await director.scenes.list();
  if (scenes === null) throw new Error("no list");
  return scenes;
}
const hereId = async (): Promise<string> =>
  (await listed()).find((one) => one.open === "here")!.sceneId;

async function enter(): Promise<void> {
  await director.start({} as HTMLElement);
  phone.run(0.1);
  director.act("place");
}
/** The king acts for `seconds`, and the recording ends. */
async function act(
  seconds: number,
  end: "hold" | "open",
  failOf: RegExp | null = null,
): Promise<void> {
  director.seek(0);
  director.pick("king");
  director.act("record");
  await until("countdown");
  phone.run(3);
  if (state() === "countdown") phone.run(0.1);
  expect(state()).toBe("recording");
  phone.page.failOf = failOf;
  for (let i = 0; i < seconds; i++) {
    phone.run(1);
    phone.speak(i);
  }
  if (end === "open") return;
  director.take.press();
  phone.run(0.6);
  expect(state()).toBe("reviewing");
}
/** In AR and out again, with a new take of `seconds` in the scene. */
async function perform(seconds: number): Promise<void> {
  await enter();
  await act(seconds, "hold");
  director.act("keep");
  await until("kept");
  phone.leaveAr();
  await settled();
}
/** The same with a take that nobody decided about; gives its name. From its
 *  begin on the writes `failOf` matches fail. */
async function leaveUndecided(failOf?: RegExp): Promise<string> {
  await enter();
  await act(1, "open", failOf);
  phone.leaveAr();
  await settled();
  return document().draft!.takeId;
}
const takesOnDisk = async (sceneId: string): Promise<unknown[]> => {
  const file = await bed.disk.read(`${sceneId}/scene.json`);
  return (JSON.parse(await file!.text()) as { takes: unknown[] }).takes;
};

beforeEach(async () => {
  bed = theaterBed();
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("going to another scene", () => {
  it("shows that one alone, and the first one again as it was", async () => {
    await perform(2);
    const first = await hereId();
    const [take] = keptIds();
    await director.saveZip();
    expect(s().page.said).toMatch(/^Saved as/);
    await vi.waitFor(() => expect(s().page.lengths).not.toEqual({}));

    expect(await director.scenes.create()).toBe(true);
    expect(await listed()).toMatchObject([{ sceneId: first, open: "no" }]);
    expect(start().text).toBe("Nothing is recorded yet.");
    expect(document()).toMatchObject({ past: [], future: [], draft: null });
    expect(s().page).toMatchObject({
      busy: null,
      said: null,
      reason: null,
      lengths: {},
      takes: {},
      waiting: [],
    });

    await perform(1);
    const second = await hereId();
    const [other] = keptIds();
    expect(await director.scenes.open(first)).toBe(true);
    expect(keptIds()).toEqual([take]);
    expect(document()).toMatchObject({ past: [], future: [] });
    await vi.waitFor(() =>
      expect(s().page.lengths).toEqual({ [take!]: expect.any(Number) }),
    );
    expect(await listed()).toMatchObject([
      { sceneId: second, open: "no" },
      { sceneId: first, open: "here" },
    ]);
    // Each log is about its own scene.
    await settled();
    const log = async (sceneId: string): Promise<string> =>
      (await bed.disk.read(`${sceneId}/log.json`))!.text();
    expect(await log(first)).toContain(take);
    expect(await log(first)).not.toContain(other);
    expect(await log(second)).toContain(other);
    expect(await log(second)).not.toContain(take);
  });

  // Why this test matters: an undo that reaches into the scene before would
  // take a take out of a scene that nobody looks at.
  it("leaves nothing to undo from the one before", async () => {
    await perform(1);
    const first = await hereId();
    await director.scenes.create();
    await enter();
    director.act("undo");
    phone.leaveAr();
    await settled();
    expect(await takesOnDisk(first)).toMatchObject([{ status: "kept" }]);
  });

  it("lets a take wait where it was acted", async () => {
    const waiting = await leaveUndecided();
    const first = await hereId();
    await director.scenes.create();
    expect(document().draft).toBeNull();
    expect(await listed()).toMatchObject([{ sceneId: first, waiting: 1 }]);
    await director.scenes.open(first);
    expect(document().draft).toMatchObject({ takeId: waiting });
    expect(start().text).toContain("1 take waits for your decision");
  });

  // Why this test matters: a slow disk may still have the last Keep when AR
  // is over. That take belongs to the scene it was acted in.
  it("waits until a take that was just kept is stored", async () => {
    await enter();
    await act(1, "hold");
    const { takeId } = document().draft!;
    phone.page.holdOf = /write .*take\.json/;
    director.act("keep");
    await vi.waitFor(() =>
      expect(phone.page.steps.at(-1)).toMatch(/take\.json/),
    );
    phone.leaveAr();
    const first = await hereId();
    const going = director.scenes.create();
    await settled();
    expect(await hereId()).toBe(first);
    expect(s().page.busy).toBe("scenes");
    phone.page.holdOf = null;
    phone.page.release();
    expect(await going).toBe(true);
    expect(JSON.stringify(document())).not.toContain(takeId);
    await director.scenes.open(first);
    expect([...keptIds(), document().draft?.takeId]).toContain(takeId);
  });

  // Why this test matters: the page clears away folders in which nobody
  // spoke, and may be at it when the next scene is asked for.
  it("waits for what is cleared away", async () => {
    phone.page.die();
    const page = bed.page();
    const scene = await openLast(page);
    await record(scene, 1);
    await scene.flush();
    await scene.begin(startOf());
    page.die();
    phone = theaterPhone(bed.page());
    director = createTheaterDirector(phone.device, "");
    phone.page.holdOf = /remove/;
    await director.open();
    await vi.waitFor(() => expect(phone.page.steps.join()).toMatch(/remove/));
    const going = director.scenes.create();
    await settled();
    expect(s().page.busy).toBe("scenes");
    phone.page.holdOf = null;
    phone.page.release();
    expect(await going).toBe(true);
    expect(s().theater.session.isPurging).toBe(false);
    expect(logged(phone.page, "error")).toEqual([]);
    expect((await bed.disk.list(scene.sceneId)).folders).toHaveLength(1);
  });

  it("is nothing in AR, nor while something else runs", async () => {
    await perform(1);
    const first = await hereId();
    await director.scenes.create();
    await perform(1);
    const before = document();
    await enter();
    const steps = phone.page.steps.length;
    const file = new Blob(["x"]);
    const askAll = async (): Promise<unknown[]> => [
      await director.scenes.open(first),
      await director.scenes.create(),
      await director.scenes.openFile(file),
      director.scenes.rename("A play"),
    ];
    const NOTHING = [false, false, null, undefined];
    expect(await askAll()).toEqual(NOTHING);
    phone.leaveAr();
    await settled();

    let saved = (_isSaved: boolean): void => undefined;
    phone.device.handOver.mockReturnValueOnce(
      new Promise((resolve) => (saved = resolve)),
    );
    const saving = director.saveZip();
    expect(await askAll()).toEqual(NOTHING);
    saved(true);
    await saving;
    expect(start().text).toMatch(/^Saved as/);
    expect(document().scene).toBe(before.scene);
    const written = phone.page.steps.slice(steps).join();
    expect(written).not.toContain("scene.json");
    // AR does not begin while the page is on its way to a scene.
    const going = director.scenes.open(first);
    await director.start({} as HTMLElement);
    expect(state()).toBe("not-in-ar");
    expect(await going).toBe(true);
  });

  it("changes nothing when it is the one that is open", async () => {
    await perform(1);
    const before = document();
    expect(await director.scenes.open(await hereId())).toBe(true);
    expect(document()).toBe(before);
    expect(before.past).toHaveLength(1);

    await director.scenes.create();
    const empty = await bed.disk.list("");
    expect(await director.scenes.create()).toBe(true);
    expect((await bed.disk.list("")).folders).toEqual(empty.folders);
  });

  // Why this test matters: a scene that cannot be had is no reason to lose
  // the one that is there.
  it("stays where it is when the other one cannot be had, and says why", async () => {
    await perform(1);
    const first = await hereId();
    await director.scenes.create();
    await perform(1);
    const before = document();
    const tab = bed.page();
    const theirs = await tab.store.open(first);
    if (typeof theirs === "string") throw new Error(theirs);
    expect(await director.scenes.open(first)).toBe(false);
    expect(start()).toMatchObject({ isBad: true });
    expect(start().text).toMatch(/open in another tab/);
    expect(await listed()).toMatchObject([
      { open: "here" },
      { sceneId: first, open: "elsewhere" },
    ]);
    await theirs.remove();
    expect(await director.scenes.open(first)).toBe(false);
    expect(start().text).toMatch(/not on this phone any more/);
    expect(document()).toBe(before);
    expect(s().page).toMatchObject({ scene: { is: "open" }, busy: null });
  });

  // Why this test matters: what the disk has not taken is only in this page,
  // and would go with its scene.
  it("does not leave a take that is not on the disk", async () => {
    await perform(1);
    const waiting = await leaveUndecided(/write/);
    const first = await hereId();
    expect(await director.scenes.create()).toBe(false);
    expect(start().text).toMatch(/no room left/);
    expect(await hereId()).toBe(first);
    expect(document().draft?.takeId).toBe(waiting);

    phone.page.failOf = null;
    expect(await director.scenes.create()).toBe(true);
    expect(s().page.trouble).toBeNull();
    await director.scenes.open(first);
    expect(document().draft?.takeId).toBe(waiting);
  });

  it("begins in AR at the start of the scene", async () => {
    await perform(2);
    const first = await hereId();
    await director.scenes.create();
    await perform(3);
    director.seek(2);
    await director.scenes.open(first);
    await enter();
    expect(director.headS()).toBe(0);
  });

  it("leads out of a scene that another tab has", async () => {
    const mine = director;
    await perform(1);
    phone.page.failOf = null;
    const other = theaterPhone(bed.page());
    const second = createTheaterDirector(other.device, "");
    await second.open();
    expect(second.getState().page.scene.is).toBe("busy");
    expect(await second.scenes.create()).toBe(true);
    expect(second.getState().page.scene.is).toBe("open");
    expect(mine.getState().page.scene.is).toBe("open");
  });
});

describe("the list of the scenes", () => {
  it("says when it cannot be read, and is there the next time", async () => {
    phone.page.die();
    phone = theaterPhone(bed.page());
    phone.device.files.mockRejectedValue(new Error("no files here"));
    director = createTheaterDirector(phone.device, "");
    await director.open();
    expect(await director.scenes.list()).toBeNull();
    expect(s().page.reason).toMatch(/cannot be read/);
    expect(await director.scenes.create()).toBe(false);
    phone.device.files.mockResolvedValue(phone.page.files);
    expect(await director.scenes.list()).toEqual([]);
    await director.open();
    expect(s().page.scene.is).toBe("open");
  });

  it("has the name that was given to the scene, until it is taken away", async () => {
    director.scenes.rename("  The   king's\nday ");
    await settled();
    expect(await listed()).toMatchObject([{ name: "The king's day" }]);
    phone.page.die();
    await openPage();
    expect(document().scene.name).toBe("The king's day");
    director.scenes.rename(" ");
    await settled();
    expect(await listed()).toEqual([]);
  });
});

describe("a scene out of a file", () => {
  async function savedFile(): Promise<Blob> {
    await perform(2);
    await director.saveZip();
    return phone.files.at(-1)!.blob;
  }

  // Why this test matters: a copy has takes of the same names as its
  // original. What is heard and written must be that of the copy.
  it("stands beside the one that is open, and is opened by a tap", async () => {
    const file = await savedFile();
    const first = await hereId();
    const outcome = await director.scenes.openFile(file);
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
    expect(await hereId()).toBe(first);
    expect(s().page).toMatchObject({ busy: null, reason: null });
    const copy = (await listed()).find((one) => one.importedFrom === first)!;
    expect(await director.scenes.open(copy.sceneId)).toBe(true);
    await enter();
    const { takeId } = keptTakes(document().scene)[0]!;
    phone.page.reads.length = 0;
    director.playPause();
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    director.playPause();
    director.select(takeId);
    director.act("delete");
    phone.leaveAr();
    await settled();
    expect(await takesOnDisk(copy.sceneId)).toMatchObject([
      { status: "deleted" },
    ]);
    expect(await takesOnDisk(first)).toMatchObject([{ status: "kept" }]);
    const voices = await Promise.all(
      [first, copy.sceneId].map(async (sceneId) =>
        bytesOf((await bed.disk.read(`${sceneId}/${takeId}/voice-0.webm`))!),
      ),
    );
    expect(voices[1]).toEqual(voices[0]);
  });

  it("tells the page why there is none", async () => {
    const outcome = await director.scenes.openFile(new Blob(["a letter"]));
    expect(outcome).toEqual({ is: "refused", because: "no scene" });
    expect(s().page).toMatchObject({ busy: null, reason: null });
    const file = await savedFile();
    const calling = new AbortController();
    phone.page.holdOf = /write .*voice/;
    const opening = director.scenes.openFile(file, calling.signal);
    await vi.waitFor(() => expect(phone.page.steps.at(-1)).toMatch(/voice/));
    expect(s().page.busy).toBe("scenes");
    calling.abort();
    phone.page.release();
    expect(await opening).toEqual({ is: "called off" });
    expect(await listed()).toHaveLength(1);
    // A disk that is broken is said by the page itself.
    phone.page.holdOf = null;
    phone.page.unreadable = /take-start/;
    expect(await director.scenes.openFile(file)).toBeNull();
    expect(start().text).toBe("The file could not be opened. Try again.");
  });
});
