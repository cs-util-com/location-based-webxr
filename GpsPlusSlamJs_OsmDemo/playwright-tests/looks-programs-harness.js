// @ts-check
/**
 * Draws the colour-looks shader programs of `osm-h3/three`, the
 * framework's painted-ground patch, and the forests' stand-in trees under
 * the framework's distance haze, in a real WebGL 2 context, for `looks-programs.spec.js`. The unit tests check
 * the shader TEXT the patches write; only a GPU driver says whether that
 * text compiles and links, and what it draws. Each check renders the fixed
 * program and the looks program side by side from the same data, reads the
 * pixels back, and reports every program info log three.js saw.
 */

import * as THREE from "three";
import {
  buildForestTile,
  decodeLookColours,
  enuFrameAt,
  forestTileCentre,
  forestTileKey,
} from "osm-h3";
import {
  applyGroundTint,
  buildingObjects,
  createForestRenderer,
  createLookMix,
  roadObjects,
  setTrimWeights,
} from "osm-h3/three";
import {
  createGroundPaintUniforms,
  groundPaintFactor,
  installGroundPaint,
} from "gps-plus-slam-app-framework/visualization/ground-paint";
import { AtmosphereHaze } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-haze";
import { enableSunShadows } from "gps-plus-slam-app-framework/visualization/sun-shadow";
import { withTwoMapShadow } from "gps-plus-slam-app-framework/visualization/two-map-shadow";
import { createTwoMapSunShadow } from "gps-plus-slam-app-framework/visualization/two-map-sun-shadow";

/** The square canvas every check draws into, pixels. */
const SIZE = 64;

/**
 * A renderer that collects shader errors instead of printing them.
 *
 * @returns {{ renderer: THREE.WebGLRenderer, errors: string[] }}
 */
function checkedRenderer() {
  const canvas = document.createElement("canvas");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(SIZE, SIZE, false);
  /** @type {string[]} */
  const errors = [];
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    errors.push(
      [
        gl.getProgramInfoLog(program),
        gl.getShaderInfoLog(vertex),
        gl.getShaderInfoLog(fragment),
      ].join("\n"),
    );
  };
  return { renderer, errors };
}

/**
 * Renders `scene` from `camera` and returns the canvas pixels (RGBA,
 * bottom row first).
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {THREE.Camera} camera
 * @returns {Uint8Array}
 */
function draw(renderer, scene, camera) {
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  const pixels = new Uint8Array(SIZE * SIZE * 4);
  gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}

/**
 * The largest per-channel difference between two RGBA readbacks.
 *
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 */
function maxDifference(a, b) {
  let worst = 0;
  for (let i = 0; i < a.length; i++) {
    worst = Math.max(worst, Math.abs((a[i] ?? 0) - (b[i] ?? 0)));
  }
  return worst;
}

/**
 * How many different red values the middle pixel row holds: a hard class
 * edge gives two, a filtered one a ramp.
 *
 * @param {Uint8Array} pixels
 */
function middleRowShades(pixels) {
  const y = SIZE >> 1;
  const shades = new Set();
  for (let x = 0; x < SIZE; x++) shades.add(pixels[(y * SIZE + x) * 4]);
  return shades.size;
}

/** The four looks' palettes: neutral, then two land-use classes. */
const LOOK_PALETTES = [
  [0x6b7280, 0xd04030, 0x30a050],
  [0x5a5f70, 0xe0a040, 0x2060c0],
  [0x404858, 0xa03070, 0x60c0a0],
  [0x283040, 0x704020, 0x90b030],
];

/**
 * A ground tint 4 texels by 1, 10 m each, classes 1 1 2 2: the edge
 * between texels 1 and 2 lies at x = 0 of the render plane.
 *
 * @param {readonly number[]} palette
 * @param {readonly (readonly number[])[] | undefined} lookPalettes
 * @returns {import("osm-h3").GroundTint}
 */
