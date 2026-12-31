/**
 * A figure as a three.js object whose one mesh is bent to any moment of a
 * movement, with a shadow where it stands. Many of them can share the
 * pictures and the mesh of one figure.
 *
 * Sidecar: `posed-figure.ts.md`.
 */

import * as THREE from "three";
import { paintFigure } from "../character-canvas";
import { figureTexture } from "../figure-texture";
import { bendFigure, isAwayAt, type Moment } from "./figure-bend";
import { mirror, paintBackOver } from "./figure-picture";
import { BONE, MOST_BONES, type FigureSkin } from "./figure-skin";
import { penOf, pixelsOf } from "./library-sheet";
import type { FigureSheet } from "./sheet-paint";
import { LIMBS, type LimbName, type Skeleton } from "./skeleton";

/** As a figure of the theater has them. */
const ANISOTROPY = 8;
const SEEN = 0.02;
const SHADOW = { radius: 0.17, opacity: 0.25, lift: 0.004 } as const;
/** From where on its mouth is half and wide open. */
const MOUTH = { ajar: 0.25, open: 0.65 } as const;
/** What lies over what, from behind to the front, and how far apart it is,
 *  part of the height. `held`: so much further from the body than its arm. */
const LAYER = { arm: 3, held: 1, leg: 0.6, head: 1.5, apart: 0.002 } as const;

/** The pictures of a figure as textures, the same for every skeleton. */
export interface FigureLook {
  readonly hasMouths: boolean;
  /** How wide the picture is, times its height. */
  readonly aspect: number;
  readonly maps: Readonly<
    Record<"idle" | "ajar" | "open" | "back", THREE.Texture>
  >;
  /** Where a place of the picture is in its textures. */
  readonly uvOf: (
    x: number,
    yFromTop: number,
  ) => readonly [u: number, v: number];
  dispose(): void;
}

function backOf({ idle, back }: FigureSheet["pictures"]): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = idle.width;
  canvas.height = idle.height;
  penOf(canvas).drawImage(back ?? idle, 0, 0);
  const pixels = pixelsOf(canvas);
  // It is laid on the mesh of the front, which is seen mirrored from behind.
  if (back) mirror(pixels);
  else paintBackOver(pixels);
  penOf(canvas).putImageData(pixels, 0, 0);
  return canvas;
}

/** Takes a moment: made once for a figure. */
export function createFigureLook({ pictures }: FigureSheet): FigureLook {
  const { idle, "talk-a": ajar, "talk-b": open } = pictures;
  const { front, figureH, pad } = paintFigure(idle);
  const mapOf = (canvas: HTMLCanvasElement): THREE.Texture =>
    figureTexture(canvas, { anisotropy: ANISOTROPY });
  const painted = (picture: HTMLCanvasElement): THREE.Texture =>
    mapOf(paintFigure(picture).front);
  const idleMap = mapOf(front);
  const hasMouths = ajar !== undefined && open !== undefined;
  const maps = {
    idle: idleMap,
    ajar: hasMouths ? painted(ajar) : idleMap,
    open: hasMouths ? painted(open) : idleMap,
    back: painted(backOf(pictures)),
  };
  return {
    hasMouths,
    aspect: idle.width / idle.height,
    maps,
    uvOf: (x, yFromTop) => [
      0.5 + (x * figureH) / front.width,
      1 - (pad + yFromTop * figureH) / front.height,
    ],
    dispose() {
      for (const map of new Set(Object.values(maps))) map.dispose();
    },
  };
}

/** A mesh as three.js takes it, for all figures that are bent on it. */
export interface SkinGeometry {
  readonly skin: FigureSkin;
  readonly uv: THREE.BufferAttribute;
  /** Which triangle is drawn after which, seen from the front and from
   *  behind: what blends has to be drawn from the back to the front. */
  readonly ahead: THREE.BufferAttribute;
  readonly away: THREE.BufferAttribute;
  /** How far before the others each point lies, the same way. */
  readonly aheadZ: Float32Array;
  readonly awayZ: Float32Array;
}

