// Tests for scripts/source-maps-deploy.mjs - the site build's check that no
// source map is left in the deploy.
//
// Why these tests matter: every app uploads its source maps to the error
// service and deletes them afterwards, but a failed delete is only logged by
// the upload plugin, so the build stayed green with the maps deployed. This
// check is what makes such a build fail. It asks for no token: a build without
// one makes no maps, and one that did make them put all of them on the live
// site, unnoticed.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { assertNoSourceMapsDeployed } from './source-maps-deploy.mjs';

/** @type {string} */
let root;

/** @param {string} rel */
function put(rel) {
  const file = join(root, ...rel.split('/'));
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, 'x');
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'source-maps-deploy-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('assertNoSourceMapsDeployed', () => {
  it('passes when no app holds a map', () => {
    put('index.html');
    put('tour/assets/index-abc.js');
    put('osm/assets/worker-def.js');
    expect(() => assertNoSourceMapsDeployed({ siteDir: root })).not.toThrow();
  });

  it('fails with a map left at any depth, naming each', () => {
    put('index.html');
    put('recorder/assets/main-xyz.js.map');
    put('tour/assets/index-abc.js');
    put('starter/assets/workers/worker-def.js.map');
    expect(() => assertNoSourceMapsDeployed({ siteDir: root })).toThrow(
      /recorder\/assets\/main-xyz\.js\.map, starter\/assets\/workers\/worker-def\.js\.map/
    );
  });

  it("fails with a map of the start page, which is built at the site's root", () => {
    // Why: a check of the apps' folders alone would not see it.
    put('index.html');
    put('assets/monitor-start-abc.js.map');
    expect(() => assertNoSourceMapsDeployed({ siteDir: root })).toThrow(
      /: assets\/monitor-start-abc\.js\.map\./
    );
  });

  it('fails when nothing is built, rather than passing vacuously', () => {
    expect(() => assertNoSourceMapsDeployed({ siteDir: root })).toThrow(/no page is built/);
  });
});
