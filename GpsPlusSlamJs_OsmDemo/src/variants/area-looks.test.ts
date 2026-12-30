import { gridDisk, latLngToCell } from "h3-js";
import { enuFrameAt } from "osm-h3";
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { areaLookObject } from "./area-looks.js";
import { buildAreaTiles } from "./area-tiles.js";
import { areaShape } from "./area-walls.js";
import { variantsAtBoot } from "./choice.js";

const ORIGIN = { lat: 48.2, lng: 16.37 };
const AREA = {
  cells: gridDisk(latLngToCell(ORIGIN.lat, ORIGIN.lng, 13), 1),
  outline: [],
};
const GROUND = { frame: enuFrameAt(ORIGIN) };

function objectIn(look: number, keepMoving?: () => void) {
  const tiles = buildAreaTiles(AREA, GROUND, areaShape(look));
  return areaLookObject(
    look,
    { id: "park", tiles, sheet: buildAreaTiles(AREA, GROUND).mesh },
    0xff8800,
    keepMoving === undefined ? {} : { keepMoving },
  );
}

/** Every number a link can name. */
const NUMBERS = Array.from({ length: 99 }, (_, i) => i + 1).filter(
  (look) => variantsAtBoot(`?areas=${look}`).areas === look,
);

/** Draws nothing, but does what three.js does before it draws the object. */
function beforeDraw(object: THREE.Mesh, cameraAwayM: number): void {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, cameraAwayM, 0);
  camera.updateMatrixWorld();
  object.updateMatrixWorld();
  object.geometry.computeBoundingSphere();
  object.onBeforeRender(
    undefined as never,
    undefined as never,
    camera,
    object.geometry,
    object.material as THREE.Material,
    undefined as never,
  );
}

describe("the looks of the areas", () => {
  // WHY THIS TEST MATTERS: a link that names a look without a row in the table
  // would stop the whole city from being drawn, and one without the region's
  // id could not be clicked.
  it("has one clickable object for every number a link can name", () => {
    expect(NUMBERS.length).toBeGreaterThan(10);
    for (const look of NUMBERS) {
      expect(objectIn(look).userData["regionId"]).toBe("park");
    }
  });

  // WHY THIS TEST MATTERS: a click finds an area by a ray against its tiles. One
  // that passes through picks the ground, and the area cannot be opened.
  it("is hit by a click everywhere, between two plates too", () => {
    for (const look of NUMBERS) {
      const object = objectIn(look);
      object.updateMatrixWorld();
      const down = new THREE.Vector3(0, -1, 0);
      // A walk of 5 m across the middle, longer than a tile is wide to its edge.
      for (let x = -2.5; x <= 2.5; x += 0.25) {
        const from = new THREE.Vector3(x, 50, 0);
        const hits = new THREE.Raycaster(from, down).intersectObject(object);
        expect(hits[0]?.object).toBe(object);
      }
    }
  });

  // WHY THIS TEST MATTERS: a look that moves costs battery. It may ask for a
  // frame only while the area is near, and a look at rest never.
  it("asks for more frames only for a look that moves, and only near", () => {
    const asking = NUMBERS.filter((look) => {
      const keepMoving = vi.fn();
      const object = objectIn(look, keepMoving);
      beforeDraw(object, 2000);
      expect(keepMoving).not.toHaveBeenCalled();
      beforeDraw(object, 50);
      return keepMoving.mock.calls.length > 0;
    });
    expect(asking).toEqual([8, 15]);
  });

  // WHY THIS TEST MATTERS: the triangles go up with every tile of a park, and
  // the plates are the one look that needs more of them.
  it("keeps the plates under three times the flat tiles", () => {
    const count = (look: number) => objectIn(look).geometry.index!.count;
    expect(count(17)).toBeLessThan(3 * count(2));
  });
});
