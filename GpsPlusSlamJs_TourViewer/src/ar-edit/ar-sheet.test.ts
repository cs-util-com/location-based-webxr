// @vitest-environment jsdom
/**
 * Why these tests matter: the sheet is where a creator standing in the scene
 * types and presses, with the phone's draft as the only copy. A button
 * nobody answers looks broken, a text written to the wrong item or lost with
 * the sheet is work gone, and a sheet that covers the scene hides what is
 * being edited. So they run the real sheet over a real tour document, the
 * way a finger does it.
 */
import type { TourObject } from "gps-plus-slam-app-framework/ar/tour-manifest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ArSheetHost } from "../ar-gesture-host.js";
import { creatorSelectionActions } from "../creator-selection-slice.js";
import type { UndoOffer } from "../creator-undo.js";
import { DRAFT_DECIDE_BEFORE_EDIT } from "../draft-edit-gate.js";
import { NOT_SAVED } from "../editor/editor-shell/inspector-fields.js";
import { FINISH_RUNS_WAIT } from "../finish-status.js";
import {
  inspectorTour,
  STORY_STATION,
} from "../test-support/inspector-tour.js";
import { stationIdOf } from "../test-support/tour-of.js";
import { selectTourDraft, tourDraftActions } from "../tour-draft-slice.js";
import {
  createTourViewerSession,
  createTourViewerStore,
} from "../tour-viewer-session.js";
import { SHEET_LIMITS, SHEET_SHARE } from "./ar-sheet-size.js";
import { createArSheet } from "./ar-sheet.js";

/** Over the caps of the texts typed here. */
const TOO_LONG = "x".repeat(5000);

function setUp() {
  document.body.innerHTML = `<section id="ar-root">
    <div id="setup-panel"><p id="before"></p><div id="line"></div>
      <button id="undo"></button><p id="after"></p></div></section>`;
  const root = document.getElementById("ar-root") as HTMLElement;
  const store = createTourViewerStore();
  const ctx = createTourViewerSession(store);
  ctx.tourDocument.open(inspectorTour());
  ctx.arSessionGeneration = 1;
  const offers: UndoOffer[] = [];
  const say = vi.fn<(text: string) => void>();
  const sayWritten = vi.fn<ArSheetHost["sayWritten"]>((writes) => writes);
  const remove = vi.fn<(id: string) => void>();
  const log = vi.fn<ArSheetHost["log"]>();
  const sheet = createArSheet({
    ctx,
    root,
    outcome: ["line", "undo"].map(
      (id) => document.getElementById(id) as HTMLElement,
    ),
    log,
    say,
    sayWritten,
    changed: () => undefined,
    pictureKept: () => Promise.resolve(true),
    offerUndo: (offer) => {
      offers.push(offer);
    },
    loadPicture: () => Promise.reject(new Error("no pictures here")),
    remove,
  });
  store.subscribe(() => {
    sheet.follow();
  });
  const el = root.querySelector<HTMLElement>(".ar-sheet") as HTMLElement;
  const select = (id: string | null) => {
    store.dispatch(creatorSelectionActions.selected({ id }));
  };
  return {
    store,
    ctx,
    sheet,
    el,
    offers,
    say,
    sayWritten,
    remove,
    log,
    select,
    open: (id: string) => {
      select(id);
      store.dispatch(creatorSelectionActions.sheetOpening());
      store.dispatch(creatorSelectionActions.sheetOpened());
    },
    close: () => {
      store.dispatch(creatorSelectionActions.sheetClosed());
    },
    state: () => store.getState().creatorSelection,
    object: (id: string) =>
      ctx.tourDocument.objects().find((o) => o.object.id === id)
        ?.object as unknown as Record<string, unknown>,
    button: (act: string) =>
      el.querySelector<HTMLButtonElement>(`[data-act="${act}"]`),
    field: (name: string) =>
      el.querySelector<HTMLInputElement | HTMLTextAreaElement>(
        `[data-field="${name}"]`,
      ) as HTMLInputElement | HTMLTextAreaElement,
    marks: () =>
      [...el.querySelectorAll(".not-saved")].map((m) => m.textContent),
  };
}
type Page = ReturnType<typeof setUp>;

