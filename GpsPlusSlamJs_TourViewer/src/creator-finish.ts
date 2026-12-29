/**
 * The creator's Finish (code book refactor plan M2, split out of
 * `creator-setup.ts` unchanged): the open tour rebuilt in the browser
 * (DEC-N6) with the measured level, the manifest and the photos, a listed
 * tour's series continued, the walk left out unless kept, and what the
 * written zip changes on the page; plus the keep-the-walk switch. The
 * Finish is one save of the tour document, through the open's save handle
 * (`tour-document-save.ts`) the desktop editor saves through too; this
 * file is the phone page around it.
 *
 * @see creator-finish.ts.md
 */

import { createProgressGate, finishRunning } from "./finish-status.js";
import type { TourManifest } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { createLogger } from "gps-plus-slam-app-framework/utils/logger";
import type { CreatorCodes } from "./creator-codes.js";
import type { CreatorDebugSave } from "./creator-debug-save.js";
import type { CreatorDraft } from "./creator-draft.js";
import type { CreatorHandoff } from "./creator-handoff.js";
import type { CreatorMeasuring } from "./creator-measuring.js";
import type { CreatorPreviews } from "./creator-previews.js";
import type { CreatorSettle } from "./creator-settle.js";
import { FINISH_LABELS, finishReadiness } from "./qr-author-mode.js";
import { authoringFinished } from "./tour-authoring-actions.js";
import { manifestNow } from "./tour-document.js";
import {
  createTourSaves,
  dispatchThunk,
  type NewestBytes,
  type TourSaves,
} from "./tour-document-save.js";
import { scanEntryNames } from "./tour-read-set.js";
import type { TourSession } from "./tour-session.js";
import type {
  ArController,
  TourViewerSession,
  TourViewerStore,
} from "./tour-viewer-session.js";
import { selectManifestStatus } from "./viewer-session-slice.js";
import type { Wizard } from "./wizard.js";

const log = createLogger("CreatorFinish");

/** The elements the Finish reads and owns, in step 4. */
export interface CreatorFinishDom {
  finishButton: HTMLButtonElement;
  keepScanRow: HTMLElement;
  keepScanInput: HTMLInputElement;
  finishStatus: HTMLElement;
  downloadButton: HTMLButtonElement;
  finishBlock: HTMLElement;
}

export interface CreatorFinish {
  /** Whether a Finish could run, and why not (the readout's hint). */
  readiness(): ReturnType<typeof finishReadiness>;
  /** A tap would start a Finish now: ready, no measurement in flight and
   *  none running. The ONE rule the button and the click share (M2
   *  review #2): M4 changes readiness, and two copies could disagree. */
  canStart(): boolean;
  /** Start a Finish now if `canStart()`; whether one started (the
   *  creator's Done in AR, polish round M3). */
  start(): boolean;
  /** The placement note that stood when the last Finish ended: older than
   *  its error. Null without one. */
  noteAtEnd(): string | null;
  /** Show the keep-the-walk switch only for a tour with something
   *  visitors never read, on the page, with no rebuilt file waiting. */
  renderKeepScan(): void;
}

