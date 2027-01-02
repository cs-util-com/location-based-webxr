/**
 * Draws the packed windows of a city (`mesh/window-runs.ts`): one instanced
 * draw per part of the city, two triangles per grid, and only the grids near
 * the camera.
 *
 * NEAREST BLOCKS FIRST, up to a limit. A window is a few pixels at some
 * hundred metres, so what lies beyond the reach is left to the wall's own
 * tone, and a very dense place ends a little nearer instead of costing more.
 *
 * @see window-layer.ts.md
 */

import * as THREE from "three";

import {
  BLOCK_VALUES,
  PLACES_PER_M,
  RUN_LOOKS,
  RUN_PLACES,
  type CityWindows,
} from "../mesh/window-runs.js";
import { patchWindowShader, type WindowUniforms } from "./window-shader.js";

/** Windows fade out towards this far from the camera, metres. */
export const WINDOW_REACH_M = 700;
/** At most this many grids are drawn of one part: 60,000 triangles. */
export const WINDOW_MAX_GRIDS = 30_000;
/** The camera moves this far before the grids are chosen again, metres. */
const REPACK_M = 20;

const uniforms: WindowUniforms = {
  windowReach: { value: WINDOW_REACH_M },
  windowLit: { value: new THREE.Vector4(0, 0, 0, 0) },
};

/** The sun's height (sine) at which the first and the last lights go on. */
const DUSK_FROM = 0.06;
const DUSK_TO = -0.1;
/** The lit share of homes, work and shops when it is dark. */
const LIT_SHARES = [0.4, 0.2, 0.75] as const;
/** Radiance of a lit window in the scene's units. */
const LIT_LEVEL = 0.5;

/**
 * Lights the windows of every city for the sun's height, the y of the unit
 * vector towards it: none by day, more of them the darker it gets.
 */
export function setWindowsSunHeight(sunUp: number): void {
  const dark = 1 - THREE.MathUtils.smoothstep(sunUp, DUSK_TO, DUSK_FROM);
  const [home, work, shop] = LIT_SHARES;
  uniforms.windowLit.value.set(
    home * dark,
    work * dark,
    shop * dark,
    LIT_LEVEL * dark,
  );
}

let shared: THREE.MeshStandardMaterial | undefined;

/** One material for all parts, borrowed by each. */
function windowMaterial(): THREE.MeshStandardMaterial {
  if (shared !== undefined) return shared;
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.75,
    metalness: 0,
    transparent: true,
    depthWrite: false,
    // The grids lie 3 cm in front of their walls, too little far away.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  material.name = "city-windows";
  material.userData["neutralSurface"] = true;
  material.onBeforeCompile = (shader) => patchWindowShader(shader, uniforms);
  material.customProgramCacheKey = () => "city-windows";
  shared = material;
  return material;
}

interface PackState {
  readonly windows: CityWindows;
  readonly places: THREE.InstancedInterleavedBuffer;
  readonly looks: THREE.InstancedInterleavedBuffer;
  packedAt: THREE.Vector3 | undefined;
}

const states = new WeakMap<THREE.Object3D, PackState>();

/** Float32 per drawn grid: its corner (3), its width over ground (2), height. */
const PLACE_VALUES = 6;

function windowGeometry(size: number) {
  const geometry = new THREE.InstancedBufferGeometry();
  // NO PLACE IN `position`: a pass with a material of its own (depth, ambient
  // occlusion) then draws nothing here, and the wall behind is what it sees.
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(12), 3),
  );
  geometry.setAttribute(
    "normal",
    new THREE.BufferAttribute(
      new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      3,
    ),
  );
  geometry.setAttribute(
    "winCorner",
    new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2),
  );
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  const places = new THREE.InstancedInterleavedBuffer(
    new Float32Array(size * PLACE_VALUES),
    PLACE_VALUES,
  );
  const looks = new THREE.InstancedInterleavedBuffer(
    new Uint8Array(size * RUN_LOOKS),
    RUN_LOOKS,
  );
  for (const buffer of [places, looks]) buffer.setUsage(THREE.DynamicDrawUsage);
  const of = THREE.InterleavedBufferAttribute;
  geometry.setAttribute("winPlace", new of(places, 3, 0));
  geometry.setAttribute("winSpan", new of(places, 3, 3));
  geometry.setAttribute("winA", new of(looks, 4, 0));
  geometry.setAttribute("winB", new of(looks, 4, 4));
  geometry.setAttribute("winC", new of(looks, 4, 8));
  geometry.instanceCount = 0;
  return { geometry, places, looks };
}

