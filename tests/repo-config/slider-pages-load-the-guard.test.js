/**
 * Every page with a slider installs the framework's page-wide slider guard.
 *
 * Why this test matters (a report on a phone, 2026-09-30): a vertical
 * swipe that started on a range input edited that slider instead of scrolling
 * the panel, on every demo page. The fix is ONE framework module,
 * `utils/slider-scroll-guard`, installed once per page with
 * `guardSlidersIn(document)`. Only the look-dev page proves it in a browser
 * (`GpsPlusSlamJs_DesignSystem/3d/slider-touch.smoke.spec.mjs` (removed; in git history)); this is the
 * cheap check that holds every other page to it, so a new page with a slider
 * cannot forget it.
 *
 * A page "has a slider" when its HTML holds a range input, or when a module
 * its entry scripts reach through local imports builds one at runtime. It
 * passes when one of the module scripts the page loads DIRECTLY calls
 * `guardSlidersIn(document)`: the page's own entry is where a reader looks.
 * The call must RUN (hardened 2026-09-30): comments, HTML comments and string
 * contents are blanked before matching, and the call must be a top-level
 * statement or sit directly in a top-level function the module calls at top
 * level (`function main() { guardSlidersIn(document); } main();`).
 *
 * A designed blog page has no script tag in the repository: its template and its
 * figures are fragments, and the blog build loads the folder's `main.ts` with
 * them. They are held to that script. The landing package cannot import the
 * framework and keeps a copy of the guard, which is held to the framework's
 * code here.
 *
 * What it still cannot see:
 * - sliders built by a module the entry reaches only through a PACKAGE
 *   import (`gps-plus-slam-app-framework/...`) or a dynamic `import()`:
 *   only relative static imports are followed, so a framework component
 *   that builds a range input would make its pages slider pages unseen.
 *   None does today (2026-09-30);
 * - a call that runs only conditionally (`if (x) guardSlidersIn(document)`)
 *   or after an early `return` in its function;
 * - a page whose slider comes from HTML fetched or injected at runtime;
 * - a slider built by an INLINE `<script type="module">`: only module
 *   scripts with a file are scanned for RANGE_AT_RUNTIME
 *   (`buildsSliderAtRuntime`), so a page that sets `type = 'range'` from
 *   inline script is invisible to the check;
 * - in the standalone check of the skipped prototype pages, a module reached
 *   only through a dynamic `import()` or loaded by a classic (non-module)
 *   `<script src>`: neither is followed.
 * The scan is a small tokenizer, not a parser: a regex literal after an
 * unusual token could be misread, which fails loudly rather than passing.
 *
 * It also holds the guard module servable to the no-build design-system
 * pages (they fetch it as type-stripped TypeScript over `/fw/`, so it must
 * import nothing), and keeps pages off the per-slider install, which would
 * double-guard a slider that the page-wide install already covers.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { readTracked, repoRoot, trackedFiles } from './tracked-tree.js';

/**
 * Pages under a `prototypes/` folder are not checked. They are standalone
 * drafts that load no framework module and no app source (held by the test
 * "keeps the skipped prototype pages standalone" below), and their
 * sliders (a draft's radius, timings, sun time, mock debug weights) move only
 * the draft's own readouts: nothing is stored or sent, and a swipe that moved
 * one is undone by moving it back. Some are opened on a phone to be judged,
 * so the swipe this guard exists for can happen there; the skip rests on what
 * it costs, not on it never happening.
 */
const PROTOTYPE = /(?:^|\/)prototypes\//;

/**
 * Other pages that keep sliders without the guard, each with its reason.
 * The design-system catalog is a specimen sheet that is not deployed
 * (`build-lookdev.mjs` ships only `3d/` and `labs/`), opened over file://
 * by `shoot.mjs`, where the `/fw/` route does not exist. Its sliders set no
 * app state: the compass specimen only updates its own label, so a swipe
 * that moves one changes a number on a sheet no phone user opens.
 */
