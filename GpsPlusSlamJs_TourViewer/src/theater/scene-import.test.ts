/**
 * Why these tests matter: a file is how a scene gets to another phone and
 * back. It holds the only copy of somebody's acting, so it has to come in
 * whole; and it can come from anybody, so nothing in it may be believed.
 */
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  bytesOf,
  logged,
  openLast,
  playedOf,
  record,
  refusing,
  sliceOf,
  startOf,
  theaterBed,
  trackOf,
  voiceOf,
  withTake,
  type TheaterPage,
} from "../test-support/theater-bed";
import { OLD_PLAYS, writeOldPlay } from "../test-support/old-plays";
import { rawZip } from "../test-support/raw-zip";
import { NEW_SCENE, type TheaterScene } from "../theater-document";
import { exportScene } from "./scene-export";
import type { ImportOutcome } from "./scene-import";
import type { HeldScene } from "./scene-store";
import { sampleHeadMotion } from "./synthetic-head-motion";
import { makeSpeech } from "./voice/test-support/made-speech";

const NOW = new Date(2026, 0, 2, 3, 4);
const encode = (value: unknown): Uint8Array =>
  new TextEncoder().encode(
    typeof value === "string" ? value : JSON.stringify(value),
  );

async function opened(
  opening: Promise<HeldScene | string>,
): Promise<HeldScene> {
  const scene = await opening;
  if (typeof scene === "string") throw new Error(`the scene is ${scene}`);
  return scene;
}

/** The scene that came of a file; it has to have come. */
function idOf(outcome: ImportOutcome): string {
  if (outcome.is !== "imported") {
    throw new Error(`not imported: ${JSON.stringify(outcome)}`);
  }
  return outcome.sceneId;
}

// ---- files as the page writes them ----

/** A scene with a kept take of two seconds, one of its bin and one that waits,
 *  and its file. */
async function exported() {
  const bed = theaterBed();
  const page = bed.page();
  const from = await openLast(page);
  const kept = await record(from, 2);
  const binned = await record(from, 1, { startS: 20 });
  const waiting = await record(from, 2, { startS: 40 });
  for (const { takeId } of [kept, binned, waiting]) await from.save(takeId);
  const scene: TheaterScene = {
    ...withTake(withTake(from.scene, kept), binned, "deleted"),
    name: "A play",
  };
  await from.saveScene(scene);
  const log = page.log.text();
  const { blob } = await exportScene(from, scene, log, NOW);
  page.die();
  return { bed, from: from.sceneId, blob, scene, kept, binned, waiting };
}

/** What `exported` gives, with the page of another phone, which has a scene of
 *  its own open. */
async function received() {
  const sent = await exported();
  const bed = theaterBed();
  const page = bed.page();
  const mine = await openLast(page);
  const take = await record(mine, 1);
  await mine.save(take.takeId);
  await mine.saveScene(withTake(mine.scene, take));
  page.steps.length = 0;
  return { ...sent, bed, page, mine };
}

async function expectWhole(
  scene: HeldScene,
  sent: Pick<Awaited<ReturnType<typeof exported>>, "kept" | "waiting" | "from">,
): Promise<void> {
  expect(scene.scene).toEqual({
    ...NEW_SCENE,
    name: "A play",
    importedFrom: sent.from,
    takes: [{ ...sent.kept, status: "kept" }],
  });
  expect(scene.found).toEqual([sent.waiting]);
  expect(scene.unusable).toEqual([]);
  for (const { takeId } of [sent.kept, sent.waiting]) {
    expect(await playedOf(await scene.read(takeId))).toEqual({
      isWhole: true,
      lengthS: 2,
      voice: voiceOf(2),
      frames: 9,
    });
  }
}

const foldersOf = async (
  bed: Pick<ReturnType<typeof theaterBed>, "disk">,
): Promise<readonly string[]> => (await bed.disk.list("")).folders;

