// Tests for scripts/splat-pages-deploy.mjs - the build step that puts the
// splat pages at /splat/.
//
// Why these tests matter: the pages are built with the Tour Viewer and moved
// afterwards. A page left at the old address would answer there instead of the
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
  it('moves the pages, leaves nothing at the old address and touches no other page', () => {
    put('tour/index.html', 'tour');
    put('tour/assets/a.js', 'code');
    put('tour/splat/index.html', 'live');
    put('tour/splat/view/index.html', 'viewer');
    put('tour/splat/old/index.html', 'older maker');
    moveSplatPages({ siteDir: root });
    expect(readFileSync(join(root, 'splat', 'index.html'), 'utf8')).toBe('live');
    expect(readFileSync(join(root, 'splat', 'view', 'index.html'), 'utf8')).toBe('viewer');
    expect(readFileSync(join(root, 'splat', 'old', 'index.html'), 'utf8')).toBe('older maker');
    expect(existsSync(join(root, 'tour', 'splat'))).toBe(false);
    expect(existsSync(join(root, 'tour', 'index.html'))).toBe(true);
    expect(existsSync(join(root, 'tour', 'assets', 'a.js'))).toBe(true);
  });

  it('fails when a page was not built, rather than deploying a dead address', () => {
    put('tour/splat/index.html', 'live');
    expect(() => moveSplatPages({ siteDir: root })).toThrow(/tour\/splat\/view\/index\.html/);
  });

  // Why: moved along, a script or picture of the pages' own would be asked for
  // at its old address.
  it('fails when the folder holds anything but the pages', () => {
    put('tour/splat/index.html', 'live');
    put('tour/splat/view/index.html', 'viewer');
    put('tour/splat/old/index.html', 'older maker');
    put('tour/splat/extra.js', '');
    expect(() => moveSplatPages({ siteDir: root })).toThrow(/extra\.js/);
  });

  // Why: a further page has the same file name as the others, but the site worker
  // forwards only their addresses, so its own old address would be a dead one.
  it('fails for a further page, by its path', () => {
    put('tour/splat/index.html', 'live');
    put('tour/splat/view/index.html', 'viewer');
    put('tour/splat/old/index.html', 'older maker');
    put('tour/splat/help/index.html', 'help');
    expect(() => moveSplatPages({ siteDir: root })).toThrow(/help\/index\.html/);
  });
});
