/**
 * Why these tests matter: a person hands these files to somebody else. A take
 * they decided against must not be among them, and one they kept must be,
 * also when the disk never took it.
 */
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";
import { ledRecording, recordLedTake } from "../test-support/led-takes";
import { pngBlob } from "../test-support/png-blob";
import {
  bytesOf,
  openLast,
  record,
  startOf,
  theaterBed,
  voiceOf,
  withTake,
} from "../test-support/theater-bed";
import { MOST_DOTS } from "./picture-file";
import { exportLog, exportScene } from "./scene-export";
import { playOf } from "./scene-folder";
import type { HeldScene } from "./scene-store";

const NOW = new Date(2026, 0, 2, 3, 4);

async function filesIn(zip: Blob): Promise<Map<string, number[]>> {
  const reader = new ZipReader(new BlobReader(zip));
  const files = new Map<string, number[]>();
  for (const entry of await reader.getEntries()) {
    if (entry.directory) continue;
    files.set(
      entry.filename,
      await bytesOf(await entry.getData(new BlobWriter())),
    );
  }
  await reader.close();
  return files;
}

const textOf = (bytes: number[] | undefined): string =>
  new TextDecoder().decode(new Uint8Array(bytes ?? []));

const sceneOf = (files: ReadonlyMap<string, number[]>) =>
  playOf(textOf(files.get("play.json")), () => undefined).scene;

