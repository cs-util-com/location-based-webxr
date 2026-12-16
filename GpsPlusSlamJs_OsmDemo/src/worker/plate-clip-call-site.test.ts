import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Why this file exists: `GpsPlusSlamJs_Osm/src/mesh/plates-clip.test.ts`
 * proves that `clipTo` does something when passed (it removes about 55 % of
 * the mesh vertices and most of the build time). It does not prove that
 * production passes it, and every assertion there makes its own box: delete
 * `clipTo` from the demo and that gate stays green while the build returns to
 * about 2 s.
 *
 * A SOURCE-TEXT CHECK, beside the behaviour test in `city-part.test.ts`: that
 * one sees a box computed wrongly, this one a second call added without it,
 * which costs time and changes nothing visible.
 */

const WORKER_SRC = new URL("./city-part.ts", import.meta.url);

/**
 * Every `buildAreaPlates(...)` call in `source`, its argument list bounded by
 * walking to the matching close-paren rather than by a guessed character
 * budget or a trailing `);`. A function of its own, so the walker itself is
 * tested against synthetic sources.
 */
function enumerateBuildAreaPlatesCalls(
  source: string,
): { args: string; at: number }[] {
  const calls = [];
  for (const match of source.matchAll(/buildAreaPlates\s*\(/g)) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (; end < source.length; end += 1) {
      const char = source[end];
      if (char === "(") depth += 1;
      else if (char === ")") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    calls.push({
      args: source.slice(match.index + match[0].length, end),
      at: source.slice(0, match.index).split("\n").length,
    });
  }
  return calls;
}

describe("the call enumerator", () => {
  it("sees the shapes the first version silently skipped", () => {
    // The `);`-anchored version missed a call used as a sub-expression and a
    // call whose arguments ran long — and `calls.length > 0` let the existing
    // clipped call keep the guard green while an unclipped one in either shape
    // went unseen. These fixtures fail against that version.
    const synthetic = [
      `const plates = buildAreaPlates(all, options).filter(keep);`,
      `return buildAreaPlates(all, { clipTo: box(a, b), ${"x: 1, ".repeat(80)}});`,
      `buildAreaPlates(nest(fn(1), fn(2)), options);`,
    ].join("\n");

    const calls = enumerateBuildAreaPlatesCalls(synthetic);
    expect(calls).toHaveLength(3);
    expect(calls[0]?.args).toBe("all, options");
    expect(calls[1]?.args).toContain("clipTo: box(a, b)");
    expect(calls[2]?.args).toBe("nest(fn(1), fn(2)), options");
    expect(calls.map((c) => c.at)).toEqual([1, 2, 3]);
  });
});

describe("the production area-plate call site", () => {
  const source = readFileSync(WORKER_SRC, "utf8");

  it("finds the call at all, so the check cannot pass by looking at nothing", () => {
    // VACUITY GUARD, and the one that matters most for a source-text test: if
    // the call is renamed, moved to another module, or this path goes stale,
    // every assertion below would pass against an empty search. Failing here
    // means "re-point this test", not "the clip is gone".
    expect(source).toMatch(/buildAreaPlates\s*\(/);
  });

  it("passes clipTo on EVERY buildAreaPlates call", () => {
    // The measured cost of not doing so: ~2 160 ms against ~135 ms, with the
    // same plate count returned either way — so nothing downstream looks wrong
    // and no other assertion in the repo fires.
    // ENUMERATED BY COUNTING PARENTHESES, not by matching a closing `);`,
    // which would skip `buildAreaPlates(all, options).filter(...)` and any
    // call whose arguments run long, and the clipped call would keep the
    // guard green.
    const calls = enumerateBuildAreaPlatesCalls(source);
    expect(calls.length).toBeGreaterThan(0);

    for (const call of calls) {
      expect(
        call.args,
        `city-part.ts:${call.at} calls buildAreaPlates without clipTo, which costs ~2 s per full mesh build and changes nothing visible`,
      ).toMatch(/clipTo\s*:/);
    }
  });
});
