// Repo-meta test: behaviour this repo has REMOVED is not still described as current.
//
// Why this test matters: `retracted-osm-figures.test.js` guards retracted
// *numbers*. This is the same defect class for retracted *behaviour*, and it
// has now happened once, expensively:
//
//   2026-06-06 — `createGpsAnchor`'s **large-jump bypass** (an on-screen snap
//   that overrode the frustum gate on a >2°/4 m/20 m alignment delta) was
//   removed, because once the whole frame rides one lerped `arWorldGroup`
//   matrix a large jump is already absorbed smoothly for the entire view, so a
//   per-anchor on-screen snap only manufactured a visible hard jump. The
//   removal is recorded in `gps-anchor.ts.md`. THREE README sites went on
//   describing the bypass as live for over two months — including the public
//   front page of the repo.
//
//   Found 2026-08-20, and not by a gate: by a fact-check of marketing drafts
//   that had faithfully paraphrased the stale README into claims that were the
//   exact inverse of the shipped code. A wrong sentence in a README is the
//   input to everything downstream — the next plan, the next article, the next
//   developer's mental model — which is precisely how a doc bug becomes a
//   public credibility problem.
//
// What it does NOT do: judge whether a description is right. It enforces only
// that specific, formally-removed behaviours are not stated as current. A NEW
// wrong description is still invisible here, and no automated check fixes that.

import { beforeAll, describe, it, expect } from 'vitest';

import { readTracked, trackedFiles } from './tracked-tree.js';

/**
 * Behaviours this repo has removed, each with the sentences that actually
 * shipped describing them as live.
 *
 * `witnesses` is not decoration. `retracted-osm-figures.test.js` records that
 * its first latency pattern matched nothing that had ever been wrong in this
 * tree and missed everything that had — so every pattern here is asserted
 * against the real historical text below, and a pattern that stops matching
 * its own witness fails the suite.
 */
const REMOVED_BEHAVIOURS = [
  {
    pattern: /\blarge(r)?\s+alignment\s+jumps?\b[^.]{0,140}?\b(bypass|force|override)/i,
    label:
      "createGpsAnchor's large-jump bypass (removed 2026-06-06 — the on-screen commit is suppressed regardless of correction size; see gps-anchor.ts.md)",
    witnesses: [
      'larger alignment jumps bypass that gate so the object does not stay in a stale location',
      'Large alignment jumps still force a correction so content does not remain in a stale location.',
    ],
  },
  {
    pattern: /\balignment\s+drifts?\s+far\s+enough\b/i,
    label:
      'the "corrects anyway once drift is large enough" phrasing of the same removed bypass (removed 2026-06-06)',
    witnesses: [
      'while still correcting if alignment drifts far enough that content would otherwise be left in a stale spot',
    ],
  },
  {
    // A retracted CAPABILITY claim: two files called the File System Access
    // pickers "reliable" on Android Chrome, in the voice of a measured
    // finding, and nothing had measured it. What holds: Chrome for Android
    // has `showSaveFilePicker` and `showOpenFilePicker` since version 132,
    // and writes through a picked directory there were unreliable and failed
    // in testing; see external-file-storage.ts.md. The blanket "reliable"
    // stays out, which is the "a wrong sentence is the input to everything
    // downstream" failure this file was created for.
    //
    // CONTEXT REQUIRED: "reliable on Android" is a sentence someone might write
    // truthfully about something else in this tree. What makes a match mean
    // "someone is claiming the pickers work there" is the picker name, the
    // API's own name, or the picker's distinctive argument.
    //
    // THE NARROWING IS PER-LINE, and that assumption is what this entry got
    // wrong on its first writing: `selectReadFolder`'s docstring said "Uses
    // mode: 'read' which is reliable on Android Chrome" with the picker call
    // NINE LINES below it, so the pattern matched, the context rejected, and
    // the guard reported clean while the claim shipped (PR #446 review).
    // `mode: 'read'` is as specific as the picker name and appears on the
    // offending line, so it joins the alternation - and the sentence joins
    // the witnesses, which is what forces the pair to be able to see it.
    pattern: /\breliabl[ey]\b[^.]{0,120}?\bandroid\b/i,
    context:
      /(?:\b(?:showDirectoryPicker|showSaveFilePicker|File System Access)\b|mode:\s*'read')/i,
    label:
      'the File System Access pickers described as reliable on Android Chrome (retracted 2026-09-10: unmeasured; the save-file, open-file and directory pickers exist there since Chrome 132, and writes through a picked directory were unreliable and failed in testing; see external-file-storage.ts.md)',
    witnesses: [
      'The File System Access API works reliably on Android Chrome when:',
      "Uses `showDirectoryPicker({ mode: 'read' })` and `showSaveFilePicker()` which are reliable on Android Chrome, unlike `createWritable()` on directory handles.",
      " * Uses mode: 'read' which is reliable on Android Chrome.",
    ],
  },
  {
    // The world under arWorldGroup no longer eases toward a new alignment:
    // every change lands in the frame it arrives, and smoothing, if any, is
    // an app's own. The pattern is the easing VERB with what eased; the
    // context keeps it to sentences about corrections and the AR view, so a
    // UI animation that "eases in smoothly" stays legal.
    //
    // OWN MARKERS: the sentence that shipped also says "does not override",
    // a shared marker that negates a DIFFERENT verb (the removed bypass), so
    // under the shared set this entry read that line as history and passed.
    // The witness check below now fails any witness a marker would exempt.
    markers: /\b(removed|retracted|superseded|no longer eases?)\b/i,
    pattern: /\b(?:eases?|eased|easing)\s+(?:into it together|in smoothly)\b/i,
    context: /\b(?:AR view|corrections?|alignment)\b/i,
    label:
      'the AR view easing into a new alignment (removed 2026-11-22: every alignment change lands in the frame it arrives; see ar-world-group-alignment.ts.md)',
    witnesses: [
      "a large alignment change does not override that, because the whole AR view eases into it together rather than one object snapping under the user's gaze.",
      'point of view. Later corrections ease in smoothly rather than teleporting.',
    ],
  },
  {
    // NOT a behaviour removal — a retracted MEASUREMENT, kept here rather than
    // in the figures guard because it is a claim about how the system behaves
    // over time, and because it reached three READMEs and four articles from a
    // single unsourced sentence. The corpus (51 recordings) puts the median at
    // ~120 s to come within a metre of the estimate's own final answer, with
    // ~7 m still remaining at ~20 s. The two are not the same quantity, which
    // is precisely why the short form must not circulate unqualified.
    // CONTEXT REQUIRED, like the sibling guard's bare-duration entry: "15
    // seconds" alone appears in timeouts, budgets and test durations all over
    // this tree, and a guard that cries wolf gets disabled. The context words
    // are what make a match mean "someone is stating a convergence time".
    //
    // The pattern was ALSO wrong on first writing — it required "of walking"
    // and so missed one of the two sentences that actually shipped ("for
    // roughly 15 seconds in representative outdoor conditions"). The
    // witness check below caught it, which is the entire reason that check
    // exists.
    pattern: /\b(?:roughly|about|after|for)\s+(?:15|fifteen)\s+seconds\b/i,
    context: /\b(?:walk|walked|walking|drift|alignment|converg)/i,
    label:
      '"roughly 15 seconds of walking" as a convergence claim (retracted 2026-08-20 — the only corpus measurement is a ~2 min median)',
    witnesses: [
      'After roughly 15 seconds of walking in representative outdoor conditions, visible drift typically drops well below raw GPS',
      'Once the user has walked for roughly 15 seconds in representative outdoor conditions, the solver has enough baseline',
    ],
  },
];

