import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { START_CITIES } from "./start-cities";
import { cityFor, handleVisitorCity } from "./visitor-city";

/** Kilometres on a sphere, by another formula than the code's. */
function kilometres(aLat: number, aLng: number, bLat: number, bLng: number) {
  const point = (lat: number, lng: number): [number, number, number] => {
    const [north, east] = [(lat * Math.PI) / 180, (lng * Math.PI) / 180];
    return [
      Math.cos(north) * Math.cos(east),
      Math.cos(north) * Math.sin(east),
      Math.sin(north),
    ];
  };
  const [ax, ay, az] = point(aLat, aLng);
  const [bx, by, bz] = point(bLat, bLng);
  return 2 * 6371 * Math.asin(Math.hypot(ax - bx, ay - by, az - bz) / 2);
}

const countries = [...new Set(START_CITIES.map((city) => city[1]))];
const latitude = fc.double({ min: -90, max: 90, noNaN: true });
const longitude = fc.double({ min: -180, max: 180, noNaN: true });

// Why this test matters: the list grows, and wherever a visitor is, a nearer
// city of their country or one across a border would be the wrong first view.
describe("cityFor, anywhere", () => {
  it("gives the own country's nearest city, or none without one", () => {
    fc.assert(
      fc.property(
        latitude,
        longitude,
        fc.constantFrom(...countries, "XX"),
        (lat, lng, country) => {
          const found = cityFor({ lat, lng, country });
          const own = START_CITIES.filter((city) => city[1] === country);
          if (own.length === 0) {
            expect(found).toBeUndefined();
            return;
          }
          if (found === undefined) throw new Error("no city of the country");
          expect(found[1]).toBe(country);
          const away = kilometres(lat, lng, found[2], found[3]);
          for (const city of own) {
            // One metre for rounding.
            expect(away).toBeLessThanOrEqual(
              kilometres(lat, lng, city[2], city[3]) + 0.001,
            );
          }
        },
      ),
    );
  });
});

// Why this test matters: the edge's fields and the query come from outside,
// and an exception here would answer the page's first request with an error.
describe("handleVisitorCity, for any input", () => {
  it("answers a listed city or null", async () => {
    const field = fc.oneof(fc.anything(), latitude.map(String));
    await fc.assert(
      fc.asyncProperty(
        fc.record(
          {
            latitude: field,
            longitude: field,
            country: fc.oneof(fc.anything(), fc.constantFrom(...countries)),
            timezone: fc.oneof(fc.anything(), fc.constant("Europe/Berlin")),
          },
          { requiredKeys: [] },
        ),
        fc.record({ at: fc.string(), tz: fc.string() }, { requiredKeys: [] }),
        async (cf, query) => {
          const search = new URLSearchParams(query).toString();
          const request = new Request(
            `https://example.com/api/visitor-city?${search}`,
          );
          Object.defineProperty(request, "cf", { value: cf });
          const response = handleVisitorCity(request);
          expect(response.status).toBe(200);
          const { city } = (await response.json()) as {
            city: { name: string } | null;
          };
          if (city === null) return;
          expect(START_CITIES.map((listed) => listed[0])).toContain(city.name);
        },
      ),
    );
  });
});
