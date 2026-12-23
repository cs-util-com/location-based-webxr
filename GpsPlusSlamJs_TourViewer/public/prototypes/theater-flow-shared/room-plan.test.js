// Tests for where the phone goes to review a take: they look through a real
// camera at that spot, so they do not repeat the module's own geometry.
import { Box3, PerspectiveCamera, Ray, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { CHARACTERS, createTake, startingScene, takeFrame } from "./fake-takes.js";
import { BENCH, HALF, lensFor, reviewSpot } from "./room-plan.js";

const SCREENS = { upright: 360 / 670, sideways: 800 / 360 };
const benchBox = new Box3(
  new Vector3(BENCH.x - BENCH.w / 2, 0, BENCH.z - BENCH.d / 2),
  new Vector3(BENCH.x + BENCH.w / 2, BENCH.y - 0.01, BENCH.z + BENCH.d / 2),
);

function cameraAt(spot, aspect) {
  const camera = new PerspectiveCamera(lensFor(aspect), aspect, 0.05, 30);
  camera.position.set(spot.x, spot.eye, spot.z);
  camera.rotation.set(spot.pitch, spot.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
}

/** How much of the watched figure's way another figure passes in front of. */
function coveredTimes(spot, own, other) {
  const seen = (s) => ({ far: Math.hypot(s.x - spot.x, s.z - spot.z), way: Math.atan2(s.x - spot.x, s.z - spot.z) });
  const target = own.spots.map(seen);
  return other.spots.map(seen).filter((o) =>
    target.some((t) => {
      const apart = Math.abs(Math.atan2(Math.sin(o.way - t.way), Math.cos(o.way - t.way)));
      return o.far < t.far && apart < Math.atan((0.15 * other.sizeM) / o.far);
    }),
  ).length;
}

describe("where a take is reviewed from", () => {
  it("shows the whole figure on its whole way, however the phone is held", () => {
    // Why this test matters: held sideways the picture is low, and a view that
    // only fits the width cuts crowns and a hopping squirrel's head off.
    for (const [screen, aspect] of Object.entries(SCREENS)) {
      for (const character of Object.keys(CHARACTERS)) {
        const place = character === "squirrel" ? { ...BENCH, yaw: 0.5 } : { x: 0, z: -0.8, yaw: 3 };
        const frame = takeFrame(createTake({ character, lengthS: 8, place }));
        const camera = cameraAt(reviewSpot(frame, aspect), aspect);
        const hop = character === "squirrel" ? 0.1 : 0;
        for (const { x, z } of frame.spots) {
          for (const y of [frame.y, frame.y + frame.sizeM + hop]) {
            const seen = new Vector3(x, y, z).project(camera);
            const what = `${character} ${screen}`;
            expect(Math.abs(seen.y), what).toBeLessThan(1);
            expect(Math.abs(seen.x), what).toBeLessThan(1);
          }
        }
      }
    }
  });

  it("keeps the cut-off jester clear of the king, and the king off the phone", () => {
    // Why this test matters: with the king in front, the person decides about
    // a take they cannot see; and the phone stays there after the take is
    // kept, where a king at arm's length would fill the screen.
    const { takes, interrupted } = startingScene("?interrupt=1");
    const own = takeFrame(interrupted.take);
    const king = takeFrame(takes[0]);
    for (const aspect of Object.values(SCREENS)) {
      const spot = reviewSpot(own, aspect, [king]);
      expect(coveredTimes(spot, own, king)).toBe(0);
      const ahead = king.spots.filter((s) => (spot.x - s.x) * Math.sin(spot.yaw) + (spot.z - s.z) * Math.cos(spot.yaw) > 0);
      for (const s of ahead) expect(Math.hypot(s.x - spot.x, s.z - spot.z)).toBeGreaterThan(1.2);
    }
  });

  it("takes the least covered side when a figure stands on every side", () => {
    // Why this test matters: with several characters no side may be free, and
    // the review still has to show the take as well as it can.
    const own = takeFrame(createTake({ character: "jester", lengthS: 5, place: { x: 0, z: 0, yaw: 0 } }));
    const ring = (from, to) =>
      Array.from({ length: to - from }, (_, i) => ((from + i) * Math.PI) / 36).map((a) => ({ x: Math.sin(a), z: Math.cos(a) }));
    const all = { sizeM: 1.7, spots: ring(0, 72) };
    // Twice as many moments on all sides but one.
    const more = { sizeM: 1.7, spots: ring(12, 72) };
    const spot = reviewSpot(own, SCREENS.upright, [all, more]);
    expect(coveredTimes(spot, own, more)).toBe(0);
  });

  it("never stands in or behind the low wall, nor outside the room", () => {
    // Why this test matters: from behind the wall it fills the lower half of
    // the picture and hides the feet.
    for (const aspect of Object.values(SCREENS)) {
      for (const yaw of [0, 0.4, -0.4, 1.5, -1.5]) {
        const frame = takeFrame(createTake({ character: "jester", lengthS: 5, place: { x: 1.3, z: -0.6, yaw } }));
        const spot = reviewSpot(frame, aspect);
        const eye = new Vector3(spot.x, spot.eye, spot.z);
        const feet = new Vector3(frame.x, 0.02, frame.z);
        const hit = new Ray(eye, feet.clone().sub(eye).normalize()).intersectBox(benchBox, new Vector3());
        expect(hit === null || hit.distanceTo(eye) > feet.distanceTo(eye), `yaw ${yaw}`).toBe(true);
        expect(Math.abs(spot.x)).toBeLessThan(HALF.x);
        expect(Math.abs(spot.z)).toBeLessThan(HALF.z);
      }
    }
  });
});
