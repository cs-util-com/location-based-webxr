// @ts-check
/**
 * The Vite plugin that serves, with every built page, the licence of each
 * third-party package its bundle holds.
 *
 * Why not Vite's own `build.license`: it does not run in worker builds, does
 * not see a package reached through a style sheet or as a file, leaves out
 * NOTICE files, and passes over a package without a licence text in silence.
 *
 * @see third-party-licences.mjs.md
 */

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** The folder of a build's output that holds the texts. */
const OUT_FOLDER = 'third-party-licenses';

/** The texts that packages owe but do not ship. */
const KEPT_TEXTS = join(repoRoot, OUT_FOLDER);

const LICENCE_FILE = /^(?:licen[cs]e|copying)(?:\.(?:txt|md))?$/i;
const NOTICE_FILE = /^notice(?:\.(?:txt|md))?$/i;
const THIRD_PARTY_FILE = /^third[-_]party[-_](?:notices|licen[cs]es)(?:\.(?:txt|md))?$/i;

/**
 * The project's own packages: those installed from npm, and the workspace's
 * that {@link workspaceDir} finds.
 *
 * @param {string} name
 */
const isOwn = (name) => name.startsWith('gps-plus-slam') || name === 'osm-h3';

/**
 * The workspace package a file belongs to when that package holds other
 * authors' work, which its `THIRD-PARTY-NOTICES.txt` says; null otherwise.
 *
 * @param {string} file
 * @returns {string | null}
 */
function workspaceDir(file) {
  const [folder, ...rest] = relative(repoRoot, file).replaceAll('\\', '/').split('/');
  if (folder === undefined || rest.length === 0) return null;
  const dir = join(repoRoot, folder);
  return existsSync(join(dir, 'THIRD-PARTY-NOTICES.txt')) ? dir : null;
}

/**
 * Other authors' code inside a package whose own licence file does not say
 * so. `texts` names files of the repository's `third-party-licenses/`, served beside
 * the package's; a library whose text the package's licence file already
 * gives has only its line in `note`. `checked` is the package version the entry
 * was compared with: another one fails the build, because an update may bring
 * other code.
 *
 * @type {Readonly<Record<string, { checked: string, note: string, texts?: readonly string[] }>>}
 */
