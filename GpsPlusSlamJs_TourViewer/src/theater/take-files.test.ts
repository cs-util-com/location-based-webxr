/**
 * Why these tests matter: a folder of files is all that is left of a take
 * when its page is gone. How it is read decides how much of it comes back.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  bytesOf,
  sliceOf,
  startOf,
  trackOf,
  voiceOf,
} from "../test-support/theater-bed";
import { encodePoseTrack } from "./pose-track";
import {
  createTakeWriter,
  readTake,
  START_FILE,
  type StoredTake,
} from "./take-files";

type Folder = Map<string, Blob>;

const readFrom = (folder: Folder): Promise<StoredTake | null> =>
  readTake((name) => Promise.resolve(folder.get(name) ?? null));

const json = (value: unknown): Blob => new Blob([JSON.stringify(value)]);

/** A folder with a start, `slices` slices and no end. */
function cutOff(slices: number, start: object = {}): Folder {
  const folder: Folder = new Map([
    [START_FILE, json({ version: 1, ...startOf(), ...start })],
  ]);
  for (let n = 0; n < slices; n++) {
    const from = n === 0 ? 0 : trackOf(n).times.length;
    const poses = encodePoseTrack(trackOf(n + 1), from);
    folder.set(`pose-${n}.f32`, new Blob([poses]));
    folder.set(`voice-${n}.webm`, sliceOf(n));
  }
  return folder;
}

describe("the start of a take", () => {
  // Why this test matters: a take without its actor, its moment or its place
  // cannot be put into a scene. A guess would put it in the wrong one.
  it.each([
    ["is not there", null],
    ["is cut off", new Blob(['{"version":1,"act'])],
    ["is of a later version", json({ ...startOf(), version: 2 })],
    ["names no actor", json({ version: 1, ...startOf(), actorId: 7 })],
    ["has no moment", json({ version: 1, ...startOf(), startS: null })],
    ["has no place", json({ version: 1, ...startOf(), stand: null })],
    [
      "has half a place",
      json({
        version: 1,
        ...startOf(),
        stand: { surfaceY: 0, startPoint: [1] },
      }),
    ],
    [
      "has a place without a height",
      json({ version: 1, ...startOf(), stand: { startPoint: [1, 2] } }),
    ],
    ["has no kind of sound", json({ version: 1, ...startOf(), mimeType: 1 })],
  ])("makes it none when it %s", async (_name, file) => {
    const folder = cutOff(2);
    folder.delete(START_FILE);
    if (file !== null) folder.set(START_FILE, file);
    expect(await readFrom(folder)).toBeNull();
  });

  // Why this test matters: a take is worth more than a clock that was not
  // known when it began.
  it("may lack what only helps to line it up", async () => {
    const folder = cutOff(1, {
      againId: 3,
      sliceS: -1,
      clocks: null,
      baseLatencyS: "x",
      outputLatencyS: undefined,
    });
    expect((await readFrom(folder))?.start).toEqual({
      ...startOf(),
      againId: null,
      sliceS: 1,
      clocks: { voiceS: null, poseMs: null },
      baseLatencyS: null,
      outputLatencyS: null,
    });
  });
});

describe("a take without an end", () => {
  // Why this test matters: the figure walks as long as the voice speaks. The
  // slices of a recorder are not as long as they were asked to be; the
  // movement written with them says how long they were.
  it("is as long as the movement that came with its voice", async () => {
    const folder = cutOff(3, { sliceS: 5 });
    expect((await readFrom(folder))?.lengthS).toBe(3);
  });

  // Why this test matters: the phone can be lost for the whole take. The
  // voice is still a take.
  it("is as long as its slices when there is no movement", async () => {
    const folder = cutOff(3, { sliceS: 5 });
    for (const name of folder.keys()) {
      if (name.startsWith("pose")) folder.delete(name);
    }
    const take = await readFrom(folder);
    expect(take?.lengthS).toBe(15);
    expect(take?.track.times).toEqual([]);
  });

  // Why this test matters: whatever is missing, what is before it is a whole
  // beginning, and it is all of that beginning.
  it("is what its files hold up to the first hole", async () => {
    const voice = fc.constantFrom("whole", "whole", "empty", "missing");
    const pose = fc.constantFrom("whole", "whole", "torn", "missing");
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(voice, pose), { maxLength: 8, size: "max" }),
        async (slices) => {
          const folder = cutOff(slices.length);
          slices.forEach(([v, p], n) => {
            if (v === "missing") folder.delete(`voice-${n}.webm`);
            if (v === "empty") folder.set(`voice-${n}.webm`, new Blob([]));
            if (p === "missing") folder.delete(`pose-${n}.f32`);
            if (p === "torn") folder.set(`pose-${n}.f32`, new Blob(["torn"]));
          });
          const upTo = (i: number): number => (i < 0 ? slices.length : i);
          const heard = upTo(slices.findIndex(([v]) => v !== "whole"));
          const seen = upTo(slices.findIndex(([, p]) => p !== "whole"));
          const take = await readFrom(folder);
          expect(take).toMatchObject({
            isWhole: false,
            voiceChunks: heard,
            poseChunks: seen,
            track: seen === 0 ? { times: [], poses: [] } : trackOf(seen),
            lengthS: Math.max(0.3, heard === 0 ? seen : heard),
          });
          expect(await bytesOf(take!.voice)).toEqual(voiceOf(heard));
        },
      ),
    );
  });
});

