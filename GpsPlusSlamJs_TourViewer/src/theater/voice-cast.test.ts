/**
 * Why these tests matter: a changed voice takes seconds to make and 23 MB to
 * hold. Made in the wrong order it comes after its line was spoken; held
 * without a bound the browser ends the page, and with it a scene in the
 * making. And whoever tries voices hears the last one they chose.
 */
import { describe, expect, it, vi } from "vitest";
import { bufferOf } from "../test-support/theater-audio";
import {
  FakeWorker,
  madeOf,
  voice,
} from "./voice/test-support/fake-voice-worker";
import { createVoiceCast, type Role } from "./voice-cast";
import { UNCHANGED } from "./voice/voice-settings";
import { createVoiceWorkshop } from "./voice/voice-workshop";

const RATE = 48_000;
const settled = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function bed() {
  const worker = new FakeWorker();
  const spawn = vi.fn(() => worker);
  const onMaking = vi.fn<(actorIds: readonly string[]) => void>();
  const onFailed = vi.fn<(actorId: string) => void>();
  const createBuffer = vi.fn((length: number, rate: number) =>
    bufferOf({ samples: new Float32Array(length), rate }),
  );
  const cast = createVoiceCast({
    open: () => createVoiceWorkshop(spawn),
    createBuffer,
    onMaking,
    onFailed,
  });
  /** The first number of a take's recording tells which one it is. */
  const role = (n: number, pitch: number, actorId = "king"): Role => ({
    takeId: `take ${n}`,
    actorId,
    recording: recordings.get(n) ?? recordingOf(n),
    voice: pitch === 0 ? UNCHANGED : voice(pitch),
  });
  const recordings = new Map<number, AudioBuffer>();
  function recordingOf(n: number, length = 2): AudioBuffer {
    const samples = new Float32Array(length);
    samples[0] = n;
    const buffer = bufferOf({ samples, rate: RATE });
    recordings.set(n, buffer);
    return buffer;
  }
  return {
    ...{ cast, worker, spawn, createBuffer, onMaking, onFailed },
    ...{ role, recordingOf },
    /** What the worker was asked to make: take and pitch. */
    asked: () =>
      worker.jobs.map((job) => [job.samples[0], job.settings?.pitch]),
    async answer(): Promise<void> {
      worker.answer();
      await settled();
    },
    /** What is being made cannot be made. */
    async fail(): Promise<void> {
      worker.die();
      worker.die();
      // The dead workers answer nothing.
      worker.open = worker.open.slice(-1);
      await settled();
      worker.open = worker.open.slice(-1);
    },
    heard: (n: number): number | undefined =>
      cast.voiceOf(`take ${n}`)?.buffer?.getChannelData(0)[0],
  };
}
const made = (n: number, pitch: number): number =>
  madeOf(Float32Array.of(n), voice(pitch))[0]!;

it("starts no worker while every voice is as it was recorded", () => {
  const { cast, spawn, role, heard } = bed();
  cast.want([role(1, 0), role(2, 0)], "king");
  expect(spawn).not.toHaveBeenCalled();
  expect(heard(1)).toBeUndefined();
});

it("makes one after the other, in the order in which they are needed", async () => {
  const { cast, role, asked, answer, heard, worker, onMaking } = bed();
  cast.want([role(3, 5), role(1, 5), role(2, 0), role(4, 2, "fox")], null);
  expect(asked()).toEqual([[3, 5]]);
  expect(onMaking).toHaveBeenLastCalledWith(["fox", "king"]);
  await answer();
  expect(heard(3)).toBe(made(3, 5));
  expect(heard(1)).toBeUndefined();
  // The play head has moved meanwhile.
  cast.want([role(4, 2, "fox"), role(1, 5), role(3, 5)], null);
  await answer();
  await answer();
  expect(asked()).toEqual([
    [3, 5],
    [1, 5],
    [4, 2],
  ]);
  expect(worker.stopped).toEqual([]);
  expect(onMaking.mock.calls).toEqual([[["fox", "king"]], [["fox"]], [[]]]);
});

it("keeps the voice before it until the new one is made, and the last wish wins", async () => {
  const { cast, role, answer, heard, asked } = bed();
  cast.want([role(1, 5)], "king");
  await answer();
  cast.want([role(1, 7)], "king");
  cast.want([role(1, 9)], "king");
  expect(heard(1)).toBe(made(1, 5));
  await answer();
  expect(heard(1)).toBe(made(1, 5));
  await answer();
  expect(heard(1)).toBe(made(1, 9));
  expect(asked().at(-1)).toEqual([1, 9]);
});

it("is at once as recorded when the change is taken back", async () => {
  const { cast, role, answer, heard, onMaking } = bed();
  cast.want([role(1, 5)], "king");
  await answer();
  cast.want([role(1, 7)], "king");
  cast.want([role(1, 0)], "king");
  expect(heard(1)).toBeUndefined();
  expect(onMaking).toHaveBeenLastCalledWith([]);
  await answer();
  expect(heard(1)).toBeUndefined();
});

it("lets the voice that is being chosen go first", async () => {
  const { cast, role, answer, heard, worker, asked } = bed();
  cast.want([role(1, 5), role(2, 3, "fox")], null);
  cast.want([role(2, 3, "fox"), role(1, 5)], "fox");
  expect(worker.stopped).toHaveLength(1);
  await answer();
  await answer();
  expect(heard(2)).toBe(made(2, 3));
  await answer();
  expect(heard(1)).toBe(made(1, 5));
  expect(asked()).toEqual([
    [1, 5],
    [2, 3],
    [1, 5],
  ]);
});

