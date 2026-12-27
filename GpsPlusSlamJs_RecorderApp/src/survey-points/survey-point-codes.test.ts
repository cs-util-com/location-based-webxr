/**
 * Why these tests matter: a symbol where no mark was ever set counts as
 * "not found" outdoors and spoils the count the feature exists for.
 */
import { describe, expect, it } from 'vitest';
import { accuracyText, classifyMark, markKindText } from './survey-point-codes';

describe('classifyMark', () => {
  // Why: both ends of the official range of physical marks belong to it.
  it.each([1000, 1110, 1655, 5999])('%i is a physical mark', (code) => {
    expect(classifyMark(code)).toBe('mark');
  });

  // Why: a point without a mark must never be drawn, and the log tells the
  // two reasons for leaving one out apart.
  it('9500 and a missing code mean there is no mark', () => {
    expect(classifyMark(9500)).toBe('none');
    expect(classifyMark(undefined)).toBe('none');
  });

  it.each([0, 999, 6000, 9998, 9999])('%i is unknown', (code) => {
    expect(classifyMark(code)).toBe('unknown');
  });
});

describe('the texts about a point', () => {
  // Why: the user searches for this object; each range has its own word, and
  // its neighbours fall back to the general one.
  it.each([
    [1000, 'Boundary mark'],
    [1099, 'Boundary mark'],
    [1100, 'Boundary stone'],
    [1199, 'Boundary stone'],
    [1200, 'Pipe'],
    [1299, 'Pipe'],
    [1300, 'Bolt or nail'],
    [1399, 'Bolt or nail'],
    [1400, 'Boundary mark'],
  ])('names code %i "%s"', (code, text) => {
    expect(markKindText(code)).toBe(text);
  });

  // Why: the number is the class's official bound; a wrong row would claim
  // an accuracy the register does not state.
  it.each([
    [2000, '2 cm'],
    [2050, '2.5 cm'],
    [2100, '3 cm'],
    [2200, '6 cm'],
    [2300, '10 cm'],
    [2400, '20 cm'],
    [3000, '30 cm'],
    [3100, '60 cm'],
    [3200, '1 m'],
    [3300, '5 m'],
  ])('class %i reads "surveyed to %s"', (code, bound) => {
    expect(accuracyText(code)).toBe(`surveyed to ${bound}`);
  });

  // Why: without a known class the line is left out, never guessed.
  it('has no text for a missing or unlisted class', () => {
    expect(accuracyText(undefined)).toBeNull();
    expect(accuracyText(2150)).toBeNull();
  });
});
