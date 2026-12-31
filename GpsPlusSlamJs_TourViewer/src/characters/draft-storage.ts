/**
 * Where the unfinished character is kept in this browser, and its description
 * alone, for a page that knows no more of it.
 *
 * @see draft-storage.ts.md
 */

import { pageStorage } from "../page-storage.js";
import {
  DESC_MAX,
  draftOf,
  freshDraft,
  type MakerDraft,
} from "./maker-draft.js";

const DRAFT_KEY = "characters:maker-draft";

type DraftStorage = Pick<Storage, "getItem" | "setItem">;

/** What is there, unchecked; `null` for nothing, a broken text or a browser
 *  that keeps nothing. */
export function storedDraft(
  storage: DraftStorage | null = pageStorage(),
): unknown {
  try {
    const text = storage?.getItem(DRAFT_KEY);
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

/** Whether it was written. Where the browser keeps nothing, the page works
 *  without memory. */
export function keepDraft(
  draft: MakerDraft,
  storage: DraftStorage | null = pageStorage(),
): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify(draft));
    return true;
  } catch {
    // Private mode, or no room.
    return false;
  }
}

/** The draft in it; a fresh one where that was saved as a character. */
function openDraft(storage: DraftStorage | null): MakerDraft {
  const draft = draftOf(storedDraft(storage));
  return draft.savedId ? freshDraft() : draft;
}

/** The description of the character that is not saved yet. */
export const storedDescription = (
  storage: DraftStorage | null = pageStorage(),
): string => openDraft(storage).desc;

/** Writes only the description: all else of the draft stays as it was. Whether
 *  it is there now. */
export function keepDescription(
  text: string,
  storage: DraftStorage | null = pageStorage(),
): boolean {
  const draft = openDraft(storage);
  const desc = text.slice(0, DESC_MAX);
  if (desc === draft.desc) return storage !== null;
  // The prompt that was copied had other words.
  return keepDraft({ ...draft, desc, copiedAt: 0 }, storage);
}
