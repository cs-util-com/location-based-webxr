/**
 * Why these tests matter: a person leads a figure onto a chair and sees it
 * again tomorrow, in another room. It has to go where it went, to the
 * millimetre, and where its files end it must not jump or hang in the air.
 */
import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import {
  FRAMES,
  HEIGHTS,
  LED_S,
  ledRecording,
  recordLedTake,
  SQUIRREL,
  upTo,
} from "../test-support/led-takes";
import { openLast, theaterBed } from "../test-support/theater-bed";
import { headingOf, placeFigure, type PlacedFigure } from "./figure-place";
import { createHeadBodyMap } from "./head-body-map";
import { DUCK_LEAN, letDown, seenHead } from "./led-figure";
import type { StoredTake } from "./take-files";
import { loadTake, voicePlace } from "./take-media";

const mute = () => Promise.reject(new Error("no sound"));
const distance = (a: readonly number[], b: readonly number[]): number =>
  Math.hypot(...a.map((v, i) => v - b[i]!));

/** The take as another page reads it. */
async function storedOf(
  recording: ReturnType<typeof ledRecording>,
): Promise<StoredTake> {
  const bed = theaterBed();
  const page = bed.page();
  const scene = await openLast(page);
  const { takeId } = await recordLedTake(scene, recording);
  await scene.save(takeId);
  page.die();
  return (await (await openLast(bed.page())).read(takeId))!;
}
const spoiltAt = (stored: StoredTake, untilS: number): StoredTake => ({
  ...stored,
  led: { track: upTo(stored.led!.track, untilS), isShort: true },
});

describe("a led take that is played", () => {
  it.each(HEIGHTS.flatMap((h) => FRAMES.map((f) => [h, f] as const)))(
    "is within a millimetre of what was led, for %o at %s frames",
    async (heights, frames) => {
      const recording = ledRecording(frames, heights);
      const media = (await loadTake(await storedOf(recording), mute)).playedBy(
        SQUIRREL,
      );
      let farM = 0;
      recording.times.forEach((t, i) => {
        const { feet, led, head } = media.placedAt(t)!;
        const was = recording.states[i]!;
        farM = Math.max(farM, distance(feet, was.feet));
        expect(Math.abs(led!.squash - was.squash)).toBeLessThan(1e-3);
        expect(led!.groundY).toBeLessThan(feet[1] + 0.101);
        const off = headingOf(head) - was.yaw;
        expect(Math.abs(Math.sin(off / 2))).toBeLessThan(1e-3);
      });
      expect(farM).toBeLessThan(1e-3);
      // It did all of it.
      const does = new Set(recording.states.map((one) => one.doing));
      expect(does).toEqual(
        new Set(
          ["carried", "standing", "ducked", "flying"].filter((one) =>
            does.has(one as "ducked"),
          ),
        ),
      );
      for (const one of ["standing", "ducked", "flying"] as const)
        expect(does).toContain(one);
    },
  );

  // Why this test matters: a person leads a figure on the floor, and lets it
  // duck, with a phone that looks steeply down. That is where it goes and no
  // nod: with it the drawn head would turn over, and the figure with it.
  it.each([0, 1, 1.4, Math.PI / 2, 1.65])(
    "keeps its head up and looks its own way with the phone %f down",
    async (down) => {
      const recording = ledRecording();
      const poses = recording.track.poses.map((pose) => ({
        ...pose!,
        rotation: new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), -down)
          .toArray(),
      }));
      const track = { times: recording.track.times, poses };
      const stored = { ...(await storedOf(recording)), track };
      const media = (await loadTake(stored, mute)).playedBy(SQUIRREL);
      let deepest = 0;
      recording.times.forEach((t, i) => {
        const placed = media.placedAt(t)!;
        const drawn = createHeadBodyMap(SQUIRREL)(seenHead(placed), 0);
        const off = drawn.headYaw - recording.states[i]!.yaw;
        expect(Math.abs(Math.sin(off / 2))).toBeLessThan(1e-3);
        expect(Math.cos(off)).toBeGreaterThan(0);
        expect(Math.abs(drawn.bodyRoll)).toBeLessThan(1e-6);
        deepest = Math.min(deepest, drawn.headPitch);
      });
      // Only the duck lets it look down.
      const most = Math.max(...recording.states.map((one) => one.squash));
      expect(most).toBeGreaterThan(0.5);
      expect(deepest).toBeCloseTo(-DUCK_LEAN * most, 2);
    },
  );

  it("is nobody's puppet when somebody of a metre or more plays it", async () => {
    const recording = ledRecording();
    const stored = await storedOf(recording);
    const { led: _, ...asBefore } = stored;
    for (const size of [
      { sizeM: 1, headM: 0.8 },
      { sizeM: 1.7, headM: 1.36 },
    ]) {
      const [now, before] = await Promise.all(
        [stored, asBefore].map(async (one) =>
          (await loadTake(one, mute)).playedBy(size),
        ),
      );
      for (const t of [0, 2, 4, 8])
        expect(now!.placedAt(t)).toEqual(before!.placedAt(t));
    }
    const tiny = (await loadTake(stored, mute)).playedBy({
      ...{ sizeM: 0.99, headM: 0.8 },
    });
    expect(tiny.placedAt(4)!.led).toBeDefined();
  });

  it("speaks from its head, also in a duck", () => {
    const figure: PlacedFigure = {
      feet: [1, 0.5, 2],
      head: { position: [0, 0.2, 0], rotation: [0, 0, 0, 1] },
      led: { groundY: 0.5, squash: 1, doing: "ducked" },
    };
    const { y } = voicePlace(figure).position;
    expect(y).toBeCloseTo(0.5 + 0.6 * 0.2, 9);
  });
});