function edgeTint(palette, lookPalettes) {
  return {
    width: 4,
    height: 1,
    texelM: 10,
    originX: -20,
    originY: -5,
    classes: Uint8Array.from([1, 1, 2, 2]),
    palette,
    shares: {},
    skipped: 0,
    ...(lookPalettes === undefined ? {} : { lookPalettes }),
  };
}

/**
 * A ground plane over the tint's window, lit evenly, seen from straight
 * above across the class edge: 12 m wide, so the whole ramp of a linear
 * filter (texel centre to texel centre, 10 m) fits, 60 cm a pixel.
 *
 * @returns {{ scene: THREE.Scene, camera: THREE.OrthographicCamera, material: THREE.MeshLambertMaterial }}
 */
function groundScene() {
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1));
  const material = new THREE.MeshLambertMaterial();
  const plane = new THREE.PlaneGeometry(40, 10).rotateX(-Math.PI / 2);
  scene.add(new THREE.Mesh(plane, material));
  const camera = new THREE.OrthographicCamera(-6, 6, 6, -6, 0.1, 100);
  camera.position.set(0, 10, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  return { scene, camera, material };
}

/**
 * The land-use tint's looks program against the fixed one: the looks
 * program at a weight of 1 for look 0 and look 2, and at a 50/50 mix,
 * each frame compared with the fixed tint of the matching palette.
 *
 * @returns {{ errors: string[], atWeightOne: number[], fixedShades: number, looksShades: number, mixDrawn: boolean }}
 */
export function groundLooksCheck() {
  const { renderer, errors } = checkedRenderer();
  const fixed = groundScene();
  const looks = groundScene();
  const applied = applyGroundTint(
    looks.material,
    edgeTint(LOOK_PALETTES[0] ?? [], LOOK_PALETTES),
    { fadeM: 0 },
  );
  /** @type {number[]} */
  const atWeightOne = [];
  let fixedShades = 0;
  let looksShades = 0;
  for (const k of [0, 2]) {
    const tint = applyGroundTint(
      fixed.material,
      edgeTint(LOOK_PALETTES[k] ?? [], undefined),
      { fadeM: 0 },
    );
    const want = draw(renderer, fixed.scene, fixed.camera);
    applied.setLookWeights([0, 1, 2, 3].map((i) => (i === k ? 1 : 0)));
    const got = draw(renderer, looks.scene, looks.camera);
    atWeightOne.push(maxDifference(want, got));
    if (k === 0) {
      fixedShades = middleRowShades(want);
      looksShades = middleRowShades(got);
    }
    tint.dispose();
  }
  applied.setLookWeights([0.5, 0.5, 0, 0]);
  const mixed = draw(renderer, looks.scene, looks.camera);
  const mixDrawn = mixed.some((v, i) => i % 4 !== 3 && v > 0);
  applied.dispose();
  renderer.dispose();
  return { errors, atWeightOne, fixedShades, looksShades, mixDrawn };
}

/**
 * The sRGB codes two looks paint on the four corners of a quad, three per
 * vertex: different per corner, so the drawn frame interpolates between
 * decoded colours and a wrong decode row shows across the whole ramp.
 */
const QUAD_CODES = [
  Uint8Array.from([200, 60, 40, 40, 160, 90, 30, 70, 210, 230, 220, 120]),
  Uint8Array.from([20, 30, 60, 250, 140, 20, 90, 200, 180, 10, 10, 10]),
];

/**
 * A 10 m quad facing up, as a layer chunk would carry it.
 *
 * @param {Float32Array} colors
 * @param {readonly Uint8Array[] | undefined} lookColours
 * @returns {import("osm-h3").MeshChunk}
 */
