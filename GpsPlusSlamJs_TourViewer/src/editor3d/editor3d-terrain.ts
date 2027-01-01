/**
 * The 3D editor's ground: the globe's relief carrier on Mapterhorn's
 * heights, drawn with the imagery and look the globe view gives it, with
 * the OpenStreetMap map on it near the camera, and the credits both need.
 *
 * The map's gate is the editor's, not the flight's. Measured on the
 * editor's start view, top view and farthest zoom over the sample tour's
 * square (2026-10-22): with the flight's limits (off above 200 m over the
 * ground, a 300 m fade) none of those views drew any map; with the map off
 * only above 1250 m (on again below 1125 m; opened since, below), faded
 * out at 1600 m and asked for at z15 and finer, every one did, at 23-83
 * requests a view, never near the 150 a minute ceiling. The far map now
 * reaches 2400 m at z14 (one zoom coarser): over 1100 m views it covers
 * 0.78-1.00 of the drawn ground instead of 0.58-0.87, for about 11 %
 * more requests on a desktop (measured 2026-10-26, see the sidecar). A
 * fade below about 1300 m loses the farthest view. The flight's speed limits are
 * opened: an editor's camera jumps across the place as it orbits, and the
 * map would blank in an ordinary turn. The height limit is opened too
 * (measured 2026-10-25, see the sidecar): the orbit keeps the camera
 * within 1100 m of its centre, so the fade's reach already bounds what is
 * asked for, and the 1250 m line switched the whole map off at the top
 * view over a valley (over 400 m hills; never over 150 m ones).
 *
 * @see editor3d-terrain.ts.md
 */
import * as THREE from "three";

import {
  createGlobeOsmOverlay,
  createGlobeTerrain,
  mapterhornRelief,
  reliefCredits,
  reliefTerrainOptions,
  type GlobeOsmOverlay,
  type GlobeTerrain,
  type OsmGainMode,
  type OsmGateLimits,
  type ReliefDeviceClass,
} from "gps-plus-slam-globe/editor";
import {
  OSM_TILE_ATTRIBUTION,
  OSM_TILE_MAX_ZOOM,
  OSM_TILE_URL,
} from "gps-plus-slam-app-framework/utils/osm-tiles";
import {
  MAPTERHORN_ATTRIBUTION,
  MAPTERHORN_URL_TEMPLATE,
} from "osm-h3/elevation/terrarium";

import { GLOBE_SWITCH } from "../editor/globe-switch.js";

/** The relief's mesh level near the camera: about 6.5 m between vertices,
 *  fine enough for the map's z15 and finer. */
export const EDITOR_MESH_LEVEL = 17;

/** The map's gate for the editor (see the module comment). */
export const EDITOR_OSM_LIMITS: Readonly<OsmGateLimits> = Object.freeze({
  minZoom: 14,
  maxAboveGroundM: Number.POSITIVE_INFINITY,
  onBelowAboveGroundM: Number.POSITIVE_INFINITY,
  maxSpeedMps: Number.POSITIVE_INFINITY,
  onBelowSpeedMps: Number.POSITIVE_INFINITY,
});

/** Where the map has faded out, and how far it is asked for (m). */
export const EDITOR_OSM_FADE_M = 2400;

/**
 * Where that fade starts, as a share of it. The map is about 2.4 times as
 * bright as the ground around it, so a narrow fade arrives as a sudden
 * bright disc in a descent; see the sidecar.
 */
export const EDITOR_OSM_FADE_START_SHARE = 0.2;

/** Water on the street map's tiles, sRGB. */
const OSM_WATER = 0xaad3df;

/**
 * The street map's water as the relief shows it, darkened by `gain` as the map
 * itself is (`patchOsmFade` in the Globe package), and where the map fades out:
 * what a city's water ends on.
 */
export function editorMapWater(
  gain: number,
  mode: OsmGainMode,
): {
  readonly paint: THREE.Color;
  readonly fromM: number;
  readonly toM: number;
} {
  const paint = new THREE.Color(OSM_WATER);
  const luma = 0.2126 * paint.r + 0.7152 * paint.g + 0.0722 * paint.b;
  const share = mode === "flat" ? gain : gain / (gain + (1 - gain) * luma);
  return {
    paint: paint.multiplyScalar(share),
    fromM: EDITOR_OSM_FADE_M * EDITOR_OSM_FADE_START_SHARE,
    toM: EDITOR_OSM_FADE_M,
  };
}

/**
 * Released map regions kept in memory, by relief device class: about
 * 512 KiB each outside the relief's budget, the globe's 64 (about 32 MiB)
 * on a phone too. A phone has a quarter of a desktop's relief budget, but
 * with 32 a minute of orbiting filled the request ceiling with regions
 * asked for again (see the sidecar for the measurement); a measurement on
 * a phone showing the memory is not there would lower it.
 */
const EDITOR_OSM_KEEP: Readonly<Record<ReliefDeviceClass, number>> =
  Object.freeze({ phone: 64, desktop: 64 });

