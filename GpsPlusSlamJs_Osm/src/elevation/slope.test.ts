import { flatFrameAt } from "../allocate/flat-frame.js";
import { enuFrameAt } from "../mesh/enu.js";
import type { LatLng } from "../model/osm-feature.js";
import { createSlopeSource } from "./slope.js";
import { fromWorldPixel, toTilePixel } from "./terrarium.js";

const HERE: LatLng = { lat: 50, lng: 8 };
const ZOOM = 13;

/**
 * Height tiles of an invented land. The "image" is the address of the tile, so
 * the decoder knows which heights to make.
 */
function land(
  heightAt: (at: LatLng) => number,
  isThere: (x: number, y: number) => boolean = () => true,
  size = 256,
) {
  const urls: string[] = [];
  const source = createSlopeSource({
    fetchImpl: (input) => {
      const url = input as string;
      urls.push(url);
      const [x = 0, y = 0] = tileOf(url);
      return Promise.resolve(
        isThere(x, y) ? new Response(url) : new Response(null, { status: 404 }),
      );
    },
    decodePng: (bytes) => {
      const [x = 0, y = 0] = tileOf(new TextDecoder().decode(bytes));
      const data = new Uint8ClampedArray(size * size * 4);
      for (let i = 0; i < size * size; i++) {
        const at = fromWorldPixel(
          {
            x: x * size + (i % size) + 0.5,
            y: y * size + Math.floor(i / size) + 0.5,
          },
          ZOOM,
          size,
        );
        const coded = Math.round((heightAt(at) + 32768) * 256);
        data.set([coded >> 16, (coded >> 8) & 255, coded & 255, 255], i * 4);
      }
      return Promise.resolve({ width: size, height: size, data });
    },
  });
  return { source, urls };
}

const tileOf = (url: string) =>
  (/(\d+)\/(\d+)\.png/.exec(url) ?? []).slice(1).map(Number);

const frame = enuFrameAt(HERE);

/** A point so many pixels from the north-western corner of a height tile. */
function inTile(px: number, py: number, of: LatLng = HERE): LatLng {
  const { x, y } = toTilePixel(of, ZOOM);
  return fromWorldPixel({ x: x * 256 + px, y: y * 256 + py }, ZOOM);
}

/** A point so many pixels from the western rim of the height tile of `HERE`. */
const nearRim = (pixels: number): LatLng => inTile(pixels, 100);

/** Small hills everywhere around a point, also across 180 degrees. */
function bumpyAround(origin: LatLng): (at: LatLng) => number {
  const around = flatFrameAt(origin);
  return (at) => {
    const { x, y } = around.toEnu(at);
    return 300 + 9 * Math.sin(x / 9) + 9 * Math.cos(y / 11);
  };
}

