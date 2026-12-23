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
      const data = new Uint8ClampedArray(256 * 256 * 4);
      for (let i = 0; i < 256 * 256; i++) {
        const at = fromWorldPixel(
          {
            x: x * 256 + (i % 256) + 0.5,
            y: y * 256 + Math.floor(i / 256) + 0.5,
          },
          ZOOM,
        );
        const coded = Math.round((heightAt(at) + 32768) * 256);
        data.set([coded >> 16, (coded >> 8) & 255, coded & 255, 255], i * 4);
      }
      return Promise.resolve({ width: 256, height: 256, data });
    },
  });
  return { source, urls };
}

const tileOf = (url: string) =>
  (/(\d+)\/(\d+)\.png/.exec(url) ?? []).slice(1).map(Number);

const frame = enuFrameAt(HERE);

/** A point so many pixels from the western rim of the height tile of `HERE`. */
function nearRim(pixels: number): LatLng {
  const { x, y } = toTilePixel(HERE, ZOOM);
  return fromWorldPixel({ x: x * 256 + pixels, y: y * 256 + 100 }, ZOOM);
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
  it("is the same at the rim of a height tile, whatever was loaded before", async () => {
    const bumpy = (at: LatLng) => {
      const { x, y } = frame.toEnu(at);
      return 300 + 9 * Math.sin(x / 9) + 9 * Math.cos(y / 11);
    };
    // The sides lie 15 m away, which is 1.2 to 1.3 pixels here.
    const rim = [0.1, 0.9, 1.3, 1.5, 1.7].flatMap((p) => [
      nearRim(p),
      nearRim(-p),
    ]);
    const { source: fresh } = land(bumpy);
    const { source: walked } = land(bumpy);
    await walked.slopesAt([nearRim(-60), nearRim(60)]);
    const together = await fresh.slopesAt(rim);
    for (const [i, at] of rim.entries()) {
      const { source: alone } = land(bumpy);
      expect(await alone.slopesAt([at])).toEqual([together[i]]);
      expect(await walked.slopesAt([at])).toEqual([together[i]]);
    }
  });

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

  it("loads a height tile once for all positions on it", async () => {
    const { source, urls } = land(() => 5);
    await source.slopesAt([nearRim(40), nearRim(90), nearRim(140)]);
    await source.slopesAt([nearRim(60)]);
    expect(urls).toHaveLength(1);
  });
});
