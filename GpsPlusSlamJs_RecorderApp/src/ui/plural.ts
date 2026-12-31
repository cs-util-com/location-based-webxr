/**
 * A count with its noun, as the start screen and its pages write it.
 *
 * @see plural.ts.md
 */

/** "1 recording", "2 recordings"; for nouns that take an "s". */
export function plural(count: number, one: string): string {
  return `${count} ${one}${count === 1 ? '' : 's'}`;
}
