// @vitest-environment jsdom
/**
 * Why this property matters: the parser gets whatever a server or a proxy
 * sends. An unexpected exception type would slip past the handling of a
 * broken answer.
 */
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { oid, positionsXml } from '../test-utils/alkis-wfs-fixtures';
import { SurveyPointAnswerError } from './survey-point-source';
import { parseBoundaryPoints, parsePositions } from './alkis-wfs-parse';

const VALID = positionsXml([
  { id: oid('P', 1), partOf: oid('G', 1), east: 400110, north: 5000220 },
]);

/** Any string, and a valid answer with one stretch replaced by any string. */
const anyAnswer = fc.oneof(
  fc.string({ unit: 'binary' }),
  fc
    .tuple(fc.nat(VALID.length), fc.nat(60), fc.string())
    .map(([at, cut, put]) => VALID.slice(0, at) + put + VALID.slice(at + cut))
);

/** What a parser made of the input; anything else it throws passes on. */
function outcome(parse: () => { features: readonly unknown[] }): string {
  try {
    return Array.isArray(parse().features) ? 'features' : 'no list';
  } catch (err) {
    if (err instanceof SurveyPointAnswerError) return 'broken';
    throw err;
  }
}

describe('the parser on any input', () => {
  it('returns or throws its own error type', () => {
    fc.assert(
      fc.property(anyAnswer, (xml) => {
        expect(outcome(() => parsePositions(xml, 32))).not.toBe('no list');
        expect(outcome(() => parseBoundaryPoints(xml))).not.toBe('no list');
      }),
      { numRuns: 60 }
    );
  });
});
