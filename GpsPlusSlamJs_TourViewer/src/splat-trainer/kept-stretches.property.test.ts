/**
 * Why this property matters: single tests hold one order of events each. A
 * person trains, decides, reloads and crashes in any order, and the disk
 * refuses a write or a read in between. After all of it a stretch called
 * finished must be exactly the newest finished attempt, never a mix of two;
 * and a stretch once reported kept is finished still, or said to be
 * unreadable, never gone.
 */
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  finishedStretch,
  keptBed,
  planOf,
  RECORDING,
  sk,
  type Tab,
} from "../test-support/kept-stretches-bed.js";
import type { KeptJob } from "./kept-job.js";
import type { KeptEntry } from "./kept-list.js";
import type { StretchFacts } from "./kept-records.js";
import { keptStretches } from "./kept-stretches.js";

interface Known {
  readonly attempt: number;
  readonly decision: StretchFacts["decision"];
  /** A length no other attempt has, in its files and its numbers alike. */
  readonly serial: number;
}

const textOf = (serial: number): string => "x".repeat(serial);

function knownOf(
  facts: StretchFacts | "unreadable" | undefined,
): Known | null | "unreadable" {
  if (facts === undefined) return null;
  if (facts === "unreadable") return facts;
  const { attempt, decision, trainingS } = facts;
  return { attempt, decision, serial: trainingS ?? 0 };
}

/** What the store says of a stretch, asked for its facts and its files. The
 *  two agree unless one read failed; both must be of one attempt. */
async function foundIn(
  job: KeptJob,
  key: string,
): Promise<readonly (Known | null | "unreadable")[]> {
  const known = knownOf((await job.finished([key])).get(key));
  const files = await job.files(key);
  if (files === null || files === "unreadable") {
    return known === files ? [known] : [known, files];
  }
  if (known === null || known === "unreadable") {
    // A second look may see more than the first, never something else.
    expect(known).toBe("unreadable");
    return [known];
  }
  expect(await files.ply.text()).toBe(`ply of ${textOf(known.serial)}`);
  if (!files.lookUnreadable) {
    expect(await files.look?.text()).toBe(`look of ${textOf(known.serial)}`);
  }
  return [known];
}

/** Two ways of cutting the walk, told apart by their number of stretches. */
const CUTS = { 1: planOf(sk(2)), 2: planOf(sk(1), sk(2)) } as const;

type StretchAction = { readonly stretch: number; readonly attempt: number } & (
  | { readonly do: "keep" }
  | { readonly do: "decide"; readonly decision: StretchFacts["decision"] }
);

/** What the store must answer, and what then lies on the disk. */
function expected(
  was: Known | null,
  action: StretchAction,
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
 *  something went wrong on the way, the old or the new. */
async function act(
  job: KeptJob,
  action: StretchAction,
  was: Known | null,
  serial: number,
  faulty: boolean,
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
  expect(faulty ? [outcome, "storage-failed"] : [outcome]).toContain(said);
  return said === "storage-failed" ? [was, next] : [next];
}

/** What goes wrong in one step. */
type Fault =
  /** The tab dies at the n-th change to the disk. */
  | { readonly kind: "dies"; readonly at: number }
  /** The n-th change fails, and the tab lives on. */
  | { readonly kind: "write"; readonly at: number }
  /** From the n-th look at the disk on, so many fail; with `torn`, records
   *  also land and report an error. */
  | {
      readonly kind: "read";
      readonly at: number;
      readonly count: number;
      readonly torn: boolean;
    };

function arm(tab: Tab, fault: Fault | null): void {
  tab.failAt = null;
  tab.failLookAt = null;
  tab.tornOf = null;
  if (fault === null) return;
  if (fault.kind === "dies") tab.dieAt = tab.steps.length + fault.at;
  else if (fault.kind === "write") tab.failAt = tab.steps.length + fault.at;
  else {
    tab.failLookAt = tab.looks.length + fault.at;
    tab.failLooks = fault.count;
    if (fault.torn) tab.tornOf = /(record|job)$/;
  }
}

const stretch = fc.integer({ min: 1, max: 2 });
const attempt = fc.integer({ min: 1, max: 3 });
const step = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({
      do: fc.constant("keep" as const),
      stretch,
      attempt,
    }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      do: fc.constant("decide" as const),
      stretch,
      attempt,
      decision: fc.constantFrom("keep" as const, "discard" as const, null),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      do: fc.constant("plan" as const),
      cut: fc.constantFrom(1 as const, 2 as const),
    }),
  },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("reopen" as const) }) },
  { weight: 2, arbitrary: fc.record({ do: fc.constant("ask" as const) }) },
);
type Action = typeof step extends fc.Arbitrary<infer A> ? A : never;
const at = fc.nat({ max: 13 });
const fault: fc.Arbitrary<Fault> = fc.oneof(
  fc.record({ kind: fc.constant("dies" as const), at }),
  fc.record({ kind: fc.constant("write" as const), at }),
  // A step takes few looks but for a reopen, which takes about eleven.
  fc.record({
    kind: fc.constant("read" as const),
    at: fc.oneof(
      { weight: 3, arbitrary: fc.nat({ max: 3 }) },
      { weight: 1, arbitrary: at },
    ),
    count: fc.integer({ min: 1, max: 3 }),
    torn: fc.boolean(),
  }),
);
const steps = fc.array(fc.tuple(step, fc.option(fault, { freq: 2 })), {
  maxLength: 14,
});

