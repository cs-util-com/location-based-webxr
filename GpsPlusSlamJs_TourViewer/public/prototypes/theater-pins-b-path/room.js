// The drawn room and the camera that a finger turns around it.
import * as THREE from "three";

import { FLOOR, landing, TOPS } from "./surfaces.js";

const FOV = 40;
const WALL_M = 2.3;
/** What the camera turns around, and how much of the stage must fit. */
const CENTRE = new THREE.Vector3(-0.04, 0.38, -0.15);
const HALF_WIDTH_M = 1.16;
const HALF_HEIGHT_M = 1.2;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function buildScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#25222b");
  scene.add(new THREE.HemisphereLight("#fff1dc", "#6a4b3c", 1.9));
  const lamp = new THREE.DirectionalLight("#ffdca6", 2.6);
  lamp.position.set(-2.2, 4, 2.6);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  Object.assign(lamp.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 });
  lamp.shadow.radius = 5;
  scene.add(lamp);
  const box = (w, h, d, colour, x, y, z, parent = scene) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: colour }));
    mesh.position.set(x, y + h / 2, z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const boards = 14;
  const wide = (2 * FLOOR.x) / boards;
  for (let i = 0; i < boards; i++) {
    const colour = ["#6f4a35", "#67442f", "#734e39"][i % 3];
    box(wide - 0.008, 0.05, 2 * FLOOR.z, colour, -FLOOR.x + wide * (i + 0.5), -0.05, 0).castShadow = false;
  }
  // Walls that are only there when seen from inside.
  const wall = (w, x, z, turn, colour) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, WALL_M), new THREE.MeshLambertMaterial({ color: colour }));
    mesh.position.set(x, WALL_M / 2 - 0.02, z);
    mesh.rotation.y = turn;
    scene.add(mesh);
    const rail = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.09), new THREE.MeshLambertMaterial({ color: "#3b2830" }));
    rail.position.set(0, 0.045 - WALL_M / 2, 0.004);
    mesh.add(rail);
    return mesh;
  };
  const back = wall(2 * FLOOR.x, 0, -FLOOR.z, 0, "#704a4d");
  wall(2 * FLOOR.x, 0, FLOOR.z, Math.PI, "#704a4d");
  wall(2 * FLOOR.z, -FLOOR.x, 0, Math.PI / 2, "#634148");
  wall(2 * FLOOR.z, FLOOR.x, 0, -Math.PI / 2, "#634148");
  const picture = (w, h, z, colour) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ color: colour }));
    mesh.position.set(0.25, 0.35, z);
    back.add(mesh);
  };
  picture(0.92, 0.66, 0.01, "#c79a4b");
  picture(0.8, 0.54, 0.014, "#7fa39a");

  // The furniture. Its tops are the numbers a figure lands on.
  const [table, chair, sofa] = TOPS;
  const legs = (top, colour, inset, thick) => {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        box(thick, top.y - 0.04, thick, colour, top.x + sx * (top.w / 2 - inset), 0, top.z + sz * (top.d / 2 - inset));
      }
    }
  };
  box(table.w, 0.045, table.d, "#c08a54", table.x, table.y - 0.045, table.z);
  legs(table, "#8d5f38", 0.06, 0.055);
  box(chair.w, 0.045, chair.d, "#4f8471", chair.x, chair.y - 0.045, chair.z);
  legs(chair, "#335c4e", 0.035, 0.045);
  for (const s of [-1, 1]) box(0.045, 0.5, 0.045, "#335c4e", chair.x + chair.w / 2 - 0.01, chair.y, chair.z + s * 0.19);
  for (const y of [0.18, 0.36]) box(0.03, 0.1, 0.36, "#4f8471", chair.x + chair.w / 2 - 0.01, chair.y + y, chair.z);
  const red = "#96303f";
  box(sofa.w, sofa.y - 0.08, sofa.d, "#7c2433", sofa.x, 0.06, sofa.z);
  for (const s of [-1, 1]) {
    box(sofa.w / 2 - 0.012, 0.09, sofa.d + 0.02, "#a93a49", sofa.x + (s * sofa.w) / 4, sofa.y - 0.09, sofa.z);
    box(0.14, 0.5, sofa.d + 0.14, red, sofa.x + s * (sofa.w / 2 + 0.07), 0.02, sofa.z - 0.05);
  }
  box(sofa.w + 0.28, 0.74, 0.16, red, sofa.x, 0.02, sofa.z - sofa.d / 2 - 0.08);
  return scene;
}

/** @param {HTMLCanvasElement} canvas fills the screen */
export function createRoom(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = buildScene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 30);
  const view = { round: 0.12, up: 0.66, zoom: 1 };
  const ray = new THREE.Raycaster();
  const point = new THREE.Vector3();
  let drawn = "";

  const room = {
    scene,
    camera,
    /** Turns the camera by a finger's step, px. */
    orbit(dx, dy) {
      view.round -= dx * 0.007;
      view.up = clamp(view.up + dy * 0.005, 0.12, 1.35);
    },
    zoom(factor) {
      view.zoom = clamp(view.zoom / factor, 0.35, 1.5);
    },
    /** Where a point of the room is on the screen, px. */
    toScreen({ x, y, z }) {
      point.set(x, y, z).project(camera);
      return { x: ((point.x + 1) / 2) * innerWidth, y: ((1 - point.y) / 2) * innerHeight };
    },
    /** Where a figure whose feet are at (x, y) px stands, or null. */
    landingAt(x, y) {
      ray.setFromCamera({ x: (x / innerWidth) * 2 - 1, y: 1 - (y / innerHeight) * 2 }, camera);
      return landing(ray.ray.origin, ray.ray.direction);
    },
    place() {
      const size = `${innerWidth}x${innerHeight}`;
      if (size !== drawn) {
        drawn = size;
        renderer.setSize(innerWidth, innerHeight, false);
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();
      }
      const tan = Math.tan((FOV * Math.PI) / 360);
      const far = Math.max(HALF_WIDTH_M / (tan * camera.aspect), HALF_HEIGHT_M / tan) * view.zoom;
      camera.position.set(
        CENTRE.x + far * Math.sin(view.round) * Math.cos(view.up),
        CENTRE.y + far * Math.sin(view.up),
        CENTRE.z + far * Math.cos(view.round) * Math.cos(view.up),
      );
      camera.lookAt(CENTRE);
      camera.updateMatrixWorld();
    },
    draw: () => renderer.render(scene, camera),
  };
  return room;
}
