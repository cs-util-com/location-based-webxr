/**
 * The site worker's entry point: a route dispatcher in front of the static
 * multi-app site. With a `main` script present, Cloudflare invokes the
 * worker for EVERY request that matches no static asset — not only the
 * routes we mean to handle — so the dispatcher's first duty is delegating
 * everything outside `/api/` to the assets binding, byte-identical to the
 * assets-only deployment it replaced, but for the addresses a page has left,
 * which it forwards.
 *
 * The `/api/` prefix is reserved for worker routes (`wrangler.toml`
 * `run_worker_first`): the Drive proxy, the model mirror and the
 * city near a visitor; the long-blocked `/S/`
 * QR short-link rewrite joins this dispatcher when it is built.
 */

import { corsHeaders, handleDriveProxy, type FetchLike } from "./drive-proxy";
import { handleModelMirror, MODEL_MIRROR_PREFIX } from "./model-mirror";
import { handleVisitorCity, VISITOR_CITY_PATH } from "./visitor-city";

export interface SiteWorkerEnv {
  /** The `[assets] binding = "ASSETS"` from wrangler.toml. Declared
   *  minimally here instead of pulling @cloudflare/workers-types for one
   *  method. */
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** An old address of the splat pages, with or without the last slash or
 *  `index.html`: `/tour/splat/` and `/tour/splat/view/`, whose page is the
 *  first group, and `/splat/live/`, also under `/tour`, now `/splat/`. */
const OLD_SPLAT_PAGE =
  /^(?:\/tour(\/splat(?:\/view)?)|(?:\/tour)?(\/splat)\/live)(?:\/|\/index\.html)?$/;

/** Where an old address leads now, on the same origin with its query; null for
 *  any other address. The browser keeps the fragment by itself. */
function movedTo(url: URL): string | null {
  const found = OLD_SPLAT_PAGE.exec(url.pathname);
  const page = found?.[1] ?? found?.[2];
  return page === undefined ? null : `${url.origin}${page}/${url.search}`;
}

export function routeRequest(
  request: Request,
  env: SiteWorkerEnv,
  fetchImpl: FetchLike = (url, init) => fetch(url, init),
): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  if (pathname === "/api/drive-proxy") {
    return handleDriveProxy(request, { fetchImpl });
  }
  if (pathname.startsWith(MODEL_MIRROR_PREFIX)) {
    return handleModelMirror(request, fetchImpl);
  }
  if (pathname === VISITOR_CITY_PATH) {
    return Promise.resolve(handleVisitorCity(request));
  }
  if (pathname.startsWith("/api/")) {
    // Carries the dev-origin CORS headers: without them, a typo'd route
    // fetched from an allowlisted dev origin surfaces as an opaque CORS
    // failure instead of this readable JSON.
    const headers = corsHeaders(request);
    headers.set("content-type", "application/json");
    return Promise.resolve(
      new Response(
        JSON.stringify({ error: `no such API route: ${pathname}` }),
        { status: 404, headers },
      ),
    );
  }
  const moved = movedTo(url);
  // Temporary: a browser keeps a permanent redirect for good, which would
  // block any later use of the address.
  if (moved !== null) return Promise.resolve(Response.redirect(moved, 302));
  return env.ASSETS.fetch(request);
}

export default {
  fetch: (request: Request, env: SiteWorkerEnv): Promise<Response> =>
    routeRequest(request, env),
};
