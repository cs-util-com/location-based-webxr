// Repo-meta test: no process labels in the cleaned folders.
//
// Why this test matters: comments, sidecars and test titles carried the
// label of the step that wrote them ("(M4a review #6)", "bot finding
// B", "the E2c plan review") in place of the reason. A reader of
// this repository has no list those labels index into, so the label tells
// them nothing, and the habit spreads because every new comment copies its
// neighbour (`AGENTS.md`, "Writing"). A sentence states the fact or the
// reason itself, or reads complete without the label.
//
// The backlog is cleared folder by folder, so the guard holds only the
// CLEANED folders at zero: each cleaned batch adds its folders below, and a
// folder stays listed for good. `internal-references.test.js` checks the
// lines a change ADDS for change numbers; this guard holds whole folders, so
// an old label left on an untouched line counts too.
//
// What counts as a label (the shapes the backlog used):
//
//  - a numbered review finding: "review #3", "re-review #2", "review 6";
//  - a pull request by number: "PR", a space, "#" and the number;
//  - a finding: "bot finding A", "finding 6", "Finding #5", "Finding B",
//    "findings H1";
//  - the word "milestone";
//  - a step tag before "review": "M4a review", "E2b-1 review", "E2c plan
//    review", "M4b fix re-review";
//  - an item of a quality review: that name, and its bare code ("D-4");
//  - a numbered item, note decision or risk of a plan: "H6 item 2",
//    "Note 5 decision", "Risk R5";
//  - a test title that opens with a label and a dash: "H1 - ...".
//
// Shapes that are not labels and are left alone: a library release ("three.js
// r184"), a game round ("round 2"), the word review in its own sense ("the
// review screen", "Review your tour"), key names ("F2"), and ids in test data.
//
// Limits: only tracked text files of the extensions below are read, so a
// new file is seen once staged. That is enough for a label, which is a
// matter of wording: CI reads every committed file before a merge.
// (`no-decision-codes.test.js` reads untracked files too, because a
// decision code is a private name that must never leave the machine.) A
// label in another shape ("(QR-first M1b-2)", "W2", a bare "H1", "Note 5", a
// title that opens with "H1:", an item code of two digits) is missed, because
// a key name, a tour's own notes and a product code read the same; a later
// batch clears it by hand. The other way round, prose that counts ("a test
// finding 3 px") or says "milestone" in its ordinary sense is flagged and
// reworded: a missed label in a cleaned folder stays for good, a flagged
// sentence is seen at once. The guard is a floor: the rule in `AGENTS.md`
// binds every line.

import { describe, expect, it } from 'vitest';

import { readTracked, trackedFiles } from './tracked-tree.js';

/** The cleaned folders, repo-relative, each ending in `/`. */
export const CLEANED = [
  'GpsPlusSlamJs_AnchorStarter/',
  'GpsPlusSlamJs_AppFramework/src/ar/',
  'GpsPlusSlamJs_AppFramework/src/composition/',
  'GpsPlusSlamJs_AppFramework/src/core/',
  'GpsPlusSlamJs_AppFramework/src/geo/',
  'GpsPlusSlamJs_AppFramework/src/licensing/',
  'GpsPlusSlamJs_AppFramework/src/osm-bridge/',
  'GpsPlusSlamJs_AppFramework/src/sensors/',
  'GpsPlusSlamJs_AppFramework/src/state/',
  'GpsPlusSlamJs_AppFramework/src/types/',
  'GpsPlusSlamJs_AppFramework/src/utils/',
  'GpsPlusSlamJs_DesignSystem/',
  'GpsPlusSlamJs_EditorKit/',
  'GpsPlusSlamJs_Landing/',
  'GpsPlusSlamJs_MinimalExample/',
  'GpsPlusSlamJs_PhysicsDemo/',
  'GpsPlusSlamJs_QrTrackingDemo/',
  'GpsPlusSlamJs_SiteWorker/',
  'GpsPlusSlamJs_TourViewer/src/editor/',
  'GpsPlusSlamJs_WayfindingHudDemo/',
  'scripts/',
];

const LABEL = new RegExp(
  [
    String.raw`\b(?:re-)?review #?\d`,
    String.raw`\bPR #\d`,
    String.raw`\bbot finding`,
    String.raw`\bfindings? #?\d`,
    String.raw`\bquality-review\b`,
    String.raw`\bmilestone\b`,
    String.raw`\b[A-Z]\d+[a-z]?(?:-\d+)? (?:fix |plan |milestone )?(?:re-)?review\b`,
  ].join('|'),
  'gi'
);
// A finding named by a letter: upper case only, as "finding a <word>" is
// ordinary English and the flag above would make the class match it. After
// "bot" the label is already found as a bot finding.
const LETTERED = /(?<![Bb]ot )\b[Ff]indings? [A-Z]\d*\b/g;
// Item codes of a plan or an audit, upper case only. The bare code is one
// letter from A to G and one digit with no hyphen, letter or digit beside it:
// "N-1" is a count, and an id or a longer code holds the same characters.
const ITEM = new RegExp(
  [
    String.raw`(?<![\w-])[A-G]-\d(?![\w-])`,
    String.raw`\b[A-Z]\d+ item \d`,
    String.raw`\b[Nn]ote \d+ decision\b`,
    String.raw`\b[Rr]isk [A-Z]\d+\b`,
    String.raw`\b(?:describe|it|test)\(['"\x60][A-Z]\d+ [\u2014\u2013-]`,
  ].join('|'),
  'g'
);

