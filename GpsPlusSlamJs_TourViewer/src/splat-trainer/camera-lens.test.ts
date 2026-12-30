import { describe, expect, it } from "vitest";

import {
  bentPosition,
  freeFrames,
  freePhoto,
  whyLensUnusable,
  type LensBend,
  type Pinhole,
} from "./camera-lens.js";

/**
 * Why these tests matter: corrected camera positions only fit photos freed
 * from the bend they were solved with. A lens step off by half a pixel, or one
 * that leaves black borders, makes the splat softer than one on the
 * recorded positions, without any error to see.
 */

const W = 120;
const H = 90;
const K: Pinhole = { fx: 100, fy: 101, cx: 61.3, cy: 44.2 };
/** Some pixels at the corners, as in a phone's photos. */
const BEND: LensBend = { k: 0.16, k2: -0.05 };

/** A straight pixel position for a place in the bent photo, by Newton. */
function straightOf(u: number, v: number): [number, number] {
  let [x, y] = [u, v];
  for (let i = 0; i < 50; i++) {
    const [a, b] = bentPosition(K, BEND, x, y);
    x += u - a;
    y += v - b;
  }
  return [x, y];
}

/** A photo whose pixel shows `at` its centre, the same in all channels. */
function picture(at: (u: number, v: number) => number): Float32Array {
  const data = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      data.fill(at(x + 0.5, y + 0.5), (y * W + x) * 3, (y * W + x) * 3 + 3);
  return data;
}

const red = (data: Float32Array, x: number, y: number): number =>
  data[(y * W + x) * 3] ?? NaN;

/** Where the brightness of row `y` lies, in pixels. */
function middleOfRow(data: Float32Array, y: number): number {
  let sum = 0;
  let at = 0;
  for (let x = 0; x < W; x++) {
    const v = Math.max(0, red(data, x, y));
    sum += v;
    at += v * (x + 0.5);
  }
  return at / sum;
}

describe("freePhoto", () => {
  // Why: the bend shows in straight edges first, and it is what the solved
  // positions no longer contain.
  it("makes a bent line straight", () => {
    const LINE = 104;
    const bent = picture((u, v) =>
      Math.exp(-((straightOf(u, v)[0] - LINE) ** 2) / 8),
    );
    const freed = freePhoto(bent, W, H, K, BEND);
    const rows = [8, 25, 45, 65, 82];
    const before = rows.map((y) => middleOfRow(bent, y));
    expect(Math.max(...before) - Math.min(...before)).toBeGreaterThan(0.5);
    for (const y of rows)
      expect(Math.abs(middleOfRow(freed, y) - LINE)).toBeLessThan(0.05);
  });

  // Why: half a pixel is what a mixed-up pixel centre costs, and it is as
  // large as what the corrected positions gain.
  it.each([
    [20.4, 15.8],
    [61.3, 44.2],
    [100.7, 70.1],
    [30.2, 74.9],
  ])("puts a spot back to its place, %d %d", (sx, sy) => {
    const bent = picture((u, v) => {
      const [x, y] = straightOf(u, v);
      return Math.exp(-((x - sx) ** 2 + (y - sy) ** 2) / 8);
    });
    const freed = freePhoto(bent, W, H, K, BEND);
    let [sum, mx, my] = [0, 0, 0];
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const v = Math.max(0, red(freed, x, y));
        sum += v;
        mx += v * (x + 0.5);
        my += v * (y + 0.5);
      }
    expect(Math.hypot(mx / sum - sx, my / sum - sy)).toBeLessThan(0.05);
  });

  // Why: without a bend the photo must not be softened by going through here.
  it("changes nothing without a bend", () => {
    const photo = picture((u, v) => ((u * 7 + v * 13) % 10) / 10);
    expect(freePhoto(photo, W, H, K, { k: 0, k2: 0 })).toEqual(photo);
  });

  // Why: a negative value is how the trainer leaves a pixel out. A border
  // filled with black would be trained as a black wall around the place.
  it("marks what the photo does not show, and never a pixel it does", () => {
    const white = picture((u) => (u < 60 ? 1 : 0));
    const outwards = freePhoto(white, W, H, K, { k: 0.2, k2: 0 });
    expect(outwards.slice(0, 3)).toEqual(new Float32Array([-1, -1, -1]));
    expect(outwards.filter((v) => v < 0 && v !== -1)).toHaveLength(0);
    expect(Math.max(...outwards)).toBeLessThanOrEqual(1);
    const inwards = freePhoto(white, W, H, K, { k: -0.05, k2: 0 });
    expect(inwards.every((v) => v >= 0)).toBe(true);
  });
});

