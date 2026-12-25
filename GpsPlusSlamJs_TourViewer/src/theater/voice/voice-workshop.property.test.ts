import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeWorker, madeOf, voice } from "./test-support/fake-voice-worker";
import { createVoiceWorkshop } from "./voice-workshop";

const step = fc.oneof(
  {
    weight: 4,
    arbitrary: fc.record({
      do: fc.constant("render" as const),
      of: fc.nat(3),
      pitch: fc.integer({ min: 0, max: 4 }),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      do: fc.constant("analyse" as const),
      of: fc.nat(3),
    }),
  },
  { weight: 3, arbitrary: fc.record({ do: fc.constant("answer" as const) }) },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("die" as const) }) },
);

describe("the workshop under any order of wishes, answers and deaths", () => {
  // Why this test matters: the mix-ups that hurt (another person's voice, a
  // wish that never ends) need an order of events nobody thinks of.
  it("gives each wish its own voice, and the last one is never dropped", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(step, { maxLength: 40 }),
        fc.constantFrom(0, 40, 1000),
        async (steps, mostKept) => {
          const workers: FakeWorker[] = [];
          const workshop = createVoiceWorkshop(() => {
            const worker = new FakeWorker();
            workers.push(worker);
            return worker;
          }, mostKept);
          const sounds = [1, 2, 3, 4].map((mark) => ({
            samples: new Float32Array(3).fill(mark),
            rate: 48000,
          }));
          const wishes: {
            readonly of: number;
            readonly right: Float32Array;
            readonly made: Promise<PromiseSettledResult<Float32Array | null>>;
          }[] = [];
          const found: Promise<unknown>[] = [];
          const busy = () => {
            const live = workers.filter((w) => !w.terminated);
            expect(live.length).toBeLessThanOrEqual(1);
            const open = live[0]?.open ?? [];
            expect(open.length).toBeLessThanOrEqual(1);
            return open.length === 1 ? live[0]! : null;
          };
          let deaths = 0;
          for (const s of steps) {
            if (s.do === "render") {
              const { samples } = sounds[s.of]!;
              const settings = voice(s.pitch);
              const made = workshop.render(sounds[s.of]!, settings);
              wishes.push({
                of: s.of,
                right: s.pitch === 0 ? samples : madeOf(samples, settings),
                made: Promise.allSettled([made]).then(([r]) => r),
              });
            } else if (s.do === "analyse") {
              found.push(workshop.analyse(sounds[s.of]!).catch(() => null));
            } else if (s.do === "answer") {
              busy()?.answer();
            } else if (busy() !== null) {
              deaths += 1;
              busy()!.die();
            }
          }
          for (let live = busy(); live !== null; live = busy()) live.answer();

          await Promise.all(found);
          const results = await Promise.all(wishes.map((w) => w.made));
          const isRight = (r: (typeof results)[number], i: number) => {
            const { of, right } = wishes[i]!;
            if (r.status === "rejected") return deaths >= 2;
            return r.value === null
              ? wishes.slice(i + 1).some((w) => w.of === of)
              : r.value.every((v, n) => v === right[n]);
          };
          expect(results.map(isRight)).toEqual(results.map(() => true));
          workshop.dispose();
        },
      ),
      { numRuns: 500 },
    );
  });
});
