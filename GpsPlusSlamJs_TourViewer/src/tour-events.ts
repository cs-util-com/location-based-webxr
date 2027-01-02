/**
 * The open tour's presentation calls: what the page shows when a tour
 * opens, settles, reads its levels or closes. `wireArchiveOpen` takes the
 * result at construction (`ArchiveOpenCalls`) and makes each call at its
 * own position in the open and the close, so their order lives in one
 * place and `tour-events.wiring.test.ts` pins it. Built by the composition
 * root once every module these reach is wired; no state lives here (what
 * the views read about the open tour is in the store, `viewerSession`).
 */

import type { ArchiveOpenCalls } from "./archive-open.js";
import type { CreatorSetup } from "./creator-setup.js";
import type { PrintPanel } from "./print-panel.js";
import type { TourNameField } from "./tour-name-field.js";
import { unfinishedNote } from "./tour-unfinished.js";
import type { ViewerPlacement } from "./viewer-placement.js";
import type { VisitorScreen } from "./visitor-screen.js";
import type { VisitorStart } from "./visitor-start.js";
import type { Wizard } from "./wizard.js";

/** The visitor's page: its start page, its screen's line and the contact
 *  under an error, all following the open tour. */
interface VisitorTourViews {
  readonly mode: "visitor";
  readonly visitorStart: Pick<VisitorStart, "present" | "clear">;
  readonly visitor: Pick<VisitorScreen, "tourChanged">;
  /** The tour's contact under the error box or the start page's
   *  sentence (`tour-contact.ts`), rendered again for the tour now. */
  readonly renderContact: () => void;
  /** The walk the phone kept of the tour: its progress and the start's
   *  label (`visitor-stations.ts` `showProgress`). */
  readonly renderKeptWalk: () => void;
}

/** The creator's page: the tour's name in step 3 and the note on what a
 *  visitor of the hosted file reads while the tour is not finished. */
interface CreatorTourViews {
  readonly mode: "creator";
  readonly tourNameField: Pick<TourNameField, "present">;
  readonly visitorLinkNote: Pick<HTMLElement, "textContent" | "hidden">;
  /** The open tour's key for a typed name (its file's url); null with
   *  none. */
  readonly tourKey: () => string | null;
}

export interface TourEventsDeps {
  readonly print: Pick<
    PrintPanel,
    "presentTour" | "presentCodes" | "presentNoTour"
  >;
  readonly wizard: Pick<
    Wizard,
    "presentTour" | "presentLocalTour" | "presentNoTour"
  >;
  readonly setup: Pick<
    CreatorSetup,
    | "renderAuthorReadout"
    | "resetFinishStep"
    | "leaveNeedsConfirm"
    | "leaveQuestion"
    | "presentDraftForTour"
  >;
  readonly viewer: Pick<
    ViewerPlacement,
    "tryPlaceTour" | "startScanGate" | "resetScanGate" | "reconsiderScanGate"
  >;
  readonly renderArStatus: () => void;
  readonly renderArEntry: () => void;
  /** The story, the HUD and the sheets stop (the AR session's end calls
   *  the same). */
  readonly stopStations: () => void;
  /** A narration's audio element and blob URL go with their tour. */
  readonly releaseTourMedia: () => void;
  /** Asks the creator; false keeps the open tour (`window.confirm`). */
  readonly confirm: (question: string) => boolean;
  readonly page: VisitorTourViews | CreatorTourViews;
}

export function wireTourEvents(deps: TourEventsDeps): ArchiveOpenCalls {
  const { print, wizard, setup, viewer, page } = deps;
  return {
    presentTourForPrint: (url, origin) => {
      print.presentTour(url);
      // An open started from step 4 keeps the creator there:
      // the default would collapse step 4, whose content is the AR overlay.
      wizard.presentTour(
        url,
        origin === "measure-step" ? { prefer: "measure" } : {},
      );
    },
    // A tour opened from a file (tour kit plan K0) has no link: the print
    // step keeps asking for one, and only a creator's wizard moves on - the
    // same steps a link would reach, without remembering a link to prefill.
    presentLocalTour: (origin) => {
      print.presentNoTour();
      wizard.presentLocalTour(origin === "measure-step" ? "measure" : "print");
    },
    // A link step 2 could not confirm but that may still work (polish round
    // M2, A16): printed as given, marked unverified, so it is entered once.
    presentUnverifiedLink: (url) => {
      print.presentTour(url, { verified: false });
      wizard.presentTour(url);
    },
    // The open tour's codes arrived: the first poster continues their
    // numbering (polish round M0b).
    presentTourCodes: () => {
      print.presentCodes();
    },
    presentTourInfo:
      page.mode === "visitor"
        ? (tour) => {
            if (tour === null) page.visitorStart.clear();
            else page.visitorStart.present(tour.manifest, tour.loadImage);
            page.renderContact();
            page.renderKeptWalk();
            page.visitor.tourChanged();
          }
        : (tour) => {
            const manifest = tour?.manifest ?? null;
            page.tourNameField.present(
              manifest?.title ?? null,
              manifest === null ? null : page.tourKey(),
            );
            // What a visitor of the hosted file reads while it is not finished.
            const note = tour === null ? null : unfinishedNote(tour.manifest);
            page.visitorLinkNote.textContent = note ?? "";
            page.visitorLinkNote.hidden = note === null;
          },
    // The levels settle after the manifest, often: the line follows whether
    // a code can place the tour.
    presentTourLevels:
      page.mode === "visitor"
        ? () => {
            page.visitor.tourChanged();
          }
        : () => undefined,
    presentNoTour: () => {
      print.presentNoTour();
      wizard.presentNoTour();
    },
    presentDraftForTour: (tourUrl) => {
      setup.presentDraftForTour(tourUrl);
    },
    resetFinishStep: () => {
      setup.resetFinishStep();
    },
    // The save cannot be forgotten (UI round 1, U2): another tour asks
    // first while a rebuilt tour file was not saved.
    confirmLeaveTour: () =>
      !setup.leaveNeedsConfirm() || deps.confirm(setup.leaveQuestion()),
    renderAuthorReadout: () => {
      setup.renderAuthorReadout();
    },
    renderArStatus: deps.renderArStatus,
    renderArEntry: deps.renderArEntry,
    tryPlaceTour: () => {
      viewer.tryPlaceTour();
    },
    startScanGate: () => {
      viewer.startScanGate();
    },
    resetScanGate: () => {
      viewer.resetScanGate();
    },
    reconsiderScanGate: (levels) => {
      viewer.reconsiderScanGate(levels);
    },
    stopStations: deps.stopStations,
    releaseTourMedia: deps.releaseTourMedia,
  };
}
