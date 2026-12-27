/**
 * Why these tests matter: the page goes from one scene to another while the
 * last one may still be on its way to the disk. A person who looks into
 * another scene must find every take of both, whatever ends the page and
 * whatever the disk refuses.
 */
import { describe, expect, it } from "vitest";
import {
  logged,
  openLast,
  playedOf,
  record,
  refusing,
  startOf,
  theaterBed,
  voiceOf,
  withTake,
  type TheaterPage,
} from "../test-support/theater-bed";
import { NEW_SCENE, type NewTake } from "../theater-document";
import type { HeldScene } from "./scene-store";

/** `opening`, which has to give a scene. */
async function opened(
  opening: Promise<HeldScene | string>,
): Promise<HeldScene> {
  const scene = await opening;
  if (typeof scene === "string") throw new Error(`the scene is ${scene}`);
  return scene;
}

/** A take of two seconds that is kept and saved. */
async function keptIn(scene: HeldScene): Promise<NewTake> {
  const take = await record(scene, 2);
  await scene.save(take.takeId);
  await scene.saveScene(withTake(scene.scene, take));
  return take;
}

/** Two scenes with a take each; the page has the older one, where another
 *  take and the scene that names it are held only in memory. */
async function between() {
  const bed = theaterBed();
  const first = bed.page();
  const older = await openLast(first);
  const kept = await keptIn(older);
  const newer = await opened(first.store.openNew(older));
  const other = await keptIn(newer);
  first.die();

  const page = bed.page();
  const from = await opened(page.store.open(older.sceneId));
  page.failOf = /write .*(pose|voice|take\.json|play\.json)/;
  const late = await record(from, 2, { startS: 30 });
  const scene = withTake(from.scene, late);
  await from.save(late.takeId).catch(() => null);
  await from.saveScene(scene).catch(() => null);
  page.failOf = null;
  page.steps.length = 0;
  return { bed, page, from, to: newer.sceneId, kept, late, other };
}
type Between = Awaited<ReturnType<typeof between>>;

/** `takes`, and no other, can be played in the scene. */
async function expectTakes(
  scene: HeldScene,
  takes: readonly NewTake[],
): Promise<void> {
  expect(scene.scene.takes).toEqual(
    takes.map((take) => ({ ...take, status: "kept" })),
  );
  expect([...scene.found, ...scene.unusable]).toEqual([]);
  for (const { takeId } of takes) {
    expect(await playedOf(await scene.read(takeId))).toMatchObject({
      isWhole: true,
      voice: voiceOf(2),
    });
  }
}

const foldersOf = async ({ bed }: Pick<Between, "bed">): Promise<string[]> => [
  ...(await bed.disk.list("")).folders,
];

