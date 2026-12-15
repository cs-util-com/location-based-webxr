import { describe, expect, it } from "vitest";
import * as THREE from "three";

import { AR_CAMERA_FAR_M, AR_CAMERA_NEAR_M } from "./ar-scene-environment.js";
import { BuildingView } from "./building-view.js";

/**
 * WHY THESE TESTS MATTER. Street lamps and bollards are not drawn in AR
 * (owner decision), and a rebuild during AR brings brand-new furniture
 * objects, born visible. `setArShellMaterial` is the hold: AR entry calls it
 * with the shell material, and `render` re-applies it after every rebuild
 * while a session runs (pinned as source text in
 * `building-view-content.test.ts`, because `BuildingView` builds a
 * `WebGLRenderer` and cannot be constructed here). These run the REAL method
 * on a minimal view, so they see what it does to the objects, not only that
 * the call is written.
 */
interface HoldView {
  group: THREE.Group;
  arShellMaterial: THREE.Material | undefined;
  requestFrame: () => void;
}

const hold = (view: HoldView, material: THREE.Material | undefined): void => {
  BuildingView.prototype.setArShellMaterial.call(view, material);
};

function furniture(): THREE.InstancedMesh {
  const lamps = new THREE.InstancedMesh(
    new THREE.BoxGeometry(),
    new THREE.MeshBasicMaterial(),
    2,
  );
  lamps.userData["cityLayer"] = "furniture";
  return lamps;
}

function tree(): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  mesh.userData["cityLayer"] = "trees";
  return mesh;
}

describe("BuildingView.setArShellMaterial - the street furniture in AR", () => {
  it("hides the furniture of a rebuild during AR, and shows it after AR", () => {
    const view: HoldView = {
      group: new THREE.Group(),
      arShellMaterial: undefined,
      requestFrame: () => undefined,
    };
    view.group.add(furniture(), tree());
    const shell = new THREE.MeshBasicMaterial();

    hold(view, shell);
    expect(view.group.children.map((o) => o.visible)).toEqual([false, true]);

    // The rebuild: the old objects go, new ones arrive visible, and the hold
    // is re-applied with the material the session holds.
    view.group.clear();
    const rebuilt = furniture();
    view.group.add(rebuilt, tree());
    expect(rebuilt.visible).toBe(true);
    hold(view, view.arShellMaterial);
    expect(rebuilt.visible).toBe(false);
    expect(view.group.children[1]?.visible).toBe(true);

    hold(view, undefined);
    expect(rebuilt.visible).toBe(true);
  });
});

/** The trees' ENU-east positions along the ground, metres. */
function trees(...easts: number[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(6, 10, 6),
    new THREE.MeshBasicMaterial(),
    easts.length,
  );
  easts.forEach((x, i) =>
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 5, 0)),
  );
  mesh.userData["cityLayer"] = "trees";
  return mesh;
}

/** A merged chunk (buildings, roads) 100 m wide, centred `x` m east. */
function chunk(x: number): THREE.Mesh {
  const geometry = new THREE.BoxGeometry(100, 20, 100).translate(x, 10, 0);
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
}

/**
 * A view whose city stands in the AR scene, as a session attaches it: the
 * content root turned into the GPS-world axes (north x, east z) and moved.
 */
function arView(): HoldView & { walkTo: (eastM: number) => void } {
  const root = new THREE.Group();
  root.matrixAutoUpdate = false;
  root.matrix.set(0, 0, -1, 40, 0, 1, 0, -90, 1, 0, 0, 25, 0, 0, 0, 1);
  const view = {
    group: new THREE.Group(),
    arShellMaterial: undefined,
    requestFrame: () => undefined,
    walkTo(eastM: number) {
      BuildingView.prototype.followArUser.call(
        view,
        new THREE.Vector3(40, 1.6, 25 + eastM),
      );
    },
  };
  root.add(view.group);
  return view;
}

/**
 * What three submits for a user `eastM` east who looks along east: the
 * visible meshes its own frustum test keeps, as the east of each instance or
 * merged chunk.
 */
