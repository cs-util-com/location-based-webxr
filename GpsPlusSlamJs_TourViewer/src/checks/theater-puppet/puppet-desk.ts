/**
 * The puppet page without AR: the made room on the page, and a pointer that
 * leads the hand.
 *
 * Sidecar: `puppet-desk.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import * as THREE from "three";
import { DEFAULT_SETTINGS } from "../../theater/lead-settings";
import type { Point } from "../../theater/room-mesh";

const CAMERA = {
  at: [0.15, 1.35, 1.95],
  to: [0, 0.2, -0.35],
  fovDeg: 58,
} as const;
/** Where the hand begins, and how high it goes. */
const START: Point = [0, 0.2, 0.7];
const HEIGHT = { least: -0.4, most: 1.4 } as const;
/** How far it goes across, metres. */
const FAR_M = 1.45;
/** Metres for each step of the wheel in pixels, and for a second finger. */
const PER_WHEEL_PX = 0.0008;
const PER_FINGER_PX = 0.003;

const clamp = THREE.MathUtils.clamp;

export interface PuppetDesk {
  readonly canvas: HTMLCanvasElement;
  /** Who looks. */
  readonly viewer: THREE.Vector3;
  /** The phone whose hand is where the pointer led it. */
  readonly phone: () => Pose;
  /** Leads the hand to a place. */
  readonly lead: (to: Point) => void;
  /** Where a place of the room is on the page, px. */
  readonly onPage: (at: Point) => { readonly x: number; readonly y: number };
}

/** Shows `content` within `host` and runs `onFrame` in every frame. Throws
 *  when the browser draws no 3D. */
export function openPuppetDesk(
  host: HTMLElement,
  content: THREE.Object3D,
  onFrame: (timeS: number, dt: number) => void,
): PuppetDesk {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  const canvas = renderer.domElement;
  const scene = new THREE.Scene();
  scene.add(content);
  const camera = new THREE.PerspectiveCamera(CAMERA.fovDeg, 1, 0.05, 30);
  camera.position.set(...CAMERA.at);
  camera.lookAt(...CAMERA.to);
  camera.updateMatrixWorld();
  host.prepend(canvas);

  const fit = (): void => {
    const [w, h] = [host.clientWidth, Math.max(1, host.clientHeight)];
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // A narrow page sees as much from side to side as a square one.
    camera.fov = clamp(CAMERA.fovDeg / Math.min(1, camera.aspect), 0, 78);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(fit).observe(host);
  fit();

  let hand: Point = START;
  const caster = new THREE.Raycaster();

  /** Under the pointer, at the height it has. */
  function pointAt({ clientX, clientY }: PointerEvent): void {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    caster.setFromCamera(
      new THREE.Vector2(
        (2 * (clientX - left)) / width - 1,
        1 - (2 * (clientY - top)) / height,
      ),
      camera,
    );
    const { origin, direction } = caster.ray;
    const t = (hand[1] - origin.y) / direction.y;
    if (!(t > 0)) return;
    lead([origin.x + t * direction.x, hand[1], origin.z + t * direction.z]);
  }
  function lead([x, y, z]: Point): void {
    hand = [
      clamp(x, -FAR_M, FAR_M),
      clamp(y, HEIGHT.least, HEIGHT.most),
      clamp(z, -FAR_M, FAR_M),
    ];
  }
  const lift = (byM: number): void => lead([hand[0], hand[1] + byM, hand[2]]);

  /** The second finger, and where it was last. */
  let second: { readonly id: number; y: number } | null = null;
  canvas.addEventListener("pointerdown", (event) => {
    canvas.setPointerCapture(event.pointerId);
    if (event.isPrimary) pointAt(event);
    else second ??= { id: event.pointerId, y: event.clientY };
  });
  canvas.addEventListener("pointermove", (event) => {
    if (event.isPrimary) return pointAt(event);
    if (second?.id !== event.pointerId) return;
    lift((second.y - event.clientY) * PER_FINGER_PX);
    second.y = event.clientY;
  });
  for (const over of ["pointerup", "pointercancel"] as const) {
    canvas.addEventListener(over, ({ pointerId }) => {
      if (second?.id === pointerId) second = null;
    });
  }
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      // Some mice count lines.
      const px = event.deltaMode === 1 ? 33 * event.deltaY : event.deltaY;
      lift(-px * PER_WHEEL_PX);
    },
    { passive: false },
  );

  let lastMs: number | null = null;
  renderer.setAnimationLoop((nowMs) => {
    const dt = (nowMs - (lastMs ?? nowMs)) / 1000;
    lastMs = nowMs;
    onFrame(nowMs / 1000, dt);
    renderer.render(scene, camera);
  });

  return {
    canvas,
    viewer: camera.position,
    // Held level behind the hand, as far as the page has it from the start.
    phone: () => ({
      position: [hand[0], hand[1], hand[2] + DEFAULT_SETTINGS.aheadM],
      rotation: [0, 0, 0, 1],
    }),
    lead,
    onPage(at) {
      const seen = new THREE.Vector3(...at).project(camera);
      const { left, top, width, height } = canvas.getBoundingClientRect();
      return {
        x: left + ((seen.x + 1) / 2) * width,
        y: top + ((1 - seen.y) / 2) * height,
      };
    },
  };
}