describe("opening another scene", () => {
  // Why this test matters: the page lets go of the scene, and with it of
  // everything it still held in memory.
  it("writes all of the last one first, and lets go of it then", async () => {
    const all = await between();
    const { page, from, to } = all;
    const next = await opened(page.store.open(to, from));
    await expectTakes(next, [all.other]);
    const tab = all.bed.page();
    expect(await tab.store.open(to)).toBe("busy");
    const back = await opened(tab.store.open(from.sceneId));
    await expectTakes(back, [all.kept, all.late]);
    // Nobody writes into it any more from here.
    await expect(from.saveScene(NEW_SCENE)).rejects.toThrow("closed");
    await expect(from.saveLog("late")).rejects.toThrow("closed");
  });

  // Why this test matters: a phone can go off at any moment of it.
  it("loses no take of either, whenever the page is gone", async () => {
    const complete = await between();
    await opened(complete.page.store.open(complete.to, complete.from));
    const steps = complete.page.steps.length;
    expect(steps).toBeGreaterThan(3);
    for (let dieAt = 0; dieAt <= steps; dieAt++) {
      const all = await between();
      all.page.dieAt = dieAt;
      await all.page.store.open(all.to, all.from).catch(() => null);
      all.page.die();
      const next = all.bed.page();
      const last = await openLast(next);
      expect([all.from.sceneId, all.to]).toContain(last.sceneId);
      await expectTakes(await opened(next.store.open(all.to, last)), [
        all.other,
      ]);
      const back = await opened(all.bed.page().store.open(all.from.sceneId));
      // What was only in memory is there as far as the disk had taken it, and
      // what is there is offered.
      const [first, ...more] = back.scene.takes;
      expect(first?.takeId).toBe(all.kept.takeId);
      expect(more.length).toBeLessThanOrEqual(1);
      if (dieAt === steps) await expectTakes(back, [all.kept, all.late]);
    }
  });

  // Why this test matters: a full disk is the likeliest reason why something
  // is still in memory. The person goes on in the scene they have.
  it("stays with the last one as it is when the disk refuses a step", async () => {
    const complete = await between();
    await opened(complete.page.store.open(complete.to, complete.from));
    const outcomes: string[] = [];
    for (const step of complete.page.steps.keys()) {
      const all = await between();
      const { page, from, to } = all;
      page.failOf = refusing(step);
      const next = await page.store.open(to, from).catch(() => null);
      page.failOf = null;
      outcomes.push(next === null ? "stays" : "goes over");
      if (next !== null) {
        await expectTakes(await opened(Promise.resolve(next)), [all.other]);
        continue;
      }
      // The other one is free, and this one goes on.
      await opened(all.bed.page().store.open(to));
      await from.flush();
      await from.leave();
      await expectTakes(await opened(all.bed.page().store.open(from.sceneId)), [
        all.kept,
        all.late,
      ]);
    }
    // Only which scene was last may stay unwritten.
    expect(outcomes.at(-1)).toBe("goes over");
    expect(outcomes[0]).toBe("stays");
  });

  // Why this test matters: a person taps a scene that another tab has, or
  // that it deleted a moment ago. They must not lose the one they have.
  it("stays with the last one when the other is taken or gone", async () => {
    const all = await between();
    const { bed, page, from, to } = all;
    const tab = bed.page();
    const theirs = await opened(tab.store.open(to));
    expect(await page.store.open(to, from)).toBe("busy");
    await theirs.remove();
    expect(await page.store.open(to, from)).toBe("gone");
    expect(await page.store.open("../elsewhere", from)).toBe("gone");
    expect(await tab.store.open(from.sceneId)).toBe("busy");
    await from.saveScene(from.scene);
    expect(await foldersOf(all)).toEqual([from.sceneId]);
  });

  // Why this test matters: the disk gives the other one only halfway. The page
  // must not stand there without any.
  it("stays with the last one when the other cannot be read", async () => {
    const { bed, page, from, to } = await between();
    page.unreadable = new RegExp(`^${to}/play.json`);
    await expect(page.store.open(to, from)).rejects.toThrow("bad sector");
    await opened(bed.page().store.open(to));
    await from.saveScene(from.scene);
  });

  it("is the same one when it is open already", async () => {
    const { page, from } = await between();
    expect(await page.store.open(from.sceneId, from)).toBe(from);
    expect(page.steps).toEqual([]);
  });

  // Why this test matters: a take that runs is still in the recorder.
  it("does not begin while a take runs", async () => {
    const { page, from, to } = await between();
    const live = await from.begin(startOf({ startS: 90 }));
    await expect(page.store.open(to, from)).rejects.toThrow("still runs");
    await expect(page.store.openNew(from)).rejects.toThrow("still runs");
    await live.cancel();
    await opened(page.store.open(to, from));
  });
});

