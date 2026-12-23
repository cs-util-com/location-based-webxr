import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import * as THREE from "three";

import { createFirstDrawCompile } from "./first-draw-compile.js";
import type { CompileAheadRenderer } from "./world-compile-ahead.js";

/**
 * WHY THESE TESTS MATTER. A hold that never ends leaves the pane blank for
 * good. Cities, disposals and readiness reach the hold in any order while a
 * page loads, so its end is checked for random orders and not only for the
 * ones the unit tests pick.
 */
const TIMEOUT_MS = 500;

const step = fc.oneof(
  fc.constant({ do: "frame" } as const),
  fc.constant({ do: "city" } as const),
  fc.constant({ do: "drawn outside" } as const),
  fc.record({
    do: fc.constantFrom("ready", "dispose"),
    at: fc.nat(2),
  }),
  fc.record({ do: fc.constant("wait" as const), ms: fc.nat(400) }),
);

function setup(throws: readonly boolean[]) {
  const materials = [0, 1, 2].map(() => new THREE.Material());
  const ready = new Set<unknown>();
  const gone = new Set<unknown>();
  let compiles = 0;
  const released = vi.fn();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const renderer: CompileAheadRenderer = {
    render: () => undefined,
    getRenderTarget: () => null,
    debug: { checkShaderErrors: false, onShaderError: null },
    compile: () => {
      compiles += 1;
      if (throws[compiles - 1] === true) throw new Error("no context");
      return new Set(materials);
    },
    properties: {
      get: (m) =>
        gone.has(m) ? {} : { currentProgram: { isReady: () => ready.has(m) } },
    },
  };
  const first = createFirstDrawCompile({
    renderer,
    draw: () => renderer.render(scene, camera),
    released,
    timeoutMs: TIMEOUT_MS,
  });
  const run = (s: typeof step extends fc.Arbitrary<infer T> ? T : never) => {
    if (s.do === "frame") return first.holds();
    if (s.do === "city") first.arrived("city");
    else if (s.do === "drawn outside") first.drawnOutside();
    else if (s.do === "wait") vi.advanceTimersByTime(s.ms);
    else (s.do === "ready" ? ready : gone).add(materials[s.at]);
    return false;
  };
  return { first, released, run, compiles: () => compiles };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const steps = fc.array(step, { maxLength: 30 });
const throws = fc.array(fc.boolean(), { maxLength: 2 });

describe("createFirstDrawCompile, for any order of events", () => {
  it("ends every hold with one release, and compiles at most twice", () => {
    fc.assert(
      fc.property(steps, throws, (list, thrown) => {
        const { first, released, run, compiles } = setup(thrown);
        let held = false;
        let holds = 0;
        const frame = (holding: boolean) => {
          // A hold is counted when a frame finds it new.
          if (holding && !held) holds += 1;
          held = holding;
        };
        released.mockImplementation(() => (held = false));
        for (const s of list) {
          const holding = run(s);
          if (s.do === "frame") frame(holding);
        }
        // The page asks once more after each release; two holds at most.
        for (let i = 0; i < 3; i++) {
          vi.advanceTimersByTime(TIMEOUT_MS + 20);
          frame(first.holds());
        }
        expect(held).toBe(false);
        expect(released).toHaveBeenCalledTimes(holds);
        expect(compiles()).toBeLessThanOrEqual(2);
      }),
    );
  });

  it("holds no frame after a draw outside a frame, until a new city", () => {
    fc.assert(
      fc.property(steps, throws, (list, thrown) => {
        const { run } = setup(thrown);
        let free = false;
        for (const s of list) {
          const holding = run(s);
          if (s.do === "drawn outside") free = true;
          else if (s.do === "city") free = false;
          expect(free && holding).toBe(false);
        }
      }),
    );
  });

  it("releases, holds and compiles nothing after dispose", () => {
    fc.assert(
      fc.property(steps, steps, throws, (before, after, thrown) => {
        const { first, released, run, compiles } = setup(thrown);
        before.forEach(run);
        first.dispose();
        released.mockClear();
        const compiled = compiles();
        expect(after.map(run)).not.toContain(true);
        vi.advanceTimersByTime(TIMEOUT_MS * 4);
        expect(released).not.toHaveBeenCalled();
        expect(compiles()).toBe(compiled);
      }),
    );
  });
});
