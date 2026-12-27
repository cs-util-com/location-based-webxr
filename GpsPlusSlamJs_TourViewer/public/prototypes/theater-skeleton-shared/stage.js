// Shows one figure large, or up to six at once, acting the demo path.
import * as THREE from "three";

import { createFigure } from "./figure.js";
import { demoAt } from "./move.js";

export const MOST = 6;
const FOV = 24;
/** Room around a figure, in heights of it. */
const ROOM = { high: 1.22, wide: 0.95, among: 0.85 };
/** The camera goes so far with a figure that walks, and stands so high. */
const FOLLOW = 0.8;
const EYES = 0.62;
/** So often the milliseconds are told. */
const TELL_S = 0.5;

/**
 * @param {HTMLCanvasElement} canvas its size on the page is the stage's size
 * @param {(ms: number) => void} [tell] the mean time one frame takes here:
 *   bending every figure and handing it to the graphics card
 * @returns {{ show(list: { look: object, skeleton: object, mesh?: object }[]):
 *   void, change(n: number, skeleton: object): void, seek(second: number):
 *   void, moves: object | undefined }} `change` keeps what the figure is doing
 */
export function createStage(canvas, tell) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
  const floor = new THREE.GridHelper(24, 48, "#6b7391", "#4a5170");
  scene.add(floor);
  let shown = [];
  let time = 0;
  let last = null;
  let spent = { ms: 0, frames: 0, since: 0 };
  const stage = { moves: undefined, show, change, seek: (second) => (time = second) };

  function put({ look, skeleton, mesh }) {
    const figure = createFigure(look, skeleton, mesh);
    const place = new THREE.Group();
    // All of them equally high: a squirrel next to a king.
    place.scale.setScalar(1 / look.sizeM);
    place.add(figure.object);
    scene.add(place);
    return { look, mesh, figure, place };
  }
  function drop({ figure, place }) {
    scene.remove(place);
    figure.dispose();
  }
  function show(list) {
    shown.forEach(drop);
    shown = list.slice(0, MOST).map(put);
    time = 0;
  }
  function change(n, skeleton) {
    const old = shown[n];
    shown[n] = put({ ...old, skeleton });
    drop(old);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    const [w, h] = [canvas.clientWidth, canvas.clientHeight];
    if (!w || !h || shown.length === 0) return;
    const began = performance.now();
    const ratio = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    time += dt;
    const alone = shown.length === 1;
    const columns = alone ? 1 : Math.max(1, Math.min(shown.length, Math.round(Math.sqrt(1.3 * shown.length * camera.aspect))));
    const rows = Math.ceil(shown.length / columns);
    const heads = shown.map(({ look }, n) => demoAt(time + n * 1.7 * (alone ? 0 : 1), look));
    const x = alone ? (heads[0].head.position[0] / shown[0].look.sizeM) * FOLLOW : 0;
    const high = Math.max(rows * ROOM.high, (columns * (alone ? ROOM.wide : ROOM.among)) / camera.aspect);
    const away = high / 2 / Math.tan((FOV * Math.PI) / 360);
    camera.position.set(x, alone ? EYES : (rows * ROOM.high) / 2, away);
    camera.lookAt(x, alone ? 0.5 : (rows * ROOM.high) / 2 - 0.1, 0);
    floor.visible = alone;
    const viewer = new THREE.Vector3();
    shown.forEach(({ look, figure, place }, n) => {
      const { head, loudness } = heads[n];
      // Many of them walk on the spot.
      const spot = alone ? 0 : head.position[0] / look.sizeM;
      place.position.set(alone ? 0 : ((n % columns) - (columns - 1) / 2) * ROOM.among - spot, alone ? 0 : (rows - 1 - Math.floor(n / columns)) * ROOM.high, 0);
      viewer.copy(camera.position).sub(place.position).multiplyScalar(look.sizeM);
      if (!alone) viewer.x = head.position[0];
      figure.update(head, dt, { viewer, loudness, moves: stage.moves });
    });
    renderer.render(scene, camera);
    spent.ms += performance.now() - began;
    spent.frames++;
    spent.since += dt;
    if (spent.since > TELL_S) {
      tell?.(spent.ms / spent.frames);
      spent = { ms: 0, frames: 0, since: 0 };
    }
  }
  requestAnimationFrame(frame);
  return stage;
}
