// @vitest-environment jsdom
/**
 * Why these tests matter: whatever the app offers and wherever the
 * pointer was, a context menu must stay inside the view, enable exactly
 * the items the app gave a command, show a reason line exactly on the
 * disabled items that have one, and run exactly the clicked item's
 * command. One mismatch is a menu item that does the wrong thing, or a
 * command a creator cannot reach.
 */
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSceneMenu, type SceneMenuOffer } from "./scene-menu.js";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function build(count: number, view: { width: number; height: number }) {
  document.body.innerHTML = `<div id="box"><div id="menu" hidden></div></div>`;
  const box = document.getElementById("box") as HTMLElement;
  const menu = document.getElementById("menu") as HTMLElement;
  const items = Array.from({ length: count }, (_, i) => {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = `Item ${String(i)}`;
    menu.append(item);
    return item;
  });
  vi.spyOn(box, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    ...view,
  } as DOMRect);
  vi.spyOn(menu, "getBoundingClientRect").mockReturnValue({
    width: 160,
    height: 30 * count,
  } as DOMRect);
  const scene = createSceneMenu({
    box,
    menu,
    items,
    label: "Menu",
    returnFocus: box,
  });
  return { scene, menu, items };
}

/** An offer: a command, a reason, or nothing at all (past the end). */
const offerArb = fc.oneof(
  fc.constant("run" as const),
  fc.string({ minLength: 1, maxLength: 20 }),
);

describe("createSceneMenu (properties)", () => {
  it("stays 8 px inside a view that has room, wherever it opens", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: 0, max: 1000 }),
        fc.integer({ min: -500, max: 2000 }),
        fc.integer({ min: -500, max: 2000 }),
        (count, extraW, extraH, x, y) => {
          const width = 160 + 16 + extraW;
          const height = 30 * count + 16 + extraH;
          const { scene, menu } = build(count, { width, height });
          scene.openAt({ x, y }, []);
          const left = Number.parseFloat(menu.style.left);
          const top = Number.parseFloat(menu.style.top);
          expect(left).toBeGreaterThanOrEqual(8);
          expect(left + 160).toBeLessThanOrEqual(width - 8);
          expect(top).toBeGreaterThanOrEqual(8);
          expect(top + 30 * count).toBeLessThanOrEqual(height - 8);
          // Where the point already leaves room, the menu is at it.
          expect(left).toBe(Math.max(8, Math.min(x, width - 168)));
        },
      ),
    );
  });

  it("enables, explains and runs exactly what was offered", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.array(offerArb, { maxLength: 7 }),
        fc.nat(),
        (count, given, clickAt) => {
          const { scene, items } = build(count, { width: 800, height: 800 });
          const runs = given.map(() => vi.fn());
          const offers: SceneMenuOffer[] = given.map((g, i) =>
            g === "run" ? { run: runs[i] as () => void } : { why: g },
          );
          scene.openAt({ x: 10, y: 10 }, offers);
          items.forEach((item, i) => {
            const offer = given[i];
            const enabled = offer === "run";
            expect(item.getAttribute("aria-disabled") === "true").toBe(
              !enabled,
            );
            const line = item.querySelector<HTMLElement>(".why");
            const reason = offer !== undefined && offer !== "run";
            expect(line?.hidden).toBe(!reason);
            expect(line?.textContent).toBe(reason ? offer : "");
          });
          const index = clickAt % count;
          (items[index] as HTMLElement).click();
          runs.forEach((run, i) => {
            expect(run).toHaveBeenCalledTimes(
              i === index && given[i] === "run" ? 1 : 0,
            );
          });
          expect(scene.isOpen()).toBe(given[index] !== "run");
        },
      ),
    );
  });

  it("n ArrowDowns from the first item land on item n modulo the count", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 6 }),
        fc.integer({ min: 0, max: 20 }),
        (count, presses) => {
          const { scene, items, menu } = build(count, {
            width: 800,
            height: 800,
          });
          scene.openAt({ x: 10, y: 10 }, []);
          for (let i = 0; i < presses; i++) {
            (document.activeElement ?? menu).dispatchEvent(
              new KeyboardEvent("keydown", {
                key: "ArrowDown",
                bubbles: true,
                cancelable: true,
              }),
            );
          }
          expect(document.activeElement).toBe(items[presses % count]);
        },
      ),
    );
  });
});
