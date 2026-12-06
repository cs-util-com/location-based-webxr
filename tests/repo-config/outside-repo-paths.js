// The line scanner behind `outside-repo-paths.test.js`: which lines of the
// tree spell out a path a reader of this repository cannot open, because it
// leads into another repository or onto one developer's machine. The why, the
// kinds, the exemptions and how to fix a hit are in the sidecar,
// `outside-repo-paths.js.md`.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const BINARY =
  /\.(png|jpe?g|gif|webp|avif|ico|bmp|glb|gltf|bin|ktx2|hdr|exr|zip|gz|br|pdf|woff2?|ttf|otf|eot|mp3|mp4|webm|wav|ogg|pbf|mvt|wasm|onnx)$/i;
const MAX_BYTES = 2 * 1024 * 1024;

/** The folder name prefix every package of this workspace carries. */
const PREFIX = 'GpsPlusSlamJs';

/**
 * Files the scanner never reads, each with its reason. Kept short on
 * purpose: a new entry needs the same kind of reason.
 *
 * @type {readonly { path: RegExp, kinds: readonly string[] | 'all', why: string }[]}
 */
const EXEMPT = Object.freeze([
  {
    // Captured reporter and benchmark output, kept as the tool wrote it; its
    // paths are data, not places a reader is sent to.
    path: /(^|\/)(__test-fixtures__|perf-baselines)\//,
    kinds: 'all',
    why: 'recorded tool output',
  },
  {
    // The opt-in link to a sibling checkout of the core library is what
    // these two files are for: one sets it up, the other refuses to commit
    // it. They name the checkout the library's sibling folder sits in.
    path: /^(\.pnpmfile\.cjs|\.githooks\/pre-commit)$/,
    kinds: ['private repository'],
    why: 'tooling whose job is the local link to a sibling checkout',
  },
  {
    // The setup file keeps one pointer at the outside document that describes
    // the link: the lockfile records this file's checksum, so an edit here
    // changes the lockfile too.
    path: /^\.pnpmfile\.cjs$/,
    kinds: ['outside folder'],
    why: 'a file whose checksum the lockfile records',
  },
  {
    // Made-up package names as input to the peer-folder matcher under test.
    path: /^tests\/repo-config\/ci-affected\.test\.js$/,
    kinds: ['outside folder'],
    why: 'made-up folder names as test input',
  },
  {
    // Served URLs and working folders of a Windows machine, as input to the
    // dev-server, page-diagnostics, machine-slot and wait-gate code under test.
    path: /^scripts\/(e2e\/(dev-server-freshness|page-diagnostics)|test-timing\/(machine-slot(\.[\w-]+)?|wait-gate))\.test\.mjs$/,
    kinds: ['machine path'],
    why: 'machine paths as test input',
  },
  {
    // The opt-in tests that read recordings from the sibling checkout's
    // recordings folders: the path is what the test resolves, not a place a
    // reader is sent to. Each file is named; a new one is added here.
    path: new RegExp(
      `^${PREFIX}_(` +
        [
          String.raw`TourViewer/src/(code-displacement|qr-hold-replay)\.recordings`,
          String.raw`TourViewer/src/tour-recording\.field`,
          String.raw`AppFramework/src/state/tracking-quality\.field-recordings`,
          String.raw`RecorderApp/src/state/occupancy-(mesh-recording|mesh-smooth-coverage|param-sweep)\.integration`,
        ].join('|') +
        String.raw`)\.test\.ts$`
    ),
    kinds: ['private repository'],
    why: 'the recordings folder an opt-in test reads',
  },
  {
    // A pull-request link into the private repository, as input to the
    // internal-references pattern under test.
    path: /^tests\/repo-config\/internal-references\.test\.js$/,
    kinds: ['private repository'],
    why: 'a link as test input',
  },
]);

