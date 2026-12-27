/**
 * Why these tests matter: the file of a play is all that says where a take was
 * cut and how it was put. One that a disk spoilt, or that another version of
 * this page made, must not be written over by a page that cannot read it.
 */
import { describe, expect, it } from "vitest";
import { SAMPLE_PLAYS, writeSamplePlay } from "../test-support/sample-plays";
import {
  logged,
  openLast,
  record,
  refusing,
  storedScene,
  theaterBed,
  withTake,
} from "../test-support/theater-bed";
import {
  NEW_SCENE,
  theaterDocumentReducer as reduce,
  type TheaterScene,
} from "../theater-document";
import { OtherVersion } from "./play-file";

const ID = "0mjwe5ig0-abcd";
const PLAY = `${ID}/play.json`;

type Bed = ReturnType<typeof theaterBed>;
const textAt = async ({ disk }: Bed, path: string): Promise<string | null> =>
  (await (await disk.read(path))?.text()) ?? null;
const asides = async ({ disk }: Bed): Promise<string[]> =>
  (await disk.list(ID)).files.filter((name) => /^scene-refused-/.test(name));

async function phoneWith(name: string): Promise<Bed> {
  const bed = theaterBed();
  await writeSamplePlay(bed.disk, ID, SAMPLE_PLAYS[name]!);
  return bed;
}
const idsOf = ({ takes }: TheaterScene) => takes.map((take) => take.takeId);

const CHAIN = "takes that were cut and gone on from";
const ALL = ["j1", "k1", "k2", "k3"];
/** The same as the clips of that play have them. */
const IN_ORDER = ["k1", "j1", "k2", "k3"];
const BIN = "a bin that a take still hangs on";

// Why this test matters: one number that a disk spoilt must not take a whole
// evening from the stage, and the take that it was about is still there.
describe("a play with a clip that is broken", () => {
  /** A play in which something was spoilt since, with its text. */
  async function spoiltPlay(
    spoil: (play: { clips: object[] }) => object,
    whole?: string,
  ) {
    const bed = await phoneWith(CHAIN);
    const play = JSON.parse((await textAt(bed, PLAY))!) as {
      clips: object[];
    };
    const text = whole ?? JSON.stringify(spoil(play));
    await bed.disk.write(PLAY, text);
    return { bed, text };
  }
  const spoiltClip = (over: object) =>
    spoiltPlay((play) => ({
      ...play,
      clips: play.clips.map((clip, i) =>
        i === 1 ? { ...clip, ...over } : clip,
      ),
    }));

  it.each<[string, unknown, number]>([
    ["kept", "kept", 1],
    ["of a kind nobody knows", "loved", 1],
    ["of no kind", undefined, 1],
    ["in the bin", "deleted", 0],
  ])("offers its take again: %s", async (_, status, copies) => {
    const { bed } = await spoiltClip({ toS: null, status });
    const page = bed.page();
    const { scene, found, unusable, refused } = await openLast(page);
    expect(scene.takes.map((take) => take.takeId)).toEqual(["k1", "k2", "k3"]);
    expect(found).toMatchObject([{ takeId: "j1", startS: 0.35, lengthS: 5 }]);
    expect([unusable, refused]).toEqual([[], copies]);
    expect(logged(page, "scene put aside")).toHaveLength(copies);
    expect(logged(page, "value left out")).toEqual([
      { kind: "value left out", where: expect.stringContaining("clip 2") },
    ]);
  });

  // Why these tests matter: the next change writes the play without what was
  // left out. Where a take was cut and how it was put is said nowhere else.
  describe.each([
    ["one clip", () => spoiltClip({ toS: null }), ["k1", "k2", "k3"]],
    [
      "a clip altogether",
      () =>
        spoiltPlay((play) => ({
          ...play,
          clips: play.clips.filter((_clip, i) => i !== 1),
        })),
      ["k1", "k2", "k3"],
    ],
    [
      "one of its figures",
      () =>
        spoiltPlay((play) => ({
          ...play,
          cast: [{ actorId: "king", name: "King" }],
        })),
      ["k1", "k2", "k3"],
    ],
    ["all of its figures", () => spoiltPlay((p) => ({ ...p, cast: [] })), []],
    [
      "a line of its script",
      () => spoiltPlay((p) => ({ ...p, parts: [{ lines: [{ id: "l1" }] }] })),
      IN_ORDER,
    ],
    ["its script", () => spoiltPlay((p) => ({ ...p, parts: "?" })), IN_ORDER],
    ["its end", () => spoiltPlay((p) => p, '{"version":2,"cast":'), []],
  ])("lacks %s", (_, spoiltBed, left) => {
    it("is written over only after a copy of it was made", async () => {
      const { bed, text } = await spoiltBed();
      expect(await bed.page().store.list()).toMatchObject([{ refused: 1 }]);
      for (let time = 0; time < 3; time++) {
        const page = bed.page();
        const held = await openLast(page);
        expect(idsOf(held.scene)).toEqual(left);
        expect(held.refused).toBe(1);
        // Each recording is offered, or counted as one that nobody can use.
        const others = [...held.found, ...held.unusable];
        const all = [...left, ...others.map((take) => take.takeId)];
        expect(all.sort()).toEqual(ALL);
        expect(logged(page, "scene put aside")).toHaveLength(
          time === 0 ? 1 : 0,
        );
        await held.saveScene({ ...held.scene, name: `Change ${time}` });
        const copies = await asides(bed);
        expect(copies).toHaveLength(1);
        expect(await textAt(bed, `${ID}/${copies[0]}`)).toBe(text);
        page.die();
        expect(await bed.page().store.list()).toMatchObject([{ refused: 1 }]);
      }
    });

    it("is never gone, whatever step the disk or the page ends at", async () => {
      const whole = (await spoiltBed()).bed.page();
      await openLast(whole);
      expect(whole.steps.length).toBeGreaterThan(2);
      for (const at of whole.steps.keys()) {
        for (const end of [{ dieAt: at }, { failOf: refusing(at) }]) {
          const { bed, text } = await spoiltBed();
          const cut = bed.page();
          Object.assign(cut, end);
          const held = await openLast(cut).catch(() => null);
          // Who got it can change it, and that is no reason to lose it.
          await held?.saveScene(NEW_SCENE).catch(() => null);
          cut.die();
          const all = [PLAY, ...(await asides(bed)).map((o) => `${ID}/${o}`)];
          const texts = await Promise.all(all.map((path) => textAt(bed, path)));
          expect(texts).toContain(text);
          const next = await openLast(bed.page());
          expect(next.refused).toBeGreaterThan(0);
          const copies = await Promise.all(
            (await asides(bed)).map((copy) => textAt(bed, `${ID}/${copy}`)),
          );
          // One that the page began and never wrote is empty.
          expect(copies.filter((copy) => copy !== "")).toEqual([text]);
        }
      }
    });

    it("is not opened while there is no room for its copy", async () => {
      const { bed, text } = await spoiltBed();
      const page = bed.page();
      page.failOf = /scene-refused/;
      await expect(openLast(page)).rejects.toThrow("the disk is full");
      expect(await textAt(bed, PLAY)).toBe(text);
      expect(await asides(bed)).toEqual([]);
      page.failOf = null;
      expect(idsOf((await openLast(page)).scene)).toEqual(left);
    });
  });
});

