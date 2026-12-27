/**
 * What the inspector shows in AR (pure): the part of the desktop's
 * inspector model (`editor/editor-shell/inspector-model.ts`
 * `buildInspector`) a creator standing in the scene edits, and what answers
 * each of its buttons and fields.
 *
 * It is a list of what is shown, never of what is left out: each value is
 * copied by name, so a field, a choice or a part the inspector gains stays
 * out of AR until it is added here. What the lists name has its command in
 * `ar-edit-commands.ts`; the item's Delete is the page's own.
 *
 * - An item: its texts, its view, its size or width, a cut-out picture's
 *   tag, a model's notes, sections and clip, a long text's text, Delete.
 * - A station: its name, its description and its radius.
 * - Nothing for a story, its blocks and steps, a folder or a code.
 *
 * @see ar-inspector-model.ts.md
 */
import type { TourBlockKind } from "gps-plus-slam-app-framework/ar/tour-kinds";

import type { BlockChoice, BlockField } from "../editor/block-fields.js";
import type {
  InspectorModel,
  ItemInspector,
  StationTextsInspector,
} from "../editor/editor-shell/inspector-model.js";
import type { ArEditCommands } from "./ar-edit-commands.js";

/** The inspector's model as AR draws it. */
export type ArInspectorModel = ItemInspector | StationTextsInspector;

/** What answers a button or a field in AR. */
export type ArAnswer =
  /** One of `ar-edit-commands.ts`'s. */
  | keyof ArEditCommands
  /** The page itself: the item's Delete. */
  | "delete"
  /** The inspector's own frame: Back, fold, close. */
  | "frame"
  /** The long text's writer: it changes the text being typed, which is
   *  written as the text's body, or shows a part of its own. */
  | "writer"
  /** A slider beside a number: its release types that number's field. */
  | "slider";

/** Names with what answers each. A name's last part may stand for many:
 *  `:#` for a row's number, `:*` for a tour file's id. */
type ArNames = Readonly<Record<string, ArAnswer>>;

/** What AR edits of one kind. */
interface ArKind {
  /** Its text and number fields (`KIND_EDIT` `fields`). */
  readonly fields: readonly string[];
  /** Its choices, set by chips (`KIND_EDIT` `fields` with a `choice`), and
   *  the values each offers. */
  readonly choices: Readonly<Record<string, readonly string[]>>;
  /** Its panel's buttons (`data-act`). */
  readonly acts: ArNames;
  /** Its panel's own fields (`data-field`). */
  readonly panelFields: readonly string[];
}

/** The buttons `<act>:<value>` for each of `values`. */
function each(
  act: string,
  values: readonly string[],
  answer: ArAnswer,
): ArNames {
  return Object.fromEntries(values.map((v) => [`${act}:${v}`, answer]));
}

const SHORT_TEXT_CHOICES = {
  role: ["instruction", "label", "warning"],
  orientation: ["world", "upright", "face"],
  style: ["ribbon", "vanes", "footprints", "lights", "floor"],
  floorPlacement: ["lying", "hovering", "upright"],
} as const;

const VIDEO_CHOICES = {
  start: ["enter", "near", "look", "tap"],
  sound: ["off", "on"],
  loop: ["off", "on"],
  alpha: ["none", "stacked"],
} as const;