describe("a scene out of a file", () => {
  // Why this test matters: this is what the file is for.
  it("is there with everything that was handed over, beside the others", async () => {
    const all = await received();
    const { bed, page, mine, blob, from } = all;
    const outcome = await page.store.importFile(blob);
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
    const sceneId = idOf(outcome);
    expect([mine.sceneId, from]).not.toContain(sceneId);
    expect(await foldersOf(bed)).toEqual([mine.sceneId, sceneId]);
    const { files } = await bed.disk.list(sceneId);
    expect([...files].sort()).toEqual(["log.json", "play.json"]);
    // It opens none, and not at the next start either.
    await mine.saveScene(mine.scene);
    page.die();
    const next = bed.page();
    expect((await openLast(next)).sceneId).toBe(mine.sceneId);
    await expectWhole(await opened(next.store.open(sceneId)), all);
    expect(await bed.page().store.list()).toMatchObject([
      { sceneId, importedFrom: from, waiting: 1, name: "A play" },
      { sceneId: mine.sceneId, importedFrom: null },
    ]);
  });

  // Why this test matters: whoever opens the same file twice may have changed
  // the first copy. It must not be written over.
  it("is another one each time, and says which one it was made as", async () => {
    const { page, blob, from } = await received();
    const first = idOf(await page.store.importFile(blob));
    const second = idOf(await page.store.importFile(blob));
    expect(first).not.toBe(second);
    const copies = await page.store.list();
    expect(
      copies.filter((one) => one.importedFrom === from).map((o) => o.sceneId),
    ).toEqual([second, first]);
  });

  // Why this test matters: whoever handed a play over looks for it by its
  // name when it comes back, through however many phones it went. Two copies
  // on one phone are two scenes all the same.
  it("is the same play through every file, and a scene of its own", async () => {
    const { bed, page, blob, from } = await received();
    const [first, second] = [
      idOf(await page.store.importFile(blob)),
      idOf(await page.store.importFile(blob)),
    ];
    const copy = await opened(page.store.open(first));
    expect([copy.playId, copy.scene.importedFrom]).toEqual([from, from]);
    expect((await opened(page.store.open(second))).playId).toBe(from);
    const given = { ...PLAY, playId: "talk-7" };
    const handed = rawZip(filesWith({ "play.json": given }));
    const third = await opened(
      page.store.open(idOf(await page.store.importFile(handed))),
    );
    const { blob: back } = await exportScene(third, third.scene, "", NOW);
    const elsewhere = theaterBed().page();
    const last = await opened(
      elsewhere.store.open(idOf(await elsewhere.store.importFile(back))),
    );
    expect(last.playId).toBe("talk-7");
    expect(last.scene).toEqual(third.scene);
    const file = await bed.disk.read(`${third.sceneId}/play.json`);
    expect(JSON.parse(await file!.text())).toMatchObject({
      playId: "talk-7",
      takes: [{ takeId: "0abc", recordedS: 1 }],
    });
  });

  // Why this test matters: a copy is saved for later, and later the page is a
  // newer one.
  it.each(Object.entries(OLD_PLAYS))(
    "is there from a file of the page of before: %s",
    async (_, play) => {
      const from = "0mjwe5ig0-abcd";
      const old = theaterBed();
      await writeOldPlay(old.disk, from, play);
      const names = async (at: string) =>
        (await old.disk.list(at)).files.map((name) => `${at}/${name}`);
      const { folders } = await old.disk.list(from);
      const scene = JSON.parse(JSON.stringify(play.scene)) as TheaterScene;
      const inBin = scene.takes.filter((take) => take.status !== "kept");
      const files = [
        {
          name: "scene.json",
          data: encode({ importedFrom: from, ...scene }),
        },
      ];
      for (const takeId of folders) {
        // As the export did: nothing of what somebody decided against.
        if (inBin.some((take) => take.takeId === takeId)) continue;
        for (const path of await names(`${from}/${takeId}`)) {
          const data = await bytesOf((await old.disk.read(path))!);
          const name = path.slice(from.length + 1);
          files.push({ name, data: new Uint8Array(data) });
        }
      }
      const page = theaterBed().page();
      const outcome = await page.store.importFile(rawZip(files));
      expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
      const copy = await opened(page.store.open(idOf(outcome)));
      const here = await opened(old.page().store.open(from));
      const origin = scene.importedFrom ?? from;
      expect(copy.playId).toBe(origin);
      expect(here.playId).toBe(origin);
      const isLeft = ({ takeId }: { takeId: string }): boolean =>
        !inBin.some((take) => take.takeId === takeId);
      const placeOf = ({ ...take }: TheaterScene["takes"][number]) => [
        ...[take.takeId, take.startS, take.lengthS, take.status],
        ...[take.pins, take.joint],
      ];
      expect(copy.scene.takes.map(placeOf)).toEqual(
        here.scene.takes.filter(isLeft).map(placeOf),
      );
      expect(copy.scene.actors.map((one) => one.voice)).toEqual(
        here.scene.actors.map((one) => one.voice),
      );
      expect(copy.found).toEqual(here.found);
      for (const { takeId } of [...copy.scene.takes, ...copy.found]) {
        const [a, b] = [await copy.read(takeId), await here.read(takeId)];
        expect(await playedOf(a)).toEqual(await playedOf(b));
        expect(a!.track).toEqual(b!.track);
      }
    },
  );

  // Why this test matters: a real voice is thousands of bytes with any value,
  // and a real movement is no straight line.
  it("has the voice and the movement byte for byte", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const { samples, rate } = makeSpeech();
    const track = sampleHeadMotion("walk", { rateHz: 60, durationS: 3 });
    const live = await scene.begin(startOf());
    for (let n = 0; n < 3; n++) {
      const slice = samples.slice(n * rate, (n + 1) * rate);
      live.add(new Blob([slice]), {
        times: track.times.filter((t) => t <= n + 1),
        poses: track.poses.filter((_, i) => track.times[i]! <= n + 1),
      });
    }
    const lengthS = live.end(3, { voiceS: 15.5, poseMs: 63_000 }, track);
    const { takeId } = live;
    await scene.save(takeId);
    const take = { takeId, actorId: "king", startS: 4, lengthS, againId: null };
    const kept = withTake(scene.scene, take);
    const { blob } = await exportScene(scene, kept, "", NOW);
    const copyId = idOf(await page.store.importFile(blob));
    const before = await scene.read(takeId);
    const copy = await opened(page.store.open(copyId, scene));
    const after = await copy.read(takeId);
    expect(after).toEqual({ ...before, voice: expect.any(Blob) });
    expect(await bytesOf(after!.voice)).toEqual(await bytesOf(before!.voice));
    expect(after!.voice.size).toBe(3 * rate * 4);
  });

  // Why this test matters: takes nobody decided about go along in the file,
  // for a voice must not get lost without a word. They wait there too.
  it("offers what waited, also a take that was cut off", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const scene = await openLast(page);
    const live = await scene.begin(startOf());
    live.add(sliceOf(0), trackOf(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    page.die();
    const next = bed.page();
    const found = await openLast(next);
    const { blob } = await exportScene(found, found.scene, "", NOW);
    const copyId = idOf(await next.store.importFile(blob));
    const copy = await opened(next.store.open(copyId, found));
    expect(copy.found).toEqual(found.found);
    expect(copy.found).toHaveLength(1);
  });

  // Why this test matters: what waits and is no take of this scene cannot be
  // offered by anybody. The person hears that something was left out.
  it("is there without what cannot be offered, and counts it", async () => {
    const { blob, bed, page } = await received();
    const files = await entriesOf(blob);
    const strange = [
      ["0later/take-start.json", encode({ version: 2 })],
      ["0later/voice-0.webm", encode("x")],
      ["scene-deleted/take-start.json", encode({ version: 1 })],
      ["notes.txt", encode("hello")],
      ["0later/deeper/voice-0.webm", encode("x")],
    ] as const;
    const outcome = await page.store.importFile(
      rawZip([...files, ...strange.map(([name, data]) => ({ name, data }))]),
    );
    expect(outcome).toMatchObject({ is: "imported", skipped: 5 });
    const folder = await bed.disk.list(idOf(outcome));
    expect(folder.folders).toHaveLength(2);
    expect(logged(page, "file opened")).toEqual([
      { kind: "file opened", outcome: "imported", skipped: 5 },
    ]);
  });

  // Why this test matters: the browser may clear what nobody asked it to keep,
  // and the file may be deleted after it was opened.
  it("is asked to be kept", async () => {
    const { blob } = await exported();
    const page = theaterBed().page();
    idOf(await page.store.importFile(blob));
    expect(page.asked).toBe(1);
  });
});

