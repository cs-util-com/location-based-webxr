import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakeWorker,
  madeOf,
  PITCH,
  voice,
} from "./test-support/fake-voice-worker";
import { UNCHANGED } from "./voice-settings";
import { createVoiceWorkshop } from "./voice-workshop";

const sound = (mark: number, length = 4) => ({
  samples: new Float32Array(length).fill(mark),
  rate: 48000,
});

function open(mostKept?: number) {
  const workers: FakeWorker[] = [];
  const workshop = createVoiceWorkshop(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  }, mostKept);
  return {
    workshop,
    workers,
    get worker() {
      return workers.at(-1)!;
    },
    get jobs() {
      return workers.flatMap((w) => w.jobs);
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a wish for a voice", () => {
  // Why this test matters: the page must not wait for a worker, nor download
  // the library, for a voice nobody changed.
  it("is the recording itself when nothing is changed, without a worker", async () => {
    const { workshop, workers } = open();
    const a = sound(1);
    expect(await workshop.render(a, UNCHANGED)).toBe(a.samples);
    expect(workers).toHaveLength(0);
  });

  // Why this test matters: the recording is the one thing that must survive;
  // handing its memory over would leave the page with an empty one.
  it("is made from a copy of the recording", async () => {
    const s = open();
    const whole = new Float32Array([9, 1, 1, 9]);
    const part = { samples: whole.subarray(1, 3), rate: 8000 };
    const made = s.workshop.render(part, voice(2));
    const [job] = s.jobs;
    expect(job!.samples).toEqual(part.samples);
    expect(job!.samples.buffer).not.toBe(whole.buffer);
    expect(job!.samples.buffer.byteLength).toBe(8);
    s.worker.answer();
    expect(await made).toEqual(madeOf(part.samples, voice(2)));
  });

  // Why this test matters: a dragged slider asks 50 times; only where it
  // stopped is worth the work.
  it("replaces the one before it for the same voice", async () => {
    const s = open();
    const a = sound(1);
    const wishes = Array.from({ length: 50 }, (_, i) =>
      s.workshop.render(a, voice(1 + i / 10)),
    );
    expect(s.worker.stopped).toEqual([s.jobs[0]!.job]);
    s.worker.answer();
    s.worker.answer();
    const made = await Promise.all(wishes);
    expect(made.slice(0, -1).every((m) => m === null)).toBe(true);
    expect(made.at(-1)).toEqual(madeOf(a.samples, voice(1 + 49 / 10)));
    expect(s.jobs).toHaveLength(2);
  });

  // Why this test matters: going back to the recorded voice while a change is
  // being made must not end with the changed one.
  it("is replaced by a wish for the unchanged voice too", async () => {
    const s = open();
    const a = sound(1);
    const made = s.workshop.render(a, voice(3));
    expect(await s.workshop.render(a, UNCHANGED)).toBe(a.samples);
    expect(await made).toBeNull();
    expect(s.worker.stopped).toHaveLength(1);
  });

  // Why this test matters: a scene opens with several changed voices at once.
  it("does not replace another voice's, and all get their own", async () => {
    const s = open();
    const sounds = [sound(1), sound(2), sound(3)];
    const made = sounds.map((x) => s.workshop.render(x, voice(5)));
    for (const _ of sounds) {
      expect(s.worker.open).toHaveLength(1);
      s.worker.answer();
    }
    expect(await Promise.all(made)).toEqual(
      sounds.map((x) => madeOf(x.samples, voice(5))),
    );
    expect(s.workers).toHaveLength(1);
  });

  // Why this test matters: a voice that is being dragged must not keep the
  // others waiting for ever.
  it("goes behind the other voices when it is changed while it is made", () => {
    const s = open();
    const [a, b] = [sound(1), sound(2)];
    void s.workshop.render(a, voice(1));
    void s.workshop.render(b, voice(1));
    void s.workshop.render(a, voice(2));
    s.worker.answer();
    s.worker.answer();
    s.worker.answer();
    expect(s.jobs.map((j) => [j.samples[0], j.settings!.pitch])).toEqual([
      [1, 1],
      [2, 1],
      [1, 2],
    ]);
  });

  // Why this test matters: two parts of a page may ask for the same voice;
  // the second must not take it from the first.
  it("is shared by all who ask for the same", async () => {
    const s = open();
    const a = sound(1);
    const made = [voice(4), voice(4)].map((v) => s.workshop.render(a, v));
    s.worker.answer();
    const [first, second] = await Promise.all(made);
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(s.jobs).toHaveLength(1);
  });
});

