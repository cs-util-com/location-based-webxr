/**
 * How often and how fast the page asks again, by itself, for map data that
 * did not come: one rule for the neighbour cells of the city and for the
 * ground's heights.
 *
 * @see retry-pauses.ts.md
 */

/**
 * The pause before each further try, ms; their count is the number of tries.
 * They grow and end because the servers are free to use and an outage that
 * outlasts them is not over soon.
 */
export const RETRY_PAUSES_MS: readonly number[] = [30_000, 60_000, 120_000];
