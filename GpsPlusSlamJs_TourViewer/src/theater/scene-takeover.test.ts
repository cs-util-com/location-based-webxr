/**
 * Why these tests matter: a play that somebody recorded with the page of
 * before lies in another file, and this page writes it anew. That happens
 * once, on their phone, with nobody there to help. Whatever ends it, the play
 * is there afterwards, and so is what the file said that it came from. A page
 * of before may still be open in a tab: what that one finds must not let it
 * delete what this one has.
 */
import { describe, expect, it } from "vitest";
import { OLD_PLAYS, watched, writeOldPlay } from "../test-support/old-plays";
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
  binnedTakes,
  NEW_SCENE,
  parseTheaterScene,
  theaterDocumentActions as actions,
  theaterDocumentReducer as reduce,
  type TheaterScene,
} from "../theater-document";
import { NewerPlay } from "./play-file";
import { playOf } from "./scene-folder";
import type { HeldScene } from "./scene-store";

const ID = "0mjwe5ig0-abcd";
const PATH = {
  old: `${ID}/scene.json`,
  before: `${ID}/scene-before.json`,
  play: `${ID}/play.json`,
};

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

/** What a page of before finds of the play: every take of it is in the scene,
 *  as nothing else can be deleted there without a look at it. */
async function oldPageOf(bed: Bed): Promise<TheaterScene> {
  const scene = parseTheaterScene(
    JSON.parse((await textAt(bed, PATH.old))!),
    (where) => {
      throw new Error(where);
    },
  );
  expect(binnedTakes(scene)).toEqual([]);
  return scene;
}
const idsOf = ({ takes }: TheaterScene) => takes.map((take) => take.takeId);
const keptIn = (text: string): string[] =>
  (JSON.parse(text) as TheaterScene).takes
    .filter((take) => take.status === "kept")
    .map((take) => take.takeId);

describe.each(Object.keys(OLD_PLAYS))("taking over %s", (name) => {
  it("keeps all of it, and a copy of the old file byte for byte", async () => {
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
    const hasBin = keptIn(old).length < takes.length;
    expect(page.steps).toEqual([
      ...[`create ${PATH.play}`, `write ${PATH.play}`],
      ...[`create ${PATH.before}`, `write ${PATH.before}`],
      ...(hasBin ? [`write ${PATH.old}`] : []),
    ]);
    expect(logged(page, "value left out")).toEqual([]);
    expect(logged(page, "error")).toEqual([]);
    expect(await textAt(bed, PATH.before)).toBe(old);
    const left = await textAt(bed, PATH.old);
    expect(left === old).toBe(!hasBin);
    expect(idsOf(await oldPageOf(bed))).toEqual(keptIn(old));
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
    const left = await textAt(whole.bed, PATH.old);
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
      // Nothing of it goes from the old file before the copy is there.
      const inOld = await textAt(bed, PATH.old);
      expect([old, left]).toContain(inOld);
      expect([inOld, await textAt(bed, PATH.before)]).toContain(old);
      // The list says the same before anybody opens it again.
      expect(await bed.page().store.list()).toHaveLength(1);
      const next = bed.page();
      expect(shown(await openLast(next))).toEqual(wanted);
      // Done again it gives the same file.
      expect(await textAt(bed, PATH.play)).toBe(text);
      expect(await textAt(bed, PATH.before)).toBe(old);
      expect(await textAt(bed, PATH.old)).toBe(left);
      expect(await asides(bed)).toEqual([]);
    }
  });
});

const CHAIN = "takes that were cut and gone on from";

const BIN = "a bin that a take still hangs on";

/** `held` with the take that was dropped last back in the scene, written. */
async function broughtBack(held: HeldScene): Promise<TheaterScene> {
  const { scene } = [
    actions.sceneOpened(held.scene),
    actions.takeBroughtBack(),
    actions.takeKept({ takeId: "no" }),
  ].reduce(reduce, reduce(undefined, { type: "" }));
  expect(scene.takes.find((take) => take.takeId === "no")).toMatchObject({
    status: "kept",
  });
  await held.saveScene(scene);
  return scene;
}

