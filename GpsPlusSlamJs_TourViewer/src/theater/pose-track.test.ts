/**
 * Why these tests matter: a figure and its voice follow this track. A jump,
 * a turn the long way round or an invented path would be seen and heard as
 * a movement the speaker never made. And what is read back from a file is
 * the only copy of a take.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  decodePoseTrack,
  encodePoseTrack,
  interpolatePose,
  knownPose,
  recordTrack,
  type PoseTrack,
} from "./pose-track";
import { sampleHeadMotion } from "./synthetic-head-motion";

const turned = (degrees: number): Pose["rotation"] => {
  const q = new Quaternion().setFromAxisAngle(
    new Vector3(0, 1, 0),
    (degrees * Math.PI) / 180,
  );
  return [q.x, q.y, q.z, q.w];
};
const at = (x: number, degrees = 0): Pose => ({
  position: [x, 0, 0],
  rotation: turned(degrees),
});
const angle = (a: Pose, b: Pose): number =>
  (new Quaternion(...a.rotation).angleTo(new Quaternion(...b.rotation)) * 180) /
  Math.PI;

/** The track played with its gaps held, as a page does that always needs a
 *  pose. */
const holding = (track: PoseTrack) => (seconds: number) =>
  interpolatePose(track, seconds, { hold: true })!;

describe("a recorded track", () => {
  it("runs on the clock of the sound: 0 is where the sound begins", () => {
    const recorder = recordTrack(990, at(1));
    recorder.add(1010, at(3));
    recorder.add(1040, at(6));
    const track = recorder.from(1000);
    expect(interpolatePose(track, 0)!.position[0]).toBeCloseTo(2);
    expect(interpolatePose(track, 0.01)).toEqual(at(3));
    expect(interpolatePose(track, 0.025)!.position[0]).toBeCloseTo(4.5);
  });

  it("turns evenly, the short way round", () => {
    const recorder = recordTrack(0, at(0, 170));
    recorder.add(100, at(0, -170));
    const middle = interpolatePose(recorder.from(0), 0.05)!;
    expect(angle(middle, at(0, 180))).toBeLessThan(0.01);
  });

  // The time of a frame can lie before the moment its recording was asked
  // for; times that run backwards would break the search.
  it("leaves out a frame that is not newer than the one before", () => {
    const recorder = recordTrack(100, at(1));
    for (const t of [95, 100, Number.NaN]) recorder.add(t, at(5));
    recorder.add(130, at(2));
    expect(recorder.from(100)).toEqual({
      times: [0, 0.03],
      poses: [at(1), at(2)],
    });
  });

  // One bad frame must cost that frame, not the take: the file would be
  // refused as a whole when it is read.
  it.each([
    ["a position that is not a number", { ...at(1), position: [NaN, 0, 0] }],
    ["a position too large to store", { ...at(1), position: [0, 1e39, 0] }],
    ["a rotation of no length", { ...at(1), rotation: [0, 0, 0, 0] }],
  ] as [string, Pose][])("takes %s as a gap", (_name, bad) => {
    const recorder = recordTrack(0, at(1));
    recorder.add(30, bad);
    recorder.add(60, at(2));
    const track = recorder.from(0);
    expect(track.poses).toEqual([at(1), null, at(2)]);
    expect(decodePoseTrack([encodePoseTrack(track)]).poses[1]).toBeNull();
  });
});

// Why this test matters: a file holds the rotation in single precision, and
// its reader judges what it holds. A pose that is right only in double
// precision would be written and then refused, and with it the whole file.
it("stores no pose that its reader refuses, at the edge of what is one", () => {
  const isStored = [1.0011, 1.001, 1.0009999, 0.9990001, 0.999, 0.9989].map(
    (length) => {
      const recorder = recordTrack(0, at(1));
      recorder.add(30, { position: [2, 0, 0], rotation: [0, 0, 0, length] });
      const read = decodePoseTrack([encodePoseTrack(recorder.from(0))]);
      expect(read.times).toHaveLength(2);
      return read.poses[1] !== null;
    },
  );
  expect(isStored).toEqual([false, false, true, true, true, false]);
});