describe("a new scene", () => {
  // Why this test matters: whoever taps New twice, or opens the page and
  // looks into another scene, would get a list full of scenes without a take.
  it("is not made beside an empty one, and an empty one is not left", async () => {
    const all = await between();
    const { page, from, to } = all;
    const fresh = await opened(page.store.openNew(from));
    await expectTakes(fresh, []);
    expect(await page.store.openNew(fresh)).toBe(fresh);
    expect(await foldersOf(all)).toHaveLength(3);
    await opened(page.store.open(to, fresh));
    expect(await foldersOf(all)).toEqual([from.sceneId, to]);
  });

  // Why this test matters: what is no take yet, or no take any more, can be
  // all a person has of an evening.
  it("is made beside one with a name, a take that waits or a bin", async () => {
    const fill: ((scene: HeldScene) => Promise<unknown>)[] = [
      (scene) => scene.saveScene({ ...NEW_SCENE, name: "A play" }),
      async (scene) => scene.save((await record(scene, 1)).takeId),
      async (scene) =>
        scene.saveScene(
          withTake(scene.scene, await record(scene, 1), "deleted"),
        ),
    ];
    for (const one of fill) {
      const bed = theaterBed();
      const { store } = bed.page();
      const scene = await opened(store.openLast());
      await one(scene);
      const fresh = await opened(store.openNew(scene));
      expect(fresh.sceneId).not.toBe(scene.sceneId);
      const back = await opened(store.open(scene.sceneId, fresh));
      expect(await foldersOf({ bed })).toEqual([back.sceneId]);
    }
  });

  // Why this test matters: a play can come with its figures and its text and
  // nothing recorded yet. The page that is only opened to look at it would
  // delete it on leaving.
  it("is made beside one that has only a cast or a script", async () => {
    const [king] = NEW_SCENE.actors;
    const lines = [{ id: "l", actorId: "king", text: "Hello" }];
    for (const edit of [
      { actors: [king!] },
      { actors: NEW_SCENE.actors.map((one) => ({ ...one, name: "Ada" })) },
      { parts: [{ lines }] },
    ]) {
      const bed = theaterBed();
      const { store } = bed.page();
      const scene = await opened(store.openLast());
      const play = { ...NEW_SCENE, ...edit };
      await scene.saveScene(play);
      const fresh = await opened(store.openNew(scene));
      expect(fresh.sceneId).not.toBe(scene.sceneId);
      expect(await store.list()).toMatchObject([
        { sceneId: scene.sceneId, lanes: [] },
      ]);
      const back = await opened(store.open(scene.sceneId, fresh));
      expect(back.scene).toEqual(play);
      await back.leave();
      expect(await foldersOf({ bed })).toEqual([scene.sceneId]);
    }
  });

  // Why this test matters: whoever empties the bin still has the voice they
  // made for the king. A scene that went with it would never come back.
  it("is made beside one of which only the settings are left", async () => {
    const pin = { atS: 1, turn: 0, size: 1, nod: 0, roll: 0, lookAt: null };
    const edits = [
      { voice: { pitch: 6, size: 3, sizeTouched: false } },
      { movement: { upright: false } },
      {
        base: { ...pin, takeId: "0abc", shift: [1, 0, 0], around: [0, 0, 0] },
      },
    ] as const;
    for (const edit of edits) {
      const bed = theaterBed();
      const { store } = bed.page();
      const scene = await opened(store.openLast());
      const [king, ...others] = NEW_SCENE.actors;
      const actors = [{ ...king!, ...edit }, ...others] as const;
      await scene.saveScene({ ...NEW_SCENE, actors });
      const fresh = await opened(store.openNew(scene));
      expect(fresh.sceneId).not.toBe(scene.sceneId);
      expect(fresh.scene).toEqual(NEW_SCENE);
      // Whoever cannot find it has lost it all the same.
      expect(await store.list()).toMatchObject([
        { sceneId: scene.sceneId, lanes: [], open: "no" },
      ]);
      const back = await opened(store.open(scene.sceneId, fresh));
      expect(back.scene.actors[0]).toMatchObject(edit);
    }
  });

  // Why this test matters: a later version may keep something beside the scene
  // that this one has never heard of. A file that a browser left there while
  // it wrote is no such thing.
  it("is made beside one with a file that this page does not know", async () => {
    const bed = theaterBed();
    const { store } = bed.page();
    const scene = await opened(store.openLast());
    await scene.saveLog("a log");
    await bed.disk.write(`${scene.sceneId}/play.json.crswap`, "half");
    expect(await store.openNew(scene)).toBe(scene);
    await bed.disk.write(`${scene.sceneId}/backdrop.json`, "{}");
    const fresh = await opened(store.openNew(scene));
    expect(fresh.sceneId).not.toBe(scene.sceneId);
    expect(await store.list()).toMatchObject([{ sceneId: scene.sceneId }]);
    expect((await bed.disk.list(scene.sceneId)).files).toContain(
      "backdrop.json",
    );
  });

  // Why this test matters: a folder that this page does not understand may be
  // the take of a later version. Only a person deletes it.
  it("does not take a scene with a folder in it for an empty one", async () => {
    const bed = theaterBed();
    const { store } = bed.page();
    const scene = await opened(store.openLast());
    await bed.disk.write(`${scene.sceneId}/later/something`, "x");
    const fresh = await opened(store.openNew(scene));
    expect((await foldersOf({ bed })).sort()).toEqual([
      scene.sceneId,
      fresh.sceneId,
    ]);
  });

  // Why this test matters: a scene that was begun and never seen would be the
  // newest, and the next start would open it.
  it("leaves nothing behind when the disk refuses it", async () => {
    const complete = await between();
    await opened(complete.page.store.openNew(complete.from));
    const outcomes: string[] = [];
    for (const step of complete.page.steps.keys()) {
      const all = await between();
      const { page, from, to } = all;
      page.failOf = refusing(step);
      const next = await page.store.openNew(from).catch(() => null);
      page.failOf = null;
      outcomes.push(next === null ? "stays" : "goes over");
      if (next !== null) continue;
      expect(await foldersOf(all)).toEqual([from.sceneId, to]);
      await from.leave();
      expect((await openLast(all.bed.page())).sceneId).toBe(from.sceneId);
    }
    expect(outcomes[0]).toBe("stays");
  });
});

