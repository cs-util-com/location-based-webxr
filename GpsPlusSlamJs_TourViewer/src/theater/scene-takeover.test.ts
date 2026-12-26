/**
 * Why these tests matter: a play that somebody recorded with the page of
 * before lies in another file, and this page writes it anew. That happens
 * once, on their phone, with nobody there to help. Whatever ends it, the play
 * is there afterwards, and so is the file it came from.
 */
import { describe, expect, it } from "vitest";
import { OLD_PLAYS, writeOldPlay } from "../test-support/old-plays";
import {
  logged,
  openLast,
  record,
  refusing,
  storedScene,
  theaterBed,
  withTake,
  writeOldScene,
  type TheaterPage,
} from "../test-support/theater-bed";
import {
  NEW_SCENE,
  theaterDocumentReducer as reduce,
  type TheaterScene,
} from "../theater-document";
import { NewerPlay } from "./play-file";
import { playOf } from "./scene-folder";
import type { HeldScene } from "./scene-store";

const ID = "0mjwe5ig0-abcd";
const PATH = { old: `${ID}/scene.json`, play: `${ID}/play.json` };

type Bed = ReturnType<typeof theaterBed>;
const textAt = async ({ disk }: Bed, path: string): Promise<string | null> =>
  (await (await disk.read(path))?.text()) ?? null;
const asides = async ({ disk }: Bed): Promise<string[]> =>
  (await disk.list(ID)).files.filter((name) => /^scene-refused-/.test(name));

/** What the page has of a play once it is open. */
const shown = ({ sceneId, playId, scene, found, unusable }: HeldScene) => ({
  ...{ sceneId, playId, scene, found, unusable },
});

/** A phone on which only the page of before has been. */
async function phoneWith(name: string) {
  const bed = theaterBed();
  const old = await writeOldPlay(bed.disk, ID, OLD_PLAYS[name]!);
  return { bed, old };
}

async function opened(page: TheaterPage, sceneId = ID): Promise<HeldScene> {
  const scene = await page.store.open(sceneId);
  if (typeof scene === "string") throw new Error(scene);
  return scene;
}

describe.each(Object.keys(OLD_PLAYS))("taking over %s", (name) => {
  it("keeps all of it, and the old file byte for byte", async () => {
    const { bed, old } = await phoneWith(name);
    const page = bed.page();
    const first = await openLast(page);
    // Only what the page works out from it has been added.
    const { takes } = JSON.parse(old) as TheaterScene;
    expect(first.scene.takes.map(({ leftAtS: _, ...take }) => take)).toEqual(
      takes,
    );
    const inFile = playOf("scene.json", old, () => undefined);
    expect(first.scene).toEqual(inFile.scene);
    expect(page.steps).toEqual([`create ${PATH.play}`, `write ${PATH.play}`]);
    expect(logged(page, "value left out")).toEqual([]);
    expect(await textAt(bed, PATH.old)).toBe(old);
    const before = shown(first);
    page.die();

    // From then on nothing is written, and it is the same play.
    const next = bed.page();
    expect(shown(await openLast(next))).toEqual(before);
    expect(next.steps).toEqual([]);
  });

  it("leaves it whole whenever the page is gone or the disk refuses", async () => {
    const whole = await phoneWith(name);
    const page = whole.bed.page();
    const wanted = shown(await openLast(page));
    const text = await textAt(whole.bed, PATH.play);
    const steps = [...page.steps.keys(), page.steps.length];
    const ends = steps.flatMap((at) => [
      { dieAt: at, failOf: null },
      { dieAt: null, failOf: refusing(at) },
    ]);
    for (const end of ends) {
      const { bed, old } = await phoneWith(name);
      const cut = Object.assign(bed.page(), end);
      const first = await openLast(cut).catch(() => null);
      // Who has the page still has the play, and nothing has to be done.
      const isHere = first !== null && end.dieAt === null;
      expect(isHere ? shown(first) : wanted).toEqual(wanted);
      expect(isHere).toBe(end.dieAt === null);
      expect(cut.troubles).toEqual([]);
      cut.die();
      expect(await textAt(bed, PATH.old)).toBe(old);
      // The list says the same before anybody opens it again.
      expect(await bed.page().store.list()).toHaveLength(1);
      const next = bed.page();
      expect(shown(await openLast(next))).toEqual(wanted);
      // Done again it gives the same file.
      expect(await textAt(bed, PATH.play)).toBe(text);
      expect(await asides(bed)).toEqual([]);
    }
  });
});

const CHAIN = "takes that were cut and gone on from";

