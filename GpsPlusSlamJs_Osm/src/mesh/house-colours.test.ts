import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { rgbToLab } from "./cielab.js";
import { calmed, houseColour, houseColourWords } from "./house-colours.js";

const chroma = (rgb: number): number => {
  const { a, b } = rgbToLab(rgb);
  return Math.hypot(a, b);
};
const hue = (rgb: number): number => {
  const { a, b } = rgbToLab(rgb);
  return (Math.atan2(b, a) * 180) / Math.PI;
};
const turn = (one: number, two: number): number => {
  const d = Math.abs(hue(one) - hue(two));
  return Math.min(d, 360 - d);
};

/**
 * WHY THIS FILE MATTERS. One house in screen blue or pure red pulls the eye
 * out of a whole old town, and hundreds of buildings are mapped that way.
 */
describe("colour words as house colours", () => {
  it("gives no word a loud tone", () => {
    // Why: the table exists to be calm; one raw CSS value typed into it would
    // bring the screen colours back for every building with that word.
    for (const [word, tone] of houseColourWords()) {
      expect(chroma(tone), word).toBeLessThan(45);
    }
  });

  it("still tells the words apart by what they mean", () => {
    // Why: muted must not mean beige. A blue house stays the blue one.
    expect(turn(houseColour("blue")!, 0x4488cc)).toBeLessThan(40);
    expect(turn(houseColour("green")!, 0x55aa55)).toBeLessThan(40);
    expect(turn(houseColour("red")!, 0xcc4433)).toBeLessThan(25);
    const l = (word: string): number => rgbToLab(houseColour(word)!).l;
    expect(l("black")).toBeLessThan(l("darkgrey"));
    expect(l("darkgrey")).toBeLessThan(l("grey"));
    expect(l("grey")).toBeLessThan(l("lightgrey"));
    expect(l("lightgrey")).toBeLessThan(l("white"));
  });

  it("reads a word however it is spelled", () => {
    // Why: `light_brown` stands on 89 buildings of one city and is no CSS name.
    const light = houseColour("lightgrey");
    for (const raw of ["light_gray", " LightGray ", "light grey", "light-grey"])
      expect(houseColour(raw), raw).toBe(light);
    expect(houseColour("light_brown")).toBeDefined();
  });

  it("reads the words the plain table lacks, and no nonsense", () => {
    // Why: 1 700 buildings with an unread word took a random house colour.
    for (const word of ["lightyellow", "beige", "maroon", "yellow", "silver"])
      expect(houseColour(word), word).toBeDefined();
    for (const raw of [undefined, "", "multiple", "constructor", "#gggggg"])
      expect(houseColour(raw)).toBeUndefined();
  });
});

describe("calmed", () => {
  const rgb = fc.integer({ min: 0, max: 0xffffff });

  it("leaves plaster, stone and grey exactly as mapped", () => {
    // Why: most mapped colours are careful ones; rounding them through a
    // colour space for nothing would repaint every well mapped city.
    for (const tone of [0x726555, 0xd3cdbf, 0x808080, 0xffffff, 0x000000])
      expect(calmed(tone)).toBe(tone);
  });

  it("never leaves a colour loud, and keeps its lightness", () => {
    // Why: over every colour a mapper can pick, not only those looked at. The
    // slack is what clamping to the screen's colours costs.
    fc.assert(
      fc.property(rgb, (tone) => {
        const calm = calmed(tone);
        expect(chroma(calm)).toBeLessThan(46);
        expect(chroma(calm)).toBeLessThanOrEqual(chroma(tone) + 0.5);
        expect(Math.abs(rgbToLab(calm).l - rgbToLab(tone).l)).toBeLessThan(1);
      }),
    );
  });

  it("keeps the hue of a loud colour", () => {
    // Why: a calmed blue that turned grey or violet would be another house.
    for (const tone of [0xff0000, 0x0000ff, 0xe96b39, 0x1a78ff, 0x258827])
      expect(turn(calmed(tone), tone)).toBeLessThan(4);
  });
});
