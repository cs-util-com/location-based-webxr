// @vitest-environment jsdom
/**
 * Why these tests matter: this list is the only way to add an item in AR. A
 * kind the editor adds and this list lacks would be missed only by the
 * creator who stands outside and needs it, and a row nobody answers looks
 * broken.
 */
import type { TourAsset } from "gps-plus-slam-app-framework/ar/tour-assets";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ArAddHost } from "../ar-add-host.js";
import {
  creatorAddActions,
  selectCreatorAddList,
} from "../creator-add-slice.js";
import {
  ADD_CHOICES,
  KIND_EDIT,
  SHORT_TEXT_VIEWS,
} from "../kinds/edit-kinds.js";
import { inspectorTour } from "../test-support/inspector-tour.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import { createArAddList } from "./ar-add-list.js";
import { NOTHING_CHOSEN } from "./ar-bring-file.js";

function setUp() {
  document.body.innerHTML = `<section id="ar-root"></section>`;
  const root = document.getElementById("ar-root") as HTMLElement;
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  const startText = vi.fn<ArAddHost["startText"]>();
  const place = vi.fn<ArAddHost["place"]>(() => true);
  const say = vi.fn<ArAddHost["say"]>();
  const readFile = vi.fn<ArAddHost["readFile"]>((path) =>
    Promise.resolve(new Blob([path])),
  );
  const list = createArAddList({
    ...{ ctx, root, startText, place, say, readFile },
    inAr: () => true,
    refusesFiles: () => null,
    tourBytes: () => 0,
    loadModel: () => Promise.reject(new Error("no models here")),
  });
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
    say,
    readFile,
    press,
    input: root.querySelector<HTMLInputElement>('input[type="file"]')!,
    names: () =>
      [...el.querySelectorAll(".ar-add-label")].map((l) => l.textContent),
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

  it("has every kind of the editor's, in its order and words", () => {
    page.open();
    const rows = [...page.el.querySelectorAll(".ar-add-row")].map((row) => [
      row.querySelector(".ar-add-label")?.textContent,
      row.querySelector(".ar-add-hint")?.textContent,
      row.querySelectorAll("svg.i").length,
    ]);
    expect(rows).toEqual(ADD_CHOICES.map((c) => [c.label, c.hint, 1]));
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

  it.each(["picture", "video", "audio", "model"] as const)(
    "goes on to the tour's files for a %s, and back",
    (kind) => {
      page.open();
      page.press(kind);
      expect(page.el.querySelector("h2")?.textContent).toBe(
        KIND_EDIT[kind].add.label,
      );
      page.press("back");
      expect(page.names()).toEqual(ADD_CHOICES.map((c) => c.label));
    },
  );

  it("offers a file brought in before by its name and picture, and places it", async () => {
    URL.createObjectURL = () => "blob:picture";
    const freed = vi.fn();
    URL.revokeObjectURL = freed;
    const film: TourAsset = {
      id: "film",
      path: "content/film.mp4",
      kind: "video",
    };
    const still: TourAsset = {
      id: "still",
      path: "content/still.png",
      kind: "image",
      width: 16,
      height: 9,
    };
    const blob = new Blob(["x"]);
    await page.ctx.tourDocument.addFiles([
      { asset: still, blob, name: "clip.mp4" },
      { asset: film, blob, name: "clip.mp4", posterId: "still" },
    ]);
    page.open();
    page.press("video");
    expect(page.names()[0]).toBe("clip.mp4");
    await vi.waitFor(() => {
      expect(page.el.querySelector("img")?.src).toBe("blob:picture");
    });
    expect(page.readFile.mock.calls[0]).toEqual(["content/still.png"]);
    page.el.querySelector<HTMLElement>(".ar-add-file")?.click();
    expect(page.place.mock.calls[0]?.[0]).toMatchObject({
      ...{ kind: "video", video: "film", poster: "still", title: "clip" },
    });
    expect(page.state()).toBe("closed");
    expect(freed).toHaveBeenCalledWith("blob:picture");
    // A still is its video's, and no picture anybody chose.
    page.open();
    page.press("picture");
    expect(page.names()).not.toContain("clip.mp4");
  });

  it("opens the phone's own files for the kind, and says a cancel", async () => {
    page.open();
    page.press("audio");
    const opened = vi.spyOn(page.input, "click");
    page.press("choose");
    expect(opened).toHaveBeenCalledOnce();
    expect(page.input.accept).toContain(".mp3");
    expect(page.input.accept).not.toContain(".png");
    // The camera view is free while the choice is made.
    expect(page.state()).toBe("closed");
    page.input.dispatchEvent(new Event("cancel"));
    await vi.waitFor(() => {
      expect(page.say.mock.calls).toEqual([[NOTHING_CHOSEN]]);
    });
  });

  it("keeps a tap on itself from picking what stands behind it", () => {
    page.open();
    const tap = new Event("beforexrselect", {
      bubbles: true,
      cancelable: true,
    });
    page.el.querySelector(".ar-add-row")?.dispatchEvent(tap);
    expect(tap.defaultPrevented).toBe(true);
  });
});
