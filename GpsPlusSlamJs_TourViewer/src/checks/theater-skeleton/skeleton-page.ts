/**
 * The page `theater-skeleton.html`: a figure with its skeleton on an endless
 * canvas, and its moving copies around it.
 *
 * Sidecar: `skeleton-page.ts.md`.
 */

import { combineReducers, configureStore } from "@reduxjs/toolkit";
import { copyWithFeedback } from "gps-plus-slam-app-framework/utils/copy-with-feedback";
import {
  createToast,
  type Toast,
} from "gps-plus-slam-app-framework/utils/toast-core";
import { MathUtils } from "three";
import {
  createImportFlow,
  type AcceptedCharacter,
} from "../../characters/character-import";
import type { SaveRequest } from "../../characters/character-library";
import { makerAsked, offerEndOfWork } from "../../characters/maker-frame";
import type { CharacterRecord } from "../../characters/character-record";
import {
  compassDeg,
  handleAt,
  turnedHeadingDeg,
} from "../../editor3d/gizmo-maths";
import { createCutClient } from "../../characters/cut-client";
import { createDeviceLibrary } from "../../characters/device-library";
import { spawnCutWorker } from "../../characters/spawn-cut-worker";
import { pageStorage } from "../../page-storage";
import { restIn, type Rest } from "../../theater/carried-skeleton";
import { groundOf, type Ground } from "../../theater/figure-ground";
import type { Moment } from "../../theater/figure-bend";
import { seedOf } from "../../theater/figure-gait";
import {
  isMovable,
  movesUnasked,
  type FigurePlayer,
} from "../../theater/figure-player";
import {
  ACTS,
  POSES,
  type ActId,
  type PoseId,
} from "../../theater/figure-poses";
import {
  keptSkeleton,
  savedFigure,
  skeletonText,
} from "../../theater/kept-skeleton";
import { pixelsOf } from "../../theater/library-sheet";
import {
  elementIn,
  setButton,
  setLine,
  setText,
  whenChanged,
} from "../../theater/page-elements";
import { createFigureLook } from "../../theater/posed-figure";
import {
  LIMBS,
  type LimbName,
  handOf,
  plainHeld,
  spotsOf,
  type Side,
  type Spot,
  type Skeleton,
  type SpotName,
  SIDES,
} from "../../theater/skeleton";
import { guessHeld, withGuessedHeld } from "../../theater/held-guess";
import { guessSkeleton } from "../../theater/skeleton-guess";
import { createCanvasFingers } from "./canvas-fingers";
import { compassOf, toGround, unitsPerPx } from "./canvas-ground";
import {
  centred,
  panned,
  pinched,
  toCanvas,
  toScreen,
  zoomedAt,
  type Box,
  type Place,
  type View,
} from "./canvas-view";
import {
  copyAsked,
  aroundAll,
  copyPlaces,
  drawingPlaces,
  keepPage,
  keptPage,
  type CopyPlace,
} from "./copy-places";
import { createCharacterShelf } from "./character-shelf";
import {
  charactersActions,
  charactersReducer,
  shownCharacters,
  type CharactersState,
} from "./characters-slice";
import { drawingChecks } from "./drawing-checks";
import { createDrawingPanel } from "./drawing-panel";
import { createFigureAsking } from "./figure-asking";
import { NO_DRAWINGS, type ShownDrawing } from "./figure-drawings";
import { createFigureBuilder, type FigureBuilder } from "./figure-builder";
import {
  BUILT_IN,
  DRAWN,
  savedCharacter,
  savedFigures,
  type FigureChoice,
  type FoundFigure,
} from "./figure-source";
import { createLibraryPanel } from "./library-panel";
import { createMendingDesk } from "./mending-desk";
import {
  mendingActions,
  mendingReducer,
  type MendingState,
} from "./mending-slice";
import { NAMES } from "./name-places";
import { createPageSheets } from "./page-sheets";
import { createPictureFigures } from "./picture-figures";
import { listenForPictures } from "./picture-ways";
import {
  mayUndoReplace,
  pageActions,
  pageReducer,
  pageStart,
  type Effects,
  type Selected,
  type ShownFigure,
  type SkeletonPageState,
} from "./skeleton-slice";
import { skeletonHit } from "./point-hit";
import { createSkeletonOverlay } from "./skeleton-overlay";
import { createSkeletonStage } from "./skeleton-stage";
import { beingSaved, panelOf, type Panel } from "./skeleton-words";

/** How near a finger or a mouse has to land on the knob of the ring, pixels. */
const KNOB_REACH = 44;
/** The copies are looked for on so many rows of the picture, this far around
 *  what is solid. */
const BODY = { rows: 60, around: 3 } as const;
/** The still figure at the start. The names need the first of these; where all
 *  of the copies would make it smaller, it is the second. */
const LEAST_PX = 230;
const START_PX = 300;
/** The lowest name of a point is so far under the feet, heights of the figure. */
const UNDER = 0.4;
/** The figure with the copy of the strike is no smaller than that. */
const LEAST_BOTH_PX = 112;
/** An arm of a copy goes so far beyond its picture, heights of the figure. */
const ARM_OUT = 0.08;
/** One notch of a wheel of 100 pixels is a fifth. */
const WHEEL = 0.0018;
const NOT_KEPT =
  "This browser does not keep the skeleton. You can copy it in the menu.";
/** Words about something that went wrong stay for so long. */
const TROUBLE_MS = 9000;
/** Between two frames the limits are measured for so long. A slow phone needs
 *  much longer for the frame itself: with 8 it was ready half as fast. */
const WORK_MS = 30;

type Hit =
  | { readonly is: "name" | "point"; readonly name: SpotName }
  | { readonly is: "limb"; readonly name: LimbName }
  | { readonly is: "copy" | "knob"; readonly id: PoseId };
/** A drawing of the sheet opens its own sheet. */
type CanvasHit = Hit | { readonly is: "drawing"; readonly index: number };

function selectedBy(hit: Hit): Selected {
  switch (hit.is) {
    case "name":
    case "point":
      return { is: "point", name: hit.name };
    case "limb":
      return hit;
    default:
      return { is: "copy", id: hit.id };
  }
}

