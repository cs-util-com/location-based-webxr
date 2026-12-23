import { describe, expect, it } from "vitest";

import { Heap } from "./heap";
import { type Box, fall } from "./page-balls";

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

  it("adds only the new balls the next time", () => {
    const heap = new Heap(360, 230);
    heap.fill(3, true);
    heap.fill(5, true);
    heap.fill(5, true);
    expect(heap.balls).toHaveLength(5);
  });
});

describe("fall", () => {
  const word: Box = { x0: 0, x1: 200, y0: 300, y1: 340 };

  it("bounces on a word and then leaves it", () => {
    const ball = { x: 100, y: 0, vx: 0, vy: 0, r: 10, turn: 0, spin: 0 };
    let up = false;
    for (let t = 0; t < 20 && ball.y < 1000; t += 1 / 120) {
      fall(ball, 1 / 120, [word]);
      up ||= ball.vy < -50;
    }
    expect(up).toBe(true);
    expect(ball.y).toBeGreaterThan(340);
  });
});
