/**
 * Why these tests matter: a kind's own part of the item inspector (a
 * model's notes and sections, a long text's writer) is its panel, one row
 * per kind in `KIND_PANELS`, so the inspector draws no kind by name and a
 * new kind brings its inspector as one row. These hold that every kind of
 * the format has a row, that exactly the short text, the long text, the
 * picture, the video and the model have a panel today, that each draws what the inspector used to draw itself and
 * answers its own buttons (and no other), and that the inspector puts a
 * panel's pieces in their places and draws no kind's parts without one.
 *
 * @vitest-environment jsdom
 */
import { tourBlockKinds } from "gps-plus-slam-app-framework/ar/tour-kinds";
import { describe, expect, it, vi } from "vitest";
import { drawInspector } from "../editor-shell/shell-inspector.js";
import type { ShellPictures } from "../editor-shell/shell-pictures.js";
import type { KindPanelDraw, PanelItem } from "./kind-panel.js";
import {
  KIND_PANELS,
  createKindPanels,
  type PanelContext,
} from "./kind-panels.js";

const PARTS: NonNullable<PanelItem["model"]> = {
  view: "placed",
  notes: [{ title: "Crown", text: "", position: [0, 1, 0] }],
  notesFull: false,
  sections: [{ name: "Cut", position: [0, 0.5, 0], normal: [0, 0, 1] }],
  sectionsFull: false,
  animation: { name: "Swing", autoplay: false },
  focus: null,
  pick: null,
};

function item(over: Partial<PanelItem> = {}): PanelItem {
  return {
    kind: "item",
    itemKind: "model",
    title: "Oak",
    sub: "3D model in Gate",
    stationId: "s",
    text: null,
    extent: null,
    fields: [],
    model: PARTS,
    longText: null,
    video: null,
    offset: { northM: 0, upM: 0, eastM: 0 },
    headingDeg: 0,
    turns: true,
    folder: null,
    groundOffM: null,
    ...over,
  };
}

const LONG = item({
  itemKind: "longText",
  title: "The gate",
  model: null,
  longText: {
    blockId: "t",
    view: "reading",
    title: "The gate",
    body: "It was built in 1410.",
    hasNarration: false,
    narrationKey: "null|",
    over: "Gate",
    pictures: [],
  },
});

const PIN = item({
  itemKind: "shortText",
  text: "Hi",
  model: null,
});

function context() {
  const edits = {
    block: vi.fn((): "written" => "written"),
    view: vi.fn((): "written" => "written"),
    model: vi.fn((): "written" => "written"),
    narration: vi.fn(() =>
      Promise.resolve({ kind: "refused" as const, reason: "none" }),
    ),
    editNarration: vi.fn(() => Promise.resolve("written" as const)),
  };
  const ctx: PanelContext = {
    document,
    box: document.createElement("div"),
    inspectorRoot: document.createElement("div"),
    treeRoot: null,
    edits,
    loadPicture: () => Promise.reject(new Error("no pictures here")),
    say: vi.fn(),
    changed: vi.fn(),
    pickAsked: vi.fn(),
    pointPickAsked: vi.fn(),
    focused: vi.fn(),
    lookFrom: vi.fn(() => true),
  };
  return { ctx, edits };
}

const acts = (nodes: readonly Element[]) =>
  nodes.map((n) => n.getAttribute("data-act"));

describe("KIND_PANELS", () => {
  it("has a row for every kind of the format, in its order", () => {
    expect(Object.keys(KIND_PANELS)).toEqual(tourBlockKinds());
  });

  it("gives a panel to the short text, the long text, the picture, the video and the model only", () => {
    const with_ = Object.entries(KIND_PANELS)
      .filter(([, panel]) => panel !== null)
      .map(([kind]) => kind);
    expect(with_).toEqual([
      "shortText",
      "longText",
      "picture",
      "video",
      "model",
    ]);
  });
});

