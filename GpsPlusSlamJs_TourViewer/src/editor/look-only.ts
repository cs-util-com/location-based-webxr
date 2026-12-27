/**
 * The mark of the desktop page's controls that change no tour. It stands
 * apart from the lock that reads it (`edit-lock.ts`), so a panel that AR
 * draws too can set it without loading the lock.
 *
 * @see look-only.ts.md
 */

/** On an element of the page whose fields and drops change no tour: the
 *  start card, the search, the player's position. Everything else asks. */
export const LOOK_ONLY_ATTR = "data-look-only";
