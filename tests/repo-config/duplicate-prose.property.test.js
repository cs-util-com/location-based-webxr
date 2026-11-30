// Properties of the duplicate-prose detector.
//
// Why these properties matter: the example tests pin known shapes; these pin
// the contract for any text. A copied run of words must be found however it
// is restyled and wherever it lands, a run one word shorter than the limit
// must never be reported, and a code span weighs one token whatever it
// holds, so the guard neither misses copies nor blocks files that share
// only a quoted command.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { findDuplicateProse, tokenizeMarkdown } from './duplicate-prose.js';

// Words drawn from two disjoint alphabets: filler text cannot extend or
// create a shared run, so every reported run is the injected one.
const word = (letters) =>
  fc.string({ unit: fc.constantFrom(...letters), minLength: 2, maxLength: 7 });
const sentence = (letters, min, max) => fc.array(word(letters), { minLength: min, maxLength: max });
const SHARED = 'abcdefg'.split('');
const FILLER_A = 'hijklm'.split('');
const FILLER_B = 'nopqrs'.split('');

/**
 * Restyles a list of words as Markdown: random emphasis, a link around one
 * stretch, random capitals and random line breaks between words.
 */
const restyled = (ws) =>
  fc
    .tuple(
      fc.array(fc.constantFrom('', '**', '_', '~~'), { minLength: ws.length, maxLength: ws.length }),
      fc.array(fc.boolean(), { minLength: ws.length, maxLength: ws.length }),
      fc.array(fc.constantFrom(' ', '\n', '  \n'), { minLength: ws.length, maxLength: ws.length }),
      fc.nat(ws.length - 1),
      fc.nat(ws.length - 1),
    )
    .map(([marks, caps, gaps, s, e]) => {
      const [from, to] = s <= e ? [s, e] : [e, s];
      return ws
        .map((w, i) => {
          let out = `${marks[i]}${caps[i] ? w.toUpperCase() : w}${marks[i]}`;
          if (i === from) out = `[${out}`;
          if (i === to) out = `${out}](https://example.com/x)`;
          return out + (i < ws.length - 1 ? gaps[i] : '');
        })
        .join('');
    });

describe('findDuplicateProse properties', () => {
  it('finds a run of n >= minTokens words copied into another file, however restyled', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 3, max: 15 }).chain((minTokens) =>
          sentence(SHARED, minTokens, minTokens + 10).chain((shared) =>
            fc.record({
              minTokens: fc.constant(minTokens),
              shared: fc.constant(shared),
              copy: restyled(shared),
              before: sentence(FILLER_A, 0, 20),
              after: sentence(FILLER_B, 0, 20),
            }),
          ),
        ),
        ({ minTokens, shared, copy, before, after }) => {
          const { runs } = findDuplicateProse(
            [
              { path: 'a.md', text: shared.join(' ') },
              { path: 'b.md', text: `${before.join(' ')}\n\n${copy}\n\n${after.join(' ')}` },
            ],
            { minTokens },
          );
          expect(runs.some((r) => r.a.path === 'a.md' && r.b.path === 'b.md' && r.length === shared.length)).toBe(
            true,
          );
        },
      ),
      { numRuns: 300 },
    );
  });

  it('never reports a run between two files that share fewer than minTokens consecutive words', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 15 }).chain((minTokens) =>
          fc.record({
            minTokens: fc.constant(minTokens),
            shared: sentence(SHARED, 1, minTokens - 1),
            a: sentence(FILLER_A, 0, 20),
            b: sentence(FILLER_B, 0, 20),
          }),
        ),
        ({ minTokens, shared, a, b }) => {
          // Distinct shared words, so the shared stretch cannot repeat
          // inside one file either.
          fc.pre(new Set(shared).size === shared.length);
          const { runs } = findDuplicateProse(
            [
              { path: 'a.md', text: [...a, ...shared].join(' ') },
              { path: 'b.md', text: [...shared, ...b].join(' ') },
            ],
            { minTokens },
          );
          // Only runs between the two files: a filler word repeated inside
          // one file is a run of that file with itself, which this property
          // does not constrain.
          expect(runs.filter((r) => r.a.path !== r.b.path)).toEqual([]);
        },
      ),
      // The shape that showed a self-run, kept so the cross-file scope stays covered.
      { numRuns: 300, examples: [[{ minTokens: 2, shared: ['ab'], a: ['hh', 'hh', 'hh', 'hh'], b: [] }]] },
    );
  });

  it('turns any code span into exactly one token', () => {
    fc.assert(
      fc.property(
        fc.string({ minLength: 1, maxLength: 40 }).filter((s) => !/[`\r\n]/.test(s) && s.trim() !== ''),
        sentence(FILLER_A, 0, 5),
        sentence(FILLER_B, 0, 5),
        (code, before, after) => {
          const { tokens } = tokenizeMarkdown(`${before.join(' ')} \`${code}\` ${after.join(' ')}`);
          expect(tokens.map((tok) => tok.t)).toEqual([
            ...before,
            `\`${code.trim().replace(/\s+/g, ' ')}\``,
            ...after,
          ]);
        },
      ),
      { numRuns: 500 },
    );
  });
});
