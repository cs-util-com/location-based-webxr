/**
 * Why this property matters: single tests hold one order of events each. A
 * person trains, decides, reloads and crashes in any order, and after all
 * of it a stretch called finished must be exactly the newest finished
 * attempt, never a mix of two and never a lost one.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  finishedStretch,
  keptBed,
  RECORDING,
  sk,
} from "../test-support/kept-stretches-bed.js";
import type { KeptJob } from "./kept-job.js";
import type { StretchFacts } from "./kept-records.js";
import { keptStretches } from "./kept-stretches.js";

interface Known {
  readonly attempt: number;
  readonly decision: StretchFacts["decision"];
  /** A length no other attempt has, in its files and its numbers alike. */
  readonly serial: number;
}

const textOf = (serial: number): string => "x".repeat(serial);

/** A stretch as the store gives it back; its files and numbers must all be
 *  of one attempt. */
async function foundIn(job: KeptJob, key: string): Promise<Known | null> {
  const facts = (await job.finished([key])).get(key);
  const files = await job.files(key);
  expect(files === null).toBe(facts === undefined);
  if (facts === undefined || files === null) return null;
  const serial = facts.trainingS ?? 0;
  expect(await files.ply.text()).toBe(`ply of ${textOf(serial)}`);
  expect(await files.look?.text()).toBe(`look of ${textOf(serial)}`);
  return { attempt: facts.attempt, decision: facts.decision, serial };
}

type Action = { readonly stretch: number; readonly attempt: number } & (
  | { readonly do: "keep" }
  | { readonly do: "decide"; readonly decision: StretchFacts["decision"] }
);

/** What the store must answer, and what then lies on the disk. */
function expected(
  was: Known | null,
  action: Action,
  serial: number,
): { readonly outcome: string; readonly next: Known | null } {
  const newer = was !== null && was.attempt > action.attempt;
  if (newer) return { outcome: "superseded", next: was };
  if (action.do === "keep") {
    const next = { attempt: action.attempt, decision: null, serial };
    return { outcome: "kept", next };
  }
  return was?.attempt === action.attempt
    ? { outcome: "kept", next: { ...was, decision: action.decision } }
    : { outcome: "not-allowed", next: was };
}

/** Does it, checks the answer, and says what may lie on the disk now: when
 *  the tab died on the way, the old or the new. */
async function act(
  job: KeptJob,
  action: Action,
  was: Known | null,
  serial: number,
  dies: boolean,
): Promise<readonly (Known | null)[]> {
  const key = sk(action.stretch);
  const { attempt } = action;
  const { outcome, next } = expected(was, action, serial);
  const said =
    action.do === "decide"
      ? await job.decide(key, attempt, action.decision)
      : await job.keep(
          key,
          finishedStretch(textOf(serial), { attempt, trainingS: serial }),
        );
  expect(dies ? [outcome, "storage-failed"] : [outcome]).toContain(said);
  return said === "storage-failed" ? [was, next] : [next];
}

const stretch = fc.integer({ min: 1, max: 2 });
const step = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      do: fc.constant("keep" as const),
      stretch,
      attempt: fc.integer({ min: 1, max: 4 }),
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant("decide" as const),
      stretch,
      attempt: fc.integer({ min: 1, max: 4 }),
      decision: fc.constantFrom("keep" as const, "discard" as const, null),
    }),
  },
  { weight: 1, arbitrary: fc.record({ do: fc.constant("reopen" as const) }) },
);
/** Each step with the number of disk steps after which the tab dies in it,
 *  or null when it lives. */
const steps = fc.array(
  fc.tuple(step, fc.option(fc.nat({ max: 13 }), { freq: 2 })),
  { maxLength: 14 },
);

describe("kept stretches", () => {
  it("a finished stretch is always the newest kept attempt, whole", async () => {
    await fc.assert(
      fc.asyncProperty(steps, async (script) => {
        const bed = keptBed();
        const kept = new Map<string, Known | null>();
        let tab = bed.tab();
        const open = async (): Promise<KeptJob> => {
          const opened = await keptStretches(tab.nav).open(RECORDING);
          if (opened.kind !== "open") throw new Error(opened.kind);
          return opened.job;
        };
        let job = await open();
        let serial = 0;
        for (const [action, dieAfter] of script) {
          serial += 1;
          if (dieAfter !== null) tab.dieAt = tab.steps.length + dieAfter;
          const may = new Map<string, readonly (Known | null)[]>(
            [...kept].map(([k, v]) => [k, [v]]),
          );
          if (action.do !== "reopen") {
            const key = sk(action.stretch);
            const was = kept.get(key) ?? null;
            const dies = dieAfter !== null;
            may.set(key, await act(job, action, was, serial, dies));
          }
          if (dieAfter !== null) {
            tab.die();
            tab = bed.tab();
            job = await open();
          } else if (action.do === "reopen") {
            await job.close();
            job = await open();
          }
          for (const key of [sk(1), sk(2)]) {
            const found = await foundIn(job, key);
            expect(may.get(key) ?? [null]).toContainEqual(found);
            kept.set(key, found);
          }
        }
      }),
    );
  });
});
