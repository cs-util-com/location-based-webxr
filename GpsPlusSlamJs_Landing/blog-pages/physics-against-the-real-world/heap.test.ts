import { describe, expect, it } from "vitest";

import { Heap } from "./heap";
import { type Box, drop, fall, pageBall } from "./page-balls";

// Why these tests matter: every lost ball of the first scene has to turn up in
// the box and stay in it, and one that lands on a headline must not lie there
// for ever, or the page would be drawn without end.

describe("Heap", () => {
  it("holds every ball inside its walls once they have fallen", () => {
    const heap = new Heap(360, 230);
    heap.fill(20, true);
    expect(heap.balls).toHaveLength(20);
    for (const { x, y } of heap.balls) {
      expect(x).toBeGreaterThanOrEqual(heap.r);
      expect(x).toBeLessThanOrEqual(360 - heap.r);
      expect(y).toBeLessThanOrEqual(230 - heap.r);
    }
  });

  it("comes to rest, and wakes up when it is kicked", () => {
    const heap = new Heap(360, 230);
    heap.fill(5, false);
    let steps = 0;
    while (heap.advance(1 / 60) && steps < 3000) {
      steps++;
    }
    expect(steps).toBeLessThan(3000);
    heap.kick(180, 230);
    expect(heap.advance(1 / 60)).toBe(true);
  });

  // A stacked ball never loses all its speed, so speed is no sign of rest.
  it.each(
    [320, 600, 1000].flatMap((w) => [20, 60].map((n) => [n, w] as const)),
  )("comes to rest with %i balls in a box %i pixels wide", (n, w) => {
    const secondsToRest = (heap: Heap): number => {
      let frames = 1;
      while (heap.advance(1 / 60) && frames < 3600) {
        frames++;
      }
      return frames / 60;
    };
    const heap = new Heap(w, 230);
    heap.fill(n, false);
    expect(secondsToRest(heap)).toBeLessThan(20);
    // It rests with every ball in the box, not while some still fall.
    expect(Math.min(...heap.balls.map((b) => b.y))).toBeGreaterThan(-heap.r);
    heap.kick(w / 2, 230);
    expect(heap.advance(1 / 60)).toBe(true);
    expect(secondsToRest(heap)).toBeLessThan(20);
  });

  it("adds only the new balls the next time", () => {
    const heap = new Heap(360, 230);
    heap.fill(3, true);
    heap.fill(5, true);
    heap.fill(5, true);
    expect(heap.balls).toHaveLength(5);
  });
});

describe("drop", () => {
  // Two words side by side are a trap: a ball can lie in the gap between them.
  it("lets no ball stay between two words, whatever the gap", () => {
    const stuck: string[] = [];
    for (let gap = 0; gap <= 40; gap++) {
      for (const [side, vx] of [
        [0, 0],
        [-3, 0],
        [4, 60],
        [-30, 150],
        [60, -150],
      ] as const) {
        const words: Box[] = [
          { x0: 0, x1: 200, y0: 300, y1: 340 },
          { x0: 200 + gap, x1: 400 + gap, y0: 300, y1: 340 },
        ];
        const ball = pageBall({
          x: 200 + gap / 2 + side,
          y: 200,
          vx,
          vy: 300,
          r: 12,
        });
        let t = 0;
        while (ball.y < 1000 && t < 14) {
          drop(ball, 1 / 120, words);
          t += 1 / 120;
        }
        if (ball.y < 1000) {
          stuck.push(`gap ${gap}, ${side} beside its middle, speed ${vx}`);
        }
      }
    }
    expect(stuck).toEqual([]);
  });
});

describe("fall", () => {
  const word: Box = { x0: 0, x1: 200, y0: 300, y1: 340 };

  it("bounces on a word and then leaves it", () => {
    const ball = pageBall({ x: 100, y: 0, vx: 0, vy: 0, r: 10 });
    let up = false;
    for (let t = 0; t < 20 && ball.y < 1000; t += 1 / 120) {
      fall(ball, 1 / 120, [word]);
      up ||= ball.vy < -50;
    }
    expect(up).toBe(true);
    expect(ball.y).toBeGreaterThan(340);
  });
});