const EMBEDDED = {
  '@zip.js/zip.js': {
    checked: '2.11.2',
    note: `It holds the AES code of SJCL (https://github.com/bitwiseshiftleft/sjcl),
BSD 2-Clause License, text in sjcl-LICENSE.txt, and, in its WebAssembly,
zlib (https://zlib.net/), zlib License, text in zlib-LICENSE.txt.`,
    texts: ['sjcl-LICENSE.txt', 'zlib-LICENSE.txt'],
  },
  '@adobe/spz': {
    checked: '0.3.2',
    note: `Its text names the MIT License, its package.json ISC. Its WebAssembly
holds Zstandard (https://github.com/facebook/zstd), BSD License, text in
zstd-LICENSE.txt, and zlib (https://zlib.net/), zlib License, text in
zlib-LICENSE.txt.`,
    texts: ['zstd-LICENSE.txt', 'zlib-LICENSE.txt'],
  },
  '@sentry/browser-utils': {
    checked: '10.73.0',
    note: `It holds parts of web-vitals (https://github.com/GoogleChrome/web-vitals),
Apache License 2.0, Copyright 2020 Google LLC, changed by Sentry; text in
web-vitals-LICENSE.txt.`,
    texts: ['web-vitals-LICENSE.txt'],
  },
  'zxing-wasm': {
    checked: '3.1.4',
    note: `Its WebAssembly file holds zxing-cpp
(https://github.com/zxing-cpp/zxing-cpp) and a binding to it, both Apache
License 2.0; text in zxing-cpp-LICENSE.txt.`,
    texts: ['zxing-cpp-LICENSE.txt'],
  },
  qrcode: {
    checked: '1.5.4',
    note: `It holds parts of QRCode for JavaScript, Copyright (c) 2009 Kazuhiko
Arase, MIT License, whose text is the one in qrcode-LICENSE.txt.`,
  },
  '@dimforge/rapier3d-compat': {
    checked: '0.12.0',
    note: `Its WebAssembly holds these Rust crates (https://crates.io/), as far as
the file names them, whose text is the one in
dimforge-rapier3d-compat-LICENSE.txt: rapier3d, parry3d, simba, nalgebra
(Apache License 2.0, Copyright 2020 Sébastien Crozet; nalgebra's manifest
says BSD 3-Clause, its licence file is the Apache License 2.0); and,
offered under the Apache License 2.0 or the MIT License, bit-vec,
crossbeam-channel, hashbrown, indexmap, js-sys. Compiled in with them is
Rust's standard library (https://github.com/rust-lang/rust), offered under
the MIT License or the Apache License 2.0.`,
  },
  '@sparkjsdev/spark': {
    checked: '2.4.0',
    note: `Copyright 2025 World Labs Technologies, Inc. Its one script holds more
libraries: fflate 0.8.3 (https://github.com/101arrowz/fflate), MIT License,
Copyright (c) 2026 Arjun Barrett; and, in its WebAssembly, these Rust
crates (https://crates.io/), as far as the file names them, all but one
under the MIT License (most of them offered under the Apache License 2.0
as well), whose text is the one in sparkjsdev-spark-LICENSE.txt:
anyhow, fdeflate, image, image-webp, serde, serde_core, serde_json (no
copyright line of their own); console_error_panic_hook (Copyright (c)
2018 Nick Fitzgerald); dlmalloc, js-sys, rustc-demangle, wasm-bindgen
(Copyright (c) 2014 Alex Crichton); flate2 (Copyright (c) 2014-2026 Alex
Crichton); hashbrown (Copyright (c) 2016 Amanieu d'Antras); indexmap
(Copyright (c) 2016--2017); memchr (Copyright (c) 2015 Andrew Gallant);
png (Copyright (c) 2015 nwin); ruzstd (Copyright (c) 2019 Moritz
Borcherding); serde-wasm-bindgen (Copyright (c) 2019 Cloudflare, Inc.);
smallvec (Copyright (c) 2018 The Servo Project Developers); zip
(Copyright (c) 2014 Mathijs van de Nes). The one is zlib-rs, zlib
License, (C) 2024 Trifecta Tech Foundation. Compiled in with them is
Rust's standard library (https://github.com/rust-lang/rust), offered under
the MIT License or the Apache License 2.0.`,
  },
};

/**
 * Packages whose npm release names a licence but lacks its text. The text is
 * the repository's `third-party-licenses/<name>-LICENSE.txt`, taken from the
 * package's own source; `texts` and `note` are for other code inside it, as in
 * {@link EMBEDDED}. Another version than `checked` fails the build.
 *
 * @type {Readonly<Record<string, { checked: string, note: string, texts: readonly string[] }>>}
 */
const WITHOUT_TEXT = {
  'signalsmith-stretch': {
    checked: '1.3.2',
    note: `Its WebAssembly holds signalsmith-linear
(https://github.com/Signalsmith-Audio/linear), MIT License, text in
signalsmith-linear-LICENSE.txt.`,
    texts: ['signalsmith-linear-LICENSE.txt'],
  },
};

const HEADER = `Third-party software in this app

The bundle holds the packages below. Each entry ends with the names of the
files beside this one that hold the package's own texts, word for word: its
licence and, where it has them, its NOTICE and the notices it passes on.`;

const FOOTER = `The build tools (Vite and Rolldown, both MIT License) emit a few lines of
their own into the bundle, for example a module runtime, a dynamic-import
preload helper and a modulepreload polyfill. That generated glue is neither a
copy nor a substantial portion of either tool, so no licence file is served
for it.`;