/**
 * The object that draws `windows`, as a list: empty for a city without any.
 * It borrows its material (`userData.sharedResources`) and frees its own
 * geometry when it leaves its parent.
 */
export function windowObjects(windows: CityWindows | undefined): THREE.Mesh[] {
  const count = (windows?.places.length ?? 0) / RUN_PLACES;
  if (windows === undefined || count === 0) return [];
  const { geometry, places, looks } = windowGeometry(
    Math.min(count, WINDOW_MAX_GRIDS),
  );
  const mesh = new THREE.Mesh(geometry, windowMaterial());
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  mesh.userData = {
    cityLayer: "windows",
    cosmetic: true,
    sharedResources: true,
  };
  mesh.addEventListener("removed", () => geometry.dispose());
  states.set(mesh, { windows, places, looks, packedAt: undefined });
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    repackWindowsForCamera(mesh, camera);
  };
  return [mesh];
}

/** The blocks within reach, nearest first, as first grid and count. */
function nearBlocks(
  blocks: Float32Array,
  eye: THREE.Vector3,
): { readonly at: number; readonly away: number }[] {
  const near: { at: number; away: number }[] = [];
  for (let at = 0; at < blocks.length; at += BLOCK_VALUES) {
    const away =
      Math.hypot(
        blocks[at + 3]! - eye.x,
        blocks[at + 4]! - eye.y,
        blocks[at + 5]! - eye.z,
      ) - blocks[at + 6]!;
    if (away < WINDOW_REACH_M + REPACK_M) near.push({ at, away });
  }
  return near.sort((a, b) => a.away - b.away);
}

const eye = new THREE.Vector3();

/**
 * Chooses the grids to draw for where `camera` is, when it has moved far
 * enough. Whether it did. False for any other object.
 */
export function repackWindowsForCamera(
  mesh: THREE.Object3D,
  camera: THREE.Camera,
): boolean {
  const state = states.get(mesh);
  if (state === undefined) return false;
  mesh.worldToLocal(camera.getWorldPosition(eye));
  if (
    state.packedAt !== undefined &&
    state.packedAt.distanceTo(eye) < REPACK_M
  ) {
    return false;
  }
  state.packedAt = eye.clone();
  const { windows, places, looks } = state;
  const { blocks } = windows;
  const out = places.array as Float32Array;
  let drawn = 0;
  for (const { at } of nearBlocks(blocks, eye)) {
    const first = blocks[at + 7]!;
    const count = Math.min(blocks[at + 8]!, looks.count - drawn);
    for (let i = 0; i < count; i++) {
      const from = (first + i) * RUN_PLACES;
      const to = (drawn + i) * PLACE_VALUES;
      for (let k = 0; k < PLACE_VALUES; k++) {
        out[to + k] =
          windows.places[from + k]! / PLACES_PER_M +
          (k < 3 ? blocks[at + k]! : 0);
      }
    }
    looks.array.set(
      windows.looks.subarray(first * RUN_LOOKS, (first + count) * RUN_LOOKS),
      drawn * RUN_LOOKS,
    );
    drawn += count;
    if (drawn >= looks.count) break;
  }
  for (const buffer of [places, looks]) {
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, drawn * buffer.stride);
    buffer.needsUpdate = true;
  }
  (
    (mesh as THREE.Mesh).geometry as THREE.InstancedBufferGeometry
  ).instanceCount = drawn;
  return true;
}
