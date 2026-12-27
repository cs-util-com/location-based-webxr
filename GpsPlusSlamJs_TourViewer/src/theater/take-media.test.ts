/**
 * Why these tests matter: a take is played from its files alone. The voice
 * has to come from the head that is seen, at every second of it.
 */
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { bufferOf } from "../test-support/theater-audio";
import { startOf, trackOf } from "../test-support/theater-bed";
import type { StoredTake } from "./take-files";
import { loadTake, voicePlace } from "./take-media";

const KING = { sizeM: 1.7, headM: 1.36 };
/** As the king plays it. */
async function loaded(...of: Parameters<typeof loadTake>) {
  const { speeches, playedBy } = await loadTake(...of);
  return { ...playedBy(KING), speeches };
}
const RATE = 1000;
/** Its phone slides along x, a metre a second, 1.5 m high. */
const storedOf = (over: Partial<StoredTake> = {}): StoredTake => ({
  start: startOf({ stand: { surfaceY: 0, startPoint: [0, 0] } }),
  isWhole: true,
  recordedS: 4,
  voiceChunks: 4,
  poseChunks: 4,
  voice: new Blob([new Uint8Array(8)]),
  track: trackOf(4),
  ...over,
});
/** Two silent seconds, then a tone for two. */
const spoken = () =>
  Promise.resolve(
    bufferOf({
      rate: RATE,
      samples: Float32Array.from({ length: 4 * RATE }, (_, i) =>
        i < 2 * RATE ? 0 : 0.2 * Math.sin(i),
      ),
    }),
  );

// Why these tests matter: a figure can be made taller, or another one put in
// its place, after the take was acted. The voice is megabytes that need not be
// decoded again, and where it stood must not move by it.
describe("a take that somebody else plays", () => {
  const SMALL = { sizeM: 0.8, headM: 0.6 };

  it("has the head of the one who plays it, and stands where it stood", async () => {
    const recording = await loadTake(storedOf(), spoken);
    const [king, small] = [KING, SMALL].map((size) =>
      recording.playedBy(size).placedAt(1),
    );
    expect(king!.head.position[1]).toBeCloseTo(KING.headM, 9);
    expect(small!.head.position[1]).toBeCloseTo(SMALL.headM, 9);
    expect(small!.feet).toEqual(king!.feet);
    expect(small!.head.rotation).toEqual(king!.head.rotation);
  });

  it("is the same object for the same size, with the one voice", async () => {
    const recording = await loadTake(storedOf(), spoken);
    const king = recording.playedBy(KING);
    expect(recording.playedBy({ ...KING })).toBe(king);
    const small = recording.playedBy(SMALL);
    expect(small).not.toBe(king);
    expect(small.buffer).toBe(recording.buffer);
    expect(small.quiet).toBe(king.quiet);
  });

  it("says whether the phone knew its place", async () => {
    expect((await loadTake(storedOf(), spoken)).isPlaced).toBe(true);
    const track = { times: [], poses: [] };
    expect((await loadTake(storedOf({ track }), spoken)).isPlaced).toBe(false);
  });
});