describe("a play of another version", () => {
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
  // again, or the first one after a change of the file. Whatever it wrote into
  // such a folder would destroy what it does not understand, and a page that
  // did not start because of it could not be used at all.
  it.each([
    ["later", "play.json", { version: 99, acts: [] }],
    ["with more than this page can hold", "play.json", TWICE],
    ["before", "scene.json", { version: 1, actors: [], takes: [] }],
    ["before, in the file of now", "play.json", { version: 1 }],
  ])("is neither opened nor touched: %s", async (_, name, value) => {
    const bed = await phoneWith(CHAIN);
    await bed.disk.remove(PLAY);
    const text = JSON.stringify(value);
    await bed.disk.write(`${ID}/${name}`, text);
    const before = await bed.disk.list(ID);
    const page = bed.page();
    const other = await openLast(page);
    expect(other.sceneId).not.toBe(ID);
    await expect(page.store.open(ID, other)).rejects.toThrow(OtherVersion);
    // The page still has the one it had.
    await other.saveScene({ ...other.scene, name: "Mine" });
    expect(await page.store.list()).toMatchObject([
      { name: "Mine" },
      { sceneId: ID, isReadable: false, isOtherVersion: true },
    ]);
    expect(logged(page, "error")).toEqual([]);
    page.die();
    expect((await openLast(bed.page())).scene.name).toBe("Mine");
    expect(page.steps.filter((step) => step.includes(ID))).toEqual([]);
    expect(await bed.disk.list(ID)).toEqual(before);
    expect(await textAt(bed, `${ID}/${name}`)).toBe(text);
  });
});

describe("a play whose file is whole", () => {
  // Why this test matters: a file without the purged takes lacks nothing.
  it("is not refused after some of it was purged", async () => {
    const bed = await phoneWith(BIN);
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
    expect([next.refused, await asides(bed)]).toEqual([0, []]);
  });

  // Why this test matters: how long a recording is can be read from its files
  // alone. Once it is known, no page has to open the voice for it again.
  it("notes how long a recording is once it was read", async () => {
    const bed = await phoneWith(CHAIN);
    const page = bed.page();
    const scene = await openLast(page);
    const recorded = async () => {
      const file = JSON.parse((await textAt(bed, PLAY))!) as {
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

  // Why this test matters: a file beside the play that this page does not know
  // makes a scene one that is never cleaned up.
  it("is the only file of a new one, with the name of its folder", async () => {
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
    await bed.disk.write(PLAY, "");
    expect(await bed.page().store.open(ID)).toMatchObject({ scene: NEW_SCENE });
  });
});
