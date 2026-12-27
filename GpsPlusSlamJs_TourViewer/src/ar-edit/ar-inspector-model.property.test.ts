// @vitest-environment jsdom
/**
 * Why these tests matter: the inspector is written for the desktop, and it
 * grows there. In AR a button the phone cannot answer looks like one that
 * is broken, and one that writes a place by a typed number would undo what
 * the creator set by hand. So whatever item is selected, in whatever view
 * and with whatever parts, what is really drawn is on AR's list, and what
 * is on the list really reaches a command that takes it: each drawn button
 * is pressed and each drawn field typed here, on the page's own commands
 * over a real tour. A button the inspector or a kind's panel gains later
 * turns this red until AR's list says what answers it.
 */
import fc from "fast-check";
import { beforeEach, describe, expect, it } from "vitest";

import {
  TOUR_FREE_BLOCK_VIEWS,
  type TourBlockKind,
} from "gps-plus-slam-app-framework/ar/tour-blocks";
import {
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";

import { inspectorEdit } from "../editor/editor-shell/inspector-edits.js";
import {
  buildInspector,
  type InspectorModel,
} from "../editor/editor-shell/inspector-model.js";
import { drawInspector } from "../editor/editor-shell/shell-inspector.js";
import type { ShellPictures } from "../editor/editor-shell/shell-pictures.js";
import type { KindPanels } from "../editor/kind-panels/kind-panels.js";
import { KIND_EDIT, type FieldSpec } from "../kinds/edit-kinds.js";
import { editorStore } from "../test-support/editor-store.js";
import { STORY_KINDS } from "../test-support/inspector-edits.js";
import { inspectorTour } from "../test-support/inspector-tour.js";
import { stationContent, storyOf } from "../test-support/station-content.js";
import { stationIdOf, tourOf } from "../test-support/tour-of.js";
import { createTourViewerSession } from "../tour-viewer-session.js";
import {
  createArEditCommands,
  type ArEditCommands,
} from "./ar-edit-commands.js";
import {
  arActAnswer,
  arFieldAnswer,
  arInspectorModel,
  arWriterAnswer,
  type ArInspectorModel,
} from "./ar-inspector-model.js";
import { createArPanels } from "./ar-panels.js";

const RUNS = 10;
const SLOW_MS = 180_000;
const ITEM = "it";

const pictures: ShellPictures = {
  show: () => undefined,
  sweep: () => undefined,
  clear: () => undefined,
};

/** Every kind in every view a free item stands in. */
const LOOKS = (Object.keys(TOUR_FREE_BLOCK_VIEWS) as TourBlockKind[]).flatMap(
  (kind) => TOUR_FREE_BLOCK_VIEWS[kind].map((view) => ({ kind, view })),
);

/** What an item cannot be without, by kind. */
const BASE: Readonly<Record<TourBlockKind, object>> = {
  shortText: { caption: "The gate" },
  // With a part the writer shows as typed, which its callout and its list
  // are about.
  longText: { title: "The wall", body: "Old.\n\nAnd `high`." },
  picture: {
    image: "shot",
    imageAsset: { id: "shot", path: "content/shot.png", kind: "image" },
    widthM: 1,
  },
  video: { video: "clip", widthM: 2 },
  audio: { audio: "sound" },
  model: { asset: "mesh", sizeM: 1 },
  character: { name: "Ida", image: "cut" },
};

/** A value the file may hold in the field `spec`; undefined: left out. */
function stored(spec: FieldSpec): fc.Arbitrary<unknown> {
  const { number, choice } = spec;
  if (number !== undefined) {
    const span = number.max - number.min;
    // The quiet edge of a sound's zone is the lower half, so that its reach
    // is never the smaller of the two.
    const share = spec.name === "minM" ? 0.25 : 0.75;
    const value = (number.min + span * share) / (number.scale ?? 1);
    return number.required
      ? fc.constant(value)
      : fc.option(fc.constant(value), { nil: undefined });
  }
  const some: readonly unknown[] =
    choice !== undefined
      ? choice.values.map((v) => v.value)
      : spec.flag === true
        ? [true]
        : spec.colour === true
          ? ["#aabbcc"]
          : spec.typed === "point"
            ? [[1, 0, 3]]
            : spec.typed === "tag"
              ? ["de"]
              : ["A text"];
  return fc.option(fc.constantFrom(...some), { nil: undefined });
}

const SPOT = fc.constantFrom<readonly [number, number, number]>(
  [0, 1, 0],
  [0.5, 0, 0.25],
);
const NORMAL = fc.constantFrom<readonly [number, number, number]>(
  [0, 1, 0],
  [1, 0, 0],
);

/** A model's notes, sections and clip. */
const MODEL_PARTS = fc.record(
  {
    annotations: fc.array(
      fc.record(
        {
          position: SPOT,
          normal: NORMAL,
          title: fc.constant("Top"),
          text: fc.constant("What it is"),
        },
        { requiredKeys: ["position", "normal", "title"] },
      ),
      { minLength: 1, maxLength: 3 },
    ),
    sections: fc.array(
      fc.record({ name: fc.constant("Half"), position: SPOT, normal: NORMAL }),
      { minLength: 1, maxLength: 3 },
    ),
    animation: fc.record({ name: fc.constant("Walk"), autoplay: fc.boolean() }),
  },
  { requiredKeys: [] },
);

/** A picture's or a video's viewpoint, and a picture's tag. */
const VIEWPOINT = fc.record(
  {
    viewpoint: fc.constant({
      position: [1, 1.6, -3],
      rotation: [0, 0, 0, 1],
      hfovDeg: 60,
      distanceM: 4,
    }),
  },
  { requiredKeys: [] },
);
const TAG = fc.record({ showTag: fc.boolean() }, { requiredKeys: [] });

/** The rest of an item of `kind`: what its fields do not name. */
function more(kind: TourBlockKind): fc.Arbitrary<object> {
  if (kind === "model") return MODEL_PARTS;
  if (kind === "video") return VIEWPOINT;
  if (kind !== "picture") return fc.constant({});
  return fc.tuple(VIEWPOINT, TAG).map(([a, b]) => ({ ...a, ...b }));
}

/** The item of `kind` in `view` with `rest`. */
function itemOf(kind: TourBlockKind, view: string, rest: object): TourObject {
  return {
    ...BASE[kind],
    ...rest,
    id: ITEM,
    kind,
    view,
    geo: { lat: 48.52, lon: 9.05, alt: 340, rotation: [0, 0, 0, 1] },
  } as unknown as TourObject;
}

/** The states the generated items reach seldom or never, by kind: each is
 *  checked on every run. */
function always(kind: TourBlockKind, view: string): [TourObject][] {
  const one = (rest: object): [TourObject][] => [[itemOf(kind, view, rest)]];
  if (kind === "longText") {
    return one({ narration: { audio: "sound", synthetic: false } });
  }
  if (kind === "shortText" && view === "ground") return one({ style: "floor" });
  if (kind === "video" && view !== "standHere") {
    return one({ start: "near", withinM: 5 });
  }
  return [];
}

/** A free item of `kind` in `view` as a file may hold it. */
function itemIn(kind: TourBlockKind, view: string): fc.Arbitrary<TourObject> {
  const specs = (KIND_EDIT[kind].fields as readonly FieldSpec[]).filter(
    (spec) => spec.views?.includes(view) ?? true,
  );
  return fc
    .tuple(fc.tuple(...specs.map(stored)), more(kind))
    .map(([values, rest]) => {
      const typed = Object.fromEntries(
        specs.flatMap((spec, i) =>
          values[i] === undefined ? [] : [[spec.name, values[i]]],
        ),
      );
      return itemOf(kind, view, { ...typed, ...rest });
    });
}

/** A tour with `item` free at its station, beside a story it could move
 *  into and another station it could move to, read by the format's own
 *  reader. */
function tourWith(item: TourObject): TourManifest {
  const story = storyOf("tale", [
    {
      id: "word",
      kind: "shortText",
      view: "card",
      caption: "Hello",
      pose: { position: [2, 0, 1], rotation: [0, 0, 0, 1] },
    },
  ] as unknown as Parameters<typeof storyOf>[1]);
  const withStory = (tour: TourManifest): TourManifest => ({
    ...tour,
    stations: tour.stations.map((s) =>
      s.id === stationIdOf(ITEM)
        ? { ...s, children: [...s.children, story] }
        : s,
    ),
  });
  return parseTourManifest(
    JSON.parse(
      serializeTourManifest(
        withStory(
          tourOf([item], {
            stations: [
              {
                id: "other",
                title: "The mill",
                geo: {
                  lat: 48.521,
                  lon: 9.05,
                  alt: 340,
                  rotation: [0, 0, 0, 1],
                },
                activateRadiusM: 50,
                foundRadiusM: 25,
                hint: "arrow",
                ...stationContent([]),
              },
            ],
            tourId: "0123456789abcdef".repeat(2),
            assets: [
              { id: "clip", path: "content/clip.mp4", kind: "video" },
              { id: "sound", path: "content/sound.mp3", kind: "audio" },
              { id: "mesh", path: "content/mesh.glb", kind: "model" },
              { id: "cut", path: "content/cut.png", kind: "image" },
            ],
          }),
        ),
      ),
    ),
  );
}

type Command = keyof ArEditCommands;

/** The AR page over `tour` with `selected` open in its inspector. */
interface Page {
  readonly model: ArInspectorModel;
  readonly panels: KindPanels;
  readonly commands: ArEditCommands;
  readonly tour: TourManifest;
  /** The commands asked since `again`, and what each said. */
  readonly asked: { readonly command: Command; readonly refused: boolean }[];
  /** The tour as it was, nothing asked yet: what is drawn stays. */
  again(): void;
  /** Where everything stands now: each station, and the item with what it
   *  is seen from. */
  places(): unknown;
}

let dock: { root: HTMLElement; head: HTMLElement; body: HTMLElement };

function modelOf(tour: TourManifest, selected: string): InspectorModel | null {
  return buildInspector({
    selected,
    stations: tour.stations,
    assets: tour.assets,
    codes: [],
  });
}

function open(tour: TourManifest, selected: string): Page {
  const ctx = createTourViewerSession(editorStore());
  ctx.tourDocument.open(tour);
  const own = createArEditCommands({
    ctx,
    log: () => undefined,
    report: () => undefined,
    written: (writes) => writes,
    changed: () => undefined,
    pictureKept: () => Promise.resolve(true),
  });
  const asked: Page["asked"] = [];
  const commands = Object.fromEntries(
    (Object.keys(own) as Command[]).map((command) => [
      command,
      (...args: readonly unknown[]) => {
        const run = own[command] as (...a: readonly unknown[]) => unknown;
        const outcome = run(...args);
        asked.push({
          command,
          refused: outcome === "refused" || outcome === false,
        });
        return outcome;
      },
    ]),
  ) as unknown as ArEditCommands;
  const desktop = modelOf(tour, selected);
  const model = arInspectorModel(
    desktop === null
      ? null
      : {
          ...desktop,
          // As the editor's shell adds it to an item made from a file.
          file: { blockId: ITEM, name: "a.png" },
        },
  );
  if (model === null) throw new Error(`AR shows nothing of ${selected}`);
  const panels = createArPanels({
    document,
    commands,
    loadPicture: () => Promise.reject(new Error("no file")),
    say: () => undefined,
    changed: () => undefined,
  });
  document.body.innerHTML =
    '<aside id="i"><div id="h"></div><div id="b"></div></aside>';
  dock = {
    root: document.getElementById("i") as HTMLElement,
    head: document.getElementById("h") as HTMLElement,
    body: document.getElementById("b") as HTMLElement,
  };
  drawInspector(
    dock,
    model,
    { folded: false, positionOpen: true },
    pictures,
    panels.sync(model),
  );
  const again = (): void => {
    ctx.tourDocument.open(tour);
    asked.length = 0;
  };
  const places = () => ({
    stations: ctx.tourDocument.state().stations.map(({ id, geo }) => [id, geo]),
    items: ctx.tourDocument
      .objects()
      .map(({ object }) => [
        object.id,
        object.geo,
        "viewpoint" in object ? object.viewpoint : undefined,
      ]),
  });
  return { model, panels, commands, tour, asked, again, places };
}

const all = (selector: string): HTMLElement[] => [
  ...dock.root.querySelectorAll<HTMLElement>(selector),
];
const acts = (): HTMLElement[] => all("[data-act]");
const fields = (): HTMLElement[] => all("[data-field]");
const nameOf = (el: HTMLElement, key: "act" | "field"): string =>
  el.dataset[key] ?? "";

/** What a creator types over the field `name`: a value it takes that is
 *  not the one it has. */
function typedInto(model: ArInspectorModel, name: string): string {
  if (name === "radius") return "17.5";
  if (model.kind === "stationTexts") return "Another text";
  if (name === "size") {
    const { min = 0, max = 0 } = model.extent ?? {};
    return String((min + max) / 2);
  }
  if (name === "lang") return "pt-BR";
  const spec = (KIND_EDIT[model.itemKind].fields as readonly FieldSpec[]).find(
    (f) => f.name === name,
  );
  if (spec?.number === undefined) return "Another text";
  const { min, max } = spec.number;
  return String(min + (max - min) * (name === "minM" ? 0.375 : 0.625));
}

/** Types `value` into the field `name` of the selection, as the
 *  inspector's page commits it, and says what took it. */
function commit(page: Page, selected: string, name: string, value: string) {
  const edit = inspectorEdit({
    selected,
    stations: page.tour.stations,
    origin: null,
    field: name,
    value,
  });
  switch (edit.kind) {
    case "station":
      page.commands.station(edit.stationId, edit.edit);
      break;
    case "text":
      page.commands.text(edit.id, edit.text);
      break;
    case "block":
      page.commands.block(edit.id, edit.field, edit.value);
      break;
    case "model":
      page.commands.model(edit.id, edit.edit);
      break;
    case "scene":
      page.commands.scene(edit.edit);
      break;
    default:
      throw new Error(`${name} typed is "${edit.kind}", which AR has not`);
  }
}

/** Everything drawn of `selected` is on the list, and is taken. */
function holds(tour: TourManifest, selected: string): void {
  const page = open(tour, selected);
  const { model } = page;
  const pressed = acts().map((el) => ({
    act: nameOf(el, "act"),
    off: el instanceof HTMLButtonElement && el.disabled,
    // Pressing the one in use writes nothing.
    inUse:
      el.getAttribute("aria-pressed") === "true" ||
      el.getAttribute("aria-checked") === "true",
  }));
  const typed = fields().map((el) => nameOf(el, "field"));
  page.again();
  const stood = page.places();
  writerHolds(page);
  namelessHold(page);

  for (const { act } of pressed) {
    expect(arActAnswer(model, act), `the button "${act}"`).not.toBeNull();
  }
  for (const field of typed) {
    expect(arFieldAnswer(model, field), `the field "${field}"`).not.toBeNull();
  }

  for (const { act, off, inUse } of pressed) {
    const answer = arActAnswer(model, act);
    if (answer === "frame" || answer === "delete" || answer === "slider") {
      continue;
    }
    page.again();
    page.panels.act(act, page.model, selected);
    const calls = page.asked.map((c) => ({ act, ...c }));
    if (!off && !inUse) expect(calls, act).not.toHaveLength(0);
    for (const call of calls) {
      expect(call).toEqual({ act, command: answer, refused: false });
    }
    expect(page.places(), act).toEqual(stood);
  }
  for (const field of typed) {
    page.again();
    commit(page, selected, field, typedInto(page.model, field));
    expect(
      page.asked.map((c) => ({ field, ...c })),
      field,
    ).toEqual([
      { field, command: arFieldAnswer(model, field), refused: false },
    ]);
    expect(page.places(), field).toEqual(stood);
  }
}

/** The long text's writer: each of its buttons, those that come up on a
 *  press too, is on the list, and a press writes the text or the view at
 *  most. What was pressed, by name, beside those `pressed` before. */
function writerHolds(page: Page, pressed = new Set<string>()): Set<string> {
  const { model } = page;
  for (;;) {
    const names = all("[data-lw]").map((el) => el.dataset["lw"] ?? "");
    for (const name of names) {
      expect(arWriterAnswer(model, name), `"${name}"`).not.toBeNull();
    }
    const next = all("[data-lw]").find(
      (el) => !pressed.has(el.dataset["lw"] ?? ""),
    );
    if (next === undefined) return pressed;
    const name = next.dataset["lw"] ?? "";
    pressed.add(name);
    page.again();
    next.click();
    page.panels.flush();
    const command = arWriterAnswer(model, name) === "view" ? "view" : "block";
    for (const call of page.asked) {
      expect({ name, ...call }).toEqual({ name, command, refused: false });
    }
  }
}

/**
 * The controls drawn with no name, which the check by name would miss. A
 * ground arrow has some (its caption switch and two colours), and each
 * writes through the block's field, as does the long text's writer once
 * its typing is taken.
 */
function namelessHold(page: Page): void {
  const nameless = all("button, input, textarea, select").filter(
    (el) =>
      el.dataset["act"] === undefined &&
      el.dataset["field"] === undefined &&
      el.dataset["lw"] === undefined,
  );
  if (page.model.kind === "item" && page.model.itemKind === "longText") {
    // The address of a link in the text, and the text.
    const [link, text, ...rest] = nameless;
    expect(rest).toEqual([]);
    expect(link?.getAttribute("aria-label")).toBe("Web address of the link");
    if (!(text instanceof HTMLTextAreaElement)) throw new Error("no writer");
    page.again();
    text.value = "Another text";
    text.dispatchEvent(new Event("input", { bubbles: true }));
    page.panels.flush();
    expect(page.asked).toEqual([{ command: "block", refused: false }]);
    return;
  }
  const ground =
    page.model.kind === "item" && page.model.shortText?.ground !== undefined;
  if (!ground) expect(nameless.map((el) => el.outerHTML)).toEqual([]);
  for (const el of nameless) {
    if (!(el instanceof HTMLInputElement)) throw new Error(el.outerHTML);
    page.again();
    if (el.type === "checkbox") el.checked = !el.checked;
    else el.value = "#123456";
    el.dispatchEvent(new Event("change", { bubbles: true }));
    expect(page.asked).toEqual([{ command: "block", refused: false }]);
  }
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe("what the inspector draws in AR", () => {
  it.each(LOOKS)(
    "a $kind as $view: only what AR answers, and each of it taken",
    ({ kind, view }) => {
      fc.assert(
        fc.property(itemIn(kind, view), (item) => {
          const tour = tourWith(item);
          // The control: the reader took the item in its view, and
          // the desktop could move it into a story and to a station.
          expect(modelOf(tour, ITEM)).toMatchObject({
            kind: "item",
            itemKind: kind,
            moves: {
              targets: [expect.anything()],
              stations: [expect.anything()],
            },
          });
          holds(tour, ITEM);
          expect(all('[data-act="delete"]')).toHaveLength(1);
        }),
        { numRuns: RUNS, examples: always(kind, view) },
      );
    },
    SLOW_MS,
  );

  it(
    "a station: its name, its description and its radius, nothing else",
    () => {
      fc.assert(
        fc.property(
          fc.record({
            title: fc.constantFrom("", "The gate"),
            description: fc.constantFrom(undefined, "By the river"),
            foundRadiusM: fc.integer({ min: 5, max: 15 }),
          }),
          ({ title, description, foundRadiusM }) => {
            const [pin] = fc.sample(itemIn("shortText", "pin"), 1);
            if (pin === undefined) throw new Error("no pin");
            const read = tourWith(pin);
            const tour: TourManifest = {
              ...read,
              stations: read.stations.map((s) => ({
                ...s,
                ...(title === "" ? {} : { title }),
                ...(description === undefined ? {} : { description }),
                foundRadiusM,
              })),
            };
            const selected = `station:${stationIdOf(ITEM)}`;
            open(tour, selected);
            expect(fields().map((el) => nameOf(el, "field"))).toEqual([
              "title",
              "description",
              "radius",
            ]);
            holds(tour, selected);
          },
        ),
        { numRuns: RUNS },
      );
    },
    SLOW_MS,
  );

  it("a long text's writer: every button it can bring up is pressed", () => {
    // Why: the check above presses what it finds; this says that it finds
    // the buttons that show only after another press.
    // A text with parts the page shows as typed, which are listed by number.
    const body = "One `a`\n\nTwo `b`\n\nThree `c`\n\nFour `d`\n\nFive `e`";
    const item = itemOf("longText", "lectern", { body });
    const page = open(tourWith(item), ITEM);
    const pressed = writerHolds(page);
    // A part kept as typed is listed with the button that marks it again.
    for (const name of ["part:0", "part-keep"]) {
      all(`[data-lw="${name}"]`)[0]?.click();
    }
    writerHolds(page, pressed);
    expect([...pressed]).toEqual(
      expect.arrayContaining([
        "view:reading",
        "view:captions",
        "bold",
        "link-add",
        "pic:cut",
        "part:0",
        "part-fix",
        expect.stringMatching(/^unkeep:\d$/),
      ]),
    );
  });

  it("a long text with a narration: nothing points to a section AR has not", () => {
    const [[item] = []] = always("longText", "reading");
    if (item === undefined) throw new Error("no text");
    const page = open(tourWith(item), ITEM);
    expect(page.model).toMatchObject({ longText: { hasNarration: true } });
    all('[data-lw="view:captions"]')[0]?.click();
    expect(dock.root.textContent).toMatch(/Captions are each visitor/);
    expect(dock.root.textContent).not.toMatch(/Narration section|below/);
  });

  it("a long text: which open of the tour it is of is passed on as set", () => {
    // Why: another version of a tour has a text of the same id. Without
    // this the writer would show what was typed for the one in the other.
    const desktop = modelOf(tourWith(itemOf("longText", "lectern", {})), ITEM);
    if (desktop?.kind !== "item" || desktop.longText === null) {
      throw new Error("no text");
    }
    const { longText } = desktop;
    expect(arInspectorModel(desktop)).not.toHaveProperty("longText.tour");
    expect(
      arInspectorModel({ ...desktop, longText: { ...longText, tour: 7 } }),
    ).toHaveProperty("longText.tour", 7);
  });

  it("a picture with a viewpoint: to another view and back, the viewpoint kept", () => {
    // Why: AR draws no viewpoint, so one lost by a chip would be lost
    // unseen, and AR could not put it back.
    const [item] = fc.sample(
      itemIn("picture", "thenNow").filter((i) => "viewpoint" in i),
      1,
    );
    if (item === undefined) throw new Error("no picture");
    const page = open(tourWith(item), ITEM);
    page.again();
    const stood = page.places();
    for (const view of ["plane", "thenNow"]) {
      page.panels.act(`picture-view:${view}`, page.model, ITEM);
      expect(page.places()).toEqual(stood);
    }
    expect(page.asked).toEqual([
      { command: "view", refused: false },
      { command: "view", refused: false },
    ]);
  });

  it("nothing of a place, a file, a story or a narration", () => {
    // Why: these are what AR leaves to the hand, to the editor or to a
    // later step; a part of one drawn by a slip is what a creator would
    // press first. The desktop's own draw, checked beside it, has them.
    for (const { kind, view } of LOOKS) {
      const [item] = fc.sample(itemIn(kind, view), 1);
      if (item === undefined) throw new Error("no item");
      open(tourWith(item), ITEM);
      const drawn = all("[data-act], [data-field], [data-lw]").map(
        (el) =>
          el.dataset["act"] ?? el.dataset["field"] ?? el.dataset["lw"] ?? "",
      );
      expect(
        drawn.filter((name) =>
          /^(east|north|height|heading|scale|vp-|ground|story|turn|narration|add-narration|copy|paste|replace)/.test(
            name,
          ),
        ),
        `${kind} as ${view}`,
      ).toEqual([]);
      expect(dock.root.textContent).not.toMatch(/drag a white dot/i);
    }
  });

  it("nothing at all of a story, its parts, a folder, a code or no selection", () => {
    // Why: a story is edited at the desk; half of one drawn here would
    // write its blocks' places through the station. A folder and a code
    // are edited there too.
    const tour = inspectorTour();
    for (const id of [
      "story:story",
      "choice",
      ...STORY_KINDS.map((kind) => `story-${kind}`),
    ]) {
      const model = modelOf(tour, id);
      // The control: the desktop's inspector shows it.
      expect(model, id).not.toBeNull();
      expect(arInspectorModel(model), id).toBeNull();
    }
    const benches = {
      id: "benches",
      kind: "folder",
      title: "Benches",
      pose: { position: [1, 0, 2], rotation: [0, 0, 0, 1] },
      scale: 1,
      children: [],
    } as unknown as TourManifest["stations"][number]["children"][number];
    const input = {
      stations: tour.stations.map((s, n) =>
        n === 0 ? { ...s, children: [...s.children, benches] } : s,
      ),
      assets: tour.assets,
      codes: [
        { id: "qr", title: "Code 1", meta: "", geo: null, printSizeM: null },
      ],
    };
    for (const [selected, kind] of [
      ["folder:benches", "folder"],
      ["qr", "code"],
    ] as const) {
      const model = buildInspector({ ...input, selected });
      expect(model?.kind).toBe(kind);
      expect(arInspectorModel(model), kind).toBeNull();
    }
    expect(arInspectorModel(null)).toBeNull();
  });
});

describe("the list itself", () => {
  it("has no name it was not given, whatever object's name it is", () => {
    // Why: a list looked up by name answers "constructor" too, if it asks
    // the object and not the list.
    const [item] = fc.sample(itemIn("model", "placed"), 1);
    if (item === undefined) throw new Error("no item");
    const model = arInspectorModel(modelOf(tourWith(item), ITEM));
    if (model === null) throw new Error("no model");
    for (const name of [
      "constructor",
      "toString",
      "note-place:0",
      "section-add",
      "video-set:loop:on",
      "view",
      "view:exploded",
      "note-delete",
      "note-delete:x",
      "",
    ]) {
      expect(arActAnswer(model, name), name).toBeNull();
      expect(arFieldAnswer(model, name), name).toBeNull();
      expect(arWriterAnswer(model, name), name).toBeNull();
    }
  });
});