/**
 * The virtual modules a bundle may hold without a licence: the build tools'
 * glue, for the reason {@link FOOTER} gives. Any other fails the build,
 * because a plugin may inline a library under one.
 */
const KNOWN_VIRTUAL_MODULES = new Set([
  '\0vite/preload-helper.js',
  '\0vite/modulepreload-polyfill.js',
  '\0vite/wasm-helper.js',
  // An import with a variable in its path: Rolldown's helper in a build,
  // where Vite puts it in the place of its own.
  '\0vite/dynamic-import-helper.js',
  '\0rolldown_dynamic_import_helper.js',
  '\0rolldown/runtime.js',
]);

/**
 * The install folder of the package a file belongs to, or null for a file
 * outside `node_modules` or in a tool's folder there (`.vite`, `.tmp`: no
 * package name starts with a dot).
 *
 * @param {string} file
 * @returns {string | null}
 */
function packageDir(file) {
  return (
    /^.*\/node_modules\/(?:@[^/]+\/)?[^/.][^/]*(?=\/)/.exec(
      file.replaceAll('\\', '/')
    )?.[0] ?? null
  );
}

/**
 * The files of installed packages a style sheet pulls in through `@import`,
 * its own style sheets followed. Vite inlines them into one module, so the
 * bundler never names them.
 *
 * @param {string} css
 * @param {string} dir the style sheet's folder
 * @param {Set<string>} [visited] the style sheets already followed: two may
 *   import each other
 * @returns {string[]}
 */
function importedPackageFiles(css, dir, visited = new Set()) {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const files = [];
  for (const [, spec] of code.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/g)) {
    if (/^(?:[a-z]+:|\/)/i.test(spec)) continue;
    const file = spec.startsWith('.')
      ? join(dir, spec)
      : installedFile(spec, dir);
    if (packageDir(file) !== null) files.push(file);
    if (/\.css$/.test(file) && !visited.has(file) && existsSync(file)) {
      visited.add(file);
      files.push(
        ...importedPackageFiles(readFileSync(file, 'utf8'), dirname(file), visited)
      );
    }
  }
  return files;
}

/**
 * Where a bare specifier's package is installed, seen from `dir`, with the
 * rest of the specifier appended.
 *
 * @param {string} spec
 * @param {string} dir
 * @returns {string}
 */
function installedFile(spec, dir) {
  const [, name, rest] = /^((?:@[^/]+\/)?[^/]+)(.*)$/.exec(spec) ?? [];
  for (let at = dir; ; at = dirname(at)) {
    const found = join(at, 'node_modules', name ?? spec);
    if (existsSync(found)) return join(realpathSync(found), rest || 'package.json');
    if (dirname(at) === at) {
      // Not a package: a sibling style sheet written without "./".
      return join(dir, spec);
    }
  }
}

/**
 * The workspace's patched packages, `name@version` to patch file.
 *
 * @returns {Record<string, string>}
 */
function patchedPackages() {
  const workspace = parse(
    readFileSync(join(repoRoot, 'pnpm-workspace.yaml'), 'utf8')
  );
  return workspace.patchedDependencies ?? {};
}

/**
 * @typedef {{ name: string, version: string, licence: string, url: string, dir: string }} BundledPackage
 *
 * @param {string} dir an install folder
 * @returns {BundledPackage}
 */
function readPackage(dir) {
  const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const repository = json.repository?.url ?? json.repository;
  return {
    name: json.name,
    version: json.version,
    licence: json.license ?? 'see its licence file',
    url: json.homepage ?? repository?.replace(/^git\+/, '') ?? `https://www.npmjs.com/package/${json.name}`,
    dir,
  };
}

/**
 * @param {string} dir
 * @param {RegExp} pattern
 * @returns {string | null} the text of the folder's first file so named
 */
function ownText(dir, pattern) {
  const name = readdirSync(dir).find((file) => pattern.test(file));
  return name === undefined ? null : readFileSync(join(dir, name), 'utf8');
}

