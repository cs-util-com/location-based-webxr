/**
 * Why these tests matter: a person hands these files to somebody else. A take
 * they decided against must not be among them, and one they kept must be,
 * also when the disk never took it.
 */
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";
import {
  bytesOf,
  openLast,
  record,
  startOf,
  theaterBed,
  voiceOf,
  withTake,
} from "../test-support/theater-bed";
import { parseTheaterScene } from "../theater-document";
import { exportLog, exportScene } from "./scene-export";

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
    const expected = ["scene.json", "log.json"];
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
    expect(JSON.parse(textOf(files.get("scene.json")))).toEqual({
      ...scene,
      importedFrom: store.sceneId,
    });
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
    expect(stored).toMatchObject({ lengthS: 4, voiceChunks: 4 });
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
    const read = parseTheaterScene(JSON.parse(textOf(files.get("scene.json"))));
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
        "scene.json",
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
    await bed.disk.write(`${sceneId}/scene.json`, "no scene");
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
