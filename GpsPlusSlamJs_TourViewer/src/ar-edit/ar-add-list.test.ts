// @vitest-environment jsdom
/**
 * Why these tests matter: this list is the only way to add an item in AR. A
 * kind the editor adds and this list lacks would be missed only by the
 * creator who stands outside and needs it, and a row nobody answers looks
 * broken.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ArAddHost } from "../ar-add-host.js";
import {
  creatorAddActions,
  selectCreatorAddList,
} from "../creator-add-slice.js";
import { ADD_CHOICES, SHORT_TEXT_VIEWS } from "../kinds/edit-kinds.js";
import { inspectorTour } from "../test-support/inspector-tour.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import { createArAddList } from "./ar-add-list.js";

function setUp() {
  document.body.innerHTML = `<section id="ar-root"></section>`;
  const root = document.getElementById("ar-root") as HTMLElement;
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  const startText = vi.fn<ArAddHost["startText"]>();
  const place = vi.fn<ArAddHost["place"]>();
  const list = createArAddList({ ctx, root, startText, place });
  store.subscribe(() => {
    list.follow();
  });
  const el = root.querySelector<HTMLElement>(".ar-add") as HTMLElement;
  const press = (id: string) =>
    el.querySelector<HTMLElement>(`[data-testid="ar-add-${id}"]`)?.click();
  return {
    ctx,
    el,
    startText,
    place,
    press,
    open: () => {
      store.dispatch(creatorAddActions.listOpening());
      store.dispatch(creatorAddActions.listOpened());
    },
    state: () => selectCreatorAddList(store.getState()),
  };
}
let page: ReturnType<typeof setUp>;
beforeEach(() => {
  page = setUp();
});

describe("the list of what can be added in AR", () => {
  it("shows while the store says so", () => {
    expect(page.el.hidden).toBe(true);
    page.open();
    expect(page.el.hidden).toBe(false);
    page.press("close");
    expect(page.el.hidden).toBe(true);
    expect(page.state()).toBe("closed");
  });

  it("has the editor's kinds made of words, in its order and words", () => {
    const rows = [...page.el.querySelectorAll(".ar-add-row")].map((row) => [
      row.querySelector(".ar-add-label")?.textContent,
      row.querySelector(".ar-add-hint")?.textContent,
      row.querySelectorAll("svg.i").length,
    ]);
    expect(rows).toEqual(
      ADD_CHOICES.filter((c) => c.file === undefined).map((c) => [
        c.label,
        c.hint,
        1,
      ]),
    );
  });

  it.each(SHORT_TEXT_VIEWS)(
    "asks for the words of a short text shown as $label",
    ({ value }) => {
      page.open();
      page.press(value);
      expect(page.startText.mock.calls).toEqual([[value]]);
      expect(page.state()).toBe("closed");
    },
  );

  it("places a long text as the editor starts one, without a place", () => {
    page.open();
    page.press("longText");
    const item = page.place.mock.calls[0]?.[0];
    expect(item).toMatchObject({
      kind: "longText",
      view: "reading",
      body: "Write the text here.",
    });
    // Counted over the whole tour: its station is not known yet.
    const before = page.ctx.tourDocument
      .objects()
      .filter((o) => o.object.kind === "longText").length;
    expect(item).toMatchObject({
      title: `New long text ${String(before + 1)}`,
    });
    // Either would put it somewhere else than at the ring.
    expect(item).not.toHaveProperty("geo");
    expect(item).not.toHaveProperty("station");
    expect(page.state()).toBe("closed");
  });

  it("keeps a tap on itself from picking what stands behind it", () => {
    const tap = new Event("beforexrselect", {
      bubbles: true,
      cancelable: true,
    });
    page.el.querySelector(".ar-add-row")?.dispatchEvent(tap);
    expect(tap.defaultPrevented).toBe(true);
  });
});
