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
  /** A slider beside a number: its release types that number's field. */
  | "slider";

/** What AR edits of one kind. */
interface ArKind {
  /** Its text and number fields (`KIND_EDIT` `fields`). */
  readonly fields: readonly string[];
  /** Its choices, set by chips (`KIND_EDIT` `fields` with a `choice`). */
  readonly choices: readonly string[];
  /** Its panel's buttons, by the act's name before its first colon. */
  readonly acts: Readonly<Record<string, ArAnswer>>;
  /** Its panel's own fields, by the name before the first colon. */
  readonly panelFields: readonly string[];
}

/** THE list, per kind. */
const AR_KINDS: Readonly<Record<TourBlockKind, ArKind>> = {
  shortText: {
    fields: ["description", "readAtM", "lang", "bendDeg"],
    choices: ["role", "orientation", "style", "floorPlacement"],
    acts: {
      "short-view": "view",
      "short-role": "block",
      "short-turn": "block",
      "short-style": "block",
      "short-floor": "block",
      "short-colours": "block",
    },
    panelFields: [],
  },
  longText: { fields: ["title"], choices: [], acts: {}, panelFields: [] },
  picture: {
    fields: ["title", "caption", "alt", "credit", "year"],
    choices: [],
    acts: { "picture-view": "view", "picture-tag": "pictureTag" },
    panelFields: [],
  },
  video: {
    fields: ["title", "transcript", "captions", "withinM"],
    choices: ["start", "sound", "loop", "alpha"],
    acts: { "video-view": "view", "video-set": "block" },
    panelFields: [],
  },
  audio: {
    fields: ["title", "transcript", "radiusM", "maxM", "minM", "volume"],
    choices: [],
    acts: {},
    panelFields: [],
  },
  model: {
    fields: ["title"],
    choices: [],
    acts: {
      view: "model",
      "anim-autoplay": "model",
      "note-delete": "model",
      "section-flip": "model",
      "section-delete": "model",
    },
    panelFields: ["anim-name", "note-title", "note-text", "section-name"],
  },
  character: {
    fields: ["name", "caption"],
    choices: [],
    acts: {},
    panelFields: [],
  },
};

/** The buttons of the inspector's frame. */
const FRAME_ACTS: ReadonlySet<string> = new Set(["back", "fold", "close"]);
/** A station's fields. */
const STATION_FIELDS: ReadonlySet<string> = new Set([
  "title",
  "description",
  "radius",
]);

/** `name` before its first colon, and what follows it ("" for none). */
function split(name: string): readonly [head: string, rest: string] {
  const at = name.indexOf(":");
  return at < 0 ? [name, ""] : [name.slice(0, at), name.slice(at + 1)];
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
  const [name, rest] = split(act);
  if (name === "field-slider")
    return row.fields.includes(rest) ? "slider" : null;
  if (name === "video-set" && !row.choices.includes(split(rest)[0]))
    return null;
  return Object.hasOwn(row.acts, name) ? (row.acts[name] ?? null) : null;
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
  return row.panelFields.includes(split(field)[0]) ? "model" : null;
}

function named<T extends BlockField | BlockChoice>(
  all: readonly T[],
  names: readonly string[],
): T[] {
  return all.filter((one) => names.includes(one.name));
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
            choices: named(shortText.choices, row.choices),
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
            view: longText.view,
            title: longText.title,
            body: longText.body,
            // Says whether the Captions view can be chosen.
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
            choices: named(video.choices, row.choices),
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