describe("the pitch of a recording", () => {
  // Why this test matters: finding it takes as long as a change does.
  it("is found once, by the first who needs it", async () => {
    const s = open();
    const a = sound(1);
    const found = [s.workshop.analyse(a), s.workshop.analyse(a)];
    const made = s.workshop.render(a, voice(2));
    expect(s.jobs[0]).toMatchObject({ pitch: null, settings: null });
    s.worker.answer();
    await Promise.all(found);
    s.worker.answer();
    await made;
    expect(s.jobs[1]!.pitch).toEqual(PITCH);
    await s.workshop.analyse(a);
    expect(s.jobs).toHaveLength(2);
  });

  // Why this test matters: a stopped change has found it all the same.
  it("is kept from a change that was stopped", () => {
    const s = open();
    const a = sound(1);
    void s.workshop.render(a, voice(2));
    void s.workshop.render(a, voice(3));
    s.worker.answer();
    expect(s.jobs[1]!.pitch).toEqual(PITCH);
  });

  // Why this test matters: found with a change already on its way, it costs
  // no work of its own.
  it("comes with a change that is asked for already", async () => {
    const s = open();
    const a = sound(1);
    void s.workshop.render(a, voice(2));
    const found = s.workshop.analyse(a);
    s.worker.answer();
    await found;
    expect(s.jobs).toHaveLength(1);
  });
});

describe("the results that are kept", () => {
  // Why this test matters: a minute of sound is 11.5 MB; a phone closes the
  // page that keeps every try.
  it("are given again without work, the longest unused go first", async () => {
    const s = open(32);
    const [a, b, c] = [sound(1), sound(2), sound(3)];
    const make = (x: typeof a) => {
      const made = s.workshop.render(x, voice(1));
      if (s.workers.length > 0 && s.worker.open.length > 0) s.worker.answer();
      return made;
    };
    const first = await make(a);
    await make(b);
    expect(await make(a)).toBe(first);
    expect(s.jobs).toHaveLength(2);
    await make(c);
    await make(a);
    expect(s.jobs).toHaveLength(3);
    await make(b);
    expect(s.jobs).toHaveLength(4);
  });

  // Why this test matters: a very long recording must still get its voice.
  it("leave out one that is larger than all the room, which is still given", async () => {
    const s = open(32);
    const [small, long] = [sound(1), sound(2, 100)];
    const kept = s.workshop.render(small, voice(1));
    s.worker.answer();
    const made = s.workshop.render(long, voice(1));
    s.worker.answer();
    expect(await made).toHaveLength(100);
    expect(await s.workshop.render(small, voice(1))).toBe(await kept);
  });
});

