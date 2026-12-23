// The plainest rig that meets the contract: the whole king as one rigid card.
// It only stands in for a real rig in the stage's own demo page, and shows
// the squashed card that the variants have to do better than.
import * as THREE from "three";

import { dieCut } from "./king-sheet.js";
import { createPoseMapper } from "./pose-mapper.js";

export function createRig({ sheet, size }) {
  const cell = sheet.cells[0];
  const { front, back, pad } = dieCut(sheet.canvas, cell);
  const perPx = size / cell.h;
  const geometry = new THREE.PlaneGeometry(front.width * perPx, front.height * perPx);
  geometry.translate(0, (front.height / 2 - pad) * perPx, 0);
  const textures = [];
  const face = (picture, yaw) => {
    const map = new THREE.CanvasTexture(picture);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    textures.push(map);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, alphaTest: 0.5 }));
    mesh.rotation.y = yaw;
    return mesh;
  };
  const object3d = new THREE.Group();
  object3d.rotation.order = "YXZ";
  // A plane faces +Z, the figure looks along -Z.
  object3d.add(face(front, Math.PI), face(back, 0));
  const mapper = createPoseMapper({ size, headY: size * (1 - sheet.layout.headCentre) });
  return {
    object3d,
    update(headPose, dt, params) {
      const m = mapper.update(headPose, dt, params);
      object3d.rotation.set(m.bodyPitch, m.bodyYaw, m.bodyRoll);
      object3d.position.y = m.lift;
      object3d.scale.y = 1 + m.bob / size;
    },
    dispose() {
      geometry.dispose();
      for (const t of textures) t.dispose();
      for (const mesh of object3d.children) mesh.material.dispose();
    },
  };
}
