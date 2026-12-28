// The stage: the figure stands exactly on its picture while a place is asked
// for, and acts when an answer brings a part to life. The camera looks straight
// ahead, so a place of the picture is found on the page by one scale alone.
import * as THREE from "three";

import { createFigure } from "../theater-skeleton-shared/figure.js";
import { demoAt, headPose, MOVES } from "../theater-skeleton-shared/move.js";

const FOV = 24;
const SOFT_S = 0.16;
const SPEED = 0.42;
/** The camera goes this far with a figure that crosses the stage. */
const FOLLOW = 0.9;
/** The demo from its walk on: across, back, a talk, a turn round, a look round. */
const DEMO_FROM = 9.7;
const ARMS = { ...MOVES, leg: 0, knee: 0, foot: 0, hop: 0.012 };
const still = () => ({});
/** Turns from the viewer, and how fast it walks, at a second of the act. */
const ACTS = {
  still,
  nod: (t) => ({ pitch: -0.42 * Math.sin(Math.PI * Math.min(1, t / 1.6) * 2) ** 2, roll: 0 }),
  look: (t) => ({ yaw: Math.sin(Math.PI * Math.min(1, t / 1.8) * 2) }),
  arms: () => ({ walks: 1, moves: ARMS }),
  walk: () => ({ walks: 1 }),
};

/** Boards of a stage, painted. */
function floorOf() {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [256, 256];
  const pen = canvas.getContext("2d");
  for (let n = 0; n < 4; n++) {
    pen.fillStyle = ["#6b4a35", "#74513a", "#664631", "#704d37"][n];
    pen.fillRect(n * 64, 0, 62, 256);
    pen.fillStyle = "#4a3224";
    pen.fillRect(n * 64 + 62, 0, 2, 256);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(20, 1);
  map.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 5.2), new THREE.MeshBasicMaterial({ map }));
  floor.rotation.x = -Math.PI / 2;
  // From behind the figure to below the lower rim of the page.
  floor.position.z = 1.3;
  return floor;
}

/** `frame`: called after every picture, with the seconds since the last act began. */
export function createView(canvas, frame) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
  const floor = floorOf();
  const place = new THREE.Group();
  scene.add(floor, place);
  const eye = { x: 0, y: 0.5, high: 1.2 };
  const isCalm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let [look, figure, built, box, act] = [null, null, null, { x: 0, y: 0.5, w: 1, h: 1.2 }, "still"];
  let [time, walked, gone, last, isNew] = [0, 0, 0, null, true];

  const viewer = new THREE.Vector3();
  function tick(now) {
    requestAnimationFrame(tick);
    const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h || !figure) return;
    const ratio = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    time += dt;
    let head;
    let loudness = 0;
    let moves;
    if (act === "demo") {
      ({ head, loudness } = demoAt(time + DEMO_FROM, look));
      gone = head.position[0] / look.sizeM;
    } else {
      const pose = ACTS[act](time);
      moves = pose.moves;
      walked += (pose.walks ?? 0) * SPEED * dt;
      gone = 0;
      head = headPose([walked * look.sizeM, look.headM, 0], Math.PI + (pose.yaw ?? 0), pose.pitch ?? 0, pose.roll ?? 0);
    }
    viewer.set(head.position[0], 0, 10 * look.sizeM);
    figure.update(head, dt, { viewer, loudness, moves });
    place.position.x = built.middle + gone - head.position[0] / look.sizeM;
    floor.position.x = act === "demo" ? 0 : -(walked % 0.5);

    const k = isNew || isCalm ? 1 : 1 - Math.exp(-dt / SOFT_S);
    isNew = false;
    eye.x += (box.x + gone * FOLLOW - eye.x) * k;
    eye.y += (1 - box.y - eye.y) * k;
    eye.high += (Math.max(box.h, box.w / camera.aspect) - eye.high) * k;
    camera.position.set(eye.x, eye.y, eye.high / 2 / Math.tan((FOV * Math.PI) / 360));
    renderer.render(scene, camera);
    frame(time);
  }
  requestAnimationFrame(tick);

  return {
    /** Shows it, and builds it only where the skeleton moves it differently. */
    show(newLook, { points, limbs }) {
      const key = JSON.stringify([points, limbs]);
      if (newLook === look && key === built?.key) return;
      const next = createFigure(newLook, { points, limbs });
      if (figure) {
        place.remove(figure.object);
        figure.dispose();
      }
      isNew ||= newLook !== look;
      [look, figure, built] = [newLook, next, { key, middle: (points.footR[0] + points.footL[0]) / 2 }];
      place.scale.setScalar(1 / look.sizeM);
      place.add(figure.object);
    },
    /** What it does from now on, from its first moment. */
    act(name) {
      if (act === "demo" || name === "demo") figure?.jump();
      [act, time] = [name, 0];
    },
    aim: (next) => (box = next),
    /** Pixels on the page for one height of the figure. */
    scale: () => canvas.clientHeight / eye.high,
    toPage([x, y]) {
      const k = canvas.clientHeight / eye.high;
      return [canvas.clientWidth / 2 + (x + gone - eye.x) * k, canvas.clientHeight / 2 + (y - 1 + eye.y) * k];
    },
    toPlace([x, y]) {
      const k = canvas.clientHeight / eye.high;
      return [(x - canvas.clientWidth / 2) / k + eye.x - gone, (y - canvas.clientHeight / 2) / k + 1 - eye.y];
    },
  };
}
