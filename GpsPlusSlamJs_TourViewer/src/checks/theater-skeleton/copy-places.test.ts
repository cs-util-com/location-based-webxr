// @vitest-environment jsdom
/**
 * Why these tests matter: the places are read at every visit. A damaged text
 * must cost no more than the places in it, and a copy that is moved must not
 * move the others.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STRENGTH } from "../../theater/figure-player";
import {
  aroundAll,
  copyAsked,
  copyPlaces,
  DRAWING,
  drawingPlaces,
  keepPage,
  keptPage,
  NEW_PAGE,
  readKeptPage,
} from "./copy-places";

const phone = { w: 390, h: 844 };

describe("where the copies stand", () => {
  it("leaves each its own room, upright and sideways", () => {
    for (const size of [phone, { w: 844, h: 390 }]) {
      const all = Object.values(copyPlaces({}, size, 0.5));
      const spots = [...all, { x: 0, y: 0 }];
      spots.forEach((a, i) => {
        for (const b of spots.slice(i + 1)) {
          const isApart =
            Math.abs(a.x - b.x) >= 0.6 || Math.abs(a.y - b.y) >= 1;
          expect(isApart).toBe(true);
        }
      });
    }
  });

  it("holds those that were moved, and all are within the view of everything", () => {
    const talking = { x: 7, y: -3, turnDeg: 40 };
    const places = copyPlaces({ talking }, phone, 0.5);
    expect(places.talking).toEqual(talking);
    expect(places.walking).toEqual(copyPlaces({}, phone, 0.5).walking);
    const { right, bottom } = aroundAll(Object.values(places), 0.5);
    expect(right).toBeGreaterThan(7.25);
    expect(bottom).toBeLessThan(-3);
  });
});

// Why: a walk straight at the viewer hides its steps, and the drawing of a step
// is only seen from the side. Whoever opens the page sees it without a tap.
it("walks to the side until a person turns it", () => {
  const { walking, talking } = copyPlaces({}, phone, 0.5);
  expect(walking.turnDeg).toBeGreaterThan(40);
  expect(walking.turnDeg).toBeLessThan(60);
  expect(talking.turnDeg).toBe(0);
  const moved = { walking: { x: 1, y: 2, turnDeg: 0 } };
  expect(copyPlaces(moved, phone, 0.5).walking.turnDeg).toBe(0);
});

// Why: the address is typed and passed on by people. What is no copy must open
// the page as always.
it("tells which copy an address asks for", () => {
  expect(copyAsked("?show=walking")).toBe("walking");
  expect(copyAsked("?in=editor&show=strike")).toBe("strike");
  for (const none of ["", "?show=", "?show=flying", "?show=constructor"]) {
    expect(copyAsked(none)).toBeNull();
  }
});

describe("the drawings of a sheet", () => {
  // Why: they are looked at beside the copies, so none may lie under one, and
  // the view of everything has to have them in it.
  it.each([
    [phone, 0.5],
    [phone, 1.1],
    [{ w: 844, h: 390 }, 0.5],
  ])("lie beside all copies, each in its own room (%o, %d)", (size, aspect) => {
    const copies = Object.values(copyPlaces({}, size, aspect));
    for (const count of [4, 8, 16]) {
      const all = drawingPlaces(count, size, aspect);
      expect(all).toHaveLength(count);
      all.forEach((a, i) => {
        const nearest = Math.min(...copies.map(({ x }) => Math.abs(a.x - x)));
        expect(nearest).toBeGreaterThanOrEqual((aspect + DRAWING.wide) / 2);
        for (const b of all.slice(i + 1)) {
          const isApart =
            Math.abs(a.x - b.x) > DRAWING.wide - 1e-6 ||
            Math.abs(a.y - b.y) > DRAWING.high - 1e-6;
          expect(isApart).toBe(true);
        }
      });
      const { left, right } = aroundAll(copies, aspect, all);
      const xs = all.map(({ x }) => x);
      expect(left).toBeLessThan(Math.min(...xs));
      expect(right).toBeGreaterThan(Math.max(...xs));
    }
  });
});

describe("what is remembered", () => {
  it("comes back", () => {
    const kept = {
      moved: { hurt: { x: 1, y: 2, turnDeg: 90 } },
      strength: 0.6,
    };
    keepPage(localStorage, kept);
    expect(keptPage(localStorage)).toEqual(kept);
  });

  // Why: a device knows eight copies from before. They stay where a person put
  // them, and the three newer ones stand at their first places.
  it("holds for the copies from before there were more", () => {
    const hurt = { x: 1, y: 2, turnDeg: 90 };
    const text = JSON.stringify({ version: 1, moved: { hurt }, strength: 1 });
    const places = copyPlaces(readKeptPage(text).moved, phone, 0.5);
    expect(places.hurt).toEqual(hurt);
    expect(places.strike).toEqual(copyPlaces({}, phone, 0.5).strike);
  });

  // Why: such a copy was turned to the side by the movement itself. Now its
  // place does that, and without the turn it walks straight at the viewer.
  it("turns a walk from before once, and what a person sets then stays", () => {
    const place = (turnDeg: number) => ({ x: 1, y: 2, turnDeg });
    const text = (turnDeg: number): string =>
      JSON.stringify({
        ...{ version: 1, strength: 1 },
        moved: { walking: place(turnDeg), hurt: place(turnDeg) },
      });
    const { moved } = readKeptPage(text(0));
    expect(moved).toEqual({ walking: place(48), hurt: place(0) });
    expect(readKeptPage(text(330)).moved.walking).toEqual(place(18));
    // The first page whose place turned it still wrote version 1.
    expect(readKeptPage(text(48)).moved.walking).toEqual(place(48));
    keepPage(localStorage, { moved, strength: 1 });
    expect(keptPage(localStorage).moved).toEqual(moved);
    keepPage(localStorage, { moved: { walking: place(0) }, strength: 1 });
    expect(keptPage(localStorage).moved.walking).toEqual(place(0));
  });

  it("loses only what is wrong", () => {
    const good = { x: 1, y: 2, turnDeg: 90 };
    const text = JSON.stringify({
      version: 1,
      moved: { hurt: good, talking: { ...good, x: "1" }, nobody: good },
      strength: 99,
    });
    expect(readKeptPage(text)).toEqual({
      moved: { hurt: good },
      strength: NEW_PAGE.strength,
    });
    for (const broken of [null, "", "{", "[]", '{"version":9}']) {
      expect(readKeptPage(broken)).toEqual(NEW_PAGE);
    }
  });
});

// Why: what a figure bears is looked for on the steps of the slider. Between
// them a wilder walk could step shorter than a calmer one.
it("the slider goes by the steps that a walk is measured in", () => {
  const html = readFileSync("theater-skeleton.html", "utf8");
  const slider = new DOMParser()
    .parseFromString(html, "text/html")
    .querySelector("#strength")!;
  const { least, most, step } = STRENGTH;
  expect(
    ["min", "max", "step"].map((name) => Number(slider.getAttribute(name))),
  ).toEqual([least, most, step]);
});
