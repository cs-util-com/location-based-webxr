// Repo-meta test: every rule that binds work in this repository has one home,
// `AGENTS.md`, and the other rule files point at it instead of restating it.
//
// Why this test matters: a rule written in two files drifts. The next edit
// changes one copy, the other keeps the old wording, and a reader (a
// contributor, a review bot or a coding agent) follows whichever copy it read
// first. These checks hold the one-home shape without a hand-kept list of the
// sentences to watch:
//
//  - the duplicate-prose detector finds any run of words two rule files
//    share, or one file repeats (`duplicate-prose.md` has the measured run
//    length);
//  - short rules and paraphrases are below what the detector can see, so the
//    rules whose miss is expensive carry a key phrase that must stand in
//    `AGENTS.md` and nowhere else;
//  - `CLAUDE.md` only imports `AGENTS.md`, so Claude Code (which reads
//    `CLAUDE.md` and skips `AGENTS.md` when both exist) gets the same rules;
//  - `AGENTS.md` stays small, because it is loaded whole into every agent's
//    context and one agent tool cuts a rule file at 24,000 bytes;
//  - the rule files carry no pointer a public reader cannot follow.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import { findDuplicateProse, formatRuns, tokenizeMarkdown } from './duplicate-prose.js';
import { matchLine } from './internal-references.js';
import { repoRoot, trackedFiles } from './tracked-tree.js';

/**
 * The most bytes `AGENTS.md` may hold: its size when this was last set plus
 * 500 bytes of headroom. Only ever lowered. A rule that does not fit belongs
 * in an on-demand file (a skill), not in a raised number.
 */
const AGENTS_MD_MAX_BYTES = 10_740;

/** The size at which one agent tool cuts a rule file: never to be reached. */
const HARD_CEILING_BYTES = 24_000;

/** The fixed rule files; the others are found by `RULE_PATHSPECS`. */
const FIXED_RULE_FILES = ['AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', '.github/claude-review-guidelines.md'];

/** Every other file an agent loads or is told to read as rules. */
const RULE_PATHSPECS = [
  ':(glob)**/AGENTS.md',
  ':(glob)**/CLAUDE.md',
  ':(glob).claude/skills/**/*.md',
  ':(glob).claude/agents/*.md',
  ':(glob).claude/rules/*.md',
];

/**
 * Private locations, built from parts so this file names none of them in a
 * form a search would find: a path on the maintainers' machines, a user's
 * home folder, and the private sibling repository and its folders.
 *
 * @type {readonly { name: string, regex: RegExp }[]}
 */
const PRIVATE_PATHS = Object.freeze([
  { name: 'machine path', regex: new RegExp(`\\b[A-Za-z]:[\\\\/]${'gp'}s[\\\\/]`, 'i') },
  { name: 'user home path', regex: /\b[A-Za-z]:[\\/]Users[\\/][^\\/\s]+[\\/]/i },
  { name: 'private repository path', regex: new RegExp(`\\b${'gps-plus'}-slam/`) },
  { name: 'private folder', regex: new RegExp(`\\b${'GpsPlus'}SlamJs_(?:${'Do'}cs|${'Investi'}gation)\\b`) },
]);

/** A dated document name: private unless this repository tracks it. */
const DATED_DOC = /\b\d{4}-\d{2}-\d{2}-\d{4}-[\w-]+\.md\b/g;

/**
 * The rules whose miss is expensive, each with a phrase that must stand in
 * `AGENTS.md` and in no other rule file: a short rule or a paraphrase of it
 * in a second file is a second home the detector cannot see.
 *
 * @type {readonly { rule: string, phrase: string }[]}
 */
