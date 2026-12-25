/**
 * The place the docked panels will take, kept free around the 3D view
 * while the docking library loads: the view already stands where it will
 * stand docked, so nothing moves when the panels appear. A load that takes
 * a while is said there in a quiet line. Where the library
 * did not load, the notice that says so stands in that place, with a
 * button that reloads the page.
 *
 * @see dock-place.ts.md
 */
import {
  dockWidths,
  phoneGroupPx,
  type DockPanelId,
  type PhoneShape,
} from "./dock-layout.js";
import { railPx } from "./dock-rail.js";
import {
  dockFormFactor,
  dockSaveKey,
  keptAtSize,
  readSavedDock,
  type DockFormFactor,
  type SavedDock,
} from "./dock-save.js";

/** Said where the panels would be when they cannot be shown. */
export const PANELS_FAILED =
  "The panels could not be loaded. Please reload the page.";

/** Said quietly where the panels will be while they take long to load. */
export const PANELS_LOADING = "Loading the panels";

/** How long the panels may take before that is said (ms): a normal load
 *  is over by then, and words that only flash up are noise. */
export const PANELS_SLOW_MS = 3000;

const SIDES = ["top", "right", "bottom", "left"] as const;
type Side = (typeof SIDES)[number];

/** What the panels take of the layout at each of its edges (px). */
export type DockPlace = Readonly<Record<Side, number>>;

const NONE: DockPlace = { top: 0, right: 0, bottom: 0, left: 0 };

/** The panels whose folds the page keeps (`foldedDocks`). */
type PlaceFolds = Readonly<
  Record<Extract<DockPanelId, "list" | "details">, boolean>
>;

