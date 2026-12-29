/**
 * The pages that keep a draft with a save that hands its file over by itself,
 * one row per way a page saves: the desktop by download, the desktop over the
 * opened file, the phone's Finish. Test-only.
 */
import { expect } from "vitest";

import { tourDocumentActions } from "../tour-document.js";
import {
  type DraftPage,
  flush,
  openDesktop,
  openPhone,
  type SavedFile,
} from "./draft-pages.js";
import type { MemoryDraftStores } from "./memory-draft-stores.js";

/** A page whose save hands its file over by itself. */
export interface SavingPage {
  readonly page: DraftPage;
  /** A save of the tour as it stands, its file handed over (`handed`: from
   *  here on the creator has it) and all that follows done. */
  save(handed?: () => void): Promise<SavedFile>;
}

export interface SavingKind {
  readonly open: (
    browser: MemoryDraftStores,
    saved: SavedFile,
  ) => Promise<SavingPage>;
  /** The saved file replaces the opened one on disk. */
  readonly inPlace: boolean;
  /** The page saves only when something is unsaved. */
  readonly needsWork: boolean;
  /** A file brought in that no item uses comes back too. */
  readonly keepsLoose: boolean;
}

const desktop = (inPlace: boolean): SavingKind => ({
  inPlace,
  needsWork: false,
  keepsLoose: false,
  open: async (browser, saved) => {
    const page = await openDesktop(browser, { saved });
    return {
      page,
      save: async (handed = () => undefined) => {
        const file = await page.save({ inPlace });
        await flush(browser);
        handed();
        await (inPlace ? page.writtenOver(file) : page.downloaded(file));
        // As the page notes it (`edit-main.ts`).
        await page.act(
          tourDocumentActions.saveDelivered({ inPlace, name: "saved.zip" }),
        );
        // Without this a download that calls itself a save in place would pass
        // for one, and the opened file would count as still on the disk.
        expect(page.state().save.inPlaceAssets !== null).toBe(inPlace);
        return file;
      },
    };
  },
});

export const SAVING_KINDS: readonly (readonly [string, SavingKind])[] = [
  ["the desktop editor, saving by download", desktop(false)],
  ["the desktop editor, saving over the file", desktop(true)],
  [
    "the phone page",
    {
      inPlace: false,
      needsWork: true,
      keepsLoose: true,
      open: async (browser, saved) => {
        const page = await openPhone(browser, { saved });
        return { page, save: (handed) => page.finish(handed) };
      },
    },
  ],
];
