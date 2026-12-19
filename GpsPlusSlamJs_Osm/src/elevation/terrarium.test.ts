/**
 * Terrarium decoding, tile arithmetic and the provider.
 *
 * WHY THESE TESTS MATTER. Elevation's failure mode is not a crash — it is a
 * plausible number. A sign error in the +32,768 offset, a swapped x/y in the
 * Mercator maths, or a nearest-neighbour read where bilinear was intended all
 * produce terrain that looks like terrain and is wrong. So every test here
 * pins an EXACT value derived from the published encoding, not a tolerance.
 *
 * No image codec is involved: the decoder is injected, so these tests construct
 * RGBA bytes directly and the decode maths is checked byte-exactly. That is the
 * main reason the decoder is a parameter rather than a browser API call.
 */

import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_TERRARIUM_ZOOM,
  MAPTERHORN_URL_TEMPLATE,
  TerrariumProvider,
  browserPngDecoder,
  decodeTerrarium,
  sampleTile,
  toElevationTile,
  toTilePixel,
  toWorldPixel,
  fromWorldPixel,
} from "./terrarium.js";
import type { DecodedImage } from "./terrarium.js";

describe("the Terrarium encoding", () => {
  it("decodes the documented formula exactly", () => {
    // elevation = (R * 256 + G + B / 256) - 32768
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(128, 100, 0)).toBe(100);
    expect(decodeTerrarium(128, 0, 128)).toBe(0.5);
  });

  it("represents below-sea-level ground as a NEGATIVE number, not an error", () => {
    // The Dead Sea shore is ~-430 m and Terrarium encodes it normally. A
    // provider that treated "below the offset" as invalid would blank real
    // places — and the offset exists precisely so this is representable.
    expect(decodeTerrarium(126, 82, 0)).toBe(-430);
  });

  it("is exactly invertible at the extremes the encoding allows", () => {
    expect(decodeTerrarium(0, 0, 0)).toBe(-32768);
    expect(decodeTerrarium(255, 255, 0)).toBe(32767);
  });
});

describe("Web Mercator tile arithmetic", () => {
  it("puts 0°,0° at the centre of the world at every zoom", () => {
    for (const z of [0, 1, 10, 13]) {
      const t = toTilePixel({ lat: 0, lng: 0 }, z);
      const half = 2 ** z / 2;
      expect(t.x).toBe(Math.floor(half));
      expect(t.y).toBe(Math.floor(half));
    }
  });

  it("increases x eastward and y southward", () => {
    // Sign errors here are the classic way to render terrain from the wrong
    // hemisphere while everything still "works".
    const west = toTilePixel({ lat: 50, lng: 6 }, 13);
    const east = toTilePixel({ lat: 50, lng: 8 }, 13);
    const north = toTilePixel({ lat: 52, lng: 7 }, 13);
    const south = toTilePixel({ lat: 48, lng: 7 }, 13);

    expect(east.x).toBeGreaterThan(west.x);
    expect(south.y).toBeGreaterThan(north.y);
  });

  it("clamps beyond the Mercator limit instead of emitting Infinity", () => {
    // Mercator diverges at the poles. Emitting NaN tile indices would surface
    // as a failed fetch with no visible cause, which is the worst place to
    // discover a projection limit.
    const pole = toTilePixel({ lat: 89.9, lng: 0 }, 13);
    expect(Number.isFinite(pole.y)).toBe(true);
    expect(Number.isFinite(pole.py)).toBe(true);
  });

  it("wraps longitude rather than running off the grid", () => {
    const wrapped = toTilePixel({ lat: 50, lng: 190 }, 13);
    const equivalent = toTilePixel({ lat: 50, lng: -170 }, 13);
    expect(wrapped.x).toBe(equivalent.x);
  });

  it("defaults to z=13, the zoom that fits a res-7 tile in a 2x2 block", () => {
    // Not z=14: at 50.8°N a z=14 tile spans ~1.55 km against a 2.81 km res-7
    // hexagon, so covering one fetch tile takes NINE terrain requests — the
    // exact cost the res-8 -> res-7 move was made to avoid.
    expect(DEFAULT_TERRARIUM_ZOOM).toBe(13);
  });
});

