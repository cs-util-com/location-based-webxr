/**
 * The drawn city as a set of parts: brings the three.js objects under the
 * city's root to a `PlacedCity`, touching only what changed.
 *
 * Every object is a DIRECT child of the root, whatever part it belongs to:
 * the AR sight limit and the picking walk the root's children.
 *
 * @see city-parts.ts.md
 */

import * as THREE from "three";
import type { FurniturePlacement, PoiMarker, TreePlacement } from "osm-h3";
import type { LookMix } from "osm-h3/three";

import type { PartShift, PlacedCity, PlacedPart } from "./held-city.js";
import {
  drawMeshLayers,
  drawsLayer,
  MESH_LAYERS,
  meshLayerStats,
  type BuildingStats,
  type MeshLayerContext,
  type MeshLayerDescriptor,
  type MeshLayers,
} from "./mesh-layers.js";
import type { CityPart, TransferableMesh } from "./worker/protocol.js";

/** How to draw: the layers, what they need beyond the geometry, the looks. */
interface CityDrawOptions {
  readonly layers: MeshLayers | undefined;
  readonly context: Omit<MeshLayerContext, "drawnHostLayers" | "looks">;
  /** The look mix a part draws on; undefined for a fixed scheme's build. */
  readonly looksOf: (part: CityPart) => LookMix | undefined;
}

/** The objects one owner put under the root for one layer. */
interface Drawn {
  /** What they were built from; drawn again only when one of these changed. */
  readonly inputs: readonly unknown[];
  readonly objects: readonly {
    readonly object: THREE.Object3D;
    /** Where the layer table put it (a road's lift), before any shift. */
    readonly base: THREE.Vector3;
  }[];
}

/** What a layer wants drawn for one owner. */
interface Wanted {
  readonly owner: unknown;
  readonly inputs: readonly unknown[];
  readonly shift: PartShift;
  readonly mesh: () => TransferableMesh;
  readonly looks: LookMix | undefined;
}

const NO_SHIFT: PartShift = { x: 0, y: 0, up: 0 };

const NO_MESH: TransferableMesh = {
  buildings: [],
  trees: [],
  furniture: [],
  plates: [],
  plateCount: 0,
  poi: [],
  roads: [],
  roadCount: 0,
  regions: [],
  volumes: 0,
  parts: 0,
  guessedHeights: 0,
  approximateRoofs: 0,
  inventedRoofCount: 0,
  fallbackBuildings: 0,
  barriers: 0,
};

/** The drawn parts under one root (see the file header). */
export class CityParts {
  private drawn = new Map<string, Map<unknown, Drawn>>();

  constructor(private readonly root: THREE.Object3D) {}

  /**
   * Draws `city`: adds what is new, moves what stays, removes and disposes
   * the rest, all in one turn, so no frame shows a hole or a part twice. When
   * one of them cannot be drawn it throws and the drawn city stays as it was.
   * Returns the objects it added and the counters of the cells still held.
   */
  draw(
    city: PlacedCity,
    options: CityDrawOptions,
  ): { added: THREE.Object3D[]; stats: BuildingStats } {
    const { layers } = options;
    const added: THREE.Object3D[] = [];
    const fresh: Drawn[] = [];
    const next = new Map<string, Map<unknown, Drawn>>();
    const moves: { readonly drawn: Drawn; readonly shift: PartShift }[] = [];
    // IN THE TABLE'S ORDER, all parts of one layer before the next layer:
    // the order objects are made in decides ties in three's sort.
    try {
      for (const row of MESH_LAYERS) {
        const before = this.drawn.get(row.layer);
        const after = new Map<unknown, Drawn>();
        next.set(row.layer, after);
        const wanted = drawsLayer(layers, row.layer)
          ? wantedOf(row, city, options)
          : [];
        for (const want of wanted) {
          let drawn = before?.get(want.owner);
          if (drawn === undefined || !sameInputs(drawn.inputs, want.inputs)) {
            drawn = this.add(row, want, options, added);
            fresh.push(drawn);
          }
          after.set(want.owner, drawn);
          moves.push({ drawn, shift: want.shift });
        }
      }
    } catch (error) {
      // THE OLD CITY STAYS, WHOLE: an object nobody keeps track of would
      // stand on screen for ever.
      for (const one of fresh) this.remove(one);
      throw error;
    }
    for (const { drawn, shift } of moves) place(drawn, shift);
    for (const [layer, before] of this.drawn) {
      const after = next.get(layer);
      for (const [owner, drawn] of before) {
        if (after?.get(owner) !== drawn) this.remove(drawn);
      }
    }
    this.drawn = next;
    const held = city.parts.filter((part) => part.held);
    return {
      added,
      stats: meshLayerStats(
        [
          ...held.map(({ part }) => meshOf(part)),
          { ...NO_MESH, regions: city.slabs?.of.regions ?? [] },
        ],
        layers,
      ),
    };
  }

  /** Removes and disposes everything. */
  clear(): void {
    for (const layer of this.drawn.values()) {
      for (const drawn of layer.values()) this.remove(drawn);
    }
    this.drawn.clear();
  }

  private add(
    row: MeshLayerDescriptor,
    want: Wanted,
    { layers, context }: CityDrawOptions,
    added: THREE.Object3D[],
  ): Drawn {
    const { objects } = drawMeshLayers(
      want.mesh(),
      layers,
      context,
      want.looks,
      [row],
    );
    for (const object of objects) this.root.add(object);
    added.push(...objects);
    return {
      inputs: want.inputs,
      objects: objects.map((object) => ({
        object,
        base: object.position.clone(),
      })),
    };
  }