describe("the zip of a scene", () => {
  it("holds every file of the kept and the undecided takes, byte for byte", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const store = await openLast(page);
    const kept = await record(store, 2);
    const undecided = await record(store, 1, { startS: 60 });
    let scene = withTake(store.scene, kept);
    // Why this matters: a person who said no to a take does not expect their
    // voice from it in a file they give away.
    for (const status of ["deleted", "dropped", "replaced"] as const) {
      const take = await record(store, 1, { startS: 30 });
      await store.save(take.takeId);
      scene = withTake(scene, take, status);
    }
    for (const take of [kept, undecided]) await store.save(take.takeId);

    const { name, blob } = await exportScene(store, scene, "the log", NOW);
    const files = await filesIn(blob);
    const expected = ["play.json", "log.json"];
    for (const { takeId } of [kept, undecided]) {
      const { files: names } = await bed.disk.list(
        `${store.sceneId}/${takeId}`,
      );
      for (const file of names) {
        const path = `${takeId}/${file}`;
        expected.push(path);
        const stored = await bed.disk.read(`${store.sceneId}/${path}`);
        expect(files.get(path)).toEqual(await bytesOf(stored!));
      }
    }
    expect([...files.keys()].sort()).toEqual(expected.sort());
    expect(expected).toContain(`${kept.takeId}/voice-1.webm`);
    // Whoever opens it makes a new scene of it, and knows of which.
    expect(sceneOf(files)).toEqual({ ...scene, importedFrom: store.sceneId });
    expect(textOf(files.get("log.json"))).toBe("the log");
    const tail = store.sceneId.slice(-4);
    expect(name).toBe(`2026-01-02-0304-theater-${tail}.zip`);
  });

  // Why this test matters: the end of a take that was cut off is a voice
  // somebody decided against, like that of a take they dropped.
  it("holds no voice behind the cut of a take, written or not", async () => {
    const page = theaterBed().page();
    const store = await openLast(page);
    const written = await record(store, 4);
    await store.save(written.takeId);
    page.failOf = /write .*(pose|voice|take\.json)/;
    const unwritten = await record(store, 4, { startS: 60 });
    const scene = [written, unwritten].reduce(
      (now, take) => withTake(now, { ...take, lengthS: 1.5 }),
      store.scene,
    );
    const { blob } = await exportScene(store, scene, "", NOW);
    const files = await filesIn(blob);
    for (const { takeId } of [written, unwritten]) {
      const voices = [...files.keys()].filter((name) =>
        name.startsWith(`${takeId}/voice`),
      );
      expect(voices).toEqual([
        `${takeId}/voice-0.webm`,
        `${takeId}/voice-1.webm`,
      ]);
      const end = JSON.parse(textOf(files.get(`${takeId}/take.json`)));
      expect(end).toMatchObject({ lengthS: 1.5, voiceChunks: 2 });
    }
    // On the phone all of it is still there.
    const stored = await store.read(written.takeId);
    expect(stored).toMatchObject({ recordedS: 4, voiceChunks: 4 });
  });

  // Why this test matters: whoever gets the zip can still change the voice.
  // What was made of it here is no recording, and is not among the files.
  it("holds a changed voice as its settings beside the recording", async () => {
    const bed = theaterBed();
    const store = await openLast(bed.page());
    const take = await record(store, 2);
    await store.save(take.takeId);
    const voice = { pitch: 6, size: 3, sizeTouched: false };
    const scene = withTake(store.scene, take);
    const actors = scene.actors.map((actor) => ({ ...actor, voice }));
    const { blob } = await exportScene(store, { ...scene, actors }, "", NOW);
    const files = await filesIn(blob);
    const read = sceneOf(files);
    expect(read.actors[0]).toMatchObject({ voice });
    const path = `${take.takeId}/voice-0.webm`;
    const stored = await bed.disk.read(`${store.sceneId}/${path}`);
    expect(files.get(path)).toEqual(await bytesOf(stored!));
  });

  // Why this test matters: on a full disk this is the only way a take gets
  // out of the page.
  it("holds a take the disk did not take", async () => {
    const page = theaterBed().page();
    const store = await openLast(page);
    page.failOf = /write .*(pose|voice|take\.json)/;
    const take = await record(store, 2);
    await expect(store.save(take.takeId)).rejects.toThrow("the disk is full");
    const { blob } = await exportScene(store, store.scene, "", NOW);
    const files = await filesIn(blob);
    const voice = [0, 1].flatMap(
      (n) => files.get(`${take.takeId}/voice-${n}.webm`) ?? [],
    );
    expect(voice).toEqual(voiceOf(2));
    expect(textOf(files.get(`${take.takeId}/take.json`))).toContain(
      '"lengthS":2',
    );
    expect(textOf(files.get(`${take.takeId}/take-start.json`))).toContain(
      '"actorId":"king"',
    );
  });

  // Why this test matters: a slow disk still writes the take when somebody
  // saves the file. What it takes in that moment must not fall between.
  it("holds a take that the disk takes meanwhile", async () => {
    const page = theaterBed().page();
    const store = await openLast(page);
    page.holdOf = /(voice|pose|take\.json)/;
    const take = await record(store, 2);
    const saving = store.save(take.takeId);
    const { list } = page.files;
    page.files.list = async (folder) => {
      const listed = await list(folder);
      if (folder.endsWith(take.takeId)) {
        page.holdOf = null;
        page.release();
        await saving;
      }
      return listed;
    };
    const scene = withTake(store.scene, take);
    const { blob, notWhole } = await exportScene(store, scene, "", NOW);
    expect(notWhole).toEqual([]);
    const files = await filesIn(blob);
    const voice = [0, 1].flatMap(
      (n) => files.get(`${take.takeId}/voice-${n}.webm`) ?? [],
    );
    expect(voice).toEqual(voiceOf(2));
  });

  // Why this test matters: a browser keeps a file of its own beside one it
  // writes. In the zip it would be half of a voice under a name nobody knows.
  it("holds only files that this code writes", async () => {
    const bed = theaterBed();
    const page = bed.page();
    const store = await openLast(page);
    const { takeId } = await record(store, 1);
    await store.save(takeId);
    const folder = `${store.sceneId}/${takeId}`;
    for (const name of ["voice-1.webm.crswap", "voice-x.webm", "note.txt"]) {
      await bed.disk.write(`${folder}/${name}`, "abc");
    }
    const { blob } = await exportScene(store, store.scene, "", NOW);
    expect([...(await filesIn(blob)).keys()].sort()).toEqual(
      [
        "log.json",
        "play.json",
        `${takeId}/pose-0.f32`,
        `${takeId}/take-start.json`,
        `${takeId}/take.json`,
        `${takeId}/voice-0.webm`,
      ].sort(),
    );
  });

  // Why this test matters: a scene file that was refused may be the only thing
  // that says which takes belong together. Somebody else may read it.
  it("holds the scene files that were put aside, as they were", async () => {
    const bed = theaterBed();
    const first = bed.page();
    const { sceneId } = await openLast(first);
    first.die();
    await bed.disk.write(`${sceneId}/play.json`, "no scene");
    const store = await openLast(bed.page());
    await bed.disk.write(`${sceneId}/scene-refused-1.json.crswap`, "half");
    const { blob } = await exportScene(store, store.scene, "", NOW);
    const files = await filesIn(blob);
    const [aside, ...others] = [...files.keys()].filter((name) =>
      name.startsWith("scene-refused-"),
    );
    expect(others).toEqual([]);
    expect(textOf(files.get(aside!))).toBe("no scene");
  });

  // Why this test matters: a zip with a hole that says nothing is worse than
  // none.
  it("is not made when a file cannot be read", async () => {
    const page = theaterBed().page();
    const store = await openLast(page);
    const take = await record(store, 1);
    await store.save(take.takeId);
    page.unreadable = /voice-0/;
    await expect(exportScene(store, store.scene, "", NOW)).rejects.toThrow(
      "bad sector",
    );
  });
});