/** A 2×2 image whose four pixels decode to 0, 100, 200, 300. */
function tinyImage(): DecodedImage {
  const values = [0, 100, 200, 300];
  const data = new Uint8ClampedArray(2 * 2 * 4);
  values.forEach((metres, i) => {
    const raw = metres + 32768;
    data[i * 4] = Math.floor(raw / 256);
    data[i * 4 + 1] = raw % 256;
    data[i * 4 + 2] = 0;
    data[i * 4 + 3] = 255;
  });
  return { width: 2, height: 2, data };
}

describe("sampling a decoded tile", () => {
  const tile = toElevationTile(tinyImage(), 13, 1, 2);

  it("returns the exact sample at pixel centres, half a pixel in from the corner", () => {
    // A pixel covers an area and its height stands for the middle of it, as in
    // every raster height map. Reading pixel i at i instead of i + 0.5 shifts
    // the whole ground by half a pixel to the north-west.
    expect(sampleTile(tile, 0.5, 0.5)).toBe(0);
    expect(sampleTile(tile, 1.5, 0.5)).toBe(100);
    expect(sampleTile(tile, 0.5, 1.5)).toBe(200);
    expect(sampleTile(tile, 1.5, 1.5)).toBe(300);
  });

  it("interpolates BILINEARLY between them", () => {
    // Halfway between 0 and 100 horizontally; halfway between that row and the
    // 200/300 row vertically. Nearest-neighbour would give 0 or 300 here, and
    // at ~12 m/pixel that is a visible staircase in an AR overlay.
    expect(sampleTile(tile, 1, 0.5)).toBe(50);
    expect(sampleTile(tile, 0.5, 1)).toBe(100);
    expect(sampleTile(tile, 1, 1)).toBe(150);
  });

  it("holds the edge pixel rather than wrapping, without a neighbour tile", () => {
    // Holding is wrong by at most half a pixel; wrapping would be wrong by
    // half the planet.
    expect(sampleTile(tile, 2, 2)).toBe(300);
    expect(sampleTile(tile, 0, 0)).toBe(0);
    expect(sampleTile(tile, -5, -5)).toBe(0);
  });

  it("rejects a non-square tile instead of reading past the end", () => {
    const oblong: DecodedImage = {
      width: 2,
      height: 3,
      data: new Uint8ClampedArray(2 * 3 * 4),
    };
    expect(() => toElevationTile(oblong, 13, 0, 0)).toThrow(/square/);
  });
});

/**
 * A size×size image split into four quadrants of constant elevation.
 *
 * Exists to make tile-size bugs visible: on a 512-px tile every sample the
 * provider takes must land in the quadrant the position actually falls in, so
 * a coordinate computed for the wrong tile size returns a DIFFERENT quadrant's
 * value rather than a subtly-shifted interpolation.
 */