/**
 * Language that marks the behaviour as history or as an explicit negation,
 * rather than as a live claim.
 *
 * Deliberately narrow, for the reason the sibling guard records at length: a
 * marker set made of ordinary English rehabilitates by coincidence, which is
 * indistinguishable from not having the gate. Each entry here either names the
 * removal or negates the specific verb the pattern matched.
 *
 * "does not stay" was dropped from it: the bypass entry's own first witness
 * says "does not stay in a stale location", so the scan read the very sentence
 * it was written for as history. The witness check now fails any witness a
 * marker would exempt.
 */
const MARKERS =
  /\b(removed|retracted|superseded|no longer exists|does not (force|bypass|override)|not size-limited|no large-jump)\b/i;

/** @returns {string[]} tracked .md and .ts files, excluding this guard itself */
function trackedDocs() {
  return trackedFiles('*.md', '*.ts')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((file) => !file.endsWith('retracted-behaviour-claims.test.js'));
}

/**
 * ONE pass over the tree for ALL patterns, memoised.
 *
 * The scan covers ~3 660 tracked files and ~33 MB (2026-10-26; ~1850 and
 * ~3.7 MB when this was written). Re-reading that per
 * behaviour put the suite over vitest's default 5 s timeout the moment a
 * second behaviour was added — i.e. the guard's cost grew with exactly the
 * thing it is meant to accumulate, which would have made every future entry
 * an argument about test speed instead of about correctness.
 *
 * @type {Map<string, string[]> | undefined}
 */
let offendersByLabel;

