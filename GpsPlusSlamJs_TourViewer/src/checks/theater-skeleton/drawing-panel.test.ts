// @vitest-environment jsdom
/**
 * Why these tests matter: what is moved in a sheet is saved when it closes, and
 * only one new cut is saved at a time. A sheet that is open while a save begins,
 * or that opens during one, takes settings that nobody saves.
 */
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";
import type { SheetAnalysis } from "../../characters/sheet-analyze";
import { elementIn } from "../../theater/page-elements";
import { createDrawingPanel } from "./drawing-panel";
import { mendingActions, mendingReducer } from "./mending-slice";
import { createPageSheets } from "./page-sheets";
import type { ShownFigure } from "./skeleton-slice";

// jsdom has no modal dialogs. A browser sends `close` a moment later, too.
HTMLDialogElement.prototype.showModal = function () {
  this.open = true;
};
HTMLDialogElement.prototype.close = function () {
  if (!this.open) return;
  this.open = false;
  queueMicrotask(() => this.dispatchEvent(new Event("close")));
};
const later = () => new Promise((done) => setTimeout(done));

beforeEach(() => {
  const page = readFileSync("theater-skeleton.html", "utf8");
  document.body.innerHTML = new DOMParser().parseFromString(
    page,
    "text/html",
  ).body.innerHTML;
});

const FIGURE = { libraryId: "a", drawings: [] } as unknown as ShownFigure;
const CHECK = { jitter: false, bodyDiff: 0 };
const opened = mendingReducer(
  undefined,
  mendingActions.pictureOpened({
    ...{ id: 1, talk: "steady", check: CHECK },
    first: { x0: 0, x1: 1, y0: 0, y1: 1 },
  }),
);

function panelOf(isFree = () => true) {
  const [drawing, talk] = ["#drawing", "#talk"].map((id) =>
    elementIn<HTMLDialogElement>(document, id),
  ) as [HTMLDialogElement, HTMLDialogElement];
  const [left, told] = [vi.fn(), vi.fn()];
  const panel = createDrawingPanel(document, {
    sheets: createPageSheets([drawing, talk], elementIn(document, "#notes")),
    ...{ opened: told, left, isFree },
    pictureOf: () => undefined,
    cutOf: () => ({ frames: [], steadyFrames: [] }) as unknown as SheetAnalysis,
    mark: () => Promise.resolve(),
    ...{ cutMoved: () => {}, talkChosen: () => {}, groundChosen: () => {} },
  });
  return { panel, drawing, talk, left, told };
}
const howItTalks = () =>
  elementIn<HTMLButtonElement>(document, "#how-it-talks");

it("a sheet that is open again is not left yet, whichever was closed", async () => {
  const { panel, drawing, talk, left, told } = panelOf();
  panel.open(0);
  drawing.close();
  panel.open(1);
  await later();
  expect(left).not.toHaveBeenCalled();
  expect(told.mock.calls).toEqual([[0], [1]]);
  drawing.close();
  await later();
  expect(left).toHaveBeenCalledTimes(1);
  expect(told).toHaveBeenLastCalledWith(null);

  howItTalks().click();
  expect(talk.open).toBe(true);
  talk.close();
  panel.open(2);
  await later();
  expect(left).toHaveBeenCalledTimes(1);
  expect(told).toHaveBeenLastCalledWith(2);
  drawing.close();
  await later();
  expect(left).toHaveBeenCalledTimes(2);
});

it("the way of talking is not opened while a new cut is being saved", () => {
  const isFree = vi.fn(() => false);
  const { panel, talk } = panelOf(isFree);
  const saving = { libraryId: "a", name: "Guide 1" };
  // Its own save keeps the page busy. A button that is off says nothing.
  panel.draw(FIGURE, { ...opened, saving }, true);
  expect(howItTalks().disabled).toBe(false);
  howItTalks().click();
  expect(isFree).toHaveBeenCalledTimes(1);
  expect(talk.open).toBe(false);
  // For another figure that is fetched it has to wait as before.
  panel.draw(FIGURE, opened, true);
  expect(howItTalks().disabled).toBe(true);
});