/** The files in a zip that packs nothing. */
async function entriesOf(
  blob: Blob,
): Promise<{ name: string; data: Uint8Array }[]> {
  const { BlobReader, Uint8ArrayWriter, ZipReader } =
    await import("@zip.js/zip.js");
  const reader = new ZipReader(new BlobReader(blob));
  const files: { name: string; data: Uint8Array }[] = [];
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    files.push({
      name: entry.filename,
      data: await entry.getData(new Uint8ArrayWriter()),
    });
  }
  await reader.close();
  return files;
}

describe("a file that ends halfway", () => {
  // Why this test matters: half a scene that is offered looks like a whole one
  // that lost its takes. Whenever the page is gone, the next one shows all of
  // it or none, and everything else is as it was.
  it("is a whole scene or none, whenever the page is gone", async () => {
    const complete = await received();
    idOf(await complete.page.store.importFile(complete.blob));
    const { steps } = complete.page;
    expect(steps.length).toBeGreaterThan(25);
    expect(steps.at(-1)).toMatch(/^remove .*scene-importing$/);
    const seen = { whole: 0, none: 0 };
    for (let dieAt = 0; dieAt <= steps.length; dieAt++) {
      const all = await received();
      const { bed, page, mine } = all;
      page.dieAt = dieAt;
      await page.store.importFile(all.blob).catch(() => null);
      page.die();
      const next = bed.page();
      const ids = (await next.store.list()).map((one) => one.sceneId);
      const last = await openLast(next);
      expect(last.sceneId).toBe(mine.sceneId);
      expect(last.scene.takes).toHaveLength(1);
      const [copyId, ...others] = ids.filter((id) => id !== mine.sceneId);
      expect(others).toEqual([]);
      // The start has cleaned up.
      const left = copyId === undefined ? 1 : 2;
      expect(await foldersOf(bed)).toHaveLength(left);
      seen[copyId === undefined ? "none" : "whole"] += 1;
      if (copyId === undefined) continue;
      await expectWhole(await opened(next.store.open(copyId)), all);
    }
    expect(seen).toEqual({ whole: 1, none: steps.length });
  });

  // Why this test matters: a file can be larger than what is left on the
  // phone. The person hears that, and has as much room as before.
  it("leaves nothing behind when the disk refuses a step", async () => {
    const complete = await received();
    idOf(await complete.page.store.importFile(complete.blob));
    for (const step of complete.page.steps.keys()) {
      const { bed, page, mine, blob } = await received();
      page.failOf = refusing(step);
      const outcome = await page.store
        .importFile(blob)
        .catch((e: unknown) => (e as Error).name);
      const isMark = step === complete.page.steps.length - 1;
      expect(outcome).toEqual(
        isMark ? "QuotaExceededError" : { is: "refused", because: "disk full" },
      );
      expect(await foldersOf(bed)).toEqual([mine.sceneId]);
      expect(await page.store.list()).toHaveLength(1);
      // The scene of the page goes on, and the next try succeeds.
      await mine.saveScene(mine.scene);
      page.failOf = null;
      idOf(await page.store.importFile(blob));
    }
  });

  // Why this test matters: from the first refusal on a full disk takes nothing
  // more, not even the smallest file.
  it("leaves nothing behind on a disk that stays full", async () => {
    const { bed, page, mine, blob } = await received();
    page.failOf = /write .*voice-1/;
    expect(await page.store.importFile(blob)).toEqual({
      is: "refused",
      because: "disk full",
    });
    page.failOf = /create|write/;
    expect(await page.store.importFile(blob)).toMatchObject({
      because: "disk full",
    });
    expect(await foldersOf(bed)).toEqual([mine.sceneId]);
    expect(page.troubles).toEqual([]);
  });

  // Why this test matters: a file of a gigabyte takes its time, and Cancel has
  // to mean it.
  it("leaves nothing behind when it is called off, at any moment", async () => {
    const complete = await received();
    idOf(await complete.page.store.importFile(complete.blob));
    const all = complete.page.steps.length;
    const outcomes: string[] = [];
    for (let at = 0; at <= all; at++) {
      const { bed, page, mine, blob } = await received();
      const calling = new AbortController();
      let taken = 0;
      page.failOf = {
        test() {
          if (taken++ === at) calling.abort();
          return false;
        },
      } as unknown as RegExp;
      const { is } = await page.store.importFile(blob, calling.signal);
      outcomes.push(is);
      const folders = await foldersOf(bed);
      expect(folders).toHaveLength(is === "imported" ? 2 : 1);
      expect(folders).toContain(mine.sceneId);
    }
    // Once the mark goes it is too late.
    expect(outcomes.slice(-2)).toEqual(["imported", "imported"]);
    expect(new Set(outcomes.slice(0, -2))).toEqual(new Set(["called off"]));
    const { page, blob } = await received();
    const early = AbortSignal.abort();
    expect(await page.store.importFile(blob, early)).toEqual({
      is: "called off",
    });
    expect(page.steps).toEqual([]);
  });

  // Why this test matters: another tab must not offer it while it is written,
  // nor clean it up as a page that is gone.
  it("is no scene yet for another tab", async () => {
    const { bed, page, mine, blob } = await received();
    page.holdOf = /write .*voice-1/;
    const importing = page.store.importFile(blob);
    await expect.poll(() => page.steps.at(-1)).toMatch(/voice-1/);
    const tab = bed.page();
    expect(await tab.store.list()).toHaveLength(1);
    expect(await tab.store.openLast()).toBe("busy");
    const folder = (await foldersOf(bed)).find((id) => id !== mine.sceneId)!;
    expect(await tab.store.open(folder)).toBe("busy");
    page.release();
    const sceneId = idOf(await importing);
    await opened(tab.store.open(sceneId));
  });
});

