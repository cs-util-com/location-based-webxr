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
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { findDuplicateProse, formatRuns } from './duplicate-prose.js';
import { matchLine } from './internal-references.js';
import { repoRoot } from './tracked-tree.js';

/**
 * The most bytes `AGENTS.md` may hold: its size when this was last set plus
 * 500 bytes of headroom. Only ever lowered. A rule that does not fit belongs
 * in an on-demand file (a skill), not in a raised number.
 */
const AGENTS_MD_MAX_BYTES = 10_740;

/** The size at which one agent tool cuts a rule file: never to be reached. */
const HARD_CEILING_BYTES = 24_000;

/** The fixed rule files; skills and nested `AGENTS.md` files are found. */
const FIXED_RULE_FILES = ['AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md', '.github/claude-review-guidelines.md'];

/**
 * Private locations, built from parts so this file names none of them in a
 * form a search would find: a path on the maintainers' machines, the private
 * sibling repository and its folders, and a dated private document name.
 *
 * @type {readonly { name: string, regex: RegExp }[]}
 */
const PRIVATE_PATHS = Object.freeze([
  { name: 'machine path', regex: new RegExp(`\\b[A-Za-z]:[\\\\/]${'gp'}s[\\\\/]`, 'i') },
  { name: 'private repository path', regex: new RegExp(`\\b${'gps-plus'}-slam/`) },
  { name: 'private folder', regex: new RegExp(`\\b${'GpsPlus'}SlamJs_(?:${'Do'}cs|${'Investi'}gation)\\b`) },
  { name: 'dated private doc', regex: /\b\d{4}-\d{2}-\d{2}-\d{4}-[\w-]+\.md\b/ },
]);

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
  { rule: 'the fast gate', phrase: 'CI=1 VITEST_MAX_WORKERS=4 GATE_SKIP_BROWSER_STAGES=1 pnpm run test:changed' },
  { rule: 'unit tests alone', phrase: '`pnpm run test:unit` alone is never enough' },
  { rule: 'pipefail', phrase: 'set -o pipefail' },
]);

/** @param {string} text */
const flat = (text) => text.replace(/\s+/g, ' ').toLowerCase();

/** @param {string} path repo-relative */
const read = (path) => readFileSync(resolve(repoRoot, path), 'utf8');

/**
 * The names of the private-path patterns `line` matches.
 *
 * @param {string} line
 * @returns {string[]}
 */
function privatePathHits(line) {
  return PRIVATE_PATHS.filter((p) => p.regex.test(line)).map((p) => p.name);
}

/**
 * Every rule file of the working tree: the fixed ones, each skill's
 * `SKILL.md` and every nested `AGENTS.md`, untracked ones included so a new
 * file is checked before it is staged.
 *
 * @returns {string[]}
 */
function ruleFiles() {
  const found = execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      ':(glob)**/AGENTS.md',
      ':(glob).claude/skills/*/SKILL.md',
    ],
    { cwd: repoRoot, encoding: 'utf8' },
  )
    .split('\0')
    .filter((p) => p !== '' && existsSync(resolve(repoRoot, p)));
  return [...new Set([...FIXED_RULE_FILES, ...found])].sort();
}

describe('privatePathHits', () => {
  // Why: the private-path patterns are the one part of these checks that is
  // new logic; each must fire on the shape it is for and stay quiet on the
  // public names it sits next to.
  const drive = ['C:', 'gps', 'x', 'AGENTS.md'].join('/');
  it.each([
    [drive, 'machine path'],
    [['c:', 'gps', 'tasks'].join('\\'), 'machine path'],
    [`see ${'gps-plus'}-slam/AGENTS.md`, 'private repository path'],
    [`${'GpsPlus'}SlamJs_${'Do'}cs/docs`, 'private folder'],
    [`${'GpsPlus'}SlamJs_${'Investi'}gation/src`, 'private folder'],
    [`docs/${'2099-01-01'}-0000-some-topic-plan.md`, 'dated private doc'],
  ])('flags %j as %s', (line, name) => {
    expect(privatePathHits(line)).toContain(name);
  });

  it.each([
    'gps-plus-slam-app-framework/src/utils/',
    'https://r4-gps-plus-slam.csutil.workers.dev',
    'GpsPlusSlamJs_AppFramework/src/',
    'a session named 2099-01-01_09-48-44',
    'logs/gps/today.txt',
  ])('passes %j', (line) => {
    expect(privatePathHits(line)).toEqual([]);
  });
});

describe('the rule files', () => {
  const files = ruleFiles();
  const texts = new Map(files.map((p) => [p, read(p)]));
  const agents = texts.get('AGENTS.md') ?? '';

  it('include every expected file', () => {
    // Why: a missing file would make every check below pass on nothing.
    for (const path of FIXED_RULE_FILES) expect(existsSync(resolve(repoRoot, path)), path).toBe(true);
  });

  it('state no rule twice', () => {
    // Why: two copies drift. Say it once in `AGENTS.md` (or one skill) and
    // point at it from everywhere else.
    const { runs } = findDuplicateProse(files.map((path) => ({ path, text: texts.get(path) ?? '' })));
    expect(runs, formatRuns(runs)).toEqual([]);
  });

  it('carry no internal reference or private path, on any line', () => {
    // Why: every agent working here loads these files as instructions, and
    // every contributor reads them, so a pointer they cannot follow (a
    // person who decided, a decision code, a branch or pull-request number,
    // a private path or document) is a rule nobody can check. The branch
    // guard reads only added lines; this one reads the whole file.
    const hits = [];
    for (const [path, text] of texts) {
      text.split(/\r?\n/).forEach((line, i) => {
        const names = [...matchLine(line, path), ...privatePathHits(line)];
        if (names.length > 0) hits.push(`${path}:${i + 1} - ${names.join(', ')}`);
      });
    }
    expect(hits, 'Say what the rule means in plain words, or point at a public file.').toEqual([]);
  });

  it.each(PINNED_RULES)('hold the "$rule" rule in AGENTS.md only', ({ phrase }) => {
    // Why: these rules are short or easily paraphrased, so the detector
    // cannot hold them, and their miss is expensive (a leaked private
    // pointer, a weakened test, a skipped gate stage, a red gate read as
    // green). The phrase pins the one home; any other rule file that states
    // it holds a second copy.
    expect(flat(agents)).toContain(flat(phrase));
    const elsewhere = files.filter((p) => p !== 'AGENTS.md' && flat(texts.get(p) ?? '').includes(flat(phrase)));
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
  const agents = existsSync(resolve(repoRoot, 'AGENTS.md')) ? read('AGENTS.md') : '';

  it('stays within its byte budget', () => {
    // Why: the file is loaded whole into every agent's context on every
    // turn, so each byte has a cost, and one agent tool drops everything
    // past 24,000 bytes. The budget is only lowered: a rule needed for one
    // activity only goes into an on-demand file.
    const bytes = Buffer.byteLength(agents, 'utf8');
    expect(AGENTS_MD_MAX_BYTES).toBeLessThanOrEqual(HARD_CEILING_BYTES);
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
    const skills = ruleFiles().filter((p) => p.startsWith('.claude/skills/'));
    const unlisted = skills.filter((p) => !agents.includes(p));
    expect(unlisted).toEqual([]);
  });
});
