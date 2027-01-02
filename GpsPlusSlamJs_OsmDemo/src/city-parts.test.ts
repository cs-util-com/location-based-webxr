/**
 * The drawn parts of the city, through the real layer table and the
 * library's real builders.
 */

import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { enuFrameAt } from "osm-h3";
import { createLookMix, repackFurniture } from "osm-h3/three";

import { cityPart, FIXTURE_ORIGIN } from "./city-part-fixture.js";
import { CityParts } from "./city-parts.js";
import { groundLift } from "./layer-order.js";
import {
  applyCityUpdate,
  EMPTY_CITY,
  placedCity,
  type HeldCity,
} from "./held-city.js";
import { DRAWN_BY_MESH, type MeshLayers } from "./mesh-layers.js";
import type { CityPart, CityPlacement } from "./worker/protocol.js";

const OPTIONS = {
  layers: undefined,
  context: { colourForScore: () => 0xffffff },
  looksOf: () => undefined,
};
const ALL_ON = Object.fromEntries(
  [...DRAWN_BY_MESH].map((layer) => [layer, true]),
) as MeshLayers;
const HERE: CityPlacement = { frameOrigin: FIXTURE_ORIGIN };

function chunk(heightM: number): CityPart["buildings"] {
  return [
    {
      key: "0,0",
      colors: new Float32Array(9).fill(0.5),
      mesh: {
        positions: new Float32Array([
          0,
          heightM,
          0,
          1,
          heightM,
          0,
          0,
          heightM,
          1,
        ]),
        normals: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]),
        indices: new Uint32Array([0, 1, 2]),
        triangleCount: 1,
        forcedEars: 0,
      },
    },
  ];
}

/** A part with one of everything, on ground `groundM` above the reference. */
function fullPart(
  cell: string,
  groundM = 0,
  over: Partial<CityPart> = {},
): CityPart {
  const position = { x: 10, y: 20 };
  const id = cell.charCodeAt(0);
  return cityPart({
    cell,
    buildings: chunk(groundM),
    plates: chunk(groundM),
    roads: chunk(groundM),
    plateCount: 1,
    roadCount: 1,
    volumes: 1,
    trees: [
      {
        feature: `node/${id}`,
        position,
        groundHeightM: groundM,
        heightM: 8,
        crownDiameterM: 4,
        rotationY: 0,
        variant: "unknown",
        colour: 0x737c66,
      },
    ],
    furniture: [
      {
        key: `node/${id}1`,
        kind: "lamp",
        model: "lamp",
        position,
        groundHeightM: groundM,
        yawRad: 0,
        heightM: 5,
        guessed: [],
      },
    ],
    poi: [
      {
        feature: `node/${id}2`,
        position,
        groundHeightM: groundM,
        kind: "amenity=cafe",
        label: "at its node",
        rotationY: 0,
        scale: 1,
      },
      {
        feature: `node/${id}3`,
        position,
        groundHeightM: groundM,
        kind: "amenity=cafe",
        label: "on a roof",
        rotationY: 0,
        scale: 1,
        hosts: [
          {
            layer: "buildings",
            feature: `way/${id}`,
            x: 11,
            y: 21,
            topM: groundM + 9,
            spanM: 20,
          },
        ],
      },
    ],
    ...over,
  } as Partial<CityPart>);
}

function cityOf(...parts: CityPart[]): HeldCity {
  const cells = parts.map((part) => part.cell);
  return parts.reduce(
    (city, part) => applyCityUpdate(city, { part, cells, owed: 0 }),
    EMPTY_CITY,
  );
}

/** Where the street furniture is packed for: it draws what is near the eye. */
const EYE = { x: 10, y: 20 };

/** The heights of the instances, one list per joined set under `root`. */
function instanceHeights(root: THREE.Object3D): number[][] {
  const matrix = new THREE.Matrix4();
  const at = new THREE.Vector3();
  return root.children
    .filter(
      (object): object is THREE.InstancedMesh =>
        object instanceof THREE.InstancedMesh,
    )
    .map((set) => {
      if (set.userData["cityLayer"] === "furniture") repackFurniture(set, EYE);
      return Array.from({ length: set.count }, (_, i) => {
        set.getMatrixAt(i, matrix);
        return at.setFromMatrixPosition(matrix).y + set.position.y;
      });
    });
}

function disposals(root: THREE.Object3D): Map<THREE.Object3D, () => number> {
  return new Map(
    root.children.map((object) => {
      const { geometry, material } = object as THREE.Mesh;
      const heard = vi.fn();
      geometry.addEventListener("dispose", heard);
      (material as THREE.Material).addEventListener("dispose", heard);
      return [object, () => heard.mock.calls.length];
    }),
  );
}
const isPart = (object: THREE.Object3D) =>
  !(object instanceof THREE.InstancedMesh);