// Why these tests matter: a tab with the page of before empties the bin that
// its own file names. A take that came back since would be gone for good.
describe("what a page of before finds of a play", () => {
  it("has nothing in the bin, whatever came back from there since", async () => {
    const { bed } = await phoneWith(BIN);
    const page = bed.page();
    await broughtBack(await openLast(page));
    const { takes } = await oldPageOf(bed);
    // The others are folders that nothing names: they are offered one by one.
    expect(takes.map((take) => take.takeId)).toEqual(["on", "left", "again"]);
    expect(takes.map((take) => [take.againId, take.continuesId])).toEqual(
      Array.from({ length: 3 }, () => [null, undefined]),
    );
  });

  it("has it neither once a disk that was full takes more", async () => {
    for (const refused of [/./, /before/, /write .*before/, /scene/]) {
      const { bed, old } = await phoneWith(BIN);
      const page = bed.page();
      page.failOf = refused;
      const held = await openLast(page);
      expect(await textAt(bed, PATH.old)).toBe(old);
      expect(logged(page, "error").length).toBeGreaterThan(0);
      page.failOf = null;
      const scene = await broughtBack(held);
      expect(idsOf(await oldPageOf(bed))).toEqual(["on", "left", "again"]);
      expect(await textAt(bed, PATH.before)).toBe(old);
      page.die();
      expect((await openLast(bed.page())).scene).toEqual(scene);
    }
  });

  it("has it neither when such a page put something there since", async () => {
    const { bed, old } = await phoneWith(BIN);
    const first = bed.page();
    await openLast(first);
    first.die();
    const mine = await oldPageOf(bed);
    const takes = mine.takes.map((take) =>
      take.takeId === "left" ? { ...take, status: "deleted" as const } : take,
    );
    await bed.disk.write(PATH.old, JSON.stringify({ ...mine, takes }));
    const next = bed.page();
    const { scene } = await openLast(next);
    expect(logged(first, "old page wrote")).toEqual([]);
    expect(logged(next, "old page wrote")).toEqual([
      { kind: "old page wrote", binned: 1 },
    ]);
    expect(idsOf(await oldPageOf(bed))).toEqual(["on", "again"]);
    // It is what the first page took over, and not what is left by now.
    expect(await textAt(bed, PATH.before)).toBe(old);
    expect(scene.takes.find((take) => take.takeId === "left")).toMatchObject({
      status: "kept",
    });
  });

  it("is not said to have been written to when this page was cut off", async () => {
    const { bed } = await phoneWith(BIN);
    const first = bed.page();
    first.failOf = /^write .*scene\.json/;
    await openLast(first);
    first.die();
    const next = bed.page();
    await openLast(next);
    expect(next.steps).toEqual([`write ${PATH.old}`]);
    expect(logged(next, "old page wrote")).toEqual([]);
  });

  it("stays as it is when its copy is not what was written", async () => {
    const { bed, old } = await phoneWith(BIN);
    const page = bed.page();
    const { write } = page.files;
    page.files.write = (path, data) =>
      write(path, path === PATH.before ? "{" : data);
    expect((await openLast(page)).scene.takes).toHaveLength(6);
    expect(logged(page, "error")).toHaveLength(1);
    expect(await textAt(bed, PATH.old)).toBe(old);
    page.die();
    await openLast(bed.page());
    expect(await textAt(bed, PATH.before)).toBe(old);
    expect(idsOf(await oldPageOf(bed))).toEqual(["on", "left", "again"]);
  });

  it("stays as it is while nobody can see what a take hangs on", async () => {
    const { bed, old } = await phoneWith(BIN);
    const page = bed.page();
    page.unreadable = /\/old\//;
    await openLast(page);
    expect(logged(page, "error")).toHaveLength(1);
    expect(await textAt(bed, PATH.old)).toBe(old);
    page.die();
    await openLast(bed.page());
    expect(idsOf(await oldPageOf(bed))).toEqual(["on", "left", "again"]);
  });

  // Why this test matters: what is there by then is not what it was.
  it("is not put in the place of a copy that was spoilt since", async () => {
    const { bed } = await phoneWith(BIN);
    const page = bed.page();
    await openLast(page);
    page.die();
    await bed.disk.write(PATH.before, "{");
    const next = bed.page();
    await openLast(next);
    expect(next.steps).toEqual([]);
    expect(await textAt(bed, PATH.before)).toBe("{");
  });

  it("stays as it is when the new file is not what was written", async () => {
    const { bed, old } = await phoneWith(BIN);
    const page = bed.page();
    const { write } = page.files;
    page.files.write = (path, data) =>
      write(path, path === PATH.play ? "{" : data);
    const held = await openLast(page);
    expect(await textAt(bed, PATH.old)).toBe(old);
    await held.saveScene(held.scene);
    expect(await textAt(bed, PATH.old)).toBe(old);
    expect(await textAt(bed, PATH.before)).toBeNull();
  });

  // Why these tests matter: a take that goes on from one of the bin was acted
  // anywhere in the room. Without that one nothing would say where it stands.
  const [, , on] = (OLD_PLAYS[BIN]!.scene as TheaterScene).takes;
  const pin = {
    ...{ atS: 1, shift: [0.6, 0.2, -1], turn: 0.8, size: 1.5, nod: 0.2 },
    ...{ roll: 0.1, lookAt: null },
  };
  const joint = { shift: [0.4, 0.1, -0.7], turn: 0.9, around: [1.1, -1.9] };
  it.each<[string, Record<string, object>, object]>([
    ["as they were recorded", {}, {}],
    ["with a joint", { on: { joint } }, {}],
    ["with a pin", { old: { pins: [pin] } }, {}],
    [
      "on the way to a pin",
      { old: { pins: [pin, { ...pin, atS: 3, turn: -1 }] } },
      {},
    ],
    [
      "with pins in both",
      { old: { pins: [pin] }, on: { pins: [{ ...pin, atS: 0.9, turn: 2 }] } },
      {},
    ],
    [
      "with a pin in the later one",
      { on: { pins: [{ ...pin, atS: 0.9 }] } },
      {},
    ],
    ["with a pin at its start", { on: { pins: [{ ...pin, atS: 0.02 }] } }, {}],
    [
      "with a base in the older one",
      { old: { pins: undefined } },
      { base: { ...pin, takeId: "old", around: [1, 0.4, -2] } },
    ],
    [
      "with the base of another take",
      { old: { pins: undefined } },
      { base: { ...pin, takeId: "gone", around: [1, 0.4, -2] } },
    ],
    [
      "acted where a base had put it",
      { old: { asActed: true, pins: undefined } },
      { base: { ...pin, takeId: "gone", around: [1, 0.4, -2] } },
    ],
    [
      "after a chain in the bin",
      {
        old: { startS: 1, lengthS: 1.5, continuesId: "bad", pins: undefined },
        bad: { pins: [pin] },
      },
      {},
    ],
    [
      "with another way to move",
      {},
      { movement: { smooth: 1, upright: false } },
    ],
  ])("stands where it stood, %s", async (_, changes, king) => {
    const play = OLD_PLAYS[BIN]!;
    const { actors, takes } = play.scene as TheaterScene;
    const scene = {
      ...play.scene,
      actors: actors.map((one, i) => (i === 0 ? { ...one, ...king } : one)),
      takes: takes.map((take) => ({ ...take, ...changes[take.takeId] })),
    };
    const bed = theaterBed();
    await writeOldPlay(bed.disk, ID, { ...play, scene });
    const page = bed.page();
    const held = await openLast(page);
    const seenOf = async (of: TheaterScene) => {
      const { decided } = await watched(page, { ...held, scene: of }, 7);
      // Every second one is who can be edited where.
      const places = decided.seen.filter((_one, i) => i % 2 === 0);
      return (places as [string, ...number[]][][]).map((all, i) => ({
        atS: i * 0.37,
        king: all.find(([actorId]) => actorId === "king")?.slice(1),
      }));
    };
    const was = await seenOf(held.scene);
    const is = await seenOf(await oldPageOf(bed));
    expect(was.filter((one) => one.king)).not.toEqual([]);
    for (const [i, { atS, king: now }] of is.entries()) {
      const then = was[i]!.king;
      expect(now?.length).toBe(then?.length);
      // At first it still moved over from the take that is not there.
      if (atS < on!.startS + 0.3) continue;
      now!.forEach((v, axis) =>
        expect(v).toBeCloseTo(then![axis] as number, 6),
      );
    }
  });
});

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
    const { bed, old } = await phoneWith(CHAIN);
    const page = bed.page();
    page.failOf = /./;
    const scene = await openLast(page);
    const changed = { ...scene.scene, name: "The other one" };
    await expect(scene.saveScene(changed)).rejects.toThrow("the disk is full");
    expect(page.troubles).toEqual(["the disk is full"]);
    page.failOf = null;
    await scene.flush();
    expect(page.troubles).toEqual(["the disk is full", null]);
    expect(await textAt(bed, PATH.before)).toBe(old);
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
    expect([...(await all.bed.disk.list(ID)).files].sort()).toEqual([
      ...["play.json", "scene-before.json", "scene.json"],
    ]);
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

  it("is none when nothing is in it, for all the files of before", async () => {
    const bed = theaterBed();
    await writeOldScene(bed.disk, ID, NEW_SCENE);
    const page = bed.page();
    const first = await openLast(page);
    expect(await textAt(bed, PATH.before)).not.toBeNull();
    expect(await page.store.list()).toEqual([]);
    await first.leave();
    expect((await bed.disk.list("")).folders).toEqual([]);
  });

  // Why this test matters: a take that was left at another second goes on from
  // another place. It is worked out once, from where the two lie, and holds
  // from then on.
  it("says at which second each take left the one before it", async () => {
    const { bed } = await phoneWith(CHAIN);
    await openLast(bed.page());
    const { takes } = JSON.parse((await textAt(bed, PATH.play))!) as {
      takes: { takeId: string; leftAtS?: number }[];
    };
    expect(takes.map((take) => [take.takeId, take.leftAtS])).toEqual([
      ["k1", undefined],
      ["j1", undefined],
      ["k2", 4.300000000000001 - 1],
      ["k3", 7.1000000000000005 - 4.300000000000001],
    ]);
  });

  // Why this test matters: the old file still names what was deleted for
  // good since.
  it("does not get back what was purged", async () => {
    const { bed, old } = await phoneWith(BIN);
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
    // A file without the purged ones lacks nothing.
    expect([next.refused, await asides(bed)]).toEqual([0, []]);
    expect(await textAt(bed, PATH.before)).toBe(old);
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

  // Why this test matters: a full disk is no reason to write over what
  // somebody else may still read.
  it("is not written over before there is a copy of it", async () => {
    const all = await phoneWith(CHAIN);
    await all.bed.disk.write(PATH.play, SPOILT);
    const whole = all.bed.page();
    const wanted = shown(await openLast(whole));
    for (const at of whole.steps.keys()) {
      const { bed } = await phoneWith(CHAIN);
      await bed.disk.write(PATH.play, SPOILT);
      const page = bed.page();
      page.failOf = refusing(at);
      const opened = await openLast(page).catch(() => null);
      page.die();
      const copies = await asides(bed);
      const texts = await Promise.all(
        [PATH.play, ...copies.map((name) => `${ID}/${name}`)].map((path) =>
          textAt(bed, path),
        ),
      );
      expect(texts).toContain(SPOILT);
      expect(opened?.scene ?? wanted.scene).toEqual(wanted.scene);
      expect(shown(await openLast(bed.page()))).toEqual(wanted);
    }
  });

  // Why these tests matter: the file of before knows nothing of a take that
  // came back from the bin since. As a play it would have it in the bin again,
  // and the next time that is emptied it is gone.
  describe.each([
    ["spoilt", SPOILT],
    ["empty", ""],
  ])("after a take came back, and is %s", (_, spoilt) => {
    const ALL = ["old", "bad", "on", "left", "no", "again"].sort();
    async function check(bed: Bed): Promise<void> {
      const listed = await bed.page().store.list();
      expect(listed).toMatchObject([{ refused: 1, unusable: 1, waiting: 3 }]);
      for (let time = 0; time < 2; time++) {
        const page = bed.page();
        const { scene, found, unusable, refused } = await openLast(page);
        expect(binnedTakes(scene)).toEqual([]);
        const offered = found.map((take) => take.takeId);
        expect(offered).toContain("no");
        expect([...idsOf(scene), ...offered].sort()).toEqual(ALL);
        // The person is told, once and for each time it is opened.
        expect([unusable, refused]).toEqual([[], 1]);
        expect(logged(page, "scene put aside")).toHaveLength(1 - time);
        const [aside] = await asides(bed);
        expect(await textAt(bed, `${ID}/${aside}`)).toBe(spoilt);
        page.die();
      }
    }

    it("loses no recording", async () => {
      const { bed, old } = await phoneWith(BIN);
      const first = bed.page();
      await broughtBack(await openLast(first));
      first.die();
      await bed.disk.write(PATH.play, spoilt);
      await check(bed);
      expect(await textAt(bed, PATH.before)).toBe(old);
    });

    it("loses none when the page ends at any step", async () => {
      const spoiltBed = async () => {
        const { bed } = await phoneWith(BIN);
        const first = bed.page();
        await broughtBack(await openLast(first));
        first.die();
        await bed.disk.write(PATH.play, spoilt);
        return bed;
      };
      const whole = (await spoiltBed()).page();
      await openLast(whole);
      for (const at of whole.steps.keys()) {
        for (const end of [{ dieAt: at }, { failOf: refusing(at) }]) {
          const bed = await spoiltBed();
          const cut = bed.page();
          Object.assign(cut, end);
          await openLast(cut).catch(() => null);
          cut.die();
          const next = await openLast(bed.page());
          expect(binnedTakes(next.scene)).toEqual([]);
          const offered = next.found.map((take) => take.takeId);
          expect([...idsOf(next.scene), ...offered].sort()).toEqual(ALL);
          expect(next.refused).toBeGreaterThan(0);
        }
      }
    });
  });

  // Why this test matters: the copy was made after the play was written. A
  // folder with the one and without the other lost something.
  it("is missed as well when it is not there at all", async () => {
    const { bed } = await phoneWith(BIN);
    const first = bed.page();
    await broughtBack(await openLast(first));
    first.die();
    await bed.disk.remove(PATH.play);
    const page = bed.page();
    const { scene, refused, found } = await openLast(page);
    expect(idsOf(scene)).toEqual(["on", "left", "again"]);
    expect([refused, found.length]).toEqual([1, 3]);
    expect(logged(page, "scene put aside")).toHaveLength(1);
  });

  it("is the one of the copy when both files are spoilt", async () => {
    const { bed, old } = await phoneWith(BIN);
    const first = bed.page();
    await openLast(first);
    first.die();
    await bed.disk.write(PATH.play, SPOILT);
    await bed.disk.write(PATH.old, "{");
    for (let time = 0; time < 2; time++) {
      const page = bed.page();
      const { scene, refused, found } = await openLast(page);
      expect(idsOf(scene)).toEqual(["on", "left", "again"]);
      expect([refused, found.length]).toEqual([2, 3]);
      expect(logged(page, "scene put aside")).toHaveLength(2 - 2 * time);
      page.die();
    }
    expect(await textAt(bed, PATH.before)).toBe(old);
  });

  it("has no bin of before also when nobody can see how a take moved", async () => {
    const { bed } = await phoneWith(BIN);
    await bed.disk.write(PATH.play, SPOILT);
    const page = bed.page();
    page.unreadable = /\/old\//;
    expect(idsOf((await openLast(page)).scene)).toEqual([
      ...["on", "left", "again"],
    ]);
    // That one may stand elsewhere now.
    expect(logged(page, "value left out")).toEqual([
      { kind: "value left out", where: "movement of take old" },
    ]);
  });

  it("has no bin of before also when no copy could be made of that", async () => {
    const { bed, old } = await phoneWith(BIN);
    const first = bed.page();
    first.failOf = /create .*before/;
    await broughtBack(await openLast(first));
    first.die();
    expect(await textAt(bed, PATH.old)).toBe(old);
    await bed.disk.write(PATH.play, SPOILT);
    const next = bed.page();
    next.failOf = /create .*before/;
    const { scene, found } = await openLast(next);
    expect(idsOf(scene)).toEqual(["on", "left", "again"]);
    expect(found.map((take) => take.takeId).sort()).toEqual([
      ...["bad", "no", "old"],
    ]);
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
  /** A play in which something was spoilt since, with its text. */
  async function spoiltPlay(spoil: (play: { clips: object[] }) => object) {
    const { bed } = await phoneWith(CHAIN);
    const first = bed.page();
    await openLast(first);
    first.die();
    const play = JSON.parse((await textAt(bed, PATH.play))!) as {
      clips: object[];
    };
    const text = JSON.stringify(spoil(play));
    await bed.disk.write(PATH.play, text);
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
  ])("lacks %s", (_, spoiltBed, left) => {
    it("is written over only after a copy of it was made", async () => {
      const { bed, text } = await spoiltBed();
      expect(await bed.page().store.list()).toMatchObject([{ refused: 1 }]);
      for (let time = 0; time < 3; time++) {
        const page = bed.page();
        const held = await openLast(page);
        expect(idsOf(held.scene)).toEqual(left);
        expect(held.refused).toBe(1);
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
          const all = [
            PATH.play,
            ...(await asides(bed)).map((o) => `${ID}/${o}`),
          ];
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
      expect(await textAt(bed, PATH.play)).toBe(text);
      expect(await asides(bed)).toEqual([]);
      page.failOf = null;
      expect(idsOf((await openLast(page)).scene)).toEqual(left);
    });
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
