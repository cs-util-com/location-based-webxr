/**
 * The sheet of one drawing, with the sliders of the cut while the picture is
 * open, and the sheet "How it talks".
 *
 * Sidecar: `drawing-panel.ts.md`.
 */

import { createCutControls } from "../../characters/cut-controls";
import type { CutChoice } from "../../characters/cut-settings";
import {
  canvasOf,
  drawFeet,
  drawFigure,
  drawWhole,
  talkIndex,
} from "../../characters/maker-preview";
import { busy } from "../../characters/busy-and-undo";
import type { RgbaImage } from "../../characters/rgba-image";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import {
  createTalkChoice,
  type TalkChoice,
} from "../../characters/talk-choice";
import { edgesOf, pixelsOf } from "../../theater/library-sheet";
import {
  elementIn,
  setLine,
  setText,
  whenChanged,
} from "../../theater/page-elements";
import { createBackdropChoice, type Ground } from "./backdrop-choice";
import { drawingChecks, whyItStays } from "./drawing-checks";
import type { MendingState } from "./mending-slice";
import type { PageSheets } from "./page-sheets";
import type { ShownFigure } from "./skeleton-slice";

export interface DrawingPanel {
  open(index: number): void;
  /** `isBusy`: a figure is being fetched or saved. */
  draw(
    figure: ShownFigure | null,
    mending: MendingState,
    isBusy: boolean,
  ): void;
}

const IS_OUT =
  "Left out: no play shows it, and a file of this character does not have it.";

/** The drawing without the air around it. */
function cropped(image: RgbaImage): HTMLCanvasElement {
  const whole = canvasOf(image);
  const { left, top, right, bottom } = edgesOf(pixelsOf(whole));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, right - left);
  canvas.height = Math.max(1, bottom - top);
  canvas.getContext("2d")?.drawImage(whole, -left, -top);
  return canvas;
}

/** Drawing `index` as it was cut last. */
function ofCut(
  { frames, steadyFrames, bottom, actions }: SheetAnalysis,
  talk: TalkChoice,
  index: number,
): RgbaImage | undefined {
  const upper = talk === "steady" ? steadyFrames : frames;
  const rows = [
    ...upper,
    ...(bottom?.frames ?? []),
    ...(actions?.frames ?? []),
  ];
  return rows[index];
}