/** One credit line: its short name, its full text and its link (the
 *  globe's credit shape). */
export type EditorCredit = ReturnType<typeof reliefCredits>[number];

/** What the relief is drawn with. */
type ReliefLook = Parameters<typeof createGlobeTerrain>[0];

/** The editor's ground, ready to be added to a scene and updated. */
export interface EditorTerrain {
  readonly terrain: GlobeTerrain;
  readonly osm: GlobeOsmOverlay;
  /** The heights' sources, then the map's. */
  readonly credits: readonly EditorCredit[];
  /** The relief's height source (its `{z}/{x}/{y}` template, the zoom it
   *  covers the planet at and the deepest it draws where the source has
   *  it): what the buildings stand on, so they meet the drawn ground. */
  readonly heights: {
    readonly url: string;
    readonly globalZoom: number;
    readonly maxZoom: number;
  };
  /** The drawn ground (m over the ellipsoid) at a latitude and longitude
   *  in radians, null where none is loaded. */
  groundAt(latRad: number, lonRad: number): number | null;
  /** Each frame: the tiles and the map, for `camera` (world space). */
  update(
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer,
    nowMs: number,
  ): void;
  dispose(): void;
}

const cameraLocal = new THREE.Vector3();
const resolution = new THREE.Vector2();

/**
 * The editor's ground, left in ECEF for its parent to place (the globe
 * view's Earth-centred group): the relief (Mapterhorn, mesh level 17, the
 * device's budget) with the OSM map attached at once, before any tile
 * loads (a map attached to a relief already loaded asked the library for
 * levels it could not give yet), enabled, under the editor's gate.
 */
export function createEditorTerrain(input: {
  readonly renderer: THREE.WebGLRenderer;
  readonly device: ReliefDeviceClass;
  /**
   * The relief's imagery and template. The globe view gives the globe's
   * own (`createGlobeImagery`, `globe.template`) so the ground keeps its
   * look where the relief takes over; this module never imports them
   * (only the globe view's chunk may carry the whole-Earth imagery).
   */
  readonly imagery: ReliefLook["imagery"];
  readonly template: ReliefLook["template"];
  /** The map's darkening gain (the link's `osmGain`; its default where
   *  not given). */
  readonly osmGain?: number;
  /** How the gain darkens (the link's `osmGainMode`; flat where not
   *  given). */
  readonly osmGainMode?: OsmGainMode;
}): EditorTerrain {
  const source = mapterhornRelief({
    url: MAPTERHORN_URL_TEMPLATE,
    attribution: MAPTERHORN_ATTRIBUTION,
  });
  const terrain = createGlobeTerrain({
    ...reliefTerrainOptions(source, input.device),
    imagery: input.imagery,
    template: input.template,
    heightScale: 1,
    meshMaxLevel: EDITOR_MESH_LEVEL,
  });
  const group = terrain.tiles.group;
  group.updateMatrixWorld(true);
  const osm = createGlobeOsmOverlay({
    url: OSM_TILE_URL,
    attribution: OSM_TILE_ATTRIBUTION,
    maxZoom: OSM_TILE_MAX_ZOOM,
    renderer: input.renderer,
    fadeM: EDITOR_OSM_FADE_M,
    fadeStartShare: EDITOR_OSM_FADE_START_SHARE,
    limits: EDITOR_OSM_LIMITS,
    keep: EDITOR_OSM_KEEP[input.device],
    gain: input.osmGain ?? GLOBE_SWITCH.osmGain.fallback,
    gainMode: input.osmGainMode ?? GLOBE_SWITCH.osmGainMode.fallback,
  });
  osm.attach(terrain);
  osm.setEnabled(true);
  const groundAt = (latRad: number, lonRad: number) =>
    terrain.plugin.sampleCartographicElevation(latRad, lonRad);
  return {
    terrain,
    osm,
    credits: [...reliefCredits(source), osm.credit],
    heights: {
      url: source.url,
      globalZoom: source.globalZoom,
      maxZoom: source.maxZoom,
    },
    groundAt,
    update(camera, renderer, nowMs) {
      group.updateMatrixWorld(true);
      group.worldToLocal(cameraLocal.copy(camera.position));
      const at = terrain.tiles.ellipsoid.getPositionToCartographic(
        cameraLocal,
        {},
      );
      const ground = groundAt(at.lat, at.lon);
      osm.update({
        position: camera.position,
        aboveGroundM: ground === null ? Number.NaN : at.height - ground,
        // The speed limits are open (see EDITOR_OSM_LIMITS).
        speedMps: 0,
        nowMs,
      });
      terrain.tiles.setCamera(camera);
      renderer.getDrawingBufferSize(resolution);
      terrain.tiles.setResolution(camera, resolution.x, resolution.y);
      terrain.tiles.update();
    },
    dispose() {
      // Disposes the tiles and their plugins, the map's included.
      terrain.dispose();
    },
  };
}
