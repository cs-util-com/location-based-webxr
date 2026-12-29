// Builds the simulated room of `room-points.js` for three.js.
import * as THREE from 'three';

import { BLOCKS, BOX, MARKS, PIPE, ROOM } from './room-points.js';

export function buildRoom() {
  const room = new THREE.Group();
  const { width, depth, height } = ROOM;
  const paint = (color) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
  const add = (geometry, material, position) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    room.add(mesh);
    return mesh;
  };
  /** A block with dark edges, so that its corners are easy to aim at. */
  const block = ([low, high], color) => {
    const size = high.map((v, i) => v - low[i]);
    const middle = high.map((v, i) => (v + low[i]) / 2);
    return edged(add(new THREE.BoxGeometry(...size), paint(color), middle));
  };
  const edged = (mesh) => {
    mesh.add(
      new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry),
        new THREE.LineBasicMaterial({ color: 0x26313d })
      )
    );
    return mesh;
  };

  // The walls are seen from inside only. They are cut into small parts because
  // the software renderer of headless browsers gets large ones wrong.
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth, 12, 5, 10),
    [0xd9d3c4, 0xd9d3c4, 0xf2f0ea, 0x9c7d5c, 0xe4dfd2, 0xe4dfd2].map(
      (color) =>
        new THREE.MeshStandardMaterial({
          color,
          roughness: 0.95,
          side: THREE.BackSide,
        })
    )
  );
  shell.position.y = height / 2;
  room.add(shell);
  // Boards on the floor show how far a step goes.
  const boards = new THREE.GridHelper(10, 20, 0x7a5f43, 0x8a6c4d);
  boards.position.y = 0.002;
  boards.scale.set(width / 10, 1, depth / 10);
  room.add(boards);

  const [low, high] = BLOCKS.basin;
  block(BLOCKS.basin, 0xf8fafc);
  add(new THREE.BoxGeometry(0.46, 0.004, 0.28), paint(0x9fb4c4), [
    0,
    high[1] + 0.001,
    high[2] - 0.2,
  ]);
  add(new THREE.CylinderGeometry(0.07, 0.09, low[1], 20), paint(0xe5e9ee), [
    0,
    low[1] / 2,
    low[2] + 0.18,
  ]);
  add(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 12), paint(0x8e9aa6), [
    0,
    high[1] + 0.08,
    low[2] + 0.06,
  ]);

  block(BLOCKS.door, 0x7d9bb0);
  add(new THREE.SphereGeometry(0.03, 16, 12), paint(0xd8b45a), [
    BLOCKS.door[1][0] + 0.03,
    1,
    BLOCKS.door[0][2] + 0.1,
  ]);

  const [tableLow, tableHigh] = BLOCKS.table;
  block(BLOCKS.table, 0xb98a5a);
  for (const x of [tableLow[0] + 0.06, tableHigh[0] - 0.06]) {
    for (const z of [tableLow[2] + 0.06, tableHigh[2] - 0.06]) {
      add(new THREE.BoxGeometry(0.05, tableLow[1], 0.05), paint(0x8d673f), [
        x,
        tableLow[1] / 2,
        z,
      ]);
    }
  }

  const box = edged(
    add(new THREE.BoxGeometry(...BOX.size), paint(0xd7a55f), BOX.at)
  );
  box.rotation.y = THREE.MathUtils.degToRad(BOX.turnDeg);

  const copper = new THREE.MeshStandardMaterial({
    color: 0xc26f3f,
    roughness: 0.4,
    metalness: 0.3,
  });
  const places = PIPE.map((p) => new THREE.Vector3(...p));
  places.forEach((place, i) => {
    add(new THREE.SphereGeometry(0.036, 20, 14), copper, PIPE[i]);
    const next = places[i + 1];
    if (!next) return;
    const along = next.clone().sub(place);
    const part = add(
      new THREE.CylinderGeometry(0.025, 0.025, along.length(), 16),
      copper,
      place.clone().lerp(next, 0.5).toArray()
    );
    part.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      along.normalize()
    );
  });

  for (const mark of MARKS) room.add(crossMark(mark));

  room.add(new THREE.HemisphereLight(0xffffff, 0xb8a58c, 2));
  const lamp = new THREE.DirectionalLight(0xffffff, 1.4);
  lamp.position.set(1.5, 4, 3);
  room.add(lamp);
  return room;
}

function crossMark([x, y, z]) {
  const arm = 0.06;
  const front = z + 0.002;
  const places = [
    [x - arm, y, front],
    [x + arm, y, front],
    [x, y - arm, front],
    [x, y + arm, front],
  ].map((p) => new THREE.Vector3(...p));
  return new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(places),
    new THREE.LineBasicMaterial({ color: 0xb91c1c })
  );
}
