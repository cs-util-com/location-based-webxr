/**
 * Why these tests matter: the way of a led figure is written beside the
 * movement of the phone and the voice. Whatever happens to it, what a person
 * said must not be lost with it, and what is missing must be noticed.
 */
import { describe, expect, it, vi } from "vitest";
import { ledRecording, ledStart, LED_S, upTo } from "../test-support/led-takes";
import {
  bytesOf,
  sliceOf,
  startOf,
  trackOf,
  voiceOf,
} from "../test-support/theater-bed";
import { encodeLedTrack } from "./led-track";
import {
  createTakeWriter,
  cutFiles,
  END_FILE,
  isTakeFile,
  readMovement,
  readTake,
  START_FILE,
  type TakeStart,
  type TakeWriter,
} from "./take-files";

vi.mock("./led-track", { spy: true });

type Folder = Map<string, Blob>;
const from = (folder: Folder) => (name: string) =>
  Promise.resolve(folder.get(name) ?? null);
const { led, track } = ledRecording(30);
const SLICES = LED_S;

/** A disk that takes what `refuses` does not match. */
function diskOf(refuses: { of: RegExp | null } = { of: null }) {
  const folder: Folder = new Map();
  const order: string[] = [];
  const write = (name: string, data: Blob): Promise<void> => {
    if (refuses.of?.test(name)) return Promise.reject(new Error("bad sector"));
    folder.set(name, data);
    order.push(name);
    return Promise.resolve();
  };
  return { folder, order, write };
}
function slice(writer: TakeWriter, n: number): void {
  writer.add(sliceOf(n), upTo(track, n + 1), upTo(led, n + 1));
}
/** Slices as they come, each written before the next one. */
async function act(writer: TakeWriter, slices = SLICES): Promise<void> {
  for (let n = 0; n < slices; n++) {
    slice(writer, n);
    await writer.flush().catch(() => undefined);
  }
}
/** A whole take on a disk. */
async function written(start: TakeStart = ledStart()): Promise<Folder> {
  const { folder, write } = diskOf();
  const writer = createTakeWriter(write, start);
  await act(writer);
  writer.end(LED_S, track, led);
  await writer.flush();
  return folder;
}
const textOf = (blob: Blob | undefined): Promise<string> => blob!.text();

describe("the files of a led take", () => {
  it("are written with the way behind the voice, and counted at the end", async () => {
    const { order, folder, write } = diskOf();
    const writer = createTakeWriter(write, ledStart());
    await act(writer, 2);
    writer.end(2, upTo(track, 2), upTo(led, 2));
    await writer.flush();
    expect(order).toEqual([
      START_FILE,
      ...["pose-0.f32", "voice-0.webm", "led-0.f32"],
      ...["pose-1.f32", "voice-1.webm", "led-1.f32"],
      END_FILE,
    ]);
    expect(order.every(isTakeFile)).toBe(true);
    expect(isTakeFile("led-0.f32.crswap")).toBe(false);
    expect(JSON.parse(await textOf(folder.get(END_FILE)))).toEqual({
      ...{ version: 1, lengthS: 2, voiceChunks: 2, poseChunks: 2 },
      ledChunks: 2,
    });
  });

  // Why this test matters: every page of before reads these, and a take that
  // is not led must not look like one to it.
  it("are to the last byte those of before for any other take", async () => {
    const { order, folder, write } = diskOf();
    const writer = createTakeWriter(write, startOf());
    // Also when somebody hands the way of a figure along.
    writer.add(sliceOf(0), trackOf(1), led);
    writer.end(1, trackOf(1), led);
    await writer.flush();
    expect(order).toEqual([START_FILE, "pose-0.f32", "voice-0.webm", END_FILE]);
    expect(await textOf(folder.get(START_FILE))).toBe(
      '{"version":1,"actorId":"king","startS":4,"againId":null,"stand":{"surfaceY":0.45,"startPoint":[1.5,-2]},"mimeType":"audio/webm;codecs=opus","sliceS":1,"clocks":{"voiceS":12.5,"poseMs":60000},"baseLatencyS":0.01,"outputLatencyS":null}',
    );
    expect(await textOf(folder.get(END_FILE))).toBe(
      '{"version":1,"lengthS":1,"voiceChunks":1,"poseChunks":1}',
    );
    const take = (await readTake(from(folder)))!;
    expect(take).not.toHaveProperty("led");
    expect(take).not.toHaveProperty("ledChunks");
  });

  it("give back the whole way, also without the voice", async () => {
    const folder = await written();
    const take = (await readTake(from(folder)))!;
    expect(take).toMatchObject({ isWhole: true, ledChunks: SLICES });
    expect(take.led!.isShort).toBe(false);
    expect(take.led!.track.times).toHaveLength(led.times.length);
    expect((await readMovement(from(folder)))!.led).toEqual(take.led);
  });

  it("stay whole when the voice is cut", async () => {
    const files = [...(await written())].map(([name, data]) => ({
      name,
      data,
    }));
    const left = new Map(
      (await cutFiles(files, 2.5)).map(({ name, data }) => [name, data]),
    );
    expect([...left.keys()].filter((o) => o.startsWith("led"))).toHaveLength(
      SLICES,
    );
    const take = (await readTake(from(left)))!;
    expect(take).toMatchObject({ isWhole: true, voiceChunks: 3 });
    expect(take.led!.isShort).toBe(false);
  });
});