describe("CityParts", () => {
  function drawn(...parts: CityPart[]) {
    const root = new THREE.Group();
    const city = new CityParts(root);
    const draw = (now: CityPlacement, ...next: CityPart[]) =>
      city.draw(placedCity(cityOf(...next), now), OPTIONS);
    draw(HERE, ...parts);
    return { root, city, draw };
  }

  // WHY: this is what makes an arriving cell cost its own build alone. A
  // neighbour drawn again is a page stall and an upload of the whole city.
  it("adds a part without touching the objects of the others", () => {
    const a = fullPart("a");
    const { root, draw } = drawn(a);
    const standing = root.children.filter(isPart);
    const gone = disposals(root);
    expect(standing).toHaveLength(3);
    const { added } = draw(HERE, a, fullPart("b"));
    expect(added.filter(isPart)).toHaveLength(3);
    expect(root.children.filter(isPart)).toHaveLength(6);
    for (const object of standing) {
      expect(object.parent).toBe(root);
      expect(gone.get(object)?.()).toBe(0);
    }
  });

  // WHY: a replaced part left in the GPU grows the memory with every move,
  // and one disposal too many blanks a neighbour without an error.
  it("removes and disposes exactly the objects of the replaced part", () => {
    const a = fullPart("a");
    const b = fullPart("b");
    const { root, draw } = drawn(a, b);
    const objects = root.children.filter(isPart);
    const gone = disposals(root);
    draw(HERE, a, fullPart("b", 0, { buildKey: "2" }));
    const removed = objects.filter((object) => object.parent !== root);
    expect(removed).toHaveLength(3);
    for (const object of objects) {
      // Geometry and material, each once.
      expect(gone.get(object)?.()).toBe(removed.includes(object) ? 2 : 0);
    }
  });

  // WHY: the houses of a new cell come seconds before its streets. Drawn again
  // with them, the page would upload the largest part of the cell twice.
  it("keeps the houses on screen when the rest of their cell comes", () => {
    const whole = fullPart("a");
    const houses = { ...whole, plates: [], roads: [], buildKey: "houses" };
    const { root, draw } = drawn(houses);
    const standing = root.children.filter(isPart);
    expect(standing).toHaveLength(1);
    const gone = disposals(root);
    const { added } = draw(HERE, whole);
    expect(added.filter(isPart)).toHaveLength(2);
    expect(root.children.filter(isPart)).toHaveLength(3);
    expect(standing[0]?.parent).toBe(root);
    expect(gone.get(standing[0]!)?.()).toBe(0);
  });

  // WHY: trees, lamps and markers share geometry and materials across every
  // draw, and three.js draws a disposed one as nothing, without an error.
  it("never disposes the shared resources of the joined sets", () => {
    const { root, city, draw } = drawn(fullPart("a"));
    const shared = root.children.filter((object) => !isPart(object));
    const gone = disposals(root);
    draw(HERE, fullPart("b"));
    city.clear();
    expect(root.children).toHaveLength(0);
    expect(shared.length).toBeGreaterThan(0);
    for (const object of shared) expect(gone.get(object)?.()).toBe(0);
  });

  // WHY: one set per cell would be a draw call per model AND cell; seven
  // cells would cost seven times the trees' and markers' calls of one.
  it("draws trees, lamps and markers as one set over all parts", () => {
    const joined = (root: THREE.Object3D) =>
      root.children.filter((o) => o instanceof THREE.InstancedMesh);
    const one = joined(drawn(fullPart("a")).root);
    const two = joined(drawn(fullPart("a"), fullPart("b")).root);
    expect(two).toHaveLength(one.length);
    expect(two.map((o) => o.count)).toEqual(one.map((o) => 2 * o.count));
  });

  // WHY: a bench at a cell's edge is drawn by the cell that came first, and the
  // one that sees the fountain in front of it has the last word. A word on a
  // marker nobody draws must not add one, or the counters and the taps differ.
  it("draws a marker as the last part says that knows it better", () => {
    const first = fullPart("a");
    const [cafe] = first.poi;
    const better = (x: number) => ({ ...cafe!, position: { x, y: 20 } });
    const { root } = drawn(
      { ...first, poi: [cafe!] },
      cityPart({
        cell: "b",
        settledPoi: [better(30), { ...better(50), feature: "node/999" }],
      }),
      cityPart({ cell: "c", settledPoi: [better(40)] }),
    );
    const matrix = new THREE.Matrix4();
    const places = root.children
      .filter((o) => o.userData["cityLayer"] === "poi")
      .flatMap((o) => {
        const set = o as THREE.InstancedMesh;
        return Array.from({ length: set.count }, (_, i) => {
          set.getMatrixAt(i, matrix);
          return new THREE.Vector3().setFromMatrixPosition(matrix).x;
        });
      });
    expect(new Set(places)).toEqual(new Set([40]));
  });

  // WHY: a cell that left or failed is still drawn, last of all, until its gap
  // is filled. What it says about others' markers is of an older build, on
  // the ground of that time, and must not win over the current cells.
  it("does not let a part that is no longer held settle a marker", () => {
    const [cafe] = fullPart("a").poi;
    const better = (groundHeightM: number) => [{ ...cafe!, groundHeightM }];
    const parts = [
      cityPart({ cell: "a", poi: [cafe!] }),
      cityPart({ cell: "b", settledPoi: better(30) }),
      cityPart({ cell: "c", settledPoi: better(40) }),
    ];
    const root = new THREE.Group();
    const city = new CityParts(root);
    const heightsWith = (cells: string[]) => {
      const held: HeldCity = { ...EMPTY_CITY, parts, cells };
      city.draw(placedCity(held, HERE), OPTIONS);
      const matrix = new THREE.Matrix4();
      return root.children
        .filter((o) => o.userData["cityLayer"] === "poi")
        .map((o) => {
          (o as THREE.InstancedMesh).getMatrixAt(0, matrix);
          return Math.round(
            new THREE.Vector3().setFromMatrixPosition(matrix).y,
          );
        });
    };
    const all = heightsWith(["a", "b", "c"]);
    // THE SAME PARTS, only no longer held: that alone has to redraw them.
    const left = heightsWith(["a", "b"]);
    expect(all.length).toBeGreaterThan(0);
    expect(left).toEqual(all.map((y) => y - 10));
  });

  // WHY: the AR sight limit and the picking walk the root's children, one
  // level deep; a group per part would hide every building from both.
  it("puts every object directly under the root", () => {
    const { root } = drawn(fullPart("a"), fullPart("b"));
    for (const object of root.children) expect(object.children).toEqual([]);
  });

  // WHY: each part is built on the grid of its time. When the reference
  // moves before every part is built again, the same ground must still be at
  // one height, or a step runs along the cells' border: buildings, trees,
  // lamps, markers at their node and on a roof alike, and areas and roads
  // must keep the lift that stops them flickering against the ground.
  it("draws parts built on two references at the same absolute heights", () => {
    // Absolute ground 57: 7 above the old reference, 2 above the new one.
    const old = fullPart("a", 7, { referenceHeightM: 50 });
    const fresh = fullPart("b", 2, { referenceHeightM: 55 });
    const now = { ...HERE, referenceHeightM: 55 };
    const { root, draw } = drawn();
    draw(now, old, fresh);

    const lifts = root.children.filter(isPart).map((object) => {
      const points = (object as THREE.Mesh).geometry.getAttribute("position");
      return points.getY(0) + object.position.y;
    });
    for (const layer of ["buildings", "plates", "roads"] as const) {
      const lift = layer === "buildings" ? 0 : groundLift(layer);
      const at = lifts.filter((h) => Math.abs(h - 2 - lift) < 1e-9);
      expect(at, layer).toHaveLength(2);
    }
    for (const set of instanceHeights(root)) {
      expect(set).toHaveLength(2);
      expect(set[0]).toBeCloseTo(set[1] as number, 6);
    }
    expect(instanceHeights(root).length).toBeGreaterThanOrEqual(4);
  });

  // WHY: a long walk moves the frame itself; the city around the user must
  // stay in place while the cells are built again one by one.
  it("draws parts built in two frames at the same place", () => {
    const next = { lat: FIXTURE_ORIGIN.lat + 0.05, lng: FIXTURE_ORIGIN.lng };
    const { root, draw } = drawn();
    draw({ frameOrigin: next }, fullPart("a"));
    const origin = enuFrameAt(FIXTURE_ORIGIN).toEnu(next);
    for (const object of root.children.filter(isPart)) {
      expect(object.position.x).toBeCloseTo(0, 9);
      expect(object.position.z).toBeCloseTo(origin.y, 9);
    }
    const matrix = new THREE.Matrix4();
    const tree = root.children.find(
      (o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh,
    );
    tree?.getMatrixAt(0, matrix);
    const at = new THREE.Vector3().setFromMatrixPosition(matrix);
    expect(at.x).toBeCloseTo(10, 3);
    expect(at.z).toBeCloseTo(origin.y - 20, 3);
  });

  // WHY: a part that only moved keeps its buffers; drawing it again on every
  // terrain reply would stall the page for a move of seven numbers.
  it("moves a standing part without drawing it again", () => {
    const a = fullPart("a", 7, { referenceHeightM: 50 });
    const { root, draw } = drawn();
    draw({ ...HERE, referenceHeightM: 50 }, a);
    const standing = root.children.filter(isPart);
    const before = standing.map((object) => object.position.y);
    const { added } = draw({ ...HERE, referenceHeightM: 55 }, a);
    expect(added.filter(isPart)).toEqual([]);
    expect(standing.map((object) => object.position.y)).toEqual(
      before.map((y) => y - 5),
    );
    // Back again: measured from where it was built, not from the last move.
    draw({ ...HERE, referenceHeightM: 50 }, a);
    expect(standing.map((object) => object.position.y)).toEqual(before);
  });

  // WHY: a left cell is drawn until it is replaced, but the status line
  // speaks of the city the user is in.
  it("counts the held parts alone", () => {
    const root = new THREE.Group();
    const left = applyCityUpdate(cityOf(fullPart("a"), fullPart("b")), {
      cells: ["b"],
      owed: 1,
    });
    const { stats } = new CityParts(root).draw(placedCity(left, HERE), OPTIONS);
    expect(stats).toMatchObject({
      volumes: 1,
      trees: 1,
      furniture: 1,
      poi: 2,
      roads: 1,
      plates: 1,
      triangles: 1,
    });
    expect(root.children.filter(isPart)).toHaveLength(6);
  });

  // WHY: an object the parts lose track of stands on screen as a ghost of the
  // old city, through every later draw and even after `clear()`. And a new
  // object that stayed without being handed back would miss the city's look.
  it.each(["buildings", "roads"] as const)(
    "leaves the drawn city as it was when drawing a part's %s throws",
    (layer) => {
      const a = fullPart("a");
      const b = fullPart("b");
      const { root, city, draw } = drawn(a, b);
      const standing = [...root.children];
      const gone = disposals(root);
      const broken = [{ ...chunk(0)[0]!, mesh: undefined }];
      const bad = fullPart("a", 0, {
        buildKey: "2",
        [layer]: broken as unknown as CityPart["buildings"],
      });
      expect(() => draw(HERE, bad, b)).toThrow();
      expect(root.children).toEqual(standing);
      for (const object of standing) expect(gone.get(object)?.()).toBe(0);

      draw(HERE, fullPart("a", 0, { buildKey: "3" }), b);
      expect(root.children).toHaveLength(standing.length);
      city.clear();
      expect(root.children).toEqual([]);
    },
  );

  // WHY: a building in the AR shell borrows its material; disposing that one
  // would take the shell from every other building, and leaving the
  // building's own would leak it.
  it("disposes a building's own material, not the shell it wears", () => {
    const a = fullPart("a");
    const { root, city } = drawn(a);
    const building = root.children.filter(isPart)[0] as THREE.Mesh;
    const own = building.material as THREE.Material;
    const shell = new THREE.MeshBasicMaterial();
    building.userData["desktopMaterial"] = own;
    building.material = shell;
    const ownGone = vi.fn();
    const shellGone = vi.fn();
    own.addEventListener("dispose", ownGone);
    shell.addEventListener("dispose", shellGone);
    city.clear();
    expect(ownGone).toHaveBeenCalledTimes(1);
    expect(shellGone).not.toHaveBeenCalled();
  });

  it("removes a layer that is switched off and draws it when it is back", () => {
    const placed = placedCity(cityOf(fullPart("a")), HERE);
    const root = new THREE.Group();
    const parts = new CityParts(root);
    const all = parts.draw(placed, OPTIONS).added.length;
    const layers = { ...ALL_ON, roads: false };
    expect(parts.draw(placed, { ...OPTIONS, layers }).added).toEqual(
      // Markers and slabs aside, nothing else depends on the switch.
      [],
    );
    expect(root.children).toHaveLength(all - 1);
    const back = parts.draw(placed, { ...OPTIONS, layers: ALL_ON }).added;
    expect(back).toHaveLength(1);
    expect(root.children).toHaveLength(all);
  });

  // WHY: right after a scheme change some parts carry a colour per look and
  // the others one colour. The library drops the looks of a whole set when
  // one tree has none, and the trees would stand in one look all day.
  it("splits the trees by whether their part carries the looks", () => {
    const blended = fullPart("a", 0, { colourScheme: "blend" });
    blended.trees.forEach((tree) =>
      Object.assign(tree, { lookColours: [1, 2, 3, 4] }),
    );
    const mix = createLookMix();
    const root = new THREE.Group();
    new CityParts(root).draw(placedCity(cityOf(blended, fullPart("b")), HERE), {
      ...OPTIONS,
      looksOf: (part) => (part.colourScheme === "blend" ? mix : undefined),
    });
    const trees = root.children.filter(
      (o): o is THREE.InstancedMesh =>
        o instanceof THREE.InstancedMesh && o.count === 1,
    );
    expect(trees).toHaveLength(2);
  });
});