const EXEMPT = new Map([
  ['GpsPlusSlamJs_DesignSystem/index.html', 'undeployed specimen sheet over file://'],
]);

const RANGE_IN_HTML = /<input\b[^>]*\btype\s*=\s*["']?range\b/is;
const RANGE_AT_RUNTIME =
  /\.type\s*=\s*["']range["']|setAttribute\(\s*["']type["']\s*,\s*["']range["']|type=\\?["']range\\?["']/;
const INSTALL = /\bguardSlidersIn\(\s*document\s*\)/g;
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const MODULE_SCRIPT = /<script\b[^>]*\btype\s*=\s*["']module["'][^>]*>([\s\S]*?)<\/script>/gi;
const LOCAL_IMPORT = /(?:^|[;\s])(?:import|export)\s*(?:[\w*${}\s,]*?\bfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]/g;

/** Tokens after which a `/` starts a regex literal rather than a division. */
const REGEX_AFTER =
  /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|do|else|in|of|new|delete|void|throw|await|yield))\s*$/;

/** The characters that can change the scanner's state outside a literal. */
const STATE_CHAR = /[/"'`{}]/g;

/** Scans by source text: pages share modules, and the walks read megabytes. */
const scans = new Map();

/**
 * `source` with its comments blanked (`code`), and also with the contents of
 * its strings, templates and regex literals blanked (`skeleton`). Both keep
 * every offset and newline, so a position means the same in all three.
 * Memoised by the text itself, not by file: the planted cases below hand in
 * other text for a real path.
 */
function scanJs(source) {
  let scan = scans.get(source);
  if (scan === undefined) {
    scan = scanJsOnce(source);
    scans.set(source, scan);
  }
  return scan;
}

/**
 * `source` with each range blanked to spaces, its newlines kept. Worked on
 * as UTF-16 bytes, which keep every code unit (a lone surrogate included),
 * so an offset means the same before and after.
 */
function blanked(source, ranges) {
  if (ranges.length === 0) return source;
  const bytes = Buffer.from(source, 'utf16le');
  for (const [from, to] of ranges) {
    for (let k = 2 * from; k < 2 * to; k += 2) {
      if (bytes[k] === 10 && bytes[k + 1] === 0) continue;
      bytes[k] = 32;
      bytes[k + 1] = 0;
    }
  }
  return bytes.toString('utf16le');
}

function scanJsOnce(source) {
  const n = source.length;
  // Ranges in the order they are found, never overlapping, blanked in one
  // pass at the end: a one-character array per text cost seconds a walk.
  const codeRanges = [];
  const skeletonRanges = [];
  const blank = (from, to, alsoCode) => {
    const end = Math.min(to, n);
    if (end <= from) return;
    skeletonRanges.push([from, end]);
    if (alsoCode) codeRanges.push([from, end]);
  };
  /** Brace depth inside each open template `${`. */
  const holes = [];
  let inTemplate = false;
  let i = 0;
  while (i < n) {
    if (inTemplate) {
      const from = i;
      while (i < n && source[i] !== '`' && !(source[i] === '$' && source[i + 1] === '{')) {
        i += source[i] === '\\' ? 2 : 1;
      }
      blank(from, i, false);
      inTemplate = false;
      if (source[i] === '$') holes.push(0);
      i += source[i] === '$' ? 2 : 1;
      continue;
    }
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && (next === '/' || next === '*')) {
      const close = next === '/' ? source.indexOf('\n', i) : source.indexOf('*/', i + 2);
      const stop = close < 0 ? n : next === '/' ? close : close + 2;
      blank(i, stop, true);
      i = stop;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && source[j] !== c && source[j] !== '\n') j += source[j] === '\\' ? 2 : 1;
      blank(i + 1, j, false);
      i = j + 1;
    } else if (c === '`') {
      inTemplate = true;
      i += 1;
    } else if (c === '/' && REGEX_AFTER.test(source.slice(Math.max(0, i - 12), i))) {
      let j = i + 1;
      let inClass = false;
      while (j < n && source[j] !== '\n' && (inClass || source[j] !== '/')) {
        if (source[j] === '\\') j += 1;
        else if (source[j] === '[') inClass = true;
        else if (source[j] === ']') inClass = false;
        j += 1;
      }
      blank(i + 1, j, false);
      i = j + 1;
    } else {
      const top = holes.length - 1;
      if (top >= 0 && c === '{') holes[top] += 1;
      if (top >= 0 && c === '}') {
        if (holes[top] === 0) {
          // This `}` closes the `${`: back into the template's text.
          holes.pop();
          inTemplate = true;
        } else {
          holes[top] -= 1;
        }
      }
      if (inTemplate) {
        i += 1;
      } else {
        // Plain code up to the next quote, slash or brace changes nothing.
        STATE_CHAR.lastIndex = i + 1;
        i = STATE_CHAR.test(source) ? STATE_CHAR.lastIndex - 1 : n;
      }
    }
  }
  return { code: blanked(source, codeRanges), skeleton: blanked(source, skeletonRanges) };
}