export interface DockPlaceInput {
  readonly form: DockFormFactor;
  /** The layout's size (px). */
  readonly widthPx: number;
  readonly heightPx: number;
  /** The layout kept for this form factor, or null. */
  readonly kept: SavedDock | null;
  readonly folded: PlaceFolds;
  /** A folded group's rail (px). */
  readonly railPx: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

type GridNode = SavedDock["layout"]["grid"]["root"];

/** The box of the group showing panel `id` in a kept grid's `node`, which
 *  fills `box` and lays its children out `across` (side by side) or below
 *  each other; null when no group in it shows that panel. */
function boxOf(
  id: DockPanelId,
  node: GridNode,
  across: boolean,
  box: Box,
): Box | null {
  if (!Array.isArray(node.data)) {
    return (node.data.activeView ?? node.data.views[0]) === id ? box : null;
  }
  let at = across ? box.x : box.y;
  for (const child of node.data) {
    const size = child.visible === false ? 0 : (child.size ?? 0);
    const found = boxOf(
      id,
      child,
      !across,
      across ? { ...box, x: at, width: size } : { ...box, y: at, height: size },
    );
    if (found !== null) return found;
    at += size;
  }
  return null;
}

/** The edges the default layout's panels take: a desk's two columns, a
 *  phone's one group. */
function defaultPlace(input: Omit<DockPlaceInput, "kept">): DockPlace {
  const { form, folded } = input;
  if (form === "desk") {
    const w = dockWidths(input.widthPx);
    return {
      ...NONE,
      left: folded.list ? input.railPx : w.list,
      right: folded.details ? input.railPx : w.column,
    };
  }
  const shape: PhoneShape = form;
  const px =
    folded.list || folded.details
      ? input.railPx
      : phoneGroupPx(shape, input.widthPx, input.heightPx);
  return shape === "upright" ? { ...NONE, bottom: px } : { ...NONE, right: px };
}

/** The edges the docked panels will take: the kept layout's at the size it
 *  was kept at, else the default's. */
export function dockPlace(input: DockPlaceInput): DockPlace {
  const { kept, widthPx, heightPx } = input;
  if (kept === null || !keptAtSize(kept, widthPx, heightPx)) {
    return defaultPlace(input);
  }
  const { root, width, height, orientation } = kept.layout.grid;
  const find = (id: DockPanelId) =>
    boxOf(id, root, String(orientation) === "HORIZONTAL", {
      x: 0,
      y: 0,
      width,
      height,
    });
  const view = find("view");
  if (view === null) return defaultPlace(input);
  const px = (value: number) => Math.max(0, Math.round(value));
  // The details' column at the right edge, kept open, is a rail here when
  // the page has it folded; kept at rest, it opens to its width when not.
  const details = find("details");
  const rested = kept.folds.find((fold) => fold.resting === true)?.prevPx;
  let shut = 0;
  if (
    details !== null &&
    details.height === height &&
    details.x + details.width === width
  ) {
    if (input.folded.details) shut = Math.max(0, details.width - input.railPx);
    else if (rested !== undefined) shut = Math.min(0, details.width - rested);
  }
  return {
    top: px(view.y),
    right: px(width - view.x - view.width - shut),
    bottom: px(height - view.y - view.height),
    left: px(view.x),
  };
}

/** Where the notice and a slow load's line stand: the list's column at a
 *  desk, a phone's group. */
const NOTICE_AT = {
  desk: "left",
  sideways: "right",
  upright: "bottom",
} as const satisfies Record<DockFormFactor, Side>;

export interface DockPlaceDeps {
  /** The 3D view's box (`#view3d`): the place is written on it as
   *  `--s-place-top` to `--s-place-left` (`editor-shell.css`). */
  readonly box: HTMLElement;
  /** Where the docked layout is kept (`dock-save.ts`); null: nowhere. */
  readonly storage: Pick<Storage, "getItem"> | null;
  /** The notice's button was pressed. */
  readonly reload: () => void;
}

export interface DockPlaceHolder {
  /** Keeps the place free for the window as it is now, with the sides
   *  `folded`; after a failure, the notice's alone. A wait of
   *  `PANELS_SLOW_MS` is said. */
  wait(folded: PlaceFolds): void;
  /** The panels will not come: the notice in their place. */
  fail(): void;
  /** The panels stand in their place, or the view closed: nothing kept
   *  free, no notice. */
  clear(): void;
}

export function createDockPlace(deps: DockPlaceDeps): DockPlaceHolder {
  const { box } = deps;
  const area = document.createElement("div");
  area.className = "dock-place";
  let notice: HTMLElement | null = null;
  /** The slow load's line, empty (a live region that speaks once filled)
   *  until its wait is over; null while nothing loads. */
  let slow: { readonly line: HTMLElement; readonly timer: number } | null =
    null;

  const write = (place: DockPlace) => {
    for (const side of SIDES) {
      box.style.setProperty(`--s-place-${side}`, `${String(place[side])}px`);
    }
  };
  const form = () => dockFormFactor(window.innerWidth, window.innerHeight);
  const kept = (): SavedDock | null => {
    try {
      return readSavedDock(deps.storage?.getItem(dockSaveKey(form())) ?? null);
    } catch {
      return null;
    }
  };
  const input = (folded: PlaceFolds) => ({
    form: form(),
    widthPx: area.clientWidth || window.innerWidth,
    heightPx: area.clientHeight,
    folded,
    railPx: railPx(window.matchMedia?.("(pointer: coarse)").matches === true),
  });
  const layNotice = () => {
    if (notice === null) return;
    const at = NOTICE_AT[form()];
    notice.dataset["at"] = at;
    const place = defaultPlace(input({ list: false, details: false }));
    write({ ...NONE, [at]: place[at] });
  };

  const waitSlowly = () => {
    if (slow === null) {
      const line = document.createElement("p");
      line.className = "dock-loading";
      line.setAttribute("role", "status");
      area.append(line);
      const timer = window.setTimeout(() => {
        line.textContent = PANELS_LOADING;
      }, PANELS_SLOW_MS);
      slow = { line, timer };
    }
    slow.line.dataset["at"] = NOTICE_AT[form()];
  };
  const endSlow = () => {
    if (slow === null) return;
    window.clearTimeout(slow.timer);
    slow.line.remove();
    slow = null;
  };

  return {
    wait(folded) {
      if (!area.isConnected) box.append(area);
      if (notice !== null) {
        layNotice();
        return;
      }
      write(dockPlace({ ...input(folded), kept: kept() }));
      waitSlowly();
    },
    fail() {
      if (notice !== null) return;
      endSlow();
      if (!area.isConnected) box.append(area);
      notice = document.createElement("div");
      notice.className = "dock-failed";
      notice.setAttribute("role", "alert");
      const words = document.createElement("p");
      words.textContent = PANELS_FAILED;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn primary";
      button.textContent = "Reload the page";
      button.addEventListener("click", deps.reload);
      notice.append(words, button);
      area.append(notice);
      layNotice();
    },
    clear() {
      endSlow();
      notice?.remove();
      notice = null;
      area.remove();
      for (const side of SIDES) box.style.removeProperty(`--s-place-${side}`);
    },
  };
}