const TEXT = /\.(ts|js|mjs|cjs|md|html|css|json)$/i;

/**
 * Every process label in one line of text, as the matched phrases, in order.
 *
 * @param {string} line
 * @returns {string[]}
 */
export function findProcessLabels(line) {
  return [...line.matchAll(LABEL), ...line.matchAll(LETTERED), ...line.matchAll(ITEM)]
    .sort((a, b) => a.index - b.index)
    .map((match) => match[0]);
}

/**
 * `"<file>:<line>: <phrase>"` for every label in the text files of `files`
 * that lie in a cleaned folder.
 *
 * @param {readonly string[]} files repo-relative paths
 * @param {readonly string[]} cleaned folders, each ending in `/`
 * @param {(path: string) => string} read
 * @returns {string[]}
 */
export function scanCleaned(files, cleaned, read) {
  const hits = [];
  for (const file of files) {
    if (!TEXT.test(file) || !cleaned.some((folder) => file.startsWith(folder))) continue;
    let text;
    try {
      text = read(file);
    } catch {
      // Tracked but deleted in the working tree: nothing to read.
      continue;
    }
    text.split('\n').forEach((line, index) => {
      for (const phrase of findProcessLabels(line)) hits.push(`${file}:${index + 1}: ${phrase}`);
    });
  }
  return hits;
}

// The example labels below that `internal-references.test.js` also
// knows (a pull request or branch number) are built at run time, so that
// guard sees no literal one in this file. Every number is made up: none
// names a real branch or pull request.
const PR = ['PR', '#4242'].join(' ');
const PR_MATCH = ['PR', '#4'].join(' ');
const BRANCH = ['r', '4243'].join('');

