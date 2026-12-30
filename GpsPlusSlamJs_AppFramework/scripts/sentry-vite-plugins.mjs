/**
 * The error service's Vite plugins for the Recorder, the Tour Viewer and the
 * map demo: the version of the reports for every build, and the upload of the
 * source maps when SENTRY_AUTH_TOKEN is set.
 *
 * @see sentry-vite-plugins.mjs.md
 */

import { isAbsolute, parse, relative, resolve } from 'node:path';

import { fullCommitHash } from './build-metadata-define.mjs';

/** The Sentry organisation and project every app of the site reports to. */
const SENTRY_ORG = 'cs-util-com';
const SENTRY_PROJECT = 'js-gps-recorder';

/**
 * The glob of every source map under a build's output folder: absolute, and
 * with forward slashes, which the plugin's glob library needs on Windows too.
 *
 * @param {string} root the Vite root (`config.root`)
 * @param {string} outDir the build's output folder, absolute or relative to
 *   the root (`config.build.outDir`)
 * @returns {string}
 */
export function sourceMapGlob(root, outDir) {
  return `${resolve(root, outDir).replaceAll('\\', '/')}/**/*.map`;
}

/**
 * Whether a build's output folder is safe to delete source maps under: not
 * the project root, not a folder that holds it, and not a filesystem root.
 * The deletion glob reaches everything below the folder, so any of those
 * would take the checkout's maps (node_modules included) with it.
 *
 * @param {string} root the Vite root (`config.root`)
 * @param {string} outDir the build's output folder, absolute or relative
 * @returns {boolean}
 */
function isSafeOutDir(root, outDir) {
  const dir = resolve(root, outDir);
  const rel = relative(dir, resolve(root));
  const holdsRoot = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  return !holdsRoot && parse(dir).root !== dir;
}

/**
 * Chunks for the start of the reports alone. A chunk runs before the entry
 * that imports it, so an error in a chunk that pages share would come before
 * the entry's first import; and a chunk that holds the start beside shared
 * code would run that code first. The logger has its own, because pages
 * without reports load it too. The start module of each page has its own as
 * well: in one, every page would run the starts of all. A group takes along
 * whatever its modules import, so ALL a start module imports has to be named
 * in a group before it, or one page's start would hold it for the others.
 */
const REPORT_CHUNKS = [
  {
    name: 'logger',
    test: /AppFramework[\\/]dist[\\/](?:.*[\\/])?logger(?:-[\w-]+)?\.js$/,
  },
  {
    name: 'error-reports',
    test: /AppFramework[\\/]dist[\\/]utils[\\/](?:app-monitor|report-switch)\.js$/,
  },
  {
    /** @param {string} id */
    name: (id) => `monitor-start-${id.split(/[\\/]/).slice(-2, -1).join('')}`,
    test: /[\\/]monitor-start\.[jt]s$/,
  },
].map((group, index) => ({ ...group, priority: 100 - index }));

/**
 * The first line of an entry's chunk: the start of its reports. The bundler
 * orders a chunk's imports by all pages together, so without this line code
 * that an earlier page shares would run before it.
 *
 * @param {{ isEntry: boolean, imports: string[] }} chunk
 */
function startFirst({ isEntry, imports }) {
  const start = imports.find((file) => /(?:^|\/)monitor-start-/.test(file));
  return isEntry && start !== undefined
    ? `import"./${start.split('/').at(-1)}";`
    : '';
}

/**
 * The build settings every reporting app shares: the version its reports
 * carry, and source maps only where they are uploaded (`hidden`: no bundle
 * points at them). A build without the token makes none, so none can lie on
 * the site.
 *
 * @param {string | undefined} release
 * @param {boolean} isUploading
 */
function reportSettings(release, isUploading) {
  return {
    name: 'error-report-settings',
    config: () => ({
      define: {
        'globalThis.__REPORT_RELEASE__': JSON.stringify(release ?? null),
      },
      build: {
        sourcemap: isUploading ? /** @type {const} */ ('hidden') : false,
        rolldownOptions: {
          output: {
            codeSplitting: { groups: REPORT_CHUNKS },
            banner: startFirst,
          },
        },
      },
    }),
  };
}

/**
 * The plugins of an app that reports errors.
 *
 * Every build gets the version (the full commit) and no source map. With
 * SENTRY_AUTH_TOKEN the build makes maps, the page build's instance gives
 * every bundle a debug id, uploads the maps under that version and then
 * deletes them from the output folder, so they are never deployed; the folder
 * is read from the resolved config, because the site build passes its own
 * `--outDir`. Each worker build gets an instance of its own for the worker
 * bundle's debug id; it deletes nothing. A FAILED UPLOAD FAILS THE BUILD:
 * the maps are gone then, and its reports could never be read. No build
 * telemetry is sent to the service.
 *
 * @template P
 * @param {(options: any) => P} createPlugin
 *   `sentryVitePlugin` from `@sentry/vite-plugin` (passed in: the framework
 *   does not depend on the plugin, the apps do)
 * @param {Record<string, string | undefined>} [env] the environment to read
 *   the token from
 * @param {string | undefined} [release] the version; default the full commit
 * @returns {{
 *   plugins: Array<P | ReturnType<typeof reportSettings> | {
 *     name: string,
 *     apply: 'build',
 *     configResolved: (config: { root: string, build: { outDir: string } }) => void,
 *   }>,
 *   workerPlugins: () => P[],
 * }}
 */
export function sentrySourceMapPlugins(
  createPlugin,
  env = process.env,
  release = fullCommitHash()
) {
  const isUploading = Boolean(env.SENTRY_AUTH_TOKEN);
  const settings = reportSettings(release, isUploading);
  if (!isUploading) return { plugins: [settings], workerPlugins: () => [] };
  /** @type {(glob: string | string[]) => void} */
  let settleMapsGlob = () => {};
  /** @type {Promise<string | string[]>} */
  const mapsGlob = new Promise((settle) => {
    settleMapsGlob = settle;
  });
  const shared = {
    org: SENTRY_ORG,
    project: SENTRY_PROJECT,
    telemetry: false,
    // The page gets the version from `reportSettings`.
    release: { name: release, inject: false },
    errorHandler: (/** @type {Error} */ error) => {
      throw new Error(`Source-map upload failed: ${error.message}`, {
        cause: error,
      });
    },
  };
  const outDirProbe = {
    name: 'sentry-source-map-out-dir',
    apply: /** @type {const} */ ('build'),
    /** @param {{ root: string, build: { outDir: string } }} config */
    configResolved(config) {
      const { root, build } = config;
      // An unsafe folder deletes nothing; the site build's check then fails
      // on the maps left behind (scripts/source-maps-deploy.mjs).
      settleMapsGlob(
        isSafeOutDir(root, build.outDir)
          ? sourceMapGlob(root, build.outDir)
          : []
      );
    },
  };
  return {
    plugins: [
      settings,
      outDirProbe,
      createPlugin({
        ...shared,
        sourcemaps: { filesToDeleteAfterUpload: mapsGlob },
      }),
    ],
    workerPlugins: () => [createPlugin(shared)],
  };
}
