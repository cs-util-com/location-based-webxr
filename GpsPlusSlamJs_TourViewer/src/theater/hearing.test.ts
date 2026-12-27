/**
 * Why these tests matter: on a phone's own speaker these numbers are the
 * only way to hear a direction. A sign or an order the wrong way round makes
 * the voice brighter behind its speaker, and nobody could tell it from a
 * setting chosen badly.
 */
import { describe, expect, it } from "vitest";
import { hearingOf, OPEN_HZ, SOUND_SETTINGS, soundSettingOf } from "./hearing";

const { a, b, c } = SOUND_SETTINGS;
const front = { distanceM: 1.5, offVoiceDeg: 0, turnedDeg: 0 };
const db = (gain: number): number => 20 * Math.log10(gain);

describe("the sound setting of the address", () => {
  it.each([
    ["?sound=a", a],
    ["?sound=b", b],
    ["?sound=c", c],
    ["?check=tone&sound=c", c],
    ["", b],
    ["?sound=", b],
    ["?sound=toString", b],
  ])("%s", (search, setting) => {
    expect(soundSettingOf(search)).toBe(setting);
  });
});

describe("setting a, the baseline", () => {
  // The numbers a PannerNode gives for a cone of 90 to 240 degrees with a
  // quarter behind, and for an inverse distance from 1 m on.
  it.each([
    [{ ...front, distanceM: 0.2 }, 1],
    [{ ...front, distanceM: 1 }, 1],
    [{ ...front, distanceM: 4 }, 0.25],
    [{ ...front, distanceM: 1, offVoiceDeg: 45 }, 1],
    [{ ...front, distanceM: 1, offVoiceDeg: 82.5 }, 0.625],
    [{ ...front, distanceM: 1, offVoiceDeg: 180 }, 0.25],
    [{ ...front, distanceM: 1, turnedDeg: 180 }, 1],
  ])("%o", (from, gain) => {
    expect(hearingOf(a, from).gain).toBeCloseTo(gain);
    expect(hearingOf(a, from).cutoffHz).toBe(OPEN_HZ);
  });
});

describe.each([
  ["b", b],
  ["c", c],
])("setting %s", (_, setting) => {
  it("is quieter and duller behind the figure", () => {
    const behind = hearingOf(setting, { ...front, offVoiceDeg: 180 });
    const before = hearingOf(setting, front);
    expect(db(behind.gain)).toBeLessThan(db(before.gain) - 10);
    expect(behind.cutoffHz).toBeLessThan(before.cutoffHz / 4);
  });

  it("is quieter and duller for ears turned away", () => {
    const away = hearingOf(setting, { ...front, turnedDeg: 180 });
    const towards = hearingOf(setting, front);
    expect(away.gain).toBeLessThan(towards.gain);
    expect(away.cutoffHz).toBeLessThan(towards.cutoffHz / 3);
  });

  it("gets louder also within one metre", () => {
    const at = (distanceM: number) =>
      db(hearingOf(setting, { ...front, distanceM }).gain);
    expect(at(0.5)).toBeGreaterThan(at(1) + 5);
  });

  // The person starts to listen where they spoke: within the figure. There
  // one step of a few centimetres leads from its front to its back.
  it("has no front and back within the figure", () => {
    const inside = { ...front, distanceM: 0 };
    expect(hearingOf(setting, { ...inside, offVoiceDeg: 180 })).toEqual(
      hearingOf(setting, inside),
    );
  });
});

describe("from the baseline to the strongest setting", () => {
  it("every effect grows", () => {
    const drop = (from: object) =>
      [a, b, c].map((s) => {
        const near = hearingOf(s, front);
        const far = hearingOf(s, { ...front, ...from });
        return [near.gain / far.gain, near.cutoffHz / far.cutoffHz];
      });
    for (const from of [{ offVoiceDeg: 180 }, { turnedDeg: 180 }]) {
      const [inA, inB, inC] = drop(from);
      for (const i of [0, 1]) {
        expect(inB![i]).toBeGreaterThan(inA![i]!);
        expect(inC![i]).toBeGreaterThan(inB![i]!);
      }
    }
    expect(b.side).toBeGreaterThan(a.side);
    expect(c.side).toBeGreaterThan(b.side);
  });
});
