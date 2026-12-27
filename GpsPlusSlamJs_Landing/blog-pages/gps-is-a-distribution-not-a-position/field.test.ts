import { describe, expect, it } from "vitest";

import { Field, roomFor, type FieldState } from "./field";
import { dist, V } from "./geometry";
import { easeOver } from "./story";

// Why these tests matter: the field of pins is what the page is about. It must
// stand around the reported point, highest there, and must never hide the
// person the reader drags.

const STATE: FieldState = {
  dot: V(46, 54),
  sigma: 3.2,
  bloom: 1,
  cloud: 1,
  me: V(80, 80),
  enlarged: 1.5,
};
function play(field: Field, change: Partial<FieldState>): Field {
  for (let i = 0; i < 90; i++) {
    field.step({ ...STATE, ...change }, easeOver(1 / 30));
  }
  return field;
}

describe("Field", () => {
  it("raises the highest pins at the reported point, only dots far out", () => {
    const { up } = play(new Field(), {});
    const tallest = [...up].sort((a, b) => b.h - a.h).slice(0, 10);
    expect(tallest.every((q) => dist(q, STATE.dot) < STATE.sigma)).toBe(true);
    const outside = up.filter((q) => dist(q, STATE.dot) > STATE.sigma * 2.5);
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((q) => q.h < 0.01)).toBe(true);
  });

  it("is empty before it opens and after a scene took it away", () => {
    const field = play(new Field(), { bloom: 0 });
    expect(field.up).toHaveLength(0);
    expect(play(field, {}).up.length).toBeGreaterThan(100);
    expect(play(field, { cloud: 0 }).up).toHaveLength(0);
  });

  it("leaves the person's own spot free", () => {
    const me = V(47, 55);
    const { up } = play(new Field(), { me });
    expect(up.filter((q) => dist(q, me) < 1.3)).toHaveLength(0);
  });
});

describe("roomFor", () => {
  it("lets pins stand full height behind the person, not in front", () => {
    const me = V(50, 50);
    // North-east lies straight behind in the picture, south-west in front.
    expect(roomFor(V(52, 48), 3, me, 1)).toBe(3);
    expect(roomFor(V(48.5, 51.5), 3, me, 1)).toBeLessThan(3);
    expect(roomFor(me, 3, me, 1)).toBe(0);
  });
});