/** What a browser test sees of the canvas. */
export interface SkeletonProbe {
  readonly state: () => SkeletonPageState;
  /** Where a point is on the page. */
  readonly pointAt: (name: SpotName) => Place;
  /** The middle of a copy's body, and the knob of the ring. */
  readonly copyAt: (id: PoseId) => Place;
  readonly knobAt: () => Place | null;
  /** The middle of a drawing of the sheet, by its number. */
  readonly drawingAt: (index: number) => Place;
  /** The copies of the last frame, and how long they took. */
  readonly cost: () => { readonly bent: number; readonly ms: number };
  /** Where the limbs of a copy are at a second of its movement. */
  readonly momentOf: (id: PoseId, second: number) => Moment | null;
  /** How many drawings the figure has, and what the movements that have one of
   *  their own do with it. */
  readonly drawings: () => {
    readonly count: number;
    readonly own: Readonly<
      Record<
        ActId,
        {
          readonly is: "bent" | "as it is" | "missing";
          readonly share: number | null;
        }
      >
    >;
  };
  /** How long the last mesh took. */
  readonly buildMs: () => number;
  /** All that a figure bears is known, and nothing is left to be made. */
  readonly isReady: () => boolean;
}

/** Runs the page in `root`. Throws when it has no element that is needed. */
export function startSkeletonPage(root: Document): void {
  const storage = pageStorage();
  const store = configureStore({
    reducer: combineReducers({
      page: pageReducer,
      characters: charactersReducer,
      mending: mendingReducer,
    }),
    preloadedState: { page: pageStart(keptPage(storage)) },
  });
  const { dispatch } = store;
  const getState = (): SkeletonPageState => store.getState().page;
  const characters = (): CharactersState => store.getState().characters;
  const mending = (): MendingState => store.getState().mending;
  const host = elementIn(root, "#canvas");
  const freeArea = elementIn(root, "#free");
  const slider = elementIn<HTMLInputElement>(root, "#strength");
  const button = (id: string): HTMLButtonElement =>
    elementIn<HTMLButtonElement>(root, id);
  const dialog = (id: string): HTMLDialogElement =>
    elementIn<HTMLDialogElement>(root, id);
  const [who, menu, question] = [
    dialog("#who"),
    dialog("#menu"),
    dialog("#asks"),
  ];
  const notes = elementIn(root, "#notes");
  const sheets = createPageSheets(
    [
      ...[who, menu, question, dialog("#one"), dialog("#name-it")],
      ...[dialog("#new"), dialog("#drawing"), dialog("#talk")],
    ],
    notes,
  );
  const toast = createToast(notes);
  /** Each word about a fault has its own place and time, so that nothing that
   *  is said after it takes it away. The same words are there once. */
  const troubles = new Map<string, Toast>();
  /** How many faults were said since the page is open. */
  let faultsSaid = 0;
  function say(words: string, isError = false): void {
    if (!isError) {
      toast.show(words);
      return;
    }
    faultsSaid++;
    const how = { className: "toast bad", lingerMs: TROUBLE_MS };
    const own = troubles.get(words) ?? createToast(notes, how);
    troubles.set(words, own);
    own.show(words);
  }

  const stage = createSkeletonStage(
    elementIn<HTMLCanvasElement>(host, "#scene"),
  );
  const overlay = createSkeletonOverlay(
    host,
    (name) => dispatch(pageActions.selected({ is: "point", name })),
    (index) => openDrawing(index),
  );
  /** Those on the canvas, with their pictures. */
  let drawn: readonly ShownDrawing[] = [];
  let builder: FigureBuilder | null = null;
  let look: ReturnType<typeof createFigureLook> | null = null;
  /** What the picture shows of what is held is looked for on this. */
  let ground: Ground | null = null;
  /** What of a figure can be taken hold of. */
  let body: Ground | null = null;
  let below = 0;
  let player: FigurePlayer | null = null;
  let isMeasured = false;
  let cost = { bent: 0, ms: 0 };
  let buildMs = 0;

  const placesOf = ({ moved, size, figure }: SkeletonPageState) =>
    copyPlaces(moved, size, figure?.aspect ?? 0.5);
  const asideOf = ({ size, figure }: SkeletonPageState): readonly Place[] =>
    drawingPlaces(figure?.drawings.length ?? 0, size, figure?.aspect ?? 0.5);
  const allOf = (state: SkeletonPageState): Box =>
    aroundAll(
      Object.values(placesOf(state)),
      state.figure?.aspect ?? 0.5,
      asideOf(state),
    );

  // ---- what is on the screen ----
  /** Read only when the page has another size: asked for in each frame it
   *  would lay out the page anew each time. */
  let free: Box = { left: 0, top: 0, right: 1, bottom: 1 };
  function readFree(): void {
    const outer = host.getBoundingClientRect();
    const { left, top, right, bottom } = freeArea.getBoundingClientRect();
    free = {
      ...{ left: left - outer.left, right: right - outer.left },
      ...{ top: top - outer.top, bottom: bottom - outer.top },
    };
  }
  const fitIn = (what: Box): number =>
    Math.min(
      (free.right - free.left) / (what.right - what.left),
      (free.bottom - free.top) / (what.top - what.bottom),
    );
  function viewOfAll(state: SkeletonPageState): View {
    const all = allOf(state);
    const middle = {
      x: (all.left + all.right) / 2,
      y: (all.top + all.bottom) / 2,
    };
    return centred(state.size, free, middle, fitIn(all));
  }
  /** The still figure with all of its names beside it. `isAlone`: whatever of
   *  the copies is out of sight then. */
  function viewOfFigure(state: SkeletonPageState, isAlone: boolean): View {
    const { left, right } = overlay.widest();
    const aspect = state.figure?.aspect ?? 0.5;
    const aside = left + right + 2 * (NAMES.air + NAMES.edge);
    const widest = (free.right - free.left - aside) / aspect;
    const tallest = (free.bottom - free.top) * 0.94;
    const all = viewOfAll(state);
    // All at once, where the names have their room then.
    if (!isAlone && all.px >= LEAST_PX && all.px <= widest) return all;
    // Whoever opens a sheet with a strike looks for that first: where its copy
    // can be seen together with the figure, it is.
    const { strike, guard } = placesOf(state);
    const top = strike.y + 1.05;
    const across = Math.abs(guard.x - strike.x) + aspect + 2 * ARM_OUT;
    const both = Math.min(
      (free.bottom - free.top) / (top + UNDER),
      (free.right - free.left) / across,
    );
    const isBoth =
      !isAlone &&
      (state.figure?.own.length ?? 0) > 0 &&
      top > 1 &&
      both >= LEAST_BOTH_PX;
    const px = Math.min(widest, tallest, isBoth ? both : START_PX);
    const middle = {
      x: (right - left) / 2 / px,
      y: isBoth ? top - (free.bottom - free.top) / 2 / px : 0.5,
    };
    return centred(state.size, free, middle, px);
  }
  /** One copy, as large as the screen has room for. */
  function viewOfCopy(state: SkeletonPageState, id: PoseId): View {
    const { x, y } = placesOf(state)[id];
    const half = (state.figure?.aspect ?? 0.5) / 2 + ARM_OUT;
    const what = { left: x - half, right: x + half, top: y + 1.1 };
    return centred(
      ...([state.size, free, { x, y: y + 0.5 }] as const),
      fitIn({ ...what, bottom: y - 0.1 }),
    );
  }
  /** The one that the address asks for is what the page opens at. */
  const asked = copyAsked(root.defaultView!.location.search);
  /** The view as it was set by the page itself; a person's own stays when the
   *  screen is turned. */
  let ownView: View | null = null;
  let isAloneSeen = false;
  const seeFigure = (isAlone = false): void => {
    isAloneSeen = isAlone;
    const state = getState();
    ownView =
      asked !== null && !isAlone
        ? viewOfCopy(state, asked)
        : viewOfFigure(state, isAlone);
    dispatch(pageActions.viewed(ownView));
  };
  function fit(): void {
    const { clientWidth: w, clientHeight: h } = host;
    if (w === 0 || h === 0) return;
    const isOwn = ownView !== null && getState().view === ownView;
    dispatch(pageActions.sized({ w, h }));
    stage.resize({ w, h });
    readFree();
    if (isOwn) seeFigure(isAloneSeen);
  }
  new ResizeObserver(fit).observe(host);
  // The notes stand between the lines and the dock, or over an open sheet.
  for (const [id, element] of [
    ["lines", elementIn(root, "#lines")],
    ["dock", elementIn(root, "#dock")],
    ["notes", notes],
  ] as const) {
    new ResizeObserver(() =>
      root.documentElement.style.setProperty(
        `--${id}-high`,
        `${element.offsetHeight}px`,
      ),
    ).observe(element);
  }

  /** Puts the pictures of a figure onto the canvas, and says what the page has
   *  to know of them. */
  function put({
    sheet,
    sure,
    key,
    drawings = NO_DRAWINGS,
  }: Pick<FoundFigure, "key" | "sheet" | "sure" | "drawings">) {
    const pixels = pixelsOf(sheet.pictures.idle);
    const guess = guessSkeleton(pixels, sheet.layout, sure);
    look = createFigureLook(sheet);
    const own = drawings.own.map((one) => ({
      ...one,
      look: createFigureLook({
        pictures: { idle: one.picture },
        layout: sheet.layout,
      }),
    }));
    const { step } = drawings;
    const stepLook =
      step &&
      createFigureLook({
        pictures: { idle: step.picture },
        layout: sheet.layout,
      });
    stage.show(look, [
      ...own,
      ...(step && stepLook
        ? [
            {
              id: "walking" as const,
              isBent: true,
              look: stepLook,
              frame: step.frame,
            },
          ]
        : []),
    ]);
    overlay.show(drawings.shown);
    drawn = drawings.shown;
    body = groundOf(pixels, BODY.rows);
    ground = groundOf(pixels);
    isMeasured = false;
    builder = createFigureBuilder(
      pixels,
      look,
      (limits) => {
        isMeasured = true;
        const effects = Object.fromEntries(
          LIMBS.map((limb) => [
            limb,
            {
              swings: isMovable(limits, limb),
              front: limits.overlaps[limb],
              movesUnasked: movesUnasked(limits, limb),
            },
          ]),
        ) as Effects;
        dispatch(pageActions.effectsFound(effects));
      },
      own
        .filter(({ isBent }) => isBent)
        .map((one) => ({
          ...one,
          pixels: pixelsOf(one.picture),
        })),
      {
        seed: seedOf(key),
        unsure: SIDES.filter((side) => !guess.limbs[`arm${side}`].swings),
        ...(step && stepLook && { step: { ...step, look: stepLook } }),
      },
    );
    return {
      ...{ guess, aspect: look.aspect, rest: restIn(pixels) },
      isBackTheWrongWay: drawings.isBackTheWrongWay === true,
      drawings: drawings.shown.map(
        ({ index, name: called, wide, high, isOut = false }) => ({
          ...{ index, name: called, wide, high, isOut },
        }),
      ),
      own: drawings.own.map(({ id, share, isBent }) => ({
        ...{ id, share, isBent },
      })),
    };
  }
  /** The figure on the canvas gets other pictures, and stays where it is.
   *  `as`: what it is called from now on. `oldRest`: where the one of before
   *  stands in them, if not at their edge. */
  function changeFigure(
    found: Pick<FoundFigure, "sheet" | "sure" | "drawings">,
    as: {
      readonly key: string;
      readonly name: string;
      readonly libraryId: string;
    },
    oldRest?: Rest,
  ): void {
    fingers.letGo();
    const { guess, ...shape } = put({ ...found, key: as.key });
    dispatch(
      pageActions.figureChanged({
        ...{ figure: { ...as, ...shape }, guess, oldRest },
      }),
    );
    const isKept = pictures.keep(as.key, ownSkeleton());
    dispatch(pageActions.keepingTried(isKept || ownSkeleton() === null));
  }

  /** Puts a new cut in the place of the character that it replaced, if that is
   *  on the canvas: what is corrected from now on belongs to the new one. */
  function takeCut({ replaces, ...found }: FoundFigure): boolean {
    if (replaces === undefined || replaces.key !== getState().figure?.key) {
      return false;
    }
    const { key, name, libraryId } = found;
    changeFigure(found, { key, name, libraryId: libraryId! }, replaces.rest);
    // What a finger left just now may still be under the old one.
    if (!replaces.isStillThere) pictures.keep(replaces.key, null);
    dispatch(pageActions.cutTaken());
    return true;
  }

  // ---- who is shown ----
  const figures = createFigureAsking<FoundFigure>({
    async asked() {
      dispatch(pageActions.figureAsked());
      // The words are painted before something slow begins.
      await new Promise((done) =>
        requestAnimationFrame(() => setTimeout(done)),
      );
    },
    tell: (words) => dispatch(pageActions.figureTold(words)),
    show(found) {
      if (isDeleted(found.libraryId)) {
        // Deleted while it was fetched. What is on the canvas can stay, unless
        // it was deleted as well.
        const { figure } = getState();
        if (figure === null || isDeleted(figure.libraryId)) void showAnother();
        else dispatch(pageActions.figureFailed(""));
        return;
      }
      const { key, name, libraryId, isAlone, skeleton } = found;
      const { news, unsaved } = found;
      // What a finger did so far belongs to the figure before.
      fingers.letGo();
      if (takeCut(found)) {
        dispatch(pageActions.figureFailed(""));
        if (news !== undefined) say(news);
        return;
      }
      const before =
        skeleton === undefined ? keptSkeleton(key) : lastOf(key, skeleton);
      const { guess, ...shape } = put(found);
      const figure = {
        ...{ key, name, ...shape },
        ...(libraryId !== undefined && { libraryId }),
        ...(isAlone && { isAlone }),
      };
      const kept = before && withGuessedHeld(ground!, before);
      toSave = unsaved ? { key, request: unsaved.request } : null;
      dispatch(
        pageActions.figureShown({
          ...{ figure, guess, kept, unsaved: unsaved?.reason },
        }),
      );
      seeFigure();
      desk.opened(found);
      if (news !== undefined) say(news);
    },
    failed: (words) => dispatch(pageActions.figureFailed(words)),
  });

  // ---- the characters of this device ----
  /** A figure keeps the name that it came with, and a person can give its
   *  character another one. */
  const nameOf = ({
    libraryId,
    name,
  }: Pick<ShownFigure, "libraryId" | "name">): string =>
    characters().entries?.find((one) => one.libraryId === libraryId)?.name ??
    name;
  const isDeleted = (libraryId: string | undefined): boolean =>
    libraryId !== undefined && characters().leaving.includes(libraryId);
  /** The newest character that is left, or else a built-in one. */
  function showAnother(): Promise<void> {
    const others = shownCharacters(characters()) ?? [];
    const all = others
      // That one is about to be replaced.
      .filter(({ libraryId }) => !desk.isSaving(libraryId))
      .map((one) => savedCharacter(one));
    return figures.askFirst([...all, BUILT_IN[0]!]);
  }
  const library = createDeviceLibrary();
  const shelf = createCharacterShelf({
    ...{ library, dispatch, say },
    offers: elementIn(notes, "#offers"),
  });
  /** The pictures of the figure on the canvas, as long as it is not saved. */
  let toSave: { readonly key: string; readonly request: SaveRequest } | null =
    null;
  /** What a person made of the guess; `null` for the guess itself. */
  function ownSkeleton() {
    const { before, skeleton, guess } = getState();
    const settled = before ?? skeleton;
    return settled === guess ? null : settled;
  }
  /** The skeleton for a figure that comes from a file. When that was opened
   *  again, its figure may be on the canvas, corrected until now. */
  const lastOf = (key: string, given: Skeleton | null): Skeleton | null =>
    getState().figure?.key === key ? ownSkeleton() : given;

  function bring(choice: FigureChoice): void {
    dispatch(pageActions.pictureAsked());
    void figures.ask(choice).finally(() => {
      dispatch(pageActions.pictureSettled());
      // It took the place of the next one while the figure was deleted.
      const { figure, isBusy, trouble } = getState();
      if (isBusy || !isDeleted(figure?.libraryId)) return;
      if (trouble !== "") say(trouble, true);
      void showAnother();
    });
  }

  /** The question for a name is open. */
  let isAsking = false;
  const importFlow = createImportFlow({
    errBox: elementIn(question, ".errcard"),
    askBox: elementIn(question, ".askcard"),
    chooseAgain() {
      question.close();
      ways.chooseFile();
    },
    // Its card is in the sheet that opens, and a note would lie over it.
    toast: () => {},
    async during(phase, work) {
      if (phase === "reading") return work();
      isAsking = true;
      sheets.open(question);
      elementIn(question, "[data-name]").focus();
      try {
        return await work();
      } finally {
        isAsking = false;
        question.close();
      }
    },
  });
  question.addEventListener("close", () => {
    if (!isAsking) return;
    importFlow.cancel();
    say("Not imported");
  });
  elementIn(question, ".errcard").addEventListener("click", ({ target }) => {
    if ((target as Element).closest("[data-dismiss]")) question.close();
  });
  let refused = "";
  async function accept(file: File): Promise<AcceptedCharacter | null> {
    const card = elementIn(question, ".errcard");
    if (question.open && !card.hidden) {
      // Of several files each that is refused is told. The next one takes the
      // card away.
      const why = [...card.querySelectorAll("h3, p:not(.dim)")]
        .map(({ textContent }) => textContent.replace(/\.$/, ""))
        .join(". ");
      say(`${refused} was not imported: ${why}.`, true);
    }
    const accepted = await importFlow(file);
    if (card.hidden) {
      question.close();
    } else {
      refused = file.name;
      sheets.open(question);
    }
    return accepted;
  }

  const pictures = createPictureFigures({
    ...{ library, storage, accept, say },
    cutter: createCutClient(spawnCutWorker),
    saved({ libraryId, name, isSkeletonLost }, key) {
      const saved = { key: savedFigure(libraryId), name, libraryId };
      dispatch(pageActions.savingEnded({ key, saved }));
      if (getState().figure?.key === saved.key) {
        toSave = null;
        // As after a reload.
        builder?.walkAs(seedOf(saved.key));
        dispatch(pageActions.keepingTried(isSkeletonLost === undefined));
      }
      dispatch(charactersActions.saved(libraryId));
      void shelf.refresh();
    },
  });
  const desk = createMendingDesk({
    ...{ state: getState, mending, dispatch, asking: figures, pictures },
    ...{ storage, ownSkeleton, nameOf, say },
    taken: (found) => void takeCut(found),
    spawnCutter: () => createCutClient(spawnCutWorker),
    redraw(found) {
      const { key, name, libraryId } = getState().figure!;
      changeFigure(found, { key, name, libraryId: libraryId! });
    },
    onRecord({ libraryId }, isNew) {
      if (isNew) dispatch(charactersActions.saved(libraryId));
      void shelf.refresh();
    },
  });
  const drawingPanel = createDrawingPanel(root, {
    sheets,
    opened: (index) => dispatch(mendingActions.drawingOpened(index)),
    pictureOf: (index) => drawn.find((one) => one.index === index)?.picture,
    cutOf: () => desk.good()?.cut ?? null,
    mark: (index, isOut) => desk.mark(index, isOut),
    cutMoved(cut) {
      const cuts = desk.cuts();
      if (cuts === null) return;
      dispatch(mendingActions.cutMoved({ id: cuts.id, cut }));
      cuts.change(cut);
    },
    talkChosen(talk) {
      const id = desk.cuts()?.id;
      if (id !== undefined) dispatch(mendingActions.talkChosen({ id, talk }));
    },
    groundChosen: (one) => dispatch(mendingActions.groundChosen(one)),
    left: () => desk.finish(),
    isFree: isCutFree,
  });
  /** Only one new cut can be saved at a time. Until it is, nothing that belongs
   *  to a cut is changed, whichever figure is on the canvas. */
  function isCutFree(): boolean {
    const { saving } = mending();
    if (saving !== null) say(beingSaved(saving.name), true);
    return saving === null;
  }
  function openDrawing(index: number): void {
    // Another figure is on its way.
    if (isCutFree() && !getState().isBusy) drawingPanel.open(index);
  }
  /** Only a question that is open stays over a new picture. A new cut is saved
   *  before that one. */
  const makeWay = (): void => {
    desk.finish();
    sheets.closeAll(isAsking ? question : undefined);
  };
  const ways = listenForPictures(root, {
    say,
    open(files) {
      makeWay();
      for (const file of files) bring(pictures.open(file));
    },
  });

  /** Waits for `shelf.room()`: a character that was deleted to make room is
   *  there as long as Undo. */
  async function saveAgain(): Promise<void> {
    const { unsaved } = getState();
    if (unsaved?.isSaving !== false) return;
    if (unsaved.isCut) {
      desk.finish(shelf.room());
      return;
    }
    if (toSave === null) return;
    const { key, request } = toSave;
    const { figure } = getState();
    dispatch(pageActions.savedAgain());
    try {
      const { name } = await pictures.saveAgain(
        ...([key, request, ownSkeleton()] as const),
        shelf.room(),
      );
      say(`Saved on this device: ${name}`);
    } catch (e) {
      const reason = e instanceof Error ? e.message : String(e);
      dispatch(pageActions.savingEnded({ key, reason }));
      say(`${figure!.name} was not saved: ${reason}`, true);
    }
  }
  /** Nothing is on its way that the page has to be there for. */
  function isQuiet(): boolean {
    const { opening, unsaved } = getState();
    const { saving, isMarking } = mending();
    const isAtWork = opening > 0 || saving !== null || isMarking;
    return !isAtWork && unsaved?.isSaving !== true;
  }
  /** For the page around this one, which is about to take it away. */
  async function endWork(): Promise<boolean> {
    const { trouble, unsaved } = getState();
    const saidBefore = faultsSaid;
    makeWay();
    await shelf.settled();
    for (;;) {
      await pictures.idle();
      if (isQuiet()) break;
      await new Promise<void>((done) => {
        const stop = store.subscribe(() => {
          if (!isQuiet()) return;
          stop();
          done();
        });
      });
    }
    const now = getState();
    // Who was told before and leaves all the same is not held up again.
    // What went wrong with a picture that nobody looks at any more is only said.
    return (
      faultsSaid === saidBefore &&
      (now.trouble === "" || now.trouble === trouble) &&
      (now.unsaved === null || unsaved !== null)
    );
  }

  elementIn(root, "#unsaved button").addEventListener(
    "click",
    () => void saveAgain(),
  );

  const panel = createLibraryPanel(root, {
    ...{ library, shelf, sheets, say },
    ...{ state: characters, describe: dispatch },
    choose: (entry) => void figures.ask(savedCharacter(entry)),
    isSaving: (libraryId) => desk.isSaving(libraryId),
    remove(entry) {
      const isShown = getState().figure?.libraryId === entry.libraryId;
      shelf.remove(entry, () => {
        if (isShown && mayUndoReplace(getState())) {
          void figures.ask(savedCharacter(entry));
        }
      });
      // Who corrects a point of one that goes away would lose it.
      if (isShown) void showAnother();
    },
  });
  button("#rename").addEventListener("click", () => {
    const { figure } = getState();
    if (figure?.libraryId !== undefined) panel.askName(figure.libraryId);
  });
  root.addEventListener("visibilitychange", () => {
    // Another page may have changed them.
    if (root.visibilityState === "visible") void shelf.refresh();
  });

  // ---- the fingers ----

  function knobAt(id: PoseId): Place | null {
    const { view, size } = getState();
    const knob = stage.ring()?.knob;
    if (!knob) return null;
    const place = placesOf(getState())[id];
    const perPx = unitsPerPx(view);
    const feet = toScreen(view, size, place);
    const centre = toGround(place);
    const flat = toGround({ x: 0, y: 1 }).z / toGround({ x: 1, y: 0 }).x;
    return {
      x: feet.x + (knob.x - centre.x) / perPx,
      y: feet.y - (knob.z - centre.z) / perPx / flat,
    };
  }
  function isOnBody(id: PoseId, at: Place): boolean {
    const { view, size, figure } = getState();
    if (body === null || figure === null) return false;
    const { x, y } = toCanvas(view, size, at);
    const place = placesOf(getState())[id];
    const { w, h, solid } = body;
    const column = Math.floor((x - place.x) * h + w / 2);
    const row = Math.floor((1 - (y - place.y) - below) * h);
    for (let dy = -BODY.around; dy <= BODY.around; dy++) {
      for (let dx = -BODY.around; dx <= BODY.around; dx++) {
        const [c, r] = [column + dx, row + dy];
        if (c < 0 || r < 0 || c >= w || r >= h) continue;
        if (solid[r * w + c] === 1) return true;
      }
    }
    return false;
  }
  function hitAt(at: Place, isTouch: boolean): CanvasHit | null {
    const { selected } = getState();
    const chosen = selected?.is === "copy" ? selected.id : null;
    if (chosen !== null) {
      const handle = handleAt({
        ...{ pointer: at, knob: knobAt(chosen), dots: [], onDisc: false },
        ...{ underPointer: null, leastGripPx: KNOB_REACH },
      });
      if (handle === "turn") return { is: "knob", id: chosen };
    }
    const named = overlay.nameAt(at);
    if (named !== null) return { is: "name", name: named };
    const own = skeletonHit(overlay.points(), at, isTouch);
    if (own !== null) return own;
    // Who stands lower on the canvas stands before the others.
    const places = placesOf(getState());
    const onCopy = POSES.map(({ id }) => id)
      .sort((a, b) => places[a].y - places[b].y)
      .find((id) => isOnBody(id, at));
    if (onCopy !== undefined) return { is: "copy", id: onCopy };
    const index = overlay.drawingAt(at);
    return index === null ? null : { is: "drawing", index };
  }

  /** Where what a finger drags was when it took hold. */
  let start: { readonly spot?: Spot; readonly place?: CopyPlace } | null = null;
  let held: CanvasHit | null = null;
  const fingers = createCanvasFingers<CanvasHit>({
    hitAt,
    canDrag: ({ is }) => is === "point" || is === "copy" || is === "knob",
    drag(hit, by, at) {
      const state = getState();
      const { view, size, skeleton } = state;
      if (skeleton === null) return;
      held = hit;
      if (hit.is === "point") {
        start ??= { spot: spotsOf(skeleton).get(hit.name)! };
        const [x, y] = start.spot!;
        const to: Spot = [x + by.x / view.px, y + by.y / view.px];
        dispatch(pageActions.pointDragged({ name: hit.name, to }));
        return;
      }
      if (hit.is !== "copy" && hit.is !== "knob") return;
      const { id } = hit;
      if (start === null) {
        start = { place: placesOf(state)[id] };
        dispatch(pageActions.selected({ is: "copy", id }));
      }
      const from = start.place!;
      if (hit.is === "copy") {
        const place = {
          ...from,
          x: from.x + by.x / view.px,
          y: from.y - by.y / view.px,
        };
        dispatch(pageActions.copyPlaced({ id, place }));
        return;
      }
      const centre = toGround(from);
      const bearing = (on: Place): number =>
        compassDeg(centre, toGround(toCanvas(view, size, on)));
      const landed = { x: at.x - by.x, y: at.y - by.y };
      const heading = turnedHeadingDeg(
        ...([compassOf(from.turnDeg), bearing(landed)] as const),
        ...([bearing(at), false] as const),
      );
      const turnDeg = compassOf(heading);
      dispatch(pageActions.copyPlaced({ id, place: { ...from, turnDeg } }));
    },
    dragEnd(hit) {
      start = held = null;
      if (hit.is === "point") dispatch(pageActions.pointLeft());
    },
    pan: (by) => dispatch(pageActions.viewed(panned(getState().view, by))),
    pinch(from, to) {
      const { view, size } = getState();
      dispatch(pageActions.viewed(pinched(view, size, from, to)));
    },
    tap(hit) {
      if (hit?.is === "drawing") {
        openDrawing(hit.index);
        return;
      }
      dispatch(pageActions.selected(hit === null ? null : selectedBy(hit)));
    },
  });
  const placeOf = ({ clientX, clientY }: MouseEvent): Place => {
    const { left, top } = host.getBoundingClientRect();
    return { x: clientX - left, y: clientY - top };
  };
  host.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    host.setPointerCapture(event.pointerId);
    fingers.down(
      event.pointerId,
      placeOf(event),
      event.pointerType !== "mouse",
    );
  });
  host.addEventListener("pointermove", (event) =>
    fingers.move(event.pointerId, placeOf(event)),
  );
  // What a finger moved stays, also when the browser takes the finger away.
  for (const over of ["pointerup", "pointercancel"] as const) {
    host.addEventListener(over, ({ pointerId }) => fingers.up(pointerId));
  }
  // A browser sends a click after a tap. By then a sheet can be open under that
  // finger, which would close by it or take it for one of its buttons.
  host.addEventListener("touchend", (event) => {
    if (event.cancelable) event.preventDefault();
  });
  host.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (fingers.count() > 0) return;
      const { view, size } = getState();
      // Some mice count lines.
      const px = event.deltaMode === 1 ? 33 * event.deltaY : event.deltaY;
      const times = Math.exp(-MathUtils.clamp(px, -400, 400) * WHEEL);
      dispatch(pageActions.viewed(zoomedAt(view, size, placeOf(event), times)));
    },
    { passive: false },
  );

  // ---- the panel and the buttons ----
  function setHeld(side: Side, isHeld: boolean): void {
    const { skeleton } = getState();
    if (skeleton === null || ground === null) return;
    // A finger may still hold a point that goes away with it.
    fingers.letGo();
    const thing = isHeld
      ? (guessHeld(ground, skeleton)[side] ?? plainHeld(skeleton, side))
      : null;
    dispatch(pageActions.heldSet({ side, thing }));
  }
  const settings = elementIn(root, "#settings");
  const drawPanel = whenChanged((shown: Panel | null) => {
    elementIn(root, "#panel").hidden = shown === null;
    elementIn(root, "#how-far").hidden = shown !== null;
    if (shown === null) return;
    setText(elementIn(root, "#panel h2"), shown.title);
    setLine(elementIn(root, "#panel p"), shown.text);
    settings.replaceChildren(
      ...shown.choices.map(({ setting, asks, options }) => {
        const group = root.createElement("fieldset");
        const legend = root.createElement("legend");
        legend.textContent = asks;
        group.append(
          legend,
          ...options.map(({ label, value, isChosen }) => {
            const one = root.createElement("button");
            one.type = "button";
            one.className = "btn btn--prose";
            one.textContent = label;
            one.setAttribute("aria-pressed", String(isChosen));
            one.addEventListener("click", () => {
              if (isChosen || shown.limb === null) return;
              if (setting === "holds") {
                setHeld(handOf(shown.limb)!, value);
                return;
              }
              const change = { [setting]: value };
              dispatch(pageActions.limbSet({ limb: shown.limb, change }));
            });
            return one;
          }),
        );
        return group;
      }),
    );
  });
  const isAllSeen = (state: SkeletonPageState): boolean => {
    const all = allOf(state);
    const { view, size } = state;
    const upper = toScreen(view, size, { x: all.left, y: all.top });
    const lower = toScreen(view, size, { x: all.right, y: all.bottom });
    return (
      upper.x >= free.left - 1 &&
      upper.y >= free.top - 1 &&
      lower.x <= free.right + 1 &&
      lower.y <= free.bottom + 1
    );
  };
  function drawRename(entry: CharacterRecord | undefined): void {
    const rename = button("#rename");
    rename.hidden = entry === undefined;
    if (entry === undefined) return;
    const words = entry.autoName ? "Give it a name" : "Rename";
    rename.setAttribute("aria-label", words);
  }
  let isAgainPressed = false;
  /** That the figure is not saved, and the button for another try. */
  function drawUnsaved({ figure, isBusy, unsaved }: SkeletonPageState): void {
    const again = elementIn<HTMLButtonElement>(root, "#unsaved button");
    const isHeld = root.activeElement === again;
    const isUnsaved = unsaved !== null && !isBusy;
    elementIn(root, "#unsaved").hidden = !isUnsaved;
    // It may be tried again behind another figure of which nothing came.
    const isSaving =
      unsaved?.isSaving === true ||
      (unsaved?.isCut === true && mending().saving !== null);
    if (unsaved !== null) {
      const { reason, isCut } = unsaved;
      const name = nameOf(figure!);
      setText(
        elementIn(root, "#unsaved p"),
        isCut
          ? `The new cut of ${name} is not saved: ${reason}`
          : `${name} is not saved: ${reason}`,
      );
      setButton(again, {
        label: isSaving ? "Saving…" : "Save it again",
        ...{ isBusy: isSaving, isDisabled: isSaving },
      });
    }
    // It is gone while it saves, and the keyboard focus with it.
    isAgainPressed ||= isHeld && (!isUnsaved || again.disabled);
    if (isAgainPressed && !isBusy && !isSaving) {
      isAgainPressed = false;
      const next = isUnsaved ? again : button("#figure");
      if (isHeld || root.activeElement === root.body) next.focus();
    }
  }
  function drawPage(state: SkeletonPageState): void {
    const { figure, isBusy, trouble, isKept, skeleton, guess, selected } =
      state;
    root.body.toggleAttribute("data-busy", isBusy);
    const all = characters();
    const entry = all.entries?.find(
      ({ libraryId }) => libraryId === figure?.libraryId,
    );
    panel.draw(all);
    setText(
      button("#figure"),
      figure === null ? "Choose a figure" : nameOf(figure),
    );
    drawRename(entry);
    drawUnsaved(state);
    const { saving } = mending();
    // A new cut that is saved behind another figure. What went wrong is still
    // there after it.
    const cutLine =
      saving === null || isBusy ? "" : `Saving the new cut of ${saving.name}…`;
    const bad = cutLine ? "" : trouble || (isKept || isBusy ? "" : NOT_KEPT);
    setLine(
      elementIn(root, "#status"),
      bad ||
        cutLine ||
        (isBusy ? state.doing || "Getting the figure ready…" : ""),
    );
    const { classList } = elementIn(root, "#status");
    classList.toggle("bad", bad !== "");
    // That nothing is kept stays true: only what went wrong once can go away.
    classList.toggle("dismissable", bad !== "" && trouble !== "");
    button("#undo").disabled = state.past.length === 0;
    button("#redo").disabled = state.future.length === 0;
    button("#to-guess").disabled = skeleton === guess;
    button("#arrange").disabled = Object.keys(state.moved).length === 0;
    button("#see").setAttribute(
      "aria-label",
      isAllSeen(state) ? "Show the figure" : "Show everything",
    );
    slider.value = String(state.strength);
    drawPanel(panelOf(selected, skeleton, state.effects));
    drawingPanel.draw(figure, mending(), isBusy);
  }

  /** A finger that still drags lets go first: its next move would drag the
   *  point again. */
  function goBack(isRedo: boolean): void {
    fingers.letGo();
    dispatch(isRedo ? pageActions.redone() : pageActions.undone());
  }
  button("#undo").addEventListener("click", () => goBack(false));
  button("#redo").addEventListener("click", () => goBack(true));
  root.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const isPanel = getState().selected !== null;
    if (!sheets.closeTop()) {
      if (!isPanel) return;
      dispatch(pageActions.selected(null));
    }
    // Neither the browser nor a page around this one closes one more.
    event.preventDefault();
  });
  root.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || sheets.isAnyOpen()) return;
    const key = event.key.toLowerCase();
    const isRedo = key === "y" || (key === "z" && event.shiftKey);
    if (!isRedo && key !== "z") return;
    event.preventDefault();
    goBack(isRedo);
  });
  button("#see").addEventListener("click", () => {
    const state = getState();
    if (isAllSeen(state)) seeFigure(true);
    else dispatch(pageActions.viewed(viewOfAll(state)));
  });
  elementIn(root, "#status").addEventListener("click", ({ currentTarget }) => {
    // Other words can stand there first.
    const { classList } = currentTarget as Element;
    if (classList.contains("dismissable")) dispatch(pageActions.troubleRead());
  });
  button("#done").addEventListener("click", () =>
    dispatch(pageActions.selected(null)),
  );
  slider.addEventListener("input", () =>
    dispatch(pageActions.strengthSet(Number(slider.value))),
  );

  // ---- the sheets ----
  const copyButton = button("#copy");
  const copied = elementIn<HTMLTextAreaElement>(menu, "textarea");
  button("#more").addEventListener("click", () => {
    copyButton.textContent = "Copy the skeleton as JSON";
    copied.hidden = true;
    sheets.open(menu);
  });
  button("#to-guess").addEventListener("click", () => {
    dispatch(pageActions.guessTaken());
    menu.close();
  });
  button("#arrange").addEventListener("click", () => {
    dispatch(pageActions.arrangedAgain());
    menu.close();
  });
  copyButton.addEventListener("click", () => {
    const { skeleton } = getState();
    if (skeleton === null) return;
    const text = skeletonText(skeleton);
    const { clipboard } = navigator as Partial<Navigator>;
    void copyWithFeedback(
      copyButton,
      text,
      clipboard && ((t) => clipboard.writeText(t)),
      {
        busy: "Copying…",
        done: "Copied",
        failed: "This browser did not copy it. Take it from here:",
        onFailed() {
          copied.value = text;
          copied.hidden = false;
          copied.select();
        },
      },
    );
  });

  function rowOf(choice: FigureChoice): HTMLElement {
    const row = root.createElement("button");
    row.type = "button";
    row.className = "deed";
    row.textContent = choice.name;
    row.addEventListener("click", () => {
      sheets.closeAll();
      void figures.ask(choice);
    });
    return row;
  }
  elementIn(who, "#built-in").append(...BUILT_IN.map(rowOf));
  elementIn(who, "#drawn").append(...DRAWN.map(rowOf));
  button("#figure").addEventListener("click", () => panel.openList());

  // ---- what follows from a change ----
  let last: SkeletonPageState | null = null;
  let lastCharacters: CharactersState | null = null;
  let lastMending: MendingState | null = null;
  let isDrawn = false;
  function follow(): void {
    if (mending() !== lastMending) {
      lastMending = mending();
      isDrawn = false;
    }
    if (characters() !== lastCharacters) {
      lastCharacters = characters();
      isDrawn = false;
    }
    const state = getState();
    if (state === last) return;
    const { figure, skeleton, before, strength, moved } = state;
    let isKept = state.isKept;
    if (figure !== null && skeleton !== null && before === null) {
      const isNew = skeleton !== last?.skeleton || last.before !== null;
      if (isNew && figure === last?.figure) {
        const own = skeleton === state.guess ? null : skeleton;
        // The guess is made again, so nothing is lost with it.
        isKept = pictures.keep(figure.key, own) || own === null;
      }
    }
    if (last && (moved !== last.moved || strength !== last.strength)) {
      keepPage(storage, { moved, strength });
    }
    last = state;
    isDrawn = false;
    if (isKept !== state.isKept) dispatch(pageActions.keepingTried(isKept));
  }
  store.subscribe(follow);

  /** What the last picture of the stage was drawn for. */
  let seen: Pick<
    SkeletonPageState,
    "view" | "size" | "moved" | "selected"
  > | null = null;
  function frame(): void {
    requestAnimationFrame(frame);
    const { skeleton, strength, before } = getState();
    if (builder !== null && skeleton !== null) {
      builder.want(skeleton, strength, before !== null);
      const began = performance.now();
      const built = builder.work(WORK_MS);
      if (built !== null) {
        stage.wear(built);
        ({ player } = built);
        ({ below } = built.geometry.skin);
        buildMs = performance.now() - began;
        isDrawn = false;
        seen = null;
      }
    }
    const state = getState();
    const places = placesOf(state);
    const { view, size, moved, selected } = state;
    if (!isDrawn) {
      isDrawn = true;
      drawPage(state);
      const isHeld = held?.is === "point";
      const aside = asideOf(state);
      const { figure } = state;
      const checks = figure
        ? drawingChecks(figure, mending().picture)
        : new Map<number, never>();
      overlay.draw({ state, free, places, aside, below, isHeld, checks });
    }
    // The copies stand still while a figure is made ready: a browser writes the
    // pictures of a save only when it is idle, which it hardly is while they
    // move, and each of a dozen would wait for a second.
    const isSeen =
      view === seen?.view &&
      size === seen.size &&
      moved === seen.moved &&
      selected === seen.selected;
    const { isMarking, saving } = mending();
    if ((state.isBusy || isMarking || saving !== null) && isSeen) return;
    seen = { view, size, moved, selected };
    cost = stage.frame({
      ...{ view, size, places },
      chosen: selected?.is === "copy" ? selected.id : null,
      isTurning: held?.is === "knob",
    });
  }

  const onPage = ({ x, y }: Place): Place => {
    const { left, top } = host.getBoundingClientRect();
    return { x: x + left, y: y + top };
  };
  const probe: SkeletonProbe = {
    state: getState,
    pointAt: (name) => onPage(overlay.points().get(name)!),
    copyAt(id) {
      const { view, size } = getState();
      const { x, y } = placesOf(getState())[id];
      return onPage(toScreen(view, size, { x, y: y + 0.5 }));
    },
    knobAt() {
      const { selected } = getState();
      const at = selected?.is === "copy" ? knobAt(selected.id) : null;
      return at && onPage(at);
    },
    drawingAt(index) {
      const state = getState();
      const { view, size, figure } = state;
      const i = figure!.drawings.findIndex((one) => one.index === index);
      const { x, y } = asideOf(state)[i]!;
      return onPage(toScreen(view, size, { x, y: y + 0.15 }));
    },
    cost: () => cost,
    momentOf: (id, second) => player?.(id, second, 0).moment ?? null,
    buildMs: () => buildMs,
    drawings() {
      const { figure } = getState();
      return {
        count: figure?.drawings.length ?? 0,
        own: Object.fromEntries(
          ACTS.map((id) => {
            const one = figure?.own.find((other) => other.id === id);
            const is = !one ? "missing" : one.isBent ? "bent" : "as it is";
            return [id, { is, share: one?.share ?? null }];
          }),
        ) as ReturnType<SkeletonProbe["drawings"]>["own"],
      };
    },
    isReady: () =>
      isMeasured && builder?.isDone() === true && !getState().isBusy,
  };
  Object.assign(root.defaultView!, { __skeleton: probe });

  fit();
  frame();
  void shelf.refresh();
  const page = root.defaultView!;
  const { isInEditor, isNew } = makerAsked(page.location.search);
  elementIn(root, "#to-editor").hidden = isInEditor;
  elementIn(root, "#in-editor").hidden = !isInEditor;
  offerEndOfWork(page, endWork);
  /** The newest character of this device, or else a built-in one. */
  const newest = isNew ? Promise.resolve([]) : savedFigures();
  void figures.begin(newest, BUILT_IN[0]!);
  if (isNew) panel.openNew();
  // The editor asks without `start=new` for "Rename or delete characters".
  else if (isInEditor) panel.openList();
}
