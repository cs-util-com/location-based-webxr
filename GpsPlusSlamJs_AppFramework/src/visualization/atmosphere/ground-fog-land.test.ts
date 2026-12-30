import { describe, expect, it } from 'vitest';

import {
  createFogLand,
  FOG_LAND_HALF_M,
  type LandHeight,
  valleyFloor,
} from './ground-fog-land.js';
import { FOG_LAND_CELLS } from './ground-fog-maps.js';

const HERE = { x: 0, z: 0 };
const CELL_M = (2 * FOG_LAND_HALF_M) / FOG_LAND_CELLS;

/** A land map that keeps what it wrote, and frames 16 ms apart. */
function landMap() {
  const written: { land: Float32Array; x: number; z: number }[] = [];
  const land = createFogLand((map, { x, z }) => {
    written.push({ land: map.slice(), x, z });
  });
  let atMs = 1000;
  return {
    land,
    written,
    now: () => atMs,
    frames(count: number, height: LandHeight, centre = HERE) {
      for (let i = 0; i < count; i++) {
        atMs += 16;
        land.follow(centre, height, atMs);
      }
    },
    /** The last written height at a place in the frame. */
    heightAt(x: number, z: number) {
      const last = written.at(-1)!;
      const cell = (v: number, c: number) =>
        Math.floor((v - c + FOG_LAND_HALF_M) / CELL_M);
      return last.land[
        (cell(z, last.z) * FOG_LAND_CELLS + cell(x, last.x)) * 3
      ]!;
    },
  };
}
/** Rolling hills with a ridge and a step, so that no two cells are alike. */
const hills: LandHeight = (x, z) =>
  300 * Math.sin(x / 900) * Math.cos(z / 1300) +
  z / 50 +
  (x > 4000 ? 700 : 0) +
  1500 * Math.exp(-(((x + z) / 3000) ** 2));

/** Every cell's window of `reach` cells each way, clamped at the rim. */
function windows(
  from: Float32Array,
  reach: number,
  pick: (seen: number[]) => number
): Float32Array {
  const n = FOG_LAND_CELLS;
  const clamped = (i: number) => Math.min(n - 1, Math.max(0, i));
  const steps = Array.from({ length: 2 * reach + 1 }, (_, k) => k - reach);
  const rows = from.map((_, i) =>
    pick(steps.map((k) => from[i - (i % n) + clamped((i % n) + k)]!))
  );
  return rows.map((_, i) =>
    pick(steps.map((k) => rows[clamped(Math.floor(i / n) + k) * n + (i % n)]!))
  );
}
const lowest = (seen: number[]) => Math.min(...seen);
const average = (seen: number[]) =>
  seen.reduce((sum, h) => sum + h, 0) / seen.length;

/** So many frames ask for heights, and the next work the map out. */
const READING = 24;
/** Enough frames to read a whole map and to work it out. */
const WHOLE = READING + 3;

describe('valleyFloor', () => {
  // WHY THIS TEST MATTERS. The fog lies on the valley's floor. A floor that
  // followed the slope up would carry it over the ridge like a sheet.
  it('is the valley over the foot of a slope and stays under a ridge', () => {
    const n = 40;
    const heights = Float32Array.from({ length: n * n }, (_, i) =>
      i % n < 20 ? 0 : ((i % n) - 20) * 30
    );
    const floor = valleyFloor(heights, n, 4);
    expect(floor[20 * n + 5]).toBeCloseTo(0);
    expect(floor[20 * n + 22]).toBeLessThan(30);
    expect(floor[20 * n + 32]).toBeLessThan(heights[20 * n + 32]! - 90);
  });
});

