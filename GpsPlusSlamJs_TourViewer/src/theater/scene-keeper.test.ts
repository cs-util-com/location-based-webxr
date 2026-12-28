/**
 * Why these tests matter: a phone holds several scenes, and a page shows one.
 * Whatever belongs to the one before, its history, its takes, what was said
 * of it, must neither be seen in the next nor be written into it; and no take
 * may be lost on the way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bytesOf,
  openLast,
  record,
  startOf,
  storedScene,
  theaterBed,
  writeScene,
} from "../test-support/theater-bed";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { FakeRecorder } from "../test-support/theater-recorder";
import { keptTakes } from "../theater-document";
import { markNow } from "./last-copy";
import { playOf } from "./scene-folder";
import { dockView } from "./page-view";
import { startView } from "./start-view";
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
  // Where the takes are open, the first tap takes the figure at hand.
  if (state() === "takes") director.pick("king");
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
const takesOnDisk = async (sceneId: string) =>
  (await storedScene(bed.disk, sceneId)).takes;

/** What went wrong as far as any log says, of every scene and of this page. */
async function errors(): Promise<unknown[]> {
  await settled();
  await director.saveLog();
  const { folders } = await bed.disk.list("");
  const stored = folders.map((id) => bed.disk.read(`${id}/log.json`));
  const logs = [...(await Promise.all(stored)), phone.files.at(-1)!.blob];
  const texts = await Promise.all(
    logs.map((log) => log?.text() ?? Promise.resolve("")),
  );
  type Log = { pages: { entries: { kind: string }[] }[] };
  return texts
    .flatMap((text) => (text ? (JSON.parse(text) as Log).pages : []))
    .flatMap((page) => page.entries)
    .filter((entry) => entry.kind === "error");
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

  // Why this test matters: found by its files alone it would be another take
  // once something was moved.
  it("writes a take that waits into the play, as one that waits", async () => {
    const takeId = await leaveUndecided();
    const file = await bed.disk.read(`${await hereId()}/play.json`);
    const play = playOf(await file!.text(), () => undefined);
    expect(play.scene.takes).toEqual([]);
    expect(play.waiting).toEqual([document().draft]);
    expect(play.waiting).toMatchObject([{ takeId }]);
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
  // is over. That take belongs to the scene it was acted in, and what is asked
  // of the next scene about it fails.
  it.each(["read", "written"])(
    "waits until a take that was just kept is stored: it is %s",
    async (phase) => {
      await enter();
      await act(1, "hold");
      await settled();
      const { takeId } = document().draft!;
      const first = await hereId();
      let goOn = (): void => undefined;
      const { read } = phone.page.files;
      if (phase === "read") {
        const waits = new Promise<void>((resolve) => (goOn = resolve));
        phone.page.files.read = async (path) => {
          if (path.includes(takeId)) await waits;
          return read(path);
        };
      } else {
        phone.page.holdOf = /write .*play\.json/;
      }
      director.act("keep");
      phone.leaveAr();
      const going = director.scenes.create();
      await settled();
      expect((await bed.disk.list("")).folders).toEqual([first]);
      expect(s().page.busy).toBe("scenes");
      goOn();
      phone.page.holdOf = null;
      phone.page.release();
      expect(await going).toBe(true);
      expect(JSON.stringify(document())).not.toContain(takeId);
      // The Keep ended in the scene that it belongs to.
      await settled();
      expect(s().page.reason).toBeNull();
      expect(await errors()).toEqual([]);
      await director.scenes.open(first);
      expect([...keptIds(), document().draft?.takeId]).toContain(takeId);
    },
  );

  // Why this test matters: nothing of the scene is written while a Keep runs.
  // A name that was given then would be gone with the page.
  it.each([
    ["read", /^$/],
    ["written", /write .*play\.json/],
  ])("stores a name that is given while a take is %s", async (_, holdOf) => {
    await enter();
    await act(1, "hold");
    await settled();
    const { takeId } = document().draft!;
    const first = await hereId();
    let goOn = (): void => undefined;
    const { read } = phone.page.files;
    const isRead = holdOf.source === "^$";
    const waits = new Promise<void>((resolve) => (goOn = resolve));
    phone.page.files.read = async (path) => {
      if (isRead && path.includes(takeId)) await waits;
      return read(path);
    };
    phone.page.holdOf = holdOf;
    const before = phone.page.steps.length;
    director.act("keep");
    phone.leaveAr();
    await vi.waitFor(() => {
      const steps = phone.page.steps.slice(before);
      expect(isRead || steps.some((step) => holdOf.test(step))).toBe(true);
    });
    director.scenes.rename("A play");
    await settled();
    goOn();
    phone.page.holdOf = null;
    phone.page.release();
    expect(document().scene.name).toBe("A play");
    await vi.waitFor(async () => {
      const scene = await storedScene(bed.disk, first);
      expect(scene).toMatchObject({ name: "A play" });
    });
  });

  // Why this test matters: a take that is looked at again keeps where it was
  // put and where it was cut only in the play. Its files know neither.
  it("lets one wait as it was that came from the bin", async () => {
    await perform(2);
    const first = await hereId();
    phone.page.die();
    const scene = document().scene;
    const pin = { atS: 0.5, turn: 1, size: 2, nod: 0, roll: 0, lookAt: null };
    const binned = {
      ...scene.takes[0]!,
      status: "deleted" as const,
      lengthS: 1,
      pins: [{ ...pin, shift: [0, 1, 0] as const }],
    };
    await writeScene(bed.disk, first, { ...scene, takes: [binned] });
    await openPage();
    await enter();
    director.act("open bin");
    phone.leaveAr();
    const { status: _status, ...draft } = binned;
    expect(document().draft).toEqual(draft);

    // Nothing changes for whoever does not get the other scene.
    const before = document();
    expect(await director.scenes.open("0mjwai96t-gone")).toBe(false);
    expect(document()).toBe(before);

    expect(await director.scenes.create()).toBe(true);
    expect(await listed()).toMatchObject([
      { sceneId: first, waiting: 1, lanes: [{ takes: [{ lengthS: 1 }] }] },
    ]);
    expect(await director.scenes.open(first)).toBe(true);
    expect(document().draft).toEqual(draft);
    expect(document().scene.takes).toEqual([]);
  });

  it("lets one wait that was brought back after it was dropped in this page", async () => {
    const takeId = await leaveUndecided();
    const first = await hereId();
    await enter();
    director.act("watch");
    director.act("retake");
    expect(document().draft).toBeNull();
    director.act("bring back");
    expect(document().draft).toMatchObject({ takeId });
    phone.leaveAr();
    await director.scenes.create();
    await director.scenes.open(first);
    expect(document().draft).toMatchObject({ takeId });
    expect(document().scene.takes).toEqual([]);
  });

  // Why this test matters: a second way into a scene while the page is on its
  // way to one would find its own lock and say that another tab has it.
  it("is not disturbed when the page asks for its last scene again", async () => {
    await perform(1);
    phone.page.holdOf = /create .*play\.json/;
    const going = director.scenes.create();
    await vi.waitFor(() =>
      expect(phone.page.steps.at(-1)).toMatch(/create .*play\.json/),
    );
    await director.open();
    expect(s().page).toMatchObject({ scene: { is: "open" }, busy: "scenes" });
    phone.page.holdOf = null;
    phone.page.release();
    expect(await going).toBe(true);
    expect(s().page).toMatchObject({ scene: { is: "open" }, busy: null });
    expect(keptIds()).toEqual([]);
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
    expect(await errors()).toEqual([]);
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
    const NOTHING = [false, false, null, false];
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
    expect(written).not.toContain("play.json");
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

// Why these tests matter: a phone has scenes of other versions of the page. It
// must say what helps, or that nothing does, and not that one is broken.
it.each([
  ["newer", "play.json", 99, "Load the page again."],
  ["older", "scene.json", 1, "It cannot be opened any more."],
])("says that a scene is of a version that is %s", async (is, name, n, end) => {
  const other = "0mjwe5ig0-abcd";
  await bed.disk.write(`${other}/${name}`, `{"version":${n}}`);
  const first = s().page.sceneId;
  expect(await director.scenes.open(other)).toBe(false);
  expect(start().text).toBe(
    `This scene was made by ${is === "older" ? "an" : "a"} ${is} version of this page. ${end}`,
  );
  expect(s().page.sceneId).toBe(first);
});

// Why this test matters: a take is called what a file calls it. The page says
// before AR what lies behind a cut, also of this one.
it("measures a take whatever it is called", async () => {
  await perform(2);
  const first = await hereId();
  phone.page.die();
  const { scene } = document();
  const from = `${first}/${scene.takes[0]!.takeId}`;
  const takeId = "__proto__";
  for (const name of (await bed.disk.list(from)).files) {
    const file = await bed.disk.read(`${from}/${name}`);
    await bed.disk.write(`${first}/${takeId}/${name}`, file!);
  }
  await bed.disk.remove(from);
  const takes = [{ ...scene.takes[0]!, takeId }];
  await writeScene(bed.disk, first, { ...scene, takes });
  await openPage();
  await vi.waitFor(() =>
    expect(Object.keys(s().page.lengths)).toEqual([takeId]),
  );
});

// Why these tests matter: where a take was put and where it was cut is only in
// the scene. While somebody looks at one from the bin again it is in no list of
// the page, and a file that leaves it out makes it a take without either.
describe("a take from the bin that is looked at again", () => {
  const pin = { atS: 0.5, turn: 1, size: 2, nod: 0, roll: 0, lookAt: null };
  const LOOK = { lengthS: 1, pins: [{ ...pin, shift: [0, 1, 0] as const }] };

  /** A page with a kept take and two in the bin, of which the last one was cut
   *  and put elsewhere. */
  async function binned() {
    phone.leaveAr();
    phone.page.die();
    bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const kept = await record(scene, 2);
    const other = await record(scene, 2);
    const looked = { ...(await record(scene, 2)), ...LOOK };
    await scene.flush();
    await scene.saveScene({
      ...scene.scene,
      takes: [
        { ...kept, status: "kept" },
        { ...other, status: "deleted" },
        { ...looked, status: "deleted" },
      ],
    });
    page.die();
    await openPage();
    await enter();
    await settled();
    return {
      sceneId: scene.sceneId,
      keptId: kept.takeId,
      otherId: other.takeId,
      takeId: looked.takeId,
    };
  }
  const lookAgain = (takeId: string): void => {
    director.act("open bin");
    expect(document().draft).toMatchObject({ takeId, ...LOOK });
  };
  const foldersOf = async (sceneId: string): Promise<string[]> =>
    [...(await bed.disk.list(sceneId)).folders].sort();
  const entriesOf = (takeId: string) =>
    document().scene.takes.filter((take) => take.takeId === takeId);

  /** Does `way` once for each change of the disk in it, and the page is gone
   *  before that one; `then` looks at the next page. */
  async function endedAnywhere(
    way: (takeId: string) => Promise<void>,
    then: (made: Awaited<ReturnType<typeof binned>>, at: string) => unknown,
  ): Promise<void> {
    await binned();
    const first = phone.page.steps.length;
    const { takeId } = document().scene.takes[2]!;
    await way(takeId);
    await settled();
    const steps = phone.page.steps.slice(first);
    expect(steps.length).toBeGreaterThan(3);
    for (let n = 0; n <= steps.length; n++) {
      const made = await binned();
      phone.page.dieAt = phone.page.steps.length + n;
      await way(made.takeId);
      await settled();
      phone.page.die();
      await openPage();
      await settled();
      await then(made, `died before ${steps[n]}`);
    }
  }

  it("is in the bin, waits or is kept, whole, wherever the page ends before Keep", async () => {
    const ends = { bin: 0, waits: 0, kept: 0 };
    await endedAnywhere(
      async (takeId) => {
        lookAgain(takeId);
        await settled();
        director.act("keep");
      },
      async ({ takeId, sceneId }, at) => {
        expect(s().page.waiting, at).toEqual([]);
        const { draft } = document();
        const waits = draft === null ? [] : [draft];
        expect([...entriesOf(takeId), ...waits], at).toMatchObject([
          { takeId, ...LOOK },
        ]);
        expect(await foldersOf(sceneId), at).toHaveLength(3);
        const isKept = keptIds().includes(takeId);
        ends[draft ? "waits" : isKept ? "kept" : "bin"] += 1;
        if (isKept) return;
        await enter();
        if (draft) director.act("watch");
        else lookAgain(takeId);
        director.act("keep");
        await until("kept");
        expect(keptIds(), at).toEqual([takeId]);
        expect(entriesOf(takeId), at).toMatchObject([LOOK]);
      },
    );
    expect(Math.min(...Object.values(ends))).toBeGreaterThan(0);
  }, 60_000);

  it("waits, is in the bin or gone, wherever the page ends before it is deleted", async () => {
    const ends = { waits: 0, bin: 0, gone: 0 };
    await endedAnywhere(
      async (takeId) => {
        lookAgain(takeId);
        await settled();
        director.act("retake");
        phone.leaveAr();
        await settled();
        director.ask("bin");
        await director.confirm();
      },
      async ({ takeId, sceneId, keptId }, at) => {
        expect(s().page.waiting, at).toEqual([]);
        expect(keptIds(), at).toEqual([keptId]);
        const { draft, scene } = document();
        const all = [...scene.takes, ...(draft ? [draft] : [])];
        const named = all.map((take) => take.takeId);
        for (const folder of await foldersOf(sceneId)) {
          expect(named, at).toContain(folder);
        }
        const own = all.filter((take) => take.takeId === takeId);
        expect(own, at).toMatchObject(own.length > 0 ? [LOOK] : []);
        ends[draft ? "waits" : own.length > 0 ? "bin" : "gone"] += 1;
      },
    );
    expect(Math.min(...Object.values(ends))).toBeGreaterThan(0);
  }, 60_000);

  // Why this test matters: the bin is emptied of what nobody looks at. This
  // one waits for a decision, and its voice is its only one.
  it("stays when the bin is emptied", async () => {
    const { takeId, sceneId, keptId, otherId } = await binned();
    lookAgain(takeId);
    phone.leaveAr();
    await settled();
    director.ask("bin");
    await director.confirm();
    expect(start().text).toBe("The bin is empty.");
    expect(document().draft).toMatchObject({ takeId, ...LOOK });
    expect(await foldersOf(sceneId)).toEqual([keptId, takeId].sort());
    phone.page.die();
    await openPage();
    expect(document().draft).toMatchObject({ takeId, ...LOOK });
    expect([...entriesOf(otherId), ...entriesOf(takeId)]).toEqual([]);
    await enter();
    director.act("watch");
    director.act("keep");
    await until("kept");
  });

  // Why this test matters: the page still asks about it, and the file must not
  // say anything else.
  it.each(["fails", "outlives AR"])(
    "waits in the file when its Keep %s",
    async (what) => {
      const { takeId, sceneId } = await binned();
      lookAgain(takeId);
      await settled();
      if (what === "fails") phone.page.failOf = /write .*play\.json/;
      else phone.page.holdOf = /write .*play\.json/;
      director.act("keep");
      await settled();
      if (what === "fails") {
        await until("reviewing");
        phone.page.failOf = null;
        phone.leaveAr();
        await director.writeAgain();
      } else {
        phone.leaveAr();
        phone.page.release();
      }
      await settled();
      expect(document().draft).toMatchObject({ takeId, ...LOOK });
      expect(await takesOnDisk(sceneId)).toHaveLength(2);
      phone.page.die();
      await openPage();
      expect(document().draft).toMatchObject({ takeId, ...LOOK });
    },
  );

  it("is written once when it is kept", async () => {
    const { takeId } = await binned();
    lookAgain(takeId);
    await settled();
    const before = phone.page.steps.length;
    director.act("keep");
    await until("kept");
    await settled();
    const steps = phone.page.steps.slice(before);
    const writes = steps.filter((step) => /^write .*play\.json$/.test(step));
    expect(writes).toHaveLength(1);
  });

  // Why this test matters: what is in the bin stays out of a file that is
  // handed on, and this one is there on the disk. The page says that it waits.
  it("is handed over as one that waits", async () => {
    const { takeId, otherId } = await binned();
    lookAgain(takeId);
    phone.leaveAr();
    await director.saveZip();
    const other = theaterBed().page();
    const file = phone.files[0]!.blob;
    const outcome = await other.store.importFile(file);
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
    const { found, scene } = await openLast(other);
    expect(found).toMatchObject([{ takeId, ...LOOK }]);
    expect(scene.takes).toHaveLength(1);
    expect(JSON.stringify([found, scene])).not.toContain(otherId);
  });
});

// Why these tests matter: somebody who was taken out comes back only by a take
// that is kept. A page that ends while a person only looks at one, and a file
// that is given away then, must not have decided that for them.
describe("a take from the bin of somebody who was taken out", () => {
  /** The king's only take is looked at again, and he is out. */
  async function looksAtKing() {
    await perform(1);
    const sceneId = await hereId();
    const { actors, takes, ...rest } = await storedScene(bed.disk, sceneId);
    phone.page.die();
    await writeScene(bed.disk, sceneId, {
      ...rest,
      actors: actors.filter((one) => one.actorId !== "king"),
      removed: [{ ...actors[0]!, place: 0 }],
      takes: takes.map((take) => ({ ...take, status: "deleted" })),
    });
    await openPage();
    await enter();
    expect(document().scene.actors.map((o) => o.actorId)).not.toContain("king");
    director.act("open bin");
    expect(state()).toBe("reviewing");
    expect(document().scene.actors[0]?.actorId).toBe("king");
    await settled();
    return sceneId;
  }
  const OUT = { actors: [{ actorId: "jester" }, { actorId: "squirrel" }] };

  it("leaves them out when the page ends, until it is kept", async () => {
    const sceneId = await looksAtKing();
    phone.page.die();
    expect(await storedScene(bed.disk, sceneId)).toMatchObject({
      ...OUT,
      removed: [{ actorId: "king", place: 0 }],
    });
    await openPage();
    await enter();
    expect(state()).toBe("recovering");
    director.act("discard");
    expect(state()).toBe("choosing");
    await settled();
    expect(await storedScene(bed.disk, sceneId)).toMatchObject(OUT);
    director.act("open bin");
    director.act("keep");
    await until("kept");
    const { actors, removed } = await storedScene(bed.disk, sceneId);
    expect(actors[0]?.actorId).toBe("king");
    expect(removed).toBeUndefined();
  });

  it("leaves them out in a file that is handed over", async () => {
    await looksAtKing();
    phone.leaveAr();
    await director.saveZip();
    const other = theaterBed().page();
    await other.store.importFile(phone.files[0]!.blob);
    const { found, scene } = await openLast(other);
    expect(scene).toMatchObject(OUT);
    expect(found).toMatchObject([{ actorId: "king" }]);
    // It is a copy of this scene, also for the next page.
    const { copy } = s().page;
    phone.page.die();
    await openPage();
    expect(markNow(s())).toBe(copy!.of);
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
    expect(s().page.unlisted).toBe("failed");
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

  // Why this test matters: trying again helps nobody whose browser cannot do
  // it at all.
  it("is nothing for a browser without locks, which is told", async () => {
    const file = await savedFile();
    phone.page.die();
    phone = theaterPhone(bed.page());
    const device = { ...phone.device, locks: undefined };
    director = createTheaterDirector(device, "");
    await director.open();
    expect(await director.scenes.openFile(file)).toBeNull();
    expect(s().page.reason).toBe(
      "This browser cannot take in a scene: it cannot tell whether one is open in another tab.",
    );
    expect(await director.scenes.create()).toBe(false);
    expect(s().page.reason).toBe(
      "This browser cannot tell whether the scene is open in another tab.",
    );
    expect((await bed.disk.list("")).folders).toHaveLength(1);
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

describe("a folder that holds no take of the scene", () => {
  const later = '{"version":2}';
  // Why this test matters: this is all that the page ever deletes unasked. One
  // case more is somebody's voice, one less is a word about a recording that
  // is gone.
  it.each<[string, Record<string, string>, boolean]>([
    ["no start and a voice", { "voice-0.webm": "abc" }, false],
    ["an empty start", { "take-start.json": "" }, false],
    [
      "an empty start and a voice",
      { "take-start.json": "", "voice-0.webm": "abc" },
      true,
    ],
    ["a torn start", { "take-start.json": '{"version":1,"ac' }, true],
    ["a later start", { "take-start.json": later }, true],
    [
      "a later start and a voice",
      { "take-start.json": later, "voice-0.webm": "abc" },
      true,
    ],
  ])("and has %s is deleted or stays", async (_name, files, stays) => {
    const sceneId = s().page.sceneId!;
    phone.page.die();
    for (const [name, text] of Object.entries(files)) {
      await bed.disk.write(`${sceneId}/0abc/${name}`, text);
    }
    await openPage();
    await settled();
    const { folders } = await bed.disk.list(sceneId);
    expect(folders).toEqual(stays ? ["0abc"] : []);
    expect(s().page.unusable).toEqual(folders);
  });

  it("stays while the disk does not give its start", async () => {
    const takeId = await leaveUndecided();
    const sceneId = s().page.sceneId!;
    phone.page.die();
    phone = theaterPhone(bed.page());
    phone.page.unreadable = /take-start/;
    director = createTheaterDirector(phone.device, "");
    await director.open();
    await settled();
    expect(s().page.unusable).toEqual([takeId]);
    const { files } = await bed.disk.list(`${sceneId}/${takeId}`);
    expect(files).toContain("voice-0.webm");
  });
});

describe("a scene of which only a file is left that holds none", () => {
  beforeEach(async () => {
    const sceneId = s().page.sceneId!;
    phone.page.die();
    await bed.disk.write(`${sceneId}/play.json`, "{");
    await openPage();
  });

  // Why this test matters: it cannot be played, and it is on the phone for
  // good when there is no button for it.
  it("can be deleted, by an answer to a question that says what goes", async () => {
    const [entry] = await listed();
    expect(entry).toMatchObject({ unusable: 1, refused: 1, lanes: [] });
    expect(start().card.notes).toEqual([
      "1 scene file cannot be read here. The saved file holds it.",
    ]);
    expect(start().deletes.map(({ asks }) => asks)).toEqual(["scene"]);
    director.ask("scene");
    expect(start().question?.text).toBe(
      "This deletes the whole scene: 1 scene file that cannot be read here. This cannot be undone.",
    );
    expect(start().question?.zip?.label).toBe("Save a copy first");
    await director.confirm();
    expect(await listed()).toEqual([]);
  });

  it("can be saved, and is there again on another phone", async () => {
    expect(start().zipNote).toBe(
      "It holds 1 scene file that cannot be read here.",
    );
    await director.saveZip();
    const other = theaterBed().page();
    const outcome = await other.store.importFile(phone.files[0]!.blob);
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
    expect(await other.store.list()).toMatchObject([{ refused: 1 }]);
  });
});

describe("the file of a scene", () => {
  // Why this test matters: the page says that it is saved, and somebody
  // deletes the scene then. This file is no copy of it.
  it("is told to be none that can be opened again, whose take is not whole", async () => {
    await perform(2);
    const [takeId] = keptIds();
    await bed.disk.remove(`${await hereId()}/${takeId}/voice-0.webm`);
    const words =
      /^Saved as .*theater-.*\.zip\. Not every take of the King is whole, so this file cannot be opened again\.$/;
    await director.saveZip();
    expect(start().text).toMatch(words);
    expect(phone.files).toHaveLength(1);

    await enter();
    director.act("export");
    await until("exported");
    expect(phone.files).toHaveLength(2);
    const dock = () => dockView(s(), 0);
    expect(dock()).toMatchObject({ isBad: true });
    expect(dock().text).toMatch(words);
    director.act("done");
    expect(dock().text).not.toMatch(words);
  });

  // Why this test matters: the question before a scene is deleted asks for no
  // copy once there is one. A drawing cannot be made again either.
  it("is no copy when a picture is not in it, which is told", async () => {
    const sceneId = s().page.sceneId!;
    phone.page.die();
    const actorOf = (id: string) => ({
      ...{ actorId: id, libraryId: `own:${id}`, name: id },
    });
    const figureOf = (figureId: string) => ({
      ...{ figureId, heightM: 1, crownTop: 0, neck: 0.3 },
    });
    const drawn = async (...ids: string[]) => {
      await writeScene(bed.disk, sceneId, {
        ...{ takes: [], actors: ids.map(actorOf) },
        figures: ids.map(figureOf),
      });
      await openPage();
      await director.saveZip();
      return s().page;
    };
    const one = await drawn("ada");
    expect(one.said).toMatch(
      / The picture of 1 figure is not in it, for it is missing or cannot be read here\.$/,
    );
    expect(one.copy).toBeNull();
    phone.page.die();
    const two = await drawn("ada", "bob");
    expect(two.said).toMatch(
      / The pictures of 2 figures are not in it, for they are missing or cannot be read here\.$/,
    );
    phone.page.die();
    for (const id of ["ada", "bob"]) {
      await bed.disk.write(`${sceneId}/figure-${id}.png`, "drawn");
    }
    const whole = await drawn("ada", "bob");
    expect(whole.said).not.toContain("picture");
    expect(whole.copy).not.toBeNull();
  });

  // Why this test matters: the recorder gives its last second after AR has
  // ended, and the button is there at once.
  it("has the end of a take that AR cut off", async () => {
    await enter();
    await act(1, "open");
    const recorder = FakeRecorder.last;
    recorder.isDead = true;
    phone.leaveAr();
    const saving = director.saveZip();
    await settled();
    recorder.slice([7, 7]);
    recorder.dispatchEvent(new Event("stop"));
    await saving;
    const other = theaterBed().page();
    const outcome = await other.store.importFile(phone.files[0]!.blob);
    expect(outcome).toMatchObject({ is: "imported" });
    const [folder] = (await other.files.list("")).folders;
    const [take] = (await other.files.list(folder!)).folders;
    const { files } = await other.files.list(`${folder}/${take}`);
    expect(files).toContain("voice-1.webm");
  });
});

describe("the last copy of a scene", () => {
  const isCurrent = () => s().page.copy?.of === markNow(s());

  // Why this test matters: a person deletes a scene because there is a copy.
  // Whether that one still is a copy has to be known tomorrow, too.
  it("is known by the next page, and that something changed since", async () => {
    await perform(1);
    expect(s().page.copy).toBeNull();
    await director.saveZip();
    const { copy } = s().page;
    expect(isCurrent()).toBe(true);
    await settled();
    phone.page.die();
    await openPage();
    expect(s().page.copy).toEqual(copy);
    expect(isCurrent()).toBe(true);

    director.scenes.rename("The nut");
    expect(isCurrent()).toBe(false);
    await settled();
    phone.page.die();
    await openPage();
    expect(s().page.copy).toEqual(copy);
    expect(isCurrent()).toBe(false);
  });

  // Why this test matters: what lies in the bin is not in the copy, so that
  // emptying it makes the copy no worse.
  it("stays current when the bin is emptied", async () => {
    await perform(1);
    await enter();
    await act(1, "hold");
    director.act("discard");
    phone.leaveAr();
    await director.saveZip();
    director.ask("bin");
    await director.confirm();
    expect(document().scene.takes).toHaveLength(1);
    expect(isCurrent()).toBe(true);
  });

  it("is of one that left the page and can be opened again", async () => {
    await perform(1);
    phone.device.handOver.mockResolvedValueOnce(false);
    await director.saveZip();
    expect(s().page.copy).toBeNull();
    const [takeId] = keptIds();
    await bed.disk.remove(`${await hereId()}/${takeId}/voice-0.webm`);
    await director.saveZip();
    expect(s().page.said).toMatch(/cannot be opened again/);
    expect(s().page.copy).toBeNull();
    const { files } = await bed.disk.list(await hereId());
    expect(files).not.toContain("last-copy.json");
  });

  // Why this test matters: the question before a scene is deleted asks no more
  // for a copy once there is one. This one would not bring everything back.
  it("is none when a recording in it cannot be opened from it", async () => {
    await perform(1);
    const sceneId = await hereId();
    phone.page.die();
    const lose = async (takeId: string) => {
      const folder = `${sceneId}/${takeId}`;
      await bed.disk.write(`${folder}/take-start.json`, '{"version":2}');
      await bed.disk.write(`${folder}/voice-0.webm`, "abc");
    };
    await lose("0abc");
    await openPage();
    await director.saveZip();
    const one =
      / It holds what is there of 1 recording that cannot be read here, but that cannot be opened from it\.$/;
    expect(s().page.said).toMatch(one);
    expect(s().page.copy).toBeNull();
    const { files } = await bed.disk.list(sceneId);
    expect(files).not.toContain("last-copy.json");
    await enter();
    director.act("export");
    await until("exported");
    expect(dockView(s(), 0).text).toMatch(one);
    phone.leaveAr();

    phone.page.die();
    await lose("0abd");
    await openPage();
    await director.saveZip();
    expect(s().page.said).toMatch(
      / of 2 recordings that cannot be read here, but they cannot be opened from it\.$/,
    );
  });

  it("is one when the disk gives the recording after all", async () => {
    await leaveUndecided();
    phone.page.die();
    phone = theaterPhone(bed.page());
    phone.page.unreadable = /take-start/;
    director = createTheaterDirector(phone.device, "");
    await director.open();
    expect(s().page.unusable).toHaveLength(1);
    phone.page.unreadable = null;
    await director.saveZip();
    expect(s().page.said).toMatch(/^Saved as [^ ]+\.zip\.$/);
    expect(s().page.copy).not.toBeNull();
  });

  // Why this test matters: this recording is in no copy, and deleting the scene
  // is the end of it. That the disk did not give it once is no reason to be
  // silent about it.
  it.each([
    ["is in the play", undefined],
    ["no write of the scene has yet", /play/],
  ])(
    "is none of a take that cannot be read and that %s",
    async (_name, failOf) => {
      await perform(1);
      await director.saveZip();
      const takeId = await leaveUndecided(failOf);
      const first = s().page.sceneId!;
      const play = await bed.disk.read(`${first}/play.json`);
      expect((await play!.text()).includes(takeId)).toBe(failOf === undefined);
      phone.page.die();
      phone = theaterPhone(bed.page());
      phone.page.unreadable = new RegExp(`${takeId}/voice-0`);
      director = createTheaterDirector(phone.device, "");
      await director.open();
      await listed();
      expect(s().page.unusable).toEqual([takeId]);
      expect(start().card.copy?.words).toMatch(/Changed since/);
      director.ask("scene");
      expect(start().question?.copied).toMatch(/Changed since/);
      expect(start().question?.zip?.label).toBe("Save a copy first");

      // It is no loss any more once the person has it deleted.
      director.ask("lost");
      await director.confirm();
      expect(s().page.unusable).toEqual([]);
      expect(isCurrent()).toBe(true);
    },
  );

  it("does not miss a take without a voice that was cleared away", async () => {
    await perform(1);
    await director.saveZip();
    const takeId = await leaveUndecided();
    const folder = `${await hereId()}/${takeId}`;
    phone.page.die();
    await bed.disk.remove(`${folder}/voice-0.webm`);
    await openPage();
    await settled();
    expect((await bed.disk.list(folder)).files).toEqual([]);
    expect(isCurrent()).toBe(true);
  });

  it("is not measured by what cannot be read in another scene", async () => {
    const takeId = await leaveUndecided();
    phone.page.die();
    phone = theaterPhone(bed.page());
    phone.page.unreadable = new RegExp(`${takeId}/voice-0`);
    director = createTheaterDirector(phone.device, "");
    await director.open();
    await director.scenes.create();
    const empty = markNow(s());
    phone.page.die();
    await openPage();
    expect(s().page.unusable).toEqual([]);
    expect(document().draft).toBeNull();
    expect(markNow(s())).toBe(empty);
  });

  // Why this test matters: the note is about this phone. In the file it would
  // say of a scene on another phone that there is a copy of it.
  it("is not in the file, and belongs to one scene", async () => {
    await perform(1);
    await director.saveZip();
    await settled();
    await director.saveZip();
    const [first, second] = phone.files;
    const at = first!.name.slice(0, 10);
    expect(second!.name.slice(0, 10)).toBe(at);
    expect(await second!.blob.text()).not.toContain("last-copy");
    const outcome = await director.scenes.openFile(second!.blob);
    if (outcome?.is !== "imported") throw new Error("not imported");
    await director.scenes.open(outcome.sceneId);
    expect(s().page.copy).toBeNull();
  });

  // Why this test matters: a scene in which there is nothing is not kept, and
  // what the page noted beside it is nothing that anybody would miss.
  it("makes no scene of an empty one", async () => {
    await perform(1);
    await director.saveZip();
    await enter();
    director.select(keptIds()[0]!);
    director.act("delete");
    phone.leaveAr();
    await settled();
    director.ask("bin");
    await director.confirm();
    const [sceneId] = (await bed.disk.list("")).folders;
    expect(await bed.disk.read(`${sceneId}/last-copy.json`)).not.toBeNull();
    expect(await listed()).toEqual([]);
  });

  // Why this test matters: a full disk is told as a recording that is lost.
  // Without the note none is.
  it("is no trouble when it cannot be noted", async () => {
    await perform(1);
    phone.page.failOf = /last-copy/;
    await director.saveZip();
    await settled();
    expect(s().page).toMatchObject({ trouble: null, reason: null });
    expect(s().page.said).toMatch(/^Saved as/);
    phone.page.die();
    await openPage();
    expect(s().page.copy).toBeNull();
    expect(s().page.scene.is).toBe("open");
  });
});
