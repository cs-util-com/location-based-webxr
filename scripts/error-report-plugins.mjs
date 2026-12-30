// @ts-check
/**
 * The Vite plugins of an app whose errors are reported, without the app having
 * to depend on the error service's build plugin.
 *
 * @see error-report-plugins.mjs.md
 */

import { createRequire } from 'node:module';

import { sentrySourceMapPlugins } from '../GpsPlusSlamJs_AppFramework/scripts/sentry-vite-plugins.mjs';

/**
 * Gives the reports their version; with SENTRY_AUTH_TOKEN it also uploads the
 * source maps and deletes them (`sentry-vite-plugins.mjs.md`).
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function errorReportPlugins(env = process.env) {
  return sentrySourceMapPlugins((options) => {
    // Installed for the Tour Viewer; asked for only where maps are uploaded.
    const { sentryVitePlugin } = createRequire(
      new URL('../GpsPlusSlamJs_TourViewer/package.json', import.meta.url)
    )('@sentry/vite-plugin');
    return sentryVitePlugin(options);
  }, env).plugins;
}
