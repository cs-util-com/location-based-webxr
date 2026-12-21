import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createGroundCutFollower,
  GROUND_CUT_RETRY,
  loadGroundCut,
  planGroundCut,
  type GroundCut,
  type TilePixels,
} from "./globe-ground-cut.js";
import { tileBBox4326, type GeoBox } from "./tile-pyramid.js";

const DEEPEST = 5;
const KM_IN_DEG = 1 / 111.195;

/** A box of 11 km around a place, as the demo's ground is. */
function boxAt(lat: number, lng: number): GeoBox {
  const half = 5.568 * KM_IN_DEG;
  const halfLng = half / Math.cos((lat * Math.PI) / 180);
  return {
    west: lng - halfLng,
    south: lat - half,
    east: lng + halfLng,
    north: lat + half,
  };
}

const VALLEY = boxAt(46.9822, 7.7769);
const NEW_YORK = boxAt(40.758, -73.9855);
/** Level 5 has an edge at every 5.625 degrees, so four tiles meet here. */
const CORNER = boxAt(45, 5.625);
const DATE_LINE = boxAt(0.9, 179.99);

const tileOf = (url: string) => {
  const [z, x, y] = url
    .replace(".webp", "")
    .split("/")
    .slice(-3)
    .map(Number) as [number, number, number];
  return { z, x, y };
};

/**
 * A tile whose bytes say where each texel lies: red its column and green its
 * row on the whole Earth, both modulo 251, and water at every 7th column.
 */
function mapTile(url: string): TilePixels {
  const { x, y } = tileOf(url);
  const rgba = new Uint8Array(256 * 256 * 4);
  for (let row = 0; row < 256; row++) {
    for (let column = 0; column < 256; column++) {
      const at = (row * 256 + column) * 4;
      const gx = x * 256 + column;
      rgba[at] = gx % 251;
      rgba[at + 1] = (y * 256 + row) % 251;
      rgba[at + 3] = gx % 7 === 0 ? 0 : 255;
    }
  }
  return { size: 256, rgba };
}

/** The texel of a cut that covers a place: sRGB bytes and the alpha. */
function texelAt(cut: GroundCut, lat: number, lng: number) {
  const { data, width, height } = cut.texture.image as {
    data: Uint16Array;
    width: number;
    height: number;
  };
  const { west, south, east, north } = cut.box;
  const column = Math.floor(((lng - west) / (east - west)) * width);
  const row = Math.floor(((lat - south) / (north - south)) * height);
  const at = (row * width + column) * 4;
  const value = (k: number) => THREE.DataUtils.fromHalfFloat(data[at + k]!);
  const c = new THREE.Color(value(0), value(1), value(2));
  c.convertLinearToSRGB();
  return {
    red: Math.round(c.r * 255),
    green: Math.round(c.g * 255),
    alpha: value(3),
  };
}

const TEXEL_DEG = 5.625 / 256;

describe("planGroundCut", () => {
  // WHY: the city's ground shows these texels beside the globe's own, so the
  // cut must hold every one under the ground plus a neighbour for the linear
  // filter, and no tile twice.
  it.each([
    ["a valley", VALLEY, 1],
    ["New York", NEW_YORK, 1],
    ["a corner of four tiles", CORNER, 4],
  ])("covers the box with a texel to spare: %s", (_, box, tiles) => {
    const plan = planGroundCut(box, DEEPEST);
    expect(plan.parts).toHaveLength(tiles);
    for (const spare of [
      box.west - plan.box.west,
      box.south - plan.box.south,
      plan.box.east - box.east,
      plan.box.north - box.north,
    ]) {
      expect(spare).toBeGreaterThanOrEqual(TEXEL_DEG);
      expect(spare).toBeLessThan(2 * TEXEL_DEG);
    }
    const area = plan.parts.reduce((sum, p) => sum + p.columns * p.rows, 0);
    expect(area).toBe(plan.columns * plan.rows);
    for (const p of plan.parts) {
      const tile = tileBBox4326(p.tile.x, p.tile.y, p.tile.z);
      expect(tile.west + p.fromX * TEXEL_DEG).toBeCloseTo(
        plan.box.west + p.toX * TEXEL_DEG,
        9,
      );
      expect(tile.north - p.fromY * TEXEL_DEG).toBeCloseTo(
        plan.box.north - p.toY * TEXEL_DEG,
        9,
      );
    }
  });

  // WHY: a place at the date line has its box over 180 degrees; the tiles
  // beyond come from the other end of the row.
  it("wraps at the date line and refuses an empty box", () => {
    const xs = planGroundCut(DATE_LINE, DEEPEST).parts.map((p) => p.tile.x);
    expect(xs).toEqual([63, 0]);
    expect(() =>
      planGroundCut({ ...VALLEY, east: VALLEY.west }, DEEPEST),
    ).toThrow(RangeError);
  });

  // WHY: a square of 11 km spans many degrees of longitude beside a pole. The
  // cut is for the ground under a city, not for half a row of tiles.
  it("refuses a box larger than a tile", () => {
    const pole = { west: 0, south: 89.8, east: 30, north: 89.9 };
    expect(() => planGroundCut(pole, DEEPEST)).toThrow(RangeError);
  });
});

