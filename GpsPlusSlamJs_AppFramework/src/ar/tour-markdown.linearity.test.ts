/**
 * Why this test matters: a long text is read on a phone while an AR
 * session runs, and the body comes from a file anyone can edit, so the
 * parser must stay linear in the body's length whatever it holds. Each
 * pattern below is a shape that makes a naive Markdown parser rescan what
 * it has already read (unclosed emphasis, brackets, link openings, nested
 * markers, a link closing over a long delimiter stack).
 *
 * The measure is the parser's walk steps
 * (`__tourMarkdownWalkStepsForTests`), not time: timed ratios on a loaded
 * machine spread from 0.2 to 6 for the same linear shape, which no bound
 * can tell from a mild quadratic. The steps are exact, so the bound can be
 * tight: per character they must stay the same from 8 k to 128 k
 * characters, where a quadratic walk reads about 16.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { __tourMarkdownWalkStepsForTests as walkStepsOf } from './tour-markdown';
import { TOUR_MARKDOWN_CHUNK_ALPHABET as CHUNK_ALPHABET } from '../test-utils/tour-markdown-chunks';

const SMALL = 8_000;
const LARGE = 128_000;
/** Steps per character at LARGE over those at SMALL; quadratic reads ~16. */
const MAX_SLOPE_RATIO = 1.5;

const PATTERNS: Record<string, string> = {
  prose:
    'Lorem ipsum dolor sit amet, *consectetur* adipiscing [elit](https://x.org). ',
  'links after open emphasis': '[a](https://x.org) *b ',
  'unclosed emphasis': '*a ',
  'unclosed strong': '**a ',
  // Closers that no opener of their kind precedes: without the openers'
  // bottom, each would walk back over every opener of the other kind.
  'closers of the other kind': '*a b_ ',
  'closers of the other kind, reversed': '_a b* ',
  'intraword underscores': '_a_b',
  // A `__` closer whose openers' bottom a later `_` pair removes from the
  // stack: a bound kept as that delimiter, rather than its position, was
  // never met again, and each closer walked every unclosed `*` below it.
  // Found by the megabyte property, at 53 s for 650 k characters.
  'closers past a removed bottom': '[_*1__[',
  'open brackets': '[',
  'open picture brackets': '![',
  'link openings': '[a](',
  'link openings without spaces': '[](',
  'unbalanced parentheses': '[a](b(',
  'close brackets': ']',
  'nested links': '[[[a](https://x.org)',
  backslashes: '\\',
  'quote markers': '> ',
  'list and quote markers': '- - - 1. > ',
  'nested list lines': '- a\n  - b\n    - c\n',
  'hard breaks': 'a  \n',
  // Many leaves: P is built and walked once per paragraph or item.
  'short paragraphs': 'a\n\n',
  'short list items': '- a\n',
  'emoji next to stars': '\u{1F600}*',
  'picture lines': '![a](asset:a)\n',
  // One long line: the block parser scans a line once per block it tries
  // to open there, which stays linear only while those attempts are few.
  'one line of list markers': '- ',
  'one line of digits': '1',
  'one line of hashes': '#',
  'one heading with closing hashes': '# a #',
};

function grow(seed: string, size: number): string {
  return seed.repeat(Math.ceil(size / seed.length)).slice(0, size);
}

/** The inline marks alone: the emphasis and bracket passes, where every
 *  quadratic shape found so far lived. With `(` and `)` a link can close,
 *  so the bracket pass's link-closing walk is searched too. */
const INLINE_ALPHABET = '*_[]()! a';

/** Steps per character at `large` over those at `small` characters. A body
 *  that costs no steps at either size counts as flat. */
function slopeRatio(seed: string, small = SMALL, large = LARGE): number {
  const perCharSmall = walkStepsOf(grow(seed, small)) / small;
  const perCharLarge = walkStepsOf(grow(seed, large)) / large;
  if (perCharSmall > 0) return perCharLarge / perCharSmall;
  return perCharLarge === 0 ? 1 : Number.POSITIVE_INFINITY;
}

function chunkOf(alphabet: string): fc.Arbitrary<string> {
  return fc.string({
    unit: fc.constantFrom(...alphabet.split('')),
    minLength: 1,
    maxLength: 12,
  });
}