export function wireCreatorFinish(deps: {
  ctx: TourViewerSession;
  arStore: Pick<TourViewerStore, "dispatch">;
  arController: Pick<ArController, "disable">;
  wizard: Pick<Wizard, "openStep">;
  dom: CreatorFinishDom;
  measuring: Pick<CreatorMeasuring, "inFlight">;
  codes: Pick<CreatorCodes, "inHand" | "toWrite" | "finished">;
  settle: Pick<
    CreatorSettle,
    | "settleVisit"
    | "positionSentence"
    | "afterFinish"
    | "showSummary"
    | "unsettle"
  >;
  handoff: Pick<CreatorHandoff, "save" | "offer" | "finishStarted">;
  previews: Pick<CreatorPreviews, "keepFinishedPhoto" | "sync">;
  draft: Pick<CreatorDraft, "saveMeta" | "finished">;
  /** The Done step's "Save the debug data" (`creator-debug-save.ts`): told
   *  of each Finish's file and the bytes it read. */
  debugSave?: Pick<CreatorDebugSave, "finished">;
  sessionLive: () => boolean;
  render: () => void;
  /** Re-render the AR button when a finish ends (polish round M3). */
  renderArEntry?: () => void;
  /** Runs first in `start`, before readiness is read: the page commits
   *  what is still in a field (the tour's name). */
  beforeStart?: () => void;
}): CreatorFinish {
  const { ctx, arStore, dom } = deps;
  /** See {@link CreatorFinish.noteAtEnd}. */
  let noteAtEnd: string | null = null;
  /** The open tour's entries a visitor never reads, kept for the tour and
   *  manifest it was computed for: the readout renders on every dispatch,
   *  and a scan can hold thousands of entries. */
  let scanMemo: {
    session: TourSession;
    manifest: TourManifest | null;
    count: number;
  } | null = null;
  /** The open the switch's default was last set for: set once per open,
   *  so a later render never undoes the creator's own tick. */
  let defaultedFor: TourSession | null = null;

  function renderKeepScan(): void {
    const current = ctx.session;
    if (
      current === null ||
      selectManifestStatus(ctx.store.getState()) !== "settled"
    ) {
      dom.keepScanRow.hidden = true;
      return;
    }
    const manifest = finishBase();
    if (scanMemo?.session !== current || scanMemo.manifest !== manifest) {
      scanMemo = {
        session: current,
        manifest,
        count: scanEntryNames(
          current.entries.map((e) => e.filename),
          manifest,
          current.manifestWrap,
        ).length,
      };
    }
    // Unticked at every open (M2 of the debug-captures plan, E2): the
    // tour file people open leaves the debug data out, which the Done step
    // then offers to save apart ("Save the debug data"); a tick keeps it,
    // for a co-author. Set once per open, even while the row is hidden (an
    // open inside AR): the Finish there reads it.
    if (defaultedFor !== current) {
      defaultedFor = current;
      dom.keepScanInput.checked = false;
    }
    // Chosen on the page before AR (UI round 1, U2): hidden in a session,
    // since the Finish there reads it.
    // ... and while a rebuilt file waits: the next Finish rebuilds from it,
    // so a changed tick could not change it (U2 milestone review #2).
    dom.keepScanRow.hidden =
      deps.sessionLive() ||
      (ctx.saves?.newest() ?? null) !== null ||
      scanMemo.count === 0;
  }

  /** The manifest the next Finish starts from: the tour document's as it
   *  stands (its frames, setting and details; the empty one while no tour
   *  file is open). The same object until the document changes. */
  let baseMemo: {
    state: ReturnType<TourViewerSession["tourDocument"]["state"]>;
    manifest: TourManifest;
  } | null = null;
  function finishBase(): TourManifest {
    const state = ctx.tourDocument.state();
    if (baseMemo?.state !== state) {
      // Never null: the page's document is always open (no tour: an empty
      // one, `creator-document.ts`).
      baseMemo = { state, manifest: manifestNow(state)! };
    }
    return baseMemo.manifest;
  }

  function readiness(): ReturnType<typeof finishReadiness> {
    return finishReadiness({
      hasWork: hasWork(),
      tourOpen: ctx.session !== null,
      manifest: selectManifestStatus(ctx.store.getState()),
    });
  }

  /**
   * Something to write (M4d): a code the book would write, an object
   * changed or deleted, or - in AR - a code in hand, whose settle may
   * still change it. A desk edit (no AR visit, no code) qualifies; a page
   * with nothing changed does not, so Finish stays hidden there.
   */
  function hasWork(): boolean {
    return (
      deps.codes.toWrite().length > 0 ||
      ctx.tourDocument.entries().length > 0 ||
      ctx.tourDocument.deleted().length > 0 ||
      ctx.tourDocument.tourChanged() ||
      (deps.sessionLive() && deps.codes.inHand() !== null)
    );
  }

  /** The open's save handle (`tour-document-save.ts`): the one made at
   *  its first Finish, kept on the page for the next Finish and the save
   *  button; a new one for a tour opened since. */
  function savesOf(session: TourSession): TourSaves {
    const { generation } = ctx.tourDocument.state();
    if (ctx.saves?.generation === generation) return ctx.saves;
    ctx.saves = createTourSaves({
      tour: session,
      generation,
      fileOf: (id) => ctx.tourDocument.pictureOf(id),
      fileNameOf: (id) => ctx.tourDocument.broughtFile(id)?.name,
      // The phone makes a file smaller before it is in the tour.
      shrinking: () => false,
      // The phone reads no picture in the background: each is kept as it
      // is taken.
      picturesRead: () => Promise.resolve(),
    });
    return ctx.saves;
  }

  function canStart(): boolean {
    return (
      readiness() === "ready" &&
      !deps.measuring.inFlight() &&
      !finishRunning(ctx.tourDocument.state())
    );
  }

  /** Start a Finish if one can start now - the panel's button and the
   *  creator's Done in AR (polish round M3, Q-Done) share this; false when
   *  none could start. */
  function start(): boolean {
    deps.beforeStart?.();
    const current = ctx.session;
    if (current === null || !canStart()) return false;
    // The visit still running is settled BEFORE anything is read for the
    // zip (plan §3.2): its objects and its code are written as settled, not
    // as tapped. A visit already over was settled at its end.
    const settledAtTap = deps.sessionLive() ? ctx.arSessionGeneration : null;
    if (settledAtTap !== null) {
      try {
        deps.settle.settleVisit("finish");
      } catch (err) {
        // Said by the settle. No zip of uncorrected positions, and no throw:
        // the creator's Done then ends the session, whose end settles again.
        log.error("The settle of the visit threw; nothing is saved:", err);
        deps.render();
        return false;
      }
    }
    // Read AFTER the settle, which may re-mint the code in hand. Null for a
    // desk edit (M4d, §9 D4): no level is written then.
    const minted = deps.codes.inHand();
    // Every code this page changed, captured with the code in hand (M4c-1):
    // a code the zip already holds unchanged is not written again.
    const levels = deps.codes.toWrite();
    // Both guards for the continuation: the tour may be re-opened and the
    // AR session may end (and a new one start) while the rebuild runs; the
    // result must not land in a session or a tour it was not made for
    // (M3 review #2).
    const sessionGeneration = ctx.arSessionGeneration;
    /** The document's save: undo waits until it ends (`canStep`), and
     *  what it lands names the open it began on. The Finish holds the
     *  page's save slot while it runs (`finish-status.ts`): the claim
     *  puts the last Finish's failure away. */
    const tour = ctx.tourDocument;
    // Made before the slot is claimed: a throw here leaves no slot held.
    const saves = savesOf(current);
    tour.finishClaimed();
    // A tap now would save the previous Finish's zip just before this one
    // saves the new one under the same name (F4 milestone review #5).
    dom.downloadButton.disabled = true;
    // A question about the previous Finish's file is put away: its yes must
    // not be read as this Finish's (F19 review #2).
    deps.handoff.finishStarted();
    // The AR button reads the finish ("Saving…"): a finish started from the
    // panel's retry left it saying "Close AR" (M3 review #3).
    deps.renderArEntry?.();
    ctx.placementNote = null;
    tour.finishProgressed({ kind: "reading", bytes: current.archive.size });
    deps.render();
    /** The zip is written and the visit it settled is over. */
    let visitOver = false;
    /** The zip THIS Finish made, and its result sentences: a failure after
     *  it still hands the zip over (F4 milestone review #1). */
    let madeZip: NewestBytes | null = null;
    let notes = "";
    /** The failure the panel says: only for the tour this Finish began
     *  on, so it never outlives its tour. The save ends with it, and the
     *  slot is released with it; the zip's own hand-over takes it back
     *  only for a Finish that did not fail (`creator-handoff.ts`). */
    let said: string | undefined;
    /** Lets a rebuild step through only when its whole percent changes. */
    const progressShown = createProgressGate();
    /** Save the zip off AR; with a session running, leave it to the button
     *  (a download must not start inside an AR session, review #6). */
    const handOver = (): void => {
      if (deps.sessionLive()) deps.handoff.offer(notes);
      else deps.handoff.save(notes);
    };
    // One save of the document, queued behind none (the slot is the
    // page's): it starts inside this dispatch, so the snapshot is the
    // document at the tap. The phone's own steps - the AR session's end,
    // the completion step, the hand-over - run inside the save, so an undo
    // waits for them too; the save ends, with the failure said, after them.
    const finish = async (): Promise<void> => {
      try {
        // Taken INSIDE the try: a manifest the reader
        // rejects (a duplicate id) must fail the finish visibly, not throw
        // past the claimed save slot and freeze the panel.
        const snap = dispatchThunk(ctx.store, saves.snapshot());
        // The Finish's rules, shared with the desktop editor (M6 E0,
        // `finish-rebuild.ts`): the edits applied, the files written and
        // removed, a listed tour's series continued, from the newest bytes.
        const finished = await dispatchThunk(
          ctx.store,
          saves.rebuild(snap, dom.keepScanInput.checked, undefined, {
            levels,
            shouldContinue: () => ctx.session === current,
            onProgress: (done, total) => {
              if (!progressShown(done, total)) return;
              tour.finishProgressed({ kind: "rebuilding", done, total });
              deps.render();
            },
          }),
        );
        if (ctx.session !== current) return;
        const { blob, written, scanLeftOut } = finished;
        // The placed objects are in the zip now; the next finish (a
        // re-measure, a re-opened tour) must not append them again - and
        // the document has to ADVANCE to what was just written, or a second
        // finish in the same open tour would rebuild from the pre-finish
        // manifest and silently drop this batch. Only what
        // this zip carries leaves the entries - by CONTENT, not id: a photo
        // that landed while the zip was rebuilt is in neither, and waits
        // for the next Finish; the shared rule is the
        // document's (`saved`, `pendingAfterRebuild`).
        const before = tour.entries();
        const deletedBefore = tour.deleted();
        dispatchThunk(ctx.store, saves.land(finished, snap));
        tour.saveLanded(written);
        madeZip = saves.newest();
        // The debug data this file left out, offered in the Done step from
        // the bytes this Finish read (debug-captures plan M2, E2).
        deps.debugSave?.finished({
          session: current,
          source: finished.source,
          leftOut: scanLeftOut.length > 0,
          tour: {
            seriesId:
              current.integrity.kind === "listed"
                ? current.integrity.manifest.seriesId
                : null,
            ...(written.tourId === undefined ? {} : { tourId: written.tourId }),
            title: written.title,
            // The hosted file's own name, made safe (`finishedFileName`,
            // the rule the desktop editor shares); the Drive steps then ask
            // for the same rename on Drive (Drive replace plan §5 #7).
            fileName: saves.fileName,
          },
        });
        // The Finish's result sentences: they stay on the line under the
        // save's status (`creator-handoff.ts`).
        notes = [
          ...(scanLeftOut.length === 0
            ? []
            : [FINISH_LABELS.scanLeftOut(scanLeftOut.length)]),
          // What the settles decided for the code (UI round 1, U3): no
          // button announces it any more.
          deps.settle.positionSentence(),
        ]
          .filter((line) => line !== "")
          .join(" ");
        dom.finishStatus.textContent = [
          FINISH_LABELS.savingTour(blob.size),
          notes,
        ]
          .filter((line) => line !== "")
          .join(" ");
        const kept = new Set(tour.entries().map((p) => p.object.id));
        const finishedEntries = before.filter((p) => !kept.has(p.object.id));
        // A photo that leaves keeps its bytes here for its preview: the
        // hosted zip does not have them until the creator uploads this one.
        for (const p of finishedEntries) {
          if (p.blob !== undefined) {
            deps.previews.keepFinishedPhoto(p.object.id, p.blob);
          }
        }
        // Their versions in this file are this device's own: a creator who
        // uploads it from this tab must not see a later edit called "replaced
        // by a newer one" - nor one made while the file was built, which is
        // still an entry here. A deletion too: an undo brings the object back
        // to a file that lacks it. (The deletions' tombstones stay in the
        // draft until the hosted zip lacks them too - the same proof the
        // objects wait for.)
        deps.draft.finished(
          [...before.map((p) => p.object.id), ...deletedBefore],
          written,
        );
        deps.previews.sync();
        deps.codes.finished(levels);
        // The result screen said them; the next Finish reports its own.
        deps.settle.afterFinish();
        arStore.dispatch(
          authoringFinished({
            levelId: minted?.id ?? null,
            levelIds: levels.map((l) => l.id),
            manifest: written,
            atMs: Date.now(),
          }),
        );
        // NOT cleared here, and not on the download tap either: the zip is
        // only in the creator's hands, not yet in the file the world sees.
        // It is cleared when a re-opened tour turns out to carry these ids
        // (see presentDraftForTour) - the one signal that is proof.
        void deps.draft.saveMeta();
        // The session ends so the creator lands on the page, where the
        // result and the save are - unless it already ended and another one
        // started, which is then not ours to end.
        if (sessionGeneration === ctx.arSessionGeneration) {
          await deps.arController.disable();
          visitOver = true;
          // A close during the session's end already hid the block; showing
          // it now would put the closed tour's button on the next page.
          if (ctx.session !== current) return;
        }
        // The completion step of its own (polish round M2, B9): the
        // saved status and the host's replace steps, where the creator
        // lands once the session has ended. The reveal happens AFTER the
        // disable above, so the block cannot appear over a session that is
        // still compositing.
        deps.wizard.openStep("done");
        dom.finishBlock.hidden = false;
        // The summary of every visit (M3b), on the page with the save.
        deps.settle.showSummary();
        // The Finish saves the rebuilt zip itself (the 2026-10-08 field
        // test, F4; owner decision D-F4a): the creator once left with only
        // the troubleshooting recording, the tour zip waiting on a button
        // they never saw. The button stays, to save it again.
        handOver();
        // What the save did, brought into view rather than the top of
        // step 4 (UI round 1, U2).
        dom.finishStatus.scrollIntoView?.({ block: "center" });
      } catch (err) {
        if (ctx.session === current) {
          said = err instanceof Error ? err.message : String(err);
          // A file this Finish already made stays reachable with the
          // retry (U2 milestone review #4) - and is handed over: saved off
          // AR, else offered on the button (F4 milestone review #1). An
          // earlier Finish's file stays saveable from the button.
          const newest = saves.newest();
          if (newest !== null) dom.finishBlock.hidden = false;
          if (madeZip !== null && newest === madeZip) handOver();
          else if (newest !== null) dom.downloadButton.disabled = false;
        }
      } finally {
        // A Finish that wrote no zip, or failed after it and before the
        // session's end, leaves its visit unsettled again while it still
        // runs: what the creator places after a failure must settle with
        // the rest of the visit at its end, through one alignment - the
        // tap's settle is redone then.
        if (!visitOver) deps.settle.unsettle(settledAtTap);
        noteAtEnd = ctx.placementNote;
        tour.finishReleased(said);
        deps.render();
        // The AR button reads the finish (Saving…, Close AR after a
        // failure), and nothing else re-renders it when a finish ends.
        deps.renderArEntry?.();
      }
      // The save ends with the failure said (`saveEnded`'s error); one
      // stopped by a tour switch, or of a tour closed since, says none.
      if (said !== undefined) throw new Error(said);
    };
    void dispatchThunk(ctx.store, saves.queued(finish)).catch(() => undefined);
    return true;
  }

  dom.finishButton.addEventListener("click", () => {
    start();
  });

  return {
    renderKeepScan,
    readiness,
    canStart,
    start,
    noteAtEnd: () => noteAtEnd,
  };
}
