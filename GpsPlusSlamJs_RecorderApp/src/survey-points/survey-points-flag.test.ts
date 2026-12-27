/**
 * Why these tests matter: the flag decides whether the app tells a state's
 * server where the user is. Everything but a clear yes must be a no.
 */
import { describe, expect, it } from 'vitest';
import { surveyPointsEnabledFromSearch } from './survey-points-flag';

describe('surveyPointsEnabledFromSearch', () => {
  // Why: testers type the address by hand on a phone.
  it.each([
    '?surveyPoints=1',
    '?surveyPoints=true',
    '?surveyPoints=TRUE',
    '?surveyPoints=%201%20',
    '?debug=1&surveyPoints=1',
  ])('is on for %s', (search) => {
    expect(surveyPointsEnabledFromSearch(search)).toBe(true);
  });

  it.each([
    '',
    '?debug=1',
    '?surveyPoints',
    '?surveyPoints=',
    '?surveyPoints=0',
    '?surveyPoints=false',
    '?surveyPoints=11',
    '?surveypoints=1',
  ])('is off for "%s"', (search) => {
    expect(surveyPointsEnabledFromSearch(search)).toBe(false);
  });
});
