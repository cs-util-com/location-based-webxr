/**
 * Why this test matters: the others play already while a take is counted
 * down. Whatever the frames, the sound and the phone's place do in that
 * time, a voice that is stored beside the second it was spoken at answers at
 * the wrong moment for good, and nobody can hear why.
 */
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import fc from "fast-check";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FakeAudioContext } from "../test-support/theater-audio";
import { FakeRecorder, fakeMicStream } from "../test-support/theater-recorder";
import { createTakeMaker, type TakeMaker } from "./take-maker";
import type { FlowEvent, TheaterState } from "./theater-session-slice";

const POSE: Pose = { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] };
/** The most a take may begin behind the second that it says, seconds. */
const MOST_S = 0.15;

let maker: TakeMaker | null = null;
beforeEach(() => vi.stubGlobal("MediaRecorder", FakeRecorder));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** One frame: how long after the last one, and what holds in between. */
const frames = fc.array(
  fc.record({
    ms: fc.oneof(
      { weight: 6, arbitrary: fc.integer({ min: 8, max: 70 }) },
      { weight: 1, arbitrary: fc.integer({ min: 100, max: 900 }) },
    ),
    isLost: fc.boolean(),
    isMuted: fc.nat(30).map((n) => n === 0),
  }),
  { minLength: 200, maxLength: 400, size: "max" },
);

it("begins a take at the second that is heard, or not at all", async () => {
  let begun = 0;
  await fc.assert(
    fc.asyncProperty(
      frames,
      fc.double({ min: 0, max: 20, noNaN: true }),
      // Up to several times what a browser is believed.
      fc.double({ min: 0.05, max: 4, noNaN: true }),
      fc.integer({ min: 1, max: 60 }),
      async (steps, headS, delayS, losses) => {
        let nowMs = 1000;
        /** The sound's clock, which stands still in a call. */
        let soundS = 0;
        let run: { from: number; at: number } | null = null;
        const offsets: number[] = [];
        vi.spyOn(performance, "now").mockImplementation(() => nowMs);
        const heardS = (): number | null =>
          run && run.from + Math.max(0, soundS - run.at - delayS);
        const session = { state: "ready", actorId: "king", againId: null };
        maker = createTakeMaker({
          device: {
            openMic: () =>
              Promise.resolve({
                stream: fakeMicStream().stream,
                close: () => undefined,
                health: () => ({ timesMuted: 0, mutedAtEnd: false }),
              } as never),
            outputDevice: () => Promise.resolve("phone"),
          },
          log: { add: () => undefined },
          isProcessed: true,
          context: () => new FakeAudioContext() as unknown as AudioContext,
          scene: () => ({
            begin: () =>
              Promise.resolve({
                takeId: "a",
                acted: () => offsets.push(heardS()! - headS),
                add: () => undefined,
                end: () => 1,
                cancel: () => Promise.resolve(),
              }),
          }),
          step: (_: FlowEvent) => true,
          session: () => ({ ...session, headS }) as TheaterState["session"],
          sizeOf: () => ({ sizeM: 1.7, headM: 1.36 }),
          goesOnFrom: () => null,
          jointAt: () => null,
          surfaceY: () => 0,
          floored: () => undefined,
          ready: () => Promise.resolve(),
          runUp(toS, leadS) {
            run = { from: toS - leadS, at: soundS };
            return leadS + delayS;
          },
          heardS,
          hush: () => void (run = null),
          begun: () => undefined,
          ended: () => undefined,
          cutOff: () => undefined,
          muted: () => undefined,
        });
        await maker.record(headS);
        steps.forEach(({ ms, isLost, isMuted }, i) => {
          nowMs += ms;
          if (!isMuted) soundS += ms / 1000;
          const pose = isLost && i % 60 < losses / 3 ? null : POSE;
          maker!.frame({ timeMs: nowMs, dt: ms / 1000, pose });
        });
        maker.arEnded();
        begun += offsets.length;
        expect(offsets.length).toBeLessThanOrEqual(1);
        for (const offsetS of offsets) {
          expect(offsetS).toBeGreaterThanOrEqual(0);
          expect(offsetS).toBeLessThanOrEqual(MOST_S);
        }
      },
    ),
  );
  // Most of them do begin.
  expect(begun).toBeGreaterThan(50);
});