describe("a led take whose way ends too soon", () => {
  it("is carried from there on, wherever that is, without a jump", async () => {
    // Why this test matters: this is all that is left when a disk has lost a
    // part of the way. The voice goes on, and the figure must go on with it.
    for (const frames of FRAMES) {
      const recording = ledRecording(frames);
      const stored = await storedOf(recording);
      for (const untilS of [0.5, 1.2, 2.1, 2.5, 2.6, 3.5, 4.6, 6.3, 7]) {
        const recorded = await loadTake(spoiltAt(stored, untilS), mute);
        expect(recorded.isWayShort).toBe(true);
        const { placedAt } = recorded.playedBy(SQUIRREL);
        let last = placedAt(0)!;
        for (let t = 0; t <= LED_S; t += 1 / 240) {
          const now = placedAt(t)!;
          // Nothing falls, is carried or taken over faster than 8 m/s.
          expect(distance(now.feet, last.feet)).toBeLessThan(8 / 240 + 1e-6);
          // As it leaves the ground the walk itself rises at once.
          const up = Math.abs(now.led!.squash - last.led!.squash);
          expect(up).toBeLessThan(t > untilS + 1 / 240 ? 0.05 : 0.5);
          last = now;
        }
        // It follows the phone: as far as that goes, so does it.
        const [a, b] = [placedAt(untilS + 0.4)!, placedAt(LED_S)!];
        const [p, q] = [untilS + 0.4, LED_S].map(
          (t) =>
            recording.track.poses[
              recording.times.filter((one) => one <= t + 1e-9).length - 1
            ]!.position,
        );
        for (const axis of [0, 2] as const)
          expect(b.feet[axis] - a.feet[axis]).toBeCloseTo(
            q![axis] - p![axis],
            1,
          );
        // And it does not hang where its jump was.
        expect(b.feet[1]).toBeLessThanOrEqual(b.led!.groundY);
      }
    }
  });

  it("is carried as any other when nothing of it is there", async () => {
    const recording = ledRecording();
    const stored = spoiltAt(await storedOf(recording), -1);
    const recorded = await loadTake(stored, mute);
    expect(recorded.isWayShort).toBe(true);
    const { placedAt } = recorded.playedBy(SQUIRREL);
    const poses = stored.track.poses.map((pose) => pose!);
    const place = placeFigure(poses[0]!, SQUIRREL, stored.start.stand);
    for (const i of [0, 100, 300]) {
      expect(placedAt(stored.track.times[i]!)).toEqual(place(poses[i]!));
    }
  });
});

describe("a figure that nobody leads any more", () => {
  const inAir: PlacedFigure = {
    feet: [1, 1.2, 2],
    head: { position: [0, 0.24, 0], rotation: [0, 0, 0, 1] },
    led: { groundY: 0.45, squash: 0, doing: "carried" },
  };

  it("falls onto the surface below it, and no further", () => {
    expect(letDown(inAir, 0)).toBe(inAir);
    let y = 1.2;
    for (let s = 0; s <= 2; s += 1 / 60) {
      const { feet } = letDown(inAir, s);
      expect(feet[1]).toBeLessThanOrEqual(y);
      expect(y - feet[1]).toBeLessThan(0.08);
      [, y] = feet;
    }
    expect(y).toBe(0.45);
  });

  it("stays ducked when it was, and rises from a landing", () => {
    const at = (doing: "ducked" | "standing") =>
      letDown({ ...inAir, led: { groundY: 1.2, squash: 0.6, doing } }, 1).led!
        .squash;
    expect(at("ducked")).toBe(0.6);
    expect(at("standing")).toBe(0);
  });

  it("is not lifted onto what it was still climbing", () => {
    const climbing = {
      ...inAir,
      led: { groundY: 1.3, squash: 0, doing: "carried" as const },
    };
    expect(letDown(climbing, 1).feet[1]).toBe(1.2);
  });

  it("is any other figure as it was", () => {
    const { led: _, ...carried } = inAir;
    expect(letDown(carried, 5)).toBe(carried);
    expect(seenHead(carried)).toBe(carried.head);
    expect(seenHead(inAir)).toBe(inAir.head);
  });
});
