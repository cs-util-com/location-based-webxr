/**
 * A short key for a long text.
 *
 * @see text-key.ts.md
 */

/** The text's length and a 32-bit FNV-1a hash of it: tells texts apart
 *  without holding them. Not for security. */
export function textKey(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  }
  return `${String(text.length)}:${(h >>> 0).toString(16)}`;
}