function quadrantImage(
  size: number,
  [tl, tr, bl, br]: readonly [number, number, number, number],
): DecodedImage {
  const data = new Uint8ClampedArray(size * size * 4);
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const metres = y < half ? (x < half ? tl : tr) : x < half ? bl : br;
      const raw = metres + 32768;
      const o = (y * size + x) * 4;
      data[o] = Math.floor(raw / 256);
      data[o + 1] = raw % 256;
      data[o + 2] = 0;
      data[o + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

describe("TerrariumProvider with non-256 tile sizes", () => {
  /**
   * WHY THIS TEST MATTERS. Tile INDICES are size-invariant (worldPixel scales
   * with 2^z · tileSize, so worldX / tileSize is the same for any size), but
   * the WITHIN-TILE pixel offset is not: it scales with the tile's actual
   * pixel width. A provider that computes the offset for 256-px tiles and
   * samples a 512-px tile with it reads only the top-left quadrant — every
   * elevation displaced toward the tile's origin, silently, as plausible
   * terrain. Some terrarium-encoded services serve 512-px tiles, so this is a
   * real configuration, not a hypothetical.
   */
  it("samples a 512-px tile at the position's true within-tile fraction", async () => {
    const tileX = 4302;
    const tileY = 2807;
    // Within-tile fraction 0.75/0.75 → the BOTTOM-RIGHT quadrant. The
    // tile-size bug would sample at pixel (192, 192) of the 512 tile, which is
    // the top-left quadrant.
    const position = fromWorldPixel(
      { x: (tileX + 0.75) * 256, y: (tileY + 0.75) * 256 },
      13,
    );

    const fetchImpl = vi.fn(() =>
      Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 })),
    ) as unknown as typeof fetch;
    const provider = new TerrariumProvider({
      decodePng: () =>
        Promise.resolve(quadrantImage(512, [100, 200, 300, 400])),
      fetchImpl,
      zoom: 13,
    });

    const out = await provider.elevationAt([position]);
    expect(out).toEqual([400]);
  });

  /**
   * WHY THIS TEST MATTERS. Mapterhorn is the ready-made 512-px terrarium
   * service, so this pins the whole configuration end-to-end: the URL template
   * expands to the tile actually under the position, and the 512-px tile is
   * sampled at the position's true within-tile fraction — the exact pairing
   * the tile-size rescale above exists for.
   */
  it("requests the Mapterhorn URL and samples its 512-px tile correctly", async () => {
    const tileX = 4302;
    const tileY = 2807;
    const position = fromWorldPixel(
      { x: (tileX + 0.75) * 256, y: (tileY + 0.75) * 256 },
      13,
    );

    const fetchImpl = vi.fn(() =>
      Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 })),
    ) as unknown as typeof fetch;
    const provider = new TerrariumProvider({
      decodePng: () => Promise.resolve(quadrantImage(512, [10, 20, 30, 40])),
      fetchImpl,
      zoom: 13,
      urlTemplate: MAPTERHORN_URL_TEMPLATE,
    });

    const out = await provider.elevationAt([position]);
    expect(out).toEqual([40]);
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://tiles.mapterhorn.com/13/${tileX}/${tileY}.webp`,
      expect.anything(),
    );
  });
});

/**
 * Ground that rises evenly over the whole world: every pixel holds the height
 * of the plane at its own CENTRE, so a correct reader returns the plane at any
 * position, and one that places a pixel at its corner is off by half a pixel's
 * rise everywhere. `size` pixels per tile, position in 256ths of a tile.
 */