/** One browser through a script of steps, beside what must be true of it. */
function session() {
  const bed = keptBed();
  /** What is kept, by stretch key. */
  const kept = new Map<string, Known | null>();
  /** The cuts of the walk whose registration was reported. */
  const planned = new Set<number>();
  let tab = bed.tab();
  let job: KeptJob;
  let serial = 0;

  const open = async (): Promise<void> => {
    let opened = await keptStretches(tab.nav).open(RECORDING);
    if (opened.kind === "unreadable") {
      // Said only while a read fails; asked again, the job opens.
      expect(tab.failLookAt).not.toBeNull();
      arm(tab, null);
      opened = await keptStretches(tab.nav).open(RECORDING);
    }
    if (opened.kind !== "open") throw new Error(opened.kind);
    ({ job } = opened);
    // The clean-up is over once a later call answers.
    await job.finished([]);
  };

  /** The list without the bytes, which a failed read makes too low. */
  const listed = async (
    from: Tab,
  ): Promise<readonly Partial<KeptEntry>[] | null> => {
    const list = await keptStretches(from.nav).list();
    return list.kind === "unavailable"
      ? null
      : list.entries.map((e) => ({ ...e, bytes: 0, jobBytes: 0 }));
  };

  /** Asks for all there is, while a read may fail: what is kept, or that it
   *  could not be read. */
  const ask = async (): Promise<void> => {
    const truth = await listed(bed.tab());
    for (const key of [sk(1), sk(2)]) {
      for (const found of await foundIn(job, key)) {
        expect([kept.get(key) ?? null, "unreadable"]).toContainEqual(found);
      }
    }
    const seen = await listed(tab);
    if (seen === null || seen.some((e) => e.unreadable === true)) return;
    expect(seen).toEqual(truth);
  };

  const plan = async (cut: 1 | 2, faulty: boolean): Promise<void> => {
    const said = await job.registerPlan(CUTS[cut]);
    expect(faulty ? ["kept", "storage-failed"] : ["kept"]).toContain(said);
    if (said === "kept") planned.add(cut);
  };

  const reopen = async (dies: boolean): Promise<void> => {
    await job.close();
    // A tab that dies on the way may not come to open it.
    await open().catch((err: unknown) => {
      if (!dies) throw err;
    });
  };

  return {
    open,
    take: async (action: Action, wrong: Fault | null): Promise<void> => {
      serial += 1;
      const dies = wrong?.kind === "dies";
      let may: readonly (Known | null)[] | null = null;
      arm(tab, wrong);
      if ("stretch" in action) {
        const was = kept.get(sk(action.stretch)) ?? null;
        may = await act(job, action, was, serial, wrong !== null);
      } else if (action.do === "plan") await plan(action.cut, wrong !== null);
      else if (action.do === "reopen") await reopen(dies);
      else if (!dies) await ask();
      if (dies) {
        tab.die();
        tab = bed.tab();
        await open();
      }
      arm(tab, null);
      if (may === null || !("stretch" in action)) return;
      const key = sk(action.stretch);
      const found = await foundIn(job, key);
      expect(found).toHaveLength(1);
      expect(may).toContainEqual(found[0]);
      kept.set(key, found[0] as Known | null);
    },
    /** At the end the stretches are as they were last seen. Returns the
     *  plans that were reported kept and are gone. */
    lostPlans: async (): Promise<number[]> => {
      for (const key of [sk(1), sk(2)]) {
        expect(await foundIn(job, key)).toEqual([kept.get(key) ?? null]);
      }
      const plans = (await listed(bed.tab()))?.map((e) => e.planned);
      return [...planned].filter((cut) => plans?.includes(cut) !== true);
    },
  };
}

// The store logs every failure it swallows, here thousands of them.
beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("kept stretches", () => {
  it("a finished stretch is always the newest kept attempt, whole, and never gone", async () => {
    await fc.assert(
      fc.asyncProperty(steps, async (script) => {
        const browser = session();
        await browser.open();
        for (const [action, wrong] of script) await browser.take(action, wrong);
        expect(await browser.lostPlans()).toEqual([]);
      }),
      { numRuns: 150 },
    );
  }, 30_000);
});
