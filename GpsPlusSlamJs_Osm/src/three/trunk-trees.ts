/**
 * The trunk-and-crown trees: an option beside the crown-only default. The
 * woodland prototype's look: a crown lifted onto a 5-sided trunk, drawn in
 * two levels by distance.
 *
 * WHY TWO LEVELS. A trunk adds triangles to every tree, so the trees within
 * `TREE_LOD_NEAR_M` of the eye get the finer crown (7 sides) and trunk
 * (5 sides), the rest a coarser pair (5 and 3): per tree 52 / 26 triangles
 * for a broad or untagged crown, 38 / 16 for a needle crown.
 *
 * WHY A RE-SORT RATHER THAN A SWAP PER FRAME. Each form has a near and a far
 * instanced mesh for its crowns and for its trunks; the trees are written
 * into the level their distance gives them, and that sort runs only when the
 * eye has moved `TREE_LOD_REPACK_M` since the last one: work over the
 * instance matrices, never over geometry, and none for a still camera. One
 * distance pass writes all four of a form's meshes, copying floats without
 * allocating, and only the written prefix of each buffer is uploaded: while
 * the camera pans this runs about every frame.
 *
 * THE SAME MECHANICS AS THE STREET FURNITURE (`street-furniture.ts`): the
 * sort takes the camera in the mesh's own frame (a consumer may move the
 * city under a parent), and `frustumCulled` is off because `count` changes
 * under three. It belongs before the render (`before-render.ts`): three has
 * uploaded the buffers when it calls the mesh's `onBeforeRender`, so a sort
 * that is left to that hook shows a frame late.
 *
 * @see trunk-trees.ts.md
 */

import * as THREE from "three";

import {
  packInstances,
  type TreeInstances,
  type TreePlacement,
  type TreeVariant,
} from "../mesh/trees.js";
import { crownHull } from "./crown-hull.js";
import { copyItem, uploadPrefix } from "./instance-buffers.js";
import { setShadowSource, type ShadowSource } from "./small-shadows.js";
import {
  checkedTreeLookWeights,
  linearTreeLooks,
  mixTreeLooks,
} from "./tree-looks.js";

/** Trees nearer than this to the eye are drawn in the near level, metres. */
export const TREE_LOD_NEAR_M = 120;
/** The eye must move this far before the levels are re-sorted, metres. */
export const TREE_LOD_REPACK_M = 2;

type Level = "near" | "far";
type Profile = readonly (readonly [number, number])[];

/**
 * The woodland prototype's crown profiles over the crown's own height,
 * `[y, radius]` at a unit DIAMETER (the prototype drew them at a unit
 * radius; halved here, as `city-objects.ts` scales by the crown diameter).
 * The far crowns are the crown-only forms.
 */
const PROFILES: Record<TreeVariant, Record<Level, Profile>> = {
  broadleaved: {
    near: [
      [0.22, 0.41],
      [0.52, 0.5],
      [0.82, 0.4],
    ],
    far: [
      [0.3, 0.45],
      [0.72, 0.43],
    ],
  },
  unknown: {
    near: [
      [0.24, 0.35],
      [0.56, 0.4],
      [0.85, 0.26],
    ],
    far: [
      [0.3, 0.38],
      [0.72, 0.33],
    ],
  },
  needleleaved: {
    near: [
      [0.1, 0.5],
      [0.48, 0.3],
    ],
    far: [[0.12, 0.5]],
  },
};
const CROWN_SIDES: Record<Level, number> = { near: 7, far: 5 };
const TRUNK_SIDES: Record<Level, number> = { near: 5, far: 3 };
/** Where the crown starts, as a share of the tree's height (as prototyped). */
const CROWN_BASE: Record<TreeVariant, number> = {
  broadleaved: 0.35,
  unknown: 0.33,
  needleleaved: 0.18,
};
/** How far the trunk runs into the crown, as a share of the crown's height. */
const TRUNK_INTO_CROWN = 0.25;
/** The trunks' colour, a muted bark grey-brown (packed sRGB, as prototyped). */
const TRUNK_RGB = 0x5e564d;

/** The trunk radius from the height: OSM rarely tags a girth (the prototyped rule). */
function trunkRadiusM(heightM: number): number {
  return Math.min(0.35, Math.max(0.1, 0.012 * heightM + 0.06));
}

/** An open prism from y 0 to 1 at radius 1: 2 x sides triangles. */
function prism(sides: number): THREE.BufferGeometry {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, sides, 1, true);
  geometry.translate(0, 0.5, 0);
  return geometry;
}

/** Shared geometry and materials, made on first use; borrowed by every city. */
let resources:
  | {
      readonly crowns: Record<TreeVariant, Record<Level, THREE.BufferGeometry>>;
      readonly trunks: Record<Level, THREE.BufferGeometry>;
      readonly crownMaterial: THREE.MeshStandardMaterial;
      readonly trunkMaterial: THREE.MeshStandardMaterial;
    }
  | undefined;

