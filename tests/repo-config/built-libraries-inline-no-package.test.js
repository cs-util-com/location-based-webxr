// Repo-meta test: a workspace library that apps consume through its built
// `dist` holds no installed package's code.
//
// Why this test matters: `scripts/third-party-licences.mjs` finds a bundled
// package by its path under `node_modules`. The library build inlines an
// imported devDependency into `dist` and only mentions it, so in the app's
// build that code is the library's own file: its licence would be missing on
// the site and nothing would fail. So the library build itself has to refuse.
//
// Each library's REAL build config runs here, on an entry that imports a
// made-up package: a config's text cannot show what the bundler does with it.

import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readTracked, repoRoot, trackedFiles } from './tracked-tree.js';

/** The workspace packages whose `exports` point into a built `dist`. */
const builtLibraries = trackedFiles()
  .filter((path) => /^[^/]+\/package\.json$/.test(path))
  .filter((path) =>
    JSON.stringify(JSON.parse(readTracked(path)).exports ?? '').includes(
      '"./dist/'
    )
  )
  .map((path) => dirname(path));

/** @type {string} */
let temp;

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'built-library-')));
  const dir = join(temp, 'node_modules', 'made-up-library');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'package.json'),
    '{"name":"made-up-library","version":"1.0.0","type":"module","main":"index.js"}'
  );
  writeFileSync(join(dir, 'index.js'), 'export const inlined = () => 42;');
});

afterEach(() => {
  rmSync(temp, { recursive: true, force: true });
});

/**
 * Run a library's build config on one entry of our own.
 *
 * @param {string} library the package's folder
 * @param {string} source the entry's code
 * @returns {{ failed: boolean, output: string }}
 */
function buildEntry(library, source) {
  const packageRoot = join(repoRoot, library);
  const config = pathToFileURL(
    join(packageRoot, 'config', 'tsdown.config.ts')
  ).href;
  writeFileSync(join(temp, 'entry.js'), source);
  writeFileSync(
    join(temp, 'tsdown.config.mjs'),
    `import config from ${JSON.stringify(config)};
export default {
  ...config,
  // tsdown looks for bundled packages only when it finds a package.json.
  cwd: ${JSON.stringify(packageRoot)},
  entry: [${JSON.stringify(join(temp, 'entry.js'))}],
  outDir: ${JSON.stringify(join(temp, 'dist'))},
  dts: false,
};`
  );
  const tsdown = createRequire(join(packageRoot, 'package.json')).resolve(
    'tsdown/package.json'
  );
  try {
    const output = execFileSync(
      process.execPath,
      [
        join(dirname(tsdown), 'dist', 'run.mjs'),
        '--config',
        join(temp, 'tsdown.config.mjs'),
      ],
      { cwd: packageRoot, encoding: 'utf8', stdio: 'pipe' }
    );
    return { failed: false, output };
  } catch (error) {
    const { stdout, stderr } = /** @type {any} */ (error);
    return { failed: true, output: `${stdout}${stderr}` };
  }
}

describe('the libraries apps consume through dist', () => {
  // Why this test matters: the checks below run once per library found here,
  // so finding none, or missing one, would pass without a word.
  it('are found by their exports', () => {
    expect(builtLibraries.sort()).toEqual([
      'GpsPlusSlamJs_AppFramework',
      'GpsPlusSlamJs_Osm',
    ]);
  });

  // Why this test matters: see the head of the file. The error has to name
  // the package, or nobody knows which import to look for.
  it.each(builtLibraries)(
    '%s refuses to inline an installed package, by name',
    (library) => {
      const { failed, output } = buildEntry(
        library,
        'import { inlined } from "made-up-library"; export const x = inlined();'
      );
      expect(output).toContain('made-up-library');
      expect(failed).toBe(true);
    },
    60_000
  );

  // Why this test matters: a build that fails for any other reason would pass
  // the check above; the same build without the import has to work.
  it.each(builtLibraries)(
    '%s builds an entry without one',
    (library) => {
      const { failed, output } = buildEntry(library, 'export const x = 42;');
      expect(failed, output).toBe(false);
      const built = join(temp, 'dist', 'entry.js');
      expect(existsSync(built) && readFileSync(built, 'utf8')).toContain('42');
    },
    60_000
  );
});
