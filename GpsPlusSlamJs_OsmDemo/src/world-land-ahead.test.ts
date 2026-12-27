/**
 * `world-land-ahead.ts`: the coarse land's tiles, asked for early.
 *
 * Why these tests matter: a tile the globe does not ask for is a download for
 * nothing, and nothing on the page would show it. The addresses are held
 * against those the relief itself asked for at one place, but for the last level.
 */
import { describe, expect, it, vi } from "vitest";

import { fetchLandAhead, landAheadUrls } from "./world-land-ahead.js";

const names = (at: { lat: number; lng: number }, distanceM = 2000) =>
  landAheadUrls(at, distanceM).map(
    (u) => /(\d+\/\d+\/\d+)\.webp$/.exec(u)?.[1],
  );

describe("landAheadUrls", () => {
  it("names the tiles over a place in the Alps as the relief numbers them", () => {
    const asked = names({ lat: 46.9822, lng: 7.7769 });
    expect(asked).toHaveLength(29);
    expect(asked[0]).toBe("0/0/0");
    expect(asked).toEqual(
      expect.arrayContaining([
        ...["2/2/0", "2/2/1", "2/3/0", "2/3/1"],
        ...["4/8/4", "4/8/5", "4/9/4", "4/9/5"],
        ...["6/32/22", "6/33/22", "6/32/23", "6/33/23"],
        ...["8/132/90", "8/133/90", "8/132/91", "8/133/91"],
        ...["10/534/360", "10/535/360", "10/534/361", "10/535/361"],
        ...["12/2136/1440", "12/2137/1440", "12/2136/1441", "12/2137/1441"],
        // The place is at a tile's edge: the four around it have two parents.
        ...["14/8545/5763", "14/8546/5763", "14/8545/5764", "14/8546/5764"],
      ]),
    );
    // From 30 km the land came in without the finest two levels.
    expect(names({ lat: 46.9822, lng: 7.7769 }, 30_000)).toEqual(
      asked.slice(0, 21),
    );
  });

  // Why this test matters: a tile outside the grid is a sure 404.
  it("stays in the grid at the poles and the date line", () => {
    for (const lat of [-90, -86, 0, 86, 90]) {
      for (const lng of [-180, 180]) {
        for (const name of names({ lat, lng })) {
          const [z, x, y] = name!.split("/").map(Number);
          expect(Math.min(x!, y!)).toBeGreaterThanOrEqual(0);
          expect(Math.max(x!, y!)).toBeLessThan(2 ** z!);
        }
      }
    }
  });
});

describe("fetchLandAhead", () => {
  // Why this test matters: it runs beside the page's start; a dead line must
  // not end in an unhandled rejection there.
  it("reads every tile whole and swallows a failure", async () => {
    const arrayBuffer = vi.fn(() => Promise.resolve(new ArrayBuffer(0)));
    const get = vi.fn((url: string) =>
      url.endsWith("/0/0/0.webp")
        ? Promise.reject(new Error("offline"))
        : Promise.resolve({ arrayBuffer } as unknown as Response),
    );
    fetchLandAhead({ lat: 46.9822, lng: 7.7769 }, 30_000, get);
    await new Promise((r) => setTimeout(r, 0));
    expect(get).toHaveBeenCalledTimes(21);
    expect(arrayBuffer).toHaveBeenCalledTimes(20);
  });
});
