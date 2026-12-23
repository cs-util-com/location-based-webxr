/**
 * Why these tests matter: a wrong sign puts the voice on the other side of
 * the person or turns its back to them, and the page would then be judged by
 * ear for a mistake in its arithmetic.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { hearingOf, SOUND_SETTINGS } from "./hearing";
import { placeOf, playSweep, playVoice, spotOf } from "./voice-sound";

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

/** A speaker `metres` away from `phone(0)` along x and z. */
const speaker = (x: number, z: number, facing: [number, number]) => ({
  position: new Vector3(2 + x, 1.5, -3 + z),
  facing: new Vector3(facing[0], 0, facing[1]),
});

describe("where the voice is for the ears", () => {
  // The ears look along -z; right of them is +x, as the sound nodes have it.
  it.each([
    ["ahead", 0, 0, -1],
    ["to the right, for ears turned left", 90, 1, 0],
    ["to the left, for ears turned right", -90, -1, 0],
    ["behind", 180, 0, 1],
  ])("%s", (_, yaw, x, z) => {
    const { towards } = spotOf(speaker(0, -2, [0, 1]), phone(yaw));
    expect(towards.x).toBeCloseTo(x * 2);
    expect(towards.y).toBeCloseTo(0);
    expect(towards.z).toBeCloseTo(z * 2);
  });

  it.each([
    ["face to face", 0, [0, 1], 0, 0],
    ["behind the speaker", 0, [0, -1], 180, 0],
    ["beside the speaker", 0, [1, 0], 90, 0],
    ["face to face, then turned away", 180, [0, 1], 0, 180],
    ["face to face, then turned aside", 90, [0, 1], 0, 90],
  ] as const)("%s", (_, yaw, facing, offVoiceDeg, turnedDeg) => {
    const spot = spotOf(speaker(0, -2, [...facing]), phone(yaw));
    expect(spot.distanceM).toBeCloseTo(2);
    expect(spot.offVoiceDeg).toBeCloseTo(offVoiceDeg);
    expect(spot.turnedDeg).toBeCloseTo(turnedDeg);
  });

  // A phone held low and tilted at the floor still faces the figure.
  it("does not count the tilt of the phone as turning away", () => {
    const spot = spotOf(speaker(0, -2, [0, 1]), phone(0, -50));
    expect(spot.turnedDeg).toBeCloseTo(0);
  });

  it("is a number also at the very place of the voice", () => {
    const spot = spotOf(speaker(0, 0, [0, 1]), phone(0));
    for (const setting of Object.values(SOUND_SETTINGS)) {
      const { gain, cutoffHz } = hearingOf(setting, spot);
      expect(Number.isFinite(gain * cutoffHz)).toBe(true);
    }
  });
});

const param = () => {
  const it = {
    value: 0,
    /** Where it goes to, once the voice moves. */
    goal: null as number | null,
    setTargetAtTime: vi.fn((to: number) => void (it.goal = to)),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
  };
  return it;
};

function fakeContext(latency?: number) {
  const node = () => ({ connect: vi.fn((next: unknown) => next) });
  const source = {
    ...node(),
    buffer: null as { samples: Float32Array; duration: number } | null,
    loop: false,
    start: vi.fn(),
    stop: vi.fn(),
  };
  const gain = { ...node(), gain: param() };
  const beforeCut = { ...node(), gain: param() };
  const softCut = { ...node(), curve: null as Float32Array | null };
  const filter = { ...node(), type: "", frequency: param(), Q: param() };
  const panner = {
    ...node(),
    positionX: param(),
    positionY: param(),
    positionZ: param(),
  };
  const side = { ...node(), pan: param() };
  const tone = {
    ...node(),
    frequency: param(),
    start: vi.fn(),
    stop: vi.fn(),
  };
  const context = {
    currentTime: 10,
    outputLatency: latency,
    destination: {},
    createBuffer: (_: number, length: number, rate: number) => {
      const samples = new Float32Array(length);
      return {
        samples,
        duration: length / rate,
        getChannelData: () => samples,
      };
    },
    createBufferSource: () => source,
    createPanner: () => panner,
    // The loudness is made first, then the part before the soft cut.
    createGain: vi.fn(() => beforeCut).mockReturnValueOnce(gain),
    createWaveShaper: () => softCut,
    createBiquadFilter: () => filter,
    createStereoPanner: () => side,
    createAnalyser: () => ({ ...node(), fftSize: 8 }),
    createOscillator: () => tone,
  };
  return {
    context: context as unknown as AudioContext,
    clock: context,
    source,
    gain,
    beforeCut,
    softCut,
    filter,
    panner,
    side,
    tone,
  };
}

const sound = (level: number) => ({
  samples: new Float32Array(100).fill(level),
  rate: 100,
});
const HERE = speaker(0, -2, [0, 1]);
const { b } = SOUND_SETTINGS;