describe("a take that is played", () => {
  it("moves as the phone did and speaks from its head", async () => {
    const media = await loaded(storedOf(), spoken);
    for (const t of [0, 1.5, 4]) {
      const { feet, head } = media.placedAt(t)!;
      expect(feet[0]).toBeCloseTo(t, 6);
      const mouth = new Vector3(...feet).add(new Vector3(...head.position));
      expect(
        voicePlace(media.placedAt(t)).position.distanceTo(mouth),
      ).toBeLessThan(1e-9);
    }
    // The way the phone looked is the way it speaks.
    expect(voicePlace(media.placedAt(0)).facing.z).toBeCloseTo(-1, 6);
  });

  it("speaks from its head when it was made larger", async () => {
    const figure = (await loaded(storedOf(), spoken)).placedAt(1)!;
    const { position } = voicePlace({ ...figure, size: 2 });
    expect(position.toArray()).toEqual([1, 2 * KING.headM, 0]);
  });

  it("knows what is said in it", async () => {
    const { speeches } = await loaded(storedOf(), spoken);
    expect(speeches).toHaveLength(1);
    expect(speeches![0]!.fromS).toBeCloseTo(1.9, 1);
    expect(speeches![0]!.toS).toBe(4);
    // Why this matters: nobody speaks in the one, and nobody knows of the
    // other.
    const quiet = () =>
      Promise.resolve(bufferOf({ rate: RATE, samples: new Float32Array(400) }));
    expect((await loaded(storedOf(), quiet)).speeches).toEqual([]);
    const none = () => Promise.reject(new Error("no sound"));
    expect((await loaded(storedOf(), none)).speeches).toBeNull();
  });

  it("opens its mouth when it speaks", async () => {
    const media = await loaded(storedOf(), spoken);
    expect(media.mouthAt(1)).toBe("idle");
    expect(media.mouthAt(3)).not.toBe("idle");
    expect(media.gain).toBeGreaterThan(1);
  });

  it("knows when its figure stood and said nothing", async () => {
    // Why this test matters: the figure goes on with these moments after the
    // take, and must not nod to words that nobody says.
    const { times, poses } = trackOf(8);
    const track = { times, poses: poses.map(() => poses[0]!) };
    const stored = storedOf({ track, recordedS: 8 });
    const [quiet] = (await loaded(stored, spoken)).quiet;
    expect(quiet!.fromS).toBeGreaterThanOrEqual(4);
    const unheard = await loaded(stored, () =>
      Promise.reject(new Error("no sound")),
    );
    expect(unheard.quiet).toEqual([]);
  });

  it("is corrected as a whole, once, and only in how it moves", async () => {
    // Why this test matters: the ways of the figures are made anew whenever
    // they get another object, and a long take is corrected in a frame.
    const tilted = new Quaternion().setFromAxisAngle(
      new Vector3(1, 0, 0),
      -0.3,
    );
    const { times, poses } = trackOf(8);
    const track = {
      times,
      poses: poses.map(() => ({
        ...poses[0]!,
        rotation: tilted.toArray(),
      })),
    };
    const stored = storedOf({ track, recordedS: 8 });
    const media = await loaded(stored, spoken);
    const upright = media.correctedBy({ upright: true, smooth: 0 });
    expect(media.correctedBy({ upright: true, smooth: 0 })).toBe(upright);
    expect(media.placedAt(1)!.head.rotation[0]).toBeCloseTo(tilted.x, 9);
    expect(upright.placedAt(1)!.head.rotation[0]).toBeCloseTo(0, 9);
    expect(upright.placedAt(1)!.feet).toEqual(media.placedAt(1)!.feet);
    expect(upright.buffer).toBe(media.buffer);
    // It goes on standing the way it is seen in the take.
    expect(media.quiet[0]!.at(0).pitch).toBeCloseTo(-0.3, 6);
    expect(upright.quiet[0]!.at(0).pitch).toBeCloseTo(0, 6);
    // With both off it plays from what was recorded itself.
    const { correctedBy, ...recorded } = media;
    const off = correctedBy({ upright: false, smooth: 0 });
    expect(off.placedAt).toBe(recorded.placedAt);
    expect(off.quiet).toBe(recorded.quiet);
  });

  it("stands still where the track has ended", async () => {
    const media = await loaded(storedOf(), spoken);
    expect(media.placedAt(9)).toEqual(media.placedAt(4));
  });

  it("is seen when its voice cannot be decoded", async () => {
    // Why this test matters: the movement is worth keeping, and a page that
    // stops here would show nothing at all.
    const media = await loaded(storedOf(), () =>
      Promise.reject(new DOMException("no sound", "EncodingError")),
    );
    expect(media.buffer).toBeNull();
    expect(media.placedAt(1)).not.toBeNull();
    expect(media.mouthAt(3)).toBe("idle");
  });

  it("is heard when the phone never knew its place", async () => {
    const track = { times: [0, 1], poses: [null, null] };
    const media = await loaded(storedOf({ track }), spoken);
    expect(media.placedAt(0)).toBeNull();
    expect(voicePlace(media.placedAt(0)).position.toArray()).toEqual([
      0, 1.5, 0,
    ]);
  });
});
