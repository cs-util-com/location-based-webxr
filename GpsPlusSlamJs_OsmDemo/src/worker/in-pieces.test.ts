import type { Steps } from "osm-h3";
import { describe, expect, it } from "vitest";

import { inPieces, PIECE_MS } from "./in-pieces.js";

/**
 * WHY THESE TESTS MATTER. A tap that lands during a build of several seconds
 * used to wait for its end, although nobody wanted that build any more. The
 * result is the same either way, so only these say that the build gives way.
 */
function harness(stepMs: number, steps: number) {
  let at = 0;
  const ran: number[] = [];
  function* build(): Steps<string> {
    for (let i = 0; i < steps; i += 1) {
      at += stepMs;
      ran.push(i);
      yield;
    }
    return "city";
  }
  return { ran, build, now: () => at };
}

describe("inPieces", () => {
  it("rests once a piece has lasted long enough, not at every step", async () => {
    const { build, now, ran } = harness(PIECE_MS / 4, 12);
    const restedAfter: number[] = [];
    const result = await inPieces(build(), {
      signal: new AbortController().signal,
      now,
      rest: () => {
        restedAfter.push(ran.length);
        return Promise.resolve();
      },
    });
    expect(result).toBe("city");
    expect(restedAfter).toEqual([4, 8, 12]);
  });

  it("runs no step after the tap that ended it", async () => {
    // WHY: the tap's own build uses the same builder. One more step of the old
    // one would write into it.
    const { build, now, ran } = harness(PIECE_MS, 10);
    const tap = new AbortController();
    const left = new Error("superseded");
    const building = inPieces(build(), {
      signal: tap.signal,
      now,
      rest: () => {
        if (ran.length === 3) tap.abort(left);
        return Promise.resolve();
      },
    });
    await expect(building).rejects.toBe(left);
    expect(ran).toHaveLength(3);
  });

  it("lets the build's own error out", async () => {
    // eslint-disable-next-line require-yield -- it fails before its first rest
    function* broken(): Steps<string> {
      throw new Error("no roof");
    }
    await expect(
      inPieces(broken(), {
        signal: new AbortController().signal,
        now: () => 0,
        rest: () => Promise.resolve(),
      }),
    ).rejects.toThrow("no roof");
  });
});