describe("createKindPanels", () => {
  it("draws nothing for no selection and for a kind without a panel", () => {
    const panels = createKindPanels(context().ctx);
    expect(panels.sync(null)).toBeNull();
    expect(panels.sync(PIN)).toBeNull();
  });

  it("draws the selected kind's panel, even when another panel also draws", () => {
    // Why: every panel follows the selection, and one that draws without
    // being selected must not cover the selected kind's draw.
    const panel = (title: string) => () => ({
      sync: () => ({ title }) as unknown as KindPanelDraw,
      act: () => false,
      flush: () => undefined,
    });
    const panels = createKindPanels(context().ctx, {
      ...KIND_PANELS,
      shortText: panel("short"),
      model: panel("model"),
    });
    expect(panels.sync(PIN)).toEqual({ title: "short" });
  });

  // The size is the item's, drawn by the shell for any item with one.
  it("draws a model's view, clip, notes and sections as its parts", () => {
    const draw = createKindPanels(context().ctx).sync(item());
    expect(draw).not.toBeNull();
    expect(draw?.kept).toBeNull();
    expect(draw?.ownsFields).toBe(false);
    expect(draw?.title()).toBeNull();
    expect(draw?.head()).toEqual([]);
    expect(draw?.parts().map((p) => p.className)).toEqual([
      "isec mview",
      "isec manim",
      "isec mnotes",
      "isec msections",
    ]);
  });

  it("answers a model's own buttons, and no other or another kind's", () => {
    const { ctx, edits } = context();
    const panels = createKindPanels(ctx);
    const model = item();
    panels.sync(model);
    expect(panels.act("view:ghost", model, "m")).toBe(true);
    expect(edits.model).toHaveBeenCalledWith("m", {
      kind: "view",
      view: "ghost",
    });
    expect(panels.act("note-add", model, "m")).toBe(true);
    expect(ctx.pickAsked).toHaveBeenCalledWith({ what: "note-add" });
    expect(panels.act("note:0", model, "m")).toBe(true);
    expect(ctx.focused).toHaveBeenCalledWith({ part: "note", index: 0 });
    expect(panels.act("delete", model, "m")).toBe(false);
    expect(panels.act("view:ghost", PIN, "p")).toBe(false);
    expect(edits.model).toHaveBeenCalledTimes(1);
  });

  it("draws a long text's writer, its typed title and its head buttons", () => {
    const panels = createKindPanels(context().ctx);
    const draw = panels.sync(LONG);
    expect(draw?.kept).toBeInstanceOf(HTMLElement);
    expect(draw?.ownsFields).toBe(true);
    const title = draw?.title();
    expect(title).toBeInstanceOf(HTMLInputElement);
    expect((title as HTMLInputElement).dataset["field"]).toBe("title");
    expect((title as HTMLInputElement).defaultValue).toBe("The gate");
    expect(acts(draw?.head() ?? [])).toEqual(["lt-preview", "lt-wide"]);
    const before = draw?.key;
    expect(panels.act("lt-wide", LONG, "t")).toBe(true);
    expect(panels.sync(LONG)?.key).not.toBe(before);
    expect(panels.act("lt-wide", item(), "m")).toBe(false);
  });
});

/** Why: a page without a 3D view to click in, a voice to read or a poster
 *  to write hands those inputs to no panel. A control drawn all the same
 *  would do nothing when pressed, or say so only then; a heading or a box
 *  left for it would read as something broken. Each input is therefore
 *  held twice: given, its control is there and works; missing, neither
 *  the control nor a place for it. */