function quadChunk(colors, lookColours) {
  const plane = new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2);
  const index = plane.getIndex();
  return /** @type {import("osm-h3").MeshChunk} */ ({
    key: "0,0",
    mesh: {
      positions: Float32Array.from(plane.getAttribute("position").array),
      normals: Float32Array.from(plane.getAttribute("normal").array),
      indices: Uint32Array.from(index === null ? [] : index.array),
      triangleCount: 2,
    },
    colors,
    ...(lookColours === undefined ? {} : { lookColours }),
  });
}

/**
 * One layer (buildings decode "linear", roads "raw") drawn from a looks
 * chunk against a fixed chunk whose `colors` are the same codes decoded on
 * the CPU: at a weight of 1 for each look, and at a 50/50 mix against the
 * mean of the two decoded colours (the shader mixes the decoded values).
 *
 * @param {THREE.WebGLRenderer} renderer
 * @param {typeof buildingObjects} objectsOf
 * @param {"linear" | "raw"} decode
 * @returns {{ atWeightOne: number[], atHalf: number, drawn: boolean }}
 */
function layerLooks(renderer, objectsOf, decode) {
  const decoded = QUAD_CODES.map((codes) => decodeLookColours(codes, decode));
  const scene = (/** @type {THREE.Object3D[]} */ objects) => {
    const s = new THREE.Scene();
    s.add(new THREE.AmbientLight(0xffffff, 1));
    for (const object of objects) s.add(object);
    return s;
  };
  const { camera } = groundScene();
  const mix = createLookMix();
  const looks = scene(
    objectsOf([quadChunk(decoded[0] ?? new Float32Array(), QUAD_CODES)], {
      looks: mix,
    }),
  );
  /** @type {number[]} */
  const atWeightOne = [];
  for (const [k, colours] of decoded.entries()) {
    const want = draw(
      renderer,
      scene(objectsOf([quadChunk(colours, undefined)])),
      camera,
    );
    setTrimWeights(
      mix,
      QUAD_CODES.map((_, i) => (i === k ? 1 : 0)),
    );
    atWeightOne.push(maxDifference(want, draw(renderer, looks, camera)));
  }
  const mean = (decoded[0] ?? new Float32Array()).map(
    (c, i) => (c + (decoded[1]?.[i] ?? 0)) / 2,
  );
  const want = draw(
    renderer,
    scene(objectsOf([quadChunk(mean, undefined)])),
    camera,
  );
  setTrimWeights(mix, [0.5, 0.5]);
  const got = draw(renderer, looks, camera);
  // Not a black frame matching a black frame: the quad is drawn and lit.
  const drawn = got.some((v, i) => i % 4 !== 3 && v > 0);
  return { atWeightOne, atHalf: maxDifference(want, got), drawn };
}

/**
 * The building and road looks programs against their fixed programs
 * (`layerLooks`), with every shader error three.js saw.
 *
 * @returns {{ errors: string[], buildings: { atWeightOne: number[], atHalf: number, drawn: boolean }, roads: { atWeightOne: number[], atHalf: number, drawn: boolean } }}
 */
export function meshLooksCheck() {
  const { renderer, errors } = checkedRenderer();
  const buildings = layerLooks(renderer, buildingObjects, "linear");
  const roads = layerLooks(renderer, roadObjects, "raw");
  renderer.dispose();
  return { errors, buildings, roads };
}

/**
 * A box's mesh chunk with two looks' colour codes (three a vertex),
 * translated to `at`.
 *
 * @param {THREE.BufferGeometry} geometry
 * @param {readonly number[]} at
 * @returns {import("osm-h3").MeshChunk}
 */