/** True when `file` is not read for `kind`. */
export function isExempt(file, kind) {
  return EXEMPT.some(
    (entry) => entry.path.test(file) && (entry.kinds === 'all' || entry.kinds.includes(kind))
  );
}

/**
 * The root folders of this repository that carry the package prefix, from a
 * repo-relative file list: the only `GpsPlusSlamJs_*` names a path may use.
 *
 * @param {readonly string[]} files
 * @returns {Set<string>}
 */
export function packageFolders(files) {
  const folders = new Set();
  for (const file of files) {
    const slash = file.indexOf('/');
    if (slash > 0 && file.startsWith(`${PREFIX}_`)) folders.add(file.slice(0, slash));
  }
  return folders;
}

// A folder name with the package prefix: the name is checked against the
// repository's own root folders.
const PREFIXED_FOLDER = new RegExp(`\\b${PREFIX}_[A-Za-z0-9]+`, 'g');
// The private repository's checkout as a folder: a sibling folder reached
// with `../` or from the home folder (`~/`), the folder under the workspace
// root of a developer machine, or the repository on GitHub. The same name is
// also the apps' own OPFS folder (`gps-plus-slam/sessions/`), which is why
// the bare name with a slash is not a hit, unless one of the checkout's
// recordings folders (`TestDataJs*`) follows it. The C# sibling checkout
// (the same name with `-cs`) is a hit however it is written: no file here
// has a reason to name it.
const PRIVATE_REPO =
  /(?:\.\.[\\/]+|~[\\/]+|(?<![\w-])gps[\\/]+|cs-util-com\/)gps-plus-slam(?![\w-])|(?<![\w-])gps-plus-slam[\\/]+TestDataJs|(?<![\w-])gps-plus-slam(?=-cs(?![\w-]))/i;
// The core library's own folder as a path: it lives in the private
// repository, so a path into it cannot be opened here. The bare name (the
// library's name in prose) is fine.
const LIBRARY_FOLDER = new RegExp(`(?<![\\w.@-])${PREFIX}[\\\\/](?=[\\w.])`);
// The workspace root on a developer machine, in any spelling a shell uses: a
// drive letter, Git Bash (a slash and the drive letter), WSL (the same under
// `/mnt`) or the home folder (`~/`), then the folder. The Git Bash form must not follow a word, a slash,
// a dot or a colon, so a URL path or a relative folder is not read as one.
// The machine-wide gate slot folder is a convention every gate script
// shares, so it is not a hit.
const MACHINE_PATH =
  /(?:(?<![\w])[A-Za-z]:[\\/]+|(?<![\w/.:-])(?:\/mnt)?\/[A-Za-z]\/+|(?<![\w/.-])~[\\/]+)gps(?=[\\/])(?![\\/]+\.e2e-slots)/i;
// A link target that climbs: how far is checked against the file's depth.
// Only link targets, because only there is the base certain (the file's
// folder); a relative path in prose may be meant from a package root. A
// target is an inline Markdown link, a reference-style link definition
// (`[x]: ../a.md`, the whole line) or an HTML `href` attribute.
const CLIMBS = [
  /\]\(((?:\.\.\/)+)/g,
  /^\s*\[[^\]]+\]:\s*<?((?:\.\.\/)+)/g,
  /(?<![\w-])href\s*=\s*["']?((?:\.\.\/)+)/gi,
];
// A dated doc file name (`YYYY-MM-DD-HHMM-<topic>-<type>.md`) that no file in
// the tree carries: a pointer the reader cannot open. Only the full file name;
// the bare dated stem is not matched yet (see the sidecar).
const DATED_DOC = /(?<![\w-])\d{4}-\d{2}-\d{2}-\d{4}-[A-Za-z0-9-]+\.md(?![\w-])/g;

/**
 * The folder names with the package prefix in `text` that are not one of
 * this repository's packages: each is an outside-folder pointer.
 *
 * @param {string} text
 * @param {ReadonlySet<string>} packages from `packageFolders`
 * @returns {string[]} the names, one per occurrence
 */
