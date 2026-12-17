/**
 * The heights of the far ground: read from made-up tiles through the real tile
 * provider, then judged against the near square.
 *
 * Why these tests matter: the far ground is used whole or not at all. A tile
 * that failed, or a source that lies higher than the near one, would otherwise
 * stand in the scene as a cliff that looks like land.
 */

import { describe, expect, it } from "vitest";
import {
  MemoryBlobStore,
  enuFrameAt,
  fromWorldPixel,
  type DecodedImage,
  type HeightfieldData,
} from "osm-h3";

import { createOuterDemProvider, OUTER_DEM_ZOOM } from "../dem-provider.js";
import {
  MAX_EDGE_STEP_M,
  OUTER_RING,
  readOuterHeights,
  withOuterPart,
} from "./outer-heights.js";

/** Four tiles of the outer zoom meet here, near Heidelberg. */
const CORNER = { x: 1074, y: 699 };
const ORIGIN = fromWorldPixel(
  { x: CORNER.x * 256, y: CORNER.y * 256 },
  OUTER_DEM_ZOOM,
);
const FRAME = enuFrameAt(ORIGIN);

const TILE_PX = 256;
/** Metres a pixel covers at the outer zoom here, rounded up. */
const PIXEL_M = 52;

/** One height per tile, so a point's height names the tile it was read from. */
const tileHeight = (x: number, y: number): number =>
  100 + (x - CORNER.x) * 8 + (y - CORNER.y) * 16;

/** Tiles of one height each; `failing` is refused by the server. */
function outerProvider(failing?: string) {
  const asked: string[] = [];
  const provider = createOuterDemProvider({
    store: new MemoryBlobStore(),
    fetchImpl: ((input: string) => {
      asked.push(input);
      const [x = 0, y = 0] = (/(\d+)\/(\d+)\.webp$/.exec(input) ?? [])
        .slice(1)
        .map(Number);
      return Promise.resolve(
        `${x}/${y}` === failing
          ? new Response(null, { status: 503 })
          : new Response(new Uint8Array([tileHeight(x, y)])),
      );
    }) as unknown as typeof fetch,
    decodePng: (bytes): Promise<DecodedImage> => {
      // As many pixels as a real tile: a reader blends two tiles only within
      // half a pixel of their border.
      const data = new Uint8ClampedArray(TILE_PX * TILE_PX * 4);
      const height = new Uint8Array(bytes)[0] ?? 0;
      for (let o = 0; o < data.length; o += 4) {
        data[o] = 128;
        data[o + 1] = height;
      }
      return Promise.resolve({ width: TILE_PX, height: TILE_PX, data });
    },
  });
  return { provider, asked };
}

/** The near square on ground of one height. */
function nearAt(height: number): HeightfieldData {
  const side = 401;
  return {
    heights: new Float32Array(side * side).fill(height),
    side,
    extentM: 2400,
    centreEnu: { x: 0, y: 0 },
    datum: 90,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 0,
    nearReliefM: 0,
  };
}

const read = (provider: ReturnType<typeof outerProvider>["provider"]) =>
  readOuterHeights(provider, FRAME, nearAt(0), OUTER_RING);

describe("readOuterHeights", () => {
  // Why this test matters: the far hills must be the source's, at their place.
  it("gives every point the height of the tile it lies in", async () => {
    const { provider, asked } = outerProvider();
    const outer = await read(provider);
    expect(outer).toHaveLength(44_488);
    expect(asked).toHaveLength(4);
    expect(asked.every((url) => url.includes("mapterhorn.com/11/"))).toBe(true);
    const wrong = (outer ?? []).filter(({ x, y, height }) => {
      // Within half a pixel of the border the two tiles are blended.
      if (Math.min(Math.abs(x), Math.abs(y)) < PIXEL_M / 2) return false;
      return (
        height !==
        tileHeight(CORNER.x - (x < 0 ? 1 : 0), CORNER.y - (y > 0 ? 1 : 0))
      );
    });
    expect(wrong).toEqual([]);
  });

  // Why this test matters: a failed tile must not become a plateau.
  it("gives nothing when one of the four tiles fails", async () => {
    const { provider } = outerProvider(`${CORNER.x}/${CORNER.y}`);
    expect(await read(provider)).toBeUndefined();
  });
});

describe("withOuterPart", () => {
  // Why this test matters: the joined grid is what everything stands on; its
  // end is what tells every reader how far the ground goes.
  it("joins heights that fit the near square", async () => {
    const near = nearAt(95);
    const outer = await read(outerProvider().provider);
    const joined = withOuterPart(near, OUTER_RING, outer);
    expect(joined.extentM).toBe(5568);
    expect(joined.side).toBe(533);
    expect(joined.heights[0]).toBe(tileHeight(CORNER.x - 1, CORNER.y));
    expect(joined.datum).toBe(near.datum);
  });

  // Why this test matters: where two sources disagree by a whole house the
  // near square would stand on a table, or lie in a pit.
  it("keeps the near square alone when its edge does not meet the outer part", async () => {
    const outer = await read(outerProvider().provider);
    const near = nearAt(100 + MAX_EDGE_STEP_M * 2);
    expect(withOuterPart(near, OUTER_RING, outer)).toBe(near);
  });

  // Why this test matters: a single bad post at the edge is common in hills
  // and must not cost the whole far ground.
  it("bears a few large steps at the edge", async () => {
    const near = nearAt(95);
    near.heights.fill(900, 0, 40);
    const outer = await read(outerProvider().provider);
    expect(withOuterPart(near, OUTER_RING, outer).extentM).toBe(5568);
  });

  // Why this test matters: a failed far tile must cost the far ground only. The
  // near square stays whole, and stays a hole-free field of its own.
  it("keeps the near square when nothing was read or it has no heights", async () => {
    const near = nearAt(95);
    expect(withOuterPart(near, OUTER_RING, undefined)).toBe(near);
    const empty = { ...near, hasData: false };
    const outer = await read(outerProvider().provider);
    expect(withOuterPart(empty, OUTER_RING, outer)).toBe(empty);
  });
});