describe("TerrariumProvider on evenly rising ground", () => {
  const TILE = { x: 4302, y: 2807 };
  const RISE_X = 2;
  const RISE_Y = 3;
  const planeAt = (x: number, y: number): number =>
    1000 + RISE_X * (x - TILE.x * 256) + RISE_Y * (y - TILE.y * 256);

  function planeProvider(size: number) {
    const urls: string[] = [];
    const provider = new TerrariumProvider({
      zoom: 13,
      urlTemplate: "{x}/{y}",
      fetchImpl: ((url: string) => {
        urls.push(url);
        return Promise.resolve(new Response(url));
      }) as unknown as typeof fetch,
      decodePng: (bytes) => {
        const [tx, ty] = new TextDecoder()
          .decode(bytes)
          .split("/")
          .map(Number) as [number, number];
        const data = new Uint8ClampedArray(size * size * 4);
        for (let j = 0; j < size; j++) {
          for (let i = 0; i < size; i++) {
            const x = (tx + (i + 0.5) / size) * 256;
            const y = (ty + (j + 0.5) / size) * 256;
            const raw = (planeAt(x, y) + 32768) * 256;
            const o = (j * size + i) * 4;
            data[o] = Math.floor(raw / 65536);
            data[o + 1] = Math.floor(raw / 256) % 256;
            data[o + 2] = raw % 256;
          }
        }
        return Promise.resolve({ width: size, height: size, data });
      },
    });
    const read = (points: readonly { x: number; y: number }[]) =>
      provider.elevationAt(points.map((p) => fromWorldPixel(p, 13)));
    return { read, urls };
  }
  const inTile = (x: number, y: number) => ({
    x: TILE.x * 256 + x,
    y: TILE.y * 256 + y,
  });

  it.each([256, 512])(
    "returns the plane's own height inside a %i-px tile",
    async (size) => {
      // WHY BOTH SIZES: the two height services differ in tile size, so a half
      // pixel taken before the rescale would shift them by different distances.
      const points = [
        inTile(0.5, 0.5),
        inTile(1, 1),
        inTile(100.5, 37.25),
        inTile(255.5, 255.5),
      ];
      const heights = await planeProvider(size).read(points);
      points.forEach((p, i) => {
        expect(heights[i]).toBeCloseTo(planeAt(p.x, p.y), 4);
      });
    },
  );

  it.each([256, 512])(
    "reads across the border between two loaded %i-px tiles",
    async (size) => {
      // Without the neighbour's pixel the ground is flat for half a pixel on
      // each side of the border and then jumps by a whole pixel's rise.
      const points = [
        inTile(-0.1, 40),
        inTile(0, 40),
        inTile(0.1, 40),
        inTile(40, 0),
        inTile(40, -0.1),
        inTile(0, 0),
        inTile(-1, -1),
      ];
      const { read, urls } = planeProvider(size);
      const heights = await read(points);
      points.forEach((p, i) => {
        expect(heights[i]).toBeCloseTo(planeAt(p.x, p.y), 4);
      });
      expect(urls).toHaveLength(4);
    },
  );

  it("uses a neighbour that an earlier call loaded", async () => {
    const { read } = planeProvider(256);
    await read([inTile(-3, 40)]);
    const p = inTile(0, 40);
    expect((await read([p]))[0]).toBeCloseTo(planeAt(p.x, p.y), 4);
  });

  it("holds the edge pixel, and asks for no tile more, where the neighbour is not loaded", async () => {
    const { read, urls } = planeProvider(256);
    const [height] = await read([inTile(0, 40)]);
    const edge = inTile(0.5, 40);
    expect(height).toBeCloseTo(planeAt(edge.x, edge.y), 4);
    expect(urls).toEqual([`${TILE.x}/${TILE.y}`]);
  });
});

