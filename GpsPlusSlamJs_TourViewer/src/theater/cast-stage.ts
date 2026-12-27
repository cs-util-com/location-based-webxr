/**
 * Draws figures side by side, all to one scale, with their names below.
 *
 * Sidecar: `cast-stage.ts.md`.
 */

import { scaleOf } from "./cast-fit";
import type { CastFigure } from "./cast-view";
import { setText } from "./page-elements";
import type { ShowPicture } from "./scene-picture";

interface StageOptions {
  readonly show: ShowPicture;
  /** What a tap on one does; none: they are only looked at. */
  readonly onTap?: (actorId: string) => void;
}

export interface CastStage {
  draw(all: readonly CastFigure[]): void;
  /** Puts the focus on this one; gives whether it stands here. */
  focus(actorId: string): boolean;
  /** The next `draw` asks again for each picture that could not be had. */
  retry(): void;
  /** One of them is so tall for now, metres. */
  resize(actorId: string, tallM: number): void;
}

interface Place {
  readonly box: HTMLElement;
  readonly image: HTMLImageElement;
  readonly name: HTMLElement;
  readonly note: HTMLElement;
  /** What the picture was made of. */
  look: string;
  /** That one could not be had. */
  isMissing: boolean;
  tallM: number;
}

/** Beside each of them, and the least width for a name, px. */
const GAP = 8;
const LEAST = 56;

/** Draws into `root`, which is as large as the stage may be, and is drawn
 *  again when that changes. */
export function createCastStage(
  root: HTMLElement,
  { show, onTap }: StageOptions,
): CastStage {
  const doc = root.ownerDocument;
  const places = new Map<string, Place>();

  function make(actorId: string): Place {
    const box = doc.createElement(onTap ? "button" : "div");
    if (onTap) {
      (box as HTMLButtonElement).type = "button";
      box.addEventListener("click", () => onTap(actorId));
    }
    box.className = "stands";
    const image = doc.createElement("img");
    image.alt = "";
    image.draggable = false;
    image.addEventListener("load", fit);
    const name = doc.createElement("span");
    const note = doc.createElement("small");
    box.append(image, name, note);
    return { box, image, name, note, look: "", isMissing: false, tallM: 0 };
  }

  function fit(): void {
    const all = [...places.values()];
    const [first] = all;
    if (first === undefined || root.clientHeight === 0) return;
    root.style.removeProperty("--names");
    const names = Math.max(...all.map(({ name }) => name.offsetHeight));
    root.style.setProperty("--names", `${names}px`);
    const labels = all.map(({ name, note }) =>
      note.hidden ? name.offsetHeight : name.offsetHeight + note.offsetHeight,
    );
    const { paddingTop, paddingBottom, paddingLeft, paddingRight } =
      getComputedStyle(root);
    const px = (length: string): number => Number.parseFloat(length) || 0;
    const k = scaleOf(
      all.map(({ tallM, image }) => ({
        tallM,
        // Until it is there somebody as slim as most people.
        ratio: image.naturalHeight
          ? image.naturalWidth / image.naturalHeight
          : 0.42,
      })),
      {
        wide: root.clientWidth - px(paddingLeft) - px(paddingRight),
        high:
          root.clientHeight -
          px(paddingTop) -
          px(paddingBottom) -
          Math.max(...labels),
        ...{ gap: GAP, least: LEAST },
      },
    );
    for (const { image, tallM } of all) image.style.height = `${tallM * k}px`;
  }
  // A test's browser has none.
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(fit).observe(root);
  }

  return {
    draw(all) {
      const wanted = new Set(all.map((one) => one.actorId));
      for (const [actorId, { box }] of places) {
        if (wanted.has(actorId)) continue;
        box.remove();
        places.delete(actorId);
      }
      all.forEach((one, i) => {
        const { actorId, libraryId, own, name, note, tallM } = one;
        const place = places.get(actorId) ?? make(actorId);
        places.set(actorId, place);
        setText(place.name, name);
        setText(place.note, note);
        place.note.hidden = note === "";
        place.tallM = tallM;
        // Its height and its neck change no picture. One whose picture is lost is
        // drawn with its name.
        const look = JSON.stringify([
          ...[libraryId, own?.name, own?.figure?.figureId],
        ]);
        if (place.look !== look) {
          place.look = look;
          place.isMissing = false;
          void show(place.image, { libraryId, ...(own && { own }) }).then(
            (isRight) => {
              if (place.look === look) place.isMissing = !isRight;
            },
          );
        }
        if (root.children[i] !== place.box) {
          root.insertBefore(place.box, root.children[i] ?? null);
        }
      });
      fit();
    },
    focus(actorId) {
      const place = places.get(actorId);
      place?.box.focus({ preventScroll: true });
      return place !== undefined;
    },
    retry() {
      for (const place of places.values()) {
        if (place.isMissing) place.look = "";
      }
    },
    resize(actorId, tallM) {
      const place = places.get(actorId);
      if (place === undefined) return;
      place.tallM = tallM;
      fit();
    },
  };
}
