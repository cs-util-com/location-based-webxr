/**
 * Why these tests matter: the person walks around the ghosts of a scene and
 * taps where they fit. Ghosts that tremble cannot be judged, and ones that
 * slide through the air when the ring jumps from the floor to a table are
 * seen where nobody can put them.
 */
import { Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createStageAim, stageAt } from "./stage-aim";

const FRAME_S = 1 / 30;
const PERSON = new Vector3(0, 1.5, 2);
const at = (x: number, y = 0, z = 0) => new Vector3(x, y, z);

/** An aim that has seen the ring at `ring` for a second. */
function settled(ring = at(0)) {
  const aim = createStageAim();
  for (let i = 0; i < 30; i++) aim.follow(ring, PERSON, FRAME_S);
  return aim;
}

describe("where a stage lies", () => {
  it("has the middle of the play on the ring, and +z towards the person", () => {
    const stage = stageAt(at(2, -0.1, -3), Math.PI / 2, [3, 1]);
    const middle = new Vector3(3, 0, 1).applyMatrix4(stage);
    expect(middle.distanceTo(at(2, -0.1, -3))).toBeLessThan(1e-9);
    const ahead = new Vector3(3, 0, 2).applyMatrix4(stage);
    expect(ahead.distanceTo(at(3, -0.1, -3))).toBeLessThan(1e-9);
  });
});

describe("following the ring", () => {
  it("is there at once when the ring is seen for the first time", () => {
    const { spot, yaw } = createStageAim().follow(at(1), at(3), FRAME_S);
    expect(spot).toEqual(at(1));
    expect(yaw).toBeCloseTo(Math.PI / 2, 9);
  });

  it("trembles much less than the ring", () => {
    const aim = settled();
    let ring = 0;
    let ghosts = 0;
    let before = 0;
    for (let i = 0; i < 60; i++) {
      const x = i % 2 === 0 ? 0.005 : -0.005;
      const { spot } = aim.follow(at(x), PERSON, FRAME_S);
      ring += 0.01;
      ghosts += Math.abs(spot.x - before);
      before = spot.x;
    }
    expect(ghosts).toBeLessThan(ring / 4);
  });

  it("arrives where the ring rests, at any frame rate", () => {
    for (const dt of [1 / 60, 1 / 30, 0.1, 1]) {
      const aim = settled();
      let spot = at(0);
      for (let t = 0; t < 1; t += dt)
        ({ spot } = aim.follow(at(0.1), PERSON, dt));
      expect(spot.x, `${dt}`).toBeCloseTo(0.1, 3);
    }
  });

  // Why: the ring lies on whatever the middle of the picture meets. Between
  // the floor and a table there is nothing.
  it.each([
    ["onto a table", at(0.1, 0.7)],
    ["a little up", at(0, 0.08)],
    ["across the room", at(1.5)],
  ])("is there in the same frame when the ring jumps %s", (_, ring) => {
    expect(settled().follow(ring, PERSON, FRAME_S).spot).toEqual(ring);
  });

  it("turns the short way round with the person", () => {
    const aim = createStageAim();
    const from = Math.PI - 0.1;
    const around = (yaw: number) =>
      at(2 * Math.sin(yaw), 1.5, 2 * Math.cos(yaw));
    aim.follow(at(0), around(from), FRAME_S);
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) {
      seen.push(aim.follow(at(0), around(-from), FRAME_S).yaw);
    }
    // Never past the front of the ring.
    for (const yaw of seen) expect(Math.cos(yaw)).toBeLessThan(-0.99);
    expect(Math.sin(seen.at(-1)!)).toBeCloseTo(Math.sin(-from), 3);
  });

  it("keeps its turn while the person stands on the ring", () => {
    const aim = createStageAim();
    const { yaw } = aim.follow(at(0), at(2, 1.5), FRAME_S);
    for (const x of [0.04, -0.04]) {
      expect(aim.follow(at(0), at(x, 1.5), FRAME_S).yaw).toBeCloseTo(yaw, 9);
    }
    // Also when the ring was gone in between.
    aim.drop();
    expect(aim.follow(at(1), at(1.01, 1.5), FRAME_S).yaw).toBeCloseTo(yaw, 9);
    // And for somebody who stood there from the first moment on.
    const first = createStageAim().follow(at(0), at(0.01, 1.5), FRAME_S);
    expect(first.yaw).toBe(0);
  });
});

it("stays where it is in the room when the phone's coordinates move", () => {
  const aim = settled(at(1, -0.2, 0.5));
  const before = aim.follow(at(1, -0.2, 0.5), PERSON, FRAME_S);
  const turn = new Quaternion().setFromAxisAngle(at(0, 1), -0.7);
  const back = new Matrix4().compose(at(4, 0.3, 1), turn, at(1, 1, 1));
  const after = aim.moveBy(back)!;
  const was = stageAt(before.spot, before.yaw, [2, 1]);
  const is = stageAt(after.spot, after.yaw, [2, 1]);
  back
    .multiply(was)
    .elements.forEach((v, i) => expect(is.elements[i]).toBeCloseTo(v, 9));
  // It goes on from there and not from the old place.
  const spot = at(1, -0.2, 0.5).applyMatrix4(back.multiply(was.invert()));
  const next = aim.follow(spot, PERSON.clone().applyMatrix4(back), FRAME_S);
  expect(next.spot.distanceTo(after.spot)).toBeLessThan(1e-9);
});