function shared(): NonNullable<typeof resources> {
  if (resources !== undefined) return resources;
  const crowns = {} as Record<TreeVariant, Record<Level, THREE.BufferGeometry>>;
  for (const variant of Object.keys(PROFILES) as TreeVariant[]) {
    crowns[variant] = {
      near: crownHull(CROWN_SIDES.near, PROFILES[variant].near),
      far: crownHull(CROWN_SIDES.far, PROFILES[variant].far),
    };
  }
  resources = {
    crowns,
    trunks: { near: prism(TRUNK_SIDES.near), far: prism(TRUNK_SIDES.far) },
    // As the crown-only trees: white, vertex-coloured, flat.
    crownMaterial: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      flatShading: true,
      roughness: 0.9,
      metalness: 0,
    }),
    trunkMaterial: new THREE.MeshStandardMaterial({
      color: TRUNK_RGB,
      flatShading: true,
      roughness: 0.95,
      metalness: 0,
    }),
  };
  return resources;
}

type Part = "crown" | "trunk";

/** Per form: its trees, its four meshes and the last sort. */
interface FormLod {
  readonly layout: FormLayout;
  readonly meshes: Record<Part, Record<Level, THREE.InstancedMesh>>;
  /** False until the first sort. */
  sorted: boolean;
  /** The eye of the last sort, reused rather than replaced. */
  readonly sortedAt: { x: number; y: number; z: number };
  /**
   * Where the last sort put each tree it took: its slot in the near level,
   * or `~slot` in the far one, or `BEYOND_SIGHT`; the first `taken` entries
   * are valid. A look mix rewrites the crown colours through it without
   * sorting again.
   */
  readonly slots: Int32Array;
  taken: number;
  /** Trees further than this, measured level, are in neither level, metres. */
  sightM: number;
}

/** The slot of a tree the sight limit leaves out of both levels. */
const BEYOND_SIGHT = 0x7fffffff;

/** Each mesh's form and place in it. */
const lodStates = new WeakMap<
  THREE.InstancedMesh,
  { readonly form: FormLod; readonly part: Part; readonly level: Level }
>();

const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const colour = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const cameraWorld = new THREE.Vector3();

/** One form's trees, laid out once for all four of its meshes. */
interface FormLayout {
  readonly total: number;
  readonly crownMatrices: Float32Array;
  readonly trunkMatrices: Float32Array;
  readonly colours: Float32Array;
  readonly centres: Float32Array;
  /** Each look's linear crown colours, when the trees were baked in looks. */
  readonly looks?: readonly Float32Array[];
}

/** `packInstances`' arrays for one form, as crown and trunk matrices. */
function layOut(variant: TreeVariant, packed: TreeInstances): FormLayout {
  const total = packed.rotations.length;
  const layout: FormLayout = {
    total,
    crownMatrices: new Float32Array(total * 16),
    trunkMatrices: new Float32Array(total * 16),
    colours: new Float32Array(total * 3),
    centres: new Float32Array(total * 3),
    ...lookLayout(packed.lookColours),
  };
  for (let i = 0; i < total; i++) {
    const [x, ground, z] = [0, 1, 2].map(
      (k) => packed.positions[i * 3 + k] ?? 0,
    ) as [number, number, number];
    const heightM = packed.scales[i * 2] ?? 1;
    const crownM = packed.scales[i * 2 + 1] ?? 1;
    const crownBaseM = heightM * CROWN_BASE[variant];
    const crownHeightM = heightM - crownBaseM;
    quaternion.setFromAxisAngle(UP, packed.rotations[i] ?? 0);
    position.set(x, ground + crownBaseM, z);
    scale.set(crownM, crownHeightM, crownM);
    matrix
      .compose(position, quaternion, scale)
      .toArray(layout.crownMatrices, i * 16);
    const r = trunkRadiusM(heightM);
    position.set(x, ground, z);
    scale.set(r, crownBaseM + crownHeightM * TRUNK_INTO_CROWN, r);
    matrix
      .compose(position, quaternion, scale)
      .toArray(layout.trunkMatrices, i * 16);
    colour
      .fromArray(packed.colours, i * 3)
      .setRGB(colour.r, colour.g, colour.b, THREE.SRGBColorSpace)
      .toArray(layout.colours, i * 3);
    layout.centres.set([x, ground + heightM / 2, z], i * 3);
  }
  return layout;
}

/** The layout's `looks` field, or nothing for trees without looks. */
function lookLayout(looks: readonly Float32Array[] | undefined): {
  readonly looks?: readonly Float32Array[];
} {
  const linear = linearTreeLooks(looks);
  return linear === undefined ? {} : { looks: linear };
}