describe("a way that is not all there", () => {
  const holes: [string, (folder: Folder) => void, number][] = [
    ["missing in the middle", (f) => void f.delete("led-3.f32"), 3],
    ["missing from the start", (f) => void f.delete("led-0.f32"), 0],
    ["missing at the end", (f) => void f.delete(`led-${SLICES - 1}.f32`), 7],
    // A browser makes the file before it writes it.
    ["empty", (f) => void f.set("led-3.f32", new Blob([])), 3],
    ["no way at all", (f) => void f.set("led-3.f32", new Blob(["torn"])), 3],
  ];
  it.each(holes)(
    "is its longest good beginning when a file is %s",
    async (_, spoil, untilS) => {
      const folder = await written();
      spoil(folder);
      const take = (await readTake(from(folder)))!;
      // The take is as whole as it was: its voice, its length, its poses.
      expect(take).toMatchObject({ isWhole: true, recordedS: LED_S });
      expect(await bytesOf(take.voice)).toEqual(voiceOf(SLICES));
      expect(take.track.times).toHaveLength(track.times.length);
      expect(take.led!.isShort).toBe(true);
      const { times } = take.led!.track;
      expect(times).toHaveLength(upTo(led, untilS).times.length * +!!untilS);
    },
  );

  it("is used up to a number that is none", async () => {
    const folder = await written();
    const numbers = new Float32Array(
      await folder.get("led-3.f32")!.arrayBuffer(),
    );
    numbers[10 * 8 + 2] = NaN;
    folder.set("led-3.f32", new Blob([numbers]));
    const { led: way } = (await readTake(from(folder)))!;
    expect(way!.isShort).toBe(true);
    expect(way!.track.times).toHaveLength(upTo(led, 3).times.length + 10);
  });

  it("is told also when only its last moment is spoilt", async () => {
    // Why this test matters: that may be the landing of a jump.
    const folder = await written();
    const name = `led-${SLICES - 1}.f32`;
    const numbers = new Float32Array(await folder.get(name)!.arrayBuffer());
    numbers[numbers.length - 8 * 3] = NaN;
    folder.set(name, new Blob([numbers]));
    expect((await readTake(from(folder)))!.led!.isShort).toBe(true);
  });

  // Why this test matters: a movement or a voice that the disk does not give
  // makes the whole take wait for another time. The way must not.
  it("keeps no voice back when the disk does not give it", async () => {
    const folder = await written();
    const read = (name: string) =>
      name === "led-2.f32"
        ? Promise.reject(new DOMException("bad sector", "NotReadableError"))
        : from(folder)(name);
    const take = (await readTake(read))!;
    expect(take.isWhole).toBe(true);
    expect(take.led).toMatchObject({ isShort: true });
    expect((await readMovement(read))!.led!.isShort).toBe(true);
  });

  it("is told of a page that was gone, also for the last moment", async () => {
    const { folder, write } = diskOf();
    await act(createTakeWriter(write, ledStart()), 4);
    // Gone right after the voice of a slice.
    folder.delete("led-3.f32");
    const cutOff = (await readTake(from(folder)))!;
    expect(cutOff).toMatchObject({ isWhole: false, voiceChunks: 4 });
    expect(cutOff.led!.isShort).toBe(true);
    expect(cutOff.led!.track.times).toHaveLength(upTo(led, 3).times.length);
    // The end that it gets later says nothing else.
    const { start } = cutOff;
    const writer = createTakeWriter(write, start, cutOff);
    await writer.flush();
    expect(await readTake(from(folder))).toMatchObject({
      isWhole: true,
      led: { isShort: true },
    });
  });
});