describe("a take with an end", () => {
  const end = { version: 1, lengthS: 2.5, voiceChunks: 3, poseChunks: 3 };

  it("has the length it says", async () => {
    const folder = cutOff(3).set("take.json", json(end));
    expect(await readFrom(folder)).toMatchObject({
      isWhole: true,
      lengthS: 2.5,
    });
  });

  // Why this test matters: an end that promises more than is there must not
  // hide the hole.
  it.each([
    ["a slice is missing", "voice-1.webm", 1],
    ["a movement is missing", "pose-2.f32", 3],
  ])("is not whole when %s", async (_name, missing, lengthS) => {
    const folder = cutOff(3).set("take.json", json(end));
    folder.delete(missing);
    expect(await readFrom(folder)).toMatchObject({ isWhole: false, lengthS });
  });

  it.each([
    ["is cut off", new Blob(['{"ver'])],
    ["is of a later version", json({ ...end, version: 2 })],
    ["has no length", json({ ...end, lengthS: null })],
  ])("is not whole when its end %s", async (_name, file) => {
    const folder = cutOff(3).set("take.json", file);
    expect(await readFrom(folder)).toMatchObject({
      isWhole: false,
      lengthS: 3,
    });
  });
});

// Why this test matters: a disk that is slow to answer is not a hole. A take
// that was cut there would be closed as a short one for good.
it("is not read when the disk does not give one of its files", async () => {
  const folder = cutOff(3);
  await expect(
    readTake((name) =>
      name === "voice-1.webm"
        ? Promise.reject(new DOMException("bad sector", "NotReadableError"))
        : Promise.resolve(folder.get(name) ?? null),
    ),
  ).rejects.toThrow("bad sector");
});

describe("writing a take", () => {
  // Why this test matters: a phone that records Safari's sound has another
  // file; a wrong name keeps the zip's files from being played.
  it.each([
    ["audio/webm;codecs=opus", "voice-0.webm"],
    ["audio/mp4", "voice-0.mp4"],
    ["audio/ogg; codecs=opus", "voice-0.ogg"],
    ["", "voice-0.bin"],
  ])("names the sound of %j %s", async (mimeType, name) => {
    const folder: Folder = new Map();
    const start = startOf({ mimeType });
    const writer = createTakeWriter((file, data) => {
      folder.set(file, data);
      return Promise.resolve();
    }, start);
    writer.add(sliceOf(0), trackOf(1));
    await writer.flush();
    expect([...folder.keys()]).toEqual([START_FILE, "pose-0.f32", name]);
    const take = await readFrom(folder);
    expect(take?.start.mimeType).toBe(mimeType);
    expect(await bytesOf(take!.voice)).toEqual(voiceOf(1));
  });

  // Why this test matters: a take of some minutes held twice, here and on the
  // disk, is memory a phone does not have next to its camera.
  it("holds nothing any more once all of it is written", async () => {
    const writer = createTakeWriter(() => Promise.resolve(), startOf());
    writer.add(sliceOf(0), trackOf(1));
    await writer.flush();
    expect(writer.held("voice-0.webm")).not.toBeNull();
    writer.end(1, trackOf(1));
    await writer.flush();
    expect(writer.held("voice-0.webm")).toBeNull();
    expect(writer.unwritten()).toEqual([]);
  });
});
