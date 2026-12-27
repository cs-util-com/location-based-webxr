// Repo-meta test: every Vite build whose output reaches a visitor serves the
// licences of the libraries it bundles.
//
// Why this test matters: `scripts/third-party-licences.mjs` cannot be
// forgotten INSIDE an app that uses it (it reads the bundle, and fails on a
// package without a licence), but an app added without the plugin would ship
// three.js without its notice, and nothing on the page or in its build would
// show it.
//
// COVERAGE LIMIT: it reads the configs' text. That the plugin does its work in
// a real build is `scripts/third-party-licences.test.mjs`, and that the files
// are in the assembled site is `assertSiteTree` in `scripts/build-site.mjs`.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { readTracked, repoRoot, trackedFiles } from './tracked-tree.js';

/** Code without its comments: a commented-out call is no call. */
const codeOf = (/** @type {string} */ path) =>
  readTracked(path).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');

const usesPlugin = (/** @type {string} */ path) =>
  /from\s+["'][./]*scripts\/third-party-licences\.mjs["']/.test(codeOf(path)) &&
  /plugins:\s*\[[\s\S]*?\bthirdPartyLicences\(\)/.test(codeOf(path));

describe('the licences of bundled libraries', () => {
  // Why this test matters: see the head of the file.
  it('are served by every app with a Vite config', () => {
    const configs = trackedFiles().filter((path) =>
      /(?:^|\/)vite\.config\.[cm]?[jt]s$/.test(path)
    );
    // The guard sees the apps at all: the site build has nine of them.
    expect(configs.length).toBeGreaterThanOrEqual(9);
    expect(configs.filter((path) => !usesPlugin(path))).toEqual([]);
  });

  // Why this test matters: the blog bundles its page scripts with Vite too,
  // without a config file the check above could find.
  it('are served by the blog pages with a script', () => {
    expect(
      usesPlugin('GpsPlusSlamJs_Landing/scripts/blog/designed-page.mjs')
    ).toBe(true);
  });

  // Why this test matters: the site build fails when an app's files are not
  // in the assembled site, but only for the apps its list names.
  it('are required of every app the site build assembles', () => {
    const script = readFileSync(
      join(repoRoot, 'scripts', 'build-site.mjs'),
      'utf8'
    );
    const built = [...script.matchAll(/'--base=(\/[\w-]*\/?)'/g)].map((m) => m[1]);
    const list = /const LICENCE_SERVING_APPS = \[([\s\S]*?)\];/.exec(script)?.[1];
    const named = [...(list ?? '').matchAll(/'([^']*)'/g)].map((m) => m[1]);
    expect(named.sort()).toEqual(built.sort());
  });

  // Why this test matters: the hand-kept list of code inside packages can only
  // be held against all pages together, so the site build is the one place that
  // sees an entry nobody needs. Without the call it would go unnoticed.
  it('are checked by the site build for a listed package no page bundles', () => {
    const script = readTracked('scripts/build-site.mjs');
    expect(script).toMatch(/^assertEmbeddedCodeListCurrent\(\);$/m);
    expect(script).toMatch(/\bunbundledEntries\(notices\)/);
  });
});
