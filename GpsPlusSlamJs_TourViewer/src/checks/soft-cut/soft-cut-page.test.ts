// @vitest-environment jsdom
/**
 * Why these tests matter: somebody decides by this page whether a cut can be
 * seen. It must play what its switches say, and give a cut away only when it
 * is asked to.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type * as Three from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlacedFigure } from "../../theater/figure-place";
import { startSoftCutPage } from "./soft-cut-page";

const stage = vi.hoisted(() => ({
  frame: null as ((ms: number) => void) | null,
  seen: [] as unknown[],
}));

vi.mock("three", async (original) => ({
  ...(await original<typeof Three>()),
  WebGLRenderer: class {
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    render = vi.fn();
    setAnimationLoop(frame: (ms: number) => void) {
      stage.frame = frame;
    }
  },
}));
vi.mock("../../theater/characters", () => ({
  characterOf: () => ({
    size: { sizeM: 1.7, headM: 1.36 },
    paint: () => ({}),
  }),
}));
vi.mock("../../theater/theater-figure", async () => {
  const { Group } = await import("three");
  return {
    createTheaterFigure: () => ({
      object: new Group(),
      jump: vi.fn(),
      update: (placed: unknown) => void stage.seen.push(placed),
    }),
  };
});

const HTML = readFileSync(
  resolve(import.meta.dirname, "../../../soft-cut.html"),
  "utf8",
);
let nowMs = 0;

/** Lets the page run for `s` seconds and gives what was seen. */
function run(s: number): PlacedFigure[] {
  stage.seen = [];
  for (let i = 0; i < s * 60; i++) stage.frame!((nowMs += 1000 / 60));
  return stage.seen as PlacedFigure[];
}
/** The largest step of the feet between two pictures. */
const largestStep = (seen: readonly PlacedFigure[]): number =>
  Math.max(
    ...seen.slice(1).map(({ feet }, i) => {
      const last = seen[i]!.feet;
      return Math.hypot(feet[0] - last[0], feet[2] - last[2]);
    }),
  );
const pick = (value: string): void =>
  document.querySelector<HTMLInputElement>(`[value=${value}]`)!.click();
const button = (): HTMLElement => document.querySelector("#stage")!;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
    },
  );
  // jsdom has none; the camera holds the finger with it.
  HTMLElement.prototype.setPointerCapture = vi.fn();
  document.documentElement.innerHTML = HTML;
  startSoftCutPage(document);
});

describe("the page with the cuts", () => {
  it("jumps at a hard cut, and neither at a soft one nor in one take", () => {
    pick("hard");
    expect(largestStep(run(12.5))).toBeGreaterThan(0.2);
    for (const way of ["soft", "none"]) {
      pick(way);
      expect(largestStep(run(12.5))).toBeLessThan(0.02);
    }
  });

  it("lights its mark three times, and shows it only when asked to", () => {
    const mark = document.querySelector<HTMLElement>("#mark")!;
    expect(mark.hidden).toBe(true);
    document.querySelector<HTMLInputElement>("[name=cuts]")!.click();
    expect(mark.hidden).toBe(false);
    let [times, wasLit] = [0, false];
    for (let s = 0; s < 13; s += 0.1) {
      run(0.1);
      const isLit = mark.classList.contains("lit");
      if (isLit && !wasLit) times += 1;
      wasLit = isLit;
    }
    expect(times).toBe(3);
  });

  it("plays again after a tap, and not after a drag", () => {
    const start = run(1 / 60)[0];
    const end = run(13).at(-1);
    const touch = (type: string, clientX: number) =>
      button().dispatchEvent(
        Object.assign(new MouseEvent(type, { clientX, detail: 1 }), {
          isPrimary: true,
        }),
      );
    touch("pointerdown", 10);
    touch("pointermove", 60);
    touch("click", 60);
    expect(run(1 / 60)[0]).toEqual(end);
    touch("pointerdown", 10);
    touch("click", 12);
    expect(run(1 / 60)[0]!.feet[0]).toBeCloseTo(start!.feet[0], 2);
    expect(run(1 / 60)[0]).not.toEqual(end);
  });

  it("offers no difference of the poses where nothing is cut", () => {
    const amounts = document.querySelector<HTMLFieldSetElement>("#amounts")!;
    pick("none");
    expect(amounts.disabled).toBe(true);
    pick("soft");
    expect(amounts.disabled).toBe(false);
  });
});
