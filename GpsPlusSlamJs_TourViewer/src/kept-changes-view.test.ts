// @vitest-environment jsdom
/**
 * Why this suite matters: this is the only place where a creator can end a line
 * that comes at every open, and its button deletes work. It has to name one
 * kind, show that it runs, and never look done when it is not.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { leftOutLine } from "./authoring-draft.js";
import {
  type DeletableKind,
  KEPT_NOT_DELETED,
  showKeptChanges,
} from "./kept-changes-view.js";
import { tourDraftActions } from "./tour-draft-slice.js";
import { createTourViewerStore } from "./tour-viewer-session.js";

const newStore = () => createTourViewerStore();
let store: ReturnType<typeof newStore>;
let container: HTMLElement;
let asked: { kind: DeletableKind; end: (landed: boolean) => void }[];
let stop: () => void;

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));
const lines = () =>
  [...container.querySelectorAll("p")].map((p) => p.textContent);
const buttons = () => [...container.querySelectorAll("button")];

beforeEach(() => {
  store = newStore();
  store.dispatch(tourDraftActions.readStarted());
  container = document.createElement("div");
  asked = [];
  stop = showKeptChanges({
    store,
    container,
    buttonClass: "btn",
    remove: (kind) =>
      new Promise((end) => {
        asked.push({ kind, end });
      }),
  });
});

const count = (...kept: [Parameters<typeof leftOutLine>[0], number][]) => {
  store.dispatch(
    tourDraftActions.keptCounted({
      kept: kept.map(([kind, n]) => ({ kind, count: n })),
    }),
  );
};

describe("the lines about kept changes", () => {
  it("is hidden until something is kept, and gives each kind its own button", () => {
    expect(container.hidden).toBe(true);
    count(["gone", 1], ["fileless", 2], ["stations", 1]);
    expect(container.hidden).toBe(false);
    expect(lines()).toEqual([
      leftOutLine("gone", 1),
      leftOutLine("fileless", 2),
      leftOutLine("stations", 1),
    ]);
    // A station's change is no item: it is answered where it shows.
    expect(buttons().map((b) => b.textContent)).toEqual([
      "Delete it from this device",
      "Delete them from this device",
    ]);
  });

  it("deletes that kind alone, shows that it runs, and then goes", async () => {
    count(["gone", 1], ["fileless", 1]);
    buttons()[1]!.click();
    expect(asked.map((a) => a.kind)).toEqual(["fileless"]);
    expect(buttons().map((b) => [b.disabled, b.textContent])).toEqual([
      [false, "Delete it from this device"],
      [true, "Deleting..."],
    ]);
    asked[0]!.end(true);
    await settled();
    expect(lines()).toEqual([leftOutLine("gone", 1)]);
  });

  it("says that a deletion did not land, and lets it be tried again", async () => {
    count(["gone", 1]);
    buttons()[0]!.click();
    asked[0]!.end(false);
    await settled();
    expect(lines()).toEqual([`${leftOutLine("gone", 1)} ${KEPT_NOT_DELETED}`]);
    buttons()[0]!.click();
    asked[1]!.end(true);
    await settled();
    expect(container.hidden).toBe(true);
  });

  it("leaves the lines of the tour opened meanwhile alone", async () => {
    count(["gone", 1]);
    buttons()[0]!.click();
    store.dispatch(tourDraftActions.readStarted());
    count(["gone", 2]);
    asked[0]!.end(true);
    await settled();
    expect(lines()).toEqual([leftOutLine("gone", 2)]);
  });

  it("draws nothing more once it is stopped", () => {
    stop();
    count(["gone", 1]);
    expect(lines()).toEqual([]);
  });
});