const PINNED_RULES = Object.freeze([
  { rule: 'public text', phrase: 'Public text says what the code does and why' },
  { rule: 'never weaken a test', phrase: 'Never weaken an assertion' },
  { rule: 'the fast gate', phrase: '`CI=1 VITEST_MAX_WORKERS=4 GATE_SKIP_BROWSER_STAGES=1 pnpm run test:changed`' },
  { rule: 'unit tests alone', phrase: '`pnpm run test:unit` alone is never enough' },
  { rule: 'pipefail', phrase: '`set -o pipefail`' },
  { rule: 'gate once per step', phrase: 'Gate once per step, not per TDD cycle' },
  { rule: 'machine-slot exit codes', phrase: 'A queue timeout exits 75 and a stalled stage 124' },
  { rule: 'timing tables', phrase: 'are local numbers and never go into a commit' },
  { rule: 'TDD by default', phrase: 'TDD by default' },
  { rule: 'sidecars', phrase: 'Every production code file has a `*.md` sidecar' },
  { rule: 'Redux app state', phrase: 'App state lives in the Redux store' },
  { rule: 'no em dashes', phrase: 'No em dashes in anything you write' },
]);

/** @param {string} path */
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');

/**
 * Reads each existing rule file under `root` into a map from path to UTF-8
 * text, skipping missing paths so a deleted file fails the presence check
 * instead of throwing before any test runs.
 *
 * @param {readonly string[]} paths
 * @param {string} [root]
 * @returns {Map<string, string>}
 */
function readRuleFiles(paths, root = repoRoot) {
  /** @type {Map<string, string>} */
  const texts = new Map();
  for (const p of paths) {
    const full = resolve(root, p);
    if (existsSync(full)) texts.set(p, readFileSync(full, 'utf8'));
  }
  return texts;
}

/** @param {string} text */
const tokenLine = (text) => `\u0001${tokenizeMarkdown(text).tokens.map((tok) => tok.t).join('\u0001')}\u0001`;