// ---- files that nobody honest writes ----

const KING = { actorId: "king", libraryId: "builtin:king", name: "The King" };
const TAKE = {
  takeId: "0abc",
  actorId: "king",
  startS: 4,
  lengthS: 1,
  againId: null,
  status: "kept",
};
const SCENE = { version: 1, actors: [KING], takes: [TAKE] };
/** The same as this page writes it. */
const PLAY = {
  version: 2,
  playId: "play",
  cast: [KING],
  takes: [{ takeId: "0abc", actorId: "king", againId: null }],
  clips: [
    {
      ...{ clipId: "0abc", takeId: "0abc", fromS: 0, toS: 1, startS: 4 },
      status: "kept",
    },
  ],
};
const END = { version: 1, lengthS: 1, voiceChunks: 1, poseChunks: 1 };

/** The files of a scene with one take, by name; `null` leaves one out. */
function filesWith(
  changed: Readonly<Record<string, unknown>> = {},
): { name: string; data: Uint8Array }[] {
  const all: Record<string, unknown> = {
    "scene.json": SCENE,
    "0abc/take-start.json": { version: 1, ...startOf() },
    "0abc/pose-0.f32": new Uint8Array(
      new Float32Array([0, 0, 1, 0, 0, 0, 0, 1]).buffer,
    ),
    "0abc/voice-0.webm": new Uint8Array([1, 2, 3]),
    "0abc/take.json": END,
    ...changed,
  };
  return Object.entries(all).flatMap(([name, value]) => {
    if (value === null) return [];
    const data = value instanceof Uint8Array ? value : encode(value);
    return [{ name, data }];
  });
}