/** Types `text` into `field` without leaving it. */
function type(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  field.focus();
  field.value = text;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The long text's own text. */
const body = (page: Page) =>
  page.el.querySelector<HTMLTextAreaElement>(
    ".lw-writer textarea",
  ) as HTMLTextAreaElement;

beforeEach(() => {
  document.body.replaceChildren();
});

describe("the AR sheet, open and closed", () => {
  it("shows the selected item while it is open, and nothing before", () => {
    const page = setUp();
    page.select("free-model");
    expect(page.el.hidden).toBe(true);
    expect(page.el.textContent).toBe("");
    page.open("free-model");
    expect(page.el.hidden).toBe(false);
    expect(page.field("title").value).toBe("The arch");
    page.select("free-audio");
    expect(page.el.hidden).toBe(false);
    expect(page.button("view:toy")).toBeNull();
    page.select(null);
    expect(page.el.hidden).toBe(true);
    expect(page.button("delete")).toBeNull();
  });

  it("goes back to the item's card with its X", () => {
    // Why this test matters: X must not also let the item go; its card is
    // where Move and Delete are.
    const page = setUp();
    page.open("free-model");
    const x = page.button("close");
    expect(x?.getAttribute("aria-label")).toBe("Close");
    x?.click();
    expect(page.state()).toMatchObject({
      selected: "free-model",
      sheet: "closed",
    });
    expect(page.el.hidden).toBe(true);
  });

  it("holds the outcome's line and Undo while open, and gives them back in place", () => {
    // Why this test matters: the panel they stand in is covered. A line said
    // there would be said to nobody, and one left in the sheet would be gone
    // from the card.
    const page = setUp();
    const panel = document.getElementById("setup-panel") as HTMLElement;
    const order = () => [...panel.children].map((c) => c.id);
    for (let round = 0; round < 2; round++) {
      page.open("free-model");
      expect(order()).toEqual(["before", "after"]);
      expect(page.el.querySelector("#line + #undo")).not.toBeNull();
      page.close();
      expect(order()).toEqual(["before", "line", "undo", "after"]);
    }
    // Nor is a trace of the sheet left behind.
    expect([...panel.childNodes].filter((n) => n.nodeType === 8)).toEqual([]);
  });

  it("keeps a touch on it from picking what stands behind it", () => {
    const page = setUp();
    page.open("free-model");
    const touch = new Event("beforexrselect", {
      bubbles: true,
      cancelable: true,
    });
    page.field("title").dispatchEvent(touch);
    expect(touch.defaultPrevented).toBe(true);
  });
});

describe("every control of the AR sheet is answered", () => {
  const VIEW = /^(short-view|picture-view|video-view|view):/;
  const acts = (page: Page) =>
    [...page.el.querySelectorAll<HTMLElement>("[data-act]")].filter(
      (b) =>
        !(b instanceof HTMLInputElement) &&
        !(b instanceof HTMLButtonElement && b.disabled) &&
        b.getAttribute("aria-pressed") !== "true",
    );
  /** What a creator sees of a press. */
  const now = (page: Page) =>
    JSON.stringify([
      page.ctx.tourDocument.state().revision,
      page.say.mock.calls.length,
      page.remove.mock.calls.length,
      page.state(),
      page.el.innerHTML,
    ]);

  // Why: each control is pressed or typed as the creator does it, in the
  // first view the sheet itself switches to that draws it. One that changes
  // nothing and says nothing is a dead one.
  it.each([
    "shortText",
    "longText",
    "picture",
    "video",
    "audio",
    "model",
    "character",
  ])(
    "of a %s, in each of its views",
    (kind) => {
      const id = `free-${kind}`;
      const fresh = (view: string | null) => {
        const page = setUp();
        page.open(id);
        if (view !== null) page.button(view)?.click();
        return page;
      };
      const first = fresh(null);
      const views = [
        null,
        ...acts(first).flatMap(({ dataset: { act = "" } }) =>
          VIEW.test(act) ? [act] : [],
        ),
      ];
      const dead: string[] = [];
      const tried = new Set<string>();
      const news = (names: readonly string[]) =>
        names.filter((name) => !tried.has(name) && tried.add(name));
      for (const view of views) {
        const drawn = fresh(view);
        expect(drawn.marks()).toEqual([]);
        const names = acts(drawn).map((b) => b.dataset["act"] ?? "");
        expect(names).toContain("delete");
        for (const act of news(names)) {
          const page = fresh(view);
          const before = now(page);
          page.button(act)?.click();
          if (now(page) === before) dead.push(`${view ?? "as opened"}: ${act}`);
        }
        const fields = [
          ...drawn.el.querySelectorAll<HTMLElement>("[data-field]"),
        ].map((f) => f.dataset["field"] ?? "");
        for (const name of news(fields)) {
          const page = fresh(view);
          const before = now(page);
          const field = page.field(name);
          type(field, field.inputMode === "" ? "Other" : "3.5");
          field.blur();
          if (now(page) === before)
            dead.push(`${view ?? "as opened"}: ${name}`);
        }
      }
      expect(dead).toEqual([]);
    },
    60_000,
  );

  it("Delete is the page's own, for the item shown", () => {
    const page = setUp();
    page.open("free-picture");
    page.button("delete")?.click();
    expect(page.remove.mock.calls).toEqual([["free-picture"]]);
  });

  it("logs an edit and offers to take it back", () => {
    const page = setUp();
    page.open("free-model");
    page.button("view:toy")?.click();
    expect(page.object("free-model")["view"]).toBe("toy");
    expect(page.log).toHaveBeenCalledTimes(1);
    expect(page.offers).toHaveLength(1);
    void page.offers[0]?.run(false);
    expect(page.object("free-model")["view"]).toBe("placed");
    expect(page.button("view:placed")?.getAttribute("aria-pressed")).toBe(
      "true",
    );
  });
});

describe("the AR sheet about a station", () => {
  const GATE = `station:${STORY_STATION}`;
  const frame = (page: Page) =>
    page.ctx.tourDocument.state().stations.find((s) => s.id === STORY_STATION);
  const slide = (page: Page, to: number, kind: "input" | "change") => {
    const slider = page.el.querySelector<HTMLInputElement>(
      'input[type="range"]',
    ) as HTMLInputElement;
    slider.value = String(to);
    slider.dispatchEvent(new Event(kind, { bubbles: true }));
  };
  const enter = (page: Page, name: string, text: string) => {
    type(page.field(name), text);
    page.field(name).blur();
  };

  it("shows its name, description and radius, and nothing else", () => {
    // Why this test matters: a station's items are listed nowhere in AR, and
    // a Delete here would take everything in it along.
    const page = setUp();
    page.open(GATE);
    expect(page.el.hidden).toBe(false);
    expect(page.el.getAttribute("aria-label")).toBe("Edit the station");
    const names = (key: string) =>
      [...page.el.querySelectorAll<HTMLElement>(`[data-${key}]`)].map(
        (e) => e.dataset[key] ?? "",
      );
    expect(names("field").sort()).toEqual(["description", "radius", "title"]);
    expect(
      names("act").filter((act) => !/^(close|nav:.*|radius-slider)$/.test(act)),
    ).toEqual([]);
    expect(page.el.textContent).not.toMatch(/The book|The bell|Hello/);
    page.select("free-model");
    expect(page.el.getAttribute("aria-label")).toBe("Edit the selected item");
  });

  it("is reached from its item by the crumb, and lets it go with its X", () => {
    // Why this test matters: standing at an item is the usual way to its
    // station. X must not lead to a card: a station has none.
    const page = setUp();
    page.open("free-model");
    const id = `station:${stationIdOf("free-model")}`;
    const up = page.button(`nav:${id}`);
    expect(up).not.toBeNull();
    up?.click();
    expect(page.state()).toMatchObject({ selected: id, sheet: "open" });
    expect(page.field("radius")).not.toBeNull();
    page.button("close")?.click();
    expect(page.state()).toMatchObject({ selected: null, sheet: "closed" });
    expect(page.el.hidden).toBe(true);
  });

  it("writes each field, logs it and offers to take it back", () => {
    // Why this test matters: a station has no card, so this sheet is its only
    // editor in AR. A field that did not write, or an edit missing from the
    // log or the Undo, would show in no other place.
    const page = setUp();
    page.open(GATE);
    enter(page, "title", "The harbour");
    enter(page, "description", "By the water.");
    enter(page, "radius", "40");
    expect(frame(page)).toMatchObject({
      title: "The harbour",
      description: "By the water.",
      foundRadiusM: 40,
    });
    expect(page.log.mock.calls.map(([action]) => action.type)).toEqual(
      Array(3).fill("tourAuthoring/stationEdited"),
    );
    expect(page.offers).toHaveLength(3);
    void page.offers.at(-1)?.run(false);
    expect(frame(page)?.foundRadiusM).toBe(25);
    expect(page.field("radius").value).toBe("25.0");
  });

  it("tries a radius while the slider moves, and writes it once at its end", () => {
    // Why this test matters: the ring on the ground reads the tried radius.
    // One that stayed after the end, whatever the end was, would show a
    // border the tour does not have.
    const page = setUp();
    page.open(GATE);
    slide(page, 40, "input");
    expect(page.state().triedRadiusM).toBe(40);
    expect(frame(page)?.foundRadiusM).toBe(25);
    slide(page, 60, "input");
    slide(page, 60, "change");
    expect(frame(page)?.foundRadiusM).toBe(60);
    expect(page.offers).toHaveLength(1);
    expect(page.state().triedRadiusM).toBeNull();

    slide(page, 80, "input");
    document.dispatchEvent(new Event("pointercancel"));
    expect(page.state().triedRadiusM).toBeNull();
    slide(page, 80, "input");
    page.close();
    expect(page.state().triedRadiusM).toBeNull();
    expect(frame(page)?.foundRadiusM).toBe(60);
  });

  const HOLDS: Readonly<Record<string, (page: Page) => string>> = {
    "the question about earlier work is open": (page) => {
      page.store.dispatch(tourDraftActions.readStarted());
      const { generation } = selectTourDraft(page.store.getState());
      page.store.dispatch(
        tourDraftActions.found({ generation, text: "Saved" }),
      );
      page.store.draftGate.hold(() => undefined);
      return DRAFT_DECIDE_BEFORE_EDIT;
    },
    "a Finish runs": (page) => {
      page.ctx.tourDocument.finishClaimed();
      return FINISH_RUNS_WAIT;
    },
  };
  it.each(Object.keys(HOLDS))(
    "refuses its edits in words while %s, and keeps the text",
    (when) => {
      // Why this test matters: neither lets an edit through, and what the
      // creator typed must not be the price of that.
      const page = setUp();
      page.open(GATE);
      const why = HOLDS[when]!(page);
      enter(page, "title", "The harbour");
      expect(page.say.mock.lastCall?.[0]).toBe(why);
      expect(page.field("title").value).toBe("The harbour");
      expect(page.marks()).toEqual([NOT_SAVED]);
      page.say.mockClear();
      slide(page, 60, "input");
      slide(page, 60, "change");
      expect(page.say.mock.lastCall?.[0]).toBe(why);
      expect(page.state().triedRadiusM).toBeNull();
      expect(frame(page)).toMatchObject({
        title: "The town gate",
        foundRadiusM: 25,
      });
    },
  );

  it("keeps a refused name with its reason, also after it was closed", () => {
    // Why this test matters: a name a little too long is to be shortened,
    // not typed again.
    const page = setUp();
    page.open(GATE);
    enter(page, "title", TOO_LONG);
    expect(page.say).toHaveBeenCalledTimes(1);
    page.close();
    expect(page.sheet.holdsText()).toBe(true);
    page.open(GATE);
    expect(page.field("title").value).toBe(TOO_LONG);
    expect(page.marks()).toEqual([NOT_SAVED]);
  });

  it.each([
    ["title", "The harbour"],
    ["description", "By the water."],
  ])(
    "keeps no refused %s once an Undo gave the station another one",
    (name, text) => {
      // Why this test matters: the next draw gives such a text up. Counted
      // still, it would stop a Done over a text that stands in no field.
      const page = setUp();
      page.open(GATE);
      enter(page, name, text);
      enter(page, name, TOO_LONG);
      page.close();
      expect(page.sheet.holdsText()).toBe(true);
      void page.offers.at(-1)?.run(false);
      expect(page.sheet.holdsText()).toBe(false);
      page.open(GATE);
      expect(page.field(name).value).not.toBe(TOO_LONG);
    },
  );
});

describe("what the AR sheet says of an edit", () => {
  it("leaves how an edit and its Undo ended to the page's rule for late outcomes", async () => {
    // Why this test matters: a backup takes seconds on a slow phone, and the
    // sheet shows the page's one note. Said past that rule, "Saved ..." would
    // cover the failure of what the creator did since.
    const page = setUp();
    page.open("free-model");
    page.button("view:toy")?.click();
    const said = page.say.mock.lastCall?.[0];
    expect(said).toMatch(/^Saving the view of "The arch"/);
    expect(page.sayWritten).toHaveBeenCalledTimes(1);
    const [writes, outcome] = page.sayWritten.mock.lastCall!;
    expect(await writes).toBe(true);
    expect(outcome(true)).toMatchObject({ failed: false });
    expect(outcome(true).text).toMatch(/^Saved the view of "The arch"/);
    expect(outcome(false)).toMatchObject({ failed: true });
    expect(page.say.mock.lastCall?.[0], "said by the page alone").toBe(said);

    await page.offers.at(-1)?.run(false);
    expect(page.sayWritten).toHaveBeenCalledTimes(2);
    const undone = page.sayWritten.mock.lastCall![1];
    expect(undone(false)).toMatchObject({ failed: true });
    expect(undone(true)).toEqual({
      text: 'Undone: the view of "The arch".',
      failed: false,
    });
    // The edit is gone, so its own outcome has nothing to say.
    expect(outcome(false)).toEqual({ text: "", failed: false });
  });
});

describe("the text typed in the AR sheet", () => {
  /** Each way out of the sheet or to another item. */
  const LEAVES: Readonly<Record<string, (page: Page) => void>> = {
    "the sheet closes": (page) => {
      page.close();
    },
    "the selection goes": (page) => {
      page.select(null);
    },
    "another item is tapped": (page) => {
      page.select("free-audio");
    },
  };

  // Why: a tap on the scene or on another item does not blur the field
  // first, and the item it was typed for is no longer the selected one.
  it.each(Object.keys(LEAVES))("is written to its own item when %s", (how) => {
    const page = setUp();
    page.open("free-model");
    type(page.field("title"), "The tower");
    LEAVES[how]?.(page);
    expect(page.object("free-model")["title"]).toBe("The tower");
    expect(page.object("free-audio")["title"]).toBeUndefined();

    page.open("free-longText");
    type(body(page), "New.");
    LEAVES[how]?.(page);
    expect(page.object("free-longText")["body"]).toBe("New.");
  });

  it("stays in its field, marked, when it is refused", () => {
    // Why this test matters: a caption a little too long is to be shortened,
    // not typed again. It must outlive a redraw and the sheet itself.
    const page = setUp();
    page.open("free-model");
    type(page.field("title"), TOO_LONG);
    page.field("title").blur();
    expect(page.object("free-model")["title"]).toBe("The arch");
    expect(page.say).toHaveBeenCalledTimes(1);
    const stands = () => {
      expect(page.field("title").value).toBe(TOO_LONG);
      expect(page.marks()).toEqual([NOT_SAVED]);
    };
    stands();
    page.button("view:toy")?.click();
    stands();
    page.close();
    page.open("free-model");
    stands();
  });

  it("stays in its field while the question about earlier work is open", () => {
    // Why this test matters: every edit is refused then, and the creator has
    // to leave AR to answer. What they typed must not be the price.
    const page = setUp();
    page.open("free-model");
    page.store.dispatch(tourDraftActions.readStarted());
    const { generation } = selectTourDraft(page.store.getState());
    page.store.dispatch(tourDraftActions.found({ generation, text: "Saved" }));
    page.store.draftGate.hold(() => undefined);
    type(page.field("title"), "The tower");
    page.field("title").blur();
    page.button("view:toy")?.click();
    expect(page.object("free-model")).toMatchObject({
      title: "The arch",
      view: "placed",
    });
    expect(page.say.mock.calls.map(([text]) => text)).toEqual([
      DRAFT_DECIDE_BEFORE_EDIT,
      DRAFT_DECIDE_BEFORE_EDIT,
    ]);
    expect(page.field("title").value).toBe("The tower");
    expect(page.marks()).toEqual([NOT_SAVED]);
  });

  it.each([
    ["free-shortText", "caption"],
    ["free-model", "title"],
  ])(
    "does not count once the tour's own value is another one (%s)",
    (id, key) => {
      // Why this test matters: a pin refused in AR is put right in the
      // page's list. Asked about it still, the creator would look for a text
      // that Edit does not show any more.
      const page = setUp();
      page.open(id);
      type(page.field("title"), TOO_LONG);
      page.field("title").blur();
      page.close();
      const change = (to: Record<string, unknown>) => {
        const now = page.object(id) as unknown as TourObject;
        page.ctx.tourDocument.edit({ ...now, ...to }, "it");
      };
      change({ view: id === "free-model" ? "toy" : "sign" });
      expect(page.sheet.holdsText(), "another change of it").toBe(true);
      change({ [key]: "Put right" });
      expect(page.sheet.holdsText()).toBe(false);
      page.open(id);
      expect(page.field("title").value).toBe("Put right");
      expect(page.marks()).toEqual([]);
    },
  );

  // Why: the same tour opened again, or a copy of it, has the same item ids.
  // A text refused in the first must not stand in the second as if it had
  // been typed there.
  it("does not show in the next tour that is opened", () => {
    const page = setUp();
    page.open("free-model");
    type(page.field("title"), TOO_LONG);
    page.field("title").blur();
    page.open("free-longText");
    type(body(page), TOO_LONG.repeat(20));
    page.close();
    expect(page.object("free-longText")["body"]).toBe("Old.");
    expect(page.sheet.holdsText()).toBe(true);
    page.open("free-longText");
    expect(body(page).value).toBe(TOO_LONG.repeat(20));

    page.ctx.tourDocument.open(inspectorTour());
    expect(page.sheet.holdsText()).toBe(false);
    page.open("free-longText");
    expect(body(page).value).toBe("Old.");
    page.open("free-model");
    expect(page.field("title").value).toBe("The arch");
    expect(page.marks()).toEqual([]);
  });
});

describe("the AR sheet's height", () => {
  const SEEN = 800;
  const share = (page: Page) =>
    Number(page.el.style.getPropertyValue("--ar-sheet-share"));
  function dragged(page: Page) {
    const grip = page.el.querySelector(".ar-sheet-grip") as HTMLElement;
    page.el.getBoundingClientRect = () => {
      const height = SEEN * share(page);
      return {
        top: SEEN - height,
        bottom: SEEN,
        height,
      } as DOMRect;
    };
    const send = (type: string, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, { pointerId: 7, clientY: y, isPrimary: true });
      grip.dispatchEvent(event);
    };
    // A finger lands 10 px under the edge: the edge follows it from there.
    const at = (part: number) => SEEN * (1 - part) + 10;
    return {
      down: () => {
        send("pointerdown", at(share(page)));
      },
      to: (part: number) => {
        send("pointermove", at(part));
      },
      up: () => {
        send("pointerup", 0);
      },
      cancel: () => {
        send("pointercancel", 0);
      },
    };
  }

  it("follows the finger, never over its upper limit", () => {
    const page = setUp();
    page.open("free-model");
    expect(share(page)).toBe(SHEET_SHARE);
    const drag = dragged(page);
    drag.down();
    drag.to(0.5);
    expect(share(page)).toBeCloseTo(0.5, 6);
    drag.to(0.95);
    expect(share(page)).toBe(SHEET_LIMITS.max);
    drag.up();
    expect(share(page)).toBe(SHEET_LIMITS.max);
    drag.to(0.4);
    expect(share(page), "after the finger left").toBe(SHEET_LIMITS.max);
  });

  it("rests at its lower limit, and goes when it is let go far below", () => {
    const page = setUp();
    page.open("free-model");
    const drag = dragged(page);
    drag.down();
    drag.to(0.22);
    drag.up();
    expect(share(page)).toBe(SHEET_LIMITS.min);
    drag.down();
    drag.to(0.1);
    expect(page.state().sheet).toBe("open");
    drag.up();
    expect(page.state()).toMatchObject({
      selected: "free-model",
      sheet: "closed",
    });
    page.open("free-model");
    expect(share(page), "opened again").toBe(SHEET_SHARE);
  });

  it("goes back to where it stood when the drag is taken away", () => {
    const page = setUp();
    page.open("free-model");
    const drag = dragged(page);
    drag.down();
    drag.to(0.1);
    drag.cancel();
    expect(share(page)).toBe(SHEET_SHARE);
    expect(page.state().sheet).toBe("open");
  });

  it("can be dragged again after it was closed under the finger", () => {
    // Why this test matters: AR can end while a finger holds the edge, and
    // the browser may never tell how that touch ended. The sheet would keep
    // waiting for it, and its edge would be stuck in every later visit.
    const page = setUp();
    page.open("free-model");
    const drag = dragged(page);
    drag.down();
    drag.to(0.5);
    page.close();
    page.open("free-model");
    expect(share(page)).toBe(SHEET_SHARE);
    drag.to(0.3);
    expect(share(page), "by the finger of before").toBe(SHEET_SHARE);
    drag.down();
    drag.to(0.4);
    expect(share(page)).toBeCloseTo(0.4, 6);
    expect(page.el.dataset["dragging"]).toBe("");
    page.close();
    expect(page.el.dataset["dragging"]).toBeUndefined();
  });
});