describe("a panel without one of its inputs", () => {
  const VP = {
    northM: 0,
    upM: 1.6,
    eastM: 2,
    facingDeg: 0,
    pitchDeg: 0,
    lensDeg: 60,
    distanceM: 3,
  };
  const pointing = item({
    itemKind: "shortText",
    text: "Hi",
    model: null,
    shortText: {
      view: "sign",
      choices: [],
      point: { id: "p", at: [1, 0, 0], picking: false },
    },
  });
  const pictureOf = (view: string, viewpoint: typeof VP | null) =>
    item({
      itemKind: "picture",
      model: null,
      picture: { view, showTag: true, imagePath: null, viewpoint },
    });
  const videoOf = (view: string, viewpoint: typeof VP | null) =>
    item({
      itemKind: "video",
      model: null,
      video: {
        blockId: "v",
        view,
        choices: [],
        captions: "",
        clipPath: "content/clip.mp4",
        posterPath: null,
        viewpoint,
      },
    });

  /** The context with `poster` and `pictureViewpoint` too: everything a
   *  page can give. */
  function full() {
    const { ctx } = context();
    const edits = {
      ...ctx.edits,
      pictureTag: vi.fn((): "written" => "written"),
      pictureViewpoint: vi.fn((): "written" => "written"),
      poster: vi.fn(() => Promise.resolve("written" as const)),
    };
    return { ...ctx, edits };
  }
  function without<K extends string>(from: object, ...names: K[]) {
    return Object.fromEntries(
      Object.entries(from).filter(([k]) => !names.includes(k as K)),
    );
  }
  const lacking = (...names: (keyof PanelContext)[]) =>
    without(full(), ...names) as unknown as PanelContext;
  const lackingEdits = (...names: string[]) => {
    const ctx = full();
    return {
      ...ctx,
      edits: without(ctx.edits, ...names),
    } as unknown as PanelContext;
  };

  /** What `ctx`'s panel draws of `model`, in one box. */
  function drawn(ctx: PanelContext, model: PanelItem) {
    const panels = createKindPanels(ctx);
    const draw = panels.sync(model);
    const box = document.createElement("div");
    if (draw !== null) {
      if (draw.kept !== null) box.append(draw.kept);
      box.append(...draw.head(), ...draw.parts());
    }
    return { panels, box };
  }
  const has = (box: Element, act: string) =>
    box.querySelector(`[data-act="${act}"]`) !== null;
  const press = (box: Element, selector: string) => {
    box.querySelector<HTMLElement>(selector)?.click();
  };

  it("a long text without its narration has no narration part and no offer of one", () => {
    const given = drawn(full(), LONG).box;
    expect(given.querySelector(".lw-nsec")).not.toBeNull();
    press(given, '[data-lw="view:captions"]');
    expect(given.querySelector('[data-lw="add-narration"]')).not.toBeNull();

    for (const missing of [
      ["narration", "editNarration"],
      ["narration"],
      ["editNarration"],
    ]) {
      const box = drawn(lackingEdits(...missing), LONG).box;
      expect(box.querySelector(".lw-wsec")).not.toBeNull();
      expect(box.querySelector(".lw-nsec")).toBeNull();
      // By a press, and by the arrow keys along the views.
      press(box, '[data-lw="view:captions"]');
      expect(box.querySelector('[data-lw="add-narration"]')).toBeNull();
      box
        .querySelector('[data-lw="view:reading"]')
        ?.dispatchEvent(
          new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }),
        );
      expect(box.querySelector(".lw-vdesc")?.textContent).toContain("Captions");
      expect(box.querySelector('[data-lw="add-narration"]')).toBeNull();
    }
  });

  it("a long text without a 3D view or a dock has no preview and no width button", () => {
    expect(acts([...drawn(full(), LONG).box.querySelectorAll("[data-act]")])) //
      .toEqual(["lt-preview", "lt-wide"]);
    const { box, panels } = drawn(lacking("box", "inspectorRoot"), LONG);
    expect(box.querySelectorAll("[data-act]").length).toBe(0);
    expect(panels.act("lt-preview", LONG, "t")).toBe(false);
    expect(panels.act("lt-wide", LONG, "t")).toBe(false);
  });

  it("a short text without the pick has no Pick in 3D, and still its boxes and Clear", () => {
    const ctx = full();
    const given = drawn(ctx, pointing);
    expect(has(given.box, "short-point:pick")).toBe(true);
    expect(given.panels.act("short-point:pick", pointing, "p")).toBe(true);
    expect(ctx.pointPickAsked).toHaveBeenCalledWith(true);

    const { box, panels } = drawn(lacking("pointPickAsked"), pointing);
    expect(has(box, "short-point:pick")).toBe(false);
    expect(panels.act("short-point:pick", pointing, "p")).toBe(false);
    expect(has(box, "short-point:clear")).toBe(true);
    expect(has(box, "short-point-x")).toBe(true);
  });

  it("a model without the pick has nothing that waits for a click on it", () => {
    const waits = [
      "note-place:0",
      "section-place:0",
      "note-add",
      "section-add",
    ];
    const given = drawn(full(), item()).box;
    for (const act of waits) expect(has(given, act), act).toBe(true);

    const { box, panels } = drawn(lacking("pickAsked"), item());
    for (const act of waits) {
      expect(has(box, act), act).toBe(false);
      expect(panels.act(act, item(), "m"), act).toBe(false);
    }
    // What needs no click stays, and nothing speaks of a click.
    for (const act of ["note-delete:0", "section-delete:0", "section-flip:0"]) {
      expect(has(box, act), act).toBe(true);
    }
    expect(panels.act("note-delete:0", item(), "m")).toBe(true);
    expect(box.textContent).not.toMatch(/click/i);
    // No heading over notes and sections that are none and cannot be added.
    const bare = item({ model: { ...PARTS, notes: [], sections: [] } });
    const empty = drawn(lacking("pickAsked"), bare).box;
    expect(empty.querySelector(".mnotes, .msections")).toBeNull();
    expect(empty.querySelector(".mview")).not.toBeNull();
    expect(
      drawn(full(), bare).box.querySelectorAll(".mnotes, .msections").length,
    ).toBe(2);
  });

  it("a model without a focus numbers its notes and sections as text", () => {
    const given = drawn(full(), item()).box;
    expect(has(given, "note:0") && has(given, "section:0")).toBe(true);
    const { box, panels } = drawn(lacking("focused"), item());
    expect(has(box, "note:0") || has(box, "section:0")).toBe(false);
    expect(panels.act("note:0", item(), "m")).toBe(false);
    expect(panels.act("section:0", item(), "m")).toBe(false);
    expect(
      [...box.querySelectorAll(".badge")].map((b) => b.textContent),
    ).toEqual(["1", "1"]);
    expect(panels.act("note-delete:0", item(), "m")).toBe(true);
  });

  it.each([
    ["picture", pictureOf("thenNow", VP), "picture"],
    ["video", videoOf("standHere", VP), "video"],
  ])("a %s without the 3D view has no look from the viewpoint", (_, m, act) => {
    expect(has(drawn(full(), m).box, `${act}-look-from`)).toBe(true);
    const { box, panels } = drawn(lacking("lookFrom"), m);
    expect(has(box, `${act}-look-from`)).toBe(false);
    expect(panels.act(`${act}-look-from`, m, "x")).toBe(false);
    expect(box.querySelector('[data-field="vp-north"]')).not.toBeNull();
  });

  // Why: a switch to a view seen from a viewpoint gives an item without
  // one its first (`inspector-write-rules.ts`), so on a page that edits no
  // viewpoint such a chip would write one nobody there can see or put right.
  it.each([
    ["picture", pictureOf, "picture-view:plane", "picture-view:thenNow"],
    ["video", videoOf, "video-view:screen", "video-view:standHere"],
  ] as const)(
    "a %s without the viewpoint edit offers no view that would make one",
    (_, of, plain, seen) => {
      const [now, view] = [plain, seen].map((a) => a.split(":")[1] ?? "");
      const none = of(now ?? "", null);
      expect(has(drawn(full(), none).box, seen)).toBe(true);
      const ctx = lackingEdits("pictureViewpoint");
      const { box, panels } = drawn(ctx, none);
      expect(has(box, plain)).toBe(true);
      expect(has(box, seen)).toBe(false);
      expect(panels.act(seen, none, "x")).toBe(false);
      expect(ctx.edits.view).not.toHaveBeenCalled();
      // One that has a viewpoint, or stands in that view, keeps the chip.
      expect(has(drawn(ctx, of(now ?? "", VP)).box, seen)).toBe(true);
      expect(has(drawn(ctx, of(view ?? "", null)).box, seen)).toBe(true);
    },
  );

  it("a video without the poster edit has no frame button and no line for it", () => {
    const m = videoOf("screen", null);
    const given = drawn(full(), m).box;
    expect(given.querySelector(".vprev-frame")).not.toBeNull();
    const box = drawn(lackingEdits("poster"), m).box;
    expect(box.querySelector(".vprev-play")).not.toBeNull();
    expect(box.querySelector(".vprev-frame, .vprev-note")).toBeNull();
  });
});

