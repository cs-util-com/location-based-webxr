// Tests for scripts/splat-pages-deploy.mjs - the build step that puts the
// splat page at /splat/.
//
// Why these tests matter: the page is built with the Tour Viewer and moved
// afterwards. One left at the old address would answer there instead of the
// site worker's forward, and one that did not arrive would be a 404 that no
// local run shows.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { moveSplatPages } from './splat-pages-deploy.mjs';

/** @type {string} */
let root;

/** @param {string} rel @param {string} text */
function put(rel, text) {
  const file = join(root, ...rel.split('/'));
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, text);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'splat-pages-deploy-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('moveSplatPages', () => {
  it('moves the page, leaves nothing at the old address and touches no other page', () => {
    put('tour/index.html', 'tour');
    put('tour/assets/a.js', 'code');
    put('tour/splat/index.html', 'live');
    moveSplatPages({ siteDir: root });
    expect(readFileSync(join(root, 'splat', 'index.html'), 'utf8')).toBe('live');
    expect(existsSync(join(root, 'tour', 'splat'))).toBe(false);
    expect(existsSync(join(root, 'tour', 'index.html'))).toBe(true);
    expect(existsSync(join(root, 'tour', 'assets', 'a.js'))).toBe(true);
  });

  it('fails when the page was not built, rather than deploying a dead address', () => {
    put('tour/index.html', 'tour');
    expect(() => moveSplatPages({ siteDir: root })).toThrow(/tour\/splat\/index\.html/);
  });

  // Why: moved along, a script or picture of the page's own would be asked for
  // at its old address.
  it('fails when the folder holds anything but the page', () => {
    put('tour/splat/index.html', 'live');
    put('tour/splat/extra.js', '');
    expect(() => moveSplatPages({ siteDir: root })).toThrow(/extra\.js/);
  });

  // Why: a further page has the same file name, but the site worker
  // forwards only addresses it knows, so its own would be a dead one. One at
  // the place of a page that is gone would answer instead of the forward.
  it('fails for a further page, by its path', () => {
    put('tour/splat/index.html', 'live');
    put('tour/splat/view/index.html', 'viewer');
    expect(() => moveSplatPages({ siteDir: root })).toThrow(/view\/index\.html/);
  });
});