describe("a way that cannot be written", () => {
  it("keeps nothing else from the disk, and is written when that is possible", async () => {
    const refuses = { of: /^led-1/ as RegExp | null };
    const { folder, order, write } = diskOf(refuses);
    const writer = createTakeWriter(write, ledStart());
    await writer.flush();
    slice(writer, 0);
    slice(writer, 1);
    await expect(writer.flush()).rejects.toThrow("bad sector");
    expect(writer.lacksOnlyWay).toBe(true);
    slice(writer, 2);
    writer.end(3, upTo(track, 3), upTo(led, 3));
    await expect(writer.flush()).rejects.toThrow("bad sector");
    expect(order).toEqual([
      START_FILE,
      ...["pose-0.f32", "voice-0.webm", "led-0.f32"],
      ...["pose-1.f32", "voice-1.webm"],
      ...["pose-2.f32", "voice-2.webm", "led-2.f32"],
      END_FILE,
    ]);
    const short = (await readTake(from(folder)))!;
    expect(short.isWhole).toBe(true);
    expect(short.led!.isShort).toBe(true);
    // It is still here: to be played, handed over, and written.
    expect(writer.held("led-1.f32")).not.toBeNull();
    expect(writer.unwritten().map(({ name }) => name)).toEqual(["led-1.f32"]);
    refuses.of = null;
    await writer.flush();
    expect(writer.lacksOnlyWay).toBe(false);
    expect(writer.unwritten()).toEqual([]);
    expect((await readTake(from(folder)))!.led!.isShort).toBe(false);
  });

  it("does not pass for written while something else is missing", async () => {
    const { write } = diskOf({ of: /^(led|voice)-0/ });
    const writer = createTakeWriter(write, ledStart());
    slice(writer, 0);
    await expect(writer.flush()).rejects.toThrow();
    expect(writer.lacksOnlyWay).toBe(false);
    expect(writer.unwritten().map(({ name }) => name)).toEqual([
      ...["voice-0.webm", "led-0.f32"],
    ]);
  });

  // Why this test matters: the last second of voice comes after the end, just
  // when a file of the way is tried again. It has to reach the disk by itself:
  // the page may be gone before anybody keeps the take.
  it("lets a slice that comes while it is tried again go first", async () => {
    const { folder, write } = diskOf({ of: /^led-0/ });
    let isTold = false;
    const writer = createTakeWriter((name, data) => {
      if (name === "led-0.f32" && folder.has(END_FILE) && !isTold) {
        isTold = true;
        slice(writer, 1);
      }
      return write(name, data);
    }, ledStart());
    slice(writer, 0);
    writer.end(2, upTo(track, 2), upTo(led, 1));
    await expect(writer.flush()).rejects.toThrow("bad sector");
    expect(isTold).toBe(true);
    expect(folder.has("voice-1.webm")).toBe(true);
    expect(writer.lacksOnlyWay).toBe(true);
    expect((await readTake(from(folder)))!.voiceChunks).toBe(2);
  });

  it("is not written behind a take that is being deleted", async () => {
    const { order, write } = diskOf({ of: /^led-0/ });
    const writer = createTakeWriter(write, ledStart());
    slice(writer, 0);
    await writer.flush().catch(() => undefined);
    await writer.stop();
    const before = order.length;
    await expect(writer.flush()).rejects.toThrow("being deleted");
    expect(order).toHaveLength(before);
  });

  // Why this test matters: this runs in the moment in which the recorder hands
  // over a second of voice. What throws there loses that second.
  it("is taken along by the next slice when it could not be encoded", async () => {
    const { folder, write } = diskOf();
    const writer = createTakeWriter(write, ledStart());
    vi.mocked(encodeLedTrack).mockImplementationOnce(() => {
      throw new RangeError("no memory");
    });
    slice(writer, 0);
    slice(writer, 1);
    writer.end(2, upTo(track, 2), upTo(led, 2));
    await writer.flush();
    const take = (await readTake(from(folder)))!;
    expect(await bytesOf(take.voice)).toEqual(voiceOf(2));
    expect(take).toMatchObject({ isWhole: true, voiceChunks: 2 });
    expect(take.led!.isShort).toBe(false);
    expect(take.led!.track.times).toHaveLength(upTo(led, 2).times.length);
  });

  it("is noticed when it can never be encoded", async () => {
    const { folder, write } = diskOf();
    const writer = createTakeWriter(write, ledStart());
    slice(writer, 0);
    vi.mocked(encodeLedTrack).mockImplementation(() => {
      throw new RangeError("no memory");
    });
    slice(writer, 1);
    writer.end(2, upTo(track, 2), upTo(led, 2));
    await writer.flush();
    vi.mocked(encodeLedTrack).mockReset();
    const take = (await readTake(from(folder)))!;
    expect(take).toMatchObject({ isWhole: true, led: { isShort: true } });
    expect(await bytesOf(take.voice)).toEqual(voiceOf(2));
  });
});