describe("the voice", () => {
  it("plays again and again, with a pause between two rounds", () => {
    const { context, source } = fakeContext();
    playVoice(context, sound(0.5), b, HERE, phone(0));
    expect(source.start).toHaveBeenCalledOnce();
    expect(source.loop).toBe(true);
    expect(source.buffer!.samples.length).toBeGreaterThan(100);
    expect(source.buffer!.samples.at(-1)).toBe(0);
  });

  // Easing in from the nodes' own first values would begin every voice with
  // a loud, bright crack.
  it("begins as it is heard from here", () => {
    const { context, gain, filter, panner, side } = fakeContext();
    playVoice(context, sound(0.5), b, HERE, phone(90));
    const heard = hearingOf(b, spotOf(HERE, phone(90)));
    expect(gain.gain.value).toBeCloseTo(heard.gain);
    expect(filter.frequency.value).toBeCloseTo(heard.cutoffHz);
    expect(panner.positionX.value).toBeCloseTo(2);
    expect(side.pan.value).toBeCloseTo(b.side);
    expect(gain.gain.setTargetAtTime).not.toHaveBeenCalled();
  });

  it("moves and turns with its speaker and with the ears", () => {
    const { context, gain, filter, panner, side } = fakeContext();
    const voice = playVoice(context, sound(0.5), b, HERE, phone(0))!;
    const there = speaker(-3, 0, [-1, 0]);
    voice.move(there, phone(0));
    const heard = hearingOf(b, spotOf(there, phone(0)));
    expect(gain.gain.goal).toBeCloseTo(heard.gain);
    expect(filter.frequency.goal).toBeCloseTo(heard.cutoffHz);
    expect(panner.positionX.value).toBeCloseTo(-3);
    expect(side.pan.goal).toBeCloseTo(-b.side);
  });

  // The figure follows this clock: it must run with what is heard and start
  // over with every round.
  it("tells how far into the recording it is", () => {
    const { context, clock } = fakeContext(0.2);
    const voice = playVoice(context, sound(0.5), b, HERE, phone(0))!;
    expect(voice.seconds()).toBe(0);
    clock.currentTime = 10.7;
    expect(voice.seconds()).toBeCloseTo(0.5);
    // One second of voice and the pause.
    clock.currentTime = 10.7 + 2.5;
    expect(voice.seconds()).toBeCloseTo(0.5);
  });

  // Without the phone's own loudness control a voice is recorded softly.
  it("is as loud for a soft recording as for a loud one", () => {
    const peak = (level: number) => {
      const { context, source } = fakeContext();
      playVoice(context, sound(level), b, HERE, phone(0));
      return source.buffer!.samples[0];
    };
    expect(peak(0.05)).toBeCloseTo(peak(0.9)!);
  });

  // The direction filter can raise one ear above full scale, where a phone
  // cuts hard. Ordinary sound must pass untouched, or the voice would be
  // squeezed all the time, and no sound at all may reach full scale.
  it("bends only the loudest tops, and keeps them below full scale", () => {
    const { context, beforeCut, softCut } = fakeContext();
    playVoice(context, sound(0.5), b, HERE, phone(0));
    const curve = softCut.curve!;
    const middle = (curve.length - 1) / 2;
    let before = -Infinity;
    curve.forEach((heard, i) => {
      // What reaches the ear without the cut: the node spreads its curve over
      // -1 to 1.
      const plain = (i / middle - 1) / beforeCut.gain.value;
      const untouched = Math.abs(plain) <= 0.9 ? plain : heard;
      expect(heard).toBeCloseTo(untouched, 6);
      expect(Math.abs(heard)).toBeLessThan(0.99);
      expect(heard).toBeGreaterThanOrEqual(before);
      before = heard;
    });
    // Full scale and more must be on the curve, or it would bend nothing.
    expect(1 / beforeCut.gain.value).toBeGreaterThan(3.5);
  });

  it("is not there when nothing was said", () => {
    const { context, source } = fakeContext();
    const voice = playVoice(context, sound(0.0005), b, HERE, phone(0));
    expect(voice).toBeNull();
    expect(source.start).not.toHaveBeenCalled();
  });
});

describe("the tone of the check", () => {
  // It says whether the phone plays in stereo; a tone that stays in the
  // middle, or never ends, would say "mono" for every phone.
  it("goes from hard left to hard right and ends", async () => {
    vi.useFakeTimers();
    try {
      const { context, side, tone } = fakeContext();
      const over = vi.fn();
      void playSweep(context).then(over);
      expect(side.pan.setValueAtTime.mock.calls[0]![0]).toBe(-1);
      expect(side.pan.linearRampToValueAtTime.mock.calls[0]![0]).toBe(1);
      expect(tone.start).toHaveBeenCalledOnce();
      expect(tone.stop).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1000);
      expect(over).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(over).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
