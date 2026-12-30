/**
 * The city's details near the camera as the 3D view holds them: one draw for
 * the lines, steps and decks, and one for the gravestones, each cut to the
 * blocks of ground that are close enough to be seen.
 *
 * NOTHING POPS: every vertex knows how far it is seen, and over the last
 * quarter of that way it dissolves (`FADE_FROM`), or a stone sinks into the
 * ground. NOTHING MOVES either, so a resting camera asks for no frame.
 *
 * @see near-view.ts.md
 */

import * as THREE from "three";
import {
  GRAVE_BLOCK_FIELDS,
  GRAVE_LOOK_FIELDS,
  GRAVE_OUTLINES,
  NEAR_BLOCK_FIELDS,
  PROP_FIELDS,
  REACH_UNIT_M,
  type CityDetails,
  type Graves,
  type NearDetailMesh,
  type PropKind,
} from "osm-h3";
import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";

import type { PartShift } from "./held-city.js";

/** How far gravestones are seen, metres. */
export const GRAVES_REACH_M = 120;

/** Where a thing begins to dissolve, as a share of how far it is seen. */
const FADE_FROM = 0.75;

/** The camera moves this far before the blocks are chosen again, metres. */
const STEP_M = 6;

/** Light grey stone, raw like every painted colour here; each differs a little. */
const STONE_RGB = [0.76, 0.75, 0.71] as const;

/** Puts `code` behind `anchor`; an anchor three.js renamed is an error. */
function after(source: string, anchor: string, code: string): string {
  if (!source.includes(anchor)) throw new Error(`no "${anchor}" to patch`);
  return source.replace(anchor, () => `${anchor}\n${code}`);
}

/** A regular sieve of 16 steps: what is drawn of a thing that dissolves. */
const SIEVE = [
  "float nearSieve() {",
  // WHOLE NUMBERS: pixels lie at halves, and with those a step is over 1.
  "  vec2 p = floor(mod(gl_FragCoord.xy, 4.0));",
  "  vec2 a = mod(p, 2.0), b = floor(p / 2.0);",
  "  float fine = mod(2.0 * a.x + 3.0 * a.y, 4.0);",
  "  float coarse = mod(2.0 * b.x + 3.0 * b.y, 4.0);",
  "  return (4.0 * fine + coarse + 0.5) / 16.0;",
  "}",
].join("\n");

/**
 * The stones' light is worked out per face. THE SHADOW still moves its look-up
 * along a normal, and along none at all it turns black.
 */
const UP_NORMAL = "objectNormal = vec3(0.0, 1.0, 0.0);";

const withUpNormal = (vertexShader: string): string =>
  after(vertexShader, "#include <beginnormal_vertex>", UP_NORMAL);

/** The material of the lines, steps and decks: painted per vertex, dissolving. */
function detailMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = after(
      after(
        shader.vertexShader,
        "#include <common>",
        "attribute vec4 nearPaint;\nvarying vec4 vNearPaint;",
      ),
      "#include <begin_vertex>",
      "vNearPaint = nearPaint;",
    );
    shader.fragmentShader = after(
      after(
        shader.fragmentShader,
        "#include <common>",
        `varying vec4 vNearPaint;\n${SIEVE}`,
      ),
      "#include <color_fragment>",
      [
        `float nearReach = vNearPaint.a * ${glslFloat(255 * REACH_UNIT_M)};`,
        `float nearSeen = 1.0 - smoothstep(${glslFloat(FADE_FROM)}, 1.0, length(vViewPosition) / nearReach);`,
        "if (nearSeen <= nearSieve()) discard;",
        "diffuseColor.rgb *= vNearPaint.rgb;",
      ].join("\n"),
    );
  };
  material.customProgramCacheKey = () => "near-details";
  return material;
}

