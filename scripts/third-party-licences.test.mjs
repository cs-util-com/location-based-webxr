// Tests for scripts/third-party-licences.mjs - the Vite plugin that puts the
// licence of every third-party package a build bundles into its output.
//
// Why these tests matter: a production build strips every licence comment,
// and MIT, BSD and Apache-2.0 all ask for their text to travel with each
// copy. What is missing here is missing on the site, and no page looks any
// different for it. So each test runs a REAL Vite build of a small app with
// packages of its own in `node_modules`: only a real build shows whether a
// module reached the bundle through the page, a worker or a style sheet.

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { thirdPartyLicences } from './third-party-licences.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
// The root package has no Vite of its own; the apps' is the one that counts.
const appRequire = createRequire(
  join(repoRoot, 'GpsPlusSlamJs_MinimalExample', 'package.json')
);
const { build } = await import(pathToFileURL(appRequire.resolve('vite')).href);

const BUILD_TIMEOUT_MS = 60_000;

/** @type {string} */
let root;

/** @param {string} rel @param {string} text */
function put(rel, text) {
  const file = join(root, ...rel.split('/'));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

/**
 * An installed package with an `index.js` that has a side effect (so a build
 * keeps it) and, unless `licence` is null, a licence file.
 *
 * @param {string} name
 * @param {{ licence?: string | null, files?: Record<string, string>, version?: string }} [options]
 */
function putPackage(name, { licence = `Licence of ${name}`, files = {}, version = '1.2.3' } = {}) {
  const dir = `node_modules/${name}`;
  put(
    `${dir}/package.json`,
    JSON.stringify({
      name,
      version,
      type: 'module',
      main: 'index.js',
      license: 'MIT',
      homepage: `https://example.org/${name}`,
    })
  );
  put(`${dir}/index.js`, `globalThis.log?.(${JSON.stringify(name)});\nexport const used = 1;\n`);
  if (licence !== null) put(`${dir}/LICENSE`, licence);
  for (const [file, text] of Object.entries(files)) put(`${dir}/${file}`, text);
}

/**
 * Build the app and return its `third-party-licenses/` files, name to text.
 *
 * @param {Record<string, unknown>[]} [plugins]
 * @returns {Promise<Map<string, string>>}
 */
async function served(plugins = []) {
  const { output } = await build({
    configFile: false,
    root,
    logLevel: 'silent',
    plugins: [thirdPartyLicences(), ...plugins],
    build: { write: false },
  });
  const prefix = 'third-party-licenses/';
  return new Map(
    output
      .filter((file) => file.fileName.startsWith(prefix))
      .map((file) => [file.fileName.slice(prefix.length), String(file.source)])
  );
}

beforeEach(() => {
  // The real path: Vite compares real paths, and a temp folder may be a link.
  root = realpathSync(mkdtempSync(join(tmpdir(), 'third-party-licences-')));
  put('index.html', '<script type="module" src="./main.js"></script>');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('thirdPartyLicences', () => {
  // Why this test matters: it is the plugin's whole job, for the names and
  // addresses the deployed Tour Viewer already uses.
  it('serves the licence and NOTICE of a bundled package, and names it', async () => {
    putPackage('@scope/alpha', { files: { 'NOTICE.txt': 'Notice of alpha' } });
    put('main.js', 'import "@scope/alpha";');

    const files = await served();

    expect([...files.keys()].sort()).toEqual([
      'NOTICE.txt',
      'scope-alpha-LICENSE.txt',
      'scope-alpha-NOTICE.txt',
    ]);
    expect(files.get('scope-alpha-LICENSE.txt')).toBe('Licence of @scope/alpha');
    expect(files.get('scope-alpha-NOTICE.txt')).toBe('Notice of alpha');
    expect(files.get('NOTICE.txt')).toContain(
      '- @scope/alpha 1.2.3 (https://example.org/@scope/alpha) - MIT'
    );
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: Vite bundles a worker on its own and hands the
  // page build finished text, so the page's chunks never name its packages.
  it('serves the licence of a package only a worker bundles', async () => {
    putPackage('in-worker');
    put('worker.js', 'import "in-worker";');
    put(
      'main.js',
      'new Worker(new URL("./worker.js", import.meta.url), { type: "module" });'
    );
    expect((await served()).has('in-worker-LICENSE.txt')).toBe(true);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: the plugin adds itself to the workers' plugins;
  // replacing the app's own would switch off their error reporting quietly.
  it("keeps the app's own worker plugins", async () => {
    put('worker.js', 'globalThis.log("x");');
    put(
      'main.js',
      'new Worker(new URL("./worker.js", import.meta.url), { type: "module" });'
    );
    let ran = false;
    await build({
      configFile: false,
      root,
      logLevel: 'silent',
      plugins: [thirdPartyLicences()],
      worker: {
        plugins: () => [
          {
            name: 'own',
            buildStart() {
              ran = true;
            },
          },
        ],
      },
      build: { write: false },
    });
    expect(ran).toBe(true);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: a style sheet that imports a package's style
  // sheet becomes one module, and the package shows up in no module list.
  it('serves the licence of a package only a style sheet imports, at any depth', async () => {
    putPackage('styles', { files: { 'dist/look.css': '.a { color: red; }' } });
    put('main.js', 'import "./own.css";');
    put('own.css', '@import "./more.css";');
    put('more.css', '/* @import "not-this-one"; */ @import "styles/dist/look.css";');
    expect((await served()).has('styles-LICENSE.txt')).toBe(true);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: a file fetched by address (a WASM binary) is a
  // copy of the package even when none of its code is in a chunk.
  it('serves the licence of a package only a file is taken from', async () => {
    putPackage('binary', { files: { 'big.wasm': 'x'.repeat(5000) } });
    put(
      'main.js',
      'document.title = new URL("./node_modules/binary/big.wasm", import.meta.url).href;'
    );
    expect((await served()).has('binary-LICENSE.txt')).toBe(true);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: this is what makes a forgotten licence loud. A
  // package without a text cannot be shipped by copying; someone must decide.
  it('fails the build for a package without a licence file, by name', async () => {
    putPackage('no-terms', { licence: null });
    put('main.js', 'import "no-terms";');
    await expect(served()).rejects.toThrow(/no-terms 1\.2\.3 has no licence file/);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: a plugin may inline a library under a virtual id,
  // which belongs to no package; only a failure makes someone look.
  it('fails the build for a virtual module it does not know', async () => {
    put('main.js', 'import "inlined";');
    const inlined = {
      name: 'inliner',
      /** @param {string} id */
      resolveId: (id) => (id === 'inlined' ? '\0inliner/library.js' : null),
      /** @param {string} id */
      load: (id) => (id === '\0inliner/library.js' ? 'globalThis.log(1);' : null),
    };
    await expect(served([inlined])).rejects.toThrow(/inliner\/library\.js/);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: a notice for code that is not there is wrong too,
  // and `package.json` or the import graph would list exactly that.
  it('leaves out an imported package whose code was dropped', async () => {
    putPackage('dropped', { files: { 'index.js': 'export const unused = 1;' } });
    putPackage('kept');
    put('main.js', 'import { unused } from "dropped"; import "kept";');
    const names = [...(await served()).keys()];
    expect(names).toContain('kept-LICENSE.txt');
    expect(names.filter((name) => name.startsWith('dropped'))).toEqual([]);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: the project's own library carries its own terms,
  // which are not third-party, but it also passes on another author's code,
  // whose notice has to travel.
  it("serves an own package's third-party notices and not its own terms", async () => {
    putPackage('gps-plus-slam-js', {
      licence: 'Our own terms',
      files: { 'THIRD-PARTY-NOTICES.md': 'Someone else, MIT' },
    });
    put('main.js', 'import "gps-plus-slam-js";');
    const files = await served();
    expect([...files.keys()].sort()).toEqual([
      'NOTICE.txt',
      'gps-plus-slam-js-THIRD-PARTY-NOTICES.txt',
    ]);
    expect([...files.values()].join('\n')).not.toContain('Our own terms');
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: zip.js, zxing-wasm, Spark, Rapier and Sentry hold
  // other people's code their licence file does not mention.
  it('names the code inside a package and serves its text', async () => {
    putPackage('@zip.js/zip.js');
    put('main.js', 'import "@zip.js/zip.js";');
    const files = await served();
    expect(files.get('sjcl-LICENSE.txt')).toContain('Emily Stark');
    expect(files.get('zlib-LICENSE.txt')).toContain('Jean-loup Gailly');
    expect(files.get('NOTICE.txt')).toContain('SJCL');
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: Apache-2.0, section 4(b), asks a changed copy to
  // say so, and the workspace patches this package.
  it('says that a patched package is modified, and by which patch', async () => {
    putPackage('3d-tiles-renderer', { version: '0.5.3' });
    put('main.js', 'import "3d-tiles-renderer";');
    expect((await served()).get('NOTICE.txt')).toMatch(
      /3d-tiles-renderer 0\.5\.3[^\n]*\n[^-]*MODIFIED[^\n]*\n?[^\n]*patches\/3d-tiles-renderer@0\.5\.3\.patch/
    );
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: two versions of one package may have two texts,
  // and one file name would silently keep only one of them.
  it('serves the licence of both copies when a package is bundled twice', async () => {
    putPackage('twice', { licence: 'Text one' });
    putPackage('outer');
    put('node_modules/outer/index.js', 'import "twice"; globalThis.log(2);');
    put('node_modules/outer/node_modules/twice/package.json', '{"name":"twice","version":"2.0.0","main":"index.js"}');
    put('node_modules/outer/node_modules/twice/index.js', 'globalThis.log("two");');
    put('node_modules/outer/node_modules/twice/LICENSE', 'Text two');
    put('main.js', 'import "twice"; import "outer";');
    const files = await served();
    expect(files.get('twice-1.2.3-LICENSE.txt')).toBe('Text one');
    expect(files.get('twice-2.0.0-LICENSE.txt')).toBe('Text two');
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: tools keep folders of their own in `node_modules`
  // (the blog's tests build there), and such a folder is not a package.
  it('takes a dot folder in node_modules for no package', async () => {
    put('node_modules/.tmp/page/code.js', 'globalThis.log(1);');
    put('main.js', 'import "./node_modules/.tmp/page/code.js";');
    expect([...(await served()).keys()]).toEqual([]);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: a page of our own code alone (some blog pages) would
  // otherwise serve a list that announces packages and names none.
  it('writes nothing for a build without third-party code', async () => {
    put('main.js', 'document.title = "x";');
    expect((await served()).size).toBe(0);
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: an app's NOTICE lies beside its source; only the
  // build output reaches the site.
  it("opens NOTICE.txt with the app's own NOTICE", async () => {
    put('NOTICE', 'My App\nCopyright me\n');
    putPackage('alpha');
    put('main.js', 'import "alpha";');
    const files = await served();
    expect(files.get('NOTICE.txt')).toMatch(/^My App\nCopyright me\n/);
    expect(readFileSync(join(root, 'NOTICE'), 'utf8')).toBe('My App\nCopyright me\n');
  }, BUILD_TIMEOUT_MS);
});
