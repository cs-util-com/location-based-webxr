/**
 * The globe around the demo's city: the globe
 * package's view, relief, air and clouds on the demo's own renderer, with the
 * demo's scene drawn into the same frame and a hole in the globe's terrain
 * where the demo's ground lies. Heavy: only `world-trial.ts` gets it, once
 * the globe is wanted or a link will want it for certain.
 *
 * @see world-globe.ts.md
 */
import * as THREE from "three";
import type { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { solarPosition } from "gps-plus-slam-app-framework/geo/solar-position";
import {
  createGlobeImagery,
  createGlobeView,
  createGroundCutFollower,
  creditsFor,
  fairCloudOffsetRad,
  GIBS_ACKNOWLEDGEMENT,
  GLOBE_CLOUD_DRIFT_DEG_PER_S,
  GLOBE_CLOUD_DRIFT_LAW,
  GLOBE_INTRO,
  globeViewClouds,
  globeZoomOutLimitM,
  levelGroundLight,
  mountGlobeRelief,
  mountGlobeViewAir,
  resolveGlobeQuality,
  topLevelReady,
  type GlobeViewAir,
  type GlobeViewSettings,
} from "gps-plus-slam-globe/view";
import {
  createGlobeTerrain,
  ecefFromCityAt,
  mapterhornRelief,
  reliefCredits,
  reliefDeviceClass,
  reliefTerrainOptions,
  worldFromEcefAt,
} from "gps-plus-slam-globe/editor";
import { enuFrameAt, gridOffsets, type Heightfield, type LatLng } from "osm-h3";
import {
  MAPTERHORN_ATTRIBUTION,
  MAPTERHORN_URL_TEMPLATE,
} from "osm-h3/elevation/terrarium";
import { undoAll } from "gps-plus-slam-app-framework/utils/undo-all";

import type { AtmosphereRig } from "./atmosphere-rig.js";
import {
  createCutPlacer,
  feedGlobeGround,
  type GroundBase,
} from "./ground-base.js";
import type { CitySurroundings } from "./city-surroundings.js";
import type { CitySeason } from "./city-season.js";
import type { NightBase } from "./night-base.js";
import { cloudCoverShareAt } from "./world-cloud-veil.js";
import { WORLD_GROUND } from "./world-ground.js";
import {
  clipRangeM,
  cloudShadowShares,
  cloudShadowHeightM,
  globeReady,
  handedOver,
  holeHalfM,
  lookAtCentreShare,
  nearOverClouds,
  nearSceneShown,
  skirtPositions,
  WORLD_HAND_OVER,
  type WorldLevel,
  type WorldLoaded,
} from "./world-hand-over.js";
import { globeAirFrame, hazeShareAt, takeGlobeHaze } from "./world-haze.js";
import { createWorldHole } from "./world-hole.js";
import { createOverPlace } from "./world-over-place.js";
import { createWorldRelief } from "./world-relief.js";

/** What the globe needs of the demo's view (`BuildingView.setWorld`). */
export interface WorldParts {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: MapControls;
  readonly container: HTMLElement;
  readonly ground: THREE.Mesh;
  /** Its two materials: the lit one and the height ramp's. */
  readonly groundMaterials: {
    readonly lit: THREE.Material;
    readonly ramp: THREE.Material;
  };
  /** The ground's colour without any land use, packed sRGB. */
  readonly groundNeutral: () => number;
  /** The painted water's colour, packed sRGB. */
  readonly groundWater: () => number;
  /** The city's meshes. */
  readonly city: THREE.Object3D;
  readonly atmosphere: AtmosphereRig;
  readonly fog: THREE.Fog;
  readonly terrain: () => Heightfield | undefined;
}

export interface WorldCredit {
  readonly full: string;
  readonly href: string;
}

/** The globe as the trial drives it. */
export interface WorldGlobe {
  /**
   * One whole frame: sky, the demo's scene, the globe, clouds, air. Frames
   * that are not `shown` take turns with the near scene before and after the
   * clouds, so that both orders' shaders are there when the camera rises.
   * Below level 1 the relief loads but is not drawn; below level 2 the demo's
   * scene is left out, no hole is cut, and the place stands on the land that
   * is drawn.
   */
  frame(distanceM: number, shown: boolean, level: WorldLevel): void;
  /** What has loaded for the view of the last frame. */
  loaded(): WorldLoaded;
  /** Whether a frame at `level` can be shown whole. */
  ready(level: WorldLevel): boolean;
  /**
   * Draws the atmosphere's tables again at the next frames: frames that
   * only compiled (`world-compile-ahead.ts`) left them empty.
   */
  redrawTables(): void;
  /** The relief's few coarse tiles only, or its full detail (as created). */
  setCoarse(coarse: boolean): void;
  /** How far the controls may zoom out (camera to place, metres). */
  farthestM(): number;
  readonly credits: readonly WorldCredit[];
  readonly note: string;
  dispose(): void;
}

export interface WorldGlobeOptions {
  readonly parts: WorldParts;
  /** The place the demo's scene stands at. */
  readonly anchor: () => LatLng;
  /** The demo's instant, so both suns agree. */
  readonly sunMs: () => number;
  readonly coarsePointer: boolean;
  /** The base colour on the city's side; it follows the camera already. */
  readonly groundBase: GroundBase;
  /** The fog around the city, unless it is off. */
  readonly surroundings?: CitySurroundings | undefined;
  /** The base light at night, whose curve the land takes too, if any. */
  readonly nightBase?: NightBase | undefined;
  /** The year's look (`city-season.ts`), which the land around the city shares. */
  readonly season?: CitySeason | undefined;
  /** Today's satellite clouds (`clouds=live`); without, none are fetched. */
  readonly liveClouds?: boolean;
  /** The clouds' look before, to compare (`clouds3d=before`). */
  readonly cloudsBefore?: boolean;
  /** The browser was told to save data: the live picture comes at half size. */
  readonly savesData?: boolean;
}

const SETTINGS: GlobeViewSettings = Object.freeze({
  fovY: WORLD_HAND_OVER.globeFovDeg,
  worldFrame: 1,
  sky: 1,
  space: 0.1,
  holeColor: 0,
  cloudDrift: GLOBE_CLOUD_DRIFT_DEG_PER_S,
  cloudDriftFarKm: GLOBE_CLOUD_DRIFT_LAW.farM / 1000,
  cloudWindMps: GLOBE_CLOUD_DRIFT_LAW.windMps,
});

const DEG = Math.PI / 180;
const RELIEF_MESH_LEVEL = 17;
/** The light the clouds take from the ground: soft, or it reads as holes. */
const CLOUD_SHADOW = 0.25;
/** Out of every view: no fog covers. */
const NOWHERE_M = 1e12;
const DEMO_SKIES = ["atmosphere-sky", "fallback-sky-dome"];

/** The demo's large solid parts again, placed in the globe's world. */
function createCloudBlockers(worldFromNear: THREE.Matrix4) {
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  const material = new THREE.MeshBasicMaterial();
  let held: THREE.Mesh[] = [];
  const from = new Map<THREE.Mesh, THREE.Mesh>();
  return {
    root,
    follow(parts: WorldParts) {
      const now: THREE.Mesh[] = parts.ground.visible ? [parts.ground] : [];
      parts.city.traverseVisible((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.castShadow) return;
        if ((o as Partial<THREE.InstancedMesh>).isInstancedMesh) return;
        now.push(mesh);
      });
      root.matrix.copy(worldFromNear);
      if (now.length !== held.length || now.some((m, i) => m !== held[i])) {
        root.clear();
        from.clear();
        for (const mesh of now) {
          const copy = new THREE.Mesh(mesh.geometry, material);
          copy.matrixAutoUpdate = false;
          from.set(mesh, copy);
          root.add(copy);
        }
        held = now;
      }
      for (const [mesh, copy] of from) {
        // The ground's mesh takes a new geometry with every new field.
        copy.geometry = mesh.geometry;
        copy.matrix.copy(mesh.matrixWorld);
      }
      root.updateMatrixWorld(true);
    },
    dispose() {
      root.clear();
      material.dispose();
    },
  };
}

