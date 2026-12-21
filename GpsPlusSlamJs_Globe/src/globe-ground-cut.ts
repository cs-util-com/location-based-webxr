/**
 * The piece of the satellite picture under a small box (a city's ground),
 * cut out of the globe's own tiles: the city's ground then shows the very
 * texels the globe draws beside it. One texel is about 2.4 km, so the piece
 * is a few texels wide and spans four tiles at most.
 *
 * @see globe-ground-cut.ts.md
 */
import * as THREE from "three";

import { globeSource } from "./globe-sources.js";
import { tileBBox4326, type GeoBox, type TileKey } from "./tile-pyramid.js";

/** A tile's pixels: RGBA bytes (sRGB, alpha 0 on water), north row first. */
export interface TilePixels {
  /** The tile is square. */
  readonly size: number;
  readonly rgba: Uint8Array;
}

/** Reads one tile; a rejection leaves its part of the cut unknown. */
export type ReadTile = (url: string) => Promise<TilePixels>;

/** One tile's share of a cut, in whole texels. */
interface CutPart {
  readonly tile: TileKey;
  /** The first texel inside the tile, from its north-west corner. */
  readonly fromX: number;
  readonly fromY: number;
  /** Where it lands in the cut, from the cut's north-west corner. */
  readonly toX: number;
  readonly toY: number;
  readonly columns: number;
  readonly rows: number;
}

/** Which texels of which tiles make up a cut. */
export interface GroundCutPlan {
  readonly columns: number;
  readonly rows: number;
  /** The cut's own box; its longitudes may pass 180 degrees. */
  readonly box: GeoBox;
  readonly parts: readonly CutPart[];
}

/** A cut on the GPU and the box it covers (see `GroundCutPlan.box`). */
export interface GroundCut {
  /**
   * Linear half floats, the south row first. The alpha is 1 on land, 0 on
   * water and -1 where the tile is missing.
   */
  readonly texture: THREE.DataTexture;
  readonly box: GeoBox;
  /**
   * How many of its tiles did not come and may come on a new load; a 404
   * tile or one of another size is not counted.
   */
  readonly missing: number;
}

/** When a cut with a missing tile is loaded again. */
export const GROUND_CUT_RETRY = Object.freeze({
  /** The wait before the first new load (ms); each one doubles it. */
  firstMs: 5_000,
  /** The longest wait (ms). */
  maxMs: 60_000,
});

/** The committed tiles' edge, pixels. */
const TILE_PX = 256;

/**
 * The texels of `level` that cover `box`, with one more on each side so that
 * a bilinear sample at the box's edge has its neighbours. The box's
 * longitudes may pass 180 degrees; its latitudes stay on the globe.
 *
 * @throws RangeError for an empty or non-finite box.
 */
export function planGroundCut(
  box: GeoBox,
  level: number,
  tilePx: number = TILE_PX,
): GroundCutPlan {
  const { west, south, east, north } = box;
  if (
    ![west, south, east, north].every(Number.isFinite) ||
    !(east > west && north > south)
  ) {
    throw new RangeError("a ground cut needs a box with an area");
  }
  const first = tileBBox4326(0, 0, level);
  const tileDeg = first.east - first.west;
  if (east - west > tileDeg || north - south > tileDeg) {
    throw new RangeError("a ground cut needs a box no larger than a tile");
  }
  const texelDeg = tileDeg / tilePx;
  const tilesDown = 180 / tileDeg;
  const tilesAcross = 2 * tilesDown;
  const x0 = Math.floor((west + 180) / texelDeg) - 1;
  const x1 = Math.ceil((east + 180) / texelDeg) + 1;
  const y0 = Math.max(0, Math.floor((90 - north) / texelDeg) - 1);
  const y1 = Math.min(
    tilesDown * tilePx,
    Math.ceil((90 - south) / texelDeg) + 1,
  );
  const parts: CutPart[] = [];
  for (let ty = Math.floor(y0 / tilePx); ty * tilePx < y1; ty++) {
    for (let tx = Math.floor(x0 / tilePx); tx * tilePx < x1; tx++) {
      const left = Math.max(x0, tx * tilePx);
      const top = Math.max(y0, ty * tilePx);
      parts.push({
        tile: {
          x: ((tx % tilesAcross) + tilesAcross) % tilesAcross,
          y: ty,
          z: level,
        },
        fromX: left - tx * tilePx,
        fromY: top - ty * tilePx,
        toX: left - x0,
        toY: top - y0,
        columns: Math.min(x1, (tx + 1) * tilePx) - left,
        rows: Math.min(y1, (ty + 1) * tilePx) - top,
      });
    }
  }
  return {
    columns: x1 - x0,
    rows: y1 - y0,
    box: {
      west: x0 * texelDeg - 180,
      south: 90 - y1 * texelDeg,
      east: x1 * texelDeg - 180,
      north: 90 - y0 * texelDeg,
    },
    parts,
  };
}

