/**
 * Why these tests matter: the person looks for the words of a character on
 * the strip. A pause that is drawn like speech, or a word that is drawn
 * beside where it is heard, sends the play head to the wrong place.
 */
import { describe, expect, it } from "vitest";
import { MOST_STEPS, soundShape } from "./sound-shape";

/** What is drawn at the second `t` of a take of `lengthS`: 0 for the lowest
 *  place in the block, 1 for all of its height. */
function heightAt(
  { path, width }: ReturnType<typeof soundShape>,
  t: number,
  lengthS: number,
): number {
  const tops = [...path.matchAll(/V(\d+)H\d+/g)].map(([, y]) => Number(y));
  expect(tops).toHaveLength(width);
  return 1 - tops[Math.floor((t / lengthS) * width)]! / 100;
}
/** Says something from second 2 on, and again from 6 to 7, half as loud. */
const talk = (t: number): number =>
  t >= 2 && t < 4 ? 1 : t >= 6 && t < 7 ? 0.5 : 0.05;

describe("the shape of a sound", () => {
  it("is high where it is loud, and one flat line in every pause", () => {
    const shape = soundShape(talk, 10);
    const at = (t: number) => heightAt(shape, t, 10);
    const pauses = [0.5, 1.5, 4.5, 5.5, 7.5, 9.5].map(at);
    expect(new Set(pauses).size).toBe(1);
    // It is seen: silence is not the same as a sound nobody knows.
    expect(pauses[0]).toBeGreaterThan(0);
    expect(pauses[0]).toBeLessThan(0.1);
    expect(at(3)).toBe(1);
    expect(at(6.5)).toBeGreaterThan(0.4);
    expect(at(6.5)).toBeLessThan(0.6);
  });

  it("ends where its take was cut", () => {
    expect(heightAt(soundShape(talk, 3), 2.5, 3)).toBe(1);
  });

  // Why: three takes of three minutes are drawn at once, and a pause of a
  // second in them is one that a person hears.
  it("stays small for a long take, and keeps its pauses", () => {
    const longS = 180;
    const speech = (t: number) => (t % 6 < 4.5 ? 0.8 : 0);
    const shape = soundShape(speech, longS);
    expect(shape.width).toBe(MOST_STEPS);
    expect(shape.path.length).toBeLessThan(4000);
    for (let t = 0; t < longS; t += 6) {
      expect(heightAt(shape, t + 2, longS)).toBeGreaterThan(0.7);
      expect(heightAt(shape, t + 5.2, longS)).toBeLessThan(0.1);
    }
  });

  it("is there for a take without a length", () => {
    expect(soundShape(talk, 0)).toMatchObject({ width: 1 });
  });
});
