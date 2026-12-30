import { defineConfig } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import tailwindcss from '@tailwindcss/vite';

// The build stamp (commit, versions, build time) every recording's
// session.json carries: the framework's one define block, shared with the
// Tour Viewer, read in the page by its utils/build-info.
import { createBuildMetadataDefine } from '../../GpsPlusSlamJs_AppFramework/scripts/build-metadata-define.mjs';
import { sentrySourceMapPlugins } from '../../GpsPlusSlamJs_AppFramework/scripts/sentry-vite-plugins.mjs';
import { thirdPartyLicences } from '../../scripts/third-party-licences.mjs';

/**
 * Gives the error reports their version (the full commit). With
 * SENTRY_AUTH_TOKEN it also builds source maps, uploads them to the error
 * service under that version and deletes them, so they are not deployed; a
 * failed upload fails the build. A build without the token makes no maps.
 */
const sentry = sentrySourceMapPlugins(sentryVitePlugin);

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  server: {
    port: 5173,
    // Required for WebXR on Android via USB debugging
    host: true,
    https: false, // WebXR requires HTTPS in production, but localhost is allowed
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('../index.html', import.meta.url)),
        arHittestTest: fileURLToPath(
          new URL('../ar-hittest-test.html', import.meta.url)
        ),
        // Dev-only on-device measurement page, linked from nothing (see
        // `alignment-timing.html.md`). It is an entry so that it is BUILT and
        // therefore reachable on a deployed branch preview; nothing in the
        // recorder imports it.
        alignmentTiming: fileURLToPath(
          new URL('../alignment-timing.html', import.meta.url)
        ),
        // On-phone WebXR anchors check, linked from nothing (see
        // `ar-anchors-check.html.md`); an entry so it is built and deployed.
        arAnchorsCheck: fileURLToPath(
          new URL('../ar-anchors-check.html', import.meta.url)
        ),
        // On-phone check of the change from a camera picture to AR, linked from
        // nothing (see `camera-to-ar-check.html.md`); an entry so it is deployed.
        cameraToArCheck: fileURLToPath(
          new URL('../camera-to-ar-check.html', import.meta.url)
        ),
        // On-phone check of a zip append that is cut off, linked from nothing
        // (see `zip-write-check.html.md`); an entry so it is deployed.
        zipWriteCheck: fileURLToPath(
          new URL('../zip-write-check.html', import.meta.url)
        ),
        // EXPERIMENTAL on-phone burst photo lab, linked from nothing (see
        // `experimental-burst-photo-lab.html.md`); an entry so it is deployed.
        experimentalBurstPhotoLab: fileURLToPath(
          new URL('../experimental-burst-photo-lab.html', import.meta.url)
        ),
      },
    },
  },
  define: createBuildMetadataDefine(
    fileURLToPath(new URL('..', import.meta.url))
  ),
  plugins: [
    // TAILWIND, BUILT HERE RATHER THAN FETCHED AT RUNTIME. It used to come from
    // `cdn.tailwindcss.com`, which made every page load - including every e2e
    // `page.goto` - wait on a third-party host. See `styles/tailwind.css` for
    // what that cost and for the one behavioural difference the swap has.
    tailwindcss(),
    ...sentry.plugins,
    // The licences of the bundled libraries, the workers' included, served
    // with the pages.
    thirdPartyLicences(),
  ],
  // The image-quality and occluder-mesh workers are bundled separately: they
  // need the plugin too for their debug ids (the page's instance uploads and
  // deletes their maps).
  worker: { plugins: sentry.workerPlugins },
});