/** One of a form's four meshes; crowns carry an instance colour. */
function lodMesh(
  variant: TreeVariant,
  total: number,
  part: Part,
  level: Level,
): THREE.InstancedMesh {
  const { crowns, trunks, crownMaterial, trunkMaterial } = shared();
  const crown = part === "crown";
  const mesh = new THREE.InstancedMesh(
    crown ? crowns[variant][level] : trunks[level],
    crown ? crownMaterial : trunkMaterial,
    total,
  );
  mesh.count = 0;
  mesh.frustumCulled = false;
  if (crown) {
    mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(total * 3),
      3,
    );
  }
  mesh.userData = {
    sharedResources: true,
    treeForm: "trunk",
    treePart: part,
    treeLevel: level,
  };
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    repackTreeLodForCamera(mesh, camera);
  };
  return mesh;
}

/** In a wider map than this the trees' shadows are of the far level, metres. */
const SHADOW_NEAR_M = 240;

/**
 * Every tree of the form that stands in the map, whichever level it is drawn
 * in: the levels follow the eye, and the map is not drawn again for that.
 */
const shadowsOf =
  ({ layout, meshes }: FormLod): ShadowSource =>
  ({ halfWidthM, holds }, take) => {
    const level: Level = halfWidthM > SHADOW_NEAR_M ? "far" : "near";
    for (let i = 0; i < layout.total; i++) {
      if (!holds(layout.centres[i * 3]!, layout.centres[i * 3 + 2]!)) continue;
      take(meshes.crown[level].geometry, layout.crownMatrices, i);
      take(meshes.trunk[level].geometry, layout.trunkMatrices, i);
    }
  };

/**
 * Four instanced meshes per form present (crown and trunk, near and far),
 * each drawing nothing until its first sort (before its first render, or
 * `repackTreeLod`). Each carries `userData`: `sharedResources` (never
 * dispose), `treeForm: "trunk"`, `treePart` and `treeLevel`.
 */
export function trunkTreeObjects(
  placements: readonly TreePlacement[],
): THREE.InstancedMesh[] {
  const objects: THREE.InstancedMesh[] = [];
  for (const [variant, packed] of packInstances(placements)) {
    if (packed.rotations.length === 0) continue;
    const layout = layOut(variant, packed);
    const meshesOf = (part: Part): Record<Level, THREE.InstancedMesh> => ({
      near: lodMesh(variant, layout.total, part, "near"),
      far: lodMesh(variant, layout.total, part, "far"),
    });
    const form: FormLod = {
      layout,
      meshes: { crown: meshesOf("crown"), trunk: meshesOf("trunk") },
      sorted: false,
      sortedAt: { x: 0, y: 0, z: 0 },
      slots: new Int32Array(layout.total),
      taken: 0,
      sightM: Infinity,
    };
    setShadowSource(form.meshes.crown.near, shadowsOf(form));
    for (const part of ["crown", "trunk"] as const) {
      for (const level of ["near", "far"] as const) {
        const mesh = form.meshes[part][level];
        lodStates.set(mesh, { form, part, level });
        objects.push(mesh);
      }
    }
  }
  return objects;
}

/** The squared distance from tree `i`'s centre to `eye`. */
function squaredDistance(
  centres: Float32Array,
  i: number,
  eye: { readonly x: number; readonly y: number; readonly z: number },
): number {
  const dx = (centres[i * 3] ?? 0) - eye.x;
  const dy = (centres[i * 3 + 1] ?? 0) - eye.y;
  const dz = (centres[i * 3 + 2] ?? 0) - eye.z;
  return dx * dx + dy * dy + dz * dz;
}

/** Whether tree `i` stands within the form's sight of `eye`, measured level. */
function isInSight(
  form: FormLod,
  i: number,
  eye: { readonly x: number; readonly z: number },
): boolean {
  const { centres } = form.layout;
  const dx = (centres[i * 3] ?? 0) - eye.x;
  const dz = (centres[i * 3 + 2] ?? 0) - eye.z;
  return dx * dx + dz * dz <= form.sightM * form.sightM;
}