  private remove(drawn: Drawn): void {
    for (const { object } of drawn.objects) {
      this.root.remove(object);
      disposeObject(object);
    }
  }
}

/** The owners a layer's row draws for, and what each one's objects hang on. */
function wantedOf(
  row: MeshLayerDescriptor,
  city: PlacedCity,
  { layers, context, looksOf }: CityDrawOptions,
): Wanted[] {
  if (row.scope === "pass") {
    if (city.slabs === undefined) return [];
    const { of, shift } = city.slabs;
    // DRAWN ANEW EVERY TIME: a slab's colour comes from a scale that changes
    // with the view, and there are a handful of them.
    const mesh = () => ({ ...NO_MESH, regions: of.regions });
    return [{ owner: "pass", inputs: [{}], shift, mesh, looks: undefined }];
  }
  if (row.scope === "part") {
    return city.parts.map(({ part, shift }) => ({
      owner: part,
      inputs: [],
      shift,
      mesh: () => meshOf(part),
      looks: looksOf(part),
    }));
  }
  // ONE JOINED SET OVER ALL PARTS. The trees alone split in two while a
  // scheme change is under way: the parts of the time-of-day build carry one
  // colour per look and the others one colour, and the library packs a set's
  // looks only when every tree has them.
  const groups =
    row.layer === "trees"
      ? [
          city.parts.filter(({ part }) => looksOf(part) !== undefined),
          city.parts.filter(({ part }) => looksOf(part) === undefined),
        ]
      : [city.parts];
  return groups.flatMap((parts, index) =>
    parts.length === 0
      ? []
      : [
          {
            owner: index,
            inputs: [
              ...parts.flatMap(({ part, shift }) => [
                part,
                shift.x,
                shift.y,
                shift.up,
              ]),
              context.treeForm,
              drawsLayer(layers, "buildings"),
              drawsLayer(layers, "plates"),
            ],
            shift: NO_SHIFT,
            mesh: () => joinedMesh(parts),
            looks: undefined,
          },
        ],
  );
}

function sameInputs(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((one, i) => Object.is(one, b[i]));
}

/** The part as the layer table takes it. */
function meshOf(part: CityPart): TransferableMesh {
  return { ...part, regions: [] };
}

/** The placements of every part in one mesh, each moved by its part's shift. */
function joinedMesh(parts: readonly PlacedPart[]): TransferableMesh {
  return {
    ...NO_MESH,
    trees: parts.flatMap(({ part, shift }) => moved(part.trees, shift)),
    furniture: parts.flatMap(({ part, shift }) => moved(part.furniture, shift)),
    poi: parts.flatMap(({ part, shift }) => movedMarkers(part.poi, shift)),
  };
}

function isStill(shift: PartShift): boolean {
  return shift.x === 0 && shift.y === 0 && shift.up === 0;
}

/** The placements in the current frame; the same objects when nothing moved. */
function moved<T extends TreePlacement | FurniturePlacement | PoiMarker>(
  items: readonly T[],
  shift: PartShift,
): readonly T[] {
  if (isStill(shift)) return items;
  return items.map((item) => ({
    ...item,
    position: { x: item.position.x + shift.x, y: item.position.y + shift.y },
    groundHeightM: item.groundHeightM + shift.up,
  }));
}

/** A marker moves with the buildings and areas it can stand on. */
function movedMarkers(
  markers: readonly PoiMarker[],
  shift: PartShift,
): readonly PoiMarker[] {
  if (isStill(shift)) return markers;
  return moved(markers, shift).map((marker) =>
    marker.hosts === undefined
      ? marker
      : {
          ...marker,
          hosts: marker.hosts.map((host) => ({
            ...host,
            x: host.x + shift.x,
            y: host.y + shift.y,
            topM: host.topM + shift.up,
          })),
        },
  );
}

/** Puts objects at their own place plus the shift; ENU north is scene -z. */
function place(drawn: Drawn, shift: PartShift): void {
  for (const { object, base } of drawn.objects) {
    object.position.set(base.x + shift.x, base.y + shift.up, base.z - shift.y);
  }
}

/**
 * Frees what an object owns on the GPU.
 *
 * BORROWED RESOURCES STAY: trees, furniture and markers share geometry and
 * materials across every draw (`sharedResources`), and three.js does not
 * throw for a disposed geometry, it silently draws nothing. A region slab
 * borrows its material alone (`sharedMaterial`). The AR shell is borrowed
 * too: a building wearing it keeps its own material in
 * `desktopMaterial`, and that one is disposed.
 */
function disposeObject(object: THREE.Object3D): void {
  if (object instanceof THREE.InstancedMesh) object.dispose();
  if (!(object instanceof THREE.Mesh)) return;
  if (object.userData["sharedResources"] === true) return;
  const mesh = object as THREE.Mesh<
    THREE.BufferGeometry,
    THREE.Material | THREE.Material[]
  >;
  mesh.geometry.dispose();
  if (mesh.userData["sharedMaterial"] === true) return;
  const own =
    (mesh.userData["desktopMaterial"] as THREE.Material | undefined) ??
    mesh.material;
  for (const material of Array.isArray(own) ? own : [own]) material.dispose();
}
