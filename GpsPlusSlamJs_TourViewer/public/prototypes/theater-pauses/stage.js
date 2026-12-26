// The drawn stage: three figures on a plain floor, seen from the front.
import * as THREE from "three";

import { createFigure } from "../theater-flow-shared/cast.js";
import { CHARACTERS, talkFrame } from "../theater-flow-shared/fake-takes.js";
import { KING_LAYOUT } from "../theater-rig-shared/king-sheet.js";

/** The squirrel is small; on a phone it has to be seen all the same. */
const LARGER = { squirrel: 2.1 };
const LENS_DEG = 28;
/** What is always in the picture, metres. */
const VIEW = Object.freeze({ wide: 3.05, tall: 2.35, middle: 0.98 });

function buildSet(scene) {
  scene.background = new THREE.Color("#2c3246");
  scene.add(new THREE.HemisphereLight("#ffffff", "#5a6078", 2.6));
  const plain = (geometry, colour, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: colour }));
    mesh.position.set(x, y, z);
    scene.add(mesh);
  };
  plain(new THREE.PlaneGeometry(14, 6).rotateX(-Math.PI / 2), "#454e69", 0, 0, 1.4);
  plain(new THREE.CylinderGeometry(1.75, 1.75, 0.02, 72), "#59637f", 0, -0.005, 0.15);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) plain(new THREE.CylinderGeometry(0.14, 0.17, 4, 14), i % 2 ? "#3b4460" : "#414b69", s * (1.75 + 0.24 * i), 2, -1.3 + 0.05 * (i % 2));
  }
}

/** Puts the stage into `box`.
 *  @param {string[]} whos @param {string[]} colours one for each, for its spot */
export function mountStage(box, whos, colours) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.domElement.setAttribute("aria-hidden", "true");
  box.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  buildSet(scene);
  const camera = new THREE.PerspectiveCamera(LENS_DEG, 1, 0.1, 40);
  const cast = whos.map((who, i) => {
    const figure = createFigure(who);
    const larger = LARGER[who] ?? 1;
    figure.object3d.scale.setScalar(larger);
    const spot = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.235, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: colours[i], transparent: true, opacity: 0.9 }),
    );
    spot.position.y = 0.012;
    scene.add(figure.object3d, spot);
    const { sizeM } = CHARACTERS[who];
    return { ...figure, spot, tallM: sizeM * larger, headY: sizeM * (1 - KING_LAYOUT.headCentre), larger };
  });
  const head = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const turn = new THREE.Euler(0, 0, 0, "YXZ");
  const point = new THREE.Vector3();

  function resize() {
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    renderer.setSize(w, h);
    const away = Math.max(VIEW.wide / (w / h), VIEW.tall) / (2 * Math.tan((LENS_DEG / 2) * (Math.PI / 180)));
    camera.aspect = w / h;
    camera.position.set(0, VIEW.middle + 0.16 * away, away + 0.5);
    camera.lookAt(0, VIEW.middle, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }
  new ResizeObserver(resize).observe(box);
  resize();

  return {
    /** Draws figure `i` as `at` (`movement.js`), with its voice's `level`. */
    show(i, at, level, dt) {
      const one = cast[i];
      one.object3d.visible = one.spot.visible = at !== null;
      if (!at) return;
      head.position.set(0, one.headY + at.rise / one.larger, 0);
      head.quaternion.setFromEuler(turn.set(at.pitch + 0.1 * level, 0, at.roll));
      const place = { x: at.x, y: 0, z: at.z, yaw: Math.PI + at.yaw };
      one.object3d.position.set(at.x, 0, at.z);
      one.update({ head, place, frame: talkFrame(level) }, dt, camera.position);
      one.spot.position.set(at.x, 0.012, at.z);
      one.spot.scale.setScalar(one.larger > 1 ? 0.8 : 1.15);
    },
    /** Where the top of figure `i` is in the box, px. */
    topOf(i, at) {
      point.set(at.x, cast[i].tallM + at.rise, at.z).project(camera);
      return { x: ((point.x + 1) / 2) * box.clientWidth, y: ((1 - point.y) / 2) * box.clientHeight };
    },
    draw: () => renderer.render(scene, camera),
  };
}