/** THE list, per kind. */
const AR_KINDS: Readonly<Record<TourBlockKind, ArKind>> = {
  shortText: {
    fields: ["description", "readAtM", "lang", "bendDeg"],
    choices: SHORT_TEXT_CHOICES,
    acts: {
      ...each("short-view", ["pin", "sign", "edgeHint", "ground"], "view"),
      ...each("short-role", SHORT_TEXT_CHOICES.role, "block"),
      ...each("short-turn", SHORT_TEXT_CHOICES.orientation, "block"),
      ...each("short-style", SHORT_TEXT_CHOICES.style, "block"),
      ...each("short-floor", SHORT_TEXT_CHOICES.floorPlacement, "block"),
      "short-colours:reset": "block",
    },
    panelFields: [],
  },
  longText: { fields: ["title"], choices: {}, acts: {}, panelFields: [] },
  picture: {
    fields: ["title", "caption", "alt", "credit", "year"],
    choices: {},
    acts: {
      ...each(
        "picture-view",
        [
          "plane",
          "framed",
          "cutout",
          "thenNow",
          "sharpen",
          "viewer",
          "finder",
          "window",
        ],
        "view",
      ),
      "picture-tag": "pictureTag",
    },
    panelFields: [],
  },
  video: {
    fields: ["title", "transcript", "captions", "withinM"],
    choices: VIDEO_CHOICES,
    acts: {
      ...each(
        "video-view",
        ["screen", "cutout", "porthole", "window", "standHere"],
        "view",
      ),
      ...each("video-set:start", VIDEO_CHOICES.start, "block"),
      ...each("video-set:sound", VIDEO_CHOICES.sound, "block"),
      ...each("video-set:loop", VIDEO_CHOICES.loop, "block"),
      ...each("video-set:alpha", VIDEO_CHOICES.alpha, "block"),
    },
    panelFields: [],
  },
  audio: {
    fields: ["title", "transcript", "radiusM", "maxM", "minM", "volume"],
    choices: {},
    acts: {},
    panelFields: [],
  },
  model: {
    fields: ["title"],
    choices: {},
    acts: {
      ...each(
        "view",
        ["placed", "ghost", "hotspots", "cutaway", "toy"],
        "model",
      ),
      "anim-autoplay": "model",
      "note-delete:#": "model",
      "section-flip:#": "model",
      "section-delete:#": "model",
    },
    panelFields: ["anim-name", "note-title:#", "note-text:#", "section-name:#"],
  },
  character: {
    fields: ["name", "caption"],
    choices: {},
    acts: {},
    panelFields: [],
  },
};

/** The buttons of the long text's writer (`data-lw`). */
const WRITER: ArNames = {
  "view:reading": "view",
  // These two say why a tour cannot set them.
  "view:silent": "writer",
  "view:captions": "writer",
  h2: "writer",
  h3: "writer",
  bold: "writer",
  italic: "writer",
  ul: "writer",
  ol: "writer",
  outdent: "writer",
  indent: "writer",
  link: "writer",
  "link-add": "writer",
  "link-cancel": "writer",
  picture: "writer",
  "pic:*": "writer",
  "pic-cancel": "writer",
  help: "writer",
  parts: "writer",
  "part:#": "writer",
  "unkeep:#": "writer",
  "part-prev": "writer",
  "part-next": "writer",
  "part-fix": "writer",
  "part-picture": "writer",
  "part-keep": "writer",
};

/** The buttons of the inspector's frame. */
const FRAME_ACTS: ReadonlySet<string> = new Set(["back", "fold", "close"]);
/** The slider beside a number field is named after it. */
const FIELD_SLIDER = "field-slider:";
/** A station's fields. */
const STATION_FIELDS: ReadonlySet<string> = new Set([
  "title",
  "description",
  "radius",
]);

/** `name`, and what it may stand under in a list: its number as `:#`, its
 *  last part as `:*`. */
function under(name: string): readonly string[] {
  const at = name.indexOf(":");
  return at < 0
    ? [name]
    : [name, name.replace(/:\d+$/, ":#"), `${name.slice(0, at)}:*`];
}

/** What answers `name` by `list`; null for one that is not on it. */
function answerIn(list: ArNames, name: string): ArAnswer | null {
  const on = under(name).find((known) => Object.hasOwn(list, known));
  return on === undefined ? null : (list[on] ?? null);
}

/**
 * What answers the button `act` (`data-act`) of `model` in AR; null for one
 * that is not on the list.
 */
export function arActAnswer(
  model: ArInspectorModel,
  act: string,
): ArAnswer | null {
  if (FRAME_ACTS.has(act)) return "frame";
  if (model.kind === "stationTexts") {
    return act === "radius-slider" ? "slider" : null;
  }
  if (act === "delete") return "delete";
  if (act === "extent-slider") return "slider";
  const row = AR_KINDS[model.itemKind];
  if (act.startsWith(FIELD_SLIDER)) {
    return row.fields.includes(act.slice(FIELD_SLIDER.length))
      ? "slider"
      : null;
  }
  return answerIn(row.acts, act);
}

/**
 * What answers the button `name` (`data-lw`) of the long text's writer in
 * AR; null for one that is not on the list, and for any other item.
 */
export function arWriterAnswer(
  model: ArInspectorModel,
  name: string,
): ArAnswer | null {
  return model.kind === "item" && model.itemKind === "longText"
    ? answerIn(WRITER, name)
    : null;
}

/**
 * The command that writes the field `field` (`data-field`) of `model` in
 * AR; null for one that is not on the list.
 */
