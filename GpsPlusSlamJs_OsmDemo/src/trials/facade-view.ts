/**
 * TRIAL. The small geometry of one map cell's fronts, made in blocks of
 * ground near the camera only and thrown away behind it.
 */
import * as THREE from "three";
import {
  FACADE_DOOR,
  FACADE_ITEM,
  FACADE_SHOP,
  FACADE_WALL,
  type CityFacades,
} from "osm-h3";
import {
  dressDoor,
  dressItem,
  dressShop,
  dressWall,
  readWall,
} from "./facade-dress.js";
import { facadeMaterial, shadeMaterial } from "./facade-materials.js";
import { FacadePen } from "./facade-pen.js";
import type { Try } from "./tries.js";

const BLOCK_M = 64;
/** Per tier: how far its blocks are made. The last is for what is seen far. */
const TIERS = [420, 170, 1020] as const;

interface Lists {
  readonly walls: number[];
  readonly doors: number[];
  readonly shops: number[];
  readonly items: number[];
  readonly tall: number[];
}
interface Block {
  readonly x: number;
  readonly y: number;
  readonly lists: Lists;
  readonly made: (THREE.Object3D | undefined)[];
}

let solid: THREE.MeshStandardMaterial | undefined;
let shade: THREE.ShaderMaterial | undefined;

export class FacadeView extends THREE.Group {
  private readonly blocks: Block[] = [];
  private readonly eye = new THREE.Vector3();
  /** Milliseconds per frame that new blocks may take. */
  static budgetMs = 8;
  /** Milliseconds spent and triangles made, for the readout. */
  readonly cost = { ms: 0, blocks: 0, triangles: 0 };

  constructor(
    private readonly of: CityFacades,
    private readonly tries: readonly Try[],
  ) {
    super();
    this.userData["cosmetic"] = true;
    this.userData["sharedResources"] = true;
    const byKey = new Map<string, Block>();
    const put = (x: number, y: number, list: keyof Lists, i: number): void => {
      const [cx, cy] = [Math.floor(x / BLOCK_M), Math.floor(y / BLOCK_M)];
      const key = `${cx},${cy}`;
      let block = byKey.get(key);
      if (block === undefined) {
        block = {
          x: (cx + 0.5) * BLOCK_M,
          y: (cy + 0.5) * BLOCK_M,
          lists: { walls: [], doors: [], shops: [], items: [], tall: [] },
          made: [],
        };
        byKey.set(key, block);
        this.blocks.push(block);
      }
      block.lists[list].push(i);
    };
    const each = (a: Float32Array, n: number, list: keyof Lists): void => {
      for (let i = 0; i * n < a.length; i += 1)
        put(a[i * n]!, a[i * n + 1]!, list, i);
    };
    each(of.walls, FACADE_WALL, "walls");
    if (tries.includes("doors")) each(of.doors, FACADE_DOOR, "doors");
    if (tries.includes("shops")) each(of.shops, FACADE_SHOP, "shops");
    for (let i = 0; i * FACADE_ITEM < of.items.length; i += 1) {
      const kind = of.items[i * FACADE_ITEM + 4]!;
      const tall = kind >= 8 && kind <= 12;
      put(
        of.items[i * FACADE_ITEM]!,
        of.items[i * FACADE_ITEM + 1]!,
        tall ? "tall" : "items",
        i,
      );
    }
  }

  /** Makes the next blocks near the camera; true while some are missing. */
  follow(camera: THREE.Camera): boolean {
    this.updateWorldMatrix(true, false);
    camera.getWorldPosition(this.eye);
    this.worldToLocal(this.eye);
    const { x, z } = this.eye;
    const wanted: { block: Block; tier: number; away: number }[] = [];
    for (const block of this.blocks) {
      const away = Math.hypot(block.x - x, -block.y - z) - BLOCK_M * 0.7;
      TIERS.forEach((reach, tier) => {
        const made = block.made[tier];
        if (made !== undefined) {
          made.visible = away < reach;
          if (away > reach * 1.3 + 60) {
            this.drop(made);
            block.made[tier] = undefined;
          }
        } else if (away < reach) wanted.push({ block, tier, away });
      });
    }
    wanted.sort((a, b) => a.away - b.away);
    const from = performance.now();
    let k = 0;
    for (
      ;
      k < wanted.length && performance.now() - from < FacadeView.budgetMs;
      k += 1
    ) {
      const { block, tier } = wanted[k]!;
      block.made[tier] = this.make(block, tier);
      this.add(block.made[tier]);
    }
    this.cost.ms += performance.now() - from;
    this.cost.blocks += k;
    return k < wanted.length;
  }

  private make({ lists }: Block, tier: number): THREE.Object3D {
    const pen = new FacadePen();
    const on = (name: Try): boolean => this.tries.includes(name);
    if (tier === 2)
      for (const i of lists.tall) dressItem(pen, this.of.items, i, on);
    else {
      for (const i of lists.walls)
        dressWall(pen, readWall(this.of.walls, i), on, tier === 1);
      if (tier === 0) {
        for (const i of lists.doors) dressDoor(pen, this.of.doors, i);
        for (const i of lists.shops) dressShop(pen, this.of.shops, i);
        for (const i of lists.items) dressItem(pen, this.of.items, i, on);
      }
    }
    this.cost.triangles += pen.triangles;
    const built = pen.build();
    const group = new THREE.Group();
    group.userData["triangles"] = pen.triangles;
    solid ??= facadeMaterial();
    shade ??= shadeMaterial();
    const add = (
      geometry: THREE.BufferGeometry | undefined,
      material: THREE.Material,
    ): void => {
      if (geometry === undefined) return;
      const mesh = new THREE.Mesh(geometry, material);
      mesh.raycast = () => undefined;
      mesh.receiveShadow = material === solid;
      mesh.userData["sharedResources"] = true;
      mesh.userData["cosmetic"] = true;
      group.add(mesh);
    };
    add(built.solid, solid);
    add(built.shade, shade);
    return group;
  }

  private drop(object: THREE.Object3D): void {
    this.remove(object);
    this.cost.triangles -= object.userData["triangles"] as number;
    for (const mesh of object.children) (mesh as THREE.Mesh).geometry.dispose();
  }

  disposeAll(): void {
    for (const block of this.blocks)
      for (const made of block.made) if (made !== undefined) this.drop(made);
  }
}

/** Every facade view under a root, brought to the camera. */
export function followFacades(
  root: THREE.Object3D,
  camera: THREE.Camera,
): boolean {
  let more = false;
  // THE LIGHT OF THE WALLS: the same brightening and the same sky.
  const wall = root.children.find(
    (o) => o.userData["cityLayer"] === "buildings",
  ) as THREE.Mesh | undefined;
  if (
    solid !== undefined &&
    wall?.material instanceof THREE.MeshStandardMaterial
  ) {
    const from = wall.material;
    if ((solid.envMap === null) !== (from.envMap === null))
      solid.needsUpdate = true;
    solid.envMap = from.envMap;
    solid.envMapIntensity = from.envMapIntensity;
    solid.color.copy(from.color);
  }
  for (const child of root.children)
    if (child instanceof FacadeView && child.visible)
      more = child.follow(camera) || more;
  return more;
}
