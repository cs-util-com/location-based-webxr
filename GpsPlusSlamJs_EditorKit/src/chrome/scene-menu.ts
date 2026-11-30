/**
 * The 3D view's context menus: a right click (a long press on a touch
 * screen) on the scene, or on a row that names something in it, opens a
 * menu where the pointer was, of the app's items (their elements and
 * words). Each opening says what every item does now: a command to run,
 * or why it cannot (a line of its own under the item's label, and its
 * title); the Tour Viewer's ground menu offers "New station here" only
 * where its ground has loaded, its object menu Paste only with something
 * copied. A wheel over the view (a zoom) closes it: the spot it was
 * opened for is no longer under it; a wheel over the menu scrolls it.
 *
 * A menu by the WAI-ARIA pattern, as the bar's (`menu-button.ts`): the
 * focus goes to its first item on opening; the arrows walk the items
 * (disabled ones included, wrapping), Home and End jump to the ends;
 * Escape closes it with the focus back where it was opened from (and goes
 * no further), Tab closes it and lets the focus move on, a press outside
 * closes it. Its keys are its own: the page's key rules leave a
 * `[role="menu"]` alone (`key-target.ts`); a contextmenu event on it (a
 * right click, or the opening key's own) opens no browser menu over it.
 *
 * @see scene-menu.ts.md
 */
import { setItemDisabled } from "./menu-button.js";

/** A spot on the ground (degrees; its ellipsoidal height): what a
 *  ground menu's commands act at. */
export interface GroundPlace {
  readonly lat: number;
  readonly lon: number;
  readonly alt: number;
}

/** What one item does at this opening: its command (and a title saying
 *  what it would do), or why it cannot act. */
export type SceneMenuOffer =
  | { readonly run: () => void; readonly title?: string }
  | { readonly why: string };

export interface SceneMenu {
  /** Open at `point` (px from the view's top left) with one offer per
   *  item, in the items' order (an item past the offers is disabled,
   *  with no line). `returnFocus`: where the focus goes back after
   *  Escape or a choice, asked when the menu closes; none, or null then:
   *  the menu's own. */
  openAt(
    point: { x: number; y: number },
    offers: readonly SceneMenuOffer[],
    returnFocus?: () => HTMLElement | null,
  ): void;
  /** Close it from the app (what it acts on changed, the view went):
   *  the focus goes back as after Escape when the menu held it, so a
   *  keyboard user's focus never drops to the page's body; elsewhere it
   *  stays. */
  close(): void;
  isOpen(): boolean;
}

/** The menu's least distance from the view's edges (px). */
const EDGE_PX = 8;

export function createSceneMenu(deps: {
  /** The view's box, the menu's positioned parent. */
  readonly box: HTMLElement;
  readonly menu: HTMLElement;
  readonly items: readonly HTMLElement[];
  /** The menu's accessible name. */
  readonly label: string;
  /** Where the focus goes back when the menu closes by a key or a choice
   *  (unless the opening named another). */
  readonly returnFocus: HTMLElement;
}): SceneMenu {
  const { box, menu, items } = deps;
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", deps.label);
  menu.hidden = true;
  // The reason a disabled item gives, in its own line: part of its name,
  // and seen on a touch screen, where a title never shows.
  const lines = items.map((item) => {
    item.setAttribute("role", "menuitem");
    item.setAttribute("tabindex", "-1");
    const why = document.createElement("span");
    why.className = "why";
    why.hidden = true;
    item.append(why);
    return why;
  });
  /** Each item's command at this opening; null: none (disabled). */
  let commands: ((() => void) | null)[] = items.map(() => null);
  let focusBack: (() => HTMLElement | null) | undefined;

  const isOpen = (): boolean => !menu.hidden;

  /** A press outside the menu, or a wheel over the view but not over the
   *  menu (there it scrolls a menu taller than the view), closes it. */
  const onOutside = (event: Event): void => {
    if (event.target instanceof Node && menu.contains(event.target)) return;
    close(false);
  };

  function close(returnFocus: boolean): void {
    if (!isOpen()) return;
    menu.hidden = true;
    commands = items.map(() => null);
    document.removeEventListener("pointerdown", onOutside, true);
    box.removeEventListener("wheel", onOutside, true);
    if (returnFocus) (focusBack?.() ?? deps.returnFocus).focus();
  }

  items.forEach((item, i) => {
    item.addEventListener("click", () => {
      const run = commands[i] ?? null;
      if (run === null) return;
      close(true);
      run();
    });
  });
  // A right click on the menu, or the contextmenu event of the key that
  // opened it (the focus is on an item by then), opens no browser menu
  // over it.
  menu.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });
  menu.addEventListener("keydown", (event) => {
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      const count = items.length;
      items[((index % count) + count) % count]?.focus();
    };
    switch (event.key) {
      case "Escape":
        close(true);
        break;
      case "Tab":
        close(false);
        return;
      case "ArrowDown":
        go(at + 1);
        break;
      case "ArrowUp":
        go(at - 1);
        break;
      case "Home":
        go(0);
        break;
      case "End":
        go(items.length - 1);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  /** An item's command for `offer` (null: none), its line and title set. */
  const offerTo = (
    item: HTMLElement,
    line: HTMLElement,
    offer: SceneMenuOffer | undefined,
  ): (() => void) | null => {
    const run = offer !== undefined && "run" in offer ? offer.run : null;
    const why = offer !== undefined && "why" in offer ? offer.why : null;
    const title =
      offer !== undefined && "run" in offer ? offer.title : (why ?? undefined);
    setItemDisabled(item, run === null);
    line.textContent = why ?? "";
    line.hidden = why === null;
    if (title === undefined) item.removeAttribute("title");
    else item.title = title;
    return run;
  };

  return {
    openAt(point, offers, returnFocus) {
      focusBack = returnFocus;
      commands = items.map((item, i) =>
        offerTo(item, lines[i] as HTMLElement, offers[i]),
      );
      menu.hidden = false;
      const view = box.getBoundingClientRect();
      const size = menu.getBoundingClientRect();
      const left = Math.max(
        EDGE_PX,
        Math.min(point.x, view.width - size.width - EDGE_PX),
      );
      const top = Math.max(
        EDGE_PX,
        Math.min(point.y, view.height - size.height - EDGE_PX),
      );
      menu.style.left = `${String(left)}px`;
      menu.style.top = `${String(top)}px`;
      document.addEventListener("pointerdown", onOutside, true);
      box.addEventListener("wheel", onOutside, {
        capture: true,
        passive: true,
      });
      items[0]?.focus();
    },
    close() {
      close(menu.contains(document.activeElement));
    },
    isOpen,
  };
}