/** One distance pass writing the trees into all four of a form's meshes. */
function sortForm(
  form: FormLod,
  eye: { readonly x: number; readonly y: number; readonly z: number },
): void {
  const { centres, crownMatrices, trunkMatrices, colours, total } = form.layout;
  const { crown, trunk } = form.meshes;
  const nearSquared = TREE_LOD_NEAR_M * TREE_LOD_NEAR_M;
  let near = 0;
  let far = 0;
  for (let i = 0; i < total; i++) {
    if (!isInSight(form, i, eye)) {
      form.slots[i] = BEYOND_SIGHT;
      continue;
    }
    const isNear = squaredDistance(centres, i, eye) < nearSquared;
    const level: Level = isNear ? "near" : "far";
    const slot = isNear ? near++ : far++;
    form.slots[i] = isNear ? slot : ~slot;
    copyItem(crownMatrices, i, crown[level].instanceMatrix.array, slot, 16);
    copyItem(trunkMatrices, i, trunk[level].instanceMatrix.array, slot, 16);
    const tint = crown[level].instanceColor;
    if (tint !== null) copyItem(colours, i, tint.array, slot, 3);
  }
  form.taken = total;
  drawLevels(form, near, far);
}

/** Sets each level's draw count and marks the written prefixes for upload. */
function drawLevels(form: FormLod, near: number, far: number): void {
  const { crown, trunk } = form.meshes;
  for (const [level, count] of [
    ["near", near],
    ["far", far],
  ] as const) {
    for (const mesh of [crown[level], trunk[level]]) {
      mesh.count = count;
      uploadPrefix(mesh.instanceMatrix, count);
      uploadPrefix(mesh.instanceColor, count);
    }
  }
}

/**
 * Sorts this mesh's form (all four of its meshes, in one pass) into the
 * levels the eye (the mesh's own frame, metres) gives its trees, unless the
 * eye is within `TREE_LOD_REPACK_M` of the form's last sort. True when it
 * sorted; false for a mesh this module did not make. The four meshes of a
 * form are made together for one parent, so the eye in one is the eye in all.
 */
export function repackTreeLod(
  mesh: THREE.InstancedMesh,
  eye: { readonly x: number; readonly y: number; readonly z: number },
): boolean {
  const form = lodStates.get(mesh)?.form;
  if (form === undefined) return false;
  const last = form.sortedAt;
  if (
    form.sorted &&
    Math.hypot(eye.x - last.x, eye.y - last.y, eye.z - last.z) <
      TREE_LOD_REPACK_M
  ) {
    return false;
  }
  form.sorted = true;
  last.x = eye.x;
  last.y = eye.y;
  last.z = eye.z;
  sortForm(form, eye);
  return true;
}

/** `repackTreeLod` for the camera, taken in the mesh's own frame. */
export function repackTreeLodForCamera(
  mesh: THREE.InstancedMesh,
  camera: THREE.Camera,
): boolean {
  if (!lodStates.has(mesh)) return false;
  camera.getWorldPosition(cameraWorld);
  return repackTreeLod(mesh, mesh.worldToLocal(cameraWorld));
}

/**
 * Sets how far from the eye the mesh's form draws its trees, measured level
 * (`Infinity`: all of them, as built); the form's next sort applies it. True
 * when that changed the form's sight; undefined for a mesh this module did
 * not make. One call reaches all four meshes of the form.
 */
export function setTrunkTreeSight(
  mesh: THREE.InstancedMesh,
  sightM: number,
): boolean | undefined {
  const form = lodStates.get(mesh)?.form;
  if (form === undefined) return undefined;
  if (form.sightM === sightM) return false;
  form.sightM = sightM;
  form.sorted = false;
  return true;
}

/**
 * Mixes a trunk-form mesh's crown colours by `lookWeights` (one per look
 * the trees were baked in, `checkedTreeLookWeights`) and rewrites the
 * crown slots the last sort filled, so the change shows without a sort and
 * the next sort copies the mix. The trees recoloured, counted once per form
 * (on its near crown mesh, 0 on the other three); undefined for a mesh this
 * module did not make or a form without looks.
 */
export function setTrunkTreeLookWeights(
  mesh: THREE.InstancedMesh,
  lookWeights: readonly number[],
): number | undefined {
  const entry = lodStates.get(mesh);
  const looks = entry?.form.layout.looks;
  if (entry === undefined || looks === undefined) return undefined;
  checkedTreeLookWeights(lookWeights, looks.length);
  if (entry.part !== "crown" || entry.level !== "near") return 0;
  mixTreeLooks(looks, lookWeights, entry.form.layout.colours);
  rewriteCrownSlots(entry.form);
  return entry.form.layout.total;
}

/** Copies the layout's crown colours into the slots the last sort filled. */
function rewriteCrownSlots(form: FormLod): void {
  const { near, far } = form.meshes.crown;
  for (let i = 0; i < form.taken; i++) {
    const slot = form.slots[i] ?? 0;
    if (slot === BEYOND_SIGHT) continue;
    const tint = (slot >= 0 ? near : far).instanceColor;
    if (tint === null) continue;
    copyItem(form.layout.colours, i, tint.array, slot >= 0 ? slot : ~slot, 3);
  }
  uploadPrefix(near.instanceColor, near.count);
  uploadPrefix(far.instanceColor, far.count);
}
