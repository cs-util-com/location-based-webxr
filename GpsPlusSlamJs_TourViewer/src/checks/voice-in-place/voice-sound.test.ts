/**
 * Why these tests matter: a wrong sign puts the voice on the other side of
 * the person or turns its back to them, and the page would then be judged by
 * ear for a mistake in its arithmetic.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { listenerOf, placeOf, playVoice } from "./voice-sound";

const DEG = Math.PI / 180;

/** A phone at eye height: turned left by `yaw`, tilted up by `pitch`. */
function phone(yaw: number, pitch = 0, roll = 0): Pose {
  const q = new Quaternion().setFromEuler(
    new Euler(pitch * DEG, yaw * DEG, roll * DEG, "YXZ"),
  );
  return { position: [2, 1.5, -3], rotation: [q.x, q.y, q.z, q.w] };
}

describe("where the voice stands", () => {
  it("is the phone's place, facing where its camera looks", () => {
    const place = placeOf(phone(90));
    expect(place.position.toArray()).toEqual([2, 1.5, -3]);
    expect(place.facing.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-6);
  });

  // People also speak into a phone held flat; its camera then sees the
  // floor, and the top of the phone points away from them.
  it.each([-100, -90, -60, 0, 60, 90])(
    "faces level and ahead with the phone tilted by %i degrees",
    (pitch) => {
      const { facing } = placeOf(phone(90, pitch, 0));
      expect(facing.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-6);
    },
  );

  it("does not turn with a phone held sideways", () => {
    const { facing } = placeOf(phone(90, 0, 90));
    expect(facing.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-6);
  });
});

describe("where the person listens from", () => {
  // Web Audio puts the right ear at forward x up.
  it.each([
    [0, new Vector3(1, 0, 0)],
    [90, new Vector3(0, 0, -1)],
    [180, new Vector3(-1, 0, 0)],
  ])(
    "hears a source to the right in the right ear, turned %i",
    (yaw, right) => {
      const { position, forward, up } = listenerOf(phone(yaw));
      const rightEar = forward.clone().cross(up);
      const source = position.clone().add(right);
      expect(source.sub(position).dot(rightEar)).toBeCloseTo(1);
    },
  );
});

function fakeContext() {
  const param = () => ({ value: 0 });
  const source = {
    buffer: null as { samples: Float32Array } | null,
    loop: false,
    connect: vi.fn((next: unknown) => next),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const node = () => ({ connect: vi.fn((next: unknown) => next) });
  const panner = {
    ...node(),
    positionX: param(),
    positionY: param(),
    positionZ: param(),
    orientationX: param(),
    orientationY: param(),
    orientationZ: param(),
    coneOuterGain: 0,
  };
  const context = {
    destination: {},
    createBuffer: (_: number, length: number) => {
      const samples = new Float32Array(length);
      return { samples, getChannelData: () => samples };
    },
    createBufferSource: () => source,
    createPanner: () => panner,
    createAnalyser: () => ({ ...node(), fftSize: 8 }),
  };
  return { context: context as unknown as AudioContext, source, panner };
}

const sound = (level: number) => ({
  samples: new Float32Array(100).fill(level),
  rate: 100,
});

describe("the voice", () => {
  it("plays from its place, in its direction, again and again", () => {
    const { context, source, panner } = fakeContext();
    playVoice(context, sound(0.5), placeOf(phone(90)));
    expect(source.start).toHaveBeenCalledOnce();
    expect(source.loop).toBe(true);
    // The pause between two rounds.
    expect(source.buffer!.samples.length).toBeGreaterThan(100);
    expect(source.buffer!.samples.at(-1)).toBe(0);
    expect(panner.positionX.value).toBe(2);
    expect(panner.positionY.value).toBe(1.5);
    expect(panner.positionZ.value).toBe(-3);
    expect(panner.orientationX.value).toBeCloseTo(-1);
    expect(panner.orientationZ.value).toBeCloseTo(0);
    // Quieter behind, never silent.
    expect(panner.coneOuterGain).toBeGreaterThan(0);
    expect(panner.coneOuterGain).toBeLessThan(1);
  });

  // Without the phone's own loudness control a voice is recorded softly.
  it("is as loud for a soft recording as for a loud one", () => {
    const peak = (level: number) => {
      const { context, source } = fakeContext();
      playVoice(context, sound(level), placeOf(phone(0)));
      return source.buffer!.samples[0];
    };
    expect(peak(0.05)).toBeCloseTo(peak(0.9)!);
  });

  it("is not there when nothing was said", () => {
    const { context, source } = fakeContext();
    expect(playVoice(context, sound(0.0005), placeOf(phone(0)))).toBeNull();
    expect(source.start).not.toHaveBeenCalled();
  });
});
