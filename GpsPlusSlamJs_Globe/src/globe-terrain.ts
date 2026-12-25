/**
 * The globe's relief carrier, prepared: the tile library's own terrain
 * tiles (`TerrariumMeshPlugin`) carrying the globe's imagery and look.
 * Three fixes for what a first spike measured:
 *
 * - heights uploaded as half float (R16F), which WebGL2 filters linearly
 *   on every device; as shipped (32-bit float, linear) they read 0 m where
 *   OES_texture_float_linear is missing;
 * - the globe's surface shading on the terrain tiles (the globe's patched
 *   MeshStandardMaterial, the library's displacement and bump kept);
 * - the imagery taken at the right place: the library asks the overlay
 *   with a Web Mercator range (Terrarium's tiling) while the globe's
 *   imagery is plate carree, so the range is converted, and the imagery UV
 *   is computed per vertex from the geodetic normal (a linear map across a
 *   Mercator tile is 15 km off at level 5 and 860 km at level 2).
 *
 * @see globe-terrain.ts.md
 */
import * as THREE from "three";
import {
  DownloadPriorityQueue,
  LRUCache,
  PriorityQueue,
  TilesRenderer,
} from "3d-tiles-renderer";
import * as plugins from "3d-tiles-renderer/plugins";

import {
  DETAIL_DECLARATIONS,
  DETAIL_FRAGMENT,
  type GlobeDetailGrid,
  type GlobeDetailUniforms,
  createGlobeDetailUniforms,
  setGlobeDetail,
} from "./globe-detail.js";
import { litCopy, tileMeshes } from "./globe-tile-meshes.js";
import {
  type HeightKeeper,
  installHeightKeeper,
} from "./globe-height-keeper.js";
import {
  installLazyHeightScale,
  type LazyHeightScale,
} from "./globe-lazy-height-scale.js";
import {
  type ReliefCacheBudget,
  type ReliefCacheState,
  type ReliefDeviceClass,
  checkReliefCacheBudget,
  reliefCacheBudget,
  watchReliefCache,
} from "./globe-relief-cache.js";
import { lowTileMark, patchReliefWater } from "./globe-relief-water.js";
import { installReliefFallback } from "./globe-relief-fallback.js";
import { forgetFailedGrids } from "./globe-relief-retry.js";
import { createMaterialRetirer } from "./globe-warm-material.js";

export const GLOBE_TERRAIN = Object.freeze({
  /** The program key shared by every terrain tile's lit material. */
  programKey: "globe-terrain-lit",
  /**
   * The finest Terrarium zoom the relief loads (its default `maxZoom`). The
   * globe's city samples its heights at this zoom from the same source, so
   * the city and the relief read the same numbers; the lab passes it to
   * the city's worker.
   */
  maxZoom: 12,
  /**
   * The height tiles' size in pixels by default (AWS Terrarium's). A
   * source with another size passes `tileDimension` (Mapterhorn: 512);
   * a power of two from 1 to `maxTileDimension`, as XYZ tiles are.
   */
  tileDimension: 256,
  maxTileDimension: 4096,
  /**
   * The deepest relief tree level `meshMaxLevel` may ask for: 24 is about
   * 5 cm between vertices at the equator, far past any height source.
   */
  maxMeshLevel: 24,
  /**
   * The tiles' error target, picked by the look on real heights over the
   * Alps: 2 draws what the library's default 1 draws (mean 0.12 levels,
   * 95th percentile 0 at 30 km) for 9.9 MiB of heights a phone descent
   * against 11.5; 4 (7.7 MiB) differs by 42 levels.
   */
  errorTarget: 2,
  /**
   * The decoded heights kept past their tiles (`globe-height-keeper.ts`): a
   * source grid is 258 x 258 floats, about 266 KB, so this keeps about 60 of
   * them, a descent's worth.
   */
  keepHeightsBytes: 16 * 1024 * 1024,
  /** One half-float step at `heightM` (10 mantissa bits). */
  halfFloatStepM: (heightM: number): number =>
    heightM === 0 ? 0 : 2 ** (Math.floor(Math.log2(Math.abs(heightM))) - 10),
});