describe("a worker that dies", () => {
  // Why this test matters: a phone short of memory ends workers. The person
  // should hear the voice, not an error.
  it.each(["error", "unreadable", "silent", "failed"] as const)(
    "is opened again, and no wish is lost (%s)",
    async (how) => {
      const s = open();
      const sounds = [sound(1), sound(2)];
      const made = sounds.map((x) => s.workshop.render(x, voice(5)));
      const [dead] = s.workers;
      if (how === "error") dead!.die();
      if (how === "unreadable") dead!.onmessageerror?.(new MessageEvent("x"));
      if (how === "silent") vi.advanceTimersByTime(31_000);
      if (how === "failed") {
        dead!.say({ job: s.jobs[0]!.job, failed: "no library" });
      }
      expect(dead!.terminated).toBe(true);
      expect(s.workers).toHaveLength(2);
      s.worker.answer();
      s.worker.answer();
      expect(await Promise.all(made)).toEqual(
        sounds.map((x) => madeOf(x.samples, voice(5))),
      );
    },
  );

  // Why this test matters: a recording that kills every worker must end in an
  // error the page can show, and must not take the other voices along.
  it("twice over one voice rejects that voice only", async () => {
    const s = open();
    const [bad, good] = [sound(1), sound(2)];
    const failed = s.workshop.render(bad, voice(5));
    const found = s.workshop.analyse(bad);
    const failures = Promise.allSettled([failed, found]);
    const made = s.workshop.render(good, voice(5));
    s.worker.die();
    s.worker.answer();
    s.worker.die();
    expect((await failures).map((f) => f.status)).toEqual([
      "rejected",
      "rejected",
    ]);
    expect(await made).toEqual(madeOf(good.samples, voice(5)));
    // The next wish starts afresh.
    const again = s.workshop.render(bad, voice(5));
    s.worker.answer();
    expect(await again).not.toBeNull();
  });

  // Why this test matters: a word that was still under way from the dead
  // worker belongs to no wish any more.
  it("is not listened to any more", async () => {
    const s = open();
    const a = sound(1);
    const made = s.workshop.render(a, voice(5));
    const [dead] = s.workers;
    dead!.die();
    dead!.answer();
    dead!.die();
    expect(s.workers).toHaveLength(2);
    s.worker.answer();
    expect(await made).toEqual(madeOf(a.samples, voice(5)));
  });

  // Why this test matters: where no worker can be opened the page has to hear
  // of it, not wait for ever.
  it("cannot be opened at all: the wish is rejected", async () => {
    const workshop = createVoiceWorkshop(() => {
      throw new Error("not allowed");
    });
    await expect(workshop.render(sound(1), voice(1))).rejects.toThrow(
      "not allowed",
    );
  });

  // Why this test matters: a long recording takes long, which is no death.
  // And a person waits for the word that it is dead: twice, for it is tried
  // again.
  it.each([
    [0, 30],
    [60, 42],
    [120, 54],
  ])("is given for %s s of sound %s s in all", (seconds, patienceS) => {
    const s = open();
    void s.workshop.render(sound(1, 48000 * seconds + 1), voice(1));
    vi.advanceTimersByTime(patienceS * 1000 - 500);
    expect(s.workers).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(s.workers).toHaveLength(2);
  });

  // Why this test matters: whoever tries voices while a worker dies would be
  // told that a voice cannot be made which was tried only once.
  it("over a voice that nobody wants any more does not count for the next", async () => {
    const s = open();
    const a = sound(1);
    void s.workshop.render(a, voice(5));
    const made = s.workshop.render(a, voice(6));
    s.worker.die();
    s.worker.die();
    s.worker.answer();
    expect(await made).toEqual(madeOf(a.samples, voice(6)));
  });

  // The same when the first one was still wanted as it died.
  it("twice over two voices, once each, rejects none", async () => {
    const s = open();
    const a = sound(1);
    void s.workshop.render(a, voice(5));
    void s.workshop.render(sound(2), voice(1));
    s.worker.die();
    // It waits behind the other one as it is replaced.
    const made = s.workshop.render(a, voice(6));
    s.worker.answer();
    s.worker.die();
    s.worker.answer();
    expect(await made).toEqual(madeOf(a.samples, voice(6)));
  });

  // Why this test matters: a pitch that is waited for would never come.
  it("over a voice that nobody wants any more still finds its pitch", async () => {
    const s = open();
    const a = sound(1);
    void s.workshop.render(a, voice(5));
    const found = s.workshop.analyse(a);
    void s.workshop.render(a, UNCHANGED);
    s.worker.die();
    s.worker.answer();
    await found;
    expect(s.jobs).toHaveLength(2);
  });
});

describe("dispose", () => {
  // Why this test matters: a page that waits for a voice must not hang when
  // the scene is closed, and nothing may go on in the background.
  it("ends the worker and gives null to everyone who waits", async () => {
    const s = open();
    const a = sound(1);
    const waiting = [
      s.workshop.render(a, voice(1)),
      s.workshop.render(sound(2), voice(1)),
    ];
    const found = s.workshop.analyse(a);
    s.workshop.dispose();
    expect(await Promise.all(waiting)).toEqual([null, null]);
    await found;
    expect(s.worker.terminated).toBe(true);
    expect(await s.workshop.render(a, voice(1))).toBeNull();
    await s.workshop.analyse(a);
    vi.advanceTimersByTime(1e6);
    expect(s.workers).toHaveLength(1);
  });
});
