/**
 * The survey points' switch: `?surveyPoints=1` (or `=true`) in the page URL,
 * read by the same rule as the framework's `?debug=` flag. Nothing is
 * stored, so a link decides per visit.
 *
 * @see survey-points-flag.ts.md
 */
export function surveyPointsEnabledFromSearch(search: string): boolean {
  const value = new URLSearchParams(search)
    .get('surveyPoints')
    ?.trim()
    .toLowerCase();
  return value === '1' || value === 'true';
}