// Why these tests matter: a file that cannot be opened again looks like a copy
// and is none. Whoever deletes the scene because they have it has lost all.
describe("a kept take that is not whole", () => {
  /** A scene with a whole take of the king and one of the jester. */
  async function two() {
    const bed = theaterBed();
    const store = await openLast(bed.page());
    const mine = await record(store, 3);
    const other = await record(store, 3, { actorId: "jester", startS: 60 });
    for (const { takeId } of [mine, other]) await store.save(takeId);
    const scene = withTake(withTake(store.scene, mine), other);
    const pathOf = (name: string): string =>
      `${store.sceneId}/${mine.takeId}${name}`;
    return { bed, store, scene, mine, pathOf };
  }
  /** Whether the file can be opened, on another phone. */
  async function isTaken(blob: Blob): Promise<boolean> {
    const { is } = await theaterBed().page().store.importFile(blob);
    return is === "imported";
  }
  const exportOf = (
    store: HeldScene,
    scene: HeldScene["scene"],
  ): ReturnType<typeof exportScene> => exportScene(store, scene, "", NOW);

  it("is named, and the others are in the file all the same", async () => {
    for (const lost of ["", "/voice-1.webm", "/pose-0.f32", "/take.json"]) {
      const { bed, store, scene, pathOf } = await two();
      const whole = await exportOf(store, scene);
      expect(whole.notWhole).toEqual([]);
      expect(await isTaken(whole.blob)).toBe(true);
      await bed.disk.remove(pathOf(lost));
      const { notWhole, blob } = await exportOf(store, scene);
      expect(notWhole).toEqual(["King"]);
      expect(await isTaken(blob)).toBe(false);
      const [, jester] = scene.takes;
      expect([...(await filesIn(blob)).keys()]).toContain(
        `${jester!.takeId}/voice-2.webm`,
      );
    }
  });

  // Why this test matters: the way of a figure is less than what was said with
  // it. A file that is refused for it takes the whole play along.
  it("is whole without some of the way on which its figure was led", async () => {
    const recording = ledRecording(30);
    for (const lost of [null, "led-0.f32", "led-4.f32"]) {
      const bed = theaterBed();
      const store = await openLast(bed.page());
      const take = await recordLedTake(store, recording);
      await store.save(take.takeId);
      const scene = withTake(store.scene, take);
      if (lost !== null) {
        await bed.disk.remove(`${store.sceneId}/${take.takeId}/${lost}`);
      }
      const { notWhole, blob } = await exportOf(store, scene);
      expect(notWhole).toEqual([]);
      const other = theaterBed().page();
      const outcome = await other.store.importFile(blob);
      if (outcome.is !== "imported") throw new Error("it was refused");
      expect(outcome.skipped).toBe(0);
      const there = await other.store.open(outcome.sceneId);
      if (typeof there === "string") throw new Error(there);
      expect(there.scene.takes).toEqual([{ ...take, status: "kept" }]);
      const stored = (await there.read(take.takeId))!;
      expect(stored).toMatchObject({ isWhole: true, voiceChunks: 8 });
      expect(stored.led!.isShort).toBe(lost !== null);
      // What is there comes along to the last byte.
      const own = (await store.read(take.takeId))!;
      expect(stored.led).toEqual(own.led);
    }
  });

  // Why this test matters: what is behind a cut is not handed over. That it is
  // gone from the disk is no reason to warn of the file.
  it("is whole when only what was cut off is missing", async () => {
    const { bed, store, scene, mine, pathOf } = await two();
    await bed.disk.remove(pathOf("/voice-2.webm"));
    const cut = scene.takes.map((take) =>
      take.takeId === mine.takeId ? { ...take, lengthS: 0.5 } : take,
    );
    const { notWhole, blob } = await exportOf(store, { ...scene, takes: cut });
    expect(notWhole).toEqual([]);
    expect(await isTaken(blob)).toBe(true);
  });

  it("is told once for each who plays, by a name that can be read", async () => {
    const { bed, store, scene, pathOf } = await two();
    const more = await record(store, 1, { startS: 90 });
    await store.save(more.takeId);
    await bed.disk.remove(pathOf(""));
    await bed.disk.remove(`${store.sceneId}/${more.takeId}`);
    const all = withTake(scene, more);
    const actors = all.actors.map((actor) => ({
      ...actor,
      name: `The\n\u202e${actor.name}`,
    }));
    const { notWhole } = await exportOf(store, { ...all, actors });
    expect(notWhole).toEqual(["The King"]);
  });
});

