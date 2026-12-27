import { describe, expect, it } from "vitest";

import { parseStartPosition } from "./start-position.js";
import { parseCameraTarget } from "./url-state.js";
import { citySearch, readCity, visitorCity } from "./visitor-start.js";

const MUNICH = { name: "Munich", country: "DE", lat: 48.1374, lng: 11.5755 };

function server(answer: () => Promise<Response>) {
  const asked: string[] = [];
  return {
    asked,
    options: {
      timeZone: "Europe/Berlin",
      fetch: (url: string) => {
        asked.push(url);
        return answer();
      },
    },
  };
}
const json = (body: unknown) => () => Promise.resolve(Response.json(body));

describe("visitorCity", () => {
  // Why this test matters: a link somebody shares must open where it points.
  it("asks for nothing when the address names a place", async () => {
    const { asked, options } = server(json({ city: MUNICH }));
    for (const search of [
      "?lat=1&lng=2",
      "?site=rome-colosseum",
      "?clat=1&clng=2&cdist=900",
      "?near=off",
      "?site=mistyped",
      "?lat=50.9&lng=",
      "?clat=1&clng=2",
    ]) {
      expect(await visitorCity(search, options), search).toBeUndefined();
    }
    expect(asked).toEqual([]);
  });

  // Why this test matters: without the device's clock a visitor behind a VPN
  // opens a far country, and `near` is the only way to check another place.
  it("asks with the device's time zone and takes a place to try", async () => {
    const { asked, options } = server(json({ city: MUNICH }));
    expect((await visitorCity("?debug=1", options))?.name).toBe("Munich");
    await visitorCity("?near=48,11,DE", options);
    expect(asked).toEqual([
      "/api/visitor-city?tz=Europe%2FBerlin",
      "/api/visitor-city?tz=Europe%2FBerlin&at=48%2C11%2CDE",
    ]);
  });

  // Why this test matters: a host without the route answers with a page, and
  // the map must still open.
  it("leaves the default place on any failure", async () => {
    const answers = [
      () => Promise.resolve(new Response("<!doctype html>")),
      () => Promise.resolve(new Response("no", { status: 404 })),
      () => Promise.reject(new TypeError("offline")),
      json({ city: null }),
      json({ city: { name: "Nowhere", lat: 91, lng: 0 } }),
      json({ city: { name: "Nowhere", lat: "48", lng: "11" } }),
    ];
    for (const answer of answers) {
      expect(await visitorCity("", server(answer).options)).toBeUndefined();
    }
  });

  // Why this test matters: the start waits for this answer.
  it("stops waiting for a server that does not answer", async () => {
    const found = await visitorCity("", {
      timeZone: undefined,
      waitMs: 5,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(new Error("stopped"));
          });
        }),
    });
    expect(found).toBeUndefined();
  });
});

describe("citySearch", () => {
  // Why this test matters: everything after the start reads the address only.
  it("writes a place and a view that the page's own readers take", () => {
    const city = readCity({ city: MUNICH });
    if (city === undefined) throw new Error("unreadable");
    const search = citySearch("?debug=1&near=48,11,DE", city);
    expect(parseStartPosition(search)).toEqual(city.position);
    expect(parseCameraTarget(search)).toEqual({
      target: city.position,
      distanceM: 1500,
    });
    expect(new URLSearchParams(search).get("debug")).toBe("1");
    expect(search).not.toContain("near");
  });
});
