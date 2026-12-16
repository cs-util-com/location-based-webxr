/**
 * The ground's mesh, written straight from the height grid.
 *
 * One vertex stands on every post, so the drawn surface and the one `heightAt`
 * reads are the same. The grid can have two spacings (a fine middle and a
 * coarse ring), which three's `PlaneGeometry` cannot lay out, and its
 * `computeVertexNormals` walks every triangle. Here the normals come from the
 * neighbouring heights of the grid.
 *
 * @see ground-geometry.ts.md
 */

import * as THREE from "three";
import {
  gridOffsets,
  TERRAIN_EXTENT_M,
  TERRAIN_SPACING_M,
  type Heightfield,
} from "osm-h3";

/** What the mesh is written from: the posts of a square grid, south to north. */
interface GroundGrid {
  readonly side: number;
  readonly extentM: number;
  /** Distance of each grid line from the middle, ascending. */
  readonly lines: Float64Array;
  readonly heights: ArrayLike<number>;
  /** The height that is drawn at 0. */
  readonly datum: number;
}

/**
 * The ground for `field`, or flat ground over the near reach without one.
 *
 * `previous` is the geometry drawn so far. It is written into and returned
 * while the number of posts stays, and disposed when it changes.
 */
export function groundGeometryFor(
  field: Heightfield | undefined,
  previous?: THREE.BufferGeometry,
): THREE.BufferGeometry {
  const grid = gridOf(field);
  let geometry = previous;
  if (geometry?.getAttribute("position").count !== grid.side ** 2) {
    geometry?.dispose();
    geometry = emptyGeometry(grid.side);
  }
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  writePositions(grid, position.array as Float32Array);
  writeNormals(grid, normal.array as Float32Array);
  position.needsUpdate = true;
  normal.needsUpdate = true;
  geometry.boundingSphere = sphereOf(grid);
  return geometry;
}

function gridOf(field: Heightfield | undefined): GroundGrid {
  if (field?.hasData === true && field.side > 1) {
    const { side, extentM, heights, datum } = field;
    return { side, extentM, heights, datum, lines: gridOffsets(field) };
  }
  const extentM = TERRAIN_EXTENT_M;
  const side = Math.round((extentM * 2) / TERRAIN_SPACING_M) + 1;
  return {
    side,
    extentM,
    lines: gridOffsets({ side, extentM }),
    heights: new Float32Array(side * side),
    datum: 0,
  };
}

/** Buffers for `side` posts per axis, with the index three's plane has. */
function emptyGeometry(side: number): THREE.BufferGeometry {
  const last = side - 1;
  const index = new Uint32Array(last * last * 6);
  let at = 0;
  for (let row = 0; row < last; row += 1) {
    for (let col = 0; col < last; col += 1) {
      const northWest = row * side + col;
      const southWest = northWest + side;
      index[at] = northWest;
      index[at + 1] = southWest;
      index[at + 2] = northWest + 1;
      index[at + 3] = southWest;
      index[at + 4] = southWest + 1;
      index[at + 5] = northWest + 1;
      at += 6;
    }
  }
  const floats = side * side * 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(floats), 3),
  );
  geometry.setAttribute(
    "normal",
    new THREE.BufferAttribute(new Float32Array(floats), 3),
  );
  return geometry;
}

/** East, north and height of every post, row by row from the north. */
function writePositions(grid: GroundGrid, out: Float32Array): void {
  const { side, lines, heights, datum } = grid;
  let at = 0;
  for (let row = side - 1; row >= 0; row -= 1) {
    const north = lines[row]!;
    for (let col = 0; col < side; col += 1) {
      out[at] = lines[col]!;
      out[at + 1] = north;
      out[at + 2] = heights[row * side + col]! - datum;
      at += 3;
    }
  }
}

/** The distance from each grid line to its neighbours, 0 past the edge. */
function gapsOf(lines: Float64Array): {
  readonly before: Float64Array;
  readonly after: Float64Array;
} {
  return {
    before: lines.map((line, i) => line - (lines[i - 1] ?? line)),
    after: lines.map((line, i) => (lines[i + 1] ?? line) - line),
  };
}

/**
 * The normal at every post: the sum over the triangles that meet there, each
 * weighted by its area, as `computeVertexNormals` does it.
 *
 * Every square is split from its south-west to its north-east corner, so six
 * triangles meet at a post. Written out, their sum needs only the post's own
 * height and six around it. At the edge the missing neighbour is the post
 * itself at distance 0, which drops exactly the triangles that are not there.
 */
function writeNormals(grid: GroundGrid, out: Float32Array): void {
  const { side, lines, heights } = grid;
  const { before, after } = gapsOf(lines);
  let at = 0;
  for (let row = side - 1; row >= 0; row -= 1) {
    const toSouth = before[row]!;
    const toNorth = after[row]!;
    const down = side * Math.sign(toSouth);
    const up = side * Math.sign(toNorth);
    for (let col = 0; col < side; col += 1) {
      const i = row * side + col;
      const toWest = before[col]!;
      const toEast = after[col]!;
      const left = Math.sign(toWest);
      const right = Math.sign(toEast);

      const here = heights[i]!;
      const east = heights[i + right]!;
      const west = heights[i - left]!;
      const north = heights[i + up]!;
      const south = heights[i - down]!;
      const northEast = heights[i + up + right]!;
      const southWest = heights[i - down - left]!;

      const x =
        (here - east + (west - here)) * (toNorth + toSouth) +
        (north - northEast) * toNorth +
        (southWest - south) * toSouth;
      const y =
        (here - north + (south - here)) * (toEast + toWest) +
        (east - northEast) * toEast +
        (southWest - west) * toWest;
      const z =
        2 * (toEast * toNorth + toWest * toSouth) +
        toWest * toNorth +
        toEast * toSouth;

      const length = Math.sqrt(x * x + y * y + z * z);
      out[at] = x / length;
      out[at + 1] = y / length;
      out[at + 2] = z / length;
      at += 3;
    }
  }
}

/** A sphere round the whole ground, from its reach and its height range. */
function sphereOf({ extentM, heights, datum }: GroundGrid): THREE.Sphere {
  let low = Infinity;
  let high = -Infinity;
  for (let i = 0; i < heights.length; i += 1) {
    const height = heights[i]!;
    if (height < low) low = height;
    if (height > high) high = height;
  }
  return new THREE.Sphere(
    new THREE.Vector3(0, 0, (low + high) / 2 - datum),
    Math.hypot(extentM, extentM, (high - low) / 2),
  );
}