export function geometryOf(
  skin: FigureSkin,
  limbs: Skeleton["limbs"],
  { uvOf }: Pick<FigureLook, "uvOf">,
): SkinGeometry {
  const { count, x, y, below, index, bones, shares, held, ties } = skin;
  const { legLayers } = skin;
  const uv = new Float32Array(2 * count);
  for (let i = 0; i < count; i++) {
    uv.set(uvOf(x[i]!, 1 - y[i]! - below), 2 * i);
  }
  const layerOf = (limb: LimbName): number =>
    (limb.startsWith("arm") ? LAYER.arm : LAYER.leg) *
    (limbs[limb].front ? 1 : -1);
  const seen = (isAway: boolean) => {
    const layers = new Float32Array(3 + 2 * LIMBS.length);
    layers[BONE.head] = LAYER.head;
    for (const limb of LIMBS) {
      // Seen from behind, what was before the body is behind it.
      if (legLayers && limb.startsWith("leg")) continue;
      const layer = layerOf(limb) * (isAway ? -1 : 1);
      layers[BONE[limb]] = layers[BONE[limb] + 1] = layer;
    }
    const z = new Float32Array(count);
    legLayers?.forEach((layer, i) => {
      z[i] = layer * LAYER.apart * (isAway ? -1 : 1);
    });
    for (let k = 0; k < count * MOST_BONES; k++) {
      z[Math.floor(k / MOST_BONES)]! +=
        layers[bones[k]!]! * shares[k]! * LAYER.apart;
    }
    for (const { side, share } of held) {
      const layer = layers[BONE[`arm${side}`]]!;
      const own = (layer + Math.sign(layer) * LAYER.held) * LAYER.apart;
      for (let i = 0; i < count; i++) z[i]! += share[i]! * (own - z[i]!);
    }
    for (let t = 0; t < ties.length; t += 3) {
      z[ties[t]!] = (z[ties[t + 1]!]! + z[ties[t + 2]!]!) / 2;
    }
    const triangles = Array.from({ length: index.length / 3 }, (_, t) => ({
      t,
      z: z[index[3 * t]!]! + z[index[3 * t + 1]!]! + z[index[3 * t + 2]!]!,
    })).sort((a, b) => a.z - b.z);
    const order = new Uint32Array(index.length);
    triangles.forEach(({ t }, n) =>
      order.set(index.subarray(3 * t, 3 * t + 3), 3 * n),
    );
    return { z, order: new THREE.BufferAttribute(order, 1) };
  };
  const [ahead, away] = [seen(false), seen(true)];
  return {
    skin,
    uv: new THREE.BufferAttribute(uv, 2),
    ...{ ahead: ahead.order, away: away.order },
    ...{ aheadZ: ahead.z, awayZ: away.z },
  };
}

export interface PosedFigure {
  /** Its height is 1. */
  readonly object: THREE.Group;
  /** From now on it is bent on this mesh. */
  wear(geometry: SkinGeometry): void;
  /** `loud`: how loud it speaks, 0 to 1. */
  update(moment: Moment, loud: number): void;
  dispose(): void;
}

/** The shadow of a figure whose height is 1. */
export function createShadow(): THREE.Mesh {
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(SHADOW.radius, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      color: "black",
      transparent: true,
      opacity: SHADOW.opacity,
      depthWrite: false,
    }),
  );
  shadow.position.y = SHADOW.lift;
  // Under the soft edge of every figure.
  shadow.renderOrder = -1;
  return shadow;
}

export const figureMaterial = (map: THREE.Texture): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    // Else a two-sided picture that blends is drawn twice.
    forceSinglePass: true,
    alphaTest: SEEN,
    side: THREE.DoubleSide,
  });

/** One that shares `look` with others; nothing is seen until it wears a
 *  mesh. */
export function createPosedFigure(look: FigureLook): PosedFigure {
  const material = figureMaterial(look.maps.idle);
  const picture = new THREE.Mesh(new THREE.BufferGeometry(), material);
  picture.name = "picture";
  // Its corners move, so its bounds do not hold.
  picture.frustumCulled = false;
  picture.visible = false;
  const shadow = createShadow();
  const object = new THREE.Group();
  object.add(picture, shadow);
  let worn: SkinGeometry | null = null;
  let places = new Float32Array();

  return {
    object,
    wear(geometry) {
      const { count } = geometry.skin;
      if (worn?.skin.count !== count) {
        picture.geometry.dispose();
        picture.geometry = new THREE.BufferGeometry();
        const corners = new THREE.BufferAttribute(
          new Float32Array(3 * count),
          3,
        );
        corners.setUsage(THREE.DynamicDrawUsage);
        picture.geometry.setAttribute("position", corners);
        places = new Float32Array(2 * count);
      }
      picture.geometry.setAttribute("uv", geometry.uv);
      worn = geometry;
    },
    update(moment, loud) {
      if (worn === null) return;
      bendFigure(worn.skin, moment, places);
      const isAway = isAwayAt(moment);
      const z = isAway ? worn.awayZ : worn.aheadZ;
      const corners = picture.geometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      const to = corners.array;
      for (let i = 0; i < z.length; i++) {
        to[3 * i] = places[2 * i]!;
        to[3 * i + 1] = places[2 * i + 1]!;
        to[3 * i + 2] = z[i]!;
      }
      corners.needsUpdate = true;
      picture.geometry.setIndex(isAway ? worn.away : worn.ahead);
      const { maps } = look;
      const mouth =
        loud > MOUTH.open ? "open" : loud > MOUTH.ajar ? "ajar" : "idle";
      material.map = maps[isAway ? "back" : mouth];
      picture.visible = true;
    },
    dispose() {
      picture.geometry.dispose();
      material.dispose();
      shadow.geometry.dispose();
      (shadow.material as THREE.Material).dispose();
      object.removeFromParent();
    },
  };
}