/** @returns {Map<string, string[]>} label → "file:line" of live claims */
function scanTree() {
  if (offendersByLabel !== undefined) {
    return offendersByLabel;
  }
  const found = new Map(REMOVED_BEHAVIOURS.map(({ label }) => [label, []]));
  for (const file of trackedDocs()) {
    let text;
    try {
      text = readTracked(file);
    } catch {
      continue; // deleted-but-tracked during a rebase; not this gate's job
    }
    // Cheap pre-filter: the overwhelming majority of files contain none of the
    // trigger words, and skipping their line split is what keeps this under a
    // second. Every entry's context words must appear here, or that entry
    // silently stops being enforced on files the filter drops.
    // `android` is here for the picker-capability entry, and the paragraph
    // above is why: that entry's pattern REQUIRES the word, so leaving it out
    // of this filter would drop every file the entry exists to scan and the
    // entry would pass forever having read nothing.
    if (!/alignment|walk|drift|converg|android/i.test(text)) {
      continue;
    }
    // The trigger words now pass about half the files (1 697 of 3 661 on
    // 2026-10-26), so the line split is skipped too where no entry's pattern
    // matches the file's text at all: about two files remain, and the scan
    // after the reads drops from ~0.4 s to ~0.15 s. Exact, not a heuristic:
    // the patterns are unanchored, so a pattern that matches a line matches
    // the text holding it; the per-line checks below still decide.
    if (!REMOVED_BEHAVIOURS.some(({ pattern }) => pattern.test(text))) {
      continue;
    }
    text.split('\n').forEach((line, index) => {
      for (const { pattern, context, markers, label } of REMOVED_BEHAVIOURS) {
        if (!pattern.test(line)) {
          continue;
        }
        // An entry may carry its own markers when a shared one negates a
        // verb that is not its own (see the AR-view easing entry).
        if ((markers ?? MARKERS).test(line)) {
          continue;
        }
        // A context requirement is a per-entry narrowing: the pattern says
        // "this shape of words", the context says "and it is about this".
        if (context && !context.test(line)) {
          continue;
        }
        found.get(label)?.push(`${file}:${index + 1}`);
      }
    });
  }
  offendersByLabel = found;
  return found;
}

describe('removed behaviour is not described as current', () => {
  // The one scan in setup, not inside the first test that asks for it: under
  // load (2026-10-11, five red gates, every one a 5 s timeout, never an
  // assertion) the whole scan was charged to whichever test ran first. A hook
  // has its own limit, and the default per-test timeout below still holds
  // (see the note on the last case).
  //
  // That limit, vitest's default 10 s, is now given a measured one. The scan
  // reads every tracked .md and .ts file: ~1-3 s alone, 1.2-2.2 s beside
  // another package's unit tests, 1.6 s and 4.6 s in two repo-config runs,
  // and past 10 s in a loaded gate run (2026-10-25, the hook timed out,
  // never an assertion). The time out is for a hang, not for a slow machine.
  beforeAll(() => {
    scanTree();
  }, 30_000);
  // Why this test matters: it proves the patterns are not vacuous. A guard that
  // matches nothing passes forever and protects nothing — the exact failure
  // mode the sibling guard was rewritten for.
  it.each(REMOVED_BEHAVIOURS)(
    'matches the sentences that actually shipped: $label',
    ({ pattern, context, markers, witnesses }) => {
      for (const witness of witnesses) {
        expect(witness).toMatch(pattern);
        if (context) {
          expect(witness).toMatch(context);
        }
        // A witness a marker exempts is a sentence the scan would let through.
        expect(witness).not.toMatch(markers ?? MARKERS);
      }
    }
  );

  it('lists a non-trivial number of files (the scan below is not vacuous)', () => {
    // Why this test matters: an empty listing (a wrong cwd, a broken git, a
    // pathspec that stopped matching) makes the scan below pass having read
    // nothing. `git ls-files` run from a subdirectory lists paths relative
    // to it, and a filter anchored at the package level then matches none.
    expect(trackedDocs().length).toBeGreaterThan(1000);
  });

  it('accepts a corrected sentence that names the removal', () => {
    // The replacement text must pass, or the guard blocks its own fix.
    const corrected =
      'A per-anchor large-jump bypass existed until 2026-06-06 and was removed: ' +
      'a large alignment jump does not force an on-screen correction.';
    const matched = REMOVED_BEHAVIOURS.some(({ pattern }) =>
      pattern.test(corrected)
    );
    expect(matched).toBe(true);
    expect(corrected).toMatch(MARKERS);
  });

  // NO RAISED TIMEOUT HERE, AND THAT IS A DELIBERATE REVERSAL. On 2026-08-22
  // this case timed out at 8.8 s against vitest's 5 s default and was about to
  // be given 30 s, on the reasoning that the scan grows with the repository.
  //
  // THAT DIAGNOSIS WAS WRONG. Measured again on a quiet machine the same day:
  // **1.9 s**. The 8.8 s reading was taken while a second full gate was running
  // in the same tree - a 4.7x inflation, and a condition `gate-lock.mjs` exists
  // to prevent in the first place.
  //
  // So the default stays. Raising a limit to accommodate a state that should
  // not occur would have hidden the real signal: if this ever times out again,
  // the first thing to check is whether another gate is running, not whether
  // the tree got bigger.
  it.each(REMOVED_BEHAVIOURS)(
    'is not stated as current anywhere in the tree: $label',
    ({ label }) => {
      const offenders = scanTree().get(label) ?? [];
      expect(
        offenders,
        `${label}\nStated as current at:\n  ${offenders.join('\n  ')}`
      ).toEqual([]);
    }
  );
});
