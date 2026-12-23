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
//  - a bot finding: "bot finding A", "finding 6", "Finding B";
//  - a design choice by its letter: "Option A", with both capitals;
//  - the word "milestone";
//  - a step tag before "review": "M4a review", "E2b-1 review", "E2c plan
//    review", "M4b fix re-review".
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
// label in another shape ("(QR-first M1b-2)", "W2") is missed, and a later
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
  'GpsPlusSlamJs_AppFramework/src/utils/qr-payload/',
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
    String.raw`\bfinding \d`,
    String.raw`\bmilestone\b`,
    String.raw`\b[A-Z]\d+[a-z]?(?:-\d+)? (?:fix |plan |milestone )?(?:re-)?review\b`,
  ].join('|'),
  'gi'
);
// A finding named by a letter: upper case only, as "finding a <word>" is
// ordinary English and the flag above would make the class match it. After
// "bot" the label is already found as a bot finding. An option named by a
// letter needs its capital O too: "the option I chose" is ordinary English.
const LETTERED = /(?<![Bb]ot )\b[Ff]inding [A-Z]\b|\bOption [A-Z]\b/g;

const TEXT = /\.(ts|js|mjs|cjs|md|html|css|json)$/i;

/**
 * Every process label in one line of text, as the matched phrases, in order.
 *
 * @param {string} line
 * @returns {string[]}
 */
export function findProcessLabels(line) {
  return [...line.matchAll(LABEL), ...line.matchAll(LETTERED)]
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

    // A design choice named by its letter points at a list the reader does
    // not have. The capital O and the capital letter tell it from ordinary
    // English ("the option I chose").
    it('finds a lettered option, and leaves the ordinary word alone', () => {
      expect(findProcessLabels('# `seams.ts`: DEV-only test seam (Option A)')).toEqual(['Option A']);
      expect(findProcessLabels('Option B: the renderer owns it')).toEqual(['Option B']);
      expect(findProcessLabels('option a user picks, Option a user picks')).toEqual([]);
      expect(findProcessLabels('Options, Option Add, the option I chose')).toEqual([]);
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
    // checks nothing, so each entry must still name tracked files. One
    // listing serves every folder: a git process per folder costs more than
    // the scan itself and runs into the test timeout on a busy machine.
    const files = trackedFiles(...CLEANED);
    const empty = CLEANED.filter((folder) => !files.some((file) => file.startsWith(folder)));
    expect(empty, 'these folders match no tracked file').toEqual([]);
    expect(scanCleaned(files, CLEANED, readTracked)).toEqual([]);
  });
});
