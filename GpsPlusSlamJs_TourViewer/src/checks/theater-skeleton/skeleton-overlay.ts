/**
 * What is drawn over the canvas in the page's own elements, always as large on
 * the screen: the lines and points of the skeleton, their names, and what the
 * copies are called.
 *
 * Sidecar: `skeleton-overlay.ts.md`.
 */

import { POSES, type PoseId } from "../../theater/figure-poses";
import {
  HELD_POINTS,
  HELD_THICK,
  isUnsure,
  LIMB_POINTS,
  LIMBS,
  POINTS,
  SIDES,
  spotsOf,
  type LimbName,
  type PointName,
  type Spot,
  type SpotName,
} from "../../theater/skeleton";
import { toScreen, type Box, type Place } from "./canvas-view";
import { DRAWING, type CopyPlace } from "./copy-places";
import type { ShownDrawing } from "./figure-drawings";
import { NAMES, placeNames, type PlacedName } from "./name-places";
import type { SkeletonPageState } from "./skeleton-slice";
import { nameOf, OTHER_STANCE, spokenNameOf } from "./skeleton-words";

/** Pixels. */
const RADIUS = { point: 7, chosen: 10, held: 15 } as const;
/** Lines of the middle: no arm and no leg. */
const MIDDLE: readonly (readonly PointName[])[] = [
  ["crown", "neck", "hips"],
  ["shoulderR", "neck", "shoulderL"],
  ["hipR", "hips", "hipL"],
];
const ALL: readonly SpotName[] = [...POINTS, ...HELD_POINTS];
const SVG = "http://www.w3.org/2000/svg";

/** A figure that is less high on the screen has no names at its points: the
 *  fifteen would cover the copies and drawings around it. */
const NAMED_PX = 105;

/** On which side of the figure a name stands: its own right is on the left of
 *  the picture. Two of the middle ones go where fewer are. */
const sideOf = (name: SpotName): "left" | "right" =>
  name.endsWith("R") || name === "crown" ? "left" : "right";
const colourOf = (name: SpotName | LimbName): string =>
  name.endsWith("R") ? "right" : name.endsWith("L") ? "left" : "middle";

interface OverlayFrame {
  readonly state: SkeletonPageState;
  /** Of the whole screen, what no panel covers. */
  readonly free: Box;
  readonly places: Readonly<Record<PoseId, CopyPlace>>;
  /** Where the feet of the drawings are. */
  readonly aside: readonly Place[];
  /** How far the picture's lower edge is below the ground, part of its
   *  height. */
  readonly below: number;
  readonly isHeld: boolean;
  /** What is wrong with a drawing, by its number. */
  readonly checks: ReadonlyMap<number, { readonly short: string }>;
}

export interface SkeletonOverlay {
  /** The drawings of another figure. */
  show(drawings: readonly ShownDrawing[]): void;
  /** Which drawing of the sheet is there, its number. */
  readonly drawingAt: (at: Place) => number | null;
  draw(frame: OverlayFrame): void;
  /** Where the points and names were drawn last. */
  readonly points: () => ReadonlyMap<SpotName, Place>;
  readonly nameAt: (at: Place) => SpotName | null;
  /** The widest name on each side, pixels. */
  readonly widest: () => Readonly<Record<"left" | "right", number>>;
}

/** Where a spot of a skeleton is on the canvas. */
const spotPlace = ([x, y]: Spot, below: number): Place => ({
  x,
  y: 1 - y - below,
});

/** So far under the feet of a copy one line of its own name goes, heights of
 *  the figure. */
const COPY_NAME = 0.14;
/** No finger hits less, pixels. */
const TARGET = 44;

