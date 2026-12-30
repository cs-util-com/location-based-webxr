// Repo-meta test: every app of the site uploads its source maps, and the check
// for maps left behind runs once all of them are built.
//
// Why this test matters: an app whose Vite config lacks the plugins sends
// reports without a version and with lines nobody can read, and nothing else
// says so. An app built after the check could deploy its maps unseen.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

import { repoRoot } from './tracked-tree.js';

const BUILD_SITE = readFileSync(
  join(repoRoot, 'scripts', 'build-site.mjs'),
  'utf-8',
);

/** Package name -> its Vite config's text, for every package that has one. */
function viteConfigs() {
  const configs = new Map();
  for (const folder of readdirSync(repoRoot)) {
    const manifest = join(repoRoot, folder, 'package.json');
    if (!folder.startsWith('GpsPlusSlamJs_') || !existsSync(manifest)) continue;
    const config = ['vite.config.ts', 'config/vite.config.ts']
      .map((path) => join(repoRoot, folder, path))
      .find((path) => existsSync(path));
    if (config !== undefined) {
      const { name } = JSON.parse(readFileSync(manifest, 'utf-8'));
      configs.set(name, readFileSync(config, 'utf-8'));
    }
  }
  return configs;
}

/** Every `vite build` of the site build: the package, its place in the script. */
const builds = [
  ...BUILD_SITE.matchAll(/'--filter',\s*'([^']+)',\s*'exec',\s*'vite',\s*'build'/g),
].map((match) => ({ name: match[1], at: match.index }));

describe('the source maps of the apps of the site', () => {
  it('finds the apps, the start page at the root included', () => {
    expect(builds.length).toBeGreaterThanOrEqual(9);
    expect(builds.map(({ name }) => name)).toContain('gps-plus-slam-landing');
  });

  it.each(builds)('$name gets its version and uploads its maps', ({ name }) => {
    expect(viteConfigs().get(name)).toMatch(
      /^ .*\.\.\.errorReportPlugins\(\)|^const sentry = sentrySourceMapPlugins\([\s\S]*\.\.\.sentry\.plugins\b/m,
    );
  });

  it('is checked after every app is built', () => {
    const check = BUILD_SITE.indexOf(
      'assertNoSourceMapsDeployed({ siteDir: distSite })',
    );
    expect(check).toBeGreaterThan(-1);
    for (const { name, at } of builds) {
      expect(at, `${name} is built after the check`).toBeLessThan(check);
    }
  });
});