describe("TerrariumProvider", () => {
  const decodePng = vi.fn(() => Promise.resolve(tinyImage()));

  function providerWith(fetchImpl: typeof fetch) {
    return new TerrariumProvider({
      decodePng,
      fetchImpl,
      zoom: 13,
    });
  }

  const okFetch = () =>
    vi.fn(() =>
      Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 })),
    ) as unknown as typeof fetch;

  it("fetches each tile ONCE however many positions land in it", async () => {
    const fetchImpl = okFetch();
    const provider = providerWith(fetchImpl);

    // A working set spans one or two terrain tiles. Resolving per position
    // would issue hundreds of identical requests against donated open data —
    // the same "per area, not per point" rule the raster approach exists for.
    const near = Array.from({ length: 50 }, (_, i) => ({
      lat: 50.94 + i * 1e-6,
      lng: 6.95 + i * 1e-6,
    }));
    const out = await provider.elevationAt(near);

    expect(out).toHaveLength(50);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("serves a second call from the decoded cache", async () => {
    const fetchImpl = okFetch();
    const provider = providerWith(fetchImpl);
    const at = [{ lat: 50.94, lng: 6.95 }];

    await provider.elevationAt(at);
    await provider.elevationAt(at);

    // Decode once, sample for free thereafter — the property that makes
    // elevation at res 13 possible at all.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(provider.stats.cacheHits).toBe(1);
  });

  it("returns undefined, not 0, when a tile is missing", async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(new Response("", { status: 404 })),
    ) as unknown as typeof fetch;
    const provider = providerWith(fetchImpl);

    // Zero is a real elevation. A provider that returns it on failure produces
    // a confident wrong answer instead of an absence the caller can branch on.
    const out = await provider.elevationAt([{ lat: 50.94, lng: 6.95 }]);
    expect(out).toEqual([undefined]);
  });

  it("degrades on a decode failure rather than failing the batch", async () => {
    const fetchImpl = okFetch();
    const provider = new TerrariumProvider({
      decodePng: () => Promise.reject(new Error("corrupt png")),
      fetchImpl,
    });

    const out = await provider.elevationAt([{ lat: 50.94, lng: 6.95 }]);
    expect(out).toEqual([undefined]);
    expect(provider.stats.decodeFailures).toBe(1);
  });

  it("propagates an abort instead of degrading", async () => {
    // A caller that left the area is not asking for a degraded answer; it is
    // asking for no answer. Swallowing the abort would keep work alive after
    // the reason for it is gone.
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const fetchImpl = vi.fn(() =>
      Promise.reject(abort),
    ) as unknown as typeof fetch;
    const provider = providerWith(fetchImpl);

    await expect(
      provider.elevationAt([{ lat: 50.94, lng: 6.95 }]),
    ).rejects.toThrow("aborted");
  });

  /**
   * A signal's abort reason as an `Error`.
   *
   * `signal.reason` is typed `any`, and `prefer-promise-reject-errors` is right
   * to refuse it: a fake that rejected with a non-Error would let production
   * code take a path a real `fetch` never offers. In practice the reason IS an
   * Error — `DOMException.prototype`'s prototype is `Error.prototype` per
   * WebIDL, in Node and in every current browser — which is what lets `load`
   * discriminate `AbortError` from `TimeoutError` by name at all. The fallback
   * is belt-and-braces rather than a reachable branch.
   */
  const abortReasonOf = (signal: AbortSignal): Error => {
    const reason: unknown = signal.reason;
    return reason instanceof Error ? reason : new Error(String(reason));
  };

  /**
   * A fetch that honours its signal and otherwise never answers.
   *
   * A bare never-resolving promise would leave the request pending past the end
   * of the test; rejecting with the signal's own reason is also what a real
   * `fetch` does, which is the behaviour the deadline is written against.
   */
  const stalledFetch = () =>
    vi.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal == null) return;
          signal.addEventListener(
            "abort",
            () => reject(abortReasonOf(signal)),
            {
              once: true,
            },
          );
        }),
    ) as unknown as typeof fetch;

  it("has NO deadline unless one is asked for", async () => {
    // Why this test matters: `requestTimeoutMs` was added for one consumer with
    // a fast fallback behind it. Defaulting it on would silently change every
    // other consumer's behaviour — a sole provider on a slow link wants
    // patience, and a library that quietly gives up on it would turn a slow
    // render into a wrong one. The absence of a default is the contract.
    const provider = providerWith(stalledFetch());
    const pending = provider.elevationAt([{ lat: 50.94, lng: 6.95 }]);

    const raced = await Promise.race([
      pending.then(() => "settled" as const),
      new Promise<"still-waiting">((r) =>
        setTimeout(() => r("still-waiting"), 40),
      ),
    ]);
    expect(raced).toBe("still-waiting");
  });

  it("degrades a tile that exceeds its deadline, WITHOUT failing the batch", async () => {
    // THE FIELD FAILURE THIS OPTION EXISTS FOR (2026-08-19 session). A primary
    // that is slow rather than broken produces no `undefined`, so a composed
    // `fallbackProvider` sees no gap and never consults its fallback: the
    // working source is unreachable for as long as the slow one keeps the
    // promise open. The deadline turns "slow" into "no data here", which is
    // the one shape the composition can route around.
    //
    // `toEqual([undefined])` rather than `rejects` is the entire point — see
    // the next test for why that is easy to get backwards.
    const provider = new TerrariumProvider({
      decodePng,
      fetchImpl: stalledFetch(),
      zoom: 13,
      requestTimeoutMs: 20,
    });

    const out = await provider.elevationAt([{ lat: 50.94, lng: 6.95 }]);
    expect(out).toEqual([undefined]);
  });

  it("spells the deadline as a TimeoutError, so the abort branch cannot swallow it", async () => {
    // Why this test matters: `load` rethrows anything named `AbortError` and
    // degrades everything else. A deadline built on `controller.abort()` would
    // therefore REJECT the batch — reinstating the exact unreachable-fallback
    // failure the deadline was added to remove, while looking like a fix.
    // Asserting the error's NAME at the boundary is what stops a later
    // "simplification" to `AbortController` from passing review.
    const seen: (string | undefined)[] = [];
    const fetchImpl = vi.fn(
      (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal == null) return;
          signal.addEventListener(
            "abort",
            () => {
              const reason = abortReasonOf(signal);
              seen.push(reason.name);
              reject(reason);
            },
            { once: true },
          );
        }),
    ) as unknown as typeof fetch;

    const provider = new TerrariumProvider({
      decodePng,
      fetchImpl,
      zoom: 13,
      requestTimeoutMs: 20,
    });
    await provider.elevationAt([{ lat: 50.94, lng: 6.95 }]);

    expect(seen).toEqual(["TimeoutError"]);
  });

  it("spends ONE budget per tile, so a LATE joiner inherits what is left of it", async () => {
    // Why this test matters: the deadline is composed with `InFlightRequests`'
    // internal controller, not with any one caller's signal, so it belongs to
    // the TILE rather than to the request that happened to start it. The
    // intuitive alternative — a per-caller budget — is not what this does, and
    // the difference is only visible to a caller that arrives LATE.
    //
    // An earlier version of this test started both callers in the same tick,
    // which cannot tell the two designs apart: with simultaneous starts a
    // per-caller budget expires at the same moment as a shared one. Under
    // review that was worth having only as "dedup still works when a deadline
    // is set", which is not the property named. So the second caller joins
    // halfway through, and the assertion is on WHEN it settles: shared means it
    // degrades with the first caller, per-caller would give it a fresh budget
    // and settle it a full timeout later.
    // THE DURATIONS ARE DELIBERATELY LARGE, and that is the fix for a flake
    // this test failed three times with (87, 95 and 103 ms against an 85 ms
    // bound) — including once on a verifiably idle machine with no competing
    // gate run.
    //
    // The reason is not the machine: `AbortSignal.timeout` is a platform timer
    // that fires on the event loop, and vitest runs ~130 test files across
    // worker threads, so a 60 ms deadline routinely lands 30-40 ms late. That
    // overshoot is a fixed cost, so the cure is to make it small RELATIVE to
    // the thing being measured rather than to keep re-guessing the bound.
    //
    // Widening the bound was the obvious move and is the wrong one: the
    // per-caller design settles at ~100 ms, so any bound near or above that
    // stops telling the two designs apart, and the test would pass for both —
    // vacuous, which is worse than deleted, because it still reads as coverage.
    //
    // `AbortSignal.timeout` is not controlled by `vi.useFakeTimers`, so a
    // deterministic virtual clock is not available without changing production
    // code to accept an injected timer. Scaling up costs ~0.6 s and no risk.
    const TIMEOUT_MS = 300;
    const JOIN_AFTER_MS = 200;

    const fetchImpl = stalledFetch();
    const provider = new TerrariumProvider({
      decodePng,
      fetchImpl,
      zoom: 13,
      requestTimeoutMs: TIMEOUT_MS,
    });
    const at = [{ lat: 50.94, lng: 6.95 }];

    // THE DISCRIMINATOR IS THE GAP BETWEEN THE TWO SETTLE TIMES, not the
    // absolute elapsed time of either. That is what makes this robust:
    //
    // - a SHARED budget releases both callers on the same deadline event, so
    //   they settle in the same tick and the gap is ~0
    // - a PER-CALLER budget gives the late joiner a fresh timeout, so it
    //   settles JOIN_AFTER_MS later and the gap is ~200 ms
    //
    // Scheduler lateness — the 30-40 ms this test kept losing to — delays the
    // deadline event itself, so it moves BOTH timestamps by the same amount and
    // cancels in the difference. An absolute bound could not do that: it had to
    // out-margin the lateness, which is why the previous version needed 600 ms
    // timeouts to buy headroom, and still only reached ~5x the observed noise.
    //
    // The gap is a difference between two `Date.now()` reads in the same tick,
    // so its own noise is sub-millisecond against a 100 ms bound.
    const settledAt = new Map<string, number>();
    const stamp =
      (name: string) =>
      <T>(value: T): T => {
        settledAt.set(name, Date.now());
        return value;
      };

    const startedAt = Date.now();
    const first = provider.elevationAt(at).then(stamp("first"));
    await new Promise((resolve) => setTimeout(resolve, JOIN_AFTER_MS));
    const second = provider.elevationAt(at).then(stamp("second"));

    expect(await second).toEqual([undefined]);
    expect(await first).toEqual([undefined]);

    const gapMs = Math.abs(
      (settledAt.get("second") ?? 0) - (settledAt.get("first") ?? 0),
    );
    expect(gapMs).toBeLessThan(JOIN_AFTER_MS / 2);

    // AND NOT INSTANTLY. Without this, a provider that gave up immediately —
    // dedup broken, or the deadline applied to the wrong thing — would settle
    // both callers together and satisfy the gap assertion perfectly.
    // One-sided in the SAFE direction: load can only make elapsed larger, so
    // this cannot flake however contended the machine is.
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(JOIN_AFTER_MS);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("the browser PNG decoder", () => {
  /**
   * WHY THIS SUITE EXISTS, and why it asserts a CALL rather than a value.
   *
   * `decodeTerrarium` treats R/G/B as an exact 24-bit fixed-point number — the
   * module says so, and every other test here pins exact values because of it.
   * But `createImageBitmap` + `drawImage` + `getImageData` is *allowed* to
   * colour-manage on the way through: a `gAMA`, `sRGB` or `iCCP` chunk in the
   * PNG lets the user agent rewrite the triple, and alpha premultiplication can
   * rewrite it again. Both default to "the UA may".
   *
   * A one-step shift in R is **256 metres** of elevation, delivered as a smooth
   * plausible surface — precisely the "looks like a fusion bug" failure this
   * module is organised around, and the reason the opt-outs are not optional.
   *
   * The corruption itself cannot be reproduced here: it needs a real codec and a
   * real colour-managed compositor, and every other test in this file injects a
   * synthetic decoder specifically to avoid one. So what is pinned instead is
   * that the decoder ASKS for the opt-outs — which is the part a future edit
   * could silently drop, with no visible symptom until someone compares a
   * rendered city against a survey.
   */
  const stubCanvas = (): {
    bitmapOptions: () => ImageBitmapOptions | undefined;
    contextOptions: () => unknown;
  } => {
    let bitmapOptions: ImageBitmapOptions | undefined;
    let contextOptions: unknown;

    vi.stubGlobal(
      "createImageBitmap",
      (_blob: unknown, options?: ImageBitmapOptions) => {
        bitmapOptions = options;
        return Promise.resolve({ width: 2, height: 1, close: () => {} });
      },
    );
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        readonly width: number;
        readonly height: number;
        constructor(width: number, height: number) {
          this.width = width;
          this.height = height;
        }
        getContext(_id: string, options?: unknown) {
          contextOptions = options;
          return {
            drawImage: () => {},
            getImageData: (_x: number, _y: number, w: number, h: number) => ({
              width: w,
              height: h,
              data: new Uint8ClampedArray(w * h * 4),
            }),
          };
        }
      },
    );

    return {
      bitmapOptions: () => bitmapOptions,
      contextOptions: () => contextOptions,
    };
  };

  it("opts out of colour management and alpha premultiplication", async () => {
    const stub = stubCanvas();
    await browserPngDecoder()(new ArrayBuffer(8));
    expect(stub.bitmapOptions()).toMatchObject({
      colorSpaceConversion: "none",
      premultiplyAlpha: "none",
    });
    vi.unstubAllGlobals();
  });

  it("asks for a read-optimised context, since it reads every pixel once", async () => {
    // The canvas is never composited or animated — it exists solely to get the
    // bytes back out — so a GPU-backed surface is the wrong trade.
    const stub = stubCanvas();
    await browserPngDecoder()(new ArrayBuffer(8));
    expect(stub.contextOptions()).toMatchObject({ willReadFrequently: true });
    vi.unstubAllGlobals();
  });

  it("names the missing API rather than throwing something opaque", async () => {
    // A Node caller must supply its own decoder, and the error has to say so.
    vi.stubGlobal("createImageBitmap", undefined);
    await expect(browserPngDecoder()(new ArrayBuffer(8))).rejects.toThrow(
      /createImageBitmap/,
    );
    vi.unstubAllGlobals();
  });
});

