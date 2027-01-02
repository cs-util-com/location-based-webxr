import { describe, expect, it } from "vitest";

import { BOX, FRAME, rectOf, wayOf } from "../test-utils/enu-features.js";
import type { OsmFeature } from "../model/osm-feature.js";
import { buildLifeGround, LIFE_COVER } from "./life-ground.js";

const ground = (features: readonly OsmFeature[]) =>
  buildLifeGround(features, { frame: FRAME, box: BOX });

const MIDDLE = { x: 0, y: 0 };

describe("buildLifeGround", () => {
  // Why this test matters: everything that moves asks here what is under it.
  // An area that is missing puts a duck on a road or a bird into a wall.
  it("knows houses, water, streets, tracks, paths, squares and bridges", () => {
    const box = [40, 20] as const;
    const line = [
      [-40, 0],
      [40, 0],
    ] as const;
    const cases: readonly (readonly [OsmFeature, number])[] = [
      [rectOf(1, { building: "yes" }, box), LIFE_COVER.house],
      [rectOf(1, { natural: "water" }, box), LIFE_COVER.water],
      [
        rectOf(1, { highway: "pedestrian", area: "yes" }, box),
        LIFE_COVER.paved,
      ],
      [wayOf(1, { highway: "residential" }, line), LIFE_COVER.road],
      [wayOf(1, { highway: "footway" }, line), LIFE_COVER.path],
      [wayOf(1, { railway: "tram" }, line), LIFE_COVER.rail],
      [
        wayOf(1, { highway: "primary", bridge: "yes" }, line),
        LIFE_COVER.road | LIFE_COVER.bridge,
      ],
    ];
    for (const [feature, cover] of cases) {
      expect(ground([feature]).at(MIDDLE), JSON.stringify(feature.tags)).toBe(
        cover,
      );
      expect(ground([feature]).at({ x: 0, y: 60 })).toBe(0);
    }
  });

  // Why this test matters: streets are filled by arithmetic of their own, and
  // most are neither north nor east. One that is filled beside its line leaves
  // pigeons on the lane.
  it("fills a street at any angle over its width, and no more", () => {
    for (let degrees = 0; degrees < 360; degrees += 17) {
      const a = (degrees * Math.PI) / 180;
      const [ux, uy] = [Math.sin(a), Math.cos(a)];
      const { at } = ground([
        wayOf(1, { highway: "residential", width: "10" }, [
          [-100 * ux, -100 * uy],
          [100 * ux, 100 * uy],
        ]),
      ]);
      for (let along = -95; along <= 95; along += 5) {
        for (const [aside, cover] of [
          [0, LIFE_COVER.road],
          [3.4, LIFE_COVER.road],
          [-3.4, LIFE_COVER.road],
          [6.6, 0],
          [-6.6, 0],
        ] as const) {
          const place = {
            x: along * ux + aside * uy,
            y: along * uy - aside * ux,
          };
          expect(at(place), `${degrees} ${along} ${aside}`).toBe(cover);
        }
      }
    }
  });

  // Why this test matters: a tunnel or a cellar is in the map like a street
  // or a house. Nothing on the ground has to keep clear of it.
  it("leaves out what lies below the surface", () => {
    const tunnel = wayOf(1, { highway: "primary", tunnel: "yes" }, [
      [-40, 0],
      [40, 0],
    ]);
    const cellar = rectOf(
      2,
      { building: "yes", location: "underground" },
      [20, 20],
    );
    expect(ground([tunnel, cellar]).at(MIDDLE)).toBe(0);
  });

  // Why this test matters: the sea is no area in the map, only its coast is.
  // Without this no harbour has a gull. Ducks keep to fresh water, so the two
  // kinds of water have to be told apart.
  it("has the sea to the right of a coast", () => {
    const coast = wayOf(1, { natural: "coastline" }, [
      [0, -600],
      [0, 600],
    ]);
    const { at } = ground([coast]);
    expect(at({ x: 100, y: 0 })).toBe(LIFE_COVER.water | LIFE_COVER.sea);
    expect(at({ x: -100, y: 0 })).toBe(0);
  });

  // Why this test matters: birds fly over the highest roof in reach. A roof
  // that is missed is a bird in a wall.
  it("knows the tallest roof in reach", () => {
    const { topWithin } = ground([
      rectOf(1, { building: "yes", height: "31" }, [20, 20]),
    ]);
    expect(topWithin({ x: 30, y: 0 }, 25)).toBe(31);
    expect(topWithin({ x: 60, y: 0 }, 25)).toBe(0);
  });

  // Why this test matters: beyond the box no map is held. "Free" there would
  // put things on ground nobody has looked at.
  it("calls nothing free that reaches over the box", () => {
    const { isAll, share } = ground([]);
    expect(isAll(MIDDLE, 20, 0, LIFE_COVER.house)).toBe(true);
    expect(isAll({ x: 495, y: 0 }, 20, 0, LIFE_COVER.house)).toBe(false);
    expect(share(MIDDLE, 20, LIFE_COVER.water)).toBe(0);
  });

  // Why this test matters: one unreadable height would be a hole in every
  // buffer that is built from it.
  it("stands at 0 where the height is not known", () => {
    const { heightAt } = buildLifeGround([], {
      frame: FRAME,
      box: BOX,
      groundHeightM: () => Number.NaN,
    });
    expect(heightAt(MIDDLE)).toBe(0);
  });
});