async function outcomeOf(
  file: Blob,
): Promise<{ outcome: ImportOutcome; page: TheaterPage }> {
  const bed = theaterBed();
  const page = bed.page();
  const outcome = await page.store.importFile(file);
  const isImported = outcome.is === "imported";
  expect(await foldersOf(bed)).toHaveLength(isImported ? 1 : 0);
  return { outcome, page };
}

/** Why `file` is refused before anything is written; more than that when it is
 *  not. */
async function refusalOf(file: Blob): Promise<object> {
  const { outcome, page } = await outcomeOf(file);
  const { is, ...refusal } = outcome;
  const isUnwritten = is === "refused" && page.steps.length === 0;
  return isUnwritten ? refusal : { outcome, steps: page.steps };
}

describe("a file that is refused", () => {
  it("is taken when nothing is wrong with it", async () => {
    const { outcome } = await outcomeOf(rawZip(filesWith()));
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
  });

  // Why these tests matter: the person has to know whether to look for
  // another file, to ask for it again, or to free some space.
  const missing = { because: "missing", actorName: "The King", takeId: "0abc" };
  it.each<[string, Record<string, unknown>, object]>([
    ["no scene in it", { "scene.json": null }, { because: "no scene" }],
    [
      "one of another program",
      { "scene.json": { a: 1 } },
      { because: "no scene" },
    ],
    ["a spoilt scene", { "scene.json": "{" }, { because: "damaged" }],
    [
      "a play of a later version, whatever is beside it",
      { "play.json": { version: 3 } },
      { because: "newer" },
    ],
    [
      "a play that plays one take twice",
      {
        "play.json": {
          ...PLAY,
          clips: [...PLAY.clips, { ...PLAY.clips[0]!, clipId: "b" }],
        },
      },
      { because: "newer" },
    ],
    [
      "a spoilt play, whatever is beside it",
      { "play.json": "{" },
      { because: "damaged" },
    ],
    [
      "a play whose clip has no take",
      { "play.json": { ...PLAY, takes: [] } },
      { because: "damaged" },
    ],
    [
      "a scene that contradicts itself",
      { "scene.json": { ...SCENE, takes: [TAKE, TAKE] } },
      { because: "damaged" },
    ],
    [
      // Its way would be walked in small steps until the page stands still.
      "a take of years",
      { "scene.json": { ...SCENE, takes: [{ ...TAKE, lengthS: 1e8 }] } },
      { because: "damaged" },
    ],
    [
      "a take that begins in years",
      { "scene.json": { ...SCENE, takes: [{ ...TAKE, startS: 1e8 }] } },
      { because: "damaged" },
    ],
    [
      "a scene of a later version",
      { "scene.json": { ...SCENE, version: 2 } },
      { because: "newer" },
    ],
    [
      "a take that would leave the folder",
      { "scene.json": { ...SCENE, takes: [{ ...TAKE, takeId: "../x" }] } },
      { because: "damaged" },
    ],
    [
      "no voice of a take",
      { "0abc/voice-0.webm": null },
      { ...missing, what: "voice" },
    ],
    [
      "no movement of a take",
      { "0abc/pose-0.f32": null },
      { ...missing, what: "movement" },
    ],
    [
      "neither",
      { "0abc/pose-0.f32": null, "0abc/voice-0.webm": null },
      { ...missing, what: "voice and movement" },
    ],
  ])("has %s", async (_name, changed, refusal) => {
    expect(await refusalOf(rawZip(filesWith(changed)))).toEqual(refusal);
  });

  // Why these tests matter: only reading the take tells. It is on the disk by
  // then and has to go again.
  it.each<[string, Record<string, unknown>, object]>([
    [
      "less voice than the take had",
      { "0abc/take.json": { ...END, voiceChunks: 2 } },
      { ...missing, what: "voice" },
    ],
    [
      "less movement than the take had",
      { "0abc/take.json": { ...END, poseChunks: 2 } },
      { ...missing, what: "movement" },
    ],
    [
      "an empty voice",
      { "0abc/voice-0.webm": "" },
      { ...missing, what: "voice" },
    ],
    [
      "a movement that is none",
      { "0abc/pose-0.f32": "abc" },
      { ...missing, what: "movement" },
    ],
    ["no end of a take", { "0abc/take.json": null }, { because: "damaged" }],
    [
      "no start of a take",
      { "0abc/take-start.json": null },
      { because: "damaged" },
    ],
    [
      "a take of a later version",
      { "0abc/take-start.json": { version: 3 } },
      { because: "newer" },
    ],
    [
      "wrong types in a take",
      { "0abc/take-start.json": [1] },
      { because: "damaged" },
    ],
    [
      "wrong types in its end",
      { "0abc/take.json": { version: 1, lengthS: "1", voiceChunks: {} } },
      { because: "damaged" },
    ],
  ])("has %s", async (_name, changed, refusal) => {
    const { outcome } = await outcomeOf(rawZip(filesWith(changed)));
    expect(outcome).toEqual({ is: "refused", ...refusal });
  });

  // Why this test matters: a file from elsewhere has no take to offer again in
  // place of one that is broken. What was in the bin there nobody misses.
  it("has a broken clip, unless that is one of the bin", async () => {
    const other = { ...PLAY.clips[0]!, clipId: "b", takeId: "b", toS: null };
    const playWith = (status: string) =>
      rawZip(
        filesWith({
          "play.json": {
            ...PLAY,
            takes: [...PLAY.takes, { ...PLAY.takes[0]!, takeId: "b" }],
            clips: [...PLAY.clips, { ...other, status }],
          },
        }),
      );
    expect(await refusalOf(playWith("kept"))).toEqual({ because: "damaged" });
    const { outcome } = await outcomeOf(playWith("deleted"));
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
  });

  it("is no zip, an empty file or half of one", async () => {
    const whole = rawZip(filesWith());
    for (const [file, because] of [
      [new Blob(["a letter to my aunt"]), "no scene"],
      [new Blob([]), "no scene"],
      [whole.slice(0, whole.size / 2), "damaged"],
      [whole.slice(0, whole.size - 30), "damaged"],
      [rawZip([]), "no scene"],
    ] as const) {
      expect(await refusalOf(file)).toEqual({ because });
    }
  });

  // Why this test matters: this is how a play comes from somebody who wrote
  // it: with its figures or its text, and nothing recorded yet.
  it("is taken when it has only a cast or a script", async () => {
    const lines = [{ id: "l", actorId: "king", text: "Hello" }];
    const bare = { ...PLAY, takes: [], clips: [] };
    for (const play of [
      { ...bare, cast: [{ actorId: "ada", name: "Ada" }] },
      { ...bare, cast: NEW_SCENE.actors, parts: [{ lines }] },
    ]) {
      const file = rawZip([{ name: "play.json", data: encode(play) }]);
      const { outcome, page } = await outcomeOf(file);
      const scene = await opened(page.store.open(idOf(outcome)));
      expect(scene.scene).toMatchObject({ takes: [] });
      expect(await page.store.list()).toHaveLength(1);
    }
    const nothing = { ...bare, cast: NEW_SCENE.actors };
    const file = rawZip([{ name: "play.json", data: encode(nothing) }]);
    expect((await outcomeOf(file)).outcome).toEqual({
      is: "refused",
      because: "nothing in it",
    });
  });

  // Why this test matters: a scene in which nothing is would be made, not be
  // in the list, and the person would look for it.
  it("has nothing in it", async () => {
    const empty = { ...SCENE, actors: NEW_SCENE.actors, takes: [] };
    const alone = (scene: object): Blob =>
      rawZip([{ name: "scene.json", data: encode(scene) }]);
    const { outcome } = await outcomeOf(alone(empty));
    expect(outcome).toEqual({ is: "refused", because: "nothing in it" });
    const bin = { ...empty, takes: [{ ...TAKE, status: "deleted" }] };
    expect((await outcomeOf(alone(bin))).outcome).toEqual({
      is: "refused",
      because: "nothing in it",
    });
    const named = await outcomeOf(alone({ ...empty, name: "A" }));
    expect(named.outcome).toMatchObject({ is: "imported" });
  });

  // Why this test matters: a phone's file picker can name a file that is in a
  // cloud and does not come.
  it("is not given by the phone", async () => {
    const file = rawZip(filesWith());
    const failure = Object.assign(new Error("gone"), {
      name: "NotReadableError",
    });
    for (const from of [0, 2]) {
      let asked = 0;
      const sick = new Proxy(file, {
        get(target, key): unknown {
          if (key === "slice" && asked++ >= from) {
            return () => ({ arrayBuffer: () => Promise.reject(failure) });
          }
          const value: unknown = Reflect.get(target, key, target);
          if (typeof value !== "function") return value;
          return (...all: unknown[]): unknown =>
            Reflect.apply(value, target, all);
        },
      });
      expect(await refusalOf(sick)).toEqual({ because: "not readable" });
    }
  });

  // Why this test matters: a disk that is broken is no fault of the file. It is
  // told as what it is, and nothing stays.
  it("is not blamed for a disk that does not give what was written", async () => {
    const bed = theaterBed();
    const page = bed.page();
    page.unreadable = /take-start/;
    const file = rawZip(filesWith());
    await expect(page.store.importFile(file)).rejects.toThrow("bad sector");
    expect(await foldersOf(bed)).toEqual([]);
  });
});