describe("a play that was taken over", () => {
  it("is changed in its new file alone", async () => {
    const { bed, old } = await phoneWith(CHAIN);
    const page = bed.page();
    const scene = await openLast(page);
    await scene.saveScene({ ...scene.scene, name: "The other one" });
    page.die();
    expect(await textAt(bed, PATH.old)).toBe(old);
    expect((await openLast(bed.page())).scene.name).toBe("The other one");
    expect(await bed.page().store.list()).toMatchObject([
      { name: "The other one" },
    ]);
  });

  // Why this test matters: a full phone is where a play is most likely to be
  // looked at again. What is changed then has to get to the disk later.
  it("is written with the first change when there was no room before", async () => {
    const { bed } = await phoneWith(CHAIN);
    const page = bed.page();
    page.failOf = /./;
    const scene = await openLast(page);
    const changed = { ...scene.scene, name: "The other one" };
    await expect(scene.saveScene(changed)).rejects.toThrow("the disk is full");
    expect(page.troubles).toEqual(["the disk is full"]);
    page.failOf = null;
    await scene.flush();
    expect(page.troubles).toEqual(["the disk is full", null]);
    page.die();
    expect((await openLast(bed.page())).scene).toEqual(changed);
  });

  it("is taken over by one tab, and another changes nothing", async () => {
    const { bed } = await phoneWith(CHAIN);
    const [one, two] = [bed.page(), bed.page()];
    one.holdOf = /^write .*play\.json/;
    const opening = openLast(one);
    await expect.poll(() => one.steps.at(-1)).toBe(`write ${PATH.play}`);
    expect(await two.store.openLast()).toBe("busy");
    expect(two.steps).toEqual([]);
    expect(await two.store.list()).toMatchObject([
      { name: "The chain", open: "elsewhere" },
    ]);
    one.release();
    expect((await opening).scene.takes).toHaveLength(4);
  });

  it("is deleted with its old file, or not at all", async () => {
    const all = await phoneWith(CHAIN);
    const page = all.bed.page();
    const first = await openLast(page);
    page.steps.length = 0;
    expect(await first.remove()).toBe("gone");
    expect((await all.bed.disk.list("")).folders).toEqual([]);
    const { length } = page.steps;
    for (let at = 0; at < length; at++) {
      const { bed } = await phoneWith(CHAIN);
      const cut = bed.page();
      const scene = await openLast(cut);
      cut.dieAt = cut.steps.length + at;
      await scene.remove().catch(() => null);
      const next = await openLast(bed.page());
      // Neither file of it may bring a part of it back.
      const whole = [scene.scene.name, 4, 0];
      const none = [undefined, 0, 0];
      const { name, takes } = next.scene;
      expect([name, takes.length, next.found.length]).toEqual(
        at === 0 ? whole : none,
      );
    }
  });

  // Why this test matters: the old file still names what was deleted for
  // good since.
  it("does not get back what was purged", async () => {
    const { bed, old } = await phoneWith("a bin that a take still hangs on");
    const page = bed.page();
    const scene = await openLast(page);
    const left: TheaterScene = {
      ...scene.scene,
      takes: scene.scene.takes.filter((take) => take.status === "kept"),
    };
    const document = { ...reduce(undefined, { type: "" }), scene: left };
    const { gone } = await scene.purge(() => document, ["old", "bad", "no"]);
    expect(gone).toEqual(["old", "bad", "no"]);
    await scene.saveScene(left);
    page.die();
    const next = await openLast(bed.page());
    expect(next.scene).toEqual(left);
    expect([next.found, next.unusable]).toEqual([[], []]);
    expect(await textAt(bed, PATH.old)).toBe(old);
  });

  it("notes how long a recording is once it was read", async () => {
    const { bed } = await phoneWith(CHAIN);
    const page = bed.page();
    const scene = await openLast(page);
    const recorded = async () => {
      const file = JSON.parse((await textAt(bed, PATH.play))!) as {
        takes: { takeId: string; recordedS?: number }[];
      };
      return file.takes.map((take) => [take.takeId, take.recordedS]);
    };
    const nobodyRead = ["k1", "j1", "k2", "k3"].map((id) => [id, undefined]);
    expect(await recorded()).toEqual(nobodyRead);
    await scene.read("k1");
    await scene.saveScene(scene.scene);
    const known = [["k1", 6.2], ...nobodyRead.slice(1)];
    expect(await recorded()).toEqual(known);
    page.die();
    const next = await openLast(bed.page());
    await next.saveScene(next.scene);
    expect(await recorded()).toEqual(known);
  });
});

