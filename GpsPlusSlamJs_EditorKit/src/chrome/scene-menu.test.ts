// @vitest-environment jsdom
/**
 * Why these tests matter: the 3D view's context menus (a right click, a
 * long press on a touch screen) are how a creator acts on the spot or the
 * object pressed: the Tour Viewer's ground menu ("New station here",
 * "Paste here") and its object menu (Copy, Cut, Paste, Duplicate,
 * Delete). A menu must open where the pointer was but inside the view,
 * run only an item the app offered (a station on no ground would float
 * or sink; a paste with nothing copied does nothing), say why an item is
 * off in visible text (a title never shows on a touch screen), and be
 * usable and closable from the keyboard like the bar's menus, its keys
 * never reaching the scene.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSceneMenu, type SceneMenuOffer } from "./scene-menu.js";

function setUp() {
  document.body.innerHTML = `
    <div id="view3d">
      <canvas id="scene" tabindex="-1"></canvas>
      <div id="scene-menu" hidden>
        <button type="button" id="one">New station here</button>
        <button type="button" id="two">Paste here</button>
      </div>
    </div>
    <button id="elsewhere" type="button">Elsewhere</button>`;
  const box = document.getElementById("view3d") as HTMLElement;
  const menu = document.getElementById("scene-menu") as HTMLElement;
  const one = document.getElementById("one") as HTMLElement;
  const two = document.getElementById("two") as HTMLElement;
  const canvas = document.getElementById("scene") as HTMLElement;
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 400,
    height: 300,
    right: 400,
    bottom: 300,
  } as DOMRect);
  vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({
    width: 160,
    height: 40,
  } as DOMRect);
  const scene = createSceneMenu({
    box,
    menu,
    items: [one, two],
    label: "The ground here",
    returnFocus: canvas,
  });
  return { scene, box, menu, one, two, canvas };
}

function key(target: Element, name: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: name,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

const why = (item: HTMLElement) =>
  item.querySelector<HTMLElement>(".why") as HTMLElement;

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("createSceneMenu", () => {
  it("is a named menu of its items, closed at first", () => {
    const { menu, one, two, scene } = setUp();
    expect(menu.getAttribute("role")).toBe("menu");
    expect(menu.getAttribute("aria-label")).toBe("The ground here");
    for (const item of [one, two]) {
      expect(item.getAttribute("role")).toBe("menuitem");
      expect(item.getAttribute("tabindex")).toBe("-1");
    }
    expect(menu.hidden).toBe(true);
    expect(scene.isOpen()).toBe(false);
  });

  it("opens where the pointer was, with the focus on its first item", () => {
    const { scene, menu, one } = setUp();
    scene.openAt({ x: 50, y: 60 }, [{ run: vi.fn() }, { run: vi.fn() }]);
    expect(menu.hidden).toBe(false);
    expect(menu.style.left).toBe("50px");
    expect(menu.style.top).toBe("60px");
    expect(document.activeElement).toBe(one);
    expect(one.hasAttribute("aria-disabled")).toBe(false);
  });

  it("stays inside the view near its right and bottom edges", () => {
    const { scene, menu } = setUp();
    const offers = [{ run: vi.fn() }, { run: vi.fn() }];
    scene.openAt({ x: 390, y: 290 }, offers);
    // 400 - 160 - 8 and 300 - 40 - 8.
    expect(menu.style.left).toBe("232px");
    expect(menu.style.top).toBe("252px");
    scene.openAt({ x: -20, y: -5 }, offers);
    expect(menu.style.left).toBe("8px");
    expect(menu.style.top).toBe("8px");
  });

  // Why: an item runs the app's command for the spot it was opened at,
  // once, and the menu is gone before the command runs (a command that
  // opens a dialog or moves the focus must not find the menu open).
  it("runs the chosen item's command once, after closing, the focus back on the view", () => {
    const { scene, one, two, canvas } = setUp();
    const first = vi.fn();
    const second = vi.fn(() => {
      expect(scene.isOpen()).toBe(false);
    });
    scene.openAt({ x: 50, y: 60 }, [{ run: first }, { run: second }]);
    two.click();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(scene.isOpen()).toBe(false);
    expect(document.activeElement).toBe(canvas);
    // Closed, a click on an item does nothing more.
    one.click();
    expect(first).not.toHaveBeenCalled();
  });

  // Why: an item that cannot act stays in the menu (so a screen reader
  // says it is there) and says why in a line of its own, part of its
  // name; its click does nothing and the menu stays open.
  it("an item offered no command is disabled, says why, and does nothing", () => {
    const { scene, one, two } = setUp();
    const run = vi.fn();
    scene.openAt({ x: 50, y: 60 }, [
      { why: "There is no ground loaded under that spot yet" },
      { run, title: "Paste into Station b" },
    ]);
    expect(one.getAttribute("aria-disabled")).toBe("true");
    expect(why(one).hidden).toBe(false);
    expect(one.textContent).toMatch(/New station here.*no ground/is);
    expect(one.title).toMatch(/no ground/);
    expect(two.hasAttribute("aria-disabled")).toBe(false);
    expect(why(two).hidden).toBe(true);
    expect(two.title).toBe("Paste into Station b");
    one.click();
    expect(scene.isOpen()).toBe(true);
    // Opened again with both offered: the line goes, the title too.
    scene.openAt({ x: 50, y: 60 }, [{ run }, { run }]);
    expect(one.hasAttribute("aria-disabled")).toBe(false);
    expect(why(one).hidden).toBe(true);
    expect(one.hasAttribute("title")).toBe(false);
  });

  // Why: an app that offers fewer commands than the menu has items must
  // not leave a stale command from the last opening clickable.
  it("an item with no offer at all is disabled with no line", () => {
    const { scene, two } = setUp();
    const run = vi.fn();
    scene.openAt({ x: 0, y: 0 }, [{ run }, { run }]);
    scene.openAt({ x: 0, y: 0 }, [{ run }]);
    expect(two.getAttribute("aria-disabled")).toBe("true");
    expect(why(two).hidden).toBe(true);
    two.click();
    expect(run).not.toHaveBeenCalled();
  });

  // Why: a menu by the WAI-ARIA pattern walks its items with the arrow
  // keys (disabled ones included), wrapping, and Home and End jump to
  // the ends; the keys go no further than the menu.
  it("walks its items with the arrows, Home and End, wrapping", () => {
    const { scene, one, two } = setUp();
    scene.openAt({ x: 0, y: 0 }, [{ why: "no" }, { run: vi.fn() }]);
    expect(key(one, "ArrowDown").defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(two);
    key(two, "ArrowDown");
    expect(document.activeElement).toBe(one);
    key(one, "ArrowUp");
    expect(document.activeElement).toBe(two);
    key(two, "Home");
    expect(document.activeElement).toBe(one);
    key(one, "End");
    expect(document.activeElement).toBe(two);
  });

  it("a wheel over the view closes it", () => {
    const { scene, box } = setUp();
    scene.openAt({ x: 50, y: 60 }, []);
    box.dispatchEvent(new Event("wheel", { bubbles: true }));
    expect(scene.isOpen()).toBe(false);
  });

  // Why: a menu taller than a short view overflows and scrolls; a wheel
  // over the menu itself is that scroll, not a zoom of the scene, so it
  // must leave the menu open.
  it("a wheel over the menu itself leaves it open", () => {
    const { scene, two } = setUp();
    scene.openAt({ x: 50, y: 60 }, []);
    two.dispatchEvent(new Event("wheel", { bubbles: true }));
    expect(scene.isOpen()).toBe(true);
  });

  it("Escape closes it, the focus back on the view, and goes no further", () => {
    const { scene, one, canvas } = setUp();
    const page = vi.fn();
    document.addEventListener("keydown", page);
    scene.openAt({ x: 50, y: 60 }, []);
    const event = key(one, "Escape");
    expect(scene.isOpen()).toBe(false);
    expect(event.defaultPrevented).toBe(true);
    expect(page).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(canvas);
    document.removeEventListener("keydown", page);
  });

  // Why: a menu opened from a tree row gives the focus back to that row,
  // found when the menu closes (a draw may have replaced it meanwhile),
  // and to the view's own element when it is gone.
  it("gives the focus back where the opening asked, else to the view", () => {
    const { scene, one, canvas } = setUp();
    const row = document.getElementById("elsewhere") as HTMLElement;
    scene.openAt({ x: 0, y: 0 }, [], () => row);
    key(one, "Escape");
    expect(document.activeElement).toBe(row);
    scene.openAt({ x: 0, y: 0 }, [], () => null);
    key(one, "Escape");
    expect(document.activeElement).toBe(canvas);
    // The next opening without one: the view again.
    scene.openAt({ x: 0, y: 0 }, []);
    key(one, "Escape");
    expect(document.activeElement).toBe(canvas);
  });

  it("Tab closes it and lets the focus move on; a press outside closes it", () => {
    const { scene, one } = setUp();
    scene.openAt({ x: 50, y: 60 }, []);
    key(one, "Tab");
    expect(scene.isOpen()).toBe(false);
    scene.openAt({ x: 50, y: 60 }, []);
    (document.getElementById("elsewhere") as HTMLElement).dispatchEvent(
      new Event("pointerdown", { bubbles: true }),
    );
    expect(scene.isOpen()).toBe(false);
  });

  it("a press on the menu itself leaves it open; close() closes it", () => {
    const { scene, menu } = setUp();
    scene.openAt({ x: 50, y: 60 }, []);
    menu.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(scene.isOpen()).toBe(true);
    scene.close();
    expect(scene.isOpen()).toBe(false);
    // Closing a closed menu is nothing.
    scene.close();
    expect(scene.isOpen()).toBe(false);
  });

  // Why: the app closes the menu itself when what it acts on changes (a
  // paste selecting its copy). A keyboard user's focus was on an item, so
  // a close that left it there dropped it to the page's body once the
  // menu hid: the next key reached nothing. Focus elsewhere stays put.
  it("close() takes the focus back when the menu held it, and only then", () => {
    const { scene, one, canvas } = setUp();
    scene.openAt({ x: 50, y: 60 }, []);
    expect(document.activeElement).toBe(one);
    scene.close();
    expect(document.activeElement).toBe(canvas);
    const elsewhere = document.getElementById("elsewhere") as HTMLElement;
    scene.openAt({ x: 50, y: 60 }, []);
    elsewhere.focus();
    scene.close();
    expect(document.activeElement).toBe(elsewhere);
  });

  // Why: a key that opens the menu (the context-menu key, Shift+F10)
  // moves the focus into it, so the contextmenu event the same key raises
  // next lands on an item: the browser's own menu must not open over the
  // app's, and the app's must stay as it is.
  it("keeps the browser's menu off a contextmenu on its items", () => {
    const { scene, menu, one } = setUp();
    scene.openAt({ x: 50, y: 60 }, [{ run: vi.fn() }]);
    const event = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    });
    one.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(scene.isOpen()).toBe(true);
    expect(menu.style.left).toBe("50px");
    expect(document.activeElement).toBe(one);
  });
});

describe("an app's own items", () => {
  // Why: the items' words and what they do are the app's; the kit adds
  // only the line a disabled item gives, after the app's label.
  it("keep the app's label and run the app's command", () => {
    document.body.innerHTML = `<div id="box"><div id="menu" hidden><button type="button" id="mark">Add a marker here</button></div></div>`;
    const box = document.getElementById("box") as HTMLElement;
    const item = document.getElementById("mark") as HTMLElement;
    const run = vi.fn();
    const scene = createSceneMenu({
      box,
      menu: document.getElementById("menu") as HTMLElement,
      items: [item],
      label: "Here",
      returnFocus: box,
    });
    const offers: SceneMenuOffer[] = [{ run }];
    scene.openAt({ x: 0, y: 0 }, offers);
    expect(item.textContent).toMatch(/^Add a marker here/);
    item.click();
    expect(run).toHaveBeenCalledOnce();
  });
});