function geometryChunk(geometry, at) {
  const g = geometry.clone().translate(at[0] ?? 0, at[1] ?? 0, at[2] ?? 0);
  const index = g.getIndex();
  const count = g.getAttribute("position").count;
  const codes = (/** @type {number} */ seed) =>
    Uint8Array.from(
      { length: count * 3 },
      (_, i) => ((seed + i * 37) % 200) + 40,
    );
  const lookColours = [codes(11), codes(83)];
  return /** @type {import("osm-h3").MeshChunk} */ ({
    key: "0,0",
    mesh: {
      positions: Float32Array.from(g.getAttribute("position").array),
      normals: Float32Array.from(g.getAttribute("normal").array),
      indices: Uint32Array.from(index === null ? [] : index.array),
      triangleCount: (index === null ? count : index.count) / 3,
    },
    colors: decodeLookColours(lookColours[0] ?? new Uint8Array(), "linear"),
    lookColours,
  });
}

/** The two-map canvas: 1 m a pixel over x -100..340, z -55..55. */
const WIDE = { width: 440, height: 110, minX: -100 };

/**
 * The red, green and blue of the pixel over ground point (x, z = 0).
 *
 * @param {Uint8Array} pixels
 * @param {number} x
 */
function groundPixel(pixels, x) {
  const i = ((WIDE.height >> 1) * WIDE.width + (x - WIDE.minX)) * 4;
  return [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0];
}

/**
 * The two-map sun shadow (the framework's rewrite and controller) on the
 * looks programs: a building box near the orbit target and one 300 m out,
 * on a road-look ground, under a sun 30 degrees high in +x. Reads the
 * ground in each box's lee (the near box's at x = -30, inside the near
 * map's square; the far box's at x = 260, outside it) with both maps, with
 * the near map alone (the far light not casting) and with no shadow, at a
 * weight of 1 for each look. `farFirst` adds the far light BEFORE the sun
 * (the hand-over the rewrite must not get wrong; a mutation the test pins).
 *
 * @param {{ farFirst?: boolean }} [options]
 * @returns {{ errors: string[], looks: { nearBoth: number[], nearOnly: number[], nearOff: number[], farBoth: number[], farNearOnly: number[], farOff: number[] }[] }}
 */