describe('tour markdown parse work', () => {
  for (const [name, seed] of Object.entries(PATTERNS)) {
    it(`stays linear on ${name}`, () => {
      const small = walkStepsOf(grow(seed, SMALL)) / SMALL;
      const large = walkStepsOf(grow(seed, LARGE)) / LARGE;
      expect(small).toBeGreaterThan(0);
      expect(large / small).toBeLessThan(MAX_SLOPE_RATIO);
    });
  }

  // Why: the named patterns hold only the shapes someone already thought
  // of. A random chunk of the marks, repeated, finds a quadratic shape
  // nobody listed, as a time-bounded property once did, but by steps, so a
  // loaded machine cannot flake it. The seed is fixed so a red run names
  // the same chunk every time.
  it('stays linear on random chunks of the marks', () => {
    fc.assert(
      fc.property(chunkOf(CHUNK_ALPHABET), (chunk) => {
        expect(slopeRatio(chunk)).toBeLessThan(MAX_SLOPE_RATIO);
      }),
      { numRuns: 50, seed: 7 }
    );
  });

  // Why: over every mark, only about 2 chunks in 1000 reached the
  // quadratic emphasis walk this parser once had, so 50 runs would miss a
  // defect that rare. Over the inline marks alone (`(` and `)` included so
  // links close), 5.7 in 1000 do (285 of 50 000 sampled chunks, seed 7;
  // 700 runs find a 5.7 in 1000 defect with 98.2 % odds, and every seed of
  // 1 to 20 catches it). Measuring at 512 against 8 192 keeps 700 runs
  // fast and catches the same removed-bottom chunks as 2 k against 32 k
  // (129 of 20 000 sampled chunks, seed 7; minimum ratio 2.40 against 5.31).
  //
  // Chunk-boundary alignment: 8 192 - 512 = 7 680 is divisible by lengths
  // 1, 2, 3, 4, 5, 6, 8, 10 and 12 (max linear ratio 1.0123 over 100 000
  // sampled chunks, seed 7), but not by 7, 9 or 11 (same as 2 k against
  // 32 k). Over those 100 000 sampled chunks the maximum ratio is 1.3176
  // (`__a! [*aa`, length 9; none reach 1.40). Even crafted length-9 chunks
  // where a trailing delimiter closes across the whole body only at 8 192
  // (`__a[)[a[a`, 1.4863) stay below MAX_SLOPE_RATIO (1.5): each inline
  // sibling already costs at least 2 steps (parse plus convert), and one
  // end-of-body wrap adds at most 1 step per sibling (< 3/2 with fixed
  // overhead at 512).
  //
  // Sensitivity trade-off: for work c*n + q*n^2 at a 16x size ratio,
  // 512 against 8 192 needs a 3.9x (2 000 / 512) larger q/c to clear 1.5
  // than 2 k against 32 k, so a mild delayed-onset quadratic slowdown can
  // slip past it. Measured on `*a b_ ` (length 6, 2.33 linear steps/char,
  // 1 opener and 1 closer per chunk) with a full-stack rescan on every
  // k-th closer: 512/8 192 fails for every k <= 80 (k = 50: 1.89,
  // k = 75: 1.56) and passes for every k >= 98 (k = 100: 1.46,
  // k = 200: 1.21), whereas 2 k/32 k fails for every k <= 313
  // (k = 100: 2.58, k = 300: 1.51; passes for every k >= 381,
  // k = 400: 1.48). The named patterns and full-alphabet property above
  // still run at 8 k against 128 k, where that rescan fails for every
  // k <= 1 254 (k = 1 000: 1.68).
  it('stays linear on random chunks of the inline marks', () => {
    fc.assert(
      fc.property(chunkOf(INLINE_ALPHABET), (chunk) => {
        expect(slopeRatio(chunk, 512, 8_192)).toBeLessThan(MAX_SLOPE_RATIO);
      }),
      { numRuns: 700, seed: 7 }
    );
  });

  it('counts the same for the same body, whatever was read before', () => {
    const body = grow(PATTERNS.prose ?? '', 2_000);
    expect(walkStepsOf(body)).toBe(walkStepsOf(body));
  });
});