/** Offsets of the `{` still open at `index` in a skeleton, outermost first. */
function openBraces(skeleton, index) {
  const open = [];
  for (let k = 0; k < index; k++) {
    if (skeleton[k] === '{') open.push(k);
    else if (skeleton[k] === '}') open.pop();
  }
  return open;
}

/** True when the module calls `name(...)` outside every block. */
function calledAtTopLevel(skeleton, name) {
  // The name comes first in the pattern: a leading `(?<!function\s+)` would
  // backtrack over every blanked comment at every offset, which is seconds.
  const call = new RegExp(`(?<![.\\w$])${name}\\s*\\(`, 'g');
  return [...skeleton.matchAll(call)].some(
    (m) =>
      !/\bfunction\s*$/.test(skeleton.slice(Math.max(0, m.index - 40), m.index)) &&
      openBraces(skeleton, m.index).length === 0
  );
}

/**
 * True when a module's `guardSlidersIn(document)` runs on load: it is a
 * top-level statement, or sits directly in a top-level function declaration
 * that the module calls at top level (the Vite entries' `main()`).
 */
function installRuns(source) {
  const { skeleton } = scanJs(source);
  return [...skeleton.matchAll(INSTALL)].some((m) => {
    const open = openBraces(skeleton, m.index);
    if (open.length === 0) return true;
    if (open.length !== 1) return false;
    const header = skeleton.slice(Math.max(0, open[0] - 400), open[0]);
    const name = header.match(/\bfunction\s+([\w$]+)\s*\([^)]*\)\s*(?::[^{};]*)?$/)?.[1];
    return name !== undefined && calledAtTopLevel(skeleton, name);
  });
}

function tracked(...patterns) {
  return trackedFiles(...patterns)
    .filter((f) => !f.includes('node_modules/') && !f.includes('/dist/'));
}