describe("toWorldPixel / fromWorldPixel", () => {
  /**
   * WHY THESE TESTS MATTER. `toWorldPixel` is the lattice the demo's terrain cache
   * is indexed on, and `fromWorldPixel` is how it turns a lattice index back into
   * the lat/lng an `ElevationProvider` wants. If the two are not exact inverses the
   * lattice drifts off the DEM's own pixel centres, which silently reintroduces the
   * resampling that indexing in pixel space exists to avoid — and the symptom would
   * be terrain that is subtly smoothed, which looks like terrain.
   */
  it("round-trips a position through pixel space", () => {
    const positions = [
      { lat: 50.9413, lng: 6.9583 },
      { lat: 0, lng: 0 },
      { lat: -33.8688, lng: 151.2093 },
      { lat: 64.1466, lng: -21.9426 },
    ];
    for (const position of positions) {
      const pixel = toWorldPixel(position, 13);
      const back = fromWorldPixel(pixel, 13);
      // Sub-micro-degree: ~0.1 mm, i.e. exact for anything this is used for.
      expect(back.lat).toBeCloseTo(position.lat, 9);
      expect(back.lng).toBeCloseTo(position.lng, 9);
    }
  });

  it("agrees with toTilePixel, which is now derived from it", () => {
    // `toTilePixel` was rewritten in terms of `toWorldPixel`; this pins that the
    // refactor changed nothing. Splitting a floor out of a formula is exactly the
    // kind of edit that shifts a boundary by one pixel.
    const position = { lat: 50.9413, lng: 6.9583 };
    const world = toWorldPixel(position, 13);
    const tile = toTilePixel(position, 13);
    expect(tile.x).toBe(Math.floor(world.x / 256));
    expect(tile.y).toBe(Math.floor(world.y / 256));
    expect(tile.px).toBeCloseTo(world.x - tile.x * 256, 9);
    expect(tile.py).toBeCloseTo(world.y - tile.y * 256, 9);
  });

  it("is monotonic in both axes, which is what makes it usable as a lattice", () => {
    // A lattice index that is not monotonic in latitude would interleave posts
    // from different places, and bilinear interpolation over it would be
    // meaningless rather than merely wrong.
    const a = toWorldPixel({ lat: 50.9, lng: 6.9 }, 13);
    const b = toWorldPixel({ lat: 50.9, lng: 7.0 }, 13);
    const c = toWorldPixel({ lat: 51.0, lng: 6.9 }, 13);
    expect(b.x).toBeGreaterThan(a.x);
    // Mercator y grows SOUTHWARD, so a higher latitude is a smaller y.
    expect(c.y).toBeLessThan(a.y);
  });

  it("clamps beyond the Mercator limit rather than emitting Infinity", () => {
    const north = toWorldPixel({ lat: 89.9, lng: 0 }, 13);
    expect(Number.isFinite(north.y)).toBe(true);
    expect(north.y).toBeGreaterThanOrEqual(0);
  });
});