export function twoMapShadowCheck(options = {}) {
  THREE.ShaderChunk.lights_fragment_begin = withTwoMapShadow(
    THREE.ShaderChunk.lights_fragment_begin,
  );
  const { renderer, errors } = checkedRenderer();
  renderer.setSize(WIDE.width, WIDE.height, false);
  enableSunShadows(renderer);
  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  scene.add(sun, sun.target);
  const mix = createLookMix();
  const box = new THREE.BoxGeometry(20, 40, 20);
  const casters = buildingObjects(
    [geometryChunk(box, [0, 20, 0]), geometryChunk(box, [300, 20, 0])],
    { looks: mix },
  );
  const ground = roadObjects(
    [
      geometryChunk(
        new THREE.PlaneGeometry(1000, 1000).rotateX(-Math.PI / 2),
        [0, 0, 0],
      ),
    ],
    { looks: mix },
  );
  for (const object of casters) {
    object.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    scene.add(object);
  }
  for (const object of ground) {
    object.traverse((o) => {
      o.receiveShadow = true;
    });
    scene.add(object);
  }
  const shadow = createTwoMapSunShadow({ sun, parent: scene, tier: "high" });
  const far = scene.children.find((o) => o.name === "two-map far shadow");
  if (!(far instanceof THREE.DirectionalLight)) throw new Error("no far light");
  if (options.farFirst === true) {
    scene.remove(sun, sun.target);
    scene.add(sun, sun.target);
  }
  const elevation = (30 * Math.PI) / 180;
  shadow.update({
    sunDir: [Math.cos(elevation), Math.sin(elevation), 0],
    target: [0, 0, 0],
    cameraDistanceM: 100,
    city: { centre: [0, 0, 0], halfExtentM: 400, maxHeightM: 40 },
    casterGeneration: "boxes",
  });
  const camera = new THREE.OrthographicCamera(-220, 220, 55, -55, 1, 2000);
  camera.position.set(120, 500, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(120, 0, 0);
  const read = () => {
    renderer.render(scene, camera);
    const gl = renderer.getContext();
    const pixels = new Uint8Array(WIDE.width * WIDE.height * 4);
    gl.readPixels(
      0,
      0,
      WIDE.width,
      WIDE.height,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      pixels,
    );
    return pixels;
  };
  const looks = [0, 1].map((k) => {
    setTrimWeights(
      mix,
      [0, 1].map((i) => (i === k ? 1 : 0)),
    );
    sun.castShadow = true;
    far.castShadow = true;
    const both = read();
    far.castShadow = false;
    const nearOnly = read();
    sun.castShadow = false;
    const off = read();
    return {
      nearBoth: groundPixel(both, -30),
      nearOnly: groundPixel(nearOnly, -30),
      nearOff: groundPixel(off, -30),
      farBoth: groundPixel(both, 260),
      farNearOnly: groundPixel(nearOnly, 260),
      farOff: groundPixel(off, 260),
    };
  });
  shadow.dispose();
  renderer.dispose();
  return { errors, looks };
}

/** The painted ground's settings in the check: strong, so every step shows. */
const PAINT = { amplitude: 0.4, largeCellM: 32 };

/**
 * The plane offset of the check: the plane's x runs from 8138 to 8202 m,
 * across the period's wrap at 8192 m (scene x = 22).
 */
const PAINT_OFFSET = /** @type {const} */ ([8170, 100]);

/**
 * A 64 m ground plane under an even ambient light, seen from straight
 * above at 1 m a pixel, with the paint installed when `uniforms` is given.
 * `tilt` turns the plane about z, so its normal leans toward +x.
 *
 * @param {import("gps-plus-slam-app-framework/visualization/ground-paint").GroundPaintUniforms | undefined} uniforms
 * @param {number} tilt
 */
function paintScene(uniforms, tilt) {
  const scene = new THREE.Scene();
  // Base level near 150 of 255 (Lambert divides the irradiance by pi), so
  // the factor's range 0.6 to 1.5 stays inside the 8-bit output.
  scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 1.2));
  const material = new THREE.MeshLambertMaterial({
    color: new THREE.Color(0.5, 0.5, 0.5),
  });
  if (uniforms !== undefined) installGroundPaint(material, uniforms);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(SIZE, SIZE).rotateX(-Math.PI / 2),
    material,
  );
  mesh.rotation.z = tilt;
  scene.add(mesh);
  return scene;
}

/**
 * One painted draw against the mirror: per pixel, the painted red over the
 * unpainted red `plain`, against `groundPaintFactor` at the pixel centre
 * (footprint 1 m). Returns the worst difference and the mirror's spread.
 *
 * @param {Uint8Array} plain
 * @param {Uint8Array} painted
 * @param {import("gps-plus-slam-app-framework/visualization/ground-paint").GroundPaintSettings} settings
 */
function mottleAgainstMirror(plain, painted, settings) {
  const half = SIZE / 2;
  let worstMottle = 0;
  let low = Infinity;
  let high = -Infinity;
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const k = (j * SIZE + i) * 4;
      const base = plain[k] ?? 0;
      // Pixel (i, j), bottom row first: x = east, z = +half at the bottom.
      const want = groundPaintFactor(
        -half + 0.5 + i,
        half - 0.5 - j,
        1,
        [0, 1, 0],
        [0, 1, 0],
        { ...settings, offset: PAINT_OFFSET },
      );
      low = Math.min(low, want);
      high = Math.max(high, want);
      const got = (painted[k] ?? 0) / Math.max(1, base);
      worstMottle = Math.max(worstMottle, Math.abs(got - want));
    }
  }
  return { worstMottle, mirrorSpread: high - low };
}