/** The cut's texture from its tiles; `undefined` is a missing one. */
function cutTexture(
  plan: GroundCutPlan,
  tiles: readonly (TilePixels | undefined)[],
): THREE.DataTexture {
  const { columns, rows } = plan;
  const half = THREE.DataUtils.toHalfFloat.bind(THREE.DataUtils);
  const data = new Uint16Array(columns * rows * 4);
  const colour = new THREE.Color();
  for (let i = 0; i < columns * rows; i++) data[i * 4 + 3] = half(-1);
  plan.parts.forEach((part, i) => {
    const tile = tiles[i];
    if (tile === undefined) return;
    for (let row = 0; row < part.rows; row++) {
      for (let column = 0; column < part.columns; column++) {
        const from = ((part.fromY + row) * tile.size + part.fromX + column) * 4;
        const to =
          ((rows - 1 - part.toY - row) * columns + part.toX + column) * 4;
        const byte = (k: number) => (tile.rgba[from + k] ?? 0) / 255;
        colour.setRGB(byte(0), byte(1), byte(2), THREE.SRGBColorSpace);
        data[to] = half(colour.r);
        data[to + 1] = half(colour.g);
        data[to + 2] = half(colour.b);
        data[to + 3] = half(byte(3));
      }
    }
  });
  const texture = new THREE.DataTexture(
    data,
    columns,
    rows,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** An HTTP error from a tile host, carrying its status code. */
class TileHttpError extends Error {
  readonly status: number;
  constructor(url: string, status: number) {
    super(`${url}: ${String(status)}`);
    this.name = "TileHttpError";
    this.status = status;
  }
}

function isFinalTileMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    error.status === 404
  );
}

/**
 * A tile's bytes as they are in the file. A 2D canvas would lose the colour
 * of the water, whose alpha is 0, so a framebuffer of a context of its own
 * reads them; the context goes as soon as the bytes are there.
 */
async function readTilePixels(url: string): Promise<TilePixels> {
  const response = await fetch(url);
  if (!response.ok) throw new TileHttpError(url, response.status);
  const image = await createImageBitmap(await response.blob(), {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
  });
  const gl = document.createElement("canvas").getContext("webgl2");
  try {
    if (gl === null) throw new Error("no WebGL2 to read a tile with");
    const { width, height } = image;
    if (width !== height) throw new Error(`${url} is not square`);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0,
    );
    const rgba = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    if (gl.getError() !== gl.NO_ERROR) throw new Error(`${url}: no pixels`);
    return { size: width, rgba };
  } finally {
    image.close();
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

/**
 * Loads the cut under `box` from the globe's finest tiles. It never rejects:
 * a tile that does not come leaves its texels marked as unknown. One tile
 * after another, so `read` has one WebGL context open at a time.
 */
export async function loadGroundCut(
  box: GeoBox,
  read: ReadTile = readTilePixels,
): Promise<GroundCut> {
  const source = globeSource("blue-marble");
  const plan = planGroundCut(box, (source.levels ?? 1) - 1);
  const tiles: (TilePixels | undefined)[] = [];
  let missing = 0;
  for (const { tile } of plan.parts) {
    const url = source.path
      .replace("{z}", String(tile.z))
      .replace("{x}", String(tile.x))
      .replace("{y}", String(tile.y));
    let pixels: TilePixels | undefined;
    try {
      pixels = await read(url);
      // Another size is the source's: no new load brings it, so it is
      // unknown but not missing.
      if (pixels.size !== TILE_PX) pixels = undefined;
    } catch (error) {
      // A 404 means the host does not serve this file, and asking again will
      // not change it: it stays unknown but is not counted, so the follower
      // does not reload the box for it.
      if (!isFinalTileMissing(error)) missing++;
      // eslint-disable-next-line no-console -- the only trace of a plain patch
      console.warn("A satellite tile under the city is missing:", error);
    }
    tiles.push(pixels);
  }
  return { texture: cutTexture(plan, tiles), box: plan.box, missing };
}

/** Keeps the cut of the box a page stands on. */
export interface GroundCutFollower {
  /** Loads the cut of `box` unless it is the one held or on its way. */
  follow(box: GeoBox): void;
  dispose(): void;
}

/**
 * Calls `onCut` with each new cut, after which the one before is freed, and
 * with undefined on `dispose`. A box that another overtook is dropped. A cut
 * with a missing tile stays until a load of the same box brings a fuller one.
 */
export function createGroundCutFollower(
  onCut: (cut: GroundCut | undefined) => void,
  load: (box: GeoBox) => Promise<GroundCut> = loadGroundCut,
): GroundCutFollower {
  let wanted: GeoBox | undefined;
  let held: GroundCut | undefined;
  /** The box `held` was loaded for. */
  let heldFor: GeoBox | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const take = (next: GroundCut | undefined) => {
    const before = held;
    held = next;
    onCut(next);
    before?.texture.dispose();
  };
  const ask = (asked: GeoBox, waitMs: number) => {
    load(asked).then(
      (cut) => {
        if (wanted !== asked) {
          cut.texture.dispose();
          return;
        }
        if (heldFor !== asked || cut.missing < (held?.missing ?? Infinity)) {
          heldFor = asked;
          take(cut);
        } else {
          cut.texture.dispose();
        }
        if (cut.missing === 0) return;
        timer = setTimeout(() => {
          ask(asked, Math.min(GROUND_CUT_RETRY.maxMs, waitMs * 2));
        }, waitMs);
      },
      (error: unknown) => {
        // eslint-disable-next-line no-console -- the only trace of a plain city ground
        console.warn("No satellite picture under the city:", error);
        // The held one belongs to the box before.
        if (wanted === asked) take(undefined);
      },
    );
  };
  return {
    follow(box) {
      if (
        wanted !== undefined &&
        wanted.west === box.west &&
        wanted.south === box.south &&
        wanted.east === box.east &&
        wanted.north === box.north
      ) {
        return;
      }
      // A copy, so each load is its own even when a caller reuses a box.
      const asked = { ...box };
      wanted = asked;
      clearTimeout(timer);
      ask(asked, GROUND_CUT_RETRY.firstMs);
    },
    dispose() {
      wanted = undefined;
      clearTimeout(timer);
      take(undefined);
    },
  };
}
