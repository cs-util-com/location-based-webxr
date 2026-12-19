import { describe, expect, it } from "vitest";
import { cellToLatLng, gridDisk } from "h3-js";

import { tileBounds, touches } from "../fetch-extent.js";
import { buildArea } from "./build-window.js";
import {
  cellUnder,
  cityCells,
  KEPT_VISITED_CELLS,
  planOrder,
  ringFlower,
  userFirst,
} from "./cell-order.js";

/**
 * Which cells the city is drawn from, and in what order.
 *
 * WHY THESE TESTS MATTER. The order says which of two overlapping cells draws
 * a shared house. A cell that changes its place for no reason is seconds of
 * building for a picture that is the same; a list without a limit makes every
 * step of a long walk cost more than the one before.
 */

const HERE = { lat: 47, lng: 8 };
const own = cellUnder(HERE);
const centreOf = (cell: string) => {
  const [lat, lng] = cellToLatLng(cell);
  return { lat, lng };
};

describe("the cells of the city", () => {
  it("are the held ones of the seven, and the nearest six visited", () => {
    const seven = ringFlower(HERE);
    const around = gridDisk(own, 3).filter((cell) => !seven.includes(cell));
    const held = [...around, ...seven.slice(0, 4)];
    const { visited, all } = cityCells(held, HERE);
    expect(visited).toHaveLength(KEPT_VISITED_CELLS);
    expect(all).toEqual(new Set([...seven.slice(0, 4), ...visited]));
    // Two steps away, never three, while there are enough of the former.
    const second = new Set(gridDisk(own, 2));
    for (const cell of visited) expect(second.has(cell)).toBe(true);
  });

  it("leave out a visited cell that the far ground does not reach", () => {
    // WHY: such a cell would stand on the heights of the ground's edge, drawn
    // out beyond it, and take a place from one that lies on the ground.
    const seven = ringFlower(HERE);
    const around = gridDisk(own, 3).filter((cell) => !seven.includes(cell));
    const area = buildArea(HERE, 5568);
    const beyond = around.filter(
      (cell) => !touches(tileBounds(cell), area.clip),
    );
    expect(beyond.length).toBeGreaterThan(0);
    expect(cityCells([...beyond, ...seven], HERE, area)).toEqual({
      visited: [],
      all: new Set(seven),
    });
    const { visited } = cityCells([...around, ...seven], HERE, area);
    expect(visited).toHaveLength(KEPT_VISITED_CELLS);
    // The near ground ends inside the seven, so there the box says nothing.
    const near = buildArea(HERE, 2400);
    expect(cityCells(beyond, HERE, near)).toEqual(cityCells(beyond, HERE));
  });

  it("are seven at most where nothing else was visited", () => {
    const { visited, all } = cityCells(ringFlower(HERE), HERE);
    expect(visited).toEqual([]);
    expect(all.size).toBe(7);
  });
});

describe("the order", () => {
  it("starts under the user, also where a neighbour's centre is nearer", () => {
    // WHY: the cell under the user is found through the index's hierarchy,
    // whose children stick out of their parents. 500 m east of here the cell
    // the data is filed under is not the one with the nearest centre.
    const edge = { lat: 47, lng: 8.00659 };
    const mine = cellUnder(edge);
    const cells = ringFlower(edge);
    const nearest = [...cells].sort((a, b) => {
      const d = (cell: string) => {
        const c = centreOf(cell);
        return Math.hypot(c.lat - edge.lat, (c.lng - edge.lng) * 0.682);
      };
      return d(a) - d(b);
    })[0];
    expect(nearest).not.toBe(mine);
    expect(userFirst(cells, edge)[0]).toBe(mine);
  });

  it("keeps every place, drops what left, and appends what is new", () => {
    const [a, b, c, d] = ringFlower(HERE).filter((cell) => cell !== own);
    const previous = [a!, b!, c!];
    const next = planOrder(previous, new Set([c!, own, a!, d!]), HERE);
    expect(next).toEqual([a, c, own, d]);
  });

  it("does not depend on the order the cells are given in", () => {
    const cells = ringFlower(HERE);
    const order = planOrder([], new Set(cells), HERE);
    expect(planOrder([], new Set([...cells].reverse()), HERE)).toEqual(order);
    expect(order[0]).toBe(own);
  });
});
