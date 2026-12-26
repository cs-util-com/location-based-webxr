import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { parseStartPosition } from "./start-position.js";
import { citySearch, readCity } from "./visitor-start.js";

const latitude = fc.double({ min: -90, max: 90, noNaN: true });
const longitude = fc.double({ min: -180, max: 180, noNaN: true });

// Why this test matters: the answer comes from the network, and what passes
// here becomes the page's address and its first view.
describe("readCity, for any answer", () => {
  it("gives a named place on the globe or nothing", () => {
    const field = fc.oneof(fc.anything(), fc.double(), fc.string());
    const answer = fc.oneof(
      fc.anything(),
      fc.record({
        city: fc.record(
          { name: field, lat: field, lng: field },
          { requiredKeys: [] },
        ),
      }),
    );
    fc.assert(
      fc.property(answer, (body) => {
        const city = readCity(body);
        if (city === undefined) return;
        expect(typeof city.name).toBe("string");
        expect(city.name).not.toBe("");
        expect(Math.abs(city.position.lat)).toBeLessThanOrEqual(90);
        expect(Math.abs(city.position.lng)).toBeLessThanOrEqual(180);
      }),
    );
  });
});

// Why this test matters: the page starts from the address alone, so a city
// that does not survive the way through it opens another place.
describe("citySearch, for any city", () => {
  it("writes the city's place so that the page reads it back", () => {
    fc.assert(
      fc.property(latitude, longitude, (lat, lng) => {
        const city = readCity({ city: { name: "Anywhere", lat, lng } });
        if (city === undefined) throw new Error("a valid city was refused");
        const read = parseStartPosition(citySearch("?debug=1", city));
        // The address holds five decimals, about one metre.
        expect(Math.abs(read.lat - lat)).toBeLessThan(1e-5);
        expect(Math.abs(read.lng - lng)).toBeLessThan(1e-5);
      }),
    );
  });
});