export function outsideFolderNames(text, packages) {
  return [...text.matchAll(PREFIXED_FOLDER)]
    .map(([name]) => name)
    .filter((name) => !packages.has(name));
}

/**
 * The kinds of outside path one line of `file` carries.
 *
 * @param {string} text the line
 * @param {string} file repo-relative path, forward slashes
 * @param {ReadonlySet<string>} packages from `packageFolders`
 * @param {ReadonlySet<string>} [names] from `fileNames`: the file names of
 *   the tree. Without it every dated doc name is a hit.
 * @returns {string[]} kinds, each at most once, in a fixed order
 */
export function outsidePathKinds(text, file, packages, names = new Set()) {
  const kinds = [];
  const add = (kind) => {
    if (!kinds.includes(kind) && !isExempt(file, kind)) kinds.push(kind);
  };
  if (outsideFolderNames(text, packages).length > 0) add('outside folder');
  if (PRIVATE_REPO.test(text)) add('private repository');
  if (LIBRARY_FOLDER.test(text)) add('library folder');
  if (MACHINE_PATH.test(text)) add('machine path');
  const depth = file.split('/').length - 1;
  // Cheap prefilters, implied by the patterns: every climb needs a `../`
  // and every dated doc name ends in `.md`. A pattern edit keeps that true.
  if (text.includes('../')) {
    for (const climb of CLIMBS) {
      for (const [, ups] of text.matchAll(climb)) {
        if (ups.length / 3 > depth) add('climbs out of the repository');
      }
    }
  }
  if (text.includes('.md')) {
    for (const [name] of text.matchAll(DATED_DOC)) {
      if (!names.has(name)) add('doc not in the tree');
    }
  }
  return kinds;
}

/**
 * The file names (the last path segment) of a repo-relative file list: a
 * dated doc name is in the tree when any file in any folder carries it.
 *
 * @param {readonly string[]} files
 * @returns {Set<string>}
 */
function fileNames(files) {
  return new Set(files.map((file) => basename(file)));
}

/**
 * Tracked plus untracked, not-ignored files under `root`, repo-relative, so
 * a new file is read before it is staged.
 *
 * @param {string} root
 * @returns {string[]}
 */
export function listFiles(root) {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter((line) => line !== '');
}

/**
 * Every hit in the readable text files of `files`.
 *
 * @param {readonly string[]} files repo-relative paths
 * @param {string} root
 * @param {(path: string) => string} [read] repo-relative path to text
 * @returns {{ file: string, line: number, kinds: string[] }[]}
 */
export function scanTree(files, root, read = (file) => readFileSync(resolve(root, file), 'utf8')) {
  const packages = packageFolders(files);
  const names = fileNames(files);
  const hits = [];
  for (const file of files) {
    if (BINARY.test(file) || /(^|\/)pnpm-lock\.yaml$/.test(file)) continue;
    const absolute = resolve(root, file);
    // A tracked file deleted but not yet staged is still listed, and an
    // untracked nested repository is listed as its folder (`inner/`).
    if (!existsSync(absolute)) continue;
    const stat = statSync(absolute);
    if (!stat.isFile() || stat.size > MAX_BYTES) continue;
    const text = read(file);
    if (text.includes('\0')) continue;
    text.split('\n').forEach((line, index) => {
      const kinds = outsidePathKinds(line, file, packages, names);
      if (kinds.length > 0) hits.push({ file, line: index + 1, kinds });
    });
  }
  return hits;
}

/**
 * One `<file>:<line>  <kinds>` line per hit: the failure message, which
 * names where the path is and what kind it is.
 *
 * @param {readonly { file: string, line: number, kinds: string[] }[]} hits
 * @returns {string}
 */
export function formatHits(hits) {
  return hits.map((hit) => `${hit.file}:${hit.line}  ${hit.kinds.join(', ')}`).join('\n');
}
