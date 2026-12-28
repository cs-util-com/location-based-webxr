// The puppet itself: flat on the table with a shadow under every part, or
// standing on the stage and acting the demo. One canvas and one figure for both.
import * as THREE from "three";

import { createFigure } from "../theater-skeleton-shared/figure.js";
import { DEMO_AT, demoAt, headPose } from "../theater-skeleton-shared/move.js";

/** A part casts its shadow so far on what lies below it, parts of the height;
 *  one that is held lies higher. */
const SHADOW = { rest: 0.006, held: 0.018, dark: 0.4 };
/** Between two layers of the figure, as `figure.js` has it, and a bit of it. */
const LAYER = 0.0015 * 0.4;
const STAGE = { fov: 24, high: 1.4, wide: 0.78, eyes: 0.62, aim: 0.47, follow: 0.8, back: 0.35, rise: 0.7 };
/** The demo begins right before the walk. */
const FIRST = DEMO_AT.walk - 4;
const LIES = -1.45;

export function createView(canvas, onFrame) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new THREE.Scene();
  const above = new THREE.OrthographicCamera();
  const seat = new THREE.PerspectiveCamera(STAGE.fov, 1, 0.01, 100);
  above.position.z = 10;
  let shown = null;
  let stands = null;
  let box = { x: 0, y: 0, scale: 1 };

  function shadowOf(picture, offset, sizeM) {
    const mesh = new THREE.Mesh(picture.geometry, picture.material.map(({ map }) => new THREE.MeshBasicMaterial({ map, color: "#2a1505", alphaTest: 0.1, transparent: true, opacity: SHADOW.dark, depthWrite: false, side: THREE.DoubleSide })));
    mesh.position.set(offset * sizeM, -offset * sizeM, -LAYER * sizeM);
    mesh.frustumCulled = false;
    picture.add(mesh);
    return mesh;
  }
  function drop({ figure, place, shadows }) {
    scene.remove(place);
    for (const { material } of shadows) material.forEach((m) => m.dispose());
    figure.dispose();
  }

  const view = {
    /** Puts a figure there. `mesh` as in `createFigure`. */
    show(look, skeleton, feet, mesh) {
      const figure = createFigure(look, skeleton, mesh);
      const place = new THREE.Group();
      place.add(figure.object);
      const picture = figure.object.children[0];
      const shadows = [SHADOW.rest, SHADOW.held].map((offset) => shadowOf(picture, offset, look.sizeM));
      scene.add(place);
      if (shown) drop(shown);
      shown = { figure, place, shadows, look, feet };
    },
    /** Where the picture lies: its top middle and its height, page pixels. */
    lay: (place) => (box = place),
    /** Turns single parts, and lifts the one that is `held`. */
    pose: {},
    held: null,
    stand: (on) => (stands = on ? { time: FIRST, risen: 0 } : null),
  };

  function onTable({ figure, place, shadows, look, feet }, W, H) {
    const perPx = look.sizeM / box.scale;
    [above.left, above.right] = [-box.x * perPx, (W - box.x) * perPx];
    [above.top, above.bottom] = [look.sizeM + box.y * perPx, look.sizeM + (box.y - H) * perPx];
    above.updateProjectionMatrix();
    // The figure stands between its feet; the picture stays where it is.
    place.position.set(feet * look.sizeM, 0, 0);
    place.rotation.x = 0;
    figure.layers.forEach((name, n) => (shadows[1].material[n].visible = name === view.held));
    figure.update(headPose([0, look.headM, 0], Math.PI), 0, { viewer: { x: 0, z: 10 }, pose: view.pose });
    return above;
  }
  function onStage({ figure, place, look }, W, H, dt) {
    if (stands.risen === 1) stands.time += dt;
    stands.risen = Math.min(1, stands.risen + dt / STAGE.rise);
    const { sizeM } = look;
    const { head, loudness } = demoAt(stands.time, look);
    const x = head.position[0] * STAGE.follow;
    seat.aspect = W / H;
    seat.updateProjectionMatrix();
    const away = (Math.max(STAGE.high, STAGE.wide / seat.aspect) * sizeM) / 2 / Math.tan((STAGE.fov * Math.PI) / 360);
    seat.position.set(x, STAGE.eyes * sizeM, away);
    seat.lookAt(x, STAGE.aim * sizeM, 0);
    seat.updateMatrixWorld();
    place.position.set(0, 0, 0);
    place.rotation.x = LIES * (1 - stands.risen) ** 3;
    figure.update(head, dt, { viewer: seat.position, loudness });
    const back = new THREE.Vector3(x, 0, -STAGE.back * sizeM).project(seat);
    const right = new THREE.Vector3(x + sizeM, 0, 0).project(seat);
    document.body.style.setProperty("--back", `${((1 - back.y) / 2) * 100}%`);
    document.body.style.setProperty("--shift", `${((-x / sizeM) * right.x * W) / 2}px`);
    return seat;
  }

  let last = null;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
    last = now;
    onFrame(dt, now);
    const [W, H] = [canvas.clientWidth, canvas.clientHeight];
    if (!shown || !W || !H) return;
    const ratio = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.floor(W * ratio) || canvas.height !== Math.floor(H * ratio)) {
      renderer.setPixelRatio(ratio);
      renderer.setSize(W, H, false);
    }
    for (const shadow of shown.shadows) shadow.visible = !stands;
    renderer.render(scene, stands ? onStage(shown, W, H, dt) : onTable(shown, W, H));
  }
  requestAnimationFrame(frame);
  return view;
}