/** @param {string} text */
const plain = (text) => text.replace(/`/g, '').replace(/\s+/g, ' ').toLowerCase();

/**
 * Whether `text` states `phrase`: as the same run of detector tokens (so
 * emphasis, links, wrapping and capitals cannot hide it), or as the same
 * words with the code marks dropped (so a command written without backticks
 * is found too).
 *
 * @param {string} text Markdown
 * @param {string} phrase Markdown
 */
function holds(text, phrase) {
  return tokenLine(text).includes(tokenLine(phrase)) || plain(text).includes(plain(phrase));
}

/**
 * The names of the private-path patterns `line` matches.
 *
 * @param {string} line
 * @param {ReadonlySet<string>} trackedNames base names of the tracked files
 * @returns {string[]}
 */
function privatePathHits(line, trackedNames) {
  const names = PRIVATE_PATHS.filter((p) => p.regex.test(line)).map((p) => p.name);
  if ([...line.matchAll(DATED_DOC)].some((m) => !trackedNames.has(m[0]))) names.push('dated private doc');
  return names;
}

/**
 * Every rule file of the working tree: the fixed ones and every file
 * `RULE_PATHSPECS` finds, untracked ones included so a new file is checked
 * before it is staged.
 *
 * @returns {string[]}
 */
function ruleFiles() {
  const found = execFileSync(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', ...RULE_PATHSPECS],
    { cwd: repoRoot, encoding: 'utf8' },
  )
    .split('\0')
    .filter((p) => p !== '' && existsSync(resolve(repoRoot, p)));
  return [...new Set([...FIXED_RULE_FILES, ...found])].sort();
}

describe('privatePathHits', () => {
  // Why: the private-path patterns are new logic; each must fire on the
  // shape it is for and stay quiet on the public names it sits next to.
  const dated = `${'2099-01-01'}-0000-some-topic-plan.md`;
  const none = new Set();
  it.each([
    [['C:', 'gps', 'x', 'AGENTS.md'].join('/'), 'machine path'],
    [['c:', 'gps', 'tasks'].join('\\'), 'machine path'],
    [['C:', 'Users', 'someone', 'notes.md'].join('/'), 'user home path'],
    [['d:', 'users', 'someone', 'AppData'].join('\\'), 'user home path'],
    [`see ${'gps-plus'}-slam/AGENTS.md`, 'private repository path'],
    [`${'GpsPlus'}SlamJs_${'Do'}cs/docs`, 'private folder'],
    [`${'GpsPlus'}SlamJs_${'Investi'}gation/src`, 'private folder'],
    [`docs/${dated}`, 'dated private doc'],
  ])('flags %j as %s', (line, name) => {
    expect(privatePathHits(line, none)).toContain(name);
  });

  it.each([
    'gps-plus-slam-app-framework/src/utils/',
    'https://r4-gps-plus-slam.csutil.workers.dev',
    'GpsPlusSlamJs_AppFramework/src/',
    'a session named 2099-01-01_09-48-44',
    'logs/gps/today.txt',
    'C:/Users alone',
  ])('passes %j', (line) => {
    expect(privatePathHits(line, none)).toEqual([]);
  });

  it('passes a dated doc this repository tracks, and flags one it does not', () => {
    // Why: public dated follow-up docs exist here, and the rules tell people
    // to file them; only a name nobody here can open is a private pointer.
    expect(privatePathHits(`see docs/${dated}`, new Set([dated]))).toEqual([]);
    expect(privatePathHits(`see docs/${dated} and x/${dated.replace('some', 'other')}`, new Set([dated]))).toEqual([
      'dated private doc',
    ]);
  });
});

describe('holds', () => {
  // Why: a pin compared on raw text would miss a copy restyled with
  // emphasis or wrapped differently, the most common shape of a copy.
  it('finds a phrase through emphasis, a line break and capitals', () => {
    expect(holds('You must *never*\n**WEAKEN** an assertion here.', 'Never weaken an assertion')).toBe(true);
  });

  it('finds a quoted command written without its backticks', () => {
    expect(holds('Use set -o pipefail first.', '`set -o pipefail`')).toBe(true);
  });

  it('does not find a different wording', () => {
    expect(holds('Never weaken assertions.', 'Never weaken an assertion')).toBe(false);
  });
});

describe('readRuleFiles', () => {
  it('reads existing files under root and skips missing paths without throwing', () => {
    // Why: reading rule files without guarding missing paths throws while the
    // suite is collected and hides every check in the block instead of failing
    // the named presence test; using a temp folder keeps the check independent
    // of the real AGENTS.md and its title.
    const dir = mkdtempSync(join(tmpdir(), 'agent-rules-'));
    try {
      writeFileSync(join(dir, 'a.md'), '# Rule\n', 'utf8');
      const texts = readRuleFiles(['a.md', 'missing.md'], dir);
      expect([...texts.entries()]).toEqual([['a.md', '# Rule\n']]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the rule files', () => {
  /** @type {Map<string, string>} */
  let texts = new Map();
  let agents = '';

  beforeAll(() => {
    texts = readRuleFiles(ruleFiles());
    agents = texts.get('AGENTS.md') ?? '';
  });

  it('include every expected file', () => {
    // Why: a missing file would make every check below pass on nothing.
    for (const path of FIXED_RULE_FILES) expect(existsSync(resolve(repoRoot, path)), path).toBe(true);
  });

  it('state no rule twice', () => {
    // Why: two copies drift. Say it once in `AGENTS.md` (or one skill) and
    // point at it from everywhere else.
    const { runs } = findDuplicateProse([...texts].map(([path, text]) => ({ path, text })));
    expect(runs, formatRuns(runs)).toEqual([]);
  });

  it('carry no internal reference or private path, on any line', () => {
    // Why: every agent working here loads these files as instructions, and
    // every contributor reads them, so a pointer they cannot follow (a
    // person who decided, a decision code, a branch or pull-request number,
    // a private path or document) is a rule nobody can check. The branch
    // guard reads only added lines; this one reads the whole file.
    const trackedNames = new Set(trackedFiles().map((p) => basename(p)));
    const hits = [];
    for (const [path, text] of texts) {
      text.split(/\r?\n/).forEach((line, i) => {
        const names = [...matchLine(line, path), ...privatePathHits(line, trackedNames)];
        if (names.length > 0) hits.push(`${path}:${i + 1} - ${names.join(', ')}`);
      });
    }
    expect(hits, 'Say what the rule means in plain words, or point at a public file.').toEqual([]);
  });

  it.each(PINNED_RULES)('hold the "$rule" rule in AGENTS.md only', ({ phrase }) => {
    // Why: these rules are short or easily paraphrased, so the detector
    // cannot hold them, and their miss is expensive (a leaked private
    // pointer, a weakened test, a skipped gate stage, a red gate read as
    // green, a committed local table). The phrase pins the one home; any
    // other rule file that states it holds a second copy.
    expect(holds(agents, phrase)).toBe(true);
    const elsewhere = [...texts.keys()].filter((p) => p !== 'AGENTS.md' && holds(texts.get(p) ?? '', phrase));
    expect(elsewhere, `restated outside AGENTS.md: ${elsewhere.join(', ')}`).toEqual([]);
  });
});

describe('CLAUDE.md', () => {
  it('only imports AGENTS.md', () => {
    // Why: Claude Code reads `CLAUDE.md` and skips `AGENTS.md` when both
    // exist, so without the import it would get no rules, and any text
    // beyond the import would be a second home for a rule.
    expect(read('CLAUDE.md')).toBe('@AGENTS.md\n');
  });
});

describe('AGENTS.md', () => {
  let agents = '';

  beforeAll(() => {
    agents = readRuleFiles(['AGENTS.md']).get('AGENTS.md') ?? '';
  });

  it('keeps the byte budget under the truncation ceiling', () => {
    // Why: a budget raised past the tool truncation ceiling would allow
    // AGENTS.md to grow until the tool cuts it silently while the budget check
    // still passes.
    expect(
      AGENTS_MD_MAX_BYTES,
      `AGENTS_MD_MAX_BYTES (${AGENTS_MD_MAX_BYTES}) exceeds the ${HARD_CEILING_BYTES}-byte tool truncation ceiling`,
    ).toBeLessThanOrEqual(HARD_CEILING_BYTES);
  });

  it('stays within its byte budget', () => {
    // Why: the file is loaded whole into every agent's context on every
    // turn, so each byte has a cost, and one agent tool drops everything
    // past 24,000 bytes. The budget is only lowered: a rule needed for one
    // activity only goes into an on-demand file.
    const bytes = Buffer.byteLength(agents, 'utf8');
    expect(
      bytes,
      `AGENTS.md is ${bytes} bytes, over the ${HARD_CEILING_BYTES}-byte tool truncation ceiling`,
    ).toBeLessThanOrEqual(HARD_CEILING_BYTES);
    expect(
      bytes,
      `AGENTS.md is ${bytes} bytes, over its budget of ${AGENTS_MD_MAX_BYTES}: move detail to an on-demand file (a skill under .claude/skills/) instead of raising the budget`,
    ).toBeLessThanOrEqual(AGENTS_MD_MAX_BYTES);
  });

  it('keeps the commit-gate anchor', () => {
    // Why: other files and briefs link to `AGENTS.md#the-commit-gate`; a
    // renamed heading would break every one of those links silently.
    expect(agents.match(/<a id="the-commit-gate"><\/a>/g) ?? []).toHaveLength(1);
  });

  it('contains no em dash', () => {
    // Why: the file that states the no-em-dash rule is the one every new
    // text is copied from.
    expect(agents.includes('\u2014')).toBe(false);
  });

  it('lists every skill folder', () => {
    // Why: a skill nobody lists is a rule no reader is told to load.
    const skills = ruleFiles().filter((p) => /^\.claude\/skills\/[^/]+\/SKILL\.md$/.test(p));
    const unlisted = skills.filter((p) => !agents.includes(p));
    expect(unlisted).toEqual([]);
  });

  it('names only skills that exist', () => {
    // Why: a listed skill that is missing sends every reader to a file that
    // is not there, so its rules silently stop applying.
    const named = [...agents.matchAll(/\.claude\/skills\/([\w-]+)\/SKILL\.md/g)].map((m) => m[0]);
    const missing = named.filter((p) => !existsSync(resolve(repoRoot, p)));
    expect(missing).toEqual([]);
  });
});
