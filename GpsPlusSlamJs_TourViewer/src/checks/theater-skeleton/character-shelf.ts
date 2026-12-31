/**
 * What a person does with the characters of this device from the skeleton page:
 * see them, give them a name, and delete one with a way back.
 *
 * Sidecar: `character-shelf.ts.md`.
 */

import type { CharacterLibrary } from "../../characters/character-library";
import type { CharacterRecord } from "../../characters/character-record";
import { endOffer, offerUndo } from "../../characters/busy-and-undo";
import { charactersActions } from "./characters-slice";

type Action = ReturnType<
  (typeof charactersActions)[keyof typeof charactersActions]
>;

export interface CharacterShelf {
  /** Reads the list anew. Never rejects. */
  refresh(): Promise<void>;
  /** Rejects, with words to show, for no name, or when it is gone. */
  rename(id: string, name: string): Promise<CharacterRecord>;
  /** Takes it out of sight, and off the device once Undo is gone. `back`: Undo
   *  was pressed. */
  remove(entry: CharacterRecord, back: () => void): void;
  /** Resolves when all that were deleted until now are off the device, or are
   *  to stay. Never rejects. */
  room(): Promise<void>;
  /** The same, and no Undo is waited for: whatever was deleted goes now. */
  settled(): Promise<void>;
}

export function createCharacterShelf({
  library,
  dispatch,
  offers,
  say,
}: {
  readonly library: () => Promise<
    Pick<CharacterLibrary, "list" | "rename" | "remove">
  >;
  readonly dispatch: (action: Action) => void;
  /** Where Undo is offered. */
  readonly offers: HTMLElement;
  readonly say: (words: string, isError?: boolean) => void;
}): CharacterShelf {
  const reasonOf = (e: unknown): string =>
    e instanceof Error ? e.message : String(e);

  /** Each time the list is read it is one more. */
  let count = 0;
  async function refresh(): Promise<void> {
    const own = ++count;
    try {
      const { entries } = await (await library()).list();
      if (own === count) dispatch(charactersActions.listed(entries));
    } catch (e) {
      if (own === count) dispatch(charactersActions.notListed(reasonOf(e)));
    }
  }

  async function takeAway({ libraryId, name }: CharacterRecord): Promise<void> {
    try {
      await (await library()).remove(libraryId);
      dispatch(charactersActions.removed(libraryId));
    } catch (e) {
      dispatch(charactersActions.stays(libraryId));
      say(`${name} could not be deleted: ${reasonOf(e)}`, true);
    }
    // One that was read meanwhile may still have it.
    await refresh();
  }

  /** For each one that is deleted, until it is gone or stays. */
  const going = new Set<Promise<void>>();

  const room = async (): Promise<void> => {
    await Promise.all(going);
  };

  return {
    refresh,
    async rename(id, name) {
      const rec = await (await library()).rename(id, name);
      dispatch(charactersActions.renamed(rec));
      await refresh();
      return rec;
    },
    remove(entry, back) {
      const { libraryId, name } = entry;
      dispatch(charactersActions.removalAsked(libraryId));
      let settle!: () => void;
      const own = new Promise<void>((done) => (settle = done));
      going.add(own);
      const over = (): void => {
        going.delete(own);
        settle();
      };
      offerUndo(
        offers,
        `${name} deleted from this device`,
        () => {
          dispatch(charactersActions.stays(libraryId));
          back();
          over();
        },
        () => void takeAway(entry).then(over),
      );
    },
    room,
    settled() {
      endOffer(offers);
      return room();
    },
  };
}
