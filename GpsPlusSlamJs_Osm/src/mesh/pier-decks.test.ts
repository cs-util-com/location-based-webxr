import { describe, expect, it } from "vitest";

import {
  areaOf,
  BOX,
  FRAME,
  groundOf,
  rectOf,
  trianglesOf,
  wayOf,
} from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { NearDetailBuilder } from "./near-details.js";
import { addPierDecks } from "./pier-decks.js";

/** Water at 2 m, and a bank that climbs from x = 20 on. */
const bank = (x: number): number => 2 + Math.max(0, x - 20) * 0.3;

function decks(features: readonly OsmFeature[], height = (_x: number) => 2) {
  const out = new NearDetailBuilder();
  const drawn = addPierDecks(out, features, {
    frame: FRAME,
    box: BOX,
    groundHeightM: groundOf((x) => height(x)),
  });
  const triangles = trianglesOf(out.build());
  // The boards: level faces that look up, wider than a post's head.
  const boards = triangles.filter(
    ({ up, corners }) =>
      up > 0.05 && corners.every((c) => Math.abs(c.h - corners[0].h) < 1e-4),
  );
  const areaM2 = boards.reduce((sum, { up }) => sum + up / 2, 0);
  return { drawn, triangles, boards, areaM2 };
}

const pier = (more: Record<string, string> = {}) => ({
  man_made: "pier",
  ...more,
});
const line = (more: Record<string, string> = {}) =>
  wayOf(1, pier(more), [
    [0, 0],
    [30, 0],
    [30, 20],
  ]);

describe("addPierDecks", () => {
  // Why this test matters: two thirds of the jetties in 40 city centres are
  // mapped as a line only, and nothing at all was drawn for them.
  it("lays a deck along a line, as wide as the map says", () => {
    const usual = decks([line()]);
    expect(usual.drawn).toBe(1);
    expect(usual.areaM2).toBeGreaterThan(96);
    expect(usual.areaM2).toBeLessThan(106);
    expect(decks([line({ width: "4" })]).areaM2).toBeGreaterThan(190);
  });

  // Why this test matters: boards that leave gaps or lie outside the mapped
  // outline show at once on open water.
  it("covers a mapped area with boards, no more and no less", () => {
    const comb = areaOf(1, pier(), [
      [0, 0],
      [60, 0],
      [60, 3],
      [32, 3],
      [32, 20],
      [29, 20],
      [29, 3],
      [0, 3],
    ]);
    expect(decks([comb]).areaM2).toBeCloseTo(60 * 3 + 3 * 17, 0);
    expect(decks([rectOf(1, pier(), [40, 3], 25)]).areaM2).toBeCloseTo(120, 0);
  });

  // Why this test matters: a deck under the water is not seen, and one that
  // dives into the bank ends before the shore.
  it("lies over the water and climbs with the bank", () => {
    for (const feature of [line(), rectOf(1, pier(), [70, 3])]) {
      for (const { corners } of decks([feature], bank).boards) {
        for (const { x, h } of corners) {
          expect(h).toBeGreaterThan(bank(x) + 0.05);
          expect(h).toBeGreaterThan(2.4);
        }
      }
    }
    const floating = decks([line({ floating: "yes" })]).boards[0]!;
    const fixed = decks([line()]).boards[0]!;
    expect(floating.corners[0].h).toBeLessThan(fixed.corners[0].h);
  });

  // Why this test matters: a harbour quay of 60 m is no wooden deck, a house
  // on a pier is drawn as a house, and a pier in a tunnel is not seen.
  it("leaves quays, houses and what lies below alone", () => {
    for (const feature of [
      rectOf(1, pier(), [200, 60]),
      rectOf(1, pier({ building: "yes" }), [20, 3]),
      rectOf(1, pier({ location: "underground" }), [20, 3]),
      rectOf(1, { man_made: "breakwater" }, [20, 3]),
    ]) {
      expect(decks([feature]).triangles).toEqual([]);
    }
  });

  // Why this test matters: boards differ a little so that wood reads as wood,
  // and the same boards have to come back at the next visit.
  it("draws the same boards every time, in more than one tone", () => {
    const tones = () => decks([line()]).boards.map(({ rgb }) => rgb);
    expect(tones()).toEqual(tones());
    expect(new Set(tones()).size).toBeGreaterThan(5);
    const metal = decks([line({ surface: "metal" })]).boards[0]!.rgb;
    expect((metal >> 16) & 0xff).toBeLessThan((metal & 0xff) + 1);
  });

  // Why this test matters: a mistyped width laid a deck of kilometres over the
  // city beside it.
  it("gives a line of an impossible width the usual one", () => {
    const usual = decks([line()]).areaM2;
    expect(decks([line({ width: "5000" })]).areaM2).toBe(usual);
    expect(decks([line({ width: "101" })]).areaM2).toBe(usual);
    expect(decks([line({ width: "20" })]).areaM2).toBeGreaterThan(5 * usual);
  });
});