export function arFieldAnswer(
  model: ArInspectorModel,
  field: string,
): keyof ArEditCommands | null {
  if (model.kind === "stationTexts") {
    return STATION_FIELDS.has(field) ? "station" : null;
  }
  const row = AR_KINDS[model.itemKind];
  if (field === "size") return "scene";
  // A pin's text is typed under this name (`pinTextParts`).
  if (field === "title" && model.itemKind === "shortText") return "text";
  if (row.fields.includes(field)) return "block";
  return under(field).some((known) => row.panelFields.includes(known))
    ? "model"
    : null;
}

function named(
  all: readonly BlockField[],
  names: readonly string[],
): BlockField[] {
  return all.filter((one) => names.includes(one.name));
}

/** The choices of `all` that are on the list, with the values that are. */
function choicesOf(
  all: readonly BlockChoice[],
  allowed: ArKind["choices"],
): BlockChoice[] {
  return all.flatMap((choice) => {
    if (!Object.hasOwn(allowed, choice.name)) return [];
    const values = allowed[choice.name] ?? [];
    return [
      {
        ...choice,
        values: choice.values.filter((v) => values.includes(v.value)),
      },
    ];
  });
}

function arItem(item: ItemInspector): ArInspectorModel {
  const row = AR_KINDS[item.itemKind];
  const { shortText, picture, model, longText, video } = item;
  return {
    kind: "item",
    placedElsewhere: true,
    itemKind: item.itemKind,
    title: item.title,
    sub: item.sub,
    stationId: item.stationId,
    text: item.text,
    extent: item.extent,
    fields: named(item.fields, row.fields),
    // Where it stands is moved by hand in AR.
    offset: null,
    headingDeg: null,
    turns: false,
    folder: null,
    groundOffM: null,
    ...(shortText === undefined
      ? {}
      : {
          shortText: {
            view: shortText.view,
            choices: choicesOf(shortText.choices, row.choices),
            ...(shortText.ground === undefined
              ? {}
              : {
                  ground: {
                    id: shortText.ground.id,
                    captionOnArrow: shortText.ground.captionOnArrow,
                    color: shortText.ground.color,
                    darkColor: shortText.ground.darkColor,
                  },
                }),
          },
        }),
    ...(picture === undefined
      ? {}
      : {
          picture: {
            view: picture.view,
            showTag: picture.showTag,
            imagePath: picture.imagePath,
            // Not drawn: whether it has one says which views are offered.
            viewpoint: picture.viewpoint,
          },
        }),
    model:
      model === null
        ? null
        : {
            view: model.view,
            notes: model.notes.map(({ title, text, position }) => ({
              title,
              text,
              position,
            })),
            notesFull: model.notesFull,
            sections: model.sections.map(({ name, position, normal }) => ({
              name,
              position,
              normal,
            })),
            sectionsFull: model.sectionsFull,
            animation:
              model.animation === null
                ? null
                : {
                    name: model.animation.name,
                    autoplay: model.animation.autoplay,
                  },
            focus: null,
            pick: null,
          },
    longText:
      longText === null
        ? null
        : {
            blockId: longText.blockId,
            // Not drawn: a text typed for another open tour is not this one's.
            ...(longText.tour === undefined ? {} : { tour: longText.tour }),
            view: longText.view,
            title: longText.title,
            body: longText.body,
            // Says what the views' line says of a voice.
            hasNarration: longText.hasNarration,
            narrationKey: "",
            over: longText.over,
            pictures: longText.pictures,
          },
    video:
      video === null
        ? null
        : {
            blockId: video.blockId,
            view: video.view,
            choices: choicesOf(video.choices, row.choices),
            captions: video.captions,
            // Its preview is not drawn, so neither file is read.
            clipPath: null,
            posterPath: null,
            // As a picture's.
            viewpoint: video.viewpoint,
          },
  };
}

/**
 * The part of `model` AR draws; null for nothing selected and for a
 * selection AR edits nothing of (a story, one of its blocks or steps, a
 * folder, a code).
 */
export function arInspectorModel(
  model: InspectorModel | null,
): ArInspectorModel | null {
  if (model?.kind === "item") return arItem(model);
  if (model?.kind !== "station") return null;
  return {
    kind: "stationTexts",
    title: model.title,
    name: model.name,
    sub: model.sub,
    number: model.place.number,
    description: model.description,
    foundRadiusM: model.foundRadiusM,
    activateRadiusM: model.activateRadiusM,
  };
}
