/**
 * Properties of the neighbour ring's background fetches over any order of
 * moves, answers, refusals, pauses and the user's own updates.
 *
 * Why these tests matter: the retry's bookkeeping spans four parties (the
 * ring, the queue, the timers, the running update), and the order in which
 * they speak is the server's and the user's. The example tests pin the orders
 * somebody thought of. What has to hold in all of them is what the donated
 * servers and the waiting orbit rely on.
 *
 * @see ring-prefetch.ts.md
 */

import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  FAR,
  HERE,
  ringPrefetchHarness,
  type RingPrefetchHarness,
} from "./ring-prefetch-fixture.js";
import { RING_RETRY_PAUSES_MS } from "./ring-prefetch.js";

const LONGEST_PAUSE_MS = Math.max(...RING_RETRY_PAUSES_MS);

type Step =
  | { readonly kind: "follow"; readonly far: boolean }
  | { readonly kind: "answer"; readonly ok: boolean }
  | { readonly kind: "updating"; readonly value: boolean }
  | { readonly kind: "pass"; readonly ms: number };

const step: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("follow" as const),
      far: fc.boolean(),
    }),
  },
  {
    weight: 6,
    arbitrary: fc.record({
      kind: fc.constant("answer" as const),
      ok: fc.boolean(),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant("updating" as const),
      value: fc.boolean(),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant("pass" as const),
      ms: fc.constantFrom(0, ...RING_RETRY_PAUSES_MS),
    }),
  },
);

/** A server that refuses a whole round, and then the longest pause. */
const REFUSED_ROUND: readonly Step[] = [
  ...Array.from({ length: 6 }, (): Step => ({ kind: "answer", ok: false })),
  { kind: "pass", ms: LONGEST_PAUSE_MS },
];

/** Away and back before the request in flight has noticed. */
const THERE_AND_BACK: readonly Step[] = [
  { kind: "follow", far: true },
  { kind: "follow", far: false },
];

/**
 * Single steps, mixed with the two runs of steps that chance alone almost
 * never makes: a cell refused until its tries are used up, and a cell
 * dropped and wanted again while it is still in flight.
 */
const steps: fc.Arbitrary<Step[]> = fc
  .array(
    fc.oneof(
      { weight: 6, arbitrary: step.map((one): readonly Step[] => [one]) },
      { weight: 3, arbitrary: fc.constant(REFUSED_ROUND) },
      { weight: 1, arbitrary: fc.constant(THERE_AND_BACK) },
    ),
    { minLength: 1, maxLength: 40 },
  )
  .map((runs) => runs.flat());

/** Takes one step as the worker would; an answer needs an open request. */
async function take(h: RingPrefetchHarness, next: Step): Promise<void> {
  if (next.kind === "follow") h.follow(next.far ? FAR : HERE);
  else if (next.kind === "pass") await h.pass(next.ms);
  else if (next.kind === "updating") {
    h.setUpdating(next.value);
    if (!next.value) h.prefetch.updatesDone();
  } else if (h.open() > 0) await h.answer(next.ok);
}

/**
 * Plays any sequence that starts at HERE. `watch` is called anew for each
 * run; what it returns looks after every step and says whether the promise is
 * broken.
 */
async function neverBroken(
  watch: (
    h: RingPrefetchHarness,
  ) => (next: Step, requestedBefore: number) => boolean,
  index: { readonly centreIndexed: boolean } = { centreIndexed: true },
): Promise<void> {
  await fc.assert(
    fc.asyncProperty(steps, async (sequence) => {
      const h = ringPrefetchHarness(index);
      h.follow(HERE);
      const broken = watch(h);
      for (const next of sequence) {
        const before = h.requested.length;
        await take(h, next);
        expect(broken(next, before)).toBe(false);
      }
    }),
  );
}

describe("the neighbour ring's background fetches, in any order of events", () => {
  it("has at most one request open", async () => {
    // Why this test matters: a public server allows a client about two
    // requests at once, and the user's own needs one.
    await neverBroken((h) => () => h.open() > 1);
    expect.hasAssertions();
  });

  it("starts nothing when a pause ends while the user's update runs", async () => {
    // Why this test matters: the update's own cells need the slot. A cell
    // that was already queued may still follow the one in flight; that is
    // the queue's rule and not a retry's doing, so only the clock is asked.
    await neverBroken((h) => {
      let updating = false;
      return (next, before) => {
        if (next.kind === "updating") updating = next.value;
        return next.kind === "pass" && updating && h.requested.length > before;
      };
    });
    expect.hasAssertions();
  });

  it("asks for a cell at most four times before the ring centres elsewhere", async () => {
    // Why this test matters: a cell is tens of megabytes from a donated
    // server; the cap is the promise that the asking ends.
    await neverBroken((h) => {
      let visit = h.ring.visit;
      let since = 0;
      return (_next, before) => {
        if (h.ring.visit !== visit) {
          visit = h.ring.visit;
          since = before;
        }
        const asked = h.requested.slice(since);
        return asked.some(
          (tile) =>
            asked.filter((other) => other === tile).length >
            1 + RING_RETRY_PAUSES_MS.length,
        );
      };
    });
    expect.hasAssertions();
  });

  it("never asks for the user's own cell on a neighbour's account", async () => {
    // Why this test matters: while the server refuses that cell too, every
    // further try of every neighbour would ask for it once more.
    await neverBroken(
      (h) => (next, before) =>
        next.kind !== "follow" &&
        next.kind !== "answer" &&
        h.requested.slice(before).some((tile) => !h.ring.wants(tile)),
      { centreIndexed: false },
    );
    expect.hasAssertions();
  });

  it("stays settled until the ring is followed anew", async () => {
    // Why this test matters: the pane's `data-ring` and a waiting orbit rest
    // on `settled`; a retry that took it back would stop a running orbit.
    await neverBroken((h) => {
      let settled = false;
      return (next) => {
        const before = settled;
        settled = h.ring.status().settled;
        return before && !settled && next.kind !== "follow";
      };
    });
    expect.hasAssertions();
  });

  it("forgets no cell: every wanted one ends held once the server answers", async () => {
    // Why this test matters: a cell lost between a move, an abort and a
    // retry is empty ground and an orbit that never starts. Only a cell that
    // used up its tries may be missing, whether or not the index holds the
    // cell the user stands in.
    await fc.assert(
      fc.asyncProperty(steps, fc.boolean(), async (sequence, centreIndexed) => {
        const h = ringPrefetchHarness({ centreIndexed });
        h.follow(HERE);
        const refusals = new Map<string, number>();
        let visit = h.ring.visit;
        for (const next of sequence) {
          const open = h.open() > 0 ? h.inFlight() : undefined;
          const asked = open && h.ring.wants(open) ? open : undefined;
          await take(h, next);
          if (h.ring.visit !== visit) {
            visit = h.ring.visit;
            refusals.clear();
          } else if (next.kind === "answer" && !next.ok && asked) {
            refusals.set(asked, (refusals.get(asked) ?? 0) + 1);
          }
        }
        h.setUpdating(false);
        h.prefetch.updatesDone();
        for (let round = 0; h.open() > 0 || h.waiting() > 0; round++) {
          expect(round).toBeLessThan(100);
          if (h.open() > 0) await h.answer(true);
          else await h.pass(LONGEST_PAUSE_MS);
        }
        const status = h.ring.status();
        const usedUp = [...refusals.values()].filter(
          (count) => count > RING_RETRY_PAUSES_MS.length,
        ).length;
        expect(status.settled).toBe(true);
        expect(status.failed).toBeLessThanOrEqual(usedUp);
      }),
    );
  });
});