export function createDrawingPanel(
  root: Document,
  {
    sheets,
    opened,
    pictureOf,
    cutOf,
    mark,
    cutMoved,
    talkChosen,
    groundChosen,
    left,
    isFree,
  }: {
    readonly sheets: PageSheets;
    /** `null`: it was closed. */
    readonly opened: (index: number | null) => void;
    /** A drawing as it is on the canvas. */
    readonly pictureOf: (index: number) => HTMLCanvasElement | undefined;
    /** The last good cut of the open picture. */
    readonly cutOf: () => SheetAnalysis | null;
    readonly mark: (index: number, isOut: boolean) => Promise<void>;
    readonly cutMoved: (cut: CutChoice) => void;
    readonly talkChosen: (talk: TalkChoice) => void;
    readonly groundChosen: (ground: Ground) => void;
    /** The two sheets are closed. */
    readonly left: () => void;
    /** Whether a cut can be changed now. Says why not. */
    readonly isFree: () => boolean;
  },
): DrawingPanel {
  const sheet = elementIn<HTMLDialogElement>(root, "#drawing");
  const talkSheet = elementIn<HTMLDialogElement>(root, "#talk");
  const talkDeed = elementIn<HTMLButtonElement>(root, "#how-it-talks");
  const large = elementIn<HTMLCanvasElement>(sheet, "#large");
  const feet = (["dark", "light"] as const).map((kind) => ({
    kind,
    canvas: elementIn<HTMLCanvasElement>(sheet, `#feet-${kind}`),
  }));
  const deed = elementIn<HTMLButtonElement>(sheet, "#leave-out");
  const adjust = elementIn<HTMLDetailsElement>(sheet, "#adjust");
  const noPicture = elementIn(sheet, "#no-picture");
  const controls = createCutControls(
    elementIn(sheet, "#cut-controls"),
    cutMoved,
  );
  const showGround = ["#drawing-ground", "#talk-ground"].map((id) =>
    createBackdropChoice(elementIn(root, id), groundChosen),
  );
  let ground: Ground = "split";
  let shown: { readonly index: number; readonly isOut: boolean } | null = null;

  for (const one of [sheet, talkSheet]) {
    one.addEventListener("close", () => {
      // A browser says so a moment later. What is moved in a sheet that was
      // opened since is saved when that one closes.
      if (sheet.open || talkSheet.open) return;
      opened(null);
      left();
    });
  }
  deed.addEventListener("click", () => {
    if (shown === null) return;
    const { index, isOut } = shown;
    const words = isOut ? "Taking it in…" : "Leaving it out…";
    void busy(deed, words, () => mark(index, !isOut)).then(drawDeed);
  });
  function drawDeed(): void {
    if (deed.ariaBusy === "true" || shown === null) return;
    setText(deed, shown.isOut ? "Take it in again" : "Leave it out");
  }

  const drawPicture = whenChanged(
    ({
      index,
      talk,
      ground: behind,
    }: {
      readonly figure: string;
      readonly index: number;
      readonly version: number;
      readonly talk: TalkChoice | null;
      readonly ground: Ground;
    }) => {
      const cut = talk && cutOf();
      const image = cut ? ofCut(cut, talk, index) : undefined;
      const picture = image ? cropped(image) : pictureOf(index);
      if (picture) drawWhole(large, picture, behind);
      const whole = image ? canvasOf(image) : null;
      for (const { kind, canvas } of feet) drawFeet(canvas, whole, kind);
    },
  );

  // ---- how it talks ----
  let frames: Readonly<Record<TalkChoice, HTMLCanvasElement[]>> | null = null;
  let talking: ReturnType<typeof createTalkChoice> | null = null;
  const buildTalk = whenChanged(
    ({
      check,
    }: { readonly check: Parameters<typeof createTalkChoice>[1] | null } & {
      readonly id: number | null;
      readonly version: number | null;
    }) => {
      frames = null;
      talking =
        check &&
        createTalkChoice(
          elementIn(talkSheet, "#talk-choice"),
          check,
          talkChosen,
        );
    },
  );
  let last = -1;
  function animate(ms: number): void {
    if (!talkSheet.open || talking === null) return;
    requestAnimationFrame(animate);
    const now = talkIndex(ms);
    if (now === last) return;
    last = now;
    for (const way of ["drawn", "steady"] as const) {
      drawFigure(talking.canvases[way], frames![way][now] ?? null, ground);
    }
  }
  talkDeed.addEventListener("click", () => {
    const cut = cutOf();
    if (cut === null || !isFree()) return;
    frames ??= {
      drawn: cut.frames.map(canvasOf),
      steady: cut.steadyFrames.map(canvasOf),
    };
    sheets.closeAll();
    sheets.open(talkSheet);
    last = -1;
    requestAnimationFrame(animate);
  });

  /** `picture`: the one that can be cut in another way. */
  function drawOne(
    figure: ShownFigure,
    index: number,
    picture: MendingState["picture"],
  ): void {
    const drawing = figure.drawings.find((one) => one.index === index);
    if (drawing === undefined) {
      // Another cut can find fewer of them.
      sheet.close();
      return;
    }
    shown = { index, isOut: drawing.isOut === true };
    setText(elementIn(sheet, "h2"), drawing.name);
    sheet.toggleAttribute("data-out", shown.isOut);
    const check = drawingChecks(figure, picture).get(index);
    setLine(elementIn(sheet, "#drawing-check"), check?.long ?? "");
    const why = whyItStays(index, figure.libraryId !== undefined);
    setLine(elementIn(sheet, "#why-it-stays"), why);
    setLine(elementIn(sheet, "#is-out"), shown.isOut ? IS_OUT : "");
    deed.hidden = why !== "";
    drawDeed();
    adjust.hidden = picture === null;
    noPicture.hidden = picture !== null || figure.libraryId === undefined;
    if (picture !== null) {
      controls.show(picture.cut);
      controls.tell(picture.line);
    }
    drawPicture({
      ...{ figure: figure.key, index, version: picture?.version ?? 0 },
      talk: picture?.talk ?? null,
      ground,
    });
  }

  return {
    open(index) {
      opened(index);
      adjust.open = false;
      sheet.scrollTop = 0;
      sheets.open(sheet);
    },
    draw(figure, mending, isBusy) {
      const { drawing, picture, saving } = mending;
      if (mending.ground !== ground) last = -1;
      ({ ground } = mending);
      for (const show of showGround) show(ground);
      const canCut = figure?.libraryId !== undefined && picture !== null;
      talkDeed.hidden = !canCut;
      // During a save it says why it does not open.
      talkDeed.disabled = isBusy && saving === null;
      buildTalk({
        ...{ id: picture?.id ?? null, version: picture?.version ?? null },
        check: picture?.check ?? null,
      });
      if (picture) talking?.show(picture.talk);
      if (drawing !== null && figure !== null) {
        drawOne(figure, drawing, canCut ? picture : null);
      }
    },
  };
}
