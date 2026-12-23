/**
 * The mapping was judged by eye on a prototype page. These tests hold the
 * app's copy to that page's own code, run here on the same head motions, so
 * the figures move as they did when they were judged.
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
  it("starts from the values the prototype was judged at", () => {
    const { bobHalfLifeS, ...rest } = DEFAULT_MAPPING;
    expect({ ...rest, bobHalfLife: bobHalfLifeS }).toEqual(
      prototype.DEFAULT_PARAMS,
    );
  });

  // Why this test matters: it is the only thing that says the port is the
  // mapping that was chosen. Every motion, both sizes, each slider moved.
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
    for (const figure of [KING, SQUIRREL]) {
      for (const [pace, stepOf] of Object.entries(PACES)) {
        for (const mapping of mappings) {
          const map = createHeadBodyMap(figure);
          const old = prototype.createPoseMapper({
            size: figure.sizeM,
            headY: figure.headM,
          });
          const { bobHalfLifeS: bobHalfLife, ...params } = mapping;
          let t = 0;
          for (let i = 0; t < 6; i++) {
            const dt = i === 0 ? 0 : stepOf(i);
            t += dt;
            const pose =
              poses[Math.min(times.length - 1, Math.round(t * 240))]!;
            const was = old.update(
              {
                position: new Vector3(...pose.position),
                quaternion: new Quaternion(...pose.rotation),
              },
              dt,
              { ...params, bobHalfLife },
            );
            const is: Channels = { ...map(pose, dt, mapping) };
            expect(Object.keys(is).sort()).toEqual(Object.keys(was).sort());
            for (const [channel, value] of Object.entries(was)) {
              if (Math.abs(is[channel]! - value) > 1e-12) {
                expect(is[channel], `${pace}, ${t} s, ${channel}`).toBe(value);
              }
            }
          }
        }
      }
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