describe("a file that means harm", () => {
  // Why this test matters: a name is where a program writes. None of these may
  // be a path, whatever it looks like.
  it.each([
    "../last-used",
    "../../x",
    "/etc/passwd",
    "0abc/../../x",
    "0abc/../scene-deleted",
    "C:\\x",
  ])("is refused with the way out %j", async (name) => {
    const file = rawZip([...filesWith(), { name, data: encode("x") }]);
    expect(await refusalOf(file)).toEqual({ because: "damaged" });
  });

  it("writes nowhere but into its own folder", async () => {
    const names = [
      "..\\x",
      "0abc\\voice-0.webm",
      "scene-deleted",
      "scene-importing",
      "last-used",
      "./scene.json",
      "scene.json/voice-0.webm",
      "scene.json\u0000",
      "0abc/voice-0.webm.crswap",
      `0abc/voice-${"1".repeat(300)}.webm`,
      "0abc/deeper/voice-0.webm",
      "__proto__/voice-0.webm.x",
      "",
    ];
    const bed = theaterBed();
    const page = bed.page();
    const outcome = await page.store.importFile(
      rawZip([
        ...filesWith(),
        ...names.map((name) => ({ name, data: encode("x") })),
      ]),
    );
    const sceneId = idOf(outcome);
    expect(outcome).toMatchObject({ skipped: names.length });
    expect(await bed.disk.list("")).toEqual({ folders: [sceneId], files: [] });
    const outside = page.steps.filter(
      (step) => !step.split(" ")[1]!.startsWith(`${sceneId}/`),
    );
    expect(outside).toEqual([]);
    expect(await bed.disk.list(sceneId)).toEqual({
      folders: ["0abc"],
      files: ["play.json"],
    });
  });

  // Why this test matters: no disk makes a file of so long a name. It would
  // look like a phone that is broken.
  it("leaves out a name that is longer than a disk takes", async () => {
    const name = `scene-refused-${"a".repeat(300)}.json`;
    const file = rawZip(filesWith({ [name]: "{" }));
    const { outcome } = await outcomeOf(file);
    expect(outcome).toMatchObject({ is: "imported", skipped: 1 });
  });

  // Why this test matters: the name stands in a sentence of this page. Letters
  // that turn it around would make another sentence of it.
  it("gives a name that can stand in a sentence", async () => {
    const named = (name: string): Blob => {
      const actors = SCENE.actors.map((actor) => ({ ...actor, name }));
      const scene = { ...SCENE, actors };
      const lacks = { "scene.json": scene, "0abc/voice-0.webm": null };
      return rawZip(filesWith(lacks));
    };
    const { outcome } = await outcomeOf(
      named(`The \u202e King\n${"x".repeat(90)}`),
    );
    expect(outcome).toMatchObject({
      because: "missing",
      actorName: `The King ${"x".repeat(31)}`,
    });
    const nobody = await outcomeOf(named("\u202e"));
    expect(nobody.outcome).toMatchObject({ because: "missing", actorName: "" });
  });

  // Why this test matters: the id of a take is the name of a folder. One that
  // is that of another scene must stay within the new one.
  it("does not reach another scene with the id of a take", async () => {
    const { bed, page, mine } = await received();
    const { sceneId } = mine;
    const files = filesWith({
      "scene.json": { ...SCENE, takes: [{ ...TAKE, takeId: sceneId }] },
    }).map(({ name, data }) => ({
      name: name.replace("0abc", sceneId),
      data,
    }));
    const before = await bed.disk.list(sceneId);
    const copyId = idOf(await page.store.importFile(rawZip(files)));
    expect(await bed.disk.list(sceneId)).toEqual(before);
    expect((await bed.disk.list(copyId)).folders).toEqual([sceneId]);
    // One with the name of the mark could hide the mark.
    const marked = files.map(({ name, data }) => ({
      name: name.replace(sceneId, "scene-deleted"),
      data:
        name === "scene.json"
          ? encode({ ...SCENE, takes: [{ ...TAKE, takeId: "scene-deleted" }] })
          : data,
    }));
    const outcome = await page.store.importFile(rawZip(marked));
    expect(outcome).toMatchObject({ is: "refused", because: "missing" });
  });

  // Why this test matters: of two files with one name a person would hear the
  // one and another program show the other.
  it("is refused with one name twice", async () => {
    for (const name of ["scene.json", "0abc/voice-0.webm"]) {
      const files = filesWith();
      const twice = files.find((file) => file.name === name)!;
      expect(await refusalOf(rawZip([...files, twice]))).toEqual({
        because: "damaged",
      });
    }
    const other = { name: "notes.txt" };
    const { outcome } = await outcomeOf(rawZip([...filesWith(), other, other]));
    expect(outcome).toMatchObject({ is: "imported", skipped: 2 });
  });

  // Why this test matters: a list of a million names would fill the memory of
  // a phone before anything of it is looked at.
  it("is refused with more files than a scene has", async () => {
    const many = (count: number): Blob =>
      rawZip([
        ...filesWith(),
        ...Array.from({ length: count }, (_, i) => ({ name: `x/${i}` })),
      ]);
    for (const count of [200_000, 1_000_000]) {
      expect(await refusalOf(many(count))).toEqual({ because: "too large" });
    }
    // Sixty takes of three minutes are an evening, and have that many.
    const { outcome } = await outcomeOf(many(22_000));
    expect(outcome).toMatchObject({ is: "imported", skipped: 22_000 });
    const slices = Array.from({ length: 2001 }, (_, i) => ({
      name: `0abc/voice-${i + 1}.webm`,
    }));
    expect(await refusalOf(rawZip([...filesWith(), ...slices]))).toEqual({
      because: "too large",
    });
  }, 30_000);

  // Why this test matters: a few thousand bytes can unpack to more than a
  // phone has. What the list says of a size may be a lie as well.
  it("is refused when it unpacks to more than a scene has", async () => {
    const zeros = new Uint8Array(200 * 1024 * 1024);
    const packed = new Uint8Array(deflateRawSync(zeros));
    expect(packed.length).toBeLessThan(300_000);
    const bomb = (name: string, size?: number): Blob =>
      rawZip([
        ...filesWith({ [name]: null }),
        { name, data: packed, method: 8, size: size ?? zeros.length },
      ]);
    for (const name of [
      "scene.json",
      "0abc/voice-0.webm",
      "0abc/pose-0.f32",
      "0abc/take.json",
    ]) {
      expect(await refusalOf(bomb(name))).toEqual({ because: "too large" });
      const { outcome } = await outcomeOf(bomb(name, 100));
      expect(outcome).toMatchObject({ is: "refused" });
    }
    // Each of them small enough, and all of them two gigabytes.
    const slice = new Uint8Array(deflateRawSync(zeros.slice(0, 16e6)));
    const all = Array.from({ length: 130 }, (_, i) => ({
      name: `0abc/voice-${i + 1}.webm`,
      data: slice,
      method: 8,
      size: 16e6,
    }));
    expect(await refusalOf(rawZip([...filesWith(), ...all]))).toEqual({
      because: "too large",
    });
  }, 30_000);

  it("is refused above a gigabyte without a look into it", async () => {
    const huge = new Proxy(rawZip(filesWith()), {
      get: (target, key) =>
        key === "size"
          ? 2 ** 30 + 1
          : (Reflect.get(target, key, target) as unknown),
    });
    expect(await refusalOf(huge)).toEqual({ because: "too large" });
  });

  // Why this test matters: one wrong bit in a voice is a crack that nobody can
  // explain, or a take that does not play at all.
  it("is refused when a file in it was changed on its way", async () => {
    const files = filesWith().map((file) => ({ ...file, checkSum: 1 }));
    expect(await refusalOf(rawZip(files))).toEqual({ because: "damaged" });
    const [scene, ...others] = files;
    const { outcome } = await outcomeOf(
      rawZip([{ name: scene!.name, data: scene!.data }, ...others]),
    );
    expect(outcome).toEqual({ is: "refused", because: "damaged" });
  });

  // Why this test matters: wrong types are what a file by hand or by another
  // program has. Each of them is refused or left out, and none is a crash.
  it("is refused or cleaned with wrong types anywhere", async () => {
    const wrong = [null, true, 3, -1, "x", [], {}, [[1]], { a: null }];
    for (const value of wrong) {
      for (const [key, inTake] of [
        ["name", false],
        ["importedFrom", false],
        ["actors", false],
        ["takes", false],
        ["version", false],
        ["takeId", true],
        ["startS", true],
        ["pins", true],
        ["joint", true],
        ["continuesId", true],
      ] as const) {
        const scene = inTake
          ? { ...SCENE, takes: [{ ...TAKE, [key]: value }] }
          : { ...SCENE, [key]: value };
        const { outcome, page } = await outcomeOf(
          rawZip(filesWith({ "scene.json": scene })),
        );
        expect(["imported", "refused"]).toContain(outcome.is);
        if (outcome.is !== "imported") continue;
        await opened(page.store.open(outcome.sceneId));
      }
      for (const [key, of] of [
        ...["playId", "cast", "takes", "clips", "parts", "version"].map(
          (name) => [name, "play"] as const,
        ),
        ...["recordedS", "lines", "leftAtS", "againId", "takeId"].map(
          (name) => [name, "take"] as const,
        ),
        ...[
          "clipId",
          "takeId",
          "fromS",
          "toS",
          "startS",
          "pauses",
          "status",
        ].map((name) => [name, "clip"] as const),
      ]) {
        const [take, clip] = [PLAY.takes[0]!, PLAY.clips[0]!];
        const wrongly = { [key]: value };
        const play = {
          ...PLAY,
          ...(of === "play" && wrongly),
          ...(of === "take" && { takes: [{ ...take, ...wrongly }] }),
          ...(of === "clip" && { clips: [{ ...clip, ...wrongly }] }),
        };
        const { outcome, page } = await outcomeOf(
          rawZip(filesWith({ "play.json": play })),
        );
        expect(["imported", "refused"]).toContain(outcome.is);
        if (outcome.is !== "imported") continue;
        await opened(page.store.open(outcome.sceneId));
        expect(logged(page, "scene put aside")).toEqual([]);
      }
    }
  });
});