describe("the scene that opens at the start", () => {
  /** Three scenes with a take each, the oldest first, and a page. */
  async function three() {
    const bed = theaterBed();
    const first = bed.page();
    const scenes: HeldScene[] = [];
    for (let i = 0; i < 3; i++) {
      const before = scenes.at(-1) ?? null;
      const scene = await opened(first.store.openNew(before));
      await keptIn(scene);
      scenes.push(scene);
    }
    first.die();
    const ids = scenes.map((scene) => scene.sceneId) as [
      string,
      string,
      string,
    ];
    return { bed, ids, page: bed.page() };
  }
  const startOfNext = async (page: TheaterPage): Promise<string> => {
    const { sceneId } = await openLast(page);
    page.die();
    return sceneId;
  };

  // Why this test matters: who worked on an old scene yesterday goes on with
  // it today.
  it("is the one used last, not the one made last", async () => {
    const { bed, ids, page } = await three();
    const newest = await openLast(page);
    expect(newest.sceneId).toBe(ids[2]);
    await opened(page.store.open(ids[0], newest));
    page.die();
    expect(await startOfNext(bed.page())).toBe(ids[0]);
    // And again, for the start itself is a use too.
    expect(await startOfNext(bed.page())).toBe(ids[0]);
  });

  // Why this test matters: the note can name a scene that is gone, and can be
  // gone, spoilt or out of reach itself. The recordings are there all the same.
  it("is the newest one when the last is gone or nobody knows it", async () => {
    const { bed, ids, page } = await three();
    const oldest = await opened(page.store.open(ids[0]));
    page.die();
    for (const note of ["", "nonsense", "../x", "zzzzzzzzz-zzzz"]) {
      await bed.disk.write("last-used", note);
      expect(await startOfNext(bed.page())).toBe(ids[2]);
    }
    await bed.disk.write("last-used", oldest.sceneId);
    const sick = bed.page();
    sick.unreadable = /^last-used$/;
    expect(await startOfNext(sick)).toBe(ids[2]);
    expect(logged(sick, "error")).toMatchObject([
      { where: "read which scene was last", name: "NotReadableError" },
    ]);
    const again = bed.page();
    const last = await openLast(again);
    expect(last.sceneId).toBe(ids[0]);
    await last.remove();
    expect((await openLast(again)).sceneId).toBe(ids[2]);
  });

  // Why this test matters: another scene in its place, without a word, would
  // look as if the last one were lost.
  it("is not passed over when another tab has it or it cannot be read", async () => {
    const { bed, ids, page } = await three();
    await opened(page.store.open(ids[0]));
    const tab = bed.page();
    expect(await tab.store.openLast()).toBe("busy");
    page.die();
    tab.unreadable = new RegExp(`^${ids[0]}/play.json`);
    await expect(tab.store.openLast()).rejects.toThrow("bad sector");
    tab.unreadable = null;
    expect((await openLast(tab)).sceneId).toBe(ids[0]);
  });

  // Why this test matters: the note is a comfort. A full disk that does not
  // take it must not keep the person from their scene.
  it("may be the wrong one when the disk does not take the note", async () => {
    const { bed, ids, page } = await three();
    page.failOf = /last-used/;
    const scene = await opened(page.store.open(ids[0]));
    await expectTakes(
      scene,
      scene.scene.takes.map(({ status: _, ...t }) => t),
    );
    expect(page.troubles).toEqual([]);
    expect(logged(page, "error")).toMatchObject([
      { where: "write which scene was last" },
    ]);
    page.die();
    expect(await startOfNext(bed.page())).toBe(ids[2]);
  });
});

