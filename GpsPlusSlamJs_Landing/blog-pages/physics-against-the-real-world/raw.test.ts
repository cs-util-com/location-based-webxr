import { describe, expect, it } from "vitest";

import { aim, type Contact, newBall, RADIUS, STEP, stepBall } from "./physics";
import { RawSurface } from "./raw";
import type { Vec3 } from "./room";
import { RoomView } from "./stage";

// Why this test matters: the scene shows a ball that finds no rest on a mesh
// made from single depth pictures. If the surface let it lie still, or lost it
// at once, the comparison with the cubes would show nothing.

/** The view of one half of the scene on a phone. */
function look(): RawSurface {
  const view = new RoomView({ capacity: 1 });
  view.frame(
    { at: [-0.12, 0.62, -0.9], w: 1.02, h: 1.5, pitch: 0.42, yaw: 0.12 },
    0.42,
  );
  const raw = new RawSurface();
  raw.look(view.eye, (u, v) => view.ray(u, v));
  return raw;
}

describe("RawSurface", () => {
  it("moves with every depth picture, by centimetres only", () => {
    const raw = look();
    const before = raw.corner(700);
    raw.refresh();
    const after = raw.corner(700);
    const way = Math.hypot(...before.map((v, k) => v - after[k]!));
    expect(way).toBeGreaterThan(0);
    expect(way).toBeLessThan(0.15);
  });

  it("carries a ball for seconds without ever letting it sleep", () => {
    const raw = look();
    const from: Vec3 = [0.2, 1.7, 1.2];
    const ball = newBall(from, aim(from, [-0.05, 0.6, -0.92], 0.6), 0.3, 16);
    const touch: Contact = { n: [0, 1, 0], depth: 0 };
    for (let i = 0; i < 3 / STEP; i++) {
      if (i % 16 === 0) {
        raw.refresh();
        if (ball.hits && raw.contact(ball.p, RADIUS, touch)) {
          ball.v[1] = Math.max(ball.v[1], Math.min(touch.depth * 48, 1.4));
        }
      }
      stepBall(ball, raw);
    }
    expect(ball.asleep).toBe(false);
    expect(ball.hits).toBeGreaterThan(3);
    expect(ball.p[1]).toBeGreaterThan(0.3);
  });
});
