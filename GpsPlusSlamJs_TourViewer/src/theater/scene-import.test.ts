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
import { pngBlob } from "../test-support/png-blob";
import { rawZip } from "../test-support/raw-zip";
import { MOST_ACTORS, NEW_SCENE, type TheaterScene } from "../theater-document";
import { MOST_FIGURES } from "./own-figure";
import { LARGEST_PICTURE } from "./picture-file";
import { exportScene } from "./scene-export";
import type { ImportOutcome } from "./scene-import";
import type { HeldScene } from "./scene-store";
import { refusalWords } from "./scene-words";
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

/** Somebody drawn: a figure with its three pictures. */
const DRAWN = {
  figure: {
    ...{ figureId: "ada", heightM: 1.2, crownTop: 0.1, neck: 0.3 },
    hasMouths: true as const,
  },
  actor: { actorId: "ada", libraryId: "own:ada", name: "Ada" },
  picture: pngBlob(60, 40),
};

/** A scene with a kept take of two seconds, one of its bin and one that waits,
 *  and with somebody drawn, and its file. */
async function exported() {
  const bed = theaterBed();
  const page = bed.page();
  const from = await openLast(page);
  const kept = await record(from, 2);
  const binned = await record(from, 1, { startS: 20 });
  const waiting = await record(from, 2, { startS: 40 });
  for (const { takeId } of [kept, binned, waiting]) await from.save(takeId);
  await from.savePicture(DRAWN.figure.figureId, DRAWN.picture);
  const scene: TheaterScene = {
    ...withTake(withTake(from.scene, kept), binned, "deleted"),
    name: "A play",
    actors: [...from.scene.actors, DRAWN.actor],
    figures: [DRAWN.figure],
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
    actors: [...NEW_SCENE.actors, DRAWN.actor],
    figures: [DRAWN.figure],
    takes: [{ ...sent.kept, status: "kept" }],
  });
  const picture = await scene.readPicture(DRAWN.figure.figureId);
  expect(await bytesOf(picture!)).toEqual(await bytesOf(DRAWN.picture));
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
    expect([...files].sort()).toEqual([
      ...["figure-ada.png", "log.json", "play.json"],
    ]);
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

  // Why this test matters: a file is the only copy of a play there is. Words of
  // somebody who was taken out, or that are not used yet, are easily thought
  // of as rests.
  it("has its text, also what nobody says and what waits", async () => {
    const from = await openLast(theaterBed().page());
    const lines = [
      { id: "1", actorId: "king", text: "Who?", note: "low", pauseS: 2 },
      { id: "2", actorId: "bob", text: "Me.", to: "king" },
    ];
    const bob = { actorId: "bob", name: "Bob", libraryId: "none:name" };
    const scene: TheaterScene = {
      ...{ ...from.scene, parts: [{ lines }], typed: "Zed: Not yet.\n\nEnd" },
      removed: [{ ...bob, place: 3 }],
    };
    await from.saveScene(scene);
    const { blob } = await exportScene(from, scene, "", NOW);
    const elsewhere = theaterBed().page();
    const id = idOf(await elsewhere.store.importFile(blob));
    const copy = await opened(elsewhere.store.open(id));
    const { parts, typed, removed } = copy.scene;
    expect({ parts, typed, removed }).toEqual({
      ...{ parts: scene.parts, typed: scene.typed, removed: scene.removed },
    });
    // What waits alone is a play as well.
    const alone = { ...NEW_SCENE, typed: "Zed: Not yet." };
    await from.saveScene(alone);
    const only = await exportScene(from, alone, "", NOW);
    const second = idOf(await elsewhere.store.importFile(only.blob));
    expect((await opened(elsewhere.store.open(second))).scene.typed).toBe(
      alone.typed,
    );
  });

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

  // Why this test matters: somebody acted it, and the play says so. Whoever
  // opens the file has to hear that it did not come along.
  it("counts a take that waits and whose files are not in it", async () => {
    const { bed, waiting } = await exported();
    const from = await openLast(bed.page());
    const undecided = { waiting: [waiting] };
    const sent = await exportScene(from, from.scene, "", NOW, undecided);
    const files = await entriesOf(sent.blob);
    const isOfIt = ({ name }: { name: string }) =>
      name.startsWith(waiting.takeId);
    expect(files.filter(isOfIt).length).toBeGreaterThan(1);
    const rest = files.filter((file) => !isOfIt(file));
    const { store } = theaterBed().page();
    const outcome = await store.importFile(rawZip(rest));
    expect(outcome).toMatchObject({ is: "imported", skipped: 1 });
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

// Why these tests matter: a picture is a drawing, and what comes with it is the
// only copy of somebody's acting. No picture may keep that out, and none that
// a phone could not hold may be written.
describe("the pictures of a file", () => {
  const figureOf = (figureId: string) => ({ ...DRAWN.figure, figureId });
  const actorOf = (id: string) => ({
    ...{ actorId: id, libraryId: `own:${id}`, name: id },
  });
  const drawn = (ids: readonly string[]) => ({
    ...PLAY,
    version: 3,
    cast: [KING, ...ids.map(actorOf)],
    figures: ids.map(figureOf),
  });
  const bytes = async (blob: Blob): Promise<Uint8Array> =>
    new Uint8Array(await blob.arrayBuffer());
  /** What comes of a play with a figure `ada`, and with `files` beside it. */
  async function takenWith(
    files: Readonly<Record<string, Uint8Array>>,
    play: object = drawn(["ada"]),
  ) {
    const file = rawZip(filesWith({ "play.json": play, ...files }));
    const { outcome, page } = await outcomeOf(file);
    const scene = await opened(page.store.open(idOf(outcome)));
    expect(scene.scene.takes).toHaveLength(1);
    expect((await scene.read("0abc"))?.isWhole).toBe(true);
    return { outcome, page, scene };
  }

  // Why this test matters: a back that is lost on the way to another phone, or
  // in a copy of a copy, takes the whole drawing with it: the file has one
  // picture more than the play says.
  it("bring the back of a figure along, through one file after another", async () => {
    const figure = { ...figureOf("ada"), hasBack: true };
    const picture = await bytes(pngBlob(80, 40));
    const play = { ...drawn(["ada"]), version: 5, figures: [figure] };
    const first = await takenWith({ "figure-ada.png": picture }, play);
    const { blob } = await exportScene(first.scene, first.scene.scene, "", NOW);
    const { outcome, page } = await outcomeOf(blob);
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
    const second = await opened(page.store.open(idOf(outcome)));
    for (const [on, scene] of [
      [first.page, first.scene],
      [page, second],
    ] as const) {
      expect(scene.scene.figures).toEqual([figure]);
      expect(await bytes((await scene.readPicture("ada"))!)).toEqual(picture);
      const file = await on.files.read(`${scene.sceneId}/play.json`);
      expect(JSON.parse(await file!.text())).toMatchObject({ version: 5 });
    }
  });

  it.each<[string, () => Promise<Record<string, Uint8Array>>]>([
    ["missing", () => Promise.resolve({})],
    [
      "no picture",
      () => Promise.resolve({ "figure-ada.png": encode("<svg/>") }),
    ],
    [
      "of more dots than a phone holds",
      async () => ({ "figure-ada.png": await bytes(pngBlob(60_000, 60_000)) }),
    ],
    [
      "one picture and not the three it should have",
      async () => ({ "figure-ada.png": await bytes(pngBlob(40, 40)) }),
    ],
    [
      "too heavy",
      async () => ({
        "figure-ada.png": await bytes(
          new Blob([DRAWN.picture, new Uint8Array(LARGEST_PICTURE)]),
        ),
      }),
    ],
  ])("leave a figure without one that is %s", async (_, files) => {
    const { outcome, page, scene } = await takenWith(await files());
    expect(outcome).toMatchObject({ skipped: 1 });
    expect(await scene.readPicture("ada")).toBeNull();
    // The figure is still in the play: it says how tall its outline is.
    expect(scene.scene.figures).toEqual([DRAWN.figure]);
    expect(page.steps.join()).not.toContain("figure-ada");
    expect(JSON.stringify(logged(page, "value left out"))).toContain(
      "picture of figure ada",
    );
  });

  // Why this test matters: a picture that says it is small and unpacks to
  // gigabytes, or that was changed on its way, is one that is left out too.
  it("leave out one that is not what the list says of it", async () => {
    const zeros = new Uint8Array(200 * 1024 * 1024);
    const packed = new Uint8Array(deflateRawSync(zeros));
    const good = await bytes(DRAWN.picture);
    for (const entry of [
      { data: packed, method: 8, size: 100 },
      { data: packed, method: 8, size: zeros.length },
      { data: good, checkSum: 1 },
    ]) {
      const files = filesWith({ "play.json": drawn(["ada"]) });
      const file = rawZip([...files, { name: "figure-ada.png", ...entry }]);
      const { outcome } = await outcomeOf(file);
      expect(outcome).toMatchObject({ is: "imported", skipped: 1 });
    }
  });

  it("are refused with one name twice, as any file is", async () => {
    const one = { name: "figure-ada.png", data: await bytes(DRAWN.picture) };
    const files = filesWith({ "play.json": drawn(["ada"]) });
    expect(await refusalOf(rawZip([...files, one, one]))).toEqual({
      because: "damaged",
    });
  });

  it("are written under no other name, and only for the figures", async () => {
    const picture = await bytes(DRAWN.picture);
    const names = [
      ...["figure-bob.png", "figure-Ada.png", "figure-ada.jpg"],
      ...["0abc/figure-ada.png", "figure-.png", "figure-ada.png.crswap"],
    ];
    const files = ["figure-ada.png", ...names].map((name) => [name, picture]);
    const { outcome, page } = await takenWith(
      Object.fromEntries(files) as Record<string, Uint8Array>,
    );
    expect(outcome).toMatchObject({ skipped: names.length });
    const written = page.steps.filter((step) => step.includes("figure-"));
    expect(new Set(written.map((step) => step.split("/").at(-1)))).toEqual(
      new Set(["figure-ada.png"]),
    );
  });

  // Why this test matters: a scene file that was put aside says whose pictures
  // these are, and only somebody who repairs it can read that.
  it("are all written that are any, beside a file that was put aside", async () => {
    const { outcome, scene } = await takenWith({
      "scene-refused-1.json": encode("{"),
      "figure-ada.png": await bytes(DRAWN.picture),
      "figure-bob.png": await bytes(pngBlob(40, 40)),
      "figure-eve.png": await bytes(DRAWN.picture),
      "figure-tim.png": encode("<svg/>"),
    });
    expect(outcome).toMatchObject({ skipped: 1 });
    for (const id of ["ada", "bob", "eve"]) {
      expect(await scene.readPicture(id), id).not.toBeNull();
    }
    expect(await scene.readPicture("tim")).toBeNull();
  });

  it("are no more than a play can have", async () => {
    const ids = Array.from({ length: MOST_FIGURES + 3 }, (_, i) => `f${i}`);
    const picture = await bytes(DRAWN.picture);
    const { outcome, page } = await takenWith(
      Object.fromEntries(ids.map((id) => [`figure-${id}.png`, picture])),
      drawn(ids),
    );
    expect(outcome).toMatchObject({ skipped: 3 });
    const written = page.steps.filter((step) => step.includes("figure-"));
    expect(new Set(written.map((s) => s.split("/").at(-1))).size).toBe(
      MOST_FIGURES,
    );
  });

  // Why this test matters: a take that was cut off is known by its folder
  // alone. Whoever acted it may have been taken out of the play meanwhile.
  it("come along for a take that only its folder knows", async () => {
    const picture = await bytes(DRAWN.picture);
    const play = {
      ...drawn(["ada", "bob"]),
      cast: [KING],
      removed: ["ada", "bob"].map((id) => ({ ...actorOf(id), place: 1 })),
    };
    const files = filesWith().filter((file) => file.name.startsWith("0abc/"));
    const other = files.map(({ name, data }) => [
      name.replace("0abc", "0cut"),
      name.endsWith("start.json")
        ? encode({ version: 1, ...startOf({ actorId: "ada" }) })
        : data,
    ]);
    const { outcome, scene } = await takenWith(
      {
        ...(Object.fromEntries(other) as Record<string, Uint8Array>),
        "figure-ada.png": picture,
        "figure-bob.png": picture,
      },
      play,
    );
    // Bob is in the play and nobody needs him: that is nothing to tell.
    expect(outcome).toMatchObject({ skipped: 0 });
    expect(scene.found.map((take) => take.actorId)).toEqual(["ada"]);
    expect(scene.scene.figures).toEqual([DRAWN.figure]);
    expect(await scene.readPicture("ada")).not.toBeNull();
    expect(await scene.readPicture("bob")).toBeNull();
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

// Why these tests matter: a page that starts with a scene nobody chose looks as
// if the one of yesterday were lost.
describe("a scene out of a file, on a phone with one of a later version", () => {
  it.each([
    ["the newest", null],
    ["the one used last", "last-used"],
  ])("does not open by itself after %s was passed over", async (_, note) => {
    const { bed, from, blob } = await exported();
    // The same moment, so it is the newest and older than what comes in.
    const later = `${from.split("-")[0]}-zzzz`;
    await bed.disk.write(`${later}/play.json`, '{"version":99}');
    if (note !== null) await bed.disk.write(note, later);
    const page = bed.page();
    expect((await openLast(page)).sceneId).toBe(from);
    const taken = idOf(await page.store.importFile(blob));
    expect(taken > later).toBe(true);
    page.die();
    for (let start = 0; start < 2; start++) {
      const next = bed.page();
      expect((await openLast(next)).sceneId).toBe(from);
      next.die();
    }
  });
});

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
const withClip = (over: object) => ({
  ...PLAY,
  clips: [{ ...PLAY.clips[0]!, ...over }],
});
const withTakeId = (takeId: string) => ({
  ...withClip({ takeId }),
  takes: [{ ...PLAY.takes[0]!, takeId }],
});
const END = { version: 1, lengthS: 1, voiceChunks: 1, poseChunks: 1 };

/** The files of a scene with one take, by name; `null` leaves one out. */
function filesWith(
  changed: Readonly<Record<string, unknown>> = {},
): { name: string; data: Uint8Array }[] {
  const all: Record<string, unknown> = {
    "play.json": PLAY,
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

  // Why this test matters: the way of the figure is no movement of the phone.
  // Taken for that, a take of which nothing can be placed would be let in.
  it("is refused when only the way of its figure is there, or too much of it", async () => {
    const led = new Uint8Array(32);
    const start = { version: 1, ...startOf(), isLed: true };
    const only = {
      ...{ "0abc/take-start.json": start, "0abc/pose-0.f32": null },
      "0abc/led-0.f32": led,
    };
    expect(await refusalOf(rawZip(filesWith(only)))).toMatchObject({
      ...{ because: "missing", what: "movement" },
    });
    const large = new Uint8Array(5 * 1024 * 1024);
    const much = { "0abc/led-0.f32": large, "0abc/led-1.f32": large };
    expect(await refusalOf(rawZip(filesWith(much)))).toEqual({
      because: "too large",
    });
  });

  // Why these tests matter: the person has to know whether to look for
  // another file, to ask for it again, or to free some space.
  const missing = { because: "missing", actorName: "The King", takeId: "0abc" };
  it.each<[string, Record<string, unknown>, object]>([
    ["no scene in it", { "play.json": null }, { because: "no scene" }],
    [
      "one of another program",
      { "play.json": { a: 1 } },
      { because: "no scene" },
    ],
    [
      "a play as a version before had it",
      { "play.json": null, "scene.json": { version: 1, takes: [] } },
      { because: "older" },
    ],
    [
      "a scene.json, but no take of this page",
      Object.fromEntries([
        ...filesWith().map(({ name }) => [name, null]),
        ["scene.json", { objects: [] }],
        ["textures/wood.png", "x"],
      ]),
      { because: "no scene" },
    ],
    [
      "a play of a version before in the file of now",
      { "play.json": { version: 1 } },
      { because: "older" },
    ],
    [
      "a play of a later version",
      { "play.json": { version: 99 } },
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
    ["a spoilt play", { "play.json": "{" }, { because: "damaged" }],
    [
      "a play whose clip has no take",
      { "play.json": { ...PLAY, takes: [] } },
      { because: "damaged" },
    ],
    [
      "a play that contradicts itself",
      { "play.json": { ...PLAY, takes: [PLAY.takes[0], PLAY.takes[0]] } },
      { because: "damaged" },
    ],
    [
      // Its way would be walked in small steps until the page stands still.
      "a take of years",
      { "play.json": withClip({ toS: 1e8 }) },
      { because: "damaged" },
    ],
    [
      "a take that begins in years",
      { "play.json": withClip({ startS: 1e8 }) },
      { because: "damaged" },
    ],
    [
      "a take that would leave the folder",
      { "play.json": withTakeId("../x") },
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
    const cast = NEW_SCENE.actors;
    const empty = { ...PLAY, cast, takes: [], clips: [] };
    const alone = (play: object): Blob =>
      rawZip([{ name: "play.json", data: encode(play) }]);
    // A stage that was emptied is none that the list shows, either.
    for (const play of [empty, { ...empty, cast: [] }]) {
      const { outcome } = await outcomeOf(alone(play));
      expect(outcome).toEqual({ is: "refused", because: "nothing in it" });
    }
    const bin = { ...withClip({ status: "deleted" }), cast };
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
      "scene.json",
      "./play.json",
      "play.json/voice-0.webm",
      "play.json\u0000",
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
      const play = { ...PLAY, cast: [{ ...KING, name }] };
      const lacks = { "play.json": play, "0abc/voice-0.webm": null };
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
      "play.json": withTakeId(sceneId),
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
      data: name === "play.json" ? encode(withTakeId("scene-deleted")) : data,
    }));
    const outcome = await page.store.importFile(rawZip(marked));
    expect(outcome).toMatchObject({ is: "refused", because: "missing" });
  });

  // Why this test matters: of two files with one name a person would hear the
  // one and another program show the other.
  it("is refused with one name twice", async () => {
    for (const name of ["play.json", "0abc/voice-0.webm"]) {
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
      "play.json",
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

  // Why this test matters: each actor is a figure in the memory of a phone in
  // AR. A file of a few kilobytes could name thousands. One that this page
  // wrote is never refused for it.
  it("is refused with more actors than a play has", async () => {
    const actors = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => ({
        ...{ actorId: `a${from + i}`, name: "A" },
      }));
    const n = 2 * MOST_ACTORS;
    const removed = actors(n - 1, n + 1).map((one) => ({ ...one, place: 0 }));
    const lines = removed.map(({ actorId }) => ({
      ...{ id: actorId, actorId, text: "Hi" },
    }));
    const play = (says: number) => ({
      ...{ ...PLAY, version: 3, removed },
      cast: [KING, ...actors(1, n - 1)],
      parts: [{ lines: lines.slice(0, says) }],
    });
    const of = (says: number) => rawZip(filesWith({ "play.json": play(says) }));
    const because = "too many actors" as const;
    expect(await refusalOf(of(2))).toEqual({ because });
    expect(refusalWords({ is: "refused", because })).toBe(
      "More characters play in this file than this page can hold. Nothing was opened.",
    );
    // One who was taken out and whom nothing needs stays at home.
    const { outcome } = await outcomeOf(of(1));
    expect(outcome).toMatchObject({ is: "imported" });
  });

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
      for (const [key, of] of [
        ...[
          "playId",
          "name",
          "importedFrom",
          "cast",
          "removed",
          "figures",
          "takes",
          "clips",
          "parts",
          "version",
        ].map((name) => [name, "play"] as const),
        ...[
          "recordedS",
          "lines",
          "leftAtS",
          "againId",
          "takeId",
          "pins",
          "joint",
          "continuesId",
        ].map((name) => [name, "take"] as const),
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
