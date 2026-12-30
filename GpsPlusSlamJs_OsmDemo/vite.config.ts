import { defineConfig, type Plugin } from "vite";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sentryVitePlugin } from "@sentry/vite-plugin";

import { sentrySourceMapPlugins } from "../GpsPlusSlamJs_AppFramework/scripts/sentry-vite-plugins.mjs";
import { thirdPartyLicences } from "../scripts/third-party-licences.mjs";

const GLOBE_ASSETS_URL = "/globe-assets/";
const GLOBE_ASSETS_DIR = fileURLToPath(
  new URL("../GpsPlusSlamJs_Globe/assets/", import.meta.url),
).replaceAll("\\", "/");

/**
 * The globe's images on the dev server, asked for by the globe around the city: Vite
 * serves them as its own files. The site build ships them once at the site
 * root, where the same paths lead.
 */
const globeAssets: Plugin = {
  name: "osm-demo-globe-assets",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url?.startsWith(GLOBE_ASSETS_URL)) {
        const file = req.url.slice(GLOBE_ASSETS_URL.length);
        req.url = `/@fs/${GLOBE_ASSETS_DIR.replace(/^\//, "")}${file}`;
      }
      next();
    });
  },
};

/**
 * Gives the error reports their version (the full commit). With
 * SENTRY_AUTH_TOKEN it also builds source maps, uploads them to the error
 * service under that version and deletes them, so they are not deployed; a
 * failed upload fails the build. A build without the token makes no maps.
 */
const sentry = sentrySourceMapPlugins(sentryVitePlugin);

// Minimal Vite config: osm-h3 and the app framework both resolve
// through the pnpm workspace symlinks; Leaflet and three come from
// node_modules. No aliases.
export default defineConfig({
  // `thirdPartyLicences`: the licences of the bundled libraries, the worker's
  // included, served with the pages.
  plugins: [...sentry.plugins, globeAssets, thirdPartyLicences()],
  // The city build runs in a Web Worker, bundled separately: it needs the
  // plugin too for its debug id (the page's instance uploads its map).
  worker: { plugins: sentry.workerPlugins },
  server: {
    // Pinned to IPv4 rather than left as the `localhost` default: on Windows
    // `localhost` resolves to ::1 first, so Playwright's webServer poll of
    // 127.0.0.1 never sees the server and times out with no error to read.
    host: "127.0.0.1",
    port: 5186,
  },
  build: {
    rollupOptions: {
      // TWO ENTRIES SINCE W7. `index.html` is the demo; `gallery.html` shows all
      // fifty procedural POI models on neutral pads at true relative scale
      // (DEC-R5-5, closing F28). Declaring both is what keeps the gallery in the
      // production build — with the default single entry, Vite serves it in dev
      // and silently drops it from `dist`, which is the shape of bug where a
      // page works locally forever and 404s once deployed.
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        gallery: resolve(import.meta.dirname, "gallery.html"),
      },
    },
  },
});