// Why these tests matter: whoever opens the file sees the play as it was drawn.
// A drawing of somebody who was taken out is no more in it than their voice.
describe("the pictures in the zip of a scene", () => {
  const figureOf = (figureId: string) => ({
    ...{ figureId, heightM: 1.2, crownTop: 0.1, neck: 0.3 },
  });
  const actorOf = (id: string) => ({
    ...{ actorId: id, libraryId: `own:${id}`, name: id },
  });
  /** Ada plays, Bob's only take is in the bin, Eve's waits, and only an undo
   *  leads back to Tim. */
  async function drawn() {
    const bed = theaterBed();
    const page = bed.page();
    const store = await openLast(page);
    const ids = ["ada", "bob", "eve", "tim"];
    for (const id of ids) await store.savePicture(id, new Blob([id]));
    const binned = await record(store, 1, { actorId: "bob" });
    const waits = await record(store, 1, { actorId: "eve" });
    for (const { takeId } of [binned, waits]) await store.save(takeId);
    const scene = {
      ...withTake(store.scene, binned, "deleted"),
      actors: [...store.scene.actors, actorOf("ada")],
      removed: ["bob", "eve", "tim"].map((id) => ({
        ...actorOf(id),
        place: 3,
      })),
      figures: ids.map(figureOf),
    };
    return { page, store, scene, waits };
  }
  const picturesIn = (files: ReadonlyMap<string, number[]>): string[] =>
    [...files.keys()].filter((name) => name.startsWith("figure-")).sort();

  it("are those of who plays and of whose take waits", async () => {
    const { store, scene, waits } = await drawn();
    const undecided = { waiting: [waits] };
    const { blob } = await exportScene(store, scene, "", NOW, undecided);
    const files = await filesIn(blob);
    expect(picturesIn(files)).toEqual(["figure-ada.png", "figure-eve.png"]);
    expect(textOf(files.get("figure-ada.png"))).toBe("ada");
    const inFile = sceneOf(files);
    // The entry of the take in the bin is there, and with it who acted it.
    expect(inFile.removed?.map((one) => one.actorId)).toEqual(["bob", "eve"]);
    const taken = await theaterBed().page().store.importFile(blob);
    expect(taken).toMatchObject({ is: "imported" });
  });

  it("are all of them while there is a take that cannot be read", async () => {
    const { store, scene, waits } = await drawn();
    const { blob } = await exportScene(store, scene, "", NOW, {
      ...{ waiting: [waits], unusable: ["0gone"] },
    });
    expect(picturesIn(await filesIn(blob))).toHaveLength(4);
  });

  // Why this test matters: this is how recordings get out of a phone that is
  // broken. A drawing that it does not give must not keep them in.
  // The file says that it lacks one, or it would count as a whole copy.
  it("keep nothing from leaving when the disk does not give them", async () => {
    const { page, store, scene, waits } = await drawn();
    const undecided = { waiting: [waits] };
    const whole = await exportScene(store, scene, "", NOW, undecided);
    expect(whole.pictureless).toBe(0);
    page.unreadable = /figure-ada/;
    const one = await exportScene(store, scene, "", NOW, undecided);
    const files = await filesIn(one.blob);
    expect(picturesIn(files)).toEqual(["figure-eve.png"]);
    expect(files.has("play.json")).toBe(true);
    expect(one.pictureless).toBe(1);
    await page.files.remove(`${store.sceneId}/figure-eve.png`);
    const none = await exportScene(store, scene, "", NOW, undecided);
    expect(none.pictureless).toBe(2);
    // One that only the bin needs is not missed.
    const { pictureless } = await exportScene(store, scene, "", NOW);
    expect(pictureless).toBe(1);
  });

  // Why this test matters: what was put aside may be the only thing that says
  // whose picture this is. Whoever repairs it by hand needs the pictures too.
  it("are all that are there beside a scene file that was put aside", async () => {
    const bed = theaterBed();
    const first = bed.page();
    const before = await openLast(first);
    const { sceneId } = before;
    await before.savePicture("ada", pngBlob(60, 40));
    await before.savePicture("bob", pngBlob(MOST_DOTS, MOST_DOTS));
    first.die();
    await bed.disk.write(`${sceneId}/play.json`, "no scene");
    const page = bed.page();
    const store = await openLast(page);
    const made = await exportScene(store, store.scene, "", NOW);
    const { blob, pictureless } = made;
    const both = ["figure-ada.png", "figure-bob.png"];
    expect(picturesIn(await filesIn(blob))).toEqual(both);
    expect(pictureless).toBe(0);
    const other = theaterBed().page();
    const outcome = await other.store.importFile(blob);
    expect(outcome).toMatchObject({ is: "imported", skipped: 0 });
    const there = await openLast(other);
    const { files } = await other.files.list(there.sceneId);
    expect(files.filter((name) => name.startsWith("figure-"))).toEqual(both);
    page.unreadable = /figure-bob/;
    const torn = await exportScene(store, store.scene, "", NOW);
    expect(torn.pictureless).toBe(1);
  });
});

// Why this test matters: a person who sends the log to get help must not send
// their voice with it. The made-up voice here is a word that can be found.
it("the log alone holds nothing of a voice", async () => {
  const page = theaterBed().page();
  const store = await openLast(page);
  const live = await store.begin(startOf());
  const track = { times: [0, 0.5, 1], poses: [null, null, null] };
  live.add(new Blob(["a spoken word"]), track);
  live.end(1, { voiceS: 13.5, poseMs: 61_000 }, track);
  await store.save(live.takeId);
  const { name, blob } = exportLog(store.sceneId, page.log.text(), NOW);
  expect(name).toBe(
    `2026-01-02-0304-theater-log-${store.sceneId.slice(-4)}.json`,
  );
  const text = await blob.text();
  expect(text).toBe(page.log.text());
  expect(text).toContain("take stopped");
  expect(text).not.toContain("spoken");
});