describe("loadGroundCut", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // WHY: a cut turned or shifted by one texel shows 2.4 km of the wrong
  // land, and only beside the globe would anyone see it.
  it.each([
    ["a valley", VALLEY],
    ["New York", NEW_YORK],
    ["over a tile's corner", CORNER],
    ["the date line", DATE_LINE],
  ])("has each texel where it lies, north up: %s", async (_, box) => {
    const cut = await loadGroundCut(box, (url) =>
      Promise.resolve(mapTile(url)),
    );
    for (const [u, v] of [
      [0, 0],
      [0.49, 0.49],
      [0.1, 0.9],
      [0.95, 0.2],
    ] as const) {
      const lng = box.west + u * (box.east - box.west);
      const lat = box.south + v * (box.north - box.south);
      const gx = Math.floor((lng + 180) / TEXEL_DEG) % (64 * 256);
      const gy = Math.floor((90 - lat) / TEXEL_DEG);
      expect(texelAt(cut, lat, lng)).toEqual({
        red: gx % 251,
        green: gy % 251,
        alpha: gx % 7 === 0 ? 0 : 1,
      });
    }
  });

  // WHY: a tile that does not come must not cost the page its globe; the
  // city keeps its own ground there.
  it("marks a missing tile as unknown and keeps the others", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const cut = await loadGroundCut(CORNER, (url) =>
      tileOf(url).x === 33
        ? Promise.reject(new Error("offline"))
        : Promise.resolve(mapTile(url)),
    );
    const lat = 45.02;
    expect(texelAt(cut, lat, CORNER.east).alpha).toBe(-1);
    expect(texelAt(cut, lat, CORNER.west).alpha).toBeGreaterThanOrEqual(0);
    expect(cut.missing).toBe(2);
  });

  // WHY: a tile of another size is the source's, so no new load brings it;
  // counted as missing, the follower would read every tile of the cut again
  // each minute for as long as the page stays there.
  it("marks a tile of another size as unknown, but not as missing", async () => {
    const cut = await loadGroundCut(CORNER, (url) =>
      Promise.resolve(
        tileOf(url).x === 33
          ? { size: 128, rgba: new Uint8Array(128 * 128 * 4) }
          : mapTile(url),
      ),
    );
    expect(texelAt(cut, 45.02, CORNER.east).alpha).toBe(-1);
    expect(texelAt(cut, 45.02, CORNER.west).alpha).toBeGreaterThanOrEqual(0);
    expect(cut.missing).toBe(0);
  });

  // WHY: the host does not serve a 404 tile, and asking again will not change
  // it; counted as missing, the follower would reload the whole box every
  // minute for the rest of the session. It still warns once per tile, so a
  // wrong address shows in the console.
  it("treats a 404 tile as final: unknown, not missing, and never retried", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue({ ok: false, status: 404 } as Response);
    const seen: (GroundCut | undefined)[] = [];
    const follower = createGroundCutFollower((cut) => seen.push(cut));
    follower.follow(VALLEY);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.missing).toBe(0);
    expect(texelAt(seen[0]!, 46.9822, 7.7769).alpha).toBe(-1);
    const callsAfterFirst = fetchSpy.mock.calls.length;
    expect(warn).toHaveBeenCalledTimes(callsAfterFirst);
    await vi.advanceTimersByTimeAsync(10 * GROUND_CUT_RETRY.maxMs);
    expect(fetchSpy).toHaveBeenCalledTimes(callsAfterFirst);
    follower.dispose();
    vi.useRealTimers();
  });

  // WHY: only a 404 is final. A 503 or 429 comes from a brief host outage or
  // a rate limit; made final, it would leave the city a patch of unknown
  // ground for the whole session. It must count as missing and be asked again.
  it.each([503, 429])(
    "counts a %i tile as missing and asks for it again",
    async (status) => {
      vi.useFakeTimers();
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue({ ok: false, status } as Response);
      const seen: (GroundCut | undefined)[] = [];
      const follower = createGroundCutFollower((cut) => seen.push(cut));
      follower.follow(VALLEY);
      await vi.advanceTimersByTimeAsync(1);
      expect(seen).toHaveLength(1);
      expect(seen[0]?.missing).toBeGreaterThan(0);
      const callsAfterFirst = fetchSpy.mock.calls.length;
      await vi.advanceTimersByTimeAsync(GROUND_CUT_RETRY.firstMs + 1);
      expect(fetchSpy.mock.calls.length).toBeGreaterThan(callsAfterFirst);
      follower.dispose();
      vi.useRealTimers();
    },
  );

  // WHY: a phone that is offline for minutes must still heal when it comes
  // back, so a network failure keeps retrying at the capped interval instead
  // of being treated as final.
  it("keeps retrying after network failures and heals when the network returns", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let loads = 0;
    const load = vi.fn((box: GeoBox) => {
      loads++;
      const offline = loads <= 7;
      return loadGroundCut(box, (url) => {
        // Fail the first 7 loads (255 s of waits in all), then succeed.
        if (offline) {
          return Promise.reject(new TypeError("Failed to fetch"));
        }
        return Promise.resolve(mapTile(url));
      });
    });
    const seen: (GroundCut | undefined)[] = [];
    const follower = createGroundCutFollower((cut) => seen.push(cut), load);
    follower.follow(VALLEY);
    // Advance past 7 retries (5 + 10 + 20 + 40 + 60 + 60 + 60 = 255 s).
    await vi.advanceTimersByTimeAsync(300_000);
    expect(load).toHaveBeenCalledTimes(8);
    expect(seen.at(-1)?.missing).toBe(0);
    // Once whole, no further retries run.
    await vi.advanceTimersByTimeAsync(10 * GROUND_CUT_RETRY.maxMs);
    expect(load).toHaveBeenCalledTimes(8);
    follower.dispose();
    vi.useRealTimers();
  });

  // WHY: the real reader opens a WebGL context per tile, and a phone allows
  // about eight on the whole page: four at once could cost the city its own.
  it("reads the tiles one after another", async () => {
    let open = 0;
    let most = 0;
    let reads = 0;
    const cut = await loadGroundCut(CORNER, async (url) => {
      reads++;
      most = Math.max(most, ++open);
      await new Promise((done) => setTimeout(done));
      open--;
      return mapTile(url);
    });
    expect(reads).toBe(4);
    expect(most).toBe(1);
    expect(cut.missing).toBe(0);
  });
});