describe("the slope of the ground", () => {
  // Why this test matters: a rule says "at most 15 percent". The number has to
  // be the rise over the way, and the same whichever way the hill faces.
  it.each([
    ["to the east", 1, 0],
    ["to the north", 0, 1],
    ["to the south-west", -Math.SQRT1_2, -Math.SQRT1_2],
  ])("is 20 percent on a hill of 20 percent %s", async (_, east, north) => {
    const { source } = land((at) => {
      const { x, y } = frame.toEnu(at);
      return 300 + 0.2 * (x * east + y * north);
    });
    const [slope] = await source.slopesAt([HERE]);
    expect(slope).toBeCloseTo(20, 0);
  });

  // Why this test matters: most ground is flat. A slope that never comes out as
  // 0 would keep kinds off the best places.
  it("is 0 on flat ground", async () => {
    const { source } = land(() => 112);
    expect(await source.slopesAt([HERE])).toEqual([0]);
  });

  // Why this test matters: ground without a height must not count as flat. A
  // place would stand on a cliff because a download failed.
  it("is not known without a height", async () => {
    const { source } = land(
      () => 112,
      () => false,
    );
    expect(await source.slopesAt([HERE])).toEqual([undefined]);
  });

  // Why this test matters: at the rim of a height tile the reader takes the
  // next tile only when it happens to be there. The slope would then depend on
  // where somebody has walked before.
  const EDGE: LatLng = { lat: 50, lng: -180 };
  it.each<[string, LatLng, (p: number) => LatLng]>([
    ["western", HERE, (p) => inTile(p, 100)],
    ["eastern", HERE, (p) => inTile(256 + p, 100)],
    ["northern", HERE, (p) => inTile(100, p)],
    ["southern", HERE, (p) => inTile(100, 256 + p)],
    ["north-western corner of the", HERE, (p) => inTile(p, p)],
    ["north-eastern corner of the", HERE, (p) => inTile(256 + p, -p)],
    ["south-western corner of the", HERE, (p) => inTile(-p, 256 + p)],
    ["south-eastern corner of the", HERE, (p) => inTile(256 + p, 256 + p)],
    ["180 degrees, the last", EDGE, (p) => inTile(p, 100, EDGE)],
  ])(
    "is the same at the %s rim of a height tile, whatever was loaded before",
    async (_, origin, at: (pixels: number) => LatLng) => {
      const bumpy = bumpyAround(origin);
      // The sides lie 15 m away, which is 1.2 to 1.3 pixels here.
      const rim = [0.1, 0.9, 1.3, 1.5, 1.7].flatMap((p) => [at(p), at(-p)]);
      const { source: fresh } = land(bumpy);
      const { source: walked, urls } = land(bumpy);
      await walked.slopesAt([at(-60), at(60)]);
      expect(urls.length).toBeGreaterThan(1);
      const together = await fresh.slopesAt(rim);
      expect(together).not.toContain(undefined);
      for (const [i, point] of rim.entries()) {
        const { source: alone } = land(bumpy);
        expect(await alone.slopesAt([point])).toEqual([together[i]]);
        expect(await walked.slopesAt([point])).toEqual([together[i]]);
      }
    },
  );

  // Why this test matters: which points need the next tile is counted in the
  // pixels of the fixed source. In a coarser tile a point farther from the rim
  // needs it as well, and the slope must not hang on what was loaded before.
  it.each([64, 128, 255, 512])(
    "is not known from a tile of %d pixels, whatever was loaded before",
    async (size) => {
      const { source: alone } = land(bumpyAround(HERE), undefined, size);
      const { source: walked } = land(bumpyAround(HERE), undefined, size);
      await walked.slopesAt([nearRim(-60), nearRim(60)]);
      const points = [2.1, 2.2, 60].map(nearRim);
      const [first, second] = [
        await alone.slopesAt(points),
        await walked.slopesAt(points),
      ];
      expect(first).toEqual(second);
      expect(first).toEqual([undefined, undefined, undefined]);
    },
  );

  // Why this test matters: this is the price of the rule above. A missing tile
  // must not be passed over with the heights of its neighbour.
  it("is not known at a rim whose other side is missing", async () => {
    const west = toTilePixel(HERE, ZOOM).x - 1;
    const { source } = land(
      () => 112,
      (x) => x !== west,
    );
    // 1.5 pixels are more than the 15 m, but the western side then rests on
    // pixels of both tiles.
    expect(await source.slopesAt([nearRim(1.5), nearRim(5)])).toEqual([
      undefined,
      0,
    ]);
  });

  // Why this test matters: the picture of the ground may switch to a better
  // source. The slope decides where places stand, so it must not.
  it("asks one source at one zoom, whatever the caller passes", async () => {
    const urls: string[] = [];
    const options = {
      urlTemplate: "https://elsewhere.example/{z}/{x}/{y}",
      zoom: 9,
      decodePng: () => Promise.reject(new Error("not reached")),
      fetchImpl: (input: unknown) => {
        urls.push(String(input));
        return Promise.resolve(new Response(null, { status: 404 }));
      },
    };
    await createSlopeSource(options).slopesAt([HERE]);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toMatch(
      /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\/13\//,
    );
  });

  // Why this test matters: heights are asked for field by field, and all fields
  // of a street lie on one tile. A request each would be hundreds of downloads.
  it("loads a height tile once for all positions on it", async () => {
    const { source, urls } = land(() => 5);
    await source.slopesAt([nearRim(40), nearRim(90), nearRim(140)]);
    await source.slopesAt([nearRim(60)]);
    expect(urls).toHaveLength(1);
  });
});