describe("a play whose file is spoilt", () => {
  const SPOILT = '{"version":2,"cast":';

  it("is the one of before again, with a copy of what is there", async () => {
    const whole = await phoneWith(CHAIN);
    await whole.bed.disk.write(PATH.play, SPOILT);
    expect(await whole.bed.page().store.list()).toMatchObject([
      { name: "The chain", refused: 1, unusable: 1 },
    ]);
    const page = whole.bed.page();
    const wanted = shown(await openLast(page));
    expect(wanted.scene.takes).toHaveLength(4);
    expect(logged(page, "scene put aside")).toHaveLength(1);
    expect(await whole.bed.page().store.list()).toMatchObject([
      { name: "The chain", refused: 1, unusable: 1 },
    ]);
    for (let at = 0; at <= page.steps.length; at++) {
      const { bed, old } = await phoneWith(CHAIN);
      await bed.disk.write(PATH.play, SPOILT);
      const cut = bed.page();
      cut.dieAt = at;
      await openLast(cut).catch(() => null);
      cut.die();
      const inFile = await textAt(bed, PATH.play);
      const copies = await asides(bed);
      const texts = await Promise.all(
        copies.map((name) => textAt(bed, `${ID}/${name}`)),
      );
      expect([inFile, ...texts]).toContain(SPOILT);
      expect(shown(await openLast(bed.page()))).toEqual(wanted);
      // One whole copy, not one for each time the page was opened.
      const all = await Promise.all(
        (await asides(bed)).map((name) => textAt(bed, `${ID}/${name}`)),
      );
      expect(all.filter((text) => text === SPOILT)).toHaveLength(1);
      expect(all.filter((text) => text !== SPOILT && text !== "")).toEqual([]);
      expect(await textAt(bed, PATH.old)).toBe(old);
    }
  });

  // Why this test matters: a file that nobody can read any more is kept for
  // whoever can, and the voices are offered again.
  it("leaves the recordings when the file of before is spoilt itself", async () => {
    const { bed } = await phoneWith(CHAIN);
    await writeOldScene(bed.disk, ID, "{");
    for (let time = 0; time < 2; time++) {
      const page = bed.page();
      const scene = await openLast(page);
      expect(scene.scene).toEqual(NEW_SCENE);
      expect(scene.found.map((take) => take.takeId).sort()).toEqual(
        ["k1", "j1", "k2", "k3"].sort(),
      );
      expect(scene.refused).toBe(1);
      expect(await textAt(bed, PATH.old)).toBe("{");
      page.die();
    }
  });
});

// Why this test matters: one number that a disk spoilt must not take a whole
// evening from the stage, and the take that it was about is still there.
describe("a play with a clip that is broken", () => {
  it.each(["kept", "deleted"])("offers its take again: %s", async (status) => {
    const { bed } = await phoneWith(CHAIN);
    const first = bed.page();
    await openLast(first);
    first.die();
    const play = JSON.parse((await textAt(bed, PATH.play))!) as {
      clips: object[];
    };
    play.clips[1] = { ...play.clips[1], toS: null, status };
    await bed.disk.write(PATH.play, JSON.stringify(play));
    const page = bed.page();
    const { scene, found, unusable, refused } = await openLast(page);
    expect(scene.takes.map((take) => take.takeId)).toEqual(["k1", "k2", "k3"]);
    expect(found).toMatchObject([{ takeId: "j1", startS: 0.35, lengthS: 5 }]);
    expect([unusable, refused]).toEqual([[], 0]);
    expect(logged(page, "value left out")).toEqual([
      { kind: "value left out", where: expect.stringContaining("clip 2") },
    ]);
  });
});

describe("a play of a newer page", () => {
  const TWICE = {
    version: 2,
    playId: "p",
    cast: [{ actorId: "king", name: "King" }],
    takes: [{ takeId: "t", actorId: "king", againId: null }],
    clips: [
      { clipId: "a", takeId: "t", fromS: 0, toS: 1, startS: 0, status: "kept" },
      { clipId: "b", takeId: "t", fromS: 2, toS: 3, startS: 1, status: "kept" },
    ],
  };

  // Why these tests matter: this page may be a tab that was never loaded
  // again. Whatever it wrote into such a folder would destroy what it does
  // not understand.
  it.each([
    ["of a later version", { version: 3, acts: [] }],
    ["that this page cannot hold", TWICE],
  ])("%s is neither opened nor touched", async (_, value) => {
    const { bed, old } = await phoneWith(CHAIN);
    const text = JSON.stringify(value);
    await bed.disk.write(PATH.play, text);
    const page = bed.page();
    const other = await openLast(page);
    expect(other.sceneId).not.toBe(ID);
    await expect(page.store.open(ID, other)).rejects.toThrow(NewerPlay);
    // The page still has the one it had.
    await other.saveScene({ ...other.scene, name: "Mine" });
    expect(await page.store.list()).toMatchObject([
      { name: "Mine" },
      { sceneId: ID, isReadable: false },
    ]);
    page.die();
    expect((await openLast(bed.page())).scene.name).toBe("Mine");
    expect(page.steps.filter((step) => step.includes(ID))).toEqual([]);
    expect(await textAt(bed, PATH.play)).toBe(text);
    expect(await textAt(bed, PATH.old)).toBe(old);
  });
});

describe("a new play", () => {
  it("has only the new file, and the name of its folder", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    expect(scene.playId).toBe(scene.sceneId);
    const take = await record(scene, 2);
    await scene.save(take.takeId);
    await scene.saveScene(withTake(scene.scene, take));
    const { files } = await bed.disk.list(scene.sceneId);
    expect(files).toEqual(["play.json"]);
    expect((await storedScene(bed.disk, scene.sceneId)).takes).toHaveLength(1);
    page.die();
    // The page ended right after the file was made.
    await bed.disk.write(PATH.play, "");
    expect((await opened(bed.page())).scene).toEqual(NEW_SCENE);
  });
});