describe('createFogLand', () => {
  // WHY THIS TEST MATTERS. The floors and means are worked out by running sums
  // and plain loops, because a call per value stopped the page for a moment.
  // They must stay what they are by definition, at the rim as well, or the fog
  // lies elsewhere on every hill.
  it('has the floor and the mean that the plain definition gives', () => {
    const map = landMap();
    map.frames(WHOLE, hills);
    const { land } = map.written[0]!;
    const channel = (c: number) =>
      Float32Array.from(
        { length: land.length / 3 },
        (_, i) => land[i * 3 + c]!
      );
    const heights = channel(0);
    const furthest = (a: Float32Array, b: Float32Array) =>
      a.reduce((most, h, i) => Math.max(most, Math.abs(h - b[i]!)), 0);
    const floor = windows(windows(heights, 4, lowest), 4, average);
    expect(furthest(channel(1), floor)).toBeLessThan(0.001);
    expect(furthest(channel(2), windows(heights, 10, average))).toBeLessThan(
      0.001
    );
  });

  // WHY THIS TEST MATTERS. Before the heights are read the shader has nothing
  // but a made-up land, and fog over it stood as a pale wall in front of the
  // hills. Nothing may show until then, and then it comes in without a step.
  it('shows nothing until heights are known, then comes in slowly', () => {
    const map = landMap();
    map.frames(3 * WHOLE, () => undefined);
    expect(map.written).toHaveLength(0);
    expect(map.land.share(map.now())).toBe(0);

    map.land.changed();
    map.frames(WHOLE, () => 40);
    expect(map.written).toHaveLength(1);
    expect(map.heightAt(0, 0)).toBe(40);
    let before = map.land.share(map.now());
    expect(before).toBe(0);
    for (let i = 0; i < 100; i++) {
      map.frames(1, () => 40);
      const share = map.land.share(map.now());
      expect(share - before).toBeGreaterThanOrEqual(0);
      expect(share - before).toBeLessThan(0.03);
      before = share;
    }
    expect(before).toBe(1);
  });

  // WHY: the land gets finer while it loads. A bank that jumped with every
  // tile would flicker over the whole country.
  it('brings other heights in without a step', () => {
    const map = landMap();
    map.frames(WHOLE, () => 0);
    map.land.changed();
    map.frames(WHOLE, () => 100);
    let before = map.heightAt(0, 0);
    expect(before).toBeLessThan(20);
    for (let i = 0; i < 120; i++) {
      map.frames(1, () => 100);
      const height = map.heightAt(0, 0);
      expect(height - before).toBeLessThan(20);
      expect(height).toBeGreaterThanOrEqual(before);
      before = height;
    }
    expect(before).toBeCloseTo(100);
    expect(map.land.share(map.now())).toBe(1);
  });

  // WHY: a walk moves the city's middle. The map follows far behind it and by
  // whole cells, or every hill would slide under its fog.
  it('keeps every place its height when the map moves on', () => {
    const map = landMap();
    const slope: LandHeight = (x) => x / 10;
    map.frames(WHOLE, slope);
    map.frames(WHOLE, slope, { x: 1000, z: 0 });
    expect(map.written).toHaveLength(1);
    const before = map.heightAt(3000, 500);
    map.frames(WHOLE, slope, { x: 5000, z: 0 });
    expect(map.written.at(-1)!.x).toBeGreaterThan(4500);
    expect(map.heightAt(3000, 500)).toBeCloseTo(before, 0);
  });

  // WHY: a few heights are missing at the rim of what is loaded. As 0, or as no
  // number, they would be a pit or a black pixel.
  it('fills a gap from its neighbours', () => {
    const map = landMap();
    map.frames(WHOLE, (x) => (x > 5000 ? undefined : 80));
    expect(map.heightAt(9000, 0)).toBe(80);
    expect(map.written[0]!.land.every(Number.isFinite)).toBe(true);
  });

  // WHY: at a new place the old heights are another country's.
  it('knows nothing after it forgot', () => {
    const map = landMap();
    map.frames(200, () => 10);
    expect(map.land.share(map.now())).toBe(1);
    map.land.forget();
    expect(map.land.share(map.now())).toBe(0);
    map.frames(WHOLE, () => 700);
    expect(map.heightAt(0, 0)).toBe(700);
  });

  // WHY: the heights are asked from the tiles on the page's thread. All of
  // them in one frame would be a hitch, and reading a land that stands still
  // again and again would cost every frame.
  it('reads a few rows a frame, and only what changed', () => {
    const map = landMap();
    let asked = 0;
    const height = () => {
      asked += 1;
      return 5;
    };
    map.frames(1, height);
    expect(asked).toBeLessThanOrEqual(8 * FOG_LAND_CELLS);
    map.frames(100, height);
    expect(asked).toBe(FOG_LAND_CELLS ** 2);
  });

  // WHY THIS TEST MATTERS. The floor, the mean and the drawn map are each some
  // milliseconds on a slow phone. In the frame of the last row, all together,
  // they are a stop that is seen.
  it('works the map out in the frames after the last row', () => {
    const map = landMap();
    map.frames(READING, hills);
    expect(map.written).toHaveLength(0);
    map.frames(WHOLE - READING - 1, hills);
    expect(map.written).toHaveLength(0);
    map.frames(1, hills);
    expect(map.written).toHaveLength(1);
  });

  // WHY: between two of those steps the city can move to another place. The
  // land of the place before must not be drawn there.
  it('drops a map that is half worked out when the place changes', () => {
    const map = landMap();
    map.frames(READING + 1, () => 10);
    map.land.forget();
    map.frames(WHOLE, () => 700);
    expect(map.written).toHaveLength(1);
    expect(map.heightAt(0, 0)).toBe(700);
  });

  // WHY THIS TEST MATTERS. Tiles arrive several a second for a minute. Read
  // again for each, the land was read without a pause, and the map drawn anew
  // all the time.
  it('waits for a short quiet before it reads again', () => {
    const map = landMap();
    let asked = 0;
    const height = () => {
      asked += 1;
      return 5;
    };
    map.frames(WHOLE, height);
    asked = 0;
    // A tile every 160 ms, for 1.6 s.
    for (let i = 0; i < 10; i++) {
      map.land.changed();
      map.frames(10, height);
    }
    expect(asked).toBe(0);
    map.frames(20 + WHOLE, height);
    expect(asked).toBe(FOG_LAND_CELLS ** 2);
  });

  // WHY: the first tiles come while the first map is read. That map is read
  // to its end, and the next waits like any other, or the pause is lost just
  // when most tiles arrive.
  it('waits for the quiet after a change during a reading too', () => {
    const map = landMap();
    let asked = 0;
    const height = () => {
      asked += 1;
      return 5;
    };
    map.frames(20, height);
    map.land.changed();
    map.frames(WHOLE - 20, height);
    map.land.changed();
    map.frames(10, height);
    expect(asked).toBe(FOG_LAND_CELLS ** 2);
    map.frames(10 + WHOLE, height);
    expect(asked).toBe(2 * FOG_LAND_CELLS ** 2);
  });

  // WHY: a view that keeps moving brings tiles without an end. Without a limit
  // to the wait its fog would lie on the first, coarse land for good.
  it('reads at last though tiles keep arriving', () => {
    const map = landMap();
    map.frames(WHOLE, () => 0);
    for (let i = 0; i < 40; i++) {
      map.land.changed();
      map.frames(10, () => 100);
    }
    expect(map.heightAt(0, 0)).toBeGreaterThan(50);
  });

  // WHY: most tiles bring the heights that are known. Nothing is worked out,
  // eased and sent to the graphics card for them.
  it('draws nothing anew for the same heights', () => {
    const map = landMap();
    map.frames(WHOLE, hills);
    map.land.changed();
    map.frames(20 + 2 * WHOLE, hills);
    expect(map.written).toHaveLength(1);
  });
});