describe("a pose the phone reports", () => {
  const viewer = {
    emulatedPosition: false,
    transform: {
      position: { x: 1, y: 2, z: 3 },
      orientation: { x: 0, y: 0, z: 0, w: 1 },
    },
  };

  // Why this test matters: with an emulated position the phone still turns
  // but its place is a guess, so the figure would slide to a place where the
  // person never was.
  it("is known only when the phone knows its place", () => {
    expect(knownPose(viewer)).toEqual({
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
    });
    expect(knownPose({ ...viewer, emulatedPosition: true })).toBeNull();
    expect(knownPose(null)).toBeNull();
    expect(knownPose(undefined)).toBeNull();
  });
});

describe("interpolatePose", () => {
  const track = sampleHeadMotion("look", { rateHz: 10, durationS: 1 });

  // Why this test matters: an exact sample must come back untouched, or the
  // sweep of pose rates would report an error at a rate that has none.
  it("returns a recorded sample as it is", () => {
    expect(interpolatePose(track, track.times[3]!)).toEqual(track.poses[3]);
  });

  // Why this test matters: guessing beyond the ends would count as error.
  it("has no pose outside the track", () => {
    expect(interpolatePose(track, -0.01)).toBeNull();
    expect(interpolatePose(track, 1.01)).toBeNull();
  });
});

describe("a gap", () => {
  // The phone lost its place: where the speaker went meanwhile is unknown.
  const lost: PoseTrack = {
    times: [0, 0.03, 0.06, 0.09],
    poses: [at(1), null, null, at(9)],
  };
  // A locked screen or a call stops the frames while the clock runs on.
  const paused: PoseTrack = {
    times: [0, 0.03, 5],
    poses: [at(1), at(2), at(9)],
  };

  it("has no pose from the last known one to the next", () => {
    for (const t of [0.01, 0.03, 0.045, 0.06, 0.08]) {
      expect(interpolatePose(lost, t)).toBeNull();
    }
    expect(interpolatePose(lost, 0)).toEqual(at(1));
    expect(interpolatePose(lost, 0.09)).toEqual(at(9));
    expect(interpolatePose(paused, 2)).toBeNull();
    expect(interpolatePose(paused, 5)).toEqual(at(9));
  });

  // Why this test matters: a slow frame is no gap, or a figure would flicker
  // on a busy phone. 250 ms is the edge.
  it.each([
    [0.1, false],
    [0.24, false],
    [0.26, true],
    [1, true],
  ])("begins with %s s without a frame: %s", (pause, isGap) => {
    const track: PoseTrack = { times: [0, pause], poses: [at(1), at(2)] };
    expect(interpolatePose(track, pause / 2) === null).toBe(isGap);
  });

  // Why this test matters: a glide to the next known pose would show a
  // movement nobody made.
  it("holds the last known pose when asked to, and then jumps", () => {
    for (const t of [0.01, 0.03, 0.06, 0.08]) {
      expect(holding(lost)(t)).toEqual(at(1));
    }
    expect(holding(lost)(0.09)).toEqual(at(9));
    expect(holding(paused)(4.9)).toEqual(at(2));
    expect(holding(paused)(5)).toEqual(at(9));
  });

  it("rests at both ends when held", () => {
    const track: PoseTrack = { times: [0, 0.04], poses: [at(1), at(2)] };
    expect(holding(track)(-5)).toEqual(at(1));
    expect(holding(track)(5)).toEqual(at(2));
  });

  // Why this test matters: a page that draws every frame has nothing to draw
  // otherwise when a take begins or ends without a place.
  it("holds the nearest known pose at an end that is lost", () => {
    const track: PoseTrack = {
      times: [0, 0.03, 0.06, 0.09],
      poses: [null, at(1), at(2), null],
    };
    expect(holding(track)(0)).toEqual(at(1));
    expect(holding(track)(0.01)).toEqual(at(1));
    expect(holding(track)(1)).toEqual(at(2));
    expect(
      interpolatePose({ times: [0], poses: [null] }, 0, { hold: true }),
    ).toBeNull();
  });
});

