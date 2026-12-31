// Repo-meta test: one place puts a city together.
//
// WHY. The map demo and the Tour Editor draw the same city. While each of
// them called the library's building and drawing functions itself, every
// improvement reached one app and not the other: the editor had no water, and
// a third copy in the globe lab read coarser heights than both. The shared
// assembly is the Osm library's `src/city/` and the Globe package; an app
// asks it for a city. An app file that imports the pieces itself starts the
// next copy, so it fails here.
//
// THE LIST ONLY SHRINKS. `EXCEPTIONS` names the files that still do, each
// with what has to move before it can go. A file that no longer needs its
// entry fails too, so nobody can slip back in under an old one.
//
// WHAT IT CANNOT SEE. A function reached through another object (the look
// studies hand `buildCity` on in a context), or a re-export under a new name.

import { describe, it, expect } from 'vitest';

import { readTracked, trackedFiles } from './tracked-tree.js';

/** The functions and classes that turn map data into a drawn city. */
const PIECES = new Set([
  // The data and the build (worker side).
  'loadCityData',
  'buildCity',
  'buildCityDetails',
  'buildCityGroundTint',
  'buildStreetLights',
  'buildWaterSurface',
  'fountainJets',
  // The drawing (page side).
  'buildingObjects',
  'cityObjects',
  'roadObjects',
  'streetFurnitureObjects',
  'treeObjects',
  'OpenWaterSurface',
  'FountainSpray',
]);

/** Where the pieces are made and put together. */
const SHARED = [
  'GpsPlusSlamJs_AppFramework/src/',
  'GpsPlusSlamJs_Globe/src/',
  'GpsPlusSlamJs_Osm/src/',
];

const DEMO = 'GpsPlusSlamJs_OsmDemo/src/';
const LABS = 'GpsPlusSlamJs_DesignSystem/labs/';

/** Files that still import a piece, and what has to move first. */
const EXCEPTIONS = {
  [`${DEMO}mesh-layers.ts`]: 'the layers of one cell',
  [`${DEMO}worker/city-builder.ts`]: 'the painted ground and the cell order',
  [`${DEMO}worker/city-near.ts`]: 'what is drawn near the camera',
  [`${DEMO}worker/city-part.ts`]: 'the build of one cell',
  // Two shells: they only hand the library to the shared worker core.
  'GpsPlusSlamJs_TourViewer/src/editor3d/globe-city-worker.ts':
    'one worker for both apps',
  [`${LABS}globe/globe-city-worker.js`]: 'one worker for both apps',
  // Studies of a look, no app's city: they may stay.
  [`${LABS}building-geometry/building-geometry.js`]: 'nothing, a study',
  [`${LABS}city-look/city-look-harness.js`]: 'nothing, a study',
};

/**
 * What each app has to take from the shared city, and in which file. Without
 * it an app that drops a layer, or draws one of its own under another name,
 * would pass the list above.
 */
const SHARED_USE = [
  [`${DEMO}worker/city-builder.ts`, 'buildCityWater', 'osm-h3'],
  [`${DEMO}building-view.ts`, 'OpenWaterView', 'gps-plus-slam-globe/city'],
  [
    'GpsPlusSlamJs_TourViewer/src/editor3d/globe-city-worker.ts',
    'buildCityWater',
    'osm-h3',
  ],
  [
    'GpsPlusSlamJs_TourViewer/src/editor3d/editor3d-globe.ts',
    'createReliefWater',
    'gps-plus-slam-globe/city',
  ],
];

const IMPORT = /\bimport\s+(?!type\b)([^;'"]*?)\s*\bfrom\s*["']([^"']+)["']/g;
const CITY_MODULE = /^osm-h3(?:\/|$)|^\/osm-lib\//;

/**
 * The pieces `source` imports as values, sorted. A namespace import of the
 * library counts as `*`: it reaches every piece unseen.
 *
 * @param {string} source
 * @returns {string[]}
 */
export function importedPieces(source) {
  const found = new Set();
  for (const [, clause, from] of source.matchAll(IMPORT)) {
    if (clause.startsWith('*')) {
      if (CITY_MODULE.test(from)) {
        found.add('*');
      }
      continue;
    }
    const names = /\{([^}]*)\}/.exec(clause)?.[1] ?? '';
    for (const part of names.replace(/\/\/.*$/gm, '').split(',')) {
      const name = part.trim().split(/\s+as\s+/)[0];
      if (PIECES.has(name)) {
        found.add(name);
      }
    }
  }
  return [...found].sort();
}

/** Source that ships: no test, bench, fixture page or vendored file. */
const ships = (f) =>
  !/\.(?:test|spec|bench)\.[cm]?[jt]s$/.test(f) &&
  !/\.d\.ts$/.test(f) &&
  !/(?:^|\/)(?:node_modules|public|vendor|playwright-tests|test-utils|tests|scripts)\//.test(
    f
  ) &&
  !SHARED.some((dir) => f.startsWith(dir));

describe('importedPieces', () => {
  // Why: a matcher that misses a spelling lets the next copy in silently.
  it('sees a piece in a long, renamed or side by side import', () => {
    expect(
      importedPieces(
        'import {\n  type City,\n  buildCity as make, // the build\n  frame,\n} from "osm-h3";\nimport { FountainSpray } from "x/fountain-spray";'
      )
    ).toEqual(['FountainSpray', 'buildCity']);
  });

  it('counts a namespace import of the library, and of nothing else', () => {
    expect(importedPieces('import * as osm from "osm-h3";')).toEqual(['*']);
    expect(importedPieces('import * as THREE from "three";')).toEqual([]);
  });

  it('leaves types, comments and other names alone', () => {
    expect(
      importedPieces(
        '// buildCity runs in the worker\nimport type { buildCity } from "osm-h3";\nimport { cityGround } from "osm-h3";'
      )
    ).toEqual([]);
  });
});

describe('one city assembly', () => {
  const files = trackedFiles('*.ts', '*.js', '*.mjs').filter(ships);
  const users = files.filter((f) => importedPieces(readTracked(f)).length > 0);

  // Why: the point of this file, see the top.
  it('no file outside the shared folders puts a city together', () => {
    expect(files.length).toBeGreaterThan(300);
    const unlisted = users
      .filter((f) => !Object.hasOwn(EXCEPTIONS, f))
      .map((f) => `${f}: ${importedPieces(readTracked(f)).join(', ')}`);
    expect(
      unlisted,
      'use the shared city (gps-plus-slam-globe, osm-h3 src/city) instead'
    ).toEqual([]);
  });

  // Why: the demo had water and the editor none for months, and no test said so.
  it.each(SHARED_USE)('%s takes %s from %s', (file, name, from) => {
    const taken = [...readTracked(file).matchAll(IMPORT)]
      .filter(([, , source]) => source === from)
      .flatMap(([, clause]) => clause.match(/\w+/g) ?? []);
    expect(taken).toContain(name);
  });

  // Why: an entry nobody needs any more would let the next copy in unseen.
  it('every exception is still needed', () => {
    const stale = Object.keys(EXCEPTIONS).filter((f) => !users.includes(f));
    expect(stale, 'delete these entries').toEqual([]);
  });
});