/** A range [west, south, east, north], normalised 0-1 (0 = south). */
export type NormalizedRange = readonly number[];

const isRange = (r: readonly number[]): boolean =>
  r.length === 4 &&
  r.every((v) => Number.isFinite(v)) &&
  r[0]! <= r[2]! &&
  r[1]! <= r[3]!;

/** Latitude (radians) of a normalised Web Mercator y (0 south, 1 north). */
const mercatorLatitude = (y: number): number =>
  2 * Math.atan(Math.exp((y - 0.5) * 2 * Math.PI)) - Math.PI / 2;

/**
 * A range normalised in Web Mercator (the terrain tiling's) as the same
 * box normalised in plate carree (the imagery's): longitude unchanged,
 * latitude through the Mercator inverse. RangeError for anything but four
 * finite numbers in order.
 */
export function mercatorToGeographicRange(range: NormalizedRange): number[] {
  if (!isRange(range)) {
    throw new RangeError(
      `a range must be four finite numbers west <= east, south <= north, got ${range.join(", ")}`,
    );
  }
  const toY = (y: number) => (mercatorLatitude(y) + Math.PI / 2) / Math.PI;
  return [range[0]!, toY(range[1]!), range[2]!, toY(range[3]!)];
}

/** What the terrain plugin uses of an imagery overlay. */
export interface TerrainImagery {
  readonly tiling: unknown;
  init(): Promise<unknown>;
  calculateLevel?(range: number[]): number;
  hasContent(range: number[], level: number): boolean;
  lockTexture(range: number[], level: number): Promise<unknown>;
  getTexture(range: number[], level: number): THREE.Texture;
  releaseTexture(range: number[], level: number): void;
}

/**
 * The plate-carree `imagery` as the terrain plugin needs it: every range
 * the plugin passes (normalised in its Web Mercator tiling) converted, and
 * the level the imagery itself picks for that range (the plugin passes the
 * terrain tile's level, up to 14, against the imagery's 0-5).
 */
export function geographicOverlay(imagery: TerrainImagery): TerrainImagery {
  // The projection is known once the imagery has initialised (the library
  // reports "none" before), so it is checked there.
  const checkProjection = () => {
    const scheme = (
      imagery.tiling as { projection?: { scheme?: string } } | null
    )?.projection?.scheme;
    if (scheme !== undefined && !GEOGRAPHIC_SCHEMES.has(scheme)) {
      throw new RangeError(
        `the terrain's imagery must be plate carree (EPSG:4326), got ${scheme}`,
      );
    }
  };
  const convert = (range: number[]) => {
    const g = mercatorToGeographicRange(range);
    const tiling = imagery.tiling as { maxLevel?: number } | null;
    const level = imagery.calculateLevel
      ? imagery.calculateLevel(g)
      : (tiling?.maxLevel ?? 0);
    return { g, level };
  };
  return {
    get tiling() {
      return imagery.tiling;
    },
    init: async () => {
      await imagery.init();
      checkProjection();
    },
    hasContent(range) {
      const { g, level } = convert(range);
      return imagery.hasContent(g, level);
    },
    lockTexture(range) {
      const { g, level } = convert(range);
      return imagery.lockTexture(g, level);
    },
    getTexture(range) {
      const { g, level } = convert(range);
      return imagery.getTexture(g, level);
    },
    releaseTexture(range) {
      const { g, level } = convert(range);
      imagery.releaseTexture(g, level);
    },
  };
}

/**
 * Uploads a 32-bit float height texture as R16F (a step of 0.5 m at
 * 1,000 m, 2 m at 4,000 m, 8 m at 8,848 m), which WebGL2 filters linearly
 * without OES_texture_float_linear. Heights are kept as metres, not offset
 * by 4,000 m: the library refills each grid's border from its neighbours
 * in place, which an offset copy would miss. Other textures are left.
 */
