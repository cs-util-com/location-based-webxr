/**
 * Keeps an answer, and forgets the oldest one when there are too many.
 *
 * @see remember.ts.md
 */
export function remember<K, V>(
  held: Map<K, V>,
  key: K,
  value: V,
  most: number,
): void {
  held.delete(key);
  const [oldest] = held.keys();
  if (oldest !== undefined && held.size >= most) held.delete(oldest);
  held.set(key, value);
}
