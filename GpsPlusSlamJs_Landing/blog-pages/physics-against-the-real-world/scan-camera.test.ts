import { describe, expect, it } from "vitest";

import { roomGrid } from "./physics";
import { isWall, seeded, solidAt, type Vec3 } from "./room";
import { frameScan, knownShare, readAround, visibleCubes } from "./scan-camera";
import { RoomView } from "./stage";
import { finderSize, readingsBetween } from "./sweep";

// Why this test matters: on a phone a vertical swipe belongs to the page, so a
// room can be scanned with sideways strokes only. A few of them have to reach
// every piece of furniture, or balls would fall through something the reader
// has no way to scan.

/** The piece of furniture a cube belongs to; null for floor and walls. */
function furniture([x, y, z]: Vec3): string | null {
  const near = [0, -0.07, 0.07];
  for (const a of near) {
    for (const b of near) {
      for (const c of near) {
        const name = solidAt([x + a, y + b, z + c])?.name;
        if (name && name !== "floor" && !isWall(name)) {
          return name;
        }
      }
    }
  }
  return null;
}

/** Share of each piece's visible cubes that straight strokes at `heights` find. */
function sweepRoom(
  w: number,
  h: number,
  heights: readonly number[],
): Map<string, number> {
  const view = new RoomView({ capacity: 1 });
  const grid = roomGrid(0.16);
  frameScan(view, w, h);
  const random = seeded(11);
  const finder = finderSize(h);
  const area = { w: finder.w / w, h: finder.h / h };
  const found = new Set<number>();
  for (const v of heights) {
    for (let x = 0; x < w; x += 12) {
      const from = [x / w, v] as const;
      const to = [(x + 12) / w, v] as const;
      for (const reading of readingsBetween(from, to, w, h)) {
        for (const i of readAround(view, grid, random, reading, area)) {
          found.add(i);
        }
      }
    }
  }
  const count = new Map<string, { all: number; seen: number }>();
  for (const i of visibleCubes(view, grid)) {
    const name = furniture(grid.center(i));
    if (name) {
      const c = count.get(name) ?? { all: 0, seen: 0 };
      c.all++;
      c.seen += found.has(i) ? 1 : 0;
      count.set(name, c);
    }
  }
  return new Map([...count].map(([name, c]) => [name, c.seen / c.all]));
}

describe("sideways strokes over the dark room", () => {
  it.each([
    ["a phone held upright", 362, 481],
    ["a phone on its side", 816, 330],
    ["a desktop", 1412, 513],
  ])("reach every piece of furniture on %s with three strokes", (_, w, h) => {
    const shares = sweepRoom(w, h, [0.32, 0.55, 0.78]);
    expect(shares.size).toBeGreaterThan(5);
    // The rest are slivers, of which only a pixel or two can be seen from here.
    const missed = [...shares].filter(([, share]) => share < 0.75);
    expect(missed).toEqual([]);
  });
});

// Why this test matters: turning the phone shows other cubes than before. A
// count that was taken with the old picture would then claim that far more, or
// far less, of the room is scanned than the reader can see.
describe("the scanned share", () => {
  it("is that of the cubes in the picture, also after the phone was turned", () => {
    const view = new RoomView({ capacity: 1 });
    const grid = roomGrid(0.16);
    const random = seeded(11);
    const share = (visible: ReadonlySet<number>): number => {
      const seen = [...visible].filter((i) => grid.hits[i]! >= 2);
      return Math.round((100 * seen.length) / visible.size);
    };
    frameScan(view, 362, 481);
    const upright = visibleCubes(view, grid);
    expect(knownShare(upright, grid)).toBe(0);
    const left = { u: 0.25, v: 0.5, rays: 20000 };
    readAround(view, grid, random, left, { w: 0.5, h: 1 });
    expect(knownShare(upright, grid)).toBe(share(upright));

    frameScan(view, 816, 330);
    const onItsSide = visibleCubes(view, grid);
    // The two pictures differ, or the test could not tell them apart.
    expect(share(onItsSide)).not.toBe(share(upright));
    expect(knownShare(onItsSide, grid)).toBe(share(onItsSide));
    expect(knownShare(new Set(), grid)).toBe(0);
  });
});
