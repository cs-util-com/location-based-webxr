import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  decodePoseTrack,
  encodePoseTrack,
  type PoseTrack,
  interpolatePose,
  recordTrack,
} from "./pose-track";
import { HEAD_MOTIONS, sampleHeadMotion } from "./synthetic-head-motion";

const START_MS = 5000;

const motions = fc.record({
  motion: fc.constantFrom(...HEAD_MOTIONS),
  rateHz: fc.integer({ min: 10, max: 72 }),
  durationS: fc.double({ min: 0.5, max: 4, noNaN: true }),
});

/** A take of up to three minutes with frames of every pace, some of them
 *  lost. */
const recordings = fc
  .array(
    fc.record({
      stepMs: fc.oneof(
        fc.double({ min: 1, max: 40, noNaN: true }),
        fc.constantFrom(300, 60_000),
      ),
      motionS: fc.double({ min: 0, max: 60, noNaN: true }),
      motion: fc.constantFrom(...HEAD_MOTIONS),
      lost: fc.boolean(),
    }),
    { minLength: 1, maxLength: 60, size: "max" },
  )
  .map((frames) => {
    const poseOf = (f: (typeof frames)[number]) =>
      sampleHeadMotion(f.motion, {
        rateHz: 1,
        startS: f.motionS,
        durationS: f.motionS + 1,
      }).poses[0]!;
    const recorder = recordTrack(START_MS, poseOf(frames[0]!));
    let t = START_MS;
    for (const f of frames) {
      t = Math.min(START_MS + 180_000, t + f.stepMs);
      recorder.add(t, f.lost ? null : poseOf(f));
    }
    return recorder.from(START_MS);
  });

describe("a recorded track", () => {
  // Why this test matters: a rotation of another length than one scales the
  // figure and bends every angle taken from it.
  it("keeps every rotation at length one, at any time", () => {
    fc.assert(
      fc.property(
        motions,
        fc.double({ min: -1, max: 6, noNaN: true }),
        ({ motion, ...options }, t) => {
          const { times, poses } = sampleHeadMotion(motion, options);
          const recorder = recordTrack(START_MS, poses[0]!);
          times.forEach((s, i) => recorder.add(START_MS + s * 1000, poses[i]!));
          const pose = interpolatePose(recorder.from(START_MS), t, {
            hold: true,
          })!;
          expect(Math.hypot(...pose.rotation)).toBeCloseTo(1, 9);
          expect(pose.position.every(Number.isFinite)).toBe(true);
        },
      ),
    );
  });

  // Why this test matters: what was recorded is the truth; playing it back
  // may fill the time between two poses, never change one.
  it("gives a recorded pose back at its own time", () => {
    fc.assert(
      fc.property(motions, fc.nat(), ({ motion, ...options }, pick) => {
        const { times, poses } = sampleHeadMotion(motion, options);
        const recorder = recordTrack(START_MS - 20, poses[0]!);
        times.forEach((s, i) => recorder.add(START_MS + s * 1000, poses[i]!));
        const i = pick % times.length;
        const pose = interpolatePose(recorder.from(START_MS), times[i]!, {
          hold: true,
        })!;
        const near = [...pose.position, ...pose.rotation];
        [...poses[i]!.position, ...poses[i]!.rotation].forEach((v, k) =>
          expect(near[k]).toBeCloseTo(v, 6),
        );
      }),
    );
  });
});

describe("a track in files", () => {
  // Why this test matters: a take is written in parts about once a second,
  // so that a crash costs a second. The parts must be the same take, however
  // they were cut.
  it("is the same track in one part or in many", () => {
    fc.assert(
      fc.property(
        recordings,
        fc.array(fc.nat({ max: 62 }), { maxLength: 6, size: "max" }),
        ({ times, poses }, cuts) => {
          const track = { times, poses };
          const whole = encodePoseTrack(track);
          const ends = [...cuts, track.times.length]
            .map((c) => Math.min(c, track.times.length))
            .sort((a, b) => a - b);
          // Each part as it is written: the track so far, from where the last
          // part ended.
          const parts = ends.map((end, i) =>
            encodePoseTrack(
              { times: times.slice(0, end), poses: poses.slice(0, end) },
              ends[i - 1] ?? 0,
            ),
          );
          expect(decodePoseTrack(parts)).toEqual(decodePoseTrack([whole]));
        },
      ),
    );
  });

  // Why this test matters: whatever was recorded must be readable. A track
  // refused on reading is a lost take.
  it("reads back what was recorded, to a tenth of a millimetre and of a millisecond", () => {
    fc.assert(
      fc.property(recordings, (track) => {
        const read = decodePoseTrack([encodePoseTrack(track)]);
        expect(read.times).toHaveLength(track.times.length);
        const numbersOf = (some: PoseTrack, i: number): number[] => {
          const pose = some.poses[i];
          return pose ? [...pose.position, ...pose.rotation] : [];
        };
        read.times.forEach((t, i) => {
          expect(Math.abs(t - track.times[i]!)).toBeLessThan(1e-4);
          const was = numbersOf(track, i);
          const is = numbersOf(read, i);
          expect(is).toHaveLength(was.length);
          const off = was.map((v, k) => Math.abs(is[k]! - v));
          expect(Math.max(0, ...off)).toBeLessThan(1e-4);
        });
      }),
    );
  });
});

describe("a moment of a long track", () => {
  /** Frame by frame, as one would look it up by hand. */
  const held = ({ times, poses }: PoseTrack, t: number) => {
    const before = poses.filter((pose, i) => pose && times[i]! < t);
    return before.at(-1) ?? poses.find((pose) => pose !== null) ?? null;
  };

  it("holds the last known pose before it wherever none is known", () => {
    fc.assert(
      fc.property(
        recordings,
        fc.double({ min: -1, max: 190, noNaN: true }),
        (track, t) => {
          const known = interpolatePose(track, t);
          const shown = interpolatePose(track, t, { hold: true });
          expect(shown).toEqual(known ?? held(track, t));
        },
      ),
    );
  });

  it("is found by a few looks, also in a gap and beyond its end", () => {
    // Why this test matters: a take of three minutes has ten thousand poses,
    // and every figure is looked up many times in each frame.
    let looks = 0;
    const counted = <T>(list: readonly T[]): readonly T[] =>
      new Proxy(list, {
        get(target, key, self) {
          if (typeof key === "string" && /^\d+$/.test(key)) looks += 1;
          return Reflect.get(target, key, self) as unknown;
        },
      });
    const n = 10_000;
    const pose = { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] } as const;
    const track: PoseTrack = {
      times: counted(Array.from({ length: n }, (_, i) => i / 60)),
      poses: counted(
        Array.from({ length: n }, (_, i) =>
          i % 100 === 50 ? null : { ...pose, position: [i, 1.5, 0] },
        ),
      ),
    };
    for (const t of [-1, 0.01, 50 / 60, 100.123, 166, 1000]) {
      looks = 0;
      expect(interpolatePose(track, t, { hold: true })).not.toBeNull();
      expect(looks).toBeLessThan(40);
    }
  });
});