/** Tracked files that contain `text` literally (git grep exits 1 on no match). */
function gitGrep(text, ...patterns) {
  try {
    return execFileSync('git', ['grep', '-l', '-F', text, '--', ...patterns], {
      cwd: repoRoot,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
      .split('\n')
      .filter(Boolean);
  } catch (error) {
    if (error.status === 1) return [];
    throw error;
  }
}

function packageRootOf(file) {
  return file.split('/')[0];
}

/** Resolved modules by `<directory>\0<specifier>`: pages share their imports. */
const resolved = new Map();

/** A module file from an import specifier (TS sources are imported as `.js` or bare). */
function resolveModule(fromFile, specifier) {
  const key = `${dirname(fromFile)}\0${specifier}`;
  let file = resolved.get(key);
  if (file === undefined) {
    const base = resolve(dirname(fromFile), specifier);
    const candidates = [base, base.replace(/\.js$/, '.ts'), `${base}.ts`, `${base}.js`];
    file = candidates.find((c) => existsSync(c) && !c.endsWith('/')) ?? null;
    resolved.set(key, file);
  }
  return file;
}

/** The template or a figure of a designed blog page; group 1 is its folder. */
const BLOG_FRAGMENT =
  /^(GpsPlusSlamJs_Landing\/blog-pages\/[^/]+)\/(?:page|figures\/[^/]+)\.html$/;

/**
 * The module scripts a page loads: `{ file, source }` for each `src` one
 * that exists here (`/src/...` is package-root-relative, as Vite serves it)
 * and `{ file: null, source }` for an inline one.
 */
function entryModules(page, html, read) {
  const out = [];
  const folder = page.match(BLOG_FRAGMENT)?.[1];
  if (folder) {
    const file = join(repoRoot, folder, 'main.ts');
    if (existsSync(file)) out.push({ file, source: read(file) });
  }
  for (const match of html.replace(HTML_COMMENT, '').matchAll(MODULE_SCRIPT)) {
    const src = match[0].match(/\bsrc\s*=\s*["']([^"']+)["']/)?.[1];
    if (!src) {
      out.push({ file: null, source: match[1] });
      continue;
    }
    const file = src.startsWith('/')
      ? join(repoRoot, packageRootOf(page), src)
      : resolve(repoRoot, dirname(page), src);
    if (existsSync(file)) out.push({ file, source: read(file) });
  }
  return out;
}

/**
 * Every module file reachable from `entries` through local static imports,
 * as `{ file, code }` with comments blanked.
 */
function reachableModules(entries, read) {
  const seen = new Set();
  const out = [];
  const queue = entries.filter((e) => e.file).map((e) => e.file);
  while (queue.length > 0) {
    const file = queue.shift();
    if (seen.has(file)) continue;
    seen.add(file);
    const { code } = scanJs(read(file));
    out.push({ file, code });
    for (const m of code.matchAll(LOCAL_IMPORT)) {
      const next = resolveModule(file, m[1]);
      if (next) queue.push(next);
    }
  }
  return out;
}

/** True when a module reachable from `entries` through local imports builds a range input. */
function buildsSliderAtRuntime(entries, read) {
  return reachableModules(entries, read).some(({ code }) => RANGE_AT_RUNTIME.test(code));
}

/** True when a page holds a range input, or its modules build one. */
function hasSlider(page, html, read) {
  return (
    RANGE_IN_HTML.test(html.replace(HTML_COMMENT, '')) ||
    buildsSliderAtRuntime(entryModules(page, html, read), read)
  );
}

/** The framework package, or a root-absolute `/src/` module of the app. */
const WIRED = /gps-plus-slam-app-framework|["']\/src\//;

/**
 * True when a prototype page is wired to app code: its HTML names the
 * framework package or loads a module from the package's `/src/`, or a
 * module it reaches through local imports (from a module script with a file
 * or from an inline one) does so or lies outside every `prototypes/` folder
 * (the app's own source).
 */
function wiredPrototype(page, html, read) {
  if (WIRED.test(html.replace(HTML_COMMENT, ''))) return true;
  const pageFile = resolve(repoRoot, page);
  // An inline module has no file of its own: its imports resolve against the
  // page, and without this seeding the sibling it loads is never read.
  const entries = entryModules(page, html, read).flatMap((entry) =>
    entry.file
      ? [entry]
      : [...scanJs(entry.source).code.matchAll(LOCAL_IMPORT)]
          .map((m) => resolveModule(pageFile, m[1]))
          .filter((file) => file !== null)
          .map((file) => ({ file }))
  );
  return reachableModules(entries, read).some(
    ({ file, code }) => WIRED.test(code) || !PROTOTYPE.test(file.replaceAll('\\', '/'))
  );
}

/** Every slider page that does not install the guard, as "page: reason". */
function unguardedPages(pages, readPage, read) {
  const problems = [];
  for (const page of pages) {
    if (EXEMPT.has(page) || PROTOTYPE.test(page)) continue;
    const html = readPage(page);
    if (!hasSlider(page, html, read)) continue;
    if (!entryModules(page, html, read).some((e) => installRuns(e.source))) {
      problems.push(
        `${page}: has a slider, but no module script it loads runs guardSlidersIn(document) on load`
      );
    }
  }
  return problems;
}

const readRepo = (page) => readTracked(page);
const readAbs = (file) => readTracked(file);

describe('every page with a slider installs the page-wide slider guard', () => {
  const pages = tracked('*.html');

  // Non-vacuous: the pages the 2026-09-30 inventory found must be seen as
  // slider pages, or the check below would pass by finding nothing. The
  // Recorder's sliders are built at runtime, so its place in this list also
  // holds the walk through a page's modules to a real app.
  it('finds the slider pages', () => {
    const checked = pages.filter((p) => !PROTOTYPE.test(p));
    const sliderPages = checked.filter((p) => hasSlider(p, readRepo(p), readAbs));
    expect(sliderPages).toEqual(
      expect.arrayContaining([
        'GpsPlusSlamJs_DesignSystem/3d/index.html',
        'GpsPlusSlamJs_DesignSystem/labs/ar-shadows/index.html',
        'GpsPlusSlamJs_DesignSystem/labs/globe/index.html',
        'GpsPlusSlamJs_DesignSystem/labs/terrain/index.html',
        'GpsPlusSlamJs_OsmDemo/index.html',
        'GpsPlusSlamJs_PhysicsDemo/index.html',
        'GpsPlusSlamJs_RecorderApp/index.html',
        'GpsPlusSlamJs_WayfindingHudDemo/index.html',
      ])
    );
  });

  it('each one loads a module that calls guardSlidersIn(document)', () => {
    expect(unguardedPages(pages, readRepo, readAbs)).toEqual([]);
  });

  // The check must be able to fail, for both ways a page can have a slider.
  it('flags a page with a range input and no install', () => {
    const problems = unguardedPages(
      ['GpsPlusSlamJs_PhysicsDemo/__planted__.html'],
      () => '<input type="range"><script type="module">console.log(1)</script>',
      readAbs
    );
    expect(problems.join('\n')).toContain('__planted__.html');
  });

  // Why this test matters: the fragments of a blog page name no script, so the
  // check looks up the folder's main.ts. That lookup must not turn into a pass
  // for every fragment: without the call, or without a main.ts, it is flagged.
  it('holds the fragments of a blog page to the main.ts of their folder', () => {
    const folder = 'GpsPlusSlamJs_Landing/blog-pages/physics-against-the-real-world';
    const slider = () => '<input type="range">';
    const guarded = () => 'guardSlidersIn(document);';
    const unguarded = () => 'console.log(1);';
    for (const page of [`${folder}/page.html`, `${folder}/figures/walk.html`]) {
      expect(unguardedPages([page], slider, guarded)).toEqual([]);
      expect(unguardedPages([page], slider, unguarded)).toHaveLength(1);
    }
    const noScript = 'GpsPlusSlamJs_Landing/blog-pages/__planted__/figures/walk.html';
    expect(unguardedPages([noScript], slider, guarded)).toHaveLength(1);
  });

  // Why: prototype pages are standalone drafts that import no framework
  // module, so they are skipped by folder rather than listed one by one; the
  // skip must not reach a page that merely has "prototypes" in its name.
  it('skips a page under a prototypes/ folder, and only there', () => {
    const page = () => '<input type="range"><script type="module">console.log(1)</script>';
    expect(
      unguardedPages(['GpsPlusSlamJs_TourViewer/public/prototypes/x/index.html'], page, readAbs)
    ).toEqual([]);
    expect(
      unguardedPages(['GpsPlusSlamJs_TourViewer/public/prototypes-x/index.html'], page, readAbs)
    ).toHaveLength(1);
  });

  // Why this test matters: the folder skip rests on prototype pages being
  // standalone drafts. One that loads the framework or the app's own source
  // could set real app state with its sliders, so it must stop being skipped
  // silently: moving it out of `prototypes/` or guarding it is then a decision.
  it('keeps the skipped prototype pages standalone', () => {
    const prototypes = pages.filter((p) => PROTOTYPE.test(p));
    // Non-vacuous: the folder pattern must match the prototype pages at all.
    expect(prototypes.length).toBeGreaterThan(100);
    const wired = prototypes.filter((p) => wiredPrototype(p, readRepo(p), readAbs));
    expect(wired).toEqual([]);
  });

  // The premise check must see a framework import in a module the page
  // loads, not only in the page's own HTML.
  it('flags a prototype whose sibling module imports the framework', () => {
    const page = 'GpsPlusSlamJs_TourViewer/public/prototypes/editor-approach-1-quiet-camera/index.html';
    const wired = wiredPrototype(page, readRepo(page), (file) =>
      file.endsWith('approach.js') ? 'import "gps-plus-slam-app-framework/utils/x.js";' : ''
    );
    expect(wired).toBe(true);
  });

  // Most prototype pages load their siblings from an inline module script:
  // its imports must be followed too.
  it('flags a prototype whose inline module loads a sibling that imports app source', () => {
    const page = 'GpsPlusSlamJs_TourViewer/public/prototypes/quiz-world-11-light-pillars/index.html';
    const wired = wiredPrototype(page, readRepo(page), (file) =>
      file.endsWith('stage.js') ? 'import { store } from "/src/store.ts";' : ''
    );
    expect(wired).toBe(true);
  });

  it('flags a page whose module builds a slider at runtime', () => {
    // The entry imports a real sibling, which is read as building a slider.
    const problems = unguardedPages(
      ['GpsPlusSlamJs_PhysicsDemo/index.html'],
      () => '<script type="module" src="/src/main.ts"></script>',
      (file) =>
        file.endsWith(join('src', 'main.ts'))
          ? 'import { x } from "./replay-physics.js";'
          : 'const s = document.createElement("input"); s.type = "range";'
    );
    expect(problems.join('\n')).toContain('PhysicsDemo/index.html');
  });

  // Hardening of 2026-09-30: an install that never runs must not pass. Each
  // planted page has a range input and an entry that only LOOKS like it
  // installs the guard.
  const plantedPage = (script) =>
    unguardedPages(
      ['GpsPlusSlamJs_PhysicsDemo/__planted__.html'],
      () => `<input type="range"><script type="module">${script}</script>`,
      readAbs
    );
  const NEVER_RUNS = {
    'a line-commented install': '// guardSlidersIn(document);',
    'a block-commented install': '/*\n guardSlidersIn(document);\n*/',
    'an install inside a function nothing calls':
      'function setUp() {\n  guardSlidersIn(document);\n}\nconsole.log(setUp);',
    'an install in a callback of the entry function':
      'function main() {\n  const later = () => {\n    guardSlidersIn(document);\n  };\n  return later;\n}\nmain();',
    'an install quoted in a string': 'console.log("guardSlidersIn(document)");',
  };
  for (const [name, script] of Object.entries(NEVER_RUNS)) {
    it(`flags ${name}`, () => {
      expect(plantedPage(script).join('\n')).toContain('__planted__.html');
    });
  }

  it('flags an install in a commented-out script tag', () => {
    const problems = unguardedPages(
      ['GpsPlusSlamJs_PhysicsDemo/__planted__.html'],
      () =>
        '<input type="range"><!-- <script type="module">guardSlidersIn(document);</script> -->',
      readAbs
    );
    expect(problems.join('\n')).toContain('__planted__.html');
  });

  // The positive controls for the planted cases: the two shapes the real
  // entries use must pass, so the checks above fail for the right reason.
  // The strings and the regex are there to trip a naive comment stripper.
  const RUNS = {
    'a top-level install': 'const url = "https://example.org/a//b";\nguardSlidersIn(document);',
    'an install in an entry function the module calls':
      'const re = /["\'`{]/;\nasync function main(): Promise<void> {\n  const s = `${"{"}`;\n  guardSlidersIn(document);\n}\nvoid main().catch(() => {});',
  };
  for (const [name, script] of Object.entries(RUNS)) {
    it(`accepts ${name}`, () => {
      expect(plantedPage(script)).toEqual([]);
    });
  }

  // Why this test matters: the scanner blanks as UTF-16 bytes, and every
  // check above reads the blanked text at the offsets of the original. A
  // lone surrogate or an emoji in a comment or string must keep its code
  // units, or every later offset moves and a real install is misread. The
  // string keeps both in the code text, so they pass the byte round trip.
  it('blanks comments and strings without moving a later offset', () => {
    const source = 'const a = "😀\ud800"; // \ud800 note\n/* x\n */ guardSlidersIn(document);';
    const { code, skeleton } = scanJs(source);
    expect(code.length).toBe(source.length);
    expect(skeleton.length).toBe(source.length);
    expect(code.split('\n').length).toBe(source.split('\n').length);
    const at = source.indexOf('guardSlidersIn');
    expect(skeleton.slice(at)).toBe('guardSlidersIn(document);');
    expect(code.slice(0, 14)).toBe('const a = "😀\ud800');
    expect(skeleton.slice(0, 14)).toBe('const a = "   ');
  });

  it('keeps pages off the per-slider install', () => {
    // git grep, not a read of every file: this suite runs beside other
    // whole-tree scans that share its 5 s timeout.
    const offenders = gitGrep('guardSliderAgainstScroll(', '*.ts', '*.js', '*.mjs')
      .filter((f) => !/\.(test|spec|property\.test)\.|\/tests?\//.test(f))
      .filter((f) => f !== 'GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts');
    expect(offenders).toEqual([]);
  });
});

describe('the slider guard stays servable to the no-build design-system pages', () => {
  it('imports nothing', () => {
    const source = readRepo('GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts');
    expect(source).not.toMatch(/^\s*(?:import|export)\b[^;]*\bfrom\s*['"]/m);
    expect(source).not.toMatch(/^\s*import\s*['"]/m);
    expect(source).not.toMatch(/\benum\s+\w+/);
  });
});

// Why this test matters: copies drift. A fix to the guard in the framework that
// never reaches the landing's copy would bring the edited-by-scrolling bug back
// on the blog pages only, where no other test looks.
describe("the landing's copy of the slider guard", () => {
  const framework = readRepo('GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts');
  const landing = readRepo('GpsPlusSlamJs_Landing/src/slider-scroll-guard.ts');
  // The per-slider install is deprecated and deliberately not copied.
  const DEPRECATED = /export function guardSliderAgainstScroll\([\s\S]*?\n\}/;
  /** The code without comments, `export` and what the two formatters differ in. */
  const codeOf = (source) =>
    scanJs(source)
      .code.replace(DEPRECATED, '')
      .replace(/\bexport\s+/g, '')
      .replaceAll('"', "'")
      .replace(/\s+/g, '')
      .replace(/,(?=[)\]}>])/g, '');

  it('has the same code as the framework', () => {
    expect(DEPRECATED.test(framework)).toBe(true);
    expect(codeOf(framework)).toContain('guardSlidersIn(');
    expect(codeOf(landing)).toBe(codeOf(framework));
  });

  it('would be noticed when it differs', () => {
    expect(codeOf(landing.replace('intentPx: 12', 'intentPx: 10'))).not.toBe(codeOf(framework));
  });
});