describe("whyLensUnusable", () => {
  it("takes a phone's lens and refuses one that folds back or is no number", () => {
    expect(whyLensUnusable(K, BEND, W, H)).toBeNull();
    expect(whyLensUnusable(K, { k: 0, k2: 0 }, W, H)).toBeNull();
    // Two places of the view on one of the photo.
    expect(whyLensUnusable(K, { k: -0.9, k2: 0 }, W, H)).toMatch(/folds/);
    expect(whyLensUnusable(K, { k: NaN, k2: 0 }, W, H)).toMatch(/number/);
    expect(whyLensUnusable({ ...K, fx: 0 }, BEND, W, H)).toMatch(/number/);
  });
});

describe("freeFrames", () => {
  const camera = (image: string, scale = 1) => ({
    image,
    R_w2c_rowmajor: [],
    t_w2c: [],
    fx: K.fx * scale,
    fy: K.fy * scale,
    cx: K.cx * scale,
    cy: K.cy * scale,
    width: W * scale,
    height: H * scale,
  });
  const frame = (name: string, rgb: unknown = picture((u) => u / W)) => ({
    name,
    tw: W,
    th: H,
    rgb,
    gray: null,
  });

  // Why: the library trains on its own, often smaller copies; the lens is in
  // the pixels of the photos given, and must shrink with them.
  it("frees each of the library's copies with its own camera's lens, at its size", () => {
    const frames = [frame("a.jpg"), frame("b.jpg")];
    const before = (frames[0]?.rgb as Float32Array).slice();
    expect(
      freeFrames(frames, [camera("b.jpg"), camera("a.jpg", 2)], BEND),
    ).toBeNull();
    for (const f of frames)
      expect(f.rgb).toEqual(freePhoto(before, W, H, K, BEND));
  });

  // Why: the library holds on to the array it decoded into. A new array in its
  // place would keep every photo twice, hundreds of MB on a phone.
  it("writes into the library's own array", () => {
    const f = frame("a.jpg");
    const own = f.rgb;
    freeFrames([f], [camera("a.jpg")], BEND);
    expect(f.rgb).toBe(own);
    expect((own as Float32Array)[0]).toBe(
      freePhoto(
        picture((u) => u / W),
        W,
        H,
        K,
        BEND,
      )[0],
    );
  });

  // Why: the library scales a camera by the photo's width alone, but rounds
  // the height on its own. Half a pixel at the lower edge is as much as the
  // corrected positions gain.
  it("lays the photo out as the library's camera sees it", () => {
    // Its height was rounded: 90 rows show what 93 rows of a pixel as wide
    // as tall would.
    const c = { ...camera("a.jpg"), height: 93 };
    const f = frame(
      "a.jpg",
      picture((_u, v) => v / H),
    );
    freeFrames([f], [c], { k: 0, k2: 0 });
    // Row y of the camera shows the photo's row y * 90 / 93.
    expect(red(f.rgb as Float32Array, 60, 80)).toBeCloseTo(80.5 / 93, 4);
  });

  // Why: a library that keeps its photos otherwise must be noticed before the
  // first one is changed, or the rest would be trained bent.
  it.each([
    ["no list", undefined],
    ["an empty list", []],
    ["no colours", [frame("a.jpg"), frame("b.jpg", null)]],
    ["bytes for colours", [frame("a.jpg", new Uint8Array(W * H * 3))]],
    ["four channels", [frame("a.jpg", new Float32Array(W * H * 4))]],
    ["no size", [{ ...frame("a.jpg"), tw: undefined }]],
    ["a photo without a camera", [frame("a.jpg"), frame("c.jpg")]],
  ])("changes nothing and says why for %s", (_what, frames) => {
    const before = frames?.map((f) => f.rgb);
    expect(
      freeFrames(frames, [camera("a.jpg"), camera("b.jpg")], BEND),
    ).toMatch(/photo/);
    expect(frames?.map((f) => f.rgb)).toEqual(before);
  });
});
