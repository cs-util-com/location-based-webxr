/**
 * Why these tests matter: the play runs by itself again and again. A jump in
 * it, also from its end to its beginning, would look like a fault of the
 * character; and someone who walks out of the picture is not tried out.
 */
import { describe, expect, it } from "vitest";
import { LIMITS } from "./head-angles";
import { madeUpVoice, PLAY_S, PLAY_SPOTS, playAt } from "./small-play";

const RAD = Math.PI / 180;
const STEP_S = 1 / 60;
const times = Array.from({ length: PLAY_S / STEP_S }, (_, i) => i * STEP_S);
const span = (list: number[]): number => Math.max(...list) - Math.min(...list);

describe("the small play", () => {
  it("never jumps, not even from its end to its beginning", () => {
    for (const t of times) {
      const [a, b] = [playAt(t), playAt(t + STEP_S)];
      for (const who of ["you", "partner"] as const) {
        const [from, to] = [a[who], b[who]];
        expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeLessThan(0.05);
        const turn = Math.sin((to.offset.yaw - from.offset.yaw) / 2);
        expect(Math.abs(turn)).toBeLessThan(Math.sin(5 * RAD));
        for (const c of ["pitch", "roll"] as const) {
          const step = to.offset[c] - from.offset[c];
          expect(Math.abs(step)).toBeLessThan(5 * RAD);
        }
      }
    }
  });

  it("shows all that a figure can do", () => {
    const you = times.map((t) => playAt(t).you);
    expect(you.some((one) => one.isSpeaking)).toBe(true);
    expect(you.some((one) => !one.isSpeaking)).toBe(true);
    expect(span(you.map((one) => one.offset.pitch))).toBeGreaterThan(15 * RAD);
    expect(span(you.map((one) => one.offset.roll))).toBeGreaterThan(12 * RAD);
    expect(span(you.map((one) => one.z))).toBeGreaterThan(0.9);
    // Its back, and at its end its face again.
    expect(you.some((one) => Math.cos(one.offset.yaw) < -0.99)).toBe(true);
    expect(Math.cos(you.at(-1)!.offset.yaw)).toBeGreaterThan(0.99);
  });

  // Why: legs are judged by how they walk aside, there and back, slowly and
  // fast; a play without it would only show a figure that stands.
  it("walks across the picture there and back, slowly, fast, and with a nod", () => {
    const aside = times.map((t) => {
      const [a, b] = [playAt(t).you, playAt(t + STEP_S).you];
      const { yaw, pitch } = a.offset;
      const speed = (b.x - a.x) / STEP_S;
      return { speed, pitch, isAhead: speed * Math.sin(yaw) >= -1e-9 };
    });
    expect(aside.every(({ isAhead }) => isAhead)).toBe(true);
    const during = (from: number, to: number) =>
      aside.filter(({ speed }) => speed > from && speed < to);
    for (const [from, to] of [
      [0.9, 1.1],
      [-1.1, -0.9],
      [0.3, 0.6],
      [-1.4, -1.2],
    ] as const) {
      expect(during(from, to).length * STEP_S).toBeGreaterThan(0.5);
    }
    const nods = during(0.3, 0.6).map(({ pitch }) => pitch);
    expect(span(nods)).toBeGreaterThan(12 * RAD);
  });

  it("stays on the stage and within what a neck does", () => {
    for (const t of times) {
      for (const one of Object.values(playAt(t))) {
        for (const c of ["x", "z"] as const) {
          const ends = PLAY_SPOTS.map((spot) => spot[c]);
          expect(one[c]).toBeGreaterThan(Math.min(...ends) - 1e-9);
          expect(one[c]).toBeLessThan(Math.max(...ends) + 1e-9);
        }
        expect(Math.abs(one.offset.pitch)).toBeLessThan(LIMITS.pitch);
        expect(Math.abs(one.offset.roll)).toBeLessThan(LIMITS.roll);
      }
    }
  });
});

describe("the made-up voice", () => {
  // Why this test matters: it stands in for a recorded one. A mouth that only
  // opens, or never shuts, would not show the three pictures.
  it("opens the mouth half and wide, and rests between words", () => {
    const loud = times.map(madeUpVoice);
    expect(Math.min(...loud)).toBe(0);
    expect(Math.max(...loud)).toBeLessThanOrEqual(1);
    expect(loud.some((v) => v > 0.6)).toBe(true);
    expect(loud.some((v) => v > 0.2 && v < 0.6)).toBe(true);
  });
});