/** One stone of every outline at once; the instance picks its own. */
function stoneGeometry(): THREE.InstancedBufferGeometry {
  const profiles = GRAVE_OUTLINES.map((top) => [[-0.5, 0], [0.5, 0], ...top]);
  const count = profiles[0]!.length;
  const outline: number[][] = profiles.map(() => []);
  const side: number[] = [];
  for (const z of [0.5, -0.5]) {
    for (let k = 0; k < count; k += 1) {
      profiles.forEach((profile, i) => outline[i]!.push(...profile[k]!));
      side.push(z);
    }
  }
  const index: number[] = [];
  for (let k = 1; k + 1 < count; k += 1) {
    index.push(0, k, k + 1, count, count + k + 1, count + k);
  }
  // The foot stands in the ground: its side is never seen.
  for (let k = 1; k < count; k += 1) {
    const next = (k + 1) % count;
    index.push(k, count + k, count + next, k, count + next, next);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  outline.forEach((points, i) =>
    geometry.setAttribute(
      `stoneOutline${String(i)}`,
      new THREE.Float32BufferAttribute(points, 2),
    ),
  );
  geometry.setAttribute("stoneSide", new THREE.Float32BufferAttribute(side, 1));
  // three asks for positions; the shader makes its own.
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(new Float32Array(side.length * 3), 3),
  );
  geometry.setIndex(index);
  geometry.instanceCount = 0;
  return geometry;
}

function stoneMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.95,
    flatShading: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = after(
      after(
        withUpNormal(shader.vertexShader),
        "#include <common>",
        [
          "attribute vec2 stoneOutline0;",
          "attribute vec2 stoneOutline1;",
          "attribute vec2 stoneOutline2;",
          "attribute float stoneSide;",
          "attribute vec4 stonePlace;",
          "attribute vec4 stoneLook;",
          "attribute vec2 stoneTone;",
          "varying float vStoneTone;",
        ].join("\n"),
      ),
      "#include <begin_vertex>",
      [
        "vec2 outline = stoneLook.x < 0.5 ? stoneOutline0 : stoneLook.x < 1.5 ? stoneOutline1 : stoneOutline2;",
        "vec3 size = stoneLook.yzw / 100.0;",
        "float away = distance((modelViewMatrix * vec4(stonePlace.xyz, 1.0)).xyz, vec3(0.0));",
        // IT SINKS where it ends: no stone is there from one step to the next.
        `float up = 1.0 - smoothstep(${glslFloat(GRAVES_REACH_M * FADE_FROM)}, ${glslFloat(GRAVES_REACH_M)}, away);`,
        "float lean = (stoneTone.y - 128.0) / 127.0 * 0.09;",
        "vec3 at = vec3(outline.x * size.x, outline.y * size.y * up - 0.06, stoneSide * size.z);",
        "at.z += lean * at.y;",
        "float c = cos(stonePlace.w), s = sin(stonePlace.w);",
        "transformed = stonePlace.xyz + vec3(c * at.x + s * at.z, at.y, -s * at.x + c * at.z);",
        "vStoneTone = 1.0 + (stoneTone.x - 128.0) / 127.0 * 0.22;",
      ].join("\n"),
    );
    shader.fragmentShader = after(
      after(
        shader.fragmentShader,
        "#include <common>",
        "varying float vStoneTone;",
      ),
      "#include <color_fragment>",
      `diffuseColor.rgb *= vec3(${STONE_RGB.map(glslFloat).join(", ")}) * vStoneTone;`,
    );
  };
  material.customProgramCacheKey = () => "near-graves";
  return material;
}

/**
 * The normal of each vertex: its face's own, for no face shares one. The pass
 * for the ambient occlusion reads them, and without any it paints black.
 */
function faceNormals({ positions, indices }: NearDetailMesh): Int8Array {
  const normals = new Int8Array((positions.length / 3) * 4);
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [
      indices[t]! * 3,
      indices[t + 1]! * 3,
      indices[t + 2]! * 3,
    ];
    const [ux, uy, uz] = [0, 1, 2].map(
      (k) => positions[b + k]! - positions[a + k]!,
    ) as [number, number, number];
    const [vx, vy, vz] = [0, 1, 2].map(
      (k) => positions[c + k]! - positions[a + k]!,
    ) as [number, number, number];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(...n);
    // A sliver has no direction of its own: it lies on the ground.
    const unit = length > 0 ? n.map((v) => (v / length) * 127) : [0, 127, 0];
    for (const v of [a, b, c]) normals.set(unit, (v / 3) * 4);
  }
  return normals;
}

/** The material of the trials' models: only what is white in one takes a tint. */
function propMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.75,
    flatShading: true,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = after(
      withUpNormal(shader.vertexShader),
      "#include <color_vertex>",
      "vColor.rgb = mix(color.rgb, instanceColor.rgb, step(0.985, min(color.r, min(color.g, color.b))));",
    );
  };
  material.customProgramCacheKey = () => "near-props";
  return material;
}

/** One kind of model: all its places, of which the close ones are drawn. */
class Props {
  readonly mesh: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  private readonly kind: PropKind;

