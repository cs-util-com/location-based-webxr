// @vitest-environment jsdom
/**
 * Why these tests matter: this figure stands where somebody's own picture is
 * lost. Its head has to be where the lost one had it, or it bends in its
 * face, and its name is all that says whom it plays.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { paintOutline } from "./outline-sheet";

/** Letters are half as wide as they are high. */
let px = 0;
let texts: { text: string; px: number; y: number }[];
let ovals: { y: number; rx: number; ry: number }[];

beforeEach(() => {
  texts = [];
  ovals = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(
    new Proxy(
      {
        measureText: (text: string) => ({ width: (text.length * px) / 2 }),
        fillText: (text: string, _x: number, y: number) =>
          texts.push({ text, px, y }),
        ellipse: (_x: number, y: number, rx: number, ry: number) =>
          ovals.push({ y, rx, ry }),
      },
      {
        get: (own, name): unknown =>
          Reflect.get(own, name) ?? (() => undefined),
        set: (_, name, value) => {
          if (name === "font") px = Number(/(\d+)px/.exec(String(value))![1]);
          return true;
        },
      },
    ) as never,
  );
});
afterEach(() => vi.restoreAllMocks());

describe("the outline of somebody whose picture is lost", () => {
  it.each([
    [0.03, 0.33],
    [0.2, 0.3],
    [0, 0.9],
    [0.5, 0.52],
  ])("has its head between crown %d and neck %d", (crownTop, neck) => {
    const { pictures, layout } = paintOutline("Mia", { crownTop, neck });
    expect(layout).toEqual({ crownTop, neck });
    expect(Object.keys(pictures)).toEqual(["idle"]);
    const { width, height } = pictures.idle;
    const head = ovals[0]!;
    expect(head.y - head.ry).toBeGreaterThanOrEqual(crownTop * height);
    expect(head.y + head.ry).toBeLessThanOrEqual(neck * height + 10);
    expect(head.rx * 2).toBeLessThan(width);
    expect(head.rx).toBeGreaterThan(0);
  });

  it("has its neck in its middle, whatever the lost one had", () => {
    const layout = { crownTop: 0.1, neck: 0.3, neckX: 0.1 };
    expect(paintOutline("Mia", layout).layout.neckX).toBeUndefined();
  });

  it("carries the name, in letters that fit", () => {
    paintOutline("Mia");
    expect(texts.map(({ text }) => text)).toEqual(["Mia"]);
    const largest = texts[0]!.px;
    texts = [];
    paintOutline("The old captain of the ferry");
    expect(texts.length).toBeGreaterThan(1);
    expect(texts.length).toBeLessThanOrEqual(3);
    expect(texts[0]!.px).toBeLessThanOrEqual(largest);
    expect(texts.map(({ text }) => text).join(" ")).toBe(
      "The old captain of the ferry",
    );
    for (const { text, px: size } of texts) {
      expect((text.length * size) / 2).toBeLessThan(220);
    }
  });

  // Why this test matters: a name comes from a file of anybody. A loop that
  // looks for a size that fits never ends for a word that fits in none.
  it("ends for a name without a word and for one that never fits", () => {
    paintOutline("");
    expect(texts.map(({ text }) => text).join("")).toBe("");
    paintOutline("W".repeat(400));
    expect(texts.map(({ text }) => text).join("")).toContain("W");
  });
});
