/**
 * Cuts the picture on the canvas again while a person moves the sliders, and
 * holds the last cut that worked. Nothing is saved here.
 *
 * Sidecar: `new-cut.ts.md`.
 */

import { isAbort, type CutClient } from "../../characters/cut-client";
import { cutDone, cutRefused } from "../../characters/cut-controls";
import {
  CUT_CHOICE_DEFAULTS,
  cutSettingsFor,
  type CutChoice,
} from "../../characters/cut-settings";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import { mendingActions, type MendingAction } from "./mending-slice";

/** A finger moves a slider in many small steps. */
const WAIT_MS = 220;

export interface GoodCut {
  readonly cut: SheetAnalysis;
  readonly choice: CutChoice;
}

export interface NewCuts {
  readonly id: number;
  /** The last cut that worked. */
  readonly good: () => GoodCut;
  /** Cuts it again after a moment, unless another change comes before. */
  change(choice: CutChoice): void;
  /** Resolves with the last good cut once nothing is on its way any more. */
  settled(): Promise<GoodCut>;
  close(): void;
}

export function createNewCuts(
  id: number,
  { file, cut }: { readonly file: File; readonly cut: SheetAnalysis },
  {
    cutter,
    dispatch,
  }: {
    readonly cutter: CutClient;
    readonly dispatch: (action: MendingAction) => void;
  },
): NewCuts {
  let good: GoodCut = { cut, choice: CUT_CHOICE_DEFAULTS };
  let waiting: {
    readonly timer: ReturnType<typeof setTimeout>;
    readonly choice: CutChoice;
  } | null = null;
  let running: Promise<void> = Promise.resolve();
  let isSent = false;

  async function cutAgain(choice: CutChoice): Promise<void> {
    try {
      // The worker keeps the picture that it was sent once.
      const picture = isSent ? null : file;
      isSent = true;
      const next = await cutter.cut(picture, cutSettingsFor(choice));
      good = { cut: next, choice };
      const line = cutDone(choice, next.specks);
      dispatch(
        mendingActions.cutMade({ id, cut: choice, check: next.check, line }),
      );
    } catch (e) {
      // A newer one took its place.
      if (isAbort(e)) return;
      dispatch(mendingActions.cutRefused({ id, line: cutRefused(e) }));
    }
  }
  function begin(): void {
    if (waiting === null) return;
    const { timer, choice } = waiting;
    clearTimeout(timer);
    waiting = null;
    running = cutAgain(choice);
  }

  return {
    id,
    good: () => good,
    change(choice) {
      if (waiting !== null) clearTimeout(waiting.timer);
      waiting = { timer: setTimeout(begin, WAIT_MS), choice };
    },
    async settled() {
      begin();
      await running;
      return good;
    },
    close() {
      if (waiting !== null) clearTimeout(waiting.timer);
      waiting = null;
      cutter.close();
    },
  };
}
