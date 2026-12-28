// Why these tests matter: the page explains itself only by what the part under
// the finger does. A part that turns the wrong way, or a pin that drags another
// one along, and nobody finds out what was wrong with the guess.
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { groundOf } from "../theater-skeleton-shared/ground.js";
import { partsOf } from "../theater-skeleton-shared/parts.js";
import { pointsOf } from "../theater-skeleton-shared/skeleton.js";
import { heldBack, movedTo, partAt, PARTS, swing, turnOf } from "./grab.js";

const SIZE = 200;
const BOXES = [[80, 5, 40, 40], [92, 45, 16, 8], [70, 53, 60, 65], [72, 118, 22, 80], [106, 118, 22, 80], [48, 55, 24, 10], [48, 65, 12, 60], [128, 55, 24, 10], [140, 65, 12, 60]];
function groundFrom(boxes) {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (const [x, y, w, h] of boxes) for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) data[(r * SIZE + c) * 4 + 3] = 255;
  return groundOf({ data, width: SIZE, height: SIZE });
}
const at = (x, y) => [(x - SIZE / 2) / SIZE, y / SIZE];
const SKELETON = {
  version: 1,
  points: { neck: at(100, 49), crown: at(100, 5), shoulderR: at(76, 62), shoulderL: at(124, 62), handR: at(54, 120), handL: at(146, 120), crotch: at(100, 118), footR: at(83, 190), footL: at(117, 190) },
  limbs: { armR: { swings: true, front: true }, armL: { swings: false, front: true }, legR: { swings: true, front: false }, legL: { swings: true, front: false } },
  sure: { neck: 0.5, crotch: 0.5 },
};

describe("a finger on the puppet", () => {
  const found = (boxes, x, y, reach = 0.05) => {
    const ground = groundFrom(boxes);
    const points = pointsOf(SKELETON, ground);
    return partAt(ground, partsOf(ground, points, SKELETON.limbs), points, at(x, y), reach);
  };
  it("finds the part it is on, a taped one too, and the nearest one beside it", () => {
    expect(["head", "armR", "armL", "legR", "legL", "body"]).toEqual([[100, 20], [54, 100], [146, 100], [83, 170], [117, 170], [100, 90]].map(([x, y]) => found(BOXES, x, y)));
    expect(found(BOXES, 43, 100)).toBe("armR");
    expect(found(BOXES, 20, 20)).toBeNull();
  });
  it("takes the hem of a robe for the leg on that side", () => {
    const robe = [...BOXES.slice(0, 3), [65, 118, 70, 80]];
    expect([found(robe, 80, 180), found(robe, 120, 180), found(robe, 100, 80)]).toEqual(["legR", "legL", "body"]);
  });
});

describe("a pulled part", () => {
  it("turns with the finger: a hand on the left goes up to the right turn", () => {
    // Down to the picture's right is a turn to the left, as angles are counted.
    expect(turnOf([0, 0], [0, 1], [1, 0])).toBeCloseTo(Math.PI / 2, 9);
    expect(turnOf([0, 0], [-1, 0.01], [-1, -0.01])).toBeCloseTo(-0.02, 4);
  });
  it("follows one to one at first, never passes its end and never turns back", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 3, noNaN: true }), fc.double({ min: 0, max: 0.1, noNaN: true }), (turn, more) => {
        const held = heldBack(turn, 1);
        expect(heldBack(0.7 * (turn / 3), 1)).toBe(0.7 * (turn / 3));
        expect(held).toBeLessThanOrEqual(1);
        expect(heldBack(turn + more, 1)).toBeGreaterThanOrEqual(held);
        expect(heldBack(-turn, 1)).toBeCloseTo(-held, 12);
      }),
    );
  });
  it("swings over to the other side when let go, and comes to rest", () => {
    let state = { angle: 0.8, speed: 0 };
    let least = 0;
    for (let n = 0; n < 180; n++) {
      state = swing(state, 1 / 60);
      least = Math.min(least, state.angle);
    }
    expect(least).toBeLessThan(-0.2);
    expect(state).toEqual({ angle: 0, speed: 0 });
  });
});

describe("a moved pin", () => {
  const all = pointsOf(SKELETON, groundFrom(BOXES));
  it("moves alone, and stays on the picture", () => {
    for (const { pin, end } of Object.values(PARTS)) {
      for (const name of [pin, end]) {
        const to = [all[name][0] + 0.02, all[name][1] - 0.03];
        const next = pointsOf(movedTo(SKELETON, all, name, to, 0.5), groundFrom(BOXES));
        for (const other of Object.values(PARTS).flatMap((p) => [p.pin, p.end])) {
          const wanted = other === name ? [to[0], Math.max(0, to[1])] : all[other];
          expect(next[other][0]).toBeCloseTo(wanted[0], 9);
          expect(next[other][1]).toBeCloseTo(wanted[1], 9);
        }
      }
    }
    expect(movedTo(SKELETON, all, "handR", [-3, 7], 0.5).points.handR).toEqual([-0.5, 1]);
  });
  it("of a leg takes the place where the legs part along, and a head keeps its height", () => {
    const { crotch } = movedTo(SKELETON, all, "hipR", [all.hipR[0], all.hipR[1] - 0.1], 0.5).points;
    expect(crotch[1]).toBeCloseTo(all.crotch[1] - 0.05, 9);
    expect(movedTo(SKELETON, all, "neck", [0, 0], 0.5).points.neck[1]).toBeGreaterThan(all.crown[1]);
  });
});