describe("createGroundCutFollower", () => {
  const made = (missing = 0) => {
    const texture = new THREE.DataTexture(new Uint16Array(4), 1, 1);
    const freed = vi.spyOn(texture, "dispose");
    return { cut: { texture, box: VALLEY, missing }, freed };
  };

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // WHY: a phone on a train loses a tile and gets it a minute later. The
  // city must not keep a neutral patch for the whole visit, nor flicker, nor
  // ask without end for a tile that is gone.
  it("asks again for a missing tile, ever more rarely, and shows only a fuller cut", async () => {
    vi.useFakeTimers();
    const cuts = [made(2), made(2), made(1), made(0)];
    const seen: (GroundCut | undefined)[] = [];
    const load = vi.fn(() =>
      Promise.resolve(cuts[load.mock.calls.length - 1]!.cut),
    );
    const follower = createGroundCutFollower((cut) => seen.push(cut), load);
    const { firstMs } = GROUND_CUT_RETRY;
    follower.follow(VALLEY);
    await vi.advanceTimersByTimeAsync(firstMs - 1);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect(seen).toEqual([cuts[0]!.cut]);
    expect(cuts[1]!.freed).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2 * firstMs - 1);
    expect(load).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(seen).toEqual([cuts[0]!.cut, cuts[2]!.cut]);
    await vi.advanceTimersByTimeAsync(4 * firstMs);
    expect(seen).toEqual([cuts[0]!.cut, cuts[2]!.cut, cuts[3]!.cut]);
    await vi.advanceTimersByTimeAsync(1e6);
    expect(load).toHaveBeenCalledTimes(4);
  });

  // WHY: the next place has its own tiles, and a page that closed the globe
  // must not go on asking.
  it("stops asking when the place changes and when it ends", async () => {
    vi.useFakeTimers();
    const load = vi.fn((_: GeoBox) => Promise.resolve(made(1).cut));
    const follower = createGroundCutFollower(() => undefined, load);
    follower.follow(VALLEY);
    await vi.advanceTimersByTimeAsync(1);
    follower.follow(NEW_YORK);
    await vi.advanceTimersByTimeAsync(GROUND_CUT_RETRY.firstMs);
    expect(load.mock.calls.map(([box]) => box.north)).toEqual([
      VALLEY.north,
      NEW_YORK.north,
      NEW_YORK.north,
    ]);
    follower.dispose();
    await vi.advanceTimersByTimeAsync(1e6);
    expect(load).toHaveBeenCalledTimes(3);
  });

  // WHY: it is asked every frame, and the ground moves when the user goes to
  // another place: one load per box, the latest wins, nothing is leaked.
  it("loads once per box, drops an overtaken one and frees the last", async () => {
    const [late, good] = [made(), made()];
    const replies: ((cut: GroundCut) => void)[] = [];
    const load = vi.fn(
      () => new Promise<GroundCut>((resolve) => replies.push(resolve)),
    );
    const seen: (GroundCut | undefined)[] = [];
    const follower = createGroundCutFollower((cut) => seen.push(cut), load);
    follower.follow(VALLEY);
    follower.follow({ ...VALLEY });
    follower.follow(NEW_YORK);
    expect(load).toHaveBeenCalledTimes(2);
    replies[1]!(good.cut);
    replies[0]!(late.cut);
    await new Promise((done) => setTimeout(done));
    expect(seen).toEqual([good.cut]);
    expect(late.freed).toHaveBeenCalledOnce();
    expect(good.freed).not.toHaveBeenCalled();
    follower.dispose();
    expect(seen).toEqual([good.cut, undefined]);
    expect(good.freed).toHaveBeenCalledOnce();
  });

  // WHY: a caller may hand in the same box object again after a trip to
  // another place; the first trip's late answer must not replace the newer.
  it("drops an overtaken load of the same box object too", async () => {
    const [first, second] = [made(), made()];
    const replies: ((cut: GroundCut) => void)[] = [];
    const seen: (GroundCut | undefined)[] = [];
    const follower = createGroundCutFollower(
      (cut) => seen.push(cut),
      () => new Promise<GroundCut>((resolve) => replies.push(resolve)),
    );
    follower.follow(VALLEY);
    follower.follow(NEW_YORK);
    follower.follow(VALLEY);
    replies[2]!(second.cut);
    await new Promise((done) => setTimeout(done));
    replies[0]!(first.cut);
    await new Promise((done) => setTimeout(done));
    expect(seen).toEqual([second.cut]);
    expect(first.freed).toHaveBeenCalledOnce();
    expect(second.freed).not.toHaveBeenCalled();
  });

  // WHY: the picture of the last place must not stay under a ground that has
  // none of its own, and an overtaken failure must not clear the newer one.
  it("gives the held cut up when the wanted one fails, not an overtaken one", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const good = made();
    const loads: { give: (cut: GroundCut) => void; fail: () => void }[] = [];
    const seen: (GroundCut | undefined)[] = [];
    const follower = createGroundCutFollower(
      (cut) => seen.push(cut),
      () =>
        new Promise<GroundCut>((give, reject) =>
          loads.push({
            give,
            fail: () => {
              reject(new RangeError("too wide"));
            },
          }),
        ),
    );
    follower.follow(NEW_YORK);
    follower.follow(VALLEY);
    loads[1]!.give(good.cut);
    await new Promise((done) => setTimeout(done));
    loads[0]!.fail();
    await new Promise((done) => setTimeout(done));
    expect(seen).toEqual([good.cut]);
    follower.follow(NEW_YORK);
    loads[2]!.fail();
    await new Promise((done) => setTimeout(done));
    expect(seen).toEqual([good.cut, undefined]);
    expect(good.freed).toHaveBeenCalledOnce();
  });
});
