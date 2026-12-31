/**
 * What becomes of a mended drawing: leaves it out of the character or takes it
 * in, and saves another cut of the picture once a person is done with it.
 *
 * Sidecar: `mending-desk.ts.md`.
 */

import type { CharacterRecord } from "../../characters/character-record";
import type { CutClient } from "../../characters/cut-client";
import { keptSkeleton, savedFigure } from "../../theater/kept-skeleton";
import type { SkeletonStorage } from "../../theater/kept-skeleton";
import type { Skeleton } from "../../theater/skeleton";
import type { FigureAsking } from "./figure-asking";
import type { DrawnFigureSheet } from "./figure-drawings";
import type { FoundFigure } from "./figure-source";
import {
  isOther,
  mendingActions,
  type CutState,
  type MendingAction,
  type MendingState,
} from "./mending-slice";
import { createNewCuts, type GoodCut, type NewCuts } from "./new-cut";
import { SHEET_TALK, type PictureFigures } from "./picture-figures";
import { pageActions, type SkeletonPageState } from "./skeleton-slice";

type PageAction = ReturnType<(typeof pageActions)[keyof typeof pageActions]>;

export interface MendingDesk {
  /** Another figure is on the canvas now. */
  opened(found: FoundFigure): void;
  /** The last good cut of the picture on the canvas; `null` without one. */
  readonly good: () => GoodCut | null;
  readonly cuts: () => NewCuts | null;
  /** Saves the cut when it is another one than that of the character. `room`:
   *  what the save waits for, which must not reject. */
  finish(room?: Promise<void>): void;
  /** Whether a new cut of that character is on its way. */
  isSaving(libraryId: string): boolean;
  /** Leaves a drawing out or takes it in. Says what went wrong. */
  mark(index: number, isOut: boolean): Promise<void>;
}

export function createMendingDesk({
  state,
  mending,
  dispatch,
  asking,
  pictures,
  storage,
  ownSkeleton,
  spawnCutter,
  redraw,
  onRecord,
  taken,
  nameOf,
  say,
}: {
  readonly state: () => SkeletonPageState;
  readonly mending: () => MendingState;
  readonly dispatch: (action: MendingAction | PageAction) => void;
  readonly asking: Pick<FigureAsking<FoundFigure>, "ask">;
  readonly pictures: Pick<PictureFigures, "leaveOut" | "recut">;
  readonly storage: SkeletonStorage | null;
  /** That of the figure on the canvas, `null` for the guess. */
  readonly ownSkeleton: () => Skeleton | null;
  readonly spawnCutter: () => CutClient;
  /** The figure on the canvas has other pictures. */
  readonly redraw: (figure: DrawnFigureSheet) => void;
  /** A character is another one on this device. `isNew`: under a new id. */
  readonly onRecord: (
    rec: Pick<CharacterRecord, "libraryId">,
    isNew: boolean,
  ) => void;
  /** A new cut was saved while another figure was asked for. The one that it
   *  replaced may be on the canvas all the same. */
  readonly taken: (found: FoundFigure) => void;
  /** What a character is called now. */
  readonly nameOf: (
    figure: Pick<CharacterRecord, "libraryId" | "name">,
  ) => string;
  readonly say: (words: string, isError?: boolean) => void;
}): MendingDesk {
  let count = 0;
  let cuts: NewCuts | null = null;
  /** Until the new cut that is being saved is there, or failed. */
  let saving: Promise<void> | null = null;

  /** The skeleton of a character that may have left the canvas. */
  const lastOf = (libraryId: string): Skeleton | null =>
    state().figure?.libraryId === libraryId
      ? ownSkeleton()
      : keptSkeleton(savedFigure(libraryId), storage);

  /** A cut that could not be saved is not wanted any more. */
  const nothingToSave = (): void => void dispatch(pageActions.cutTaken());

  function finish(room?: Promise<void>): void {
    const { figure } = state();
    const { picture } = mending();
    const libraryId = figure?.libraryId;
    // While one is being saved no other can be made: the page opens no sheet.
    if (saving !== null || cuts === null || picture === null) return;
    if (libraryId === undefined) return;
    if (!isOther(picture, picture.saved)) {
      nothingToSave();
      return;
    }
    const own = cuts;
    const { talk, saved } = picture;
    const name = nameOf({ libraryId, name: figure!.name });
    dispatch(mendingActions.cutSaving({ libraryId, name }));
    const over = asking.ask({
      async load(tell) {
        tell("Cutting again…");
        const { cut, choice } = await own.settled();
        dispatch(mendingActions.cutLeft(own.id));
        const now: CutState = { cut: choice, talk };
        // The new settings did not cut it, or are the old ones again.
        if (!isOther(now, saved)) {
          nothingToSave();
          return null;
        }
        tell("Saving the new cut…");
        await room;
        const skeleton = lastOf(libraryId);
        const found = await pictures.recut({
          ...{ libraryId, skeleton, cut, talk, before: saved.first },
        });
        dispatch(
          mendingActions.cutSaved({
            ...{ id: own.id, saved: { ...now, first: cut.first } },
          }),
        );
        onRecord({ libraryId: found.libraryId! }, true);
        return found;
      },
      failed(reason) {
        dispatch(pageActions.figureFailed(""));
        dispatch(pageActions.cutNotSaved(reason));
      },
      late: {
        found(one) {
          taken(one);
          say(one.news!);
        },
        failed(reason) {
          // Nothing may come of the other figure, and then it can be tried
          // again.
          if (state().figure?.libraryId === libraryId) {
            dispatch(pageActions.cutNotSaved(reason));
          }
          say(`The new cut of ${name} was not saved: ${reason}`, true);
        },
      },
    });
    saving = over.finally(() => {
      saving = null;
      dispatch(mendingActions.cutSaving(null));
    });
  }

  return {
    opened({ source }) {
      const old = cuts;
      // It may still be cutting for a save.
      if (old) void Promise.resolve(saving).then(() => old.close());
      cuts = null;
      if (source === undefined) {
        dispatch(mendingActions.pictureClosed());
        return;
      }
      const id = ++count;
      cuts = createNewCuts(id, source, { cutter: spawnCutter(), dispatch });
      const { check, first } = source.cut;
      dispatch(
        mendingActions.pictureOpened({ id, talk: SHEET_TALK, check, first }),
      );
    },
    good: () => cuts?.good() ?? null,
    cuts: () => cuts,
    finish,
    isSaving: (libraryId) => mending().saving?.libraryId === libraryId,
    async mark(index, isOut) {
      const libraryId = state().figure?.libraryId;
      if (libraryId === undefined) return;
      const skeleton = ownSkeleton();
      dispatch(mendingActions.marking(true));
      try {
        const { rec, figure } = await pictures.leaveOut({
          ...{ libraryId, skeleton, index, isOut },
        });
        // Another one may be on the canvas by now.
        if (state().figure?.libraryId === libraryId) {
          dispatch(pageActions.drawingMarked({ index, isOut }));
          if (figure !== null) redraw(figure);
        }
        onRecord(rec, false);
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        say(`Nothing was changed: ${why}`, true);
      } finally {
        dispatch(mendingActions.marking(false));
      }
    },
  };
}
