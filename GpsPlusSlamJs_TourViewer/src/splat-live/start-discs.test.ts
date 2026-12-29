import { describe, expect, it } from "vitest";
import { pinholeFromProjection } from "gps-plus-slam-app-framework/utils/pinhole-from-projection";
import { Quaternion, Vector3 } from "three";

import {
  distanceToScene,
  sceneDepthSample,
  sceneProjection,
  sceneWalk,
} from "../checks/splat-scene/splat-scene.js";
import { splatCamera } from "../splat-trainer/splat-inputs.js";
import { type DiscPhoto, ROW, startDiscs, turnTo } from "./start-discs.js";

const [WIDTH, HEIGHT] = [96, 160];
const P = sceneProjection(WIDTH, HEIGHT);

/** Photos of the check scene (a room of flat walls), all of one colour or
 *  with a change from pixel to pixel. */
function photos(count: number, textured = true): DiscPhoto[] {
  const data = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255);
  for (let i = 0; i < WIDTH * HEIGHT; i++) {
    const x = i % WIDTH;
    const light = textured && (x + Math.floor(i / WIDTH)) % 4 < 2 ? 220 : 60;
    data.fill(light, i * 4, i * 4 + 3);
  }
  const K = pinholeFromProjection(P, WIDTH, HEIGHT);
  return sceneWalk("straight", 20)
    .slice(0, count)
    .map((pose, i) => ({
      pose,
      camera: splatCamera(`f${String(i)}`, pose, K, WIDTH, HEIGHT),
      depth: [sceneDepthSample(pose, P, 24, 1000 + i * 500)],
      image: { width: WIDTH, height: HEIGHT, data },
    }));
}

const discsOf = (data: Float32Array) =>
  Array.from({ length: data.length / ROW }, (_, i) =>
    data.subarray(i * ROW, (i + 1) * ROW),
  );

