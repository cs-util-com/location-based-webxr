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
import { parse } from 'yaml';

import { thirdPartyLicences, unbundledEntries } from './third-party-licences.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
// The root package has no Vite of its own; the apps' is the one that counts.
const appRequire = createRequire(
  join(repoRoot, 'GpsPlusSlamJs_MinimalExample', 'package.json')
);
const { build } = await import(pathToFileURL(appRequire.resolve('vite')).href);

const BUILD_TIMEOUT_MS = 60_000;

const lockedPackages = Object.keys(
  parse(readFileSync(join(repoRoot, 'pnpm-lock.yaml'), 'utf8')).packages
);

/**
 * The versions of a package the workspace installs.
 *
 * @param {string} name
 */
const installedVersions = (name) =>
  lockedPackages
    .filter((key) => key.startsWith(`${name}@`))
    .map((key) => key.slice(name.length + 1));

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

  // Why this test matters: two style sheets may import each other; following
  // them without end would crash the build with a stack overflow.
  it('follows style sheets that import each other only once', async () => {
    putPackage('styles', { files: { 'look.css': '.a { color: red; }' } });
    put('main.js', 'import "./one.css";');
    put('one.css', '@import "./two.css"; .one { color: red; }');
    put('two.css', '@import "./one.css"; @import "styles/look.css";');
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

  // Why this test matters: this library is under the MIT License, which asks
  // for its text in every copy, and its npm package does not hold that text.
  // The version is the installed one: an update without a new look at the
  // terms is red here, before any app is built.
  it('serves the text kept here for a package that ships none', async () => {
    const versions = installedVersions('signalsmith-stretch');
    expect(versions).not.toEqual([]);
    for (const version of versions) {
      putPackage('signalsmith-stretch', { licence: null, version });
      put('main.js', 'import "signalsmith-stretch";');
      const files = await served();
      expect(files.get('signalsmith-stretch-LICENSE.txt')).toContain('Geraint Luff');
      expect(files.get('signalsmith-linear-LICENSE.txt')).toContain('Signalsmith Audio');
      expect(files.get('NOTICE.txt')).toMatch(
        /- signalsmith-stretch [^\n]*MIT\n[^-]*signalsmith-linear/
      );
    }
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: a later version may come under other terms, or
  // bring its own text, and the one kept here would still be served.
  it('fails the build when the text kept here is of another version', async () => {
    putPackage('signalsmith-stretch', { licence: null, version: '99.0.0' });
    put('main.js', 'import "signalsmith-stretch";');
    await expect(served()).rejects.toThrow(
      /signalsmith-stretch 99\.0\.0 has no licence file[^]*signalsmith-stretch-LICENSE\.txt/
    );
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

  // Why this test matters: the build tools add these two for an import with a
  // variable in its path and for a WebAssembly module. They are their own
  // glue; failing on them would send someone looking for a licence that is
  // not missing.
  it.each([
    ['rolldown_dynamic_import_helper.js', 'const name = location.hash; import(`./parts/${name}.js`);'],
    ['vite/wasm-helper.js', 'import init from "./code.wasm?init"; init();'],
  ])('takes %s for the glue of the build tools', async (helper, code) => {
    put('parts/one.js', 'globalThis.log(1);');
    put('parts/two.js', 'globalThis.log(2);');
    put('code.wasm', '\0asm');
    put('main.js', code);
    /** @type {string[]} */
    const ids = [];
    const spy = {
      name: 'spy',
      /** @param {unknown} _options @param {Record<string, any>} bundle */
      generateBundle(_options, bundle) {
        for (const file of Object.values(bundle)) ids.push(...(file.moduleIds ?? []));
      },
    };
    expect((await served([spy])).size).toBe(0);
    // The build holds the helper at all, under the id the list names.
    expect(ids).toContain(`\0${helper}`);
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

  // Why this test matters: a workspace package is bundled from its folder, not
  // from node_modules, and the map library holds a climate grid whose licence
  // asks for its text in every copy.
  it("serves the third-party notices of the workspace's map library", async () => {
    const grid = join(repoRoot, 'GpsPlusSlamJs_Osm/src/region/climate-grid.ts');
    put(
      'main.js',
      `import { CLIMATE_RUNS } from ${JSON.stringify(grid)}; globalThis.log(CLIMATE_RUNS);`
    );
    const files = await served();
    expect([...files.keys()].sort()).toEqual([
      'NOTICE.txt',
      'osm-h3-THIRD-PARTY-NOTICES.txt',
    ]);
    expect(files.get('osm-h3-THIRD-PARTY-NOTICES.txt')).toContain('CWRU SDLE LAB');
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: no build can see other people's code inside a
  // package, so the list is kept by hand, and an entry lost from it would be
  // missed by nobody. The version is the installed one: an update without a
  // look at the entry is red here, before any app is built.
  it.each([
    ['@zip.js/zip.js', ['SJCL', 'zlib'], { 'sjcl-LICENSE.txt': 'Emily Stark', 'zlib-LICENSE.txt': 'Jean-loup Gailly' }],
    ['@sentry/browser-utils', ['web-vitals'], { 'web-vitals-LICENSE.txt': 'Apache License' }],
    ['@adobe/spz', ['Zstandard', 'zlib'], { 'zstd-LICENSE.txt': 'Meta Platforms', 'zlib-LICENSE.txt': 'Jean-loup Gailly' }],
    ['zxing-wasm', ['zxing-cpp'], { 'zxing-cpp-LICENSE.txt': 'Apache License' }],
    ['qrcode', ['Kazuhiko'], {}],
    ['@dimforge/rapier3d-compat', ['parry3d', 'nalgebra'], {}],
    ['@sparkjsdev/spark', ['fflate', 'zlib-rs'], {}],
  ])('names the code inside %s and serves its text', async (name, named, texts) => {
    const versions = installedVersions(name);
    expect(versions).not.toEqual([]);
    for (const version of versions) {
      putPackage(name, { version });
      put('main.js', `import ${JSON.stringify(name)};`);
      const files = await served();
      for (const word of named) expect(files.get('NOTICE.txt')).toContain(word);
      for (const [file, words] of Object.entries(texts)) {
        expect(files.get(file)).toContain(words);
      }
    }
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: an update may bring other code into the package.
  // The build stops, and its message has to say what to look at, because
  // raising the number alone would make the check worthless.
  it('fails the build when a listed package has another version than the one checked', async () => {
    putPackage('zxing-wasm', { version: '99.0.0' });
    put('main.js', 'import "zxing-wasm";');
    const [installed] = installedVersions('zxing-wasm');
    const error = await served().then(() => '', String);
    expect(error).toContain('zxing-wasm 99.0.0');
    expect(error).toContain(`checked against ${installed}`);
    expect(error).toContain('holds zxing-cpp');
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: an entry for a package no page bundles any more is
  // read by nobody and goes stale; only all pages together can show it.
  it('names the listed packages that no NOTICE of the site has', async () => {
    const [version] = installedVersions('zxing-wasm');
    putPackage('zxing-wasm', { version });
    put('main.js', 'import "zxing-wasm";');
    const notice = (await served()).get('NOTICE.txt') ?? '';
    const all = unbundledEntries([]);
    expect(all).toContain('zxing-wasm');
    expect(unbundledEntries(['', notice])).toEqual(
      all.filter((name) => name !== 'zxing-wasm')
    );
  }, BUILD_TIMEOUT_MS);

  // Why this test matters: a reader finds a text only through this list, and
  // the names differ: two versions carry theirs, the project's own library
  // has no licence file here, some packages pass on notices.
  it('names every served file in NOTICE.txt, and no file that is not there', async () => {
    putPackage('@scope/alpha', { files: { NOTICE: 'n', 'THIRD-PARTY-NOTICES.txt': 't' } });
    const [zip] = installedVersions('@zip.js/zip.js');
    putPackage('@zip.js/zip.js', { version: zip });
    putPackage('gps-plus-slam-js', { files: { 'THIRD-PARTY-NOTICES.md': 'x' } });
    putPackage('twice');
    putPackage('outer');
    put('node_modules/outer/index.js', 'import "twice"; globalThis.log(2);');
    put('node_modules/outer/node_modules/twice/package.json', '{"name":"twice","version":"2.0.0","main":"index.js"}');
    put('node_modules/outer/node_modules/twice/index.js', 'globalThis.log("two");');
    put('node_modules/outer/node_modules/twice/LICENSE', 'Text two');
    put(
      'main.js',
      'import "@scope/alpha"; import "@zip.js/zip.js"; import "gps-plus-slam-js"; import "twice"; import "outer";'
    );
    const files = await served();
    const named = files.get('NOTICE.txt')?.match(/[^\s,;:]+\.txt/g) ?? [];
    expect([...new Set(named)].sort()).toEqual(
      [...files.keys()].filter((name) => name !== 'NOTICE.txt').sort()
    );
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

  // Why this test matters: one version can lie in two folders (two sets of
  // peers). Listing it twice is wrong, and the version in its file name would
  // move the licence to another address whenever a second folder appears.
  it('lists one version once, however many folders hold it', async () => {
    putPackage('same', { files: { NOTICE: 'Notice of same' } });
    putPackage('outer');
    put('node_modules/outer/index.js', 'import "same"; globalThis.log(2);');
    for (const file of ['package.json', 'index.js', 'LICENSE', 'NOTICE']) {
      put(
        `node_modules/outer/node_modules/same/${file}`,
        readFileSync(join(root, 'node_modules', 'same', file), 'utf8')
      );
    }
    put('main.js', 'import "same"; import "outer";');
    const files = await served();
    expect([...files.keys()].filter((name) => name.startsWith('same')).sort()).toEqual([
      'same-LICENSE.txt',
      'same-NOTICE.txt',
    ]);
    expect(files.get('NOTICE.txt')?.match(/^- same /gm)).toHaveLength(1);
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
