/**
 * Why these tests matter: the list is how a person finds a recording again.
 * One it does not name is lost to them, and one that reads every voice would
 * keep them waiting on a phone.
 */
import { describe, expect, it } from "vitest";
import {
  logged,
  openLast,
  record,
  sliceOf,
  startOf,
  theaterBed,
  trackOf,
  withTake,
  writeScene,
} from "../test-support/theater-bed";
import { NEW_SCENE, type TheaterScene } from "../theater-document";

/** The first scene of a disk is made at this moment. */
const DAY = Date.UTC(2026, 0, 2);
const idAt = (ms: number, tail = "abcd"): string =>
  `${ms.toString(36).padStart(9, "0")}-${tail}`;

const settle = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 0));

/** A disk with one scene, which a page wrote and has closed. */
async function withScene(
  fill: (
    scene: Awaited<ReturnType<typeof openLast>>,
  ) => Promise<TheaterScene | null>,
) {
  const bed = theaterBed();
  const page = bed.page(() => DAY);
  const scene = await openLast(page);
  const last = await fill(scene);
  if (last !== null) await scene.saveScene(last);
  await settle();
  page.die();
  return { bed, sceneId: scene.sceneId };
}

describe("a scene in the list", () => {
  // Why this test matters: this is all a person sees of it before they open
  // it.
  it("says who plays when, for how long, and what waits", async () => {
    let waitingId = "";
    const { bed, sceneId } = await withScene(async (scene) => {
      const second = await record(scene, 2, { startS: 10 });
      const first = await record(scene, 3, { startS: 1 });
      const gone = await record(scene, 1, { startS: 90 });
      const squirrel = { actorId: "squirrel", startS: 5 };
      const live = await scene.begin(startOf(squirrel));
      live.add(sliceOf(0), trackOf(1));
      live.add(sliceOf(1), trackOf(2));
      waitingId = live.takeId;
      const kept = withTake(withTake(scene.scene, second), first);
      return { ...withTake(kept, gone, "deleted"), name: "A play" };
    });
    const [entry, ...others] = await bed.page().store.list();
    expect(others).toEqual([]);
    const { takes } = (await openLast(bed.page())).scene;
    expect(entry).toEqual({
      sceneId,
      madeAtMs: DAY,
      importedAtMs: null,
      importedFrom: null,
      name: "A play",
      lanes: [
        {
          actorId: "king",
          libraryId: "builtin:king",
          name: NEW_SCENE.actors[0]!.name,
          place: 0,
          takes: [
            {
              takeId: takes[1]!.takeId,
              startS: 1,
              lengthS: 3,
              isWaiting: false,
            },
            {
              takeId: takes[0]!.takeId,
              startS: 10,
              lengthS: 2,
              isWaiting: false,
            },
          ],
        },
        {
          actorId: "squirrel",
          libraryId: "builtin:squirrel",
          name: NEW_SCENE.actors[2]!.name,
          place: 2,
          takes: [
            { takeId: waitingId, startS: 5, lengthS: 2, isWaiting: true },
          ],
        },
      ],
      lengthS: 12,
      waiting: 1,
      unusable: 0,
      refused: 0,
      open: "no",
      isReadable: true,
      isOtherVersion: false,
    });
  });

  // Why this test matters: the card says that a take waits. Without a lane it
  // is of nobody, and a scene with nothing else looks empty.
  it("shows whom a take waits of who was taken out, where they stood", async () => {
    const { bed } = await withScene(async (scene) => {
      const live = await scene.begin(startOf({ actorId: "jester" }));
      live.add(sliceOf(0), trackOf(1));
      const second = await record(scene, 2, { actorId: "squirrel" });
      const [king, jester, squirrel] = NEW_SCENE.actors;
      const actors = [king!, squirrel!];
      const removed = [
        { ...jester!, place: 1 },
        { ...jester!, actorId: "nobody", place: 0 },
      ];
      return { ...withTake(scene.scene, second), actors, removed };
    });
    const [entry] = await bed.page().store.list();
    expect(entry).toMatchObject({ waiting: 1 });
    expect(entry!.lanes).toMatchObject([
      { actorId: "jester", place: 1, takes: [{ isWaiting: true }] },
      { actorId: "squirrel", place: 2, takes: [{ isWaiting: false }] },
    ]);
  });

  // Why this test matters: a voice is by far the most of what is on the disk.
  // Fifteen scenes of ten minutes must be there at once.
  it("costs no voice and no change to the disk", async () => {
    const bed = theaterBed();
    let page = bed.page();
    let scene = await openLast(page);
    for (let i = 0; i < 15; i++) {
      const [kept, waits] = [
        await record(scene, 2),
        await record(scene, 2, { startS: 30 }),
      ];
      for (const { takeId } of [kept, waits]) await scene.save(takeId);
      await scene.saveScene(withTake(scene.scene, kept));
      page.die();
      page = bed.page();
      const next = await page.store.openNew();
      if (next === "busy") throw new Error("busy");
      scene = next;
    }
    page.die();
    const reader = bed.page();
    const list = await reader.store.list();
    expect(list).toHaveLength(15);
    expect(list.map((one) => one.waiting)).toEqual(Array(15).fill(1));
    const ids = list.map((one) => one.sceneId);
    expect(ids).toEqual([...ids].sort().reverse());
    expect(reader.reads.filter((path) => /voice/.test(path))).toEqual([]);
    // One scene file each, and the small files of the take that waits.
    expect(reader.reads.length).toBeLessThanOrEqual(15 * 8);
    expect(reader.steps).toEqual([]);
  });

  // Why this test matters: a page that was opened and closed leaves such a
  // folder. It would be a tile with nothing on it.
  it("is not there without anything in it", async () => {
    const empty = await withScene(() => Promise.resolve(null));
    expect(await empty.bed.page().store.list()).toEqual([]);
    const voiceless = await withScene(async (scene) => {
      await scene.begin(startOf());
      return null;
    });
    expect(await voiceless.bed.page().store.list()).toEqual([]);
    await empty.bed.disk.write(`${idAt(DAY + 1)}/play.json`, "");
    expect(await empty.bed.page().store.list()).toEqual([]);
  });

  // Why this test matters: a deleted scene that is offered again is a promise
  // broken, and half a file taken for a scene is one that plays wrongly.
  it("is not there when it was deleted or is not whole", async () => {
    for (const mark of ["scene-deleted", "scene-importing"]) {
      const { bed, sceneId } = await withScene(() =>
        Promise.resolve({ ...NEW_SCENE, name: "A play" }),
      );
      expect(await bed.page().store.list()).toHaveLength(1);
      await bed.disk.write(`${sceneId}/${mark}`, "");
      const page = bed.page();
      expect(await page.store.list()).toEqual([]);
      expect(await page.store.open(sceneId)).toBe("gone");
      await openLast(page);
      expect((await bed.disk.list("")).folders).not.toContain(sceneId);
    }
  });

  // Why this test matters: whoever sees nothing of a scene that is there takes
  // it for lost, and one bad scene must not hide the others.
  it("is there when its file is spoilt, and when it cannot be read", async () => {
    const { bed, sceneId } = await withScene(async (scene) => {
      await scene.save((await record(scene, 2)).takeId);
      return null;
    });
    const other = idAt(DAY + 5);
    await writeScene(bed.disk, other, { ...NEW_SCENE, name: "B" });
    await bed.disk.write(`${sceneId}/play.json`, "{");
    // As opening it would show it: the recording is there.
    expect(await bed.page().store.list()).toMatchObject([
      { sceneId: other, name: "B" },
      { sceneId, waiting: 1, unusable: 1, isReadable: true },
    ]);
    const page = bed.page();
    page.unreadable = new RegExp(`^${sceneId}/play.json`);
    expect(await page.store.list()).toMatchObject([
      { sceneId: other, name: "B" },
      {
        ...{ sceneId, madeAtMs: DAY, lanes: [] },
        ...{ isReadable: false, isOtherVersion: false },
      },
    ]);
    expect(logged(page, "error")).toMatchObject([{ where: "list the scene" }]);
  });

  // Why this test matters: a take that this page cannot offer is a recording
  // all the same.
  it("counts what this page cannot use", async () => {
    const { bed, sceneId } = await withScene(() => Promise.resolve(null));
    const take = `${sceneId}/0abc`;
    await bed.disk.write(`${take}/take-start.json`, '{"version":2}');
    // Of a later version: what else belongs to it nobody here can tell.
    expect(await bed.page().store.list()).toMatchObject([{ unusable: 1 }]);
    await bed.disk.write(`${take}/voice-0.webm`, "x");
    await bed.disk.write(`${sceneId}/scene-refused-0.json`, "{");
    expect(await bed.page().store.list()).toMatchObject([
      { lanes: [], waiting: 0, unusable: 2, refused: 1 },
    ]);
  });

  // Why this test matters: a tile that promises a recording which is gone once
  // it is tapped, or none where one lies, is believed.
  const VOICE = { "voice-0.webm": "abc" };
  const NO_VOICE = { "voice-0.webm": null };
  it.each<[string, Record<string, string | null>]>([
    ["no start and a voice", { ...VOICE, "take-start.json": null }],
    ["an empty start", { ...NO_VOICE, "take-start.json": "" }],
    ["an empty start and a voice", { ...VOICE, "take-start.json": "" }],
    ["a torn start", { ...NO_VOICE, "take-start.json": '{"ver' }],
    ["a torn start and a voice", { ...VOICE, "take-start.json": '{"ver' }],
    ["a later start", { ...NO_VOICE, "take-start.json": '{"version":2}' }],
    [
      "a later start, a voice",
      { ...VOICE, "take-start.json": '{"version":2}' },
    ],
    [
      "a later start, an empty voice",
      {
        ...{ "voice-0.webm": "", "take-start.json": '{"version":2}' },
      },
    ],
    ["a good start and no voice", NO_VOICE],
    ["a good start and an empty voice", { "voice-0.webm": "" }],
    [
      "a good start and only a later slice",
      { ...NO_VOICE, "voice-1.webm": "a" },
    ],
    ["a good start and a voice", VOICE],
    [
      "a file of a later version",
      {
        ...NO_VOICE,
        ...{ "take-start.json": null, "begin.json": "{}" },
      },
    ],
  ])("says of %s what opening makes of it", async (_name, files) => {
    let takeId = "";
    const { bed, sceneId } = await withScene(async (scene) => {
      takeId = (await scene.begin(startOf())).takeId;
      return null;
    });
    for (const [name, text] of Object.entries(files)) {
      const path = `${sceneId}/${takeId}/${name}`;
      if (text === null) await bed.disk.remove(path);
      else await bed.disk.write(path, text);
    }
    const [entry] = await bed.page().store.list();
    const { found, unusable } = await openLast(bed.page());
    expect([entry?.waiting ?? 0, entry?.unusable ?? 0]).toEqual([
      found.length,
      unusable.filter(({ reason }) => reason !== "empty").length,
    ]);
  });

  // Why this test matters: a copy that was sent back is told from the
  // original by where it came from, and both are of the same evening.
  it("has the time of the scene it was made as, and its own", async () => {
    const { bed, sceneId } = await withScene(() =>
      Promise.resolve({ ...NEW_SCENE, name: "A", importedFrom: idAt(77) }),
    );
    expect(await bed.page().store.list()).toMatchObject([
      { sceneId, importedFrom: idAt(77), madeAtMs: 77, importedAtMs: DAY },
    ]);
    const strange = { ...NEW_SCENE, name: "A", importedFrom: "elsewhere" };
    await writeScene(bed.disk, sceneId, strange);
    expect(await bed.page().store.list()).toMatchObject([
      { importedFrom: "elsewhere", madeAtMs: DAY, importedAtMs: DAY },
    ]);
  });

  // Why this test matters: a scene that another tab has cannot be opened. A
  // browser that does not say so must not make it look free.
  it("says where it is open, as far as the browser tells", async () => {
    const { bed } = await withScene(() =>
      Promise.resolve({ ...NEW_SCENE, name: "A" }),
    );
    const where = async (page: ReturnType<typeof bed.page>) =>
      (await page.store.list()).map((one) => one.open);
    const [mine, other] = [bed.page(), bed.page()];
    expect(await where(mine)).toEqual(["no"]);
    const scene = await openLast(mine);
    expect(await where(mine)).toEqual(["here"]);
    expect(await where(other)).toEqual(["elsewhere"]);
    for (const query of [
      undefined,
      () => Promise.reject(new Error("not now")),
    ]) {
      Object.assign(mine.locks, { query });
      Object.assign(other.locks, { query });
      expect(await where(mine)).toEqual(["here"]);
      expect(await where(other)).toEqual(["unknown"]);
    }
    await scene.leave();
    expect(await where(mine)).toEqual(["unknown"]);
  });
});