/** `onName`, `onDrawing`: one was chosen with the keyboard. */
export function createSkeletonOverlay(
  host: HTMLElement,
  onName: (name: SpotName) => void,
  onDrawing: (index: number) => void,
): SkeletonOverlay {
  const page = host.ownerDocument;
  const svg = page.createElementNS(SVG, "svg");
  svg.setAttribute("aria-hidden", "true");
  const make = (tag: string, name: string): SVGElement => {
    const one = page.createElementNS(SVG, tag);
    one.setAttribute("class", name);
    svg.append(one);
    return one;
  };
  // The area of a held thing, as faint as a shadow.
  const bands = SIDES.map((side) => ({ side, area: make("polygon", "band") }));
  const threads = new Map(ALL.map((p) => [p, make("line", "thread")]));
  const lines = [
    ...MIDDLE.map((names) => ({ limb: null, names })),
    ...LIMBS.map((limb) => ({ limb, names: LIMB_POINTS[limb] })),
  ].map((one) => ({
    ...one,
    under: make("polyline", "bone under"),
    over: make("polyline", "bone"),
  }));
  const spots = new Map(ALL.map((p) => [p, make("circle", "spot")]));
  host.append(svg);

  const names = new Map(
    ALL.map((name) => {
      const button = page.createElement("button");
      button.type = "button";
      button.className = "name";
      button.dataset["point"] = name;
      button.dataset["colour"] = colourOf(name);
      button.textContent = nameOf(name);
      button.ariaLabel = spokenNameOf(name);
      // A finger is heard by the canvas, which knows whether it pans.
      button.addEventListener("click", ({ detail }) => {
        if (detail === 0) onName(name);
      });
      host.append(button);
      return [name, button];
    }),
  );
  const captions = new Map(
    POSES.map(({ id, name }) => {
      const caption = page.createElement("p");
      caption.className = "caption";
      caption.dataset["copy"] = id;
      caption.textContent = name;
      host.append(caption);
      return [id, caption];
    }),
  );
  /** Under everything else, that of the copies included. */
  let pictures: readonly {
    readonly drawing: ShownDrawing;
    readonly caption: HTMLButtonElement;
  }[] = [];
  /** The middle of each of them, and half of the room it has. */
  let cells: readonly (Place & {
    readonly index: number;
    readonly halfWide: number;
    readonly halfHigh: number;
  })[] = [];

  const widths = new Map(
    [...names].map(([name, button]) => [
      name,
      // Room for the mark of an unsure one.
      Math.ceil(button.getBoundingClientRect().width) + 10,
    ]),
  );
  const at = new Map<SpotName, Place>();
  let placed: readonly PlacedName<SpotName>[] = [];

  const set = (
    element: Element,
    attributes: Readonly<Record<string, string | number>>,
  ): void => {
    for (const [key, value] of Object.entries(attributes)) {
      element.setAttribute(key, String(value));
    }
  };
  const move = (
    element: HTMLElement,
    x: number,
    y: number,
    then = "",
  ): void => {
    element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${then}`;
  };

  /** The name under the drawing at place `i`. */
  function newCaption(i: number): HTMLButtonElement {
    const caption = page.createElement("button");
    caption.type = "button";
    caption.className = "caption drawing-name";
    caption.setAttribute("aria-haspopup", "dialog");
    caption.addEventListener("click", ({ detail }) => {
      if (detail === 0) onDrawing(pictures[i]!.drawing.index);
    });
    return caption;
  }

  return {
    show(drawings) {
      const before = pictures;
      for (const { drawing, caption } of before.slice(drawings.length)) {
        drawing.picture.remove();
        caption.remove();
      }
      // The names stay in the page: the keyboard focus is at one of them, or
      // comes back to it when the sheet of its drawing closes.
      pictures = drawings.map((drawing, i) => {
        const old = before[i];
        old?.drawing.picture.replaceWith(drawing.picture);
        const caption = old?.caption ?? newCaption(i);
        caption.textContent = drawing.name;
        return { drawing, caption };
      });
      const added = pictures
        .slice(before.length)
        .flatMap(({ drawing, caption }) => [drawing.picture, caption]);
      const last = before.at(-1)?.caption;
      if (last) last.after(...added);
      else host.prepend(...added);
    },
    draw({ state, free, places, aside, below, isHeld, checks }) {
      const { skeleton, figure, view, size, selected } = state;
      host.toggleAttribute("data-empty", skeleton === null);
      // The ring of a copy beside the figure lies under the names.
      host.toggleAttribute("data-copy", selected?.is === "copy");
      host.style.setProperty(
        "--caption",
        `${Math.min(13, Math.max(8, view.px / 14)).toFixed(1)}px`,
      );
      host.style.setProperty(
        "--caption-wide",
        `${Math.max(48, 0.6 * view.px).toFixed(0)}px`,
      );
      if (skeleton === null || figure === null) return;
      at.clear();
      for (const [name, spot] of spotsOf(skeleton)) {
        at.set(name, toScreen(view, size, spotPlace(spot, below)));
      }
      for (const { side, area } of bands) {
        const corners = (["end", "tip", "side"] as const).map((part) =>
          at.get(`${part}${side}`),
        );
        const isShown = corners.every((corner) => corner !== undefined);
        area.toggleAttribute("hidden", !isShown);
        if (!isShown) continue;
        set(area, {
          points: corners.map(({ x, y }) => `${x},${y}`).join(" "),
          "stroke-width": 2 * HELD_THICK * view.px,
          "data-colour": colourOf(`arm${side}`),
        });
      }
      const chosen = selected?.is === "point" ? selected.name : null;
      const limb = selected?.is === "limb" ? selected.name : null;
      for (const line of lines) {
        const points = line.names
          .map((name) => `${at.get(name)!.x},${at.get(name)!.y}`)
          .join(" ");
        const isStill = line.limb && !skeleton.limbs[line.limb].swings;
        set(line.under, { points });
        set(line.over, {
          points,
          "data-colour": line.limb ? colourOf(line.limb) : "middle",
          "data-still": String(isStill === true),
          "data-chosen": String(line.limb !== null && line.limb === limb),
        });
      }
      for (const [name, spot] of spots) {
        const place = at.get(name);
        spot.toggleAttribute("hidden", place === undefined);
        if (place === undefined) continue;
        const { x, y } = place;
        const isChosen = name === chosen;
        set(spot, {
          ...{ cx: x, cy: y },
          r: isChosen ? (isHeld ? RADIUS.held : RADIUS.chosen) : RADIUS.point,
          "data-colour": colourOf(name),
          "data-chosen": String(isChosen),
          "data-held": String(isChosen && isHeld),
          "data-unsure": String(isUnsure(skeleton, name)),
        });
      }

      const corner = (x: number, y: number): Place =>
        toScreen(view, size, { x, y });
      const around = (
        { x, y }: Place,
        half: number,
        up: number,
        down: number,
      ): Box => {
        const from = corner(x - half, y + up);
        const to = corner(x + half, y - down);
        return { left: from.x, top: from.y, right: to.x, bottom: to.y };
      };
      const [upper, lower] = [
        corner(-figure.aspect / 2, 1 - below),
        corner(figure.aspect / 2, -below),
      ];
      placed = placeNames(
        [...at]
          .filter(([name]) => view.px >= NAMED_PX || name === chosen)
          .map(([name, place]) => ({
            name,
            at: place,
            side: sideOf(name),
            width: widths.get(name)!,
          })),
        { left: upper.x, top: upper.y, right: lower.x, bottom: lower.y },
        free,
        [
          ...Object.values(places).map((place) =>
            around(place, figure.aspect / 2, 1 - below, COPY_NAME),
          ),
          ...aside.map((place) =>
            // A fifth of its room is under its feet, for its name.
            around(
              place,
              DRAWING.wide / 2,
              0.8 * DRAWING.high,
              0.2 * DRAWING.high,
            ),
          ),
        ],
        chosen,
      );
      const shown = new Map(placed.map((one) => [one.name, one]));
      for (const [name, button] of names) {
        const place = shown.get(name);
        const thread = threads.get(name)!;
        button.hidden = place === undefined;
        thread.toggleAttribute("hidden", place === undefined);
        if (place === undefined) continue;
        move(button, place.left, place.top);
        button.style.width = `${widths.get(name)!}px`;
        button.dataset["side"] = sideOf(name);
        button.setAttribute("aria-pressed", String(name === chosen));
        button.dataset["unsure"] = String(isUnsure(skeleton, name));
        const to = at.get(name)!;
        set(thread, {
          ...{ x1: place.from.x, y1: place.from.y, x2: to.x, y2: to.y },
          "data-chosen": String(name === chosen),
        });
      }
      cells = pictures.map(({ drawing: { index } }, i) => {
        const { x, y } = toScreen(view, size, aside[i]!);
        const high = DRAWING.high * view.px;
        return {
          // A fifth of the room is the name's, under the feet.
          ...{ index, x, y: y - 0.3 * high },
          halfWide: Math.max(TARGET, DRAWING.wide * view.px) / 2,
          halfHigh: Math.max(TARGET, high) / 2,
        };
      });
      pictures.forEach(({ drawing, caption }, i) => {
        const { picture, wide, high, index } = drawing;
        const isOut = figure.drawings[i]?.isOut === true;
        picture.toggleAttribute("data-out", isOut);
        caption.toggleAttribute("data-out", isOut);
        caption.dataset["note"] = isOut
          ? "left out"
          : (checks.get(index)?.short ?? "");
        const feet = toScreen(view, size, aside[i]!);
        const px = DRAWING.scale * view.px;
        move(
          picture,
          feet.x - (wide * px) / 2,
          feet.y - high * px,
          ` scale(${((wide * px) / picture.width).toFixed(4)})`,
        );
        move(caption, feet.x, feet.y + 0.02 * view.px, " translateX(-50%)");
      });
      for (const [id, caption] of captions) {
        const isOther = figure.own.some((one) => one.id === id && !one.isBent);
        caption.dataset["other"] = isOther ? OTHER_STANCE : "";
        const feet = toScreen(view, size, places[id]);
        caption.dataset["chosen"] = String(
          selected?.is === "copy" && selected.id === id,
        );
        // It is as wide as its words, and stands under the middle.
        move(caption, feet.x, feet.y + 0.07 * view.px, " translateX(-50%)");
      }
    },
    points: () => at,
    drawingAt({ x, y }) {
      const near = cells
        .filter(
          (one) =>
            Math.abs(one.x - x) <= one.halfWide &&
            Math.abs(one.y - y) <= one.halfHigh,
        )
        .map((one) => ({ ...one, far: Math.hypot(one.x - x, one.y - y) }))
        .sort((a, b) => a.far - b.far);
      return near[0]?.index ?? null;
    },
    nameAt: ({ x, y }) =>
      placed.find(
        ({ name, left, top }) =>
          x >= left &&
          x <= left + widths.get(name)! &&
          y >= top &&
          y <= top + NAMES.height,
      )?.name ?? null,
    widest() {
      const of = (side: "left" | "right"): number =>
        Math.max(
          ...[...widths].flatMap(([name, width]) =>
            sideOf(name) === side ? [width] : [],
          ),
        );
      return { left: of("left"), right: of("right") };
    },
  };
}
