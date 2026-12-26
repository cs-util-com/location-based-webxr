// What the outline of a picture says about a figure, on pixels made in code.
import { describe, expect, it } from "vitest";

import { backgroundOf, backOf, boxOf, findHead, headAt, withoutPlain } from "./outline.js";
import { HEIGHT, OUTLINES, outlinePixels } from "./outlines.js";

const SCALE = 0.5;
/** Whose neck it gets wrong. They are named, not left out: they are why the
 *  neck can be pulled by hand. */
const WRONG = ["long-hair", "dog", "small-head", "knight"];
const found = new Map(OUTLINES.map((o) => [o.id, findHead(outlinePixels(o, { scale: SCALE }))]));

/** A picture whose pixel (x, y) has the colour `at(x, y)`, or is clear. */
function picture(width, height, at) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = at(x, y);
      if (colour) data.set([...colour, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

describe("findHead", () => {
  // Why this test matters: a cut in the wrong row is the first thing a person
  // sees of their figure.
  it("cuts at the neck of 28 of 32 outlines", () => {
    const wrong = OUTLINES.filter((o) => {
      const row = found.get(o.id).neck / SCALE;
      return row < o.neck[0] || row > o.neck[1];
    });
    expect(OUTLINES).toHaveLength(32);
    expect(wrong.map((o) => o.id)).toEqual(WRONG);
  });

  // Why this test matters: raised hands and a staff reach higher than the
  // head, and what is above the neck must be the head alone.
  it("finds the top of the head, not of a hand, an ear or a staff beside it", () => {
    for (const o of OUTLINES) {
      expect(Math.abs(found.get(o.id).crown / SCALE - o.crown), o.id).toBeLessThan(10);
    }
  });

  // Why this test matters: a head that was painted or cut apart from its body
  // by one row of pixels lost all that is above it, and with it its neck.
  it("sees a head over a row of nothing", () => {
    const image = outlinePixels(OUTLINES[0], { scale: SCALE });
    image.data.fill(0, image.width * 4 * 96, image.width * 4 * 97);
    expect(Math.abs(findHead(image).neck - found.get("plain").neck)).toBeLessThan(6);
    expect(findHead(image).crown).toBe(found.get("plain").crown);
  });

  // Why this test matters: the page asks for help only when it has to guess.
  it("says so when it saw no neck", () => {
    const unsure = OUTLINES.filter((o) => found.get(o.id).sure !== "neck").map((o) => o.id);
    // The beard lies over the neck; its shoulders still give the right row.
    expect(unsure).toEqual(["long-hair", "ghost", "beard", "penguin"]);
    expect(findHead(picture(9, 9, () => null)).sure).toBe("none");
  });

  // Why this test matters: a head that opens at the eyes looks broken.
  it("puts the mouth near the drawn one wherever the neck was right", () => {
    for (const o of OUTLINES.filter((x) => !x.isNeckless && !WRONG.includes(x.id))) {
      expect(Math.abs(found.get(o.id).mouth / SCALE - o.mouth), o.id).toBeLessThan(0.045 * HEIGHT);
    }
  });
});

describe("headAt", () => {
  // Why this test matters: this is how a person puts a wrong neck right.
  it("takes the row a person chose, and the head above it", () => {
    const o = OUTLINES.find(({ id }) => id === "small-head");
    const head = headAt(outlinePixels(o, { scale: SCALE }), 100 * SCALE, 200 * SCALE);
    expect(head).toMatchObject({ sure: "neck", neck: 50 });
    expect(Math.abs(head.crown / SCALE - o.crown)).toBeLessThan(10);
    expect(head.right - head.left).toBeLessThanOrEqual(40);
  });
});

describe("the background", () => {
  const isFigure = (x, y) => x > 12 && x < 28 && y > 8;
  const red = [200, 40, 40];

  // Why this test matters: with a background the "figure" is the whole photo,
  // and each kind has other advice.
  it("tells none, an even one and a photo's apart", () => {
    expect(backgroundOf(picture(40, 60, (x, y) => (isFigure(x, y) ? red : null)))).toEqual({ kind: "none" });
    expect(backgroundOf(picture(40, 60, (x, y) => (isFigure(x, y) ? red : [250, 250 - (x % 5), 250])))).toMatchObject({ kind: "plain" });
    expect(backgroundOf(picture(40, 60, (x, y) => (isFigure(x, y) ? red : [x * 6, y * 4, 90])))).toEqual({ kind: "busy" });
  });

  // Why this test matters: a white shirt or eye must not become a hole.
  it("takes an even one away and leaves the same colour inside the figure", () => {
    const image = picture(40, 60, (x, y) => (isFigure(x, y) && !(x === 20 && y === 30) ? red : [255, 255, 255]));
    const cut = withoutPlain(image, [255, 255, 255]);
    const alpha = (x, y) => cut.data[(y * 40 + x) * 4 + 3];
    expect([alpha(0, 0), alpha(39, 59), alpha(20, 30), alpha(20, 40)]).toEqual([0, 0, 255, 255]);
    expect(boxOf(cut)).toEqual({ x: 13, y: 9, w: 15, h: 51 });
    expect(boxOf(picture(4, 4, () => null))).toBeNull();
  });
});

describe("backOf", () => {
  // Why this test matters: from behind nobody has a face.
  it("carries the outline's colour over the face", () => {
    const back = backOf(picture(100, 200, (x) => (x < 10 || x > 89 ? null : x > 40 && x < 60 ? [255, 0, 0] : [20, 90, 160])));
    const o = (100 * 100 + 50) * 4;
    expect([...back.data.slice(o, o + 4)]).toEqual([20, 90, 160, 255]);
    expect(back.data[(100 * 100 + 5) * 4 + 3]).toBe(0);
  });

  // Why this test matters: with an arm beside it the head's rows took the
  // sleeve's colour, and the figure had a blue head from behind.
  it("does not carry the colour of an arm to the head beside it", () => {
    const [hair, sleeve] = [[90, 60, 40], [40, 90, 200]];
    const back = backOf(
      picture(200, 200, (x) => (x >= 80 && x < 120 ? hair : (x >= 20 && x < 50) || (x >= 150 && x < 180) ? sleeve : null)),
    );
    const o = (100 * 200 + 100) * 4;
    expect([...back.data.slice(o, o + 3)]).toEqual(hair);
  });
});
