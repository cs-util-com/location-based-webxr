/**
 * Inserts patch code after a three.js anchor, or fails naming it.
 *
 * deliberate copy (shared-helper rule): this package does not depend on the
 * app framework, whose `utils/chain-shader-patch.ts` holds the shared one.
 *
 * @see shader-anchor.ts.md
 */

/**
 * `source` with `code` inserted directly after the first `anchor`. Throws an
 * Error `<where> has no "<anchor>" to patch after` when the anchor is missing,
 * so a renamed three.js chunk fails at compile instead of drawing unpatched.
 */
export function insertAfterAnchor(
  source: string,
  anchor: string,
  code: string,
  where: string,
): string {
  if (!source.includes(anchor)) {
    throw new Error(`${where} has no "${anchor}" to patch after`);
  }
  // A function replacer: a string one would expand `$&`, `$1` or `$$` in
  // the code.
  return source.replace(anchor, () => `${anchor}${code}`);
}