export function useHalfFloatHeights(texture: THREE.Texture): void {
  if (texture.type !== THREE.FloatType || texture.internalFormat === "R16F") {
    return;
  }
  texture.internalFormat = "R16F";
  texture.needsUpdate = true;
}

/** The projections the range conversion targets (plate carree). */
const GEOGRAPHIC_SCHEMES: ReadonlySet<string> = new Set([
  "EPSG:4326",
  "CRS:84",
]);

/** The Web Mercator latitude limit, radians (85.0511 degrees). */
const MERCATOR_LIMIT = 2 * Math.atan(Math.exp(Math.PI)) - Math.PI / 2;

/** A tile's box in radians, from its geodetic normals. */
export interface GeographicBounds {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/**
 * The latitude and longitude box (radians) of a terrain tile, from the
 * geodetic normals the library writes per vertex (skirts repeat the
 * perimeter's). RangeError without normals.
 */
export function tileGeographicBounds(
  geometry: THREE.BufferGeometry,
): GeographicBounds {
  const normal = geometry.getAttribute("normal");
  if (!normal || normal.count === 0) {
    throw new RangeError("a terrain tile needs normals for its bounds");
  }
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (let i = 0; i < normal.count; i++) {
    const x = normal.getX(i);
    const y = normal.getY(i);
    const z = normal.getZ(i);
    const len = Math.hypot(x, y, z);
    const lat = Math.asin(Math.max(-1, Math.min(1, z / len)));
    const lon = Math.atan2(y, x);
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  // The library snaps its pole rows to 90 degrees; the imagery it asked
  // for ends at the Web Mercator limit.
  return {
    west,
    south: Math.max(south, -MERCATOR_LIMIT),
    east,
    north: Math.min(north, MERCATOR_LIMIT),
  };
}

/**
 * The imagery's UV per vertex from the geodetic normal, over the tile's
 * box: exact at every vertex, where the library's linear map across a Web
 * Mercator tile is not. The texture is the overlay's composed image of
 * that box, north at its top (flipY), so v runs south to north.
 */
const GEO_UV_VERTEX = /* glsl */ `
#ifdef USE_MAP
{
  vec3 gn = normalize( normal );
  float lat = asin( clamp( gn.z, -1.0, 1.0 ) );
  float lon = atan( gn.y, gn.x );
  vMapUv = clamp( vec2(
    ( lon - uTerrainGeoBounds.x ) / max( uTerrainGeoBounds.z - uTerrainGeoBounds.x, 1e-9 ),
    ( lat - uTerrainGeoBounds.y ) / max( uTerrainGeoBounds.w - uTerrainGeoBounds.y, 1e-9 )
  ), 0.0, 1.0 );
}
#endif`;

/**
 * The displacement with heights below 0 drawn as 0: exaggerated sea
 * floors would sink 10-15 km under the water's imagery at E 3, so the sea
 * keeps the globe's surface and colour.
 */
const SEA_CLAMPED_DISPLACEMENT = /* glsl */ `
#ifdef USE_DISPLACEMENTMAP
transformed += normalize( objectNormal ) * ( max( texture2D( displacementMap, vDisplacementMapUv ).x, 0.0 ) * displacementScale + displacementBias );
#endif`;

/** The detail's geodetic normal, as the globe's surface hook declares it. */
const GEO_NORMAL_VARYING = "\nvarying vec3 vGeoNormal;";

/** `source` with `code` for `anchor`, which must occur exactly once. */
function instead(source: string, anchor: string, code: string): string {
  const parts = source.split(anchor);
  if (parts.length !== 2) {
    throw new Error(
      `globe terrain: "${anchor}" occurs ${parts.length - 1} times in the shader, expected once`,
    );
  }
  return `${parts[0]}${code}${parts[1]}`;
}

/** `source` with `code` after `anchor`, which must occur exactly once. */
function after(source: string, anchor: string, code: string): string {
  return instead(source, anchor, `${anchor}${code}`);
}

/**
 * `fragmentShader` with the heights that the tile library's bump code reads
 * below 0 shaded as 0. Throws, naming the library, when it finds none of
 * those reads or cannot clamp them all.
 */
function seaClampedBump(fragmentShader: string): string {
  // `textureSize( bumpMap, 0 )` asks for the size and reads no height.
  const reads =
    fragmentShader.match(/texture(?!Size\b)\w*\s*\(\s*bumpMap\b/g) ?? [];
  let clamped = 0;
  const code = fragmentShader.replace(
    /texture2D\( bumpMap, ([^)]*) \)\.x/g,
    (_, at: string) => {
      clamped++;
      return `max( texture2D( bumpMap, ${at} ).x, 0.0 )`;
    },
  );
  if (clamped === 0 || clamped !== reads.length) {
    throw new Error(
      `globe terrain: the bump code of 3d-tiles-renderer has changed: ${clamped} of its ${reads.length} height reads match the pattern that clamps them at 0`,
    );
  }
  return code;
}

/**
 * A lit copy of the globe's `template` for one terrain tile: the tile's
 * own imagery, displacement and bump maps and scales, the library's
 * compile hook (its bump chunk) and the template's (the globe's look),
 * the imagery UV from the geodetic normal over `bounds`, and the relief's
 * side of the altitude band's dither (`GLOBE_FADE_SIDE` 1). With `detail`
 * (the uniforms every tile shares), the detail factor (`globe-detail.ts`)
 * multiplies the imagery right after the map is read. An anchor missing
 * from the shader throws at compile, naming it; so does bump code of the
 * library that this module no longer recognises.
 */
export function litTerrainMaterial(
  template: THREE.MeshStandardMaterial,
  own: THREE.Material & {
    map?: THREE.Texture | null;
    displacementMap?: THREE.Texture | null;
    displacementScale?: number;
    bumpMap?: THREE.Texture | null;
    bumpScale?: number;
  },
  bounds: GeographicBounds,
  detail?: GlobeDetailUniforms,
): THREE.MeshStandardMaterial {
  const lit = litCopy(template);
  const geoBounds = {
    value: new THREE.Vector4(
      bounds.west,
      bounds.south,
      bounds.east,
      bounds.north,
    ),
  };
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const terrainHook = own.onBeforeCompile;
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const globeHook = lit.onBeforeCompile;
  lit.onBeforeCompile = (shader, renderer) => {
    terrainHook.call(own, shader, renderer);
    globeHook.call(template, shader, renderer);
    shader.uniforms.uTerrainGeoBounds = geoBounds;
    shader.vertexShader = instead(
      after(
        after(
          shader.vertexShader,
          "#include <common>",
          "\nuniform vec4 uTerrainGeoBounds;",
        ),
        "#include <uv_vertex>",
        GEO_UV_VERTEX,
      ),
      "#include <displacementmap_vertex>",
      SEA_CLAMPED_DISPLACEMENT,
    );
    if (lit.bumpMap) {
      shader.fragmentShader = seaClampedBump(shader.fragmentShader);
      patchReliefWater(shader, lowTileMark(lit.bumpMap, bounds));
    }
    if (detail) {
      Object.assign(shader.uniforms, detail);
      // The detail reads the geodetic normal the globe's surface hook
      // declares; under a template without that hook (an app's own plain
      // ground) the relief declares it itself, the same way: the object
      // normal is the ellipsoid's (`globe-surface-material.ts`).
      if (!shader.fragmentShader.includes(GEO_NORMAL_VARYING)) {
        shader.vertexShader = after(
          after(shader.vertexShader, "#include <common>", GEO_NORMAL_VARYING),
          "#include <beginnormal_vertex>",
          "\nvGeoNormal = objectNormal;",
        );
        shader.fragmentShader = after(
          shader.fragmentShader,
          "#include <common>",
          GEO_NORMAL_VARYING,
        );
      }
      let fs = shader.fragmentShader;
      fs = after(fs, "#include <common>", DETAIL_DECLARATIONS);
      fs = after(fs, "#include <map_fragment>", DETAIL_FRAGMENT);
      shader.fragmentShader = fs;
    }
    shader.fragmentShader = `#define GLOBE_FADE_SIDE 1\n${shader.fragmentShader}`;
  };
  lit.customProgramCacheKey = () => GLOBE_TERRAIN.programKey;
  // The tile's defines too: an image overlay plugin's hook declares its
  // layers under `LAYER_COUNT`, a define on the material; without it the
  // shader does not compile and the relief vanishes. A copy of its own: the
  // plugin writes later layer changes to the material the mesh wears, this
  // one. Defines are part of three's program key, so the shared key above
  // still tells the programs apart.
  lit.defines = { ...lit.defines, ...own.defines };
  lit.map = own.map ?? null;
  lit.displacementMap = own.displacementMap ?? null;
  lit.displacementScale = own.displacementScale ?? 1;
  lit.bumpMap = own.bumpMap ?? null;
  lit.bumpScale = own.bumpScale ?? 1;
  return lit;
}

/** What this module uses of the library's TerrariumMeshPlugin (untyped in 0.5.3). */
interface TerrariumMeshPluginInstance {
  heightScale: number;
  /**
   * The drawn height (m, the height scale applied) at a geodetic latitude
   * and longitude (radians) from the finest loaded height tile, or null
   * where none is loaded: the per-frame clearance reads it.
   */
  sampleCartographicElevation(lat: number, lon: number): number | null;
}

/** The plugin's private state `finestElevationAt` reads (0.5.3). */
interface FinestInternals {
  _maxSourceLevel?: unknown;
  _tiling?: {
    projection: {
      isCartographic?: boolean;
      fromCartographicToNormalized(
        lon: number,
        lat: number,
        target: [number, number],
      ): [number, number];
    };
    getTileAtPoint(
      nx: number,
      ny: number,
      level: number,
      normalized: boolean,
    ): [number, number];
  } | null;
  _gridCache: { get(x: number, y: number, level: number): unknown };
}

/**
 * Whether the plugin's finest source level holds the heights at a place
 * (the plugin's own walk, at that level only); false where its private
 * state is not as 0.5.3 has it (a library change), never a throw.
 */
function finestGridLoaded(p: FinestInternals, lat: number, lon: number) {
  const level = p._maxSourceLevel;
  const tiling = p._tiling;
  if (
    typeof level !== "number" ||
    level < 0 ||
    !tiling?.projection.isCartographic
  ) {
    return false;
  }
  try {
    const [nx, ny] = tiling.projection.fromCartographicToNormalized(
      lon,
      lat,
      [0, 0],
    );
    const [x, y] = tiling.getTileAtPoint(nx, ny, level, true);
    const grid = p._gridCache.get(x, y, level);
    return Boolean(grid) && !(grid instanceof Promise);
  } catch {
    return false;
  }
}

/**
 * The drawn height (m, the height scale applied) at a geodetic latitude and
 * longitude (radians) from the relief's FINEST source level only (z12, the
 * landing's own read), or null where that tile's heights are not loaded.
 * The plugin's own `sampleCartographicElevation` falls back to coarser
 * levels, whose heights in the Alps differ by hundreds of metres: a landing
 * revised by them would replan for nothing, then again. Reads the plugin's
 * private tiling and grid cache (as `globe-height-keeper.ts` does); null if
 * they are not there (a library change), so the landing is then never
 * revised.
 */
export function finestElevationAt(
  plugin: TerrariumMeshPluginInstance,
  lat: number,
  lon: number,
): number | null {
  return finestGridLoaded(plugin as unknown as FinestInternals, lat, lon)
    ? plugin.sampleCartographicElevation(lat, lon)
    : null;
}

type TerrariumMeshPluginConstructor = new (options: {
  url: string;
  maxZoom?: number;
  tileDimension?: number;
  overlay?: TerrainImagery;
  applyOverlayTexture?: boolean;
  heightScale?: number;
}) => TerrariumMeshPluginInstance;

const terrariumRuntime: unknown = (plugins as Record<string, unknown>)[
  "TerrariumMeshPlugin"
];

const isTileDimension = (n: number): boolean =>
  Number.isInteger(n) &&
  n >= 1 &&
  n <= GLOBE_TERRAIN.maxTileDimension &&
  (n & (n - 1)) === 0;

/** `createGlobeTerrain`'s refusals (RangeError), in one place. */
function checkTerrainOptions(
  url: string,
  heightScale: number,
  tileDimension: number,
  meshMaxLevel: number | undefined,
): void {
  if (typeof url !== "string" || url.length === 0) {
    throw new RangeError("the terrain needs a tile url");
  }
  if (!(heightScale >= 0 && Number.isFinite(heightScale))) {
    throw new RangeError(
      `the height scale must be finite and >= 0, got ${heightScale}`,
    );
  }
  if (!isTileDimension(tileDimension)) {
    throw new RangeError(
      `the tile size must be a power of two from 1 to ${GLOBE_TERRAIN.maxTileDimension} px, got ${tileDimension}`,
    );
  }
  if (
    meshMaxLevel !== undefined &&
    !(
      Number.isInteger(meshMaxLevel) &&
      meshMaxLevel >= 0 &&
      meshMaxLevel <= GLOBE_TERRAIN.maxMeshLevel
    )
  ) {
    throw new RangeError(
      `the mesh level must be an integer from 0 to ${GLOBE_TERRAIN.maxMeshLevel}, got ${meshMaxLevel}`,
    );
  }
}

/**
 * `overlay` with its tiling's `maxLevel` raised to at least `level`: the
 * library's terrain plugin builds its tree to the overlay tiling's
 * `maxLevel` when that is deeper than its own source levels (read once,
 * in its root load), so the relief's mesh refines to `level` near the
 * camera. Everything else is the overlay's own.
 */
function deeperTree(overlay: TerrainImagery, level: number): TerrainImagery {
  return {
    get tiling() {
      const tiling = overlay.tiling as { maxLevel?: number } | null;
      return Object.create(tiling ?? null, {
        maxLevel: { value: Math.max(tiling?.maxLevel ?? 0, level) },
      }) as unknown;
    },
    init: () => overlay.init(),
    hasContent: (range, l) => overlay.hasContent(range, l),
    lockTexture: (range, l) => overlay.lockTexture(range, l),
    getTexture: (range, l) => overlay.getTexture(range, l),
    releaseTexture: (range, l) => overlay.releaseTexture(range, l),
  };
}

/** The relief carrier, as `createGlobeTerrain` returns it. */
export interface GlobeTerrain {
  readonly tiles: TilesRenderer;
  readonly plugin: TerrariumMeshPluginInstance;
  /** The detail colour's uniforms, shared by every tile (off until set). */
  readonly detail: GlobeDetailUniforms;
  /** Sets the detail grid at `centre` (`setGlobeDetail`), or null for none. */
  setDetail(
    grid: GlobeDetailGrid | null,
    centre: { lat: number; lng: number },
  ): void;
  /** How many loaded tiles carry the globe's lit material now. */
  litTiles(): number;
  /** The deferred height-scale refresh's counters (`installLazyHeightScale`). */
  heightScaleStats(): ReturnType<LazyHeightScale["stats"]>;
  /** The kept heights' counters (`installHeightKeeper`). */
  heightKeeperStats(): ReturnType<HeightKeeper["stats"]>;
  /**
   * The fallback's counters (`installReliefFallback`): tiles its source
   * answered 404 for and drew from their nearest ancestor, and tiles that
   * failed; null without `ancestorFallback`.
   */
  reliefFallback(): { fallbacks: number; failures: number } | null;
  /**
   * The relief cache now: bytes used and allowed, and whether it is full
   * and turning tiles away (`watchReliefCache`): a stalled cache stops
   * the relief refining, with nothing else on the page saying so.
   */
  reliefCache(): ReliefCacheState;
  dispose(): void;
}

/**
 * The relief cache's budget: the app's own, else the device's for the
 * tile size. The device class is checked either way, so a missing one is
 * caught before an app's own budget hides it. RangeError for a bad budget
 * or device class.
 */
function terrainCacheBudget(
  tileDimension: number,
  device: ReliefDeviceClass,
  own: ReliefCacheBudget | undefined,
): ReliefCacheBudget {
  const deviceBudget = reliefCacheBudget(tileDimension, device);
  const budget = own ?? deviceBudget;
  checkReliefCacheBudget(budget);
  return budget;
}

/**
 * The library's terrain tiles (`TerrariumMeshPlugin` on `url`, Terrarium
 * encoded, up to `maxZoom`, tiles of `tileDimension` px) with the
 * plate-carree `imagery` through `geographicOverlay`, and on every tile
 * it loads: heights as R16F (`useHalfFloatHeights`) and the globe's lit
 * copy of `template` over the tile's box (`litTerrainMaterial`). The caller adds `tiles.group` to its
 * scene and calls `tiles.update()`. A height-scale step refreshes only the
 * bounding volumes that are read (`installLazyHeightScale`) unless
 * `lazyHeightScale` is false, which keeps the library's whole-tree step (the
 * before case of a frame-time comparison). The relief has a tile cache of
 * its own (the library's shared one, capped at the globe's 64 MB, filled
 * with both carriers in the altitude band and refused every request): `cache`
 * if given, else `reliefCacheBudget(tileDimension, device)`, so a 512 px source
 * gets a 512 px budget. `ancestorFallback` draws a tile the source answers
 * 404 for from its nearest ancestor (`installReliefFallback`). RangeError for
 * an empty url, a height scale that is not finite and >= 0, a tile size that
 * is not a power of two up to `GLOBE_TERRAIN.maxTileDimension`, a bad budget
 * or device class; Error if the library stops exporting the plugin.
 */
export function createGlobeTerrain(options: {
  url: string;
  imagery: TerrainImagery;
  template: THREE.MeshStandardMaterial;
  heightScale: number;
  maxZoom?: number;
  tileDimension?: number;
  lazyHeightScale?: boolean;
  keepHeightsBytes?: number;
  /** Who the default budget is for; required, never guessed. */
  device: ReliefDeviceClass;
  /** A budget of the app's own (the lab's setting) in place of the device's. */
  cache?: ReliefCacheBudget;
  ancestorFallback?: boolean;
  meshMaxLevel?: number;
}): GlobeTerrain {
  const {
    url,
    imagery,
    template,
    heightScale,
    maxZoom = GLOBE_TERRAIN.maxZoom,
    tileDimension = GLOBE_TERRAIN.tileDimension,
    lazyHeightScale: lazy = true,
    keepHeightsBytes = GLOBE_TERRAIN.keepHeightsBytes,
    device,
    cache: ownBudget,
    ancestorFallback = false,
    meshMaxLevel,
  } = options;
  checkTerrainOptions(url, heightScale, tileDimension, meshMaxLevel);
  const budget = terrainCacheBudget(tileDimension, device, ownBudget);
  if (typeof terrariumRuntime !== "function") {
    throw new Error(
      "3d-tiles-renderer no longer exports TerrariumMeshPlugin from its plugins entry",
    );
  }
  const Plugin = terrariumRuntime as TerrariumMeshPluginConstructor;
  const plugin = new Plugin({
    url,
    maxZoom,
    tileDimension,
    overlay:
      meshMaxLevel === undefined
        ? geographicOverlay(imagery)
        : deeperTree(geographicOverlay(imagery), meshMaxLevel),
    applyOverlayTexture: true,
    heightScale,
  });
  // Where the source answers 404, its nearest ancestor.
  const fallback = ancestorFallback
    ? installReliefFallback(
        plugin as unknown as Parameters<typeof installReliefFallback>[0],
        { tileDimension },
      )
    : null;
  const tiles = new TilesRenderer();
  const cache = new LRUCache();
  // The library's unload order (least recently used, deepest first).
  cache.unloadPriorityCallback = tiles.lruCache.unloadPriorityCallback;
  cache.maxBytesSize = budget.maxBytes;
  cache.minBytesSize = budget.minBytes;
  tiles.lruCache = cache;
  // Its refusals kept, so a full cache is seen (it stalled silently).
  const cacheWatch = watchReliefCache(
    tiles as unknown as Parameters<typeof watchReliefCache>[0],
  );
  // Its own queues too, with the library's limits and order: the shared
  // ones held a relief not updated outside the band in front of the
  // globe's tiles.
  const download = new DownloadPriorityQueue();
  download.maxJobsPerOrigin = tiles.downloadQueue.maxJobsPerOrigin;
  download.priorityCallback = tiles.downloadQueue.priorityCallback;
  const parse = new PriorityQueue();
  parse.maxJobs = tiles.parseQueue.maxJobs;
  parse.priorityCallback = tiles.parseQueue.priorityCallback;
  const nodes = new PriorityQueue();
  nodes.maxJobs = tiles.processNodeQueue.maxJobs;
  nodes.priorityCallback = tiles.processNodeQueue.priorityCallback;
  tiles.downloadQueue = download;
  tiles.parseQueue = parse;
  tiles.processNodeQueue = nodes;
  tiles.registerPlugin(plugin);
  // After the plugin: its init (TerrainRGBMeshPlugin) sets 1.
  tiles.errorTarget = GLOBE_TERRAIN.errorTarget;
  // An E step refreshes only the volumes that are read, not the whole tree
  // (globe-lazy-height-scale.ts).
  const lazyHeightScale = lazy ? installLazyHeightScale(tiles, plugin) : null;
  // A tile asked for again after a failure is fetched again.
  forgetFailedGrids(plugin);
  // A return into the band finds its decoded heights.
  const heightKeeper = installHeightKeeper(plugin, {
    maxBytes: keepHeightsBytes,
  });
  const owned = new Set<THREE.Material>();
  const detail = createGlobeDetailUniforms();
  // The last retired lit material stays alive, so the relief's program
  // survives a release of every tile (globe-warm-material.ts).
  const retirer = createMaterialRetirer();
  tiles.addEventListener("load-model", ({ scene }) => {
    for (const mesh of tileMeshes(scene)) {
      const own = mesh.material as THREE.MeshLambertMaterial;
      if (own.displacementMap) useHalfFloatHeights(own.displacementMap);
      const lit = litTerrainMaterial(
        template,
        own,
        tileGeographicBounds(mesh.geometry),
        detail,
      );
      owned.add(lit);
      mesh.material = lit;
    }
  });
  tiles.addEventListener("dispose-model", ({ scene }) => {
    for (const mesh of tileMeshes(scene)) {
      const lit = mesh.material;
      if (owned.delete(lit)) retirer.retire(lit);
    }
  });
  return {
    tiles,
    plugin,
    detail,
    setDetail: (grid, centre) => setGlobeDetail(detail, grid, centre),
    heightScaleStats: () =>
      lazyHeightScale?.stats() ?? {
        lastStepRefreshes: 0,
        deferredRefreshes: 0,
        scaleChanges: 0,
      },
    heightKeeperStats: () => heightKeeper.stats(),
    reliefCache: () => cacheWatch.state(),
    reliefFallback: () => fallback?.stats() ?? null,
    litTiles: () => owned.size,
    dispose() {
      cacheWatch.dispose();
      fallback?.dispose();
      heightKeeper.dispose();
      for (const lit of owned) lit.dispose();
      owned.clear();
      retirer.dispose();
      detail.uDetail.value.dispose();
      tiles.dispose();
    },
  };
}