/**
 * The painted ground against its CPU mirror: per pixel, the painted red
 * over the unpainted red, against `groundPaintFactor` at the pixel centre
 * (footprint 1 m), across the period's wrap, at three octaves and at two;
 * the paint switched off against the plain material; then the sun term on
 * a plane tilted 30 degrees toward a sun 30 degrees high, and on a flat
 * plane.
 *
 * @returns {{ errors: string[], baseMin: number, baseMax: number, worstMottle: number, mirrorSpread: number, twoOctaves: { worstMottle: number, mirrorSpread: number }, offDifference: number, tilted: { got: number, want: number }, flat: number }}
 */
export function groundPaintCheck() {
  const { renderer, errors } = checkedRenderer();
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  const half = SIZE / 2;
  const camera = new THREE.OrthographicCamera(
    -half,
    half,
    half,
    -half,
    0.1,
    100,
  );
  camera.position.set(0, 10, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  const mottle = createGroundPaintUniforms({ on: true, ...PAINT });
  mottle.uPaintOffset.value.set(PAINT_OFFSET[0], PAINT_OFFSET[1]);
  const plain = draw(renderer, paintScene(undefined, 0), camera);
  const painted = draw(renderer, paintScene(mottle, 0), camera);
  let baseMin = 255;
  let baseMax = 0;
  for (let k = 0; k < plain.length; k += 4) {
    baseMin = Math.min(baseMin, plain[k] ?? 0);
    baseMax = Math.max(baseMax, plain[k] ?? 0);
  }
  const threeOctaves = mottleAgainstMirror(plain, painted, PAINT);
  // Two octaves: the shader's loop stops early and renormalises the
  // weights over the two in use.
  const twoSettings = { ...PAINT, octaves: 2 };
  const two = createGroundPaintUniforms({ on: true, ...twoSettings });
  two.uPaintOffset.value.set(PAINT_OFFSET[0], PAINT_OFFSET[1]);
  const twoOctaves = mottleAgainstMirror(
    plain,
    draw(renderer, paintScene(two, 0), camera),
    twoSettings,
  );
  // Switched off: the same settings, `on: false`, must draw the plain
  // material exactly.
  const off = createGroundPaintUniforms({ on: false, ...PAINT });
  off.uPaintOffset.value.set(PAINT_OFFSET[0], PAINT_OFFSET[1]);
  const offDifference = maxDifference(
    plain,
    draw(renderer, paintScene(off, 0), camera),
  );
  // The sun term alone: no mottle, full weight, sun 30 degrees high in +x.
  const elevation = Math.PI / 6;
  const sunDir = /** @type {const} */ ([
    Math.cos(elevation),
    Math.sin(elevation),
    0,
  ]);
  const sun = createGroundPaintUniforms({
    on: true,
    amplitude: 0,
    sunWeight: 1,
  });
  sun.uPaintSunDir.value.set(...sunDir);
  const centre = (half * SIZE + half) * 4;
  const ratioAt = (/** @type {number} */ tilt) => {
    const a = draw(renderer, paintScene(undefined, tilt), camera)[centre] ?? 0;
    const b = draw(renderer, paintScene(sun, tilt), camera)[centre] ?? 0;
    return b / Math.max(1, a);
  };
  const tilt = -Math.PI / 6;
  const tilted = {
    got: ratioAt(tilt),
    want: groundPaintFactor(
      0,
      0,
      0,
      [Math.sin(-tilt), Math.cos(tilt), 0],
      sunDir,
      { amplitude: 0, sunWeight: 1 },
    ),
  };
  // The uniforms are shared by both planes' materials; the paint is
  // installed once per material.
  const flat = ratioAt(0);
  renderer.dispose();
  return {
    errors,
    baseMin,
    baseMax,
    worstMottle: threeOctaves.worstMottle,
    mirrorSpread: threeOctaves.mirrorSpread,
    twoOctaves,
    offDifference,
    tilted,
    flat,
  };
}

/** The haze check's two colours, linear 0 to 1: far apart in red and blue. */
const VEIL = /** @type {const} */ ([0.8, 0.4, 0.1]);
const PLAIN_FOG = /** @type {const} */ ([0.1, 0.3, 0.9]);

/** One forest tile under a wood wider than it, on flat ground. */
function woodTile() {
  const key = forestTileKey(47.9, 8.1);
  const frame = enuFrameAt(forestTileCentre(key));
  const at = (/** @type {number} */ x, /** @type {number} */ y) =>
    frame.toLatLng({ x, y });
  const built = buildForestTile(key, {
    features: [
      {
        type: "way",
        id: 1,
        tags: { landuse: "forest" },
        geometry: [
          at(-3000, -3000),
          at(3000, -3000),
          at(3000, 3000),
          at(-3000, 3000),
          at(-3000, -3000),
        ],
      },
    ],
    heightAt: () => 0,
    loadedCells: { has: () => true },
  });
  if (built.status !== "ok") throw new Error(built.status);
  return { tile: built.tile, frame };
}

/**
 * The forests' stand-in trees under the distance haze, far past where it
 * completes, so a tree shows the haze's one colour and nothing of its own:
 * the veil in atmosphere mode, three's plain fog in fog mode (AR). Drawn
 * with the far shadow map's lookup (two casting lights) and without it. Per
 * draw: how many pixels hold a tree, and the worst channel difference
 * between such a pixel and the colour the mode must show.
 *
 * @returns {{ errors: string[], draws: { standInShadows: boolean, mode: "atmosphere" | "fog", treePixels: number, worst: number }[] }}
 */
export function forestHazeCheck() {
  const { renderer, errors } = checkedRenderer();
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  enableSunShadows(renderer);
  const { tile, frame } = woodTile();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 5000);
  camera.position.set(0, 900, 300);
  camera.lookAt(0, 0, 0);
  const draws = [true, false].flatMap((standInShadows) => {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(new THREE.Color(...PLAIN_FOG), 1, 2);
    scene.add(new THREE.AmbientLight(0xffffff, 1));
    for (let i = 0; i < 2; i++) {
      const light = new THREE.DirectionalLight(0xffffff, 1);
      light.position.set(1, 1, 0);
      light.castShadow = true;
      scene.add(light);
    }
    const forest = createForestRenderer({
      parent: scene,
      frame,
      nearM: 1,
      standInShadows,
    });
    forest.addTile(tile);
    forest.setEye(camera.position);
    const haze = new AtmosphereHaze({ visibilityKm: 45 });
    // The haze draws only once it holds a sky; the veil then hides the sky.
    haze.sync({
      visibilityKm: 45,
      sharedUniforms: /** @type {any} */ ({
        atmMieExtinction: { value: 0.03 },
        atmSkyViewLut: { value: haze.uniforms.atmHazeSkyView.value },
        atmSunDirection: { value: new THREE.Vector3(0, 1, 0) },
        atmObserverRadius: { value: 6360.2 },
        atmRadianceToScene: { value: 0 },
      }),
    });
    haze.setVeil(VEIL);
    haze.applyToObject(scene);
    const read = (/** @type {"atmosphere" | "fog"} */ mode) => {
      haze.setMode(mode);
      const want = mode === "atmosphere" ? VEIL : PLAIN_FOG;
      const pixels = draw(renderer, scene, camera);
      let treePixels = 0;
      let worst = 0;
      for (let k = 0; k < pixels.length; k += 4) {
        // The clear colour is black, and neither haze colour is.
        if ((pixels[k] ?? 0) + (pixels[k + 2] ?? 0) === 0) continue;
        treePixels++;
        for (let c = 0; c < 3; c++) {
          worst = Math.max(
            worst,
            Math.abs((pixels[k + c] ?? 0) - 255 * (want[c] ?? 0)),
          );
        }
      }
      return { standInShadows, mode, treePixels, worst };
    };
    const modes = [read("atmosphere"), read("fog")];
    forest.dispose();
    return modes;
  });
  renderer.dispose();
  return { errors, draws };
}