describe("a track in a file", () => {
  const bytes = (...values: number[]): ArrayBuffer =>
    new Float32Array(values).buffer;
  const good = [0, 1, 2, 3, 0, 0, 0, 1];
  const later = [0.5, ...good.slice(1)];

  // Why this test matters: the layout is what other programs and older files
  // hold; a change of it makes every stored take unreadable.
  it("holds eight numbers per pose: time, place, rotation", () => {
    const track: PoseTrack = {
      times: [0, 0.5],
      poses: [{ position: [1, 2, 3], rotation: [0, 0, 0, 1] }, null],
    };
    expect([...new Float32Array(encodePoseTrack(track))]).toEqual([
      ...good,
      ...[0.5, 0, 0, 0, 0, 0, 0, 0],
    ]);
  });

  it("writes only the poses not written yet", () => {
    const track: PoseTrack = { times: [0, 0.5], poses: [at(1), at(2)] };
    const rest = encodePoseTrack(track, 1);
    expect(
      decodePoseTrack([encodePoseTrack(track).slice(0, 32), rest]),
    ).toEqual(decodePoseTrack([encodePoseTrack(track)]));
    expect(encodePoseTrack(track, 2).byteLength).toBe(0);
  });

  // Why this test matters: two frames so close that Float32 gives them one
  // time would make the file unreadable, and with it the take. Three minutes
  // in, that is 0.01 ms.
  it("keeps one of two poses whose stored time is the same", () => {
    const track: PoseTrack = {
      times: [180, 180.000001, 180.000002, 180.1],
      poses: [at(1), at(2), at(3), at(4)],
    };
    const seen = (files: ArrayBuffer[]) =>
      decodePoseTrack(files).poses.map((pose) => pose!.position[0]);
    expect(seen([encodePoseTrack(track)])).toEqual([1, 4]);
    const early = { times: track.times.slice(0, 2), poses: [at(1), at(2)] };
    expect(seen([encodePoseTrack(early), encodePoseTrack(track, 2)])).toEqual([
      1, 4,
    ]);
  });

  // Why these tests matter: a file is data from outside. A NaN that gets in
  // makes a figure vanish without a word, and a number of the wrong place
  // makes it fly.
  it.each([
    ["part of a pose", [bytes(...good, 1)], /pose file 1.*length/],
    ["part of a number", [new ArrayBuffer(33)], /pose file 1.*length/],
    [
      "a place that is not a number",
      [bytes(0, NaN, 2, 3, 0, 0, 0, 1)],
      /pose file 1, pose 1.*number/,
    ],
    [
      "a time without end",
      [bytes(...good), bytes(Infinity, ...good.slice(1))],
      /pose file 2, pose 1.*number/,
    ],
    [
      "a rotation of another length than one",
      [bytes(0, 1, 2, 3, 0, 0, 0, 2)],
      /pose file 1, pose 1.*rotation/,
    ],
    [
      "a place without a rotation",
      [bytes(0, 1, 2, 3, 0, 0, 0, 0)],
      /pose file 1, pose 1.*rotation/,
    ],
    [
      "time running backwards",
      [bytes(...later, ...good)],
      /pose file 1, pose 2.*time/,
    ],
    ["time standing still", [bytes(...good, ...good)], /pose 2.*time/],
    [
      "time running backwards from one file to the next",
      [bytes(...later), bytes(...good)],
      /pose file 2, pose 1.*time/,
    ],
  ] as [string, ArrayBuffer[], RegExp][])(
    "is refused with %s",
    (_name, files, words) => {
      expect(() => decodePoseTrack(files)).toThrow(words);
    },
  );

  // Why this test matters: a recording cut off right after a file was made
  // leaves it empty, and must not cost what was written before it.
  it("may have an empty part", () => {
    expect(decodePoseTrack([bytes(...good), bytes()]).times).toEqual([0]);
    expect(decodePoseTrack([])).toEqual({ times: [], poses: [] });
  });
});
