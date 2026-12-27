// The room with one figure in it: drawn for a computer, or the real one in AR.
// The figure stands on its place, looks at the person and opens its mouth with
// its voice. Needs three.js from the network; the page goes on without it.
import * as THREE from "three";

import { createCast } from "../theater-flow-shared/cast.js";
import { BENCH, mountRoom } from "../theater-flow-shared/fake-room.js";
import { CHARACTERS, LEVEL_HZ, createTake } from "../theater-flow-shared/fake-takes.js";

/** A figure for `show(cast, ...)`: it never ends and stays where it is. */
const standing = (character, place) => ({
  ...createTake({ character, lengthS: 1, motion: "lean", place }),
  lengthS: Infinity,
});

/** Draws it with the mouth as open as `level` says. A take has one level for
 *  each moment; here there is only the one of now. */
function show(cast, take, seconds, dt, viewer, level) {
  cast.show([{ ...take, levels: { [Math.floor(seconds * LEVEL_HZ)]: level } }], seconds, dt, viewer);
}

let drawn = null;

/** The drawn room, with `character` in it. It stays when it is left; only one
 *  is ever made. */
export function openDrawnRoom(character, levelNow) {
  if (!drawn) {
    const room = mountRoom();
    const cast = createCast(room.scene);
    drawn = { room, levelNow, take: null };
    let seconds = 0;
    room.onFrame((dt) => {
      seconds += dt;
      if (drawn.take) show(cast, drawn.take, seconds, dt, room.camera.position, drawn.levelNow());
    });
  }
  const isSmall = CHARACTERS[character].sizeM < 1;
  // The small one stands on the low wall, or nobody would see its face.
  const place = isSmall ? { x: BENCH.x, y: BENCH.y, z: BENCH.z } : { x: 0, y: 0, z: -0.6 };
  const from = isSmall ? { x: 0.6, z: -0.6 } : { x: 0.1, z: 1.9 };
  const yaw = Math.atan2(place.x - from.x, place.z - from.z) + Math.PI;
  drawn.take = standing(character, { ...place, yaw: yaw + Math.PI });
  drawn.levelNow = levelNow;
  drawn.room.standAt({ ...from, yaw }, isSmall ? -0.45 : -0.2);
}

/** Whether this browser can open AR here. */
export async function isArHere() {
  try {
    return (await navigator.xr?.isSessionSupported("immersive-ar")) === true;
  } catch {
    return false;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * AR with `root` over the camera picture. From within a tap; rejects when the
 * browser or the person refuses.
 * @param {{ root: HTMLElement, character: string, levelNow(): number,
 *   onFloor(isThere: boolean): void, onPlaced(): void, onEnd(): void,
 *   onDrawn?(camera: THREE.Camera, place: object | null): void }} o `onDrawn`:
 *   after each picture, where it was seen from and where the figure stands
 */
export async function openAr({ root, character, levelNow, onFloor, onPlaced, onEnd, onDrawn }) {
  const session = await navigator.xr.requestSession("immersive-ar", {
    requiredFeatures: ["hit-test", "dom-overlay"],
    domOverlay: { root },
  });
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const cast = createCast(scene);
  cast.prepare([character]);
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.14, 0.17, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#ffffff" }),
  );
  ring.visible = false;
  scene.add(ring);
  let hits = null;
  let floorY = null;
  let take = null;
  let isSkipped = false;
  let last = 0;

  function endSearch() {
    ring.visible = false;
    hits?.cancel();
    hits = null;
  }

  // Taps on buttons and text are no taps on the floor.
  const keepTap = (e) => e.target !== root && e.preventDefault();
  root.addEventListener("beforexrselect", keepTap);
  session.addEventListener("end", () => {
    renderer.setAnimationLoop(null);
    renderer.dispose();
    root.removeEventListener("beforexrselect", keepTap);
    onEnd();
  });

  /** Where the finger's ray meets the floor; where it does not, the ring. */
  function floorUnder({ inputSource, frame }) {
    const pose = frame.getPose(inputSource.targetRaySpace, renderer.xr.getReferenceSpace());
    const spot = ring.position.clone();
    if (!pose) return spot;
    const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
    const from = new THREE.Vector3().setFromMatrixPosition(m);
    const way = new THREE.Vector3(0, 0, -1).transformDirection(m);
    const far = (floorY - from.y) / way.y;
    // A tap at the horizon would put the figure into the next house.
    return way.y < 0 && far > 0 && far < 6 ? from.addScaledVector(way, far) : spot;
  }
  session.addEventListener("select", (event) => {
    if (take || isSkipped || floorY === null) return;
    const spot = floorUnder(event);
    const eye = renderer.xr.getCamera().position;
    // It turns to where the person stands now.
    take = standing(character, { x: spot.x, y: spot.y, z: spot.z, yaw: Math.atan2(spot.x - eye.x, spot.z - eye.z) });
    endSearch();
    onPlaced();
  });

  try {
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local");
    await renderer.xr.setSession(session);
    hits = await session.requestHitTestSource({ space: await session.requestReferenceSpace("viewer") });
  } catch (error) {
    await session.end().catch(() => {});
    throw error;
  }

  renderer.setAnimationLoop((time, frame) => {
    const seconds = time / 1000;
    const dt = Math.min(0.1, seconds - last);
    last = seconds;
    if (frame && hits) {
      const pose = frame.getHitTestResults(hits)[0]?.getPose(renderer.xr.getReferenceSpace());
      const isFloor = pose !== undefined && UP.clone().applyQuaternion(pose.transform.orientation).y > 0.85;
      if (isFloor) {
        const { x, y, z } = pose.transform.position;
        ring.position.set(x, y, z);
        floorY = y;
      }
      ring.visible = isFloor;
      onFloor(floorY !== null);
    }
    if (take) show(cast, take, seconds, dt, renderer.xr.getCamera().position, levelNow());
    renderer.render(scene, camera);
    onDrawn?.(renderer.xr.getCamera(), take?.place ?? null);
  });
  return {
    close: () => session.end().catch(() => {}),
    /** The person goes on without a figure: no floor is looked for any more. */
    skip() {
      isSkipped = true;
      endSearch();
    },
  };
}