/**
 * The files to serve for the packages a build bundles.
 *
 * @param {Iterable<string>} dirs the packages' install folders
 * @param {string | null} appNotice the app's own NOTICE
 * @returns {Map<string, string>} file name to text
 * @throws Error naming every third-party package without a licence text, and
 *   every one whose {@link EMBEDDED} or {@link WITHOUT_TEXT} entry was checked
 *   against another version
 */
function licenceFiles(dirs, appNotice) {
  // One version may lie in several folders (one per set of peers).
  const byVersion = new Map(
    [...dirs].map(readPackage).map((p) => [`${p.name}@${p.version}`, p])
  );
  const packages = [...byVersion.values()]
    .sort((a, b) => (`${a.name}@${a.version}` < `${b.name}@${b.version}` ? -1 : 1));
  const patched = patchedPackages();
  /** @type {Map<string, string>} */
  const files = new Map();
  const entries = [];
  const problems = [];
  for (const { name, version, licence, url, dir } of packages) {
    const twice = packages.filter((other) => other.name === name).length > 1;
    const slug =
      name.replace(/^@/, '').replace('/', '-') + (twice ? `-${version}` : '');
    const inner = ownText(dir, THIRD_PARTY_FILE);
    if (inner !== null) files.set(`${slug}-THIRD-PARTY-NOTICES.txt`, inner);
    if (isOwn(name)) {
      if (inner !== null) {
        entries.push(
          `- ${name} ${version}: this project's own library, under its own terms. The\n` +
            `  notices for other authors' code in it: ${slug}-THIRD-PARTY-NOTICES.txt`
        );
      }
      continue;
    }
    const licenceName = `${slug}-LICENSE.txt`;
    const shipped = ownText(dir, LICENCE_FILE);
    const kept = shipped === null ? WITHOUT_TEXT[name] : undefined;
    if (shipped === null && kept?.checked !== version) {
      problems.push(
        `${name} ${version} has no licence file. Its terms cannot be served with ` +
          `the page: find its licence text or do without the package.` +
          (kept === undefined
            ? ''
            : ` The text in third-party-licenses/${name}-LICENSE.txt is that of ` +
              `${kept.checked}: compare it, and the code named in WITHOUT_TEXT, ` +
              `with the source of ${version}, then set "checked" to that.`)
      );
      continue;
    }
    files.set(
      licenceName,
      shipped ?? readFileSync(join(KEPT_TEXTS, `${name}-LICENSE.txt`), 'utf8')
    );
    const texts = [licenceName];
    const notice = ownText(dir, NOTICE_FILE);
    if (notice !== null) {
      files.set(`${slug}-NOTICE.txt`, notice);
      texts.push(`${slug}-NOTICE.txt`);
    }
    if (inner !== null) texts.push(`${slug}-THIRD-PARTY-NOTICES.txt`);
    const patch = patched[`${name}@${version}`] ?? patched[name];
    const embedded = EMBEDDED[name];
    if (embedded !== undefined && embedded.checked !== version) {
      problems.push(
        `${name} ${version} is bundled, but its entry in EMBEDDED was checked ` +
          `against ${embedded.checked}. The entry says: "${embedded.note}" ` +
          `Look whether that is still all the other authors' code in the ` +
          `package (its sources, its changelog, the names in its WebAssembly) ` +
          `and whether the licences are the same, correct the entry and its ` +
          `texts, then set "checked" to ${version}.`
      );
    }
    for (const file of embedded?.texts ?? kept?.texts ?? []) {
      files.set(file, readFileSync(join(KEPT_TEXTS, file), 'utf8'));
    }
    const notes = [
      ...(patch === undefined
        ? []
        : [`The bundled copy is MODIFIED: ${patch}\nof this project's repository is applied.`]),
      ...(embedded === undefined ? [] : [embedded.note]),
      ...(kept === undefined ? [] : [kept.note]),
      `Texts: ${texts.join(', ')}`,
    ];
    entries.push(
      [`- ${name} ${version} (${url}) - ${licence}`, ...notes.join('\n').split('\n')]
        .filter((line) => line !== '')
        .join('\n  ')
    );
  }
  if (problems.length > 0) {
    throw new Error(`third-party licences: ${problems.join('\n')}`);
  }
  if (entries.length === 0) return files;
  files.set(
    'NOTICE.txt',
    [appNotice?.trim(), HEADER, entries.join('\n'), FOOTER]
      .filter(Boolean)
      .join('\n\n') + '\n'
  );
  return files;
}

