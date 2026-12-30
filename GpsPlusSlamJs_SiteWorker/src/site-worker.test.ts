import { describe, expect, it } from "vitest";
import { routeRequest, type SiteWorkerEnv } from "./site-worker";

/**
 * Why these tests matter: adding
 * a `main` script makes the worker the fallback for EVERY request that
 * matches no static asset — not just the /api/ route. The asset-delegation
 * tests are the proof that the site's serving behaviour (including its 404
 * surface) stays byte-identical to the assets-only deployment; without
 * them, a dispatcher bug turns every dead link on the site into a proxy
 * error.
 */

function envSpy(assetResponse: Response): {
  env: SiteWorkerEnv;
  assetCalls: Request[];
} {
  const assetCalls: Request[] = [];
  return {
    assetCalls,
    env: {
      ASSETS: {
        fetch: (request: Request) => {
          assetCalls.push(request);
          return Promise.resolve(assetResponse);
        },
      },
    },
  };
}

describe("routeRequest", () => {
  it("delegates every non-/api path to the assets, request untouched", async () => {
    for (const path of [
      "/",
      "/tour/",
      "/tour/deep/typo",
      "/recorder/does-not-exist",
      "/favicon.ico",
    ]) {
      const marker = new Response(`asset:${path}`);
      const { env, assetCalls } = envSpy(marker);
      const request = new Request(`https://gps.csutil.com${path}`);
      const response = await routeRequest(request, env);
      expect(assetCalls.length, path).toBe(1);
      expect(assetCalls[0], path).toBe(request); // the SAME request object
      expect(response, path).toBe(marker); // the SAME response, unwrapped
    }
  });

  // Why: links to the splat pages' old address are out there, some with a
  // query that says what to open; a fragment the browser carries over itself
  // as long as the answer names none. No asset answers there any more, so
  // without this they end on the site's 404 page.
  it("forwards the splat pages' old addresses, query kept", async () => {
    for (const [old, now] of [
      ["/tour/splat", "/splat/"],
      ["/tour/splat/", "/splat/"],
      ["/tour/splat/index.html", "/splat/"],
      [
        "/tour/splat/?trainer=phone&steps=500",
        "/splat/?trainer=phone&steps=500",
      ],
      // The live page had an address of its own before it became the page.
      ["/splat/live", "/splat/"],
      ["/splat/live/", "/splat/"],
      ["/splat/live/index.html", "/splat/"],
      ["/splat/live/?steps=500&beside=ar", "/splat/?steps=500&beside=ar"],
      ["/tour/splat/live/?steps=500", "/splat/?steps=500"],
    ]) {
      const { env, assetCalls } = envSpy(new Response("asset"));
      const response = await routeRequest(
        new Request(`https://preview.example${old}`),
        env,
      );
      expect(response.status, old).toBe(302);
      expect(response.headers.get("location"), old).toBe(
        `https://preview.example${now}`,
      );
      expect(assetCalls.length, old).toBe(0);
    }
  });

  // Why: these two pages are gone for good and their links are out there. The
  // switches in them mean nothing on /splat/, or something else (`trainer=`),
  // so a kept query could change a run nobody asked to change.
  it("forwards the pages that are gone to /splat/ for good, without their query", async () => {
    for (const old of [
      "/splat/view",
      "/splat/view/",
      "/splat/view/index.html",
      "/splat/view/?stretches=3",
      "/splat/view/?from=0a1b&stretch=2",
      "/splat/old",
      "/splat/old/",
      "/splat/old/index.html",
      "/splat/old/?trainer=phone&steps=500",
      "/tour/splat/view",
      "/tour/splat/view/?stretches=3",
    ]) {
      const { env, assetCalls } = envSpy(new Response("asset"));
      const response = await routeRequest(
        new Request(`https://preview.example${old}`),
        env,
      );
      expect(response.status, old).toBe(301);
      expect(response.headers.get("location"), old).toBe(
        "https://preview.example/splat/",
      );
      expect(assetCalls.length, old).toBe(0);
    }
  });

  it("leaves the neighbours of those addresses to the assets", async () => {
    for (const path of [
      "/tour/splatter/",
      "/tour/splat-view-check.html",
      "/tour/splat/other",
      "/tour/splat/view/other.js",
      "/splat/",
      "/splat/older/",
      "/splat/view/other.js",
      "/splat/live/other.js",
      "/x/tour/splat/",
    ]) {
      const marker = new Response("asset");
      const { env } = envSpy(marker);
      const response = await routeRequest(
        new Request(`https://gps.csutil.com${path}`),
        env,
      );
      expect(response, path).toBe(marker);
    }
  });

  it("routes /api/drive-proxy to the proxy handler, not the assets", async () => {
    const { env, assetCalls } = envSpy(new Response("asset"));
    // A missing id → the proxy's own 400, proving the proxy answered.
    const response = await routeRequest(
      new Request("https://gps.csutil.com/api/drive-proxy"),
      env,
    );
    expect(response.status).toBe(400);
    expect(assetCalls.length).toBe(0);
  });

  it("routes /api/model/* to the model mirror, which refuses unknown names", async () => {
    const { env, assetCalls } = envSpy(new Response("asset"));
    const fetched: string[] = [];
    const response = await routeRequest(
      new Request("https://gps.csutil.com/api/model/other.onnx"),
      env,
      (url) => {
        fetched.push(url);
        return Promise.resolve(new Response("x"));
      },
    );
    expect(response.status).toBe(404);
    expect(await response.text()).toMatch(/no mirrored model/);
    expect(fetched).toEqual([]);
    expect(assetCalls.length).toBe(0);
  });

  // Why this test matters: without the route every visitor silently gets the
  // default city, and nothing reports it.
  it("routes /api/visitor-city to the city near the visitor", async () => {
    const { env, assetCalls } = envSpy(new Response("asset"));
    const response = await routeRequest(
      new Request("https://gps.csutil.com/api/visitor-city?at=51.5,-0.1,GB"),
      env,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ city: { name: "London" } });
    expect(assetCalls.length).toBe(0);
  });

  it("answers unknown /api/* routes with a JSON 404, never the asset 404 page", async () => {
    // An unknown API route reaching the assets would return the site's
    // HTML 404 with a 200-ish asset pipeline — a JSON 404 keeps API
    // consumers debuggable and reserves the /api/ prefix for real routes
    // (the /S/ QR rewrite will join this dispatcher later).
    const { env, assetCalls } = envSpy(new Response("asset"));
    const response = await routeRequest(
      new Request("https://gps.csutil.com/api/nope"),
      env,
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toMatch(/json/);
    expect(assetCalls.length).toBe(0);
  });

  it("the API 404 carries CORS for an allowlisted dev origin", async () => {
    // Without it, a typo'd route fetched from a dev server shows up as an
    // opaque CORS failure — the readable JSON error was unreachable for
    // exactly the caller class that cannot just curl the route.
    const { env } = envSpy(new Response("asset"));
    const response = await routeRequest(
      new Request("https://gps.csutil.com/api/nope", {
        headers: { Origin: "http://localhost:5187" },
      }),
      env,
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:5187",
    );
    expect(response.headers.get("vary")).toBe("Origin");
  });
});
