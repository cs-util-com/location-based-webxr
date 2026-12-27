/**
 * Why these tests matter: a raised arm with a torch is as high as the head.
 * What is taken for the head bends with it, so a line in the wrong place
 * kinks the torch, or leaves an ear behind on the shoulders.
 */
import { describe, expect, it } from "vitest";
import {
  drawn,
  oval,
  person,
  rect,
  torchBearer,
  type RaisedArm,
} from "../checks/character-try-out/test-pictures";
import type { Pixels } from "./figure-picture";
import { headCutOf, type CutLine } from "./head-cut";

/** Pixels of the head on the arm's side of the line, and the other way. */
function wrongSide(figure: ReturnType<typeof torchBearer>, side: 1 | -1) {
  const { picture, layout, head, arm } = figure;
  const cut = headCutOf([picture], layout);
  const line = cut?.[side > 0 ? "right" : "left"];
  if (!line) return null;
  let wrong = 0;
  for (let y = 0; y < layout.neck * picture.height; y++) {
    for (let x = 0; x < picture.width; x++) {
      const isBeside = side > 0 ? x >= line.at(y) : x < line.at(y);
      if (head(x, y) && !arm(x, y) && isBeside) wrong += 1;
      if (arm(x, y) && !head(x, y) && !isBeside) wrong += 1;
    }
  }
  return wrong;
}

const PLAIN: RaisedArm = { headPart: 0.15, side: 1, gap: 0.03, over: 0.06 };

describe("the cut between a head and a raised arm", () => {
  const all = ([1, -1] as const).flatMap((side) =>
    [0.12, 0.15, 0.3, 0.45].flatMap((headPart) =>
      [0.012, 0.03, 0.12].flatMap((gap) =>
        [-0.05, 0.02, 0.12].map((over) => ({ side, headPart, gap, over })),
      ),
    ),
  );
  it.each(all)("is clean: $side $headPart $gap $over", (one) => {
    expect(wrongSide(torchBearer(one), one.side)).toBe(0);
  });

  it("is only on the arm's side", () => {
    const { picture, layout } = torchBearer(PLAIN);
    const cut = headCutOf([picture], layout)!;
    expect(cut.left).toBeNull();
    expect(cut.right).not.toBeNull();
  });

  it("keeps the brim of a hat with the head, over a lower hand", () => {
    // Why this test matters: the line has to get out from between the hand
    // and the brim above it.
    const figure = torchBearer({ ...PLAIN, over: -0.1, brim: 0.05 });
    expect(wrongSide(figure, 1)).toBe(0);
  });

  it("goes through where a brim touches the arm, and nowhere else", () => {
    const figure = torchBearer({ ...PLAIN, brim: 0.03 });
    expect(wrongSide(figure, 1)).toBeLessThan(20);
  });

  it("gives the head an outline without the arm", () => {
    const { picture, layout } = torchBearer(PLAIN);
    const { outline } = headCutOf([picture], layout)!;
    const { mid, half } = outline(picture.height * (0.16 + 0.8 * 0.075));
    expect(Math.abs(mid)).toBeLessThan(1);
    expect(half).toBeCloseTo(0.45 * 0.15 * 0.8 * picture.height, -0.5);
  });

  it("holds for an arm that swings while it talks", () => {
    // Why this test matters: the pictures of a mouth share one grid. A line
    // from the first alone would cut the arm of another in two.
    const [near, far] = [0.02, 0.05].map((gap) =>
      torchBearer({ ...PLAIN, gap }),
    ) as [ReturnType<typeof torchBearer>, ReturnType<typeof torchBearer>];
    const line = headCutOf([far.picture, near.picture], far.layout)!.right!;
    for (let y = 0; y < far.layout.neck * far.picture.height; y++) {
      expect(near.arm(line.at(y), y) || near.head(line.at(y), y)).toBe(
        near.head(line.at(y), y) ||
          (near.arm(line.at(y), y) && !near.arm(line.at(y) - 1, y)),
      );
    }
  });

  it("stops where neck and shoulder meet", () => {
    const { picture, layout } = torchBearer(PLAIN);
    const { right } = headCutOf([picture], layout)! as { right: CutLine };
    const at = right.at(1e9);
    const isSolid = (y: number): boolean =>
      picture.data[(y * picture.width + at) * 4 + 3]! > 127;
    expect(isSolid(right.tip)).toBe(false);
    expect(isSolid(right.tip + 1)).toBe(true);
  });

  it("is there for a tail as well", () => {
    const tail = drawn(200, 400, [
      oval(80, 90, 30, 40),
      rect(70, 120, 20, 40),
      rect(40, 150, 80, 230),
      oval(150, 180, 18, 130),
      rect(110, 280, 40, 20),
    ]);
    const cut = headCutOf([tail], {
      crownTop: 0.125,
      neck: 0.35,
      neckX: -0.05,
    })!;
    expect(cut.left).toBeNull();
    for (const y of [60, 100, 140]) {
      expect(cut.right!.at(y)).toBeGreaterThan(108);
      expect(cut.right!.at(y)).toBeLessThan(136);
    }
  });
});

describe("a head without a cut", () => {
  const none = (picture: Pixels, neck: number) =>
    headCutOf([picture], { crownTop: 0.05, neck });

  it("has nothing beside it", () => {
    const { picture, neck } = person({ headPart: 0.25, wide: 1.3 });
    expect(none(picture, neck)).toBeNull();
  });

  it("keeps what hangs from it: plaits, long ears", () => {
    // Why this test matters: they pass the neck as an arm does. Cut off,
    // they would stay on the shoulders while the head turns.
    const plaits = drawn(200, 400, [
      oval(100, 90, 50, 60),
      rect(88, 140, 24, 30),
      rect(40, 90, 14, 110),
      rect(146, 90, 14, 110),
      rect(50, 165, 100, 215),
    ]);
    expect(none(plaits, 0.385)).toBeNull();
  });

  it("is one with an arm that lies along all of it", () => {
    const { picture, layout } = torchBearer({
      ...{ ...PLAIN, headPart: 0.45 },
      gap: -0.08,
    });
    expect(headCutOf([picture], layout)).toBeNull();
  });
});