describe("the inspector and a panel", () => {
  const pictures = {
    show: vi.fn(),
    clear: vi.fn(),
  } as unknown as ShellPictures;

  function dock() {
    const root = document.createElement("div");
    const head = document.createElement("div");
    const body = document.createElement("div");
    root.append(head, body);
    document.body.replaceChildren(root);
    return { root, head, body };
  }

  it("draws no model parts of an item without its panel", () => {
    const d = dock();
    drawInspector(d, item(), { folded: false, positionOpen: false }, pictures);
    expect(d.body.querySelector(".mview, .mnotes, .msections")).toBeNull();
    expect(d.body.querySelector('[data-field="size"]')).toBeNull();
  });

  it("puts a panel's title, head buttons, kept node and parts in their places", () => {
    const d = dock();
    const kept = document.createElement("div");
    kept.className = "kept";
    const button = document.createElement("button");
    button.dataset["act"] = "own";
    const title = document.createElement("span");
    title.className = "own-title";
    const part = document.createElement("div");
    part.className = "own-part";
    const panel: KindPanelDraw = {
      key: "k",
      kept,
      ownsFields: true,
      title: () => title,
      head: () => [button],
      parts: () => [part],
    };
    drawInspector(
      d,
      item({
        fields: [
          {
            name: "title",
            label: "Title",
            value: "Oak",
            prose: false,
            max: 80,
            unit: "codePoints",
            required: false,
          },
        ],
      }),
      { folded: false, positionOpen: false },
      pictures,
      panel,
    );
    const head = [...d.head.children];
    expect(head.indexOf(title)).toBeGreaterThan(0);
    expect(acts(head).slice(head.indexOf(title) + 1)).toEqual([
      "own",
      "fold",
      "close",
    ]);
    const body = [...d.body.children];
    expect(body[0]?.className).toBe("sub");
    expect(body[1]).toBe(kept);
    const acted = body.findIndex((n) => n.classList.contains("acts"));
    expect(body.indexOf(part)).toBeGreaterThan(acted);
    expect(d.body.querySelector('[data-field="title"]')).toBeNull();
  });
});