/**
 * The packages of {@link EMBEDDED} that none of the site's pages bundles any
 * more: their entries are to be removed.
 *
 * @param {readonly string[]} notices the text of every served `NOTICE.txt`
 * @returns {string[]} package names
 */
export function unbundledEntries(notices) {
  return Object.keys(EMBEDDED).filter(
    (name) => !notices.some((notice) => notice.includes(`\n- ${name} `))
  );
}

/**
 * The plugin. One call in an app's `plugins` covers its pages and, through
 * the config hook, its workers.
 *
 * @returns {any} a Vite plugin (`any`: this folder has no Vite to type it by)
 */
export function thirdPartyLicences() {
  /** @type {Set<string>} */
  const dirs = new Set();
  let root = '';

  /** @param {string} file */
  const add = (file) => {
    const dir = packageDir(file) ?? workspaceDir(file);
    if (dir !== null) dirs.add(dir);
  };

  /** @param {Record<string, any>} bundle */
  const collect = (bundle) => {
    for (const file of Object.values(bundle)) {
      if (file.type === 'asset') {
        for (const name of file.originalFileNames) add(resolve(root, name));
        continue;
      }
      for (const id of file.moduleIds) {
        if (id.startsWith('\0') && !id.includes('/node_modules/') && !KNOWN_VIRTUAL_MODULES.has(id)) {
          throw new Error(
            `third-party licences: the bundle holds the virtual module ${JSON.stringify(id)}. ` +
              `Decide whether its code needs a licence, then list it in KNOWN_VIRTUAL_MODULES.`
          );
        }
        add(id);
      }
    }
  };

  const collector = {
    name: 'third-party-licences-worker',
    /** @param {unknown} _options @param {Record<string, any>} bundle */
    generateBundle(_options, bundle) {
      collect(bundle);
    },
  };

  return {
    name: 'third-party-licences',
    apply: 'build',
    /** @param {{ worker?: { plugins?: () => any[] } }} config */
    config(config) {
      const own = config.worker?.plugins;
      config.worker = {
        ...config.worker,
        plugins: () => [...(own?.() ?? []), collector],
      };
    },
    /** @param {{ root: string }} config */
    configResolved(config) {
      root = config.root;
    },
    transform: {
      order: 'pre',
      filter: { id: /\.css(?:$|\?)/ },
      /** @param {string} code @param {string} id */
      handler(code, id) {
        const file = id.split('?')[0] ?? id;
        // A page's module graph holds its style sheets; the chunks do not.
        add(file);
        importedPackageFiles(code, dirname(file)).forEach(add);
      },
    },
    generateBundle: {
      // After the other plugins: they may still add chunks.
      order: 'post',
      /** @param {unknown} _options @param {Record<string, any>} bundle */
      handler(_options, bundle) {
        collect(bundle);
        const appNotice = join(root, 'NOTICE');
        const files = licenceFiles(
          dirs,
          existsSync(appNotice) ? readFileSync(appNotice, 'utf8') : null
        );
        for (const [name, source] of files) {
          /** @type {any} */ (this).emitFile({
            type: 'asset',
            fileName: `${OUT_FOLDER}/${name}`,
            source,
          });
        }
      },
    },
  };
}
