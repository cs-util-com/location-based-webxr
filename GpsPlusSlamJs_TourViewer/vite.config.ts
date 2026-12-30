import { fileURLToPath } from "node:url";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { defineConfig } from "vite";

import { globeAssetsRoute } from "./src/dev-server/globe-assets-route.js";
import { createBuildMetadataDefine } from "../GpsPlusSlamJs_AppFramework/scripts/build-metadata-define.mjs";
import { sentrySourceMapPlugins } from "../GpsPlusSlamJs_AppFramework/scripts/sentry-vite-plugins.mjs";
import { thirdPartyLicences } from "../scripts/third-party-licences.mjs";

/**
 * Uploads the source maps to the error service during a production build
 * (the commit becomes the release), gives each bundle a debug id so a
 * report's stack maps back to the source, then deletes the maps so they are
 * not deployed. Only when SENTRY_AUTH_TOKEN is set: a build without it
 * (local, CI, a contributor's) runs none of it and does not fail. Same
 * project as the Recorder; the reports carry an app tag.
 */
const sentry = sentrySourceMapPlugins(sentryVitePlugin);

// Tour-viewer Vite config. AppFramework resolves through the pnpm workspace
// symlink. Port allocation lives in ../docs/dev-server-ports.md — this
// package owns 5187.
export default defineConfig({
  // The globe package's imagery at /globe-assets/, for the editor on the
  // globe view (the dev server and the e2e; the deployed site serves the
  // site build's root copy, scripts/build-site.mjs; globe-assets-route.ts).
  plugins: [
    globeAssetsRoute(
      fileURLToPath(new URL("../GpsPlusSlamJs_Globe/assets", import.meta.url)),
    ),
    ...sentry.plugins,
    // The licences of the bundled libraries, the workers' included, served
    // with the pages.
    thirdPartyLicences(),
  ],
  // The city build and the other workers are bundled separately: they need
  // the plugin too for their debug ids (the page's instance uploads the maps).
  worker: { plugins: sentry.workerPlugins },
  server: {
    port: 5187,
    // Listen on all interfaces so 127.0.0.1 (what the Playwright e2e config
    // polls) responds, not just the `localhost` alias — on Windows
    // `localhost` can resolve to IPv6 `::1` while Playwright probes IPv4.
    host: true,
  },
  // The build stamp a troubleshooting recording's session.json carries
  // (commit, versions, build time), read by the framework's
  // `utils/build-info`. The same block as the Recorder's.
  define: createBuildMetadataDefine(
    fileURLToPath(new URL(".", import.meta.url)),
  ),
  build: {
    // Maps are built for the error service, but no bundle points at them, so
    // a visitor's browser never fetches them.
    sourcemap: "hidden",
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("index.html", import.meta.url)),
        // The desktop editor (M6 E1, `edit.html.md`): its own page, linked
        // from the setup page's "You already have a tour?" box and step 5
        // on a device without AR.
        edit: fileURLToPath(new URL("edit.html", import.meta.url)),
        // Forwards old links to the site-wide legal page at /legal/
        // (`legal.html.md`).
        legal: fileURLToPath(new URL("legal.html", import.meta.url)),
        // The character maker and the on-device library of characters
        // (`characters.html.md`); the editor opens it in a dialog.
        characters: fileURLToPath(new URL("characters.html", import.meta.url)),
        // How a character looks and moves in the theater, before it plays
        // (`character-try-out.html.md`), linked from nothing.
        characterTryOut: fileURLToPath(
          new URL("character-try-out.html", import.meta.url),
        ),
        // The page that makes a splat (`splat/index.html.md`): one 3D view
        // that gets sharper while it trains, linked from the start page of
        // the site.
        splat: fileURLToPath(new URL("splat/index.html", import.meta.url)),
        // The splat viewer page (`splat/view/index.html.md`): walks through
        // a walk that was saved; the page above links to it.
        splatView: fileURLToPath(
          new URL("splat/view/index.html", import.meta.url),
        ),
        // The older page that makes one (`splat/old/index.html.md`): it
        // trains every piece of a long walk, and only the page above links it.
        splatOld: fileURLToPath(
          new URL("splat/old/index.html", import.meta.url),
        ),
        // The prototype-parity views without an AR session, one per
        // `?view=` (`check.html.md`), linked from nothing.
        check: fileURLToPath(new URL("check.html", import.meta.url)),
        // A new kind of item in a story and in a station, side by side
        // (`item-lab.html.md`), linked from nothing.
        itemLab: fileURLToPath(new URL("item-lab.html", import.meta.url)),
        // Keypoint extraction and matching timed per method on the device
        // (`feature-match-check.html.md`), linked from nothing.
        featureMatchCheck: fileURLToPath(
          new URL("feature-match-check.html", import.meta.url),
        ),
        // A synthetic walk rendered, zipped as a recording and read back by
        // the splat trainer's reader (`splat-scene-check.html.md`), linked
        // from nothing.
        splatSceneCheck: fileURLToPath(
          new URL("splat-scene-check.html", import.meta.url),
        ),
        // A tiny splat package built, read and drawn
        // (`splat-view-check.html.md`), linked from nothing.
        splatViewCheck: fileURLToPath(
          new URL("splat-view-check.html", import.meta.url),
        ),
        // A small play that one person acts in AR, character by character
        // (`theater.html.md`), linked from nothing yet.
        theater: fileURLToPath(new URL("theater.html", import.meta.url)),
        // A small figure led through the room like a puppet
        // (`theater-puppet.html.md`), linked from nothing.
        theaterPuppet: fileURLToPath(
          new URL("theater-puppet.html", import.meta.url),
        ),
        // A figure with its skeleton and its moving copies on an endless
        // canvas (`theater-skeleton.html.md`), linked from nothing.
        theaterSkeleton: fileURLToPath(
          new URL("theater-skeleton.html", import.meta.url),
        ),
        // A figure whose movement goes over three cuts, to be judged by eye
        // (`soft-cut.html.md`), linked from nothing.
        softCut: fileURLToPath(new URL("soft-cut.html", import.meta.url)),
        // Whether two phones connect without internet
        // (`two-phones-check.html.md`), linked from nothing.
        twoPhonesCheck: fileURLToPath(
          new URL("two-phones-check.html", import.meta.url),
        ),
        // Record a voice in AR and walk around it
        // (`voice-in-place.html.md`), linked from nothing.
        voiceInPlace: fileURLToPath(
          new URL("voice-in-place.html", import.meta.url),
        ),
        // Move, turn, size and lift an item in AR with the fingers
        // (`ar-gestures.html.md`), linked from nothing.
        arGestures: fileURLToPath(new URL("ar-gestures.html", import.meta.url)),
        // The picture and sound optimizers at the chosen settings and one
        // step either side (`asset-optimizer-check.html.md`), linked from
        // the prototype gallery only.
        assetOptimizerCheck: fileURLToPath(
          new URL("asset-optimizer-check.html", import.meta.url),
        ),
      },
    },
  },
});
