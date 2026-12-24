/**
 * The mapping is a port of a prototype page's. These tests hold it to that
 * page's own code, run here on the same head motions, so the figures move
 * as they do there.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createHeadBodyMap, DEFAULT_MAPPING } from "./head-body-map";
import { HEAD_MOTIONS, sampleHeadMotion } from "./synthetic-head-motion";

type Channels = Record<string, number>;
interface PrototypeParams {
  deadZoneDeg: number;
  followRate: number;
  bodyShare: number;
  bobHalfLife: number;
}
const prototype = (await import(
  /* @vite-ignore */ new URL(
    "../../public/prototypes/theater-rig-shared/pose-mapper.js",
    import.meta.url,
  ).href
)) as unknown as {
  DEFAULT_PARAMS: PrototypeParams;
  createPoseMapper: (figure: { size: number; headY: number }) => {
    update: (
      head: { position: Vector3; quaternion: Quaternion },
      dt: number,
      params: PrototypeParams,
    ) => Channels;
  };
};

const KING = { sizeM: 1.7, headM: 1.36 };
const SQUIRREL = { sizeM: 0.3, headM: 0.24 };

/** Frames as a phone draws them: even ones, and some that come late. */
const PACES: Record<string, (i: number) => number> = {
  "60 a second": () => 1 / 60,
  "20 a second": () => 1 / 20,
  uneven: (i) => (i % 7 === 0 ? 0.1 : 1 / 72),
};

describe("the mapping from a head to a figure", () => {
  // Why this test matters: the page and the app show the same take only when
  // they start from the same values.
  it("starts from the prototype's values", () => {
    const { bobHalfLifeS, ...rest } = DEFAULT_MAPPING;
    expect({ ...rest, bobHalfLife: bobHalfLifeS }).toEqual(
      prototype.DEFAULT_PARAMS,
    );
  });

  // Why this test matters: it is the only thing that says the port is the
  // prototype's mapping. Every motion, both sizes, each slider moved.
  it.each(HEAD_MOTIONS)("moves as the prototype did: %s", (motion) => {
    const { times, poses } = sampleHeadMotion(motion, {
      rateHz: 240,
      durationS: 6,
    });
    const mappings = [
      {},
      { deadZoneDeg: 40 },
      { followRate: 1 },
      { bodyShare: 0.8 },
      { bobHalfLifeS: 0 },
    ].map((change) => ({ ...DEFAULT_MAPPING, ...change }));
    /** Every number in which the two differ, over six seconds. */
    const differences = (
      figure: typeof KING,
      stepOf: (i: number) => number,
      mapping: typeof DEFAULT_MAPPING,
    ): string[] => {
      const map = createHeadBodyMap(figure);
      const old = prototype.createPoseMapper({
        size: figure.sizeM,
        headY: figure.headM,
      });
      const { bobHalfLifeS: bobHalfLife, ...params } = mapping;
      const found: string[] = [];
      let t = 0;
      for (let i = 0; t < 6; i++) {
        const dt = i === 0 ? 0 : stepOf(i);
        t += dt;
        const pose = poses[Math.min(times.length - 1, Math.round(t * 240))]!;
        const position = new Vector3(...pose.position);
        const quaternion = new Quaternion(...pose.rotation);
        const was = old.update({ position, quaternion }, dt, {
          ...params,
          bobHalfLife,
        });
        const is: Channels = { ...map(pose, dt, mapping) };
        for (const name of new Set([...Object.keys(is), ...Object.keys(was)])) {
          // A channel only one of them has is no number away from the other.
          const isSame = Math.abs(is[name]! - was[name]!) <= 1e-12;
          if (!isSame) found.push(`${t} s, ${name}: ${is[name]}, ${was[name]}`);
        }
      }
      return found;
    };
    const cases = [KING, SQUIRREL].flatMap((figure) =>
      Object.entries(PACES).flatMap(([pace, stepOf]) =>
        mappings.map((mapping) => ({ figure, pace, stepOf, mapping })),
      ),
    );
    for (const { figure, pace, stepOf, mapping } of cases) {
      const found = differences(figure, stepOf, mapping);
      expect(found, `${figure.sizeM} m, ${pace}`).toEqual([]);
    }
  });

  // Why this test matters: a scene is played from anywhere and its clock can
  // be set back. A step back must not throw the springs far away.
  it("stands still for a step that is not forwards", () => {
    const at = (yaw: number): Pose => {
      const q = new Quaternion().setFromEuler(new Euler(0, yaw, 0, "YXZ"));
      return {
        position: [0, KING.headM + 0.02 * yaw, 0],
        rotation: [q.x, q.y, q.z, q.w],
      };
    };
    const map = createHeadBodyMap(KING);
    map(at(0), 0);
    map(at(1), 1 / 60);
    const before = map(at(1), 0);
    for (const dt of [-5, Number.NaN, 0]) {
      expect(map(at(1), dt)).toEqual(before);
    }
  });
});