describe("the log", () => {
  // Why this test matters: the log is handed over with one scene. What
  // happened in another is nobody's business there, and would lead whoever
  // reads it astray.
  it("goes with the scene", async () => {
    const all = await between();
    const { page, from, to } = all;
    page.log.add("page", { build: "b", userAgent: null, phone: null });
    page.log.add("error", {
      where: "a",
      name: null,
      message: null,
      stack: null,
    });
    await from.saveLog(page.log.text());
    await opened(page.store.open(to, from));
    const kinds = logged(page).map((entry) => entry["kind"]);
    expect(kinds).toEqual(["storage", "page"]);
    const text = page.log.text();
    expect(text).not.toContain(from.sceneId);
    expect(text).not.toContain(all.late.takeId);
  });

  // Why this test matters: what was found while the scene was opened belongs
  // to it, not to the one before.
  it("holds what was found in the scene that was opened", async () => {
    const { bed, page, from, to } = await between();
    await bed.disk.write(`${to}/later/something`, "x");
    page.log.add("space reset", {});
    const next = await opened(page.store.open(to, from));
    expect(logged(page)).toMatchObject([
      { kind: "storage" },
      { kind: "take unusable", takeId: "later" },
    ]);
    await next.saveLog(page.log.text());
    // And it is there again when the page comes back to it.
    const back = await opened(page.store.open(from.sceneId, next));
    await opened(page.store.open(to, back));
    const { pages } = JSON.parse(page.log.text()) as { pages: unknown[] };
    expect(JSON.stringify(pages[0])).toContain("take unusable");
  });

  it("stays when the other one does not open", async () => {
    const { bed, page, from, to } = await between();
    await opened(bed.page().store.open(to));
    page.log.add("space reset", {});
    const before = logged(page);
    expect(await page.store.open(to, from)).toBe("busy");
    expect(logged(page).slice(0, before.length)).toEqual(before);
  });
});
