import { describe, expect, it } from "vitest";

import { BOX, FRAME, rectOf, wayOf } from "../test-utils/enu-features.js";
import { BIRDS } from "./bird-kinds.js";
import { enuFrameAt } from "./enu.js";
import { FLOCK_FIELDS } from "./life-birds.js";
import { buildCityLife, lifeBuffers } from "./city-life.js";

describe("buildCityLife", () => {
  const life = () =>
    buildCityLife(
      [
        rectOf(1, { natural: "water" }, [900, 90]),
        wayOf(2, { waterway: "canal" }, [
          [-400, 0],
          [400, 0],
        ]),
      ],
      { frame: FRAME, box: BOX, climate: "temperate", roadLiftM: 0 },
    );

  // Why this test matters: a buffer that is missing here is copied to the page
  // without a word, which costs a phone the time the list is there to save.
  it("names every buffer it holds, each once", () => {
    const built = life();
    const held: unknown[] = [];
    const collect = (value: unknown): void => {
      if (ArrayBuffer.isView(value)) held.push(value.buffer);
      else if (typeof value === "object" && value !== null)
        Object.values(value).forEach(collect);
    };
    collect(built);
    const named = lifeBuffers(built);
    expect(new Set(named)).toEqual(new Set(held));
    expect(new Set(named).size).toBe(named.length);
  });

  // Why this test matters: nobody passes a climate, so the birds of a place
  // hang on where its frame lies. Terns are birds of warm shores.
  it("has the birds of the place's climate", () => {
    const kindsAt = (lat: number, lng: number): Set<string> => {
      const frame = enuFrameAt({ lat, lng });
      const corners = [
        [-450, -450],
        [450, -450],
        [450, 450],
        [-450, 450],
        [-450, -450],
      ] as const;
      const { flocks } = buildCityLife(
        [
          {
            type: "way",
            id: 1,
            tags: { natural: "water" },
            geometry: corners.map(([x, y]) => frame.toLatLng({ x, y })),
          },
        ],
        { frame, box: BOX, roadLiftM: 0 },
      ).birds;
      return new Set(
        Array.from(
          { length: flocks.length / FLOCK_FIELDS },
          (_, i) => BIRDS[flocks[i * FLOCK_FIELDS + 5]!]!,
        ),
      );
    };
    expect(kindsAt(1.3, 103.85)).toContain("tern");
    expect(kindsAt(51.5, -0.1)).toEqual(new Set(["gull"]));
  });

  // Why this test matters: one number that is none makes a whole draw vanish
  // on some phones.
  it("holds finite numbers, and the same ones twice", () => {
    const built = life();
    for (const buffer of lifeBuffers(built)) {
      const numbers = new Float32Array(buffer as ArrayBuffer);
      expect(numbers.length).toBeGreaterThanOrEqual(0);
      expect(numbers.every(Number.isFinite)).toBe(true);
    }
    expect(life()).toEqual(built);
  });
});