function submitted(view: HoldView, eastM: number): number[] {
  const camera = new THREE.PerspectiveCamera(
    65,
    0.46,
    AR_CAMERA_NEAR_M,
    AR_CAMERA_FAR_M,
  );
  camera.position.set(40, -90 + 1.6, 25 + eastM);
  camera.lookAt(40, -90 + 1.6, 25 + eastM + 1);
  camera.updateMatrixWorld();
  view.group.parent?.updateMatrixWorld(true);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse),
  );
  const easts: number[] = [];
  for (const object of view.group.children) {
    if (!(object instanceof THREE.Mesh) || !object.visible) continue;
    const mesh = object as THREE.Mesh<THREE.BufferGeometry>;
    if (mesh.frustumCulled && !frustum.intersectsObject(mesh)) continue;
    if (mesh instanceof THREE.InstancedMesh) {
      for (let i = 0; i < mesh.count; i++) {
        easts.push(mesh.instanceMatrix.array[i * 16 + 12] ?? NaN);
      }
    } else {
      mesh.geometry.computeBoundingBox();
      easts.push(mesh.geometry.boundingBox!.getCenter(new THREE.Vector3()).x);
    }
  }
  return easts;
}

/**
 * WHY THESE TESTS MATTER. The city a session is handed is the whole held
 * one, the cell the user stands in and its six neighbours, several
 * kilometres across, while the AR camera ends at 1000 m in full fog. What
 * lies wholly beyond that costs a phone vertices and shows nothing, and the
 * instanced trees and markers are never dropped by three on their own: one
 * draw spans the city.
 */
describe("BuildingView.followArUser - AR submits what is within sight", () => {
  const shell = new THREE.MeshBasicMaterial();

  it("submits nothing that lies wholly beyond the far plane", () => {
    const view = arView();
    view.group.add(trees(30, 950, 1300, 4000), chunk(500), chunk(2500));
    hold(view, shell);
    view.walkTo(0);
    expect(submitted(view, 0)).toEqual([30, 950, 500]);
  });

  // The cell border is nothing to the user: a neighbour's tree is drawn from
  // the moment it comes within sight, long before the border is reached.
  it("brings the neighbour cell in as the user walks towards it", () => {
    const view = arView();
    view.group.add(trees(30, 1900, 4000));
    hold(view, shell);
    view.walkTo(0);
    expect(submitted(view, 0)).toEqual([30]);
    for (let east = 0; east <= 1000; east += 1) view.walkTo(east);
    // 900 m ahead, where the fog still hides most of it; the tree 970 m
    // behind is in the same draw.
    expect(submitted(view, 1000)).toEqual([30, 1900]);
  });

  // A refresh during AR brings new objects, born with every instance.
  it("limits what a rebuild brings, on the next frame", () => {
    const view = arView();
    view.group.add(trees(30, 1300));
    hold(view, shell);
    view.walkTo(0);
    view.group.clear();
    view.group.add(trees(40, 1400));
    hold(view, view.arShellMaterial);
    view.walkTo(0);
    expect(submitted(view, 0)).toEqual([40]);
  });

  // A cell can come or go during a session without a rebuild of the view: the
  // limit works on the objects that are there when it runs, not on a list
  // taken when AR began, and so does the restoring.
  it("limits and restores objects added during the session without a rebuild", () => {
    const view = arView();
    const first = trees(30, 1300);
    const gone = trees(60, 1600);
    view.group.add(first, gone);
    hold(view, shell);
    view.walkTo(0);

    const added = trees(40, 1400, 1500);
    const built = added.instanceMatrix;
    view.group.add(added);
    view.group.remove(gone);
    view.walkTo(0);
    expect(submitted(view, 0)).toEqual([30, 40]);

    hold(view, undefined);
    expect([first.count, added.count]).toEqual([2, 3]);
    expect(added.instanceMatrix).toBe(built);
  });

  it("gives the whole city back on leaving AR, and limits nothing outside it", () => {
    const view = arView();
    const mesh = trees(4000, 30, 1300);
    const built = mesh.instanceMatrix;
    view.group.add(mesh);
    view.walkTo(0);
    expect(mesh.count).toBe(3);

    hold(view, shell);
    view.walkTo(0);
    expect(mesh.count).toBe(1);

    hold(view, undefined);
    expect(mesh.count).toBe(3);
    expect(mesh.instanceMatrix).toBe(built);
    // A frame that still arrives after the end changes nothing.
    view.walkTo(0);
    expect(mesh.count).toBe(3);
  });

  // The furniture packs its own 80 m cut, and is hidden: two owners of one
  // `count` would leave it wrong after AR.
  it("leaves the street furniture's own packing alone", () => {
    const view = arView();
    const lamps = furniture();
    lamps.count = 0;
    view.group.add(lamps);
    const matrices = lamps.instanceMatrix;
    hold(view, shell);
    view.walkTo(0);
    expect(lamps.instanceMatrix).toBe(matrices);
    expect(lamps.count).toBe(0);
  });
});