describe("startDiscs", () => {
  const one = startDiscs(photos(1));
  const rows = discsOf(one.data);

  // Why this test matters: a disc off its surface has to be moved by hundreds
  // of steps, which is what the discs are there to save.
  it("puts the discs on the measured surface", () => {
    expect(one.n).toBeGreaterThan(500);
    const off = rows
      .map((r) => distanceToScene([r[0] ?? 9, r[1] ?? 9, r[2] ?? 9]))
      .sort((a, b) => a - b);
    // The rest lies where the grid's readings, 20 cm apart, span a corner.
    expect(off[off.length >> 1]).toBeLessThan(0.002);
    expect(off[Math.floor(off.length * 0.9)]).toBeLessThan(0.06);
  });

  // Why this test matters: a disc seen edge-on is a streak. The scene's
  // surfaces are all square to an axis, so a disc's thin axis has to be too.
  it("lays them flat on it", () => {
    const flat = rows.filter((r) => {
      expect(r[5]).toBeCloseTo((r[3] ?? 0) + Math.log(0.25), 5);
      const turn = new Quaternion(r[7], r[8], r[9], r[6]);
      const n = new Vector3(0, 0, 1).applyQuaternion(turn);
      return Math.max(...n.toArray().map(Math.abs)) > 0.98;
    });
    expect(flat.length / rows.length).toBeGreaterThan(0.7);
  });

  // Why this test matters: too large and the picture starts as a blur, too
  // small and it has holes and too many splats.
  it("makes them about two pixels wide, wider where the photo is flat", () => {
    const [photo] = photos(1);
    const { position } = photo?.pose ?? { position: [0, 0, 0] };
    const fx = photo?.camera.fx ?? 1;
    const px = (r: Float32Array): number => {
      const away = Math.hypot(
        ...[0, 1, 2].map((k) => (r[k] ?? 0) - (position[k] ?? 0)),
      );
      return ((Math.exp(r[3] ?? 0) / 0.75) * fx) / away;
    };
    const middle = (all: number[]): number =>
      all.sort((a, b) => a - b)[all.length >> 1] ?? 0;
    const textured = middle(rows.map(px));
    expect(textured).toBeGreaterThan(0.8);
    expect(textured).toBeLessThan(2.1);
    const plain = middle(discsOf(startDiscs(photos(1, false)).data).map(px));
    expect(plain / textured).toBeGreaterThan(3);
  });

  // Why this test matters: without this every photo lays a sheet of its own
  // over the same wall, and the splats run past every limit.
  it("gives a place that an earlier photo saw no second disc", () => {
    const more = startDiscs(photos(4));
    expect(more.views).toBe(4);
    expect(more.n).toBeLessThan(one.n * 1.5);
  });

  // Why this test matters: where one depth map has a hole, that photo lays no
  // disc. If its neighbours let the place count as seen, no later photo lays
  // one either, and the hole stays in the start splats.
  it("fills a hole in one photo's depth from the next photo", () => {
    const [first] = photos(1);
    if (first === undefined) throw new Error("no photo");
    const [sample] = first.depth;
    if (sample === undefined) throw new Error("no sample");
    const at = (p: (typeof sample.points)[number]) =>
      Math.hypot(p.screenX - 0.5, p.screenY - 0.5);
    const hole = [...sample.points].sort((a, b) => at(a) - at(b)).slice(0, 9);
    const holed: DiscPhoto = {
      ...first,
      depth: [
        { ...sample, points: sample.points.filter((p) => !hole.includes(p)) },
      ],
    };
    // Again from the same place, so that both photos see the same surface.
    const again: DiscPhoto = {
      ...first,
      depth: [{ ...sample, timestamp: sample.timestamp + 500 }],
    };
    /** The discs of the whole map that have none of `made` beside them. */
    const bare = (made: Float32Array): number => {
      const there = discsOf(made);
      return rows.filter((r) => {
        const beside = 2 * (Math.exp(r[3] ?? 0) / 0.75);
        return !there.some(
          (q) =>
            Math.hypot(...[0, 1, 2].map((k) => (r[k] ?? 0) - (q[k] ?? 0))) <
            beside,
        );
      }).length;
    };
    const alone = bare(startDiscs([holed]).data);
    expect(alone).toBeGreaterThan(50);
    // The few left lie at the hole's edge, where the first photo's discs stand
    // a little off.
    expect(bare(startDiscs([holed, again]).data)).toBeLessThan(alone / 3);
    // And no place gets a second one where the first map had its readings.
    expect(startDiscs([first, again]).n).toBe(rows.length);
  });

  // Why this test matters: a recording without usable depth has to get
  // today's start, so it must be told, not guessed at.
  it("makes none without depth, or from readings that are no grid", () => {
    const [photo] = photos(1);
    if (photo === undefined) throw new Error("no photo");
    expect(startDiscs([{ ...photo, depth: [] }]).n).toBe(0);
    const [sample] = photo.depth;
    if (sample === undefined) throw new Error("no sample");
    const loose = {
      ...sample,
      points: sample.points.map((p, i) => ({
        ...p,
        screenX: p.screenX ** (1 + (i % 7) / 3),
      })),
    };
    expect(startDiscs([{ ...photo, depth: [loose] }]).n).toBe(0);
  });
});

describe("turnTo", () => {
  // Why this test matters: a wrong sign tilts every disc the wrong way, also
  // where a surface faces exactly away.
  it("takes the z axis to any direction", () => {
    for (const n of [
      [0, 0, 1],
      [0, 0, -1],
      [0.6, -0.8, 0],
      [-0.48, 0.6, -0.64],
    ] as const) {
      const [w, x, y, z] = turnTo([...n]);
      const got = new Vector3(0, 0, 1).applyQuaternion(
        new Quaternion(x, y, z, w),
      );
      got.toArray().forEach((c, i) => expect(c).toBeCloseTo(n[i] ?? 9, 5));
    }
  });
});
