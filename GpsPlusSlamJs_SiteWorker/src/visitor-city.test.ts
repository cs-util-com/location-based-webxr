import { describe, expect, it } from "vitest";
import { START_CITIES } from "./start-cities";
import { cityFor, handleVisitorCity } from "./visitor-city";

const WINTER = new Date("2026-01-15T12:00:00Z");

/** A request as the edge hands it over. */
function asked(query: string, cf?: object, method = "GET"): Request {
  const request = new Request(`https://example.com/api/visitor-city${query}`, {
    method,
  });
  if (cf) Object.defineProperty(request, "cf", { value: cf });
  return request;
}
const answered = async (request: Request): Promise<unknown> =>
  (await handleVisitorCity(request).json()) as unknown;

describe("cityFor", () => {
  // Why this test matters: it is the promise of the first view, a city the
  // visitor knows, in every part of the world.
  it.each([
    ["Augsburg", 48.37, 10.9, "DE", "Munich"],
    ["Oakland", 37.8, -122.27, "US", "San Francisco"],
    ["Belfast", 54.6, -5.93, "GB", "Glasgow"],
    ["Strasbourg", 48.58, 7.75, "FR", "Lyon"],
    ["Gaziantep", 37.07, 37.38, "TR", "Gaziantep"],
    ["Suva from the other side of 180", -16.8, -179.9, "FJ", "Suva"],
  ])("%s opens a city of its own country", (_n, lat, lng, country, name) => {
    expect(cityFor({ lat, lng, country })?.[0]).toBe(name);
  });

  // Why this test matters: a country without a listed city must still open
  // somewhere, not fail.
  it("crosses the border only from a country without a city", () => {
    expect(cityFor({ lat: 43.74, lng: 7.42, country: "ZZ" })).toBeDefined();
  });

  // Why this test matters: many addresses have a country and no place, and
  // the device's clock is then all there is.
  it("falls back to the device's time zone, and to nothing without one", () => {
    expect(
      cityFor({ country: "DE", deviceTimeZone: "Europe/Berlin" })?.[0],
    ).toBe("Berlin");
    expect(cityFor({ country: "DE" })).toBeUndefined();
    expect(cityFor({ lat: NaN, lng: 7, country: "DE" })).toBeUndefined();
    expect(cityFor({ deviceTimeZone: "Mars/Olympus" })).toBeUndefined();
  });

  // Why this test matters: behind a VPN the address names a far country; the
  // device's clock tells, and the visitor still gets a city nearby.
  it("believes the device when its clock contradicts the address", () => {
    const dutchExit = {
      lat: 52.37,
      lng: 4.9,
      country: "NL",
      addressTimeZone: "Europe/Amsterdam",
    };
    const name = (deviceTimeZone: string): string | undefined =>
      cityFor({ ...dutchExit, deviceTimeZone }, WINTER)?.[0];
    expect(name("America/Chicago")).toBe("Chicago");
    expect(name("Europe/Berlin")).toBe("Amsterdam");
    expect(name("Europe/Amsterdam")).toBe("Amsterdam");
    expect(name("Mars/Olympus")).toBe("Amsterdam");
  });
});

describe("START_CITIES", () => {
  // Why this test matters: a mistyped entry opens empty land or nothing.
  it("holds usable places, once each, near nobody's twin", () => {
    for (const [name, country, lat, lng, zone] of START_CITIES) {
      expect(name, name).not.toBe("");
      expect(country, name).toMatch(/^[A-Z]{2}$/);
      expect(Math.abs(lat), name).toBeLessThan(70);
      expect(Math.abs(lng), name).toBeLessThanOrEqual(180);
      expect(
        () => new Intl.DateTimeFormat("en", { timeZone: zone }),
        name,
      ).not.toThrow();
      expect(cityFor({ lat, lng, country })?.[0], name).toBe(name);
    }
    expect(START_CITIES.length).toBeGreaterThan(400);
  });
});

describe("handleVisitorCity", () => {
  // Why this test matters: the answer holds a public city and nothing of the
  // visitor, and no cache may hand one visitor's city to the next.
  it("answers the city alone and forbids caching", async () => {
    const response = handleVisitorCity(
      asked("?tz=Europe%2FBerlin", {
        latitude: "48.37",
        longitude: "10.90",
        country: "DE",
        timezone: "Europe/Berlin",
        city: "Augsburg",
      }),
    );
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.text();
    expect(JSON.parse(body)).toEqual({
      city: {
        name: "Munich",
        country: "DE",
        lat: expect.closeTo(48.137, 1) as number,
        lng: expect.closeTo(11.575, 1) as number,
      },
    });
    expect(body).not.toContain("Augsburg");
  });

  it("answers null when nothing is known, and takes a place to try", async () => {
    expect(await answered(asked(""))).toEqual({ city: null });
    expect(
      await answered(asked("?at=-1.3,36.8,KE&tz=Europe%2FBerlin")),
    ).toMatchObject({ city: { name: "Nairobi" } });
    expect(await answered(asked("?at=,,"))).toEqual({ city: null });
  });

  it("refuses other methods", () => {
    expect(handleVisitorCity(asked("", undefined, "POST")).status).toBe(405);
  });
});