describe('process labels', () => {
  describe('findProcessLabels', () => {
    // The shapes the backlog used. Missing one lets that habit back in.
    it('finds a numbered review finding, a PR number and a bot finding', () => {
      expect(findProcessLabels('contact or cover; M4a review #6) are said')).toEqual(['M4a review']);
      expect(findProcessLabels(`(picked, but gone before its read, ${PR} review);`)).toEqual([PR_MATCH]);
      expect(findProcessLabels(`until the rejection landed (${PR} bot finding B).`)).toEqual([
        PR_MATCH,
        'bot finding',
      ]);
      expect(findProcessLabels('(`inputText`, B2a review 6).')).toEqual(['B2a review']);
      expect(findProcessLabels('waits for a second click (re-review #2: after')).toEqual(['re-review #2']);
      expect(findProcessLabels('// Why (B2a review finding 6, design): the')).toEqual(['B2a review', 'finding 6']);
    });

    // A step tag names the step, not the reason, wherever it stands.
    it('finds a step tag before a review, and the word milestone', () => {
      expect(findProcessLabels('written over the original (E2b-1 review #1)')).toEqual(['E2b-1 review']);
      expect(findProcessLabels('before the tour shows (E2c plan review #7)')).toEqual(['E2c plan review']);
      expect(findProcessLabels('falls back unseen (the M4b fix re-review #2).')).toEqual(['M4b fix re-review']);
      expect(findProcessLabels(`wrote the original over it (${BRANCH} review #1).`)).toEqual([`${BRANCH} review`]);
      expect(findProcessLabels('left for the inspector-editing milestone: a')).toEqual(['milestone']);
    });

    // A guard that flags ordinary prose gets worked around by rewording
    // good comments; these are the false positives the backlog showed.
    it('leaves a library release, a game round, the review screen and key names alone', () => {
      expect(findProcessLabels('the old null-deref (fixed in three.js r184),')).toEqual([]);
      expect(findProcessLabels('the second round starts after round 1 ends')).toEqual([]);
      expect(findProcessLabels('// the review screen lists each photo')).toEqual([]);
      expect(findProcessLabels('"Review your tour" opens the list')).toEqual([]);
      expect(findProcessLabels('F2 renames, Shift+F10 opens the menu, preview 3')).toEqual([]);
    });

    // "finding a" is ordinary English; a finding label is a digit or an
    // upper-case letter, so only those count.
    it('leaves "finding a <word>" alone, and still finds a lettered finding', () => {
      expect(findProcessLabels('the dialog is for finding a better look')).toEqual([]);
      expect(findProcessLabels('enough for TS to stop finding a portable name')).toEqual([]);
      expect(findProcessLabels('(Finding A: the toast) and finding 6')).toEqual(['Finding A', 'finding 6']);
    });

    // A numbered finding is caught even with a word after it ("Finding 4
    // fix"): the backlog wrote labels that way, and a label missed in a
    // cleaned folder stays for good, while prose that counts ("finding 3
    // photos") is seen at once and reworded. A capitalised "Bot finding B"
    // is one label, reported once.
    it('finds a numbered finding with a word after it, and reports a bot finding once', () => {
      expect(findProcessLabels('confirms Finding 4 fix.')).toEqual(['Finding 4']);
      expect(findProcessLabels('(review finding 6, design) and (finding 2)')).toEqual(['finding 6', 'finding 2']);
      expect(findProcessLabels('(Bot finding B)')).toEqual(['Bot finding']);
    });

    // An audit numbered its items by area ("D-4"), and later comments cite
    // the bare item without the audit's name, so both halves count alone.
    it('finds a quality review by name, and its item codes with or without it', () => {
      expect(findProcessLabels('Moved to a module of its own (quality-review D-4).')).toEqual([
        'quality-review',
        'D-4',
      ]);
      expect(findProcessLabels('re-tuned with D-1 (the average advances per fix)')).toEqual(['D-1']);
      expect(findProcessLabels('the exact cost F-3 removed.')).toEqual(['F-3']);
    });

    // The same finding label with a hash, in the plural, or with a letter
    // and a number: each stood in a cleaned folder the older shapes passed.
    it('finds a finding written with a hash, in the plural or by a letter and a number', () => {
      expect(findProcessLabels('migration guards (Finding #5)')).toEqual(['Finding #5']);
      expect(findProcessLabels('solar dates (findings 1 and 4)')).toEqual(['findings 1']);
      expect(findProcessLabels('asserts findings H1/H2')).toEqual(['findings H1']);
      expect(findProcessLabels('decouples the store (Finding H3).')).toEqual(['Finding H3']);
    });

    // An item, note or risk of a plan is numbered in the plan alone.
    it('finds a plan item, a numbered note decision and a numbered risk', () => {
      expect(findProcessLabels('kept for the caller (H6 item 2)')).toEqual(['H6 item 2']);
      expect(findProcessLabels('one marker per code (Note 5 decision)')).toEqual(['Note 5 decision']);
      expect(findProcessLabels('camera target follows (Risk R5 fix).')).toEqual(['Risk R5']);
    });

    // A title that opens with a label prints it in every test report.
    it('finds a test title that opens with a label', () => {
      expect(findProcessLabels("  describe('H1 \u2014 badge state', () => {")).toEqual(["describe('H1 \u2014"]);
      expect(findProcessLabels("  it('H4 - stays low indoors', () => {")).toEqual(["it('H4 -"]);
    });

    // The new shapes sit close to ordinary code and prose: a key name or a
    // paper size opens a title, a span counts to N-1, an id or a date holds
    // a letter and a digit around a hyphen, and a tour has notes and risks.
    it('leaves key names, paper sizes, counts, ids and numbered notes alone', () => {
      expect(findProcessLabels("it('F2 renames the row', () => {")).toEqual([]);
      expect(findProcessLabels("it('A4 and Letter are the real sheets', () => {")).toEqual([]);
      expect(findProcessLabels('the sum across the last N-1 pairs')).toEqual([]);
      expect(findProcessLabels("id: '3f0c2a1e-9b7d-4A-7c-A-1-b', sku 'BA-7', 'C-3d', 'A-10'")).toEqual([]);
      expect(findProcessLabels("addText('Note 1'); note 1 decides nothing")).toEqual([]);
      expect(findProcessLabels('the findings are listed; a risk R grows with speed')).toEqual([]);
    });
  });

  describe('scanCleaned', () => {
    // The failure message must name file and line, so a new label is found
    // from the message alone; a folder not yet cleaned stays out.
    it('reports file, line and phrase in the cleaned folders only', () => {
      const texts = {
        'Pkg/a.ts': '// ok\n// the reason (M4a review #2)\n',
        'Pkg/b.png': 'M4a review',
        'Other/c.ts': `// (${PR})`,
      };
      const read = (file) => {
        if (!(file in texts)) throw new Error('ENOENT');
        return texts[file];
      };
      expect(scanCleaned(['Pkg/a.ts', 'Pkg/b.png', 'Pkg/gone.md', 'Other/c.ts'], ['Pkg/'], read)).toEqual([
        'Pkg/a.ts:2: M4a review',
      ]);
    });
  });

  it('the cleaned folders carry no process label', () => {
    // A hit names its file and line: state the fact or the reason in words,
    // or cut the label when the sentence reads complete without it.
    // A renamed folder or a typo would match no file and pass while it
    // checks nothing, so each entry must still name tracked files.
    for (const folder of CLEANED) {
      expect(trackedFiles(folder), `${folder} matches no tracked file`).not.toEqual([]);
    }
    expect(scanCleaned(trackedFiles(...CLEANED), CLEANED, readTracked)).toEqual([]);
  });
});
