// @ts-check
/**
 * The site build's check that no app deploys a source map: each uploads its
 * maps to the error service and deletes them.
 *
 * @see source-maps-deploy.mjs.md
 */

import { existsSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Throws when a `*.map` file is left anywhere under `siteDir`, the root
 * included, where the start page is built, naming every such file, or when
 * there is no built page at all (a check of nothing must not pass). With the
 * upload token the maps are deleted after the upload, without it none are
 * built, so there is never one to deploy.
 *
 * @param {{ siteDir: string }} options
 *   `siteDir` is the combined deploy folder (`dist-site`)
 */
export function assertNoSourceMapsDeployed({ siteDir }) {
  if (!existsSync(join(siteDir, 'index.html'))) {
    throw new Error(`Source-map check: no page is built in ${siteDir}.`);
  }
  const left = readdirSync(siteDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.map'))
    .map((entry) =>
      relative(siteDir, join(entry.parentPath, entry.name)).replaceAll('\\', '/')
    )
    .sort();
  if (left.length > 0) {
    throw new Error(
      `Source maps would be deployed (their deletion after the upload failed): ` +
        `${left.join(', ')}. See the build log's Sentry plugin lines.`
    );
  }
}