describe("a voice that cannot be made", () => {
  it("is told once for its actor and not tried again", async () => {
    const { cast, role, worker, onFailed, onMaking, heard, answer } = bed();
    cast.want([role(1, 5)], "king");
    await answer();
    cast.want([role(1, 7), role(2, 7)], "king");
    worker.die();
    worker.die();
    await settled();
    expect(onFailed).toHaveBeenCalledExactlyOnceWith(
      "king",
      voice(7),
      expect.any(Error),
    );
    // The page says that it is heard as it was spoken.
    expect(heard(1)).toBeUndefined();
    expect(onMaking).toHaveBeenLastCalledWith([]);
    const { length } = worker.jobs;
    cast.want([role(1, 7), role(2, 7)], "king");
    expect(worker.jobs).toHaveLength(length);
    // The voice before it is there at once when the choice is withdrawn.
    cast.want([role(1, 5), role(2, 0)], "king");
    expect(heard(1)).toBe(made(1, 5));
    expect(worker.jobs).toHaveLength(length);
  });

  it("leaves its actor with one voice in all takes, until it is asked for again", async () => {
    // Why this test matters: a character who changes the voice from one take
    // to the next is another person, and the page says that it is heard as it
    // was spoken.
    const { cast, role, heard, answer, fail, asked } = bed();
    const roles = [role(1, 7), role(2, 7), role(3, 4, "fox")];
    cast.want(roles, null);
    await answer();
    expect(heard(1)).toBe(made(1, 7));
    await fail();
    await answer();
    expect(heard(3)).toBe(made(3, 4));
    expect([heard(1), heard(2)]).toEqual([undefined, undefined]);
    cast.want(roles, null);
    expect(heard(1)).toBeUndefined();
    const { length } = asked();
    cast.tryAgain("king");
    cast.want(roles, null);
    expect(heard(1)).toBe(made(1, 7));
    expect(asked().slice(length)).toEqual([[2, 7]]);
    await answer();
    expect(heard(2)).toBe(made(2, 7));
  });

  it("for which the page has no room is one like that, and the next is made", async () => {
    // Why this test matters: a phone short of memory would be asked for the
    // same again four times a second.
    const { cast, role, heard, answer, asked, createBuffer, onFailed } = bed();
    createBuffer.mockImplementationOnce(() => {
      throw new RangeError("no memory");
    });
    const roles = [role(1, 7), role(2, 4, "fox")];
    cast.want(roles, null);
    await answer();
    expect(onFailed).toHaveBeenCalledExactlyOnceWith(
      "king",
      voice(7),
      expect.any(RangeError),
    );
    await answer();
    expect(heard(2)).toBe(made(2, 4));
    cast.want(roles, null);
    expect(asked()).toHaveLength(2);
  });

  it("is tried again when it is chosen again", async () => {
    const { cast, role, worker, heard, answer } = bed();
    cast.want([role(1, 7)], "king");
    worker.die();
    worker.die();
    await settled();
    worker.open = [];
    cast.want([role(1, 0)], "king");
    cast.want([role(1, 7)], "king");
    await answer();
    expect(heard(1)).toBe(made(1, 7));
  });
});

describe("the room for changed voices", () => {
  /** Samples of two minutes. */
  const LONG = 120 * RATE;
  /** Only its length is that of two minutes. */
  function long(recording: AudioBuffer): AudioBuffer {
    Object.defineProperty(recording, "length", { value: LONG });
    return recording;
  }

  it("is that of six long takes, whatever the scene has", async () => {
    // Why this test matters: a phone ends a page that takes too much.
    const { cast, role, recordingOf, answer, heard, worker } = bed();
    const all = Array.from({ length: 9 }, (_, i) => {
      const recording = long(recordingOf(i + 1));
      return { ...role(i + 1, 5), recording };
    });
    const there = () => all.map((_, i) => heard(i + 1) !== undefined);
    cast.want(all, null);
    while (worker.open.length > 0) await answer();
    const six = Array.from({ length: 9 }, (_, i) => i < 6);
    expect(there()).toEqual(six);
    // The play head goes on: those that are over make room.
    cast.want([...all.slice(3), ...all.slice(0, 3)], null);
    while (worker.open.length > 0) await answer();
    expect(there()).toEqual([...six].reverse());
  });

  it("holds what was tried before as far as it goes, the last ones first", async () => {
    // Why this test matters: whoever tries voices goes back and forth between
    // two of them, and waits each time for what was there already.
    const { cast, role, recordingOf, answer, heard, asked } = bed();
    long(recordingOf(1));
    const choose = (pitch: number) => cast.want([role(1, pitch)], "king");
    for (let pitch = 1; pitch <= 7; pitch++) {
      choose(pitch);
      await answer();
    }
    choose(0);
    expect(heard(1)).toBeUndefined();
    for (const pitch of [7, 2, 5]) {
      choose(pitch);
      expect(heard(1)).toBe(made(1, pitch));
    }
    expect(asked()).toHaveLength(7);
    // Six are held: the first one had to go.
    choose(1);
    expect(asked()).toHaveLength(8);
  });
});

it("lets go of all, and begins anew with another worker", async () => {
  const { cast, role, answer, heard, worker, spawn } = bed();
  cast.want([role(1, 5), role(2, 5)], null);
  await answer();
  cast.clear();
  expect(worker.terminated).toBe(true);
  expect(heard(1)).toBeUndefined();
  worker.open = [];
  cast.want([role(1, 5)], null);
  await answer();
  expect(heard(1)).toBe(made(1, 5));
  expect(spawn).toHaveBeenCalledTimes(2);
});
