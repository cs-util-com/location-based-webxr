/**
 * The view's natural ground: made when it is first drawn, then kept in line
 * with the scene's origin and with the heights of the ground.
 *
 * @see natural-ground-view.ts.md
 */
import * as THREE from "three";
import { gridOffsets, type Heightfield, type LatLng } from "osm-h3";
import {
  createNaturalGround,
  groundHollows,
  type NaturalGround,
} from "osm-h3/three";

export interface NaturalGroundView {
  /** The ground to draw with. The first call makes it. */
  drawn(): NaturalGround;
  /** The scene's origin, at the start and after each re-anchor. */
  setOrigin(origin: LatLng): void;
  /** The heights, and the mesh `groundGeometryFor` wrote them into. */
  setGround(field: Heightfield | undefined, mesh: THREE.BufferGeometry): void;
  dispose(): void;
}

/**
 * One byte a vertex: how deep it lies under its surroundings. The mesh has its
 * rows from the north, the field from the south.
 */
export function writeHollows(
  field: Heightfield | undefined,
  mesh: THREE.BufferGeometry,
): void {
  if (field?.hasData !== true || field.side < 2) {
    mesh.deleteAttribute("groundHollow");
    return;
  }
  const { side, heights } = field;
  const hollows = groundHollows({ side, lines: gridOffsets(field), heights });
  const rows = new Int8Array(hollows.length);
  for (let row = 0; row < side; row++) {
    const from = (side - 1 - row) * side;
    rows.set(hollows.subarray(from, from + side), row * side);
  }
  mesh.setAttribute("groundHollow", new THREE.BufferAttribute(rows, 1, true));
}

/** `sun` holds the direction to the sun in the scene, as the frames set it. */
export function naturalGroundOf(sun: {
  readonly value: THREE.Vector3;
}): NaturalGroundView {
  let ground: NaturalGround | undefined;
  let origin: LatLng | undefined;
  let last: Parameters<NaturalGroundView["setGround"]> | undefined;
  const place = (): void => {
    if (origin !== undefined) ground?.setOrigin(origin);
  };
  const lay = (): void => {
    if (ground === undefined || last === undefined) return;
    ground.setDatum(last[0]?.datum ?? 0);
    writeHollows(...last);
  };
  return {
    drawn() {
      if (ground === undefined) {
        ground = createNaturalGround(sun);
        place();
        lay();
      }
      return ground;
    },
    setOrigin(next) {
      origin = next;
      place();
    },
    setGround(...next) {
      last = next;
      lay();
    },
    dispose() {
      ground?.dispose();
      ground = undefined;
    },
  };
}