/**
 * The wall under the edge of the demo's ground, as its mesh's child, in the
 * base colour the ground has there.
 */
function createSkirt(ground: THREE.Mesh, base: GroundBase) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  base.paintBare(material);
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.name = "world-skirt";
  mesh.visible = false;
  mesh.frustumCulled = false;
  ground.add(mesh);
  let built: Heightfield | undefined;
  return {
    mesh,
    follow(field: Heightfield | undefined) {
      if (field === built) return;
      built = field;
      mesh.geometry.dispose();
      mesh.geometry = new THREE.BufferGeometry();
      if (field === undefined) return;
      const { positions, tops, index } = skirtPositions(
        {
          side: field.side,
          lines: gridOffsets(field),
          heights: field.heights,
          datum: field.datum,
        },
        WORLD_HAND_OVER.skirtM,
      );
      mesh.geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(positions, 3),
      );
      mesh.geometry.setAttribute(
        "groundTop",
        new THREE.BufferAttribute(tops, 1),
      );
      mesh.geometry.setIndex(new THREE.BufferAttribute(index, 1));
      // Lit as the flat ground above it (its up is z), or the city would
      // stand in a dark line where the relief beside it is lower.
      const normals = new Float32Array(positions.length);
      for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
      mesh.geometry.setAttribute(
        "normal",
        new THREE.BufferAttribute(normals, 3),
      );
    },
    dispose() {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}