  constructor(kind: PropKind, material: THREE.Material) {
    this.kind = kind;
    const geometry = new THREE.BufferGeometry();
    const { positions, paint, indices } = kind.mesh;
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute(
      "normal",
      new THREE.BufferAttribute(faceNormals(kind.mesh), 4, true),
    );
    geometry.setAttribute("color", new THREE.BufferAttribute(paint, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    this.mesh = new THREE.InstancedMesh(
      geometry,
      material,
      kind.places.length / PROP_FIELDS,
    );
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Uint8Array(kind.tints.length),
      3,
      true,
    );
    this.mesh.name = kind.name;
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.userData["cosmetic"] = true;
    this.mesh.userData["cityLayer"] = "props";
    this.mesh.raycast = () => undefined;
  }

  choose(eye: THREE.Vector3): void {
    const { places, tints, reachM } = this.kind;
    let to = 0;
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    for (let i = 0; i < places.length; i += PROP_FIELDS) {
      at.fromArray(places, i);
      if (at.distanceTo(eye) > reachM) continue;
      size.fromArray(places, i + 4);
      this.turn.setFromAxisAngle(this.up, places[i + 3]!);
      this.mesh.setMatrixAt(to, this.matrix.compose(at, this.turn, size));
      const from = (i / PROP_FIELDS) * 3;
      this.mesh.instanceColor!.array.set(
        tints.subarray(from, from + 3),
        to * 3,
      );
      to += 1;
    }
    this.mesh.count = to;
    this.mesh.visible = to > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

/** The blocks of a build that are close: runs of a sorted buffer. */
function closeRuns(
  blocks: Float32Array,
  fields: number,
  eye: THREE.Vector3,
  reachOf: (at: number) => number,
): (readonly [start: number, count: number])[] {
  const runs: (readonly [number, number])[] = [];
  for (let at = 0; at < blocks.length; at += fields) {
    const [x, y, z, radius] = blocks.subarray(at, at + 4) as unknown as [
      number,
      number,
      number,
      number,
    ];
    const away = Math.hypot(x - eye.x, y - eye.y, z - eye.z) - radius;
    if (away > reachOf(at) + STEP_M) continue;
    runs.push([blocks[at + fields - 2]!, blocks[at + fields - 1]!]);
  }
  return runs;
}

const total = (runs: readonly (readonly [number, number])[]): number =>
  runs.reduce((sum, [, count]) => sum + count, 0);

export class NearView {
  readonly object = new THREE.Group();
  private readonly lines = new THREE.Mesh(
    new THREE.BufferGeometry(),
    detailMaterial(),
  );
  private readonly stones = new THREE.Mesh(stoneGeometry(), stoneMaterial());
  private readonly propLook = propMaterial();
  private props: Props[] = [];
  private built: CityDetails | undefined;
  private withRoads = true;
  private chosenAt: THREE.Vector3 | undefined;
  private readonly eye = new THREE.Vector3();

  constructor(parent: THREE.Object3D) {
    this.object.name = "near-details";
    for (const mesh of [this.lines, this.stones]) {
      mesh.visible = false;
      // Cut to what is close already, and the geometry has no bounds.
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      // Nothing to click, nothing to walk into.
      mesh.userData["cosmetic"] = true;
      mesh.raycast = () => undefined;
      this.object.add(mesh);
    }
    parent.add(this.object);
  }

  /**
   * The noon brightening the roads under it wear (`CityLook`): the details are
   * no part of the city it is given to.
   */
  setGain(gain: number): void {
    this.lines.material.color.setScalar(gain);
    this.stones.material.color.setScalar(gain);
    this.propLook.color.setScalar(gain);
  }

  /** What the last `follow` drew, for the readouts and the tests. */
  get drawn(): { readonly triangles: number; readonly stones: number } {
    return {
      triangles: this.lines.visible
        ? this.lines.geometry.drawRange.count / 3
        : 0,
      stones: this.stones.visible ? this.stones.geometry.instanceCount : 0,
    };
  }

  /**
   * Draws `built`, moved by `shift` into the frame of now; undefined draws
   * none. The same object again moves only. Without roads what lies on them
   * goes too: steps and lane lines.
   */
  show(
    built: CityDetails | undefined,
    shift: PartShift | undefined,
    withRoads = true,
  ): void {
    if (withRoads !== this.withRoads) {
      this.withRoads = withRoads;
      this.chosenAt = undefined;
    }
    if (built !== this.built) {
      this.built = built;
      this.chosenAt = undefined;
      this.takeLines(built?.mesh);
      for (const { mesh } of this.props) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.dispose();
      }
      this.props = (built?.props ?? []).map(
        (kind) => new Props(kind, this.propLook),
      );
      for (const { mesh } of this.props) this.object.add(mesh);
    }
    if (shift === undefined) return;
    this.object.position.set(shift.x, shift.up, -shift.y);
  }

  private takeLines(mesh: NearDetailMesh | undefined): void {
    const geometry = new THREE.BufferGeometry();
    if (mesh !== undefined && mesh.indices.length > 0) {
      geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(mesh.positions, 3),
      );
      geometry.setAttribute(
        "normal",
        new THREE.BufferAttribute(faceNormals(mesh), 4, true),
      );
      geometry.setAttribute(
        "nearPaint",
        new THREE.BufferAttribute(mesh.paint, 4, true),
      );
    }
    this.lines.geometry.dispose();
    this.lines.geometry = geometry;
    this.lines.visible = false;
    this.stones.visible = false;
  }

  /**
   * Once per frame, before it is drawn. `isWanted`: whether the city's ground
   * is there to stand on.
   */
  follow(camera: THREE.Camera, isWanted: boolean): void {
    this.object.visible = isWanted && this.built !== undefined;
    if (!this.object.visible) return;
    this.object.updateWorldMatrix(true, false);
    camera.getWorldPosition(this.eye);
    this.object.worldToLocal(this.eye);
    if (
      this.chosenAt !== undefined &&
      this.chosenAt.distanceTo(this.eye) < STEP_M
    ) {
      return;
    }
    this.chosenAt = this.eye.clone();
    this.chooseLines(this.built!.mesh);
    this.chooseStones(this.built!.graves);
    for (const one of this.props) one.choose(this.eye);
  }

  private chooseLines({ indices, blocks }: NearDetailMesh): void {
    const runs = closeRuns(blocks, NEAR_BLOCK_FIELDS, this.eye, (at) =>
      this.withRoads || blocks[at + 5] === 0 ? blocks[at + 4]! : -Infinity,
    );
    const count = total(runs);
    this.lines.visible = count > 0;
    if (count === 0) return;
    const { geometry } = this.lines;
    let index = geometry.index;
    if (index === null || index.array.length < count) {
      // ROOM TO GROW: a buffer of another size is a new one for the card.
      const room = Math.min(indices.length, Math.ceil(count * 1.5));
      index = new THREE.BufferAttribute(new Uint32Array(room), 1);
      index.setUsage(THREE.DynamicDrawUsage);
      // The old index buffer would stay on the card.
      geometry.dispose();
      geometry.setIndex(index);
    }
    let at = 0;
    for (const [start, length] of runs) {
      index.array.set(indices.subarray(start, start + length), at);
      at += length;
    }
    index.needsUpdate = true;
    geometry.setDrawRange(0, count);
  }

  private chooseStones(graves: Graves | undefined): void {
    const runs =
      graves === undefined
        ? []
        : closeRuns(
            graves.blocks,
            GRAVE_BLOCK_FIELDS,
            this.eye,
            () => GRAVES_REACH_M,
          );
    const count = total(runs);
    this.stones.visible = count > 0;
    this.stones.geometry.instanceCount = count;
    if (graves === undefined || count === 0) return;
    const places = new Float32Array(count * 4);
    const looks = new Uint8Array(count * 4);
    const tones = new Uint8Array(count * 2);
    let to = 0;
    for (const [start, length] of runs) {
      places.set(
        graves.places.subarray(start * 4, (start + length) * 4),
        to * 4,
      );
      for (let i = 0; i < length; i += 1, to += 1) {
        const from = (start + i) * GRAVE_LOOK_FIELDS;
        looks.set(graves.looks.subarray(from, from + 4), to * 4);
        tones.set(graves.looks.subarray(from + 4, from + 6), to * 2);
      }
    }
    const { geometry } = this.stones;
    // Frees the buffers of the last choice; three makes new ones on the draw.
    geometry.dispose();
    const attribute = (array: Float32Array | Uint8Array, size: number) =>
      new THREE.InstancedBufferAttribute(array, size);
    geometry.setAttribute("stonePlace", attribute(places, 4));
    geometry.setAttribute("stoneLook", attribute(looks, 4));
    geometry.setAttribute("stoneTone", attribute(tones, 2));
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const mesh of [this.lines, this.stones]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
