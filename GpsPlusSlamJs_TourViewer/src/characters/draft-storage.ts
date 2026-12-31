/**
 * Where this browser keeps the description of the next character.
 *
 * @see draft-storage.ts.md
 */

import { isJsonObject } from "gps-plus-slam-app-framework/utils/json-guards";
import { pageStorage } from "../page-storage.js";

/** What a browser may have from before holds more than the description. */
const DRAFT_KEY = "characters:maker-draft";
/** The longest one, as in the box for it. */
const DESC_MAX = 2000;

type DraftStorage = Pick<Storage, "getItem" | "setItem">;

/** Empty for none, a broken text, and the words of a character that was
 *  finished with them on an older page. */
export function storedDescription(
  storage: DraftStorage | null = pageStorage(),
): string {
  try {
    const draft: unknown = JSON.parse(storage?.getItem(DRAFT_KEY) ?? "null");
    if (!isJsonObject(draft) || draft["savedId"]) return "";
    const { desc } = draft;
    return typeof desc === "string" ? desc.slice(0, DESC_MAX) : "";
  } catch {
    return "";
  }
}

/** Whether it is there now. Where the browser keeps nothing, the page works
 *  without memory. */
export function keepDescription(
  text: string,
  storage: DraftStorage | null = pageStorage(),
): boolean {
  if (storage === null) return false;
  const desc = text.slice(0, DESC_MAX);
  if (desc === storedDescription(storage)) return true;
  try {
    storage.setItem(DRAFT_KEY, JSON.stringify({ desc }));
    return true;
  } catch {
    // Private mode, or no room.
    return false;
  }
}