/** What the globe's view sets on the shared renderer, put back after it. */
function keepRenderer(renderer: THREE.WebGLRenderer): () => void {
  const { autoClear, toneMapping, toneMappingExposure } = renderer;
  const colour = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha();
  return () => {
    renderer.autoClear = autoClear;
    renderer.toneMapping = toneMapping;
    renderer.toneMappingExposure = toneMappingExposure;
    renderer.setClearColor(colour, alpha);
  };
}

export function createWorldGlobe(options: WorldGlobeOptions): WorldGlobe {
  const { parts, anchor, sunMs, coarsePointer, groundBase } = options;
  const { renderer, container, atmosphere, fog } = parts;
  const demoExposure = renderer.toneMappingExposure;
  const putBack = keepRenderer(renderer);
  const undo: (() => void)[] = [putBack];
  const dispose = () => {
    undoAll(undo, "the globe");
  };
  try {
    let air: GlobeViewAir | undefined;
    let distanceM = 0;
    /** The near scene this frame: after the clouds, or before them. */
    let nearLast = false;
    let seen = false;
    let level: WorldLevel = 2;
    /** The turn of the frames nobody sees, between the two orders. */
    let unseenLast = false;
    /** The relief's height at the place, as last drawn. */
    let landM = 0;
    /** The camera's height, where the clouds' rules count. */
    let heightM = 0;
    /** The camera's height over the ellipsoid, where the haze starts. */
    let altitudeM = 0;
    let field: Heightfield | undefined;
    const worldFromNear = new THREE.Matrix4();
    const nearFromWorld = new THREE.Matrix4();
    const scratch = new THREE.Matrix4();
    const nearCamera = new THREE.PerspectiveCamera();
    nearCamera.matrixAutoUpdate = false;
    nearCamera.matrixWorldAutoUpdate = false;

    const view = createGlobeView({
      canvas: renderer.domElement,
      borrowedRenderer: renderer,
      fovYDeg: WORLD_HAND_OVER.globeFovDeg,
      settings: () => SETTINGS,
      solarPosition,
      band: true,
      fill: true,
      stencil: true,
      grade: "neutral",
      quality: resolveGlobeQuality(null, coarsePointer),
      cloudSeedRad: (ms) => fairCloudOffsetRad(anchor(), ms),
      ...(options.liveClouds === true
        ? { liveClouds: { saveData: options.savesData === true } }
        : {}),
      seams: {
        driveCamera: () => {
          placeCamera();
        },
        update: (now) => {
          updateLayers(now);
        },
        afterSky: () => {
          air?.afterSky();
        },
        beforeScene: () => {
          if (!nearLast) drawNear();
        },
        afterScene: () => {
          air?.afterScene();
          if (nearLast) drawNear();
        },
      },
    });
    undo.push(() => {
      view.dispose();
    });
    const globeExposure = renderer.toneMappingExposure;
    const { camera, scene, globe } = view;
    const skyFill = new THREE.HemisphereLight(0xe9eef5, 0x5d5a52, 0.9);
    scene.add(skyFill);

    const source = mapterhornRelief({
      url: MAPTERHORN_URL_TEMPLATE,
      attribution: MAPTERHORN_ATTRIBUTION,
    });
    const terrain = createGlobeTerrain({
      ...reliefTerrainOptions(
        source,
        reliefDeviceClass(window.screen, coarsePointer),
      ),
      imagery: createGlobeImagery(),
      template: globe.template,
      heightScale: 1,
      meshMaxLevel: RELIEF_MESH_LEVEL,
    });
    undo.push(() => {
      terrain.dispose();
    });
    const { ellipsoid } = terrain.tiles;
    const reliefGroup = terrain.tiles.group;
    reliefGroup.updateMatrixWorld(true);
    globe.group.add(reliefGroup);
    undo.push(() => {
      reliefGroup.removeFromParent();
    });
    const relief = mountGlobeRelief({ globe, relief: terrain, fill: true });
    const land = createWorldRelief({ terrain, relief, anchor });
    undo.push(() => {
      relief.dispose();
    });

    const blockers = createCloudBlockers(worldFromNear);
    undo.push(() => {
      blockers.dispose();
    });
    const mountedAir = mountGlobeViewAir(view, {
      coarsePointer,
      // The mean air along the line of sight, as the city's haze takes it
      // under the globe's (`takeGlobeHaze`): the land stays blue from high.
      hazeAlongView: true,
      hazeGroundLayer: options.surroundings?.globe,
      clouds: globeViewClouds(view, {
        shadowShare: () => (seen ? cloudShadowShares(heightM).globe : 1),
        shadow: CLOUD_SHADOW,
        before: options.cloudsBefore === true,
        groundAmbient: () => skyFill.intensity,
        coverShare: () => cloudCoverShareAt(altitudeM),
        extra: () => (nearDrawn() && !nearLast ? [blockers.root] : []),
      }),
    });
    air = mountedAir;
    undo.push(() => {
      air = undefined;
      mountedAir.dispose();
    });
    mountedAir.haze(terrain.tiles);
    // The city takes the haze whole from its first frame on the globe, and
    // the globe's own tiles are the ground around it until the relief is in.
    mountedAir.hazeFill(globe.tiles);

    // After every listener that gives a tile its material.
    const hole = createWorldHole();
    const onTile = [
      hole.onLoad,
      options.nightBase?.onTile,
      options.season?.onTile,
    ];
    // The heights come from the relief alone: the globe's own tiles bring none.
    const onRelief = [...onTile, options.surroundings?.landChanged];
    for (const [tiles, listeners] of [
      [terrain.tiles, onRelief],
      [globe.tiles, onTile],
    ] as const) {
      for (const listener of listeners) {
        if (listener === undefined) continue;
        tiles.addEventListener("load-model", listener);
        undo.push(() => {
          tiles.removeEventListener("load-model", listener);
        });
      }
    }
    const skirt = createSkirt(parts.ground, groundBase);
    undo.push(() => {
      skirt.dispose();
    });

    const base = globe.surfaceUniforms;
    base.uGroundReturn.value.set(
      WORLD_GROUND.returnFromM,
      WORLD_GROUND.returnToM,
    );
    undo.push(() => {
      feedGlobeGround(base, groundBase, undefined);
    });
    let frameAt = enuFrameAt(anchor());
    const placer = createCutPlacer(groundBase, frameAt);
    const cut = createGroundCutFollower((next) => {
      placer.show(next);
    });
    undo.push(() => {
      cut.dispose();
    });
    const flatLight = new THREE.Vector3();
    const sunlit = new THREE.Vector3();
    /** The globe's light on level ground at the place, as the city sees it. */
    const globeLight = (at: LatLng) => {
      const up = Math.sin(solarPosition(sunMs(), at.lat, at.lng).elevationRad);
      const [red, green, blue] = levelGroundLight(up, {
        share: base.uSkyShare.value,
        floor: base.uSkyFloor.value,
        carrier: base.uCarrierShare.value,
      });
      const { r, g, b } = skyFill.color;
      return flatLight
        .set(r, g, b)
        .multiplyScalar(skyFill.intensity)
        .addScaledVector(sunlit.set(red, green, blue), globe.sunExposure.value)
        .multiplyScalar(globeExposure / demoExposure / Math.PI);
    };
    /** The field whose heights the ground's water is drawn by. */
    let heightsOf: Heightfield | undefined;
    /** The height over the sea that the fog's land was last measured from. */
    let fogDatumM: number | undefined;
    /** One base colour on both sides of the edge, for this frame. */
    const followGround = () => {
      const { lat, lng } = anchor();
      groundBase.matchGlobe(globeLight({ lat, lng }));
      feedGlobeGround(base, groundBase, distanceM);
      if (frameAt.origin.lat !== lat || frameAt.origin.lng !== lng) {
        frameAt = enuFrameAt({ lat, lng });
        placer.moveTo(frameAt);
      }
      const datumM = field?.datum ?? landM;
      if (datumM !== fogDatumM) options.surroundings?.landChanged();
      fogDatumM = datumM;
      options.season?.matchGlobe(nearFromWorld);
      options.surroundings?.matchLand({
        atMs: performance.now(),
        nearFromWorld,
        lift: groundBase.lift,
        exposureRatio: demoExposure / globeExposure,
        // Until then the land there is a smooth ball far below the hills.
        landDrawn: relief.share() * land.fullShare(performance.now()),
        height: (x, z) => {
          const place = frameAt.toLatLng({ x, y: -z });
          const heightAt = terrain.plugin.sampleCartographicElevation(
            place.lat * DEG,
            place.lng * DEG,
          );
          return heightAt === null ? undefined : heightAt - datumM;
        },
      });
      const { x, z } = parts.ground.position;
      const centre = frameAt.toLatLng({ x, y: -z });
      const around = Math.cos(centre.lat * DEG);
      base.uGroundAt.value.set(
        around * Math.cos(centre.lng * DEG),
        around * Math.sin(centre.lng * DEG),
        Math.sin(centre.lat * DEG),
      );
      if (field === undefined) return;
      const half = field.extentM;
      groundBase.setExtent(half);
      if (field !== heightsOf)
        groundBase.setHeights({
          heights: field.heights,
          datum: field.datum,
          extentM: field.extentM,
          centre,
        });
      heightsOf = field;
      const southWest = frameAt.toLatLng({ x: x - half, y: -z - half });
      const northEast = frameAt.toLatLng({ x: x + half, y: -z + half });
      cut.follow({
        south: southWest.lat,
        west: southWest.lng,
        north: northEast.lat,
        east: northEast.lng,
      });
    };

    /** The relief's height at the place; null while no tile is there. */
    const landAtPlaceM = () => {
      const { lat, lng } = anchor();
      return terrain.plugin.sampleCartographicElevation(lat * DEG, lng * DEG);
    };
    /** Whether this frame draws the demo's scene. */
    const nearDrawn = () => level === 2 && nearSceneShown(distanceM);

    /** Puts the demo's scene where it stands on the globe. */
    const placeNear = () => {
      const at = anchor();
      view.setFrameTarget({ lat: at.lat, lng: at.lng });
      const demoField = parts.terrain();
      field = level === 2 ? demoField : undefined;
      if (level > 0) landM = landAtPlaceM() ?? landM;
      // On the ground that is drawn: the globe's own has no heights.
      const datumM = level === 0 ? 0 : (field?.datum ?? landM);
      worldFromEcefAt(ellipsoid, at, worldFromNear);
      worldFromNear.multiply(ecefFromCityAt(ellipsoid, at, scratch));
      worldFromNear.multiply(scratch.makeTranslation(0, datumM, 0));
      nearFromWorld.copy(worldFromNear).invert();
      skirt.follow(demoField);
      followGround();
    };

    const overPlace = createOverPlace();
    const centreLook = new THREE.Matrix4();
    const centreTurn = new THREE.Quaternion();
    const up = new THREE.Vector3();
    const geo = { lat: 0, lon: 0, height: 0 };
    /** Metres from the camera down to the ground under it. */
    const heightOverGroundM = (position: THREE.Vector3) => {
      ellipsoid.getPositionToCartographic(position, geo);
      const ground = terrain.plugin.sampleCartographicElevation(
        geo.lat,
        geo.lon,
      );
      return geo.height - (ground ?? field?.datum ?? 0);
    };
    const placeCamera = () => {
      placeNear();
      camera.position.copy(parts.camera.position);
      camera.quaternion.copy(parts.camera.quaternion);
      overPlace.turn(camera.position, camera.quaternion, parts.controls.target);
      camera.position.applyMatrix4(worldFromNear);
      const share = lookAtCentreShare(distanceM);
      if (share > 0) {
        up.set(0, 1, 0).applyQuaternion(camera.quaternion);
        centreLook.lookAt(camera.position, view.earthCentreWorld(), up);
        camera.quaternion.slerp(
          centreTurn.setFromRotationMatrix(centreLook),
          share,
        );
      }
      camera.updateMatrixWorld(true);
      const range = clipRangeM(heightOverGroundM(view.ecefCamera().position));
      camera.near = range.near;
      camera.far = range.far;
      camera.fov = handedOver(
        distanceM,
        parts.camera.fov,
        WORLD_HAND_OVER.globeFovDeg,
      );
      camera.updateProjectionMatrix();
    };

    const min = new THREE.Vector3();
    const max = new THREE.Vector3();
    const cutHole = () => {
      if (
        field === undefined ||
        !parts.ground.visible ||
        !nearSceneShown(distanceM)
      ) {
        hole.close();
        return;
      }
      const half = holeHalfM(field.extentM);
      const { x, z } = parts.ground.position;
      min.set(x - half, 0, z - half).applyMatrix4(worldFromNear);
      max.set(x + half, 0, z + half).applyMatrix4(worldFromNear);
      hole.open(min, max);
    };

    const size = new THREE.Vector2();
    const updateRelief = () => {
      reliefGroup.updateMatrixWorld(true);
      terrain.tiles.setCamera(camera);
      renderer.getDrawingBufferSize(size);
      terrain.tiles.setResolution(camera, size.x, size.y);
      terrain.tiles.update();
    };
    const updateLayers = (now: number) => {
      cutHole();
      altitudeM = ellipsoid.getPositionElevation(view.ecefCamera().position);
      // The shares over the ground with the city's shadows; the draw order
      // over the sea either way, so the switch does not move it.
      heightM = cloudShadowHeightM(
        altitudeM,
        field?.datum ?? 0,
        atmosphere.castsCloudShadows,
      );
      // Thinned with the globe's clouds, or a shadow stays without its cloud.
      if (seen) {
        atmosphere.setCloudShadowShare(
          cloudShadowShares(heightM).city * cloudCoverShareAt(altitudeM),
        );
      }
      if (!seen) unseenLast = !unseenLast;
      nearLast = seen ? nearOverClouds(altitudeM) : unseenLast;
      if (nearDrawn() && !nearLast) blockers.follow(parts);
      relief.step(now, { altitudeM, fixedShare: level === 0 ? 0 : null });
      relief.draw({ camera, renderer, updateRelief });
      // Its share is 0 there, which would stop its load too.
      if (level === 0 && altitudeM < WORLD_HAND_OVER.reliefFromM) {
        updateRelief();
      }
      camera.updateMatrixWorld();
      mountedAir.step({
        ...globeAirFrame(atmosphere, relief, altitudeM),
        skyGlow: options.nightBase?.skyGlow(globeExposure),
      });
    };

    /** The demo's scene without its own sky and air. */
    const drawNear = () => {
      if (!nearDrawn()) return;
      nearCamera.projectionMatrix.copy(camera.projectionMatrix);
      nearCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
      nearCamera.matrixWorld.multiplyMatrices(
        nearFromWorld,
        camera.matrixWorld,
      );
      nearCamera.matrixWorldInverse.multiplyMatrices(
        camera.matrixWorldInverse,
        worldFromNear,
      );
      const skies = parts.scene.children.filter(
        (o) => o.visible && DEMO_SKIES.includes(o.name),
      );
      const { near, far } = fog;
      for (const sky of skies) sky.visible = false;
      fog.near = NOWHERE_M;
      fog.far = 2 * NOWHERE_M;
      const globeSky = mountedAir.hazeSource();
      const ownHaze =
        globeSky === null
          ? undefined
          : takeGlobeHaze(
              atmosphere.haze,
              globeSky,
              mountedAir.state().weight * hazeShareAt(altitudeM),
              globeExposure / demoExposure,
              altitudeM,
            );
      skirt.mesh.visible = true;
      renderer.toneMappingExposure = demoExposure;
      try {
        renderer.render(parts.scene, nearCamera);
      } finally {
        renderer.toneMappingExposure = globeExposure;
        skirt.mesh.visible = false;
        ownHaze?.();
        fog.near = near;
        fog.far = far;
        for (const sky of skies) sky.visible = true;
      }
    };

    // `frameCount` is there, but not in the library's types.
    const globeTiles = globe.tiles as typeof globe.tiles & {
      readonly frameCount: number;
    };
    const loaded = (): WorldLoaded => ({
      // From far out the bundled first look is a whole Earth before any tile.
      baseIn: globe.firstLook.visible || topLevelReady(globeTiles),
      landIn: land.landIn(),
      landDrawn: relief.share() >= relief.target(),
    });

    let clockMs = Number.NaN;
    putBack();
    return {
      frame(nowM, shown, nowLevel) {
        distanceM = nowM;
        seen = shown;
        level = nowLevel;
        const ms = sunMs();
        if (ms !== clockMs) {
          clockMs = ms;
          view.startClock({ startMs: ms, scale: 0 });
        }
        const restore = keepRenderer(renderer);
        renderer.autoClear = false;
        renderer.toneMappingExposure = globeExposure;
        try {
          view.frame();
        } finally {
          restore();
        }
      },
      loaded,
      ready: (at) =>
        globeReady(at, {
          ...loaded(),
          skyPending: mountedAir.state().groundSky["rebuildPending"] === true,
        }),
      redrawTables() {
        mountedAir.redrawTables();
      },
      setCoarse: (coarse) => land.setCoarse(coarse),
      farthestM() {
        const { clientWidth, clientHeight } = container;
        return globeZoomOutLimitM({
          maxM: GLOBE_INTRO.maxKm * 1000,
          radiusM: view.radius,
          fovYDeg: WORLD_HAND_OVER.globeFovDeg,
          aspect: clientHeight > 0 ? clientWidth / clientHeight : 1,
          fitM: Math.max(1, view.fitDistance()),
        });
      },
      credits: [...creditsFor(globe.activeSources()), ...reliefCredits(source)],
      note: GIBS_ACKNOWLEDGEMENT,
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
