import { describe, expect, it } from "vitest";
import { START_CITIES, type StartCity } from "./start-cities";
import {
  cityFor,
  currentZone,
  handleVisitorCity,
  type VisitorHints,
} from "./visitor-city";

const WINTER = new Date("2026-01-15T12:00:00Z");

/** A list of its own, so the growing real one changes no rule tested here. */
const CITIES: readonly StartCity[] = [
  ["New York", "US", 40.71, -74.01, "America/New_York"],
  ["Berlin", "DE", 52.52, 13.41, "Europe/Berlin"],
  ["Chicago", "US", 41.88, -87.63, "America/Chicago"],
  ["Paris", "FR", 48.86, 2.35, "Europe/Paris"],
  ["Dublin", "IE", 53.35, -6.26, "Europe/Dublin"],
  ["Munich", "DE", 48.14, 11.58, "Europe/Berlin"],
  ["Glasgow", "GB", 55.87, -4.26, "Europe/London"],
  ["Lyon", "FR", 45.76, 4.84, "Europe/Paris"],
  ["Amsterdam", "NL", 52.37, 4.9, "Europe/Amsterdam"],
  ["San Francisco", "US", 37.77, -122.42, "America/Los_Angeles"],
  ["Suva", "FJ", -18.14, 178.44, "Pacific/Fiji"],
];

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
    ["Suva from the other side of 180", -16.8, -179.9, "FJ", "Suva"],
  ])("%s opens a city of its own country", (_n, lat, lng, country, name) => {
    expect(cityFor({ lat, lng, country }, WINTER, CITIES)?.[0]).toBe(name);
  });

  // Why this test matters: by distance alone one in seven people would open a
  // neighbouring country, some of them one theirs is in conflict with.
  it("never crosses a border", () => {
    const inBelgium = { lat: 50.85, lng: 4.35, country: "BE" };
    expect(cityFor(inBelgium, WINTER, CITIES)).toBeUndefined();
  });

  // Why this test matters: many addresses have a country and no place, and
  // the device's clock is then all there is.
  it("falls back to the device's time zone, and to nothing without one", () => {
    const found = (hints: VisitorHints) => cityFor(hints, WINTER, CITIES)?.[0];
    const deviceTimeZone = "Europe/Berlin";
    expect(found({ country: "DE", deviceTimeZone })).toBe("Berlin");
    expect(found({ deviceTimeZone })).toBe("Berlin");
    expect(found({ country: "CH", deviceTimeZone })).toBeUndefined();
    expect(found({ country: "DE" })).toBeUndefined();
    expect(found({ lat: NaN, lng: 7, country: "DE" })).toBeUndefined();
    expect(found({ deviceTimeZone: "Mars/Olympus" })).toBeUndefined();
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
      cityFor({ ...dutchExit, deviceTimeZone }, WINTER, CITIES)?.[0];
    expect(name("America/Chicago")).toBe("Chicago");
    // A clock no listed city has: the exit's city would be wrong, so none.
    expect(name("Asia/Kolkata")).toBeUndefined();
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
      // The name a browser reports for the zone must lead back to the list's.
      const reported = new Intl.DateTimeFormat("en", { timeZone: zone });
      expect(currentZone(reported.resolvedOptions().timeZone), name).toBe(zone);
      expect(cityFor({ lat, lng, country })?.[0], name).toBe(name);
    }
    expect(START_CITIES.length).toBeGreaterThan(0);
  });
});

// Why this test matters: browsers report some zones by an older name.
it("knows a zone by its older name", () => {
  expect(currentZone("Asia/Calcutta")).toBe("Asia/Kolkata");
  expect(currentZone("Europe/Berlin")).toBe("Europe/Berlin");
  expect(currentZone(undefined)).toBeUndefined();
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

  // Why this test matters: the page takes null as "open the default place", so
  // an unknown visitor must get that and no error.
  it("answers null when nothing is known, and takes a place to try", async () => {
    expect(await answered(asked(""))).toEqual({ city: null });
    expect(
      await answered(asked("?at=51.5,-0.2,GB&tz=Europe%2FBerlin")),
    ).toMatchObject({ city: { name: "London" } });
    expect(await answered(asked("?at=,,"))).toEqual({ city: null });
  });

  // Why this test matters: the route only reads; a POST is a caller's mistake.
  it("refuses other methods", () => {
    expect(handleVisitorCity(asked("", undefined, "POST")).status).toBe(405);
  });
});
