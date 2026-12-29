/**
 * A value typed in the 3D view's inspector, as the one edit of the tour it
 * writes (pure). The shell hands the edit to the page, which writes it
 * through the editor session as one undo step.
 *
 * - A station's title, description and found radius: a station edit.
 * - A pin's text (its title box): its text. A photo's or a model's
 *   caption is not edited here.
 * - A text of a block a station's story shows (`block:<id>:<field>`,
 *   `storyBlockFields`): that block's edit, as a free block's other
 *   texts are.
 * - A story's title (`story-title`): the story's. A story block's seconds
 *   (`entry-after:<id>`): how it moves on. A story's choice's or quiz's
 *   question, answer words and points (`step:prompt`,
 *   `step:label:<answer id>`, `step:points`): the whole step it makes
 *   (`story-step-edits.ts`).
 * - A text of a free block that stands nowhere in the world: its edit.
 * - A station's east and north: its anchor at the place those metres name
 *   from the 3D view's origin (`placeAtEastNorth`), height and turn kept.
 * - An item's east and north: its offset in its station's frame (its
 *   folders composed in), the other two and its turn kept.
 * - An item's height: its altitude alone (`height`), its place and turn
 *   exactly as they are; a pose through the station's frame and back
 *   would move it sideways by its rounding.
 * - A heading, of a station or an item: the turn from the heading it has
 *   now, the short way round.
 * - A model's size.
 * - A picture's or a video's viewpoint (`vp-north`, `vp-up`, `vp-east`, `vp-facing`,
 *   `vp-pitch`, `vp-lens`, `vp-distance`): its viewpoint with that one
 *   value typed (`picture-viewpoint.ts`).
 * - A plain folder's scale (`scale`), east, north, height and heading:
 *   its origin's offset in its station's frame (its holders composed in)
 *   and its turn there, written as the folder's pose or scale, its items
 *   following.
 * - A model's note title or text (`note-title:<i>`, `note-text:<i>`), a
 *   section's name (`section-name:<i>`) and its clip's name
 *   (`anim-name`, its autoplay kept, on for a first clip): a model edit
 *   (`model-edits.ts`).
 *
 * And "Put on the ground" and "Put items on the ground" (`groundEdit`):
 * heights at the ground the 3D view has loaded, or null while it has not.
 *
 * @see inspector-edits.ts.md
 */
import {
  tourChildPlace,
  tourStationStoryBlocks,
  tourStories,
  type TourStepAdvance,
} from "gps-plus-slam-app-framework/ar/tour-story";
import type { TourStation } from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  itemGeoPose,
  tourFreeBlocks,
} from "gps-plus-slam-app-framework/ar/tour-station-pose";
import type {
  TourBlock,
  TourPictureViewpoint,
} from "gps-plus-slam-app-framework/ar/tour-blocks";

import type { PlaceEdit } from "../../placement/place-edits.js";
import {
  placeableOf,
  posedEntries,
  posedEntryOf,
  type Placeable,
  type PosedBlock,
} from "../../placement/placeables.js";
import type { StationEdit } from "../../tour-document.js";
import {
  FOLDER_PREFIX,
  STATION_PREFIX,
  STORY_PREFIX,
} from "../editor-model.js";
import { eastNorthOf, placeAtEastNorth } from "../tour-origin.js";
import { blockFields, storyBlockFields, typedNumber } from "../block-fields.js";
import type { ModelEdit } from "../model-edits.js";
import {
  STEP_FIELD,
  stepFieldEdit,
  type StoryStep,
} from "../story-step-edits.js";
import { headingOfRotation, ON_GROUND_M } from "./inspector-model.js";
import { inputText } from "../../input-text.js";
import { facingDegOf } from "../../character-views.js";
import { sameJson } from "../../same-json.js";
import { viewpointWithField } from "../picture-viewpoint.js";

/** What a typed value writes. */
export type InspectorEdit =
  /** Nothing to write: the value is the one the tour has. */
  | { readonly kind: "none" }
  /** Nowhere to write it: the tour lacks the selection, or the selection
   *  has no such field. What was typed is not in the tour. */
  | { readonly kind: "nowhere" }
  /** A value that is no number, or a place too far away for one, said in
   *  words; nothing is written. */
  | { readonly kind: "invalid"; readonly reason: string }
  | {
      readonly kind: "station";
      readonly stationId: string;
      readonly edit: StationEdit;
    }
  | { readonly kind: "text"; readonly id: string; readonly text: string }
  /** A story's title. */
  | {
      readonly kind: "story-title";
      readonly id: string;
      readonly title: string;
    }
  /** A story's choice or quiz, written whole (`story-step-edits.ts`). */
  | { readonly kind: "story-step"; readonly step: StoryStep }
  /** How a story's block moves on. */
  | {
      readonly kind: "story-advance";
      readonly id: string;
      readonly advance: EntryAdvance;
    }
  /** One of a block's other text fields (`block-fields.ts`): a free
   *  block's, or one of a block its station's story shows. */
  | {
      readonly kind: "block";
      readonly id: string;
      readonly field: string;
      readonly value: string;
    }
  /** One of a model's own edits (`model-edits.ts`). */
  | { readonly kind: "model"; readonly id: string; readonly edit: ModelEdit }
  /** A pose or a size, written as the 3D view's gestures write them. */
  | { readonly kind: "scene"; readonly edit: PlaceEdit }
  /** A turn about up of `deg` clockwise. */
  | { readonly kind: "turn"; readonly selection: string; readonly deg: number }
  /** An item's altitude (ellipsoidal m), its place and turn kept. */
  | { readonly kind: "height"; readonly id: string; readonly alt: number }
  /** A picture's viewpoint with one field typed (`picture-viewpoint.ts`). */
  | {
      readonly kind: "viewpoint";
      readonly id: string;
      readonly viewpoint: TourPictureViewpoint;
    };

const NOT_A_NUMBER = "Type a number, like 12.5";

const TOO_FAR = "That is too far away, type a smaller number";

const NONE: InspectorEdit = { kind: "none" };
const NOWHERE: InspectorEdit = { kind: "nowhere" };

/** `deg` as a turn of -180 to 180 degrees. */
function shortTurn(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

const SAME = 1e-9;

function turnTo(
  selection: string,
  now: number | null,
  typed: number,
): InspectorEdit {
  if (now === null) return NOWHERE;
  const deg = shortTurn(typed - now);
  return Math.abs(deg) < SAME ? NONE : { kind: "turn", selection, deg };
}

/** The field naming a text of a story block: `block:<id>:<field>`. */
const STORY_TEXT = "block:";

/** A text of a block `station`'s story shows, typed in its inspector:
 *  the block's edit (`editBlockField` writes it as the station's), or
 *  nowhere for a block its story does not show or a field it has not. */
function storyTextEdit(
  station: TourStation,
  field: string,
  value: string,
): InspectorEdit {
  const rest = field.slice(STORY_TEXT.length);
  const cut = rest.lastIndexOf(":");
  if (cut <= 0) return NOWHERE;
  const id = rest.slice(0, cut);
  const name = rest.slice(cut + 1);
  const block = tourStationStoryBlocks(station).find((b) => b.id === id);
  if (block === undefined) return NOWHERE;
  return storyBlockFields(block).some((f) => f.name === name)
    ? { kind: "block", id, field: name, value }
    : NOWHERE;
}

/** The field naming a story character's facing: `character-facing:<id>`. */
const CHARACTER_FACING = "character-facing:";

/** A story character's facing typed in his station's inspector: his
 *  station's edit for him, nothing for the facing he has (a whole turn
 *  round is the same), nowhere for a block that is no character. */
function characterFacingEdit(
  station: TourStation,
  block: string,
  value: string,
): InspectorEdit {
  const character = tourStationStoryBlocks(station).find((b) => b.id === block);
  if (character?.kind !== "character") return NOWHERE;
  const typed = typedNumber(value);
  if (typed === null) return { kind: "invalid", reason: NOT_A_NUMBER };
  const now = facingDegOf(character.pose.rotation);
  return Math.abs(shortTurn(typed - now)) < SAME
    ? NONE
    : {
        kind: "station",
        stationId: station.id,
        edit: { character: { block, facingDeg: typed } },
      };
}

function stationEdit(
  station: TourStation,
  field: string,
  value: string,
  origin: { readonly lat: number; readonly lng: number } | null,
): InspectorEdit {
  const stationId = station.id;
  if (field === "title")
    return { kind: "station", stationId, edit: { title: value } };
  if (field === "description") {
    return { kind: "station", stationId, edit: { description: value } };
  }
  if (field.startsWith(STORY_TEXT)) return storyTextEdit(station, field, value);
  if (field.startsWith(CHARACTER_FACING)) {
    return characterFacingEdit(
      station,
      field.slice(CHARACTER_FACING.length),
      value,
    );
  }
  if (!["radius", "east", "north", "heading"].includes(field)) return NOWHERE;
  const typed = typedNumber(value);
  if (typed === null) return { kind: "invalid", reason: NOT_A_NUMBER };
  if (field === "radius") {
    return Math.abs(typed - station.foundRadiusM) < SAME
      ? NONE
      : { kind: "station", stationId, edit: { foundRadiusM: typed } };
  }
  const selection = `${STATION_PREFIX}${stationId}`;
  if (field === "heading") {
    const now =
      station.geo.headingDeg ??
      (station.geo.rotation === undefined
        ? null
        : headingOfRotation(station.geo.rotation));
    return turnTo(selection, now, typed);
  }
  const at = origin === null ? null : eastNorthOf(station.geo, origin);
  if (at === null || origin === null) return NOWHERE;
  const next =
    field === "east"
      ? { eastM: typed, northM: at.northM }
      : { eastM: at.eastM, northM: typed };
  if (
    Math.abs(next.eastM - at.eastM) < SAME &&
    Math.abs(next.northM - at.northM) < SAME
  ) {
    return NONE;
  }
  const place = placeAtEastNorth(next, origin);
  if (place === null) return { kind: "invalid", reason: TOO_FAR };
  return {
    kind: "scene",
    edit: {
      kind: "pose",
      ref: { kind: "station", id: stationId },
      geo: { ...station.geo, lat: place.lat, lon: place.lon },
    },
  };
}

/** How a story's block can be set to move on here: when its line ends is
 *  the character's, set with his chips. */
export type EntryAdvance = Exclude<TourStepAdvance, { mode: "lineEnd" }>;

/** The field naming a story block's seconds: `entry-after:<id>`. */
const ENTRY_AFTER = "entry-after:";

/** A field of a story's entry, selected as `id` in `station`. */
function storyEntryEdit(
  station: TourStation,
  id: string,
  field: string,
  value: string,
  origin: { readonly lat: number; readonly lng: number } | null,
): InspectorEdit {
  if (field.startsWith(STORY_TEXT) || field.startsWith(CHARACTER_FACING)) {
    return stationEdit(station, field, value, origin);
  }
  if (field !== `${ENTRY_AFTER}${id}`) return NOWHERE;
  const block = tourStationStoryBlocks(station).find((b) => b.id === id);
  if (block === undefined) return NOWHERE;
  const typed = typedNumber(value);
  if (typed === null) return { kind: "invalid", reason: NOT_A_NUMBER };
  return block.advance.mode === "auto" &&
    Math.abs(block.advance.afterS - typed) < SAME
    ? NONE
    : {
        kind: "story-advance",
        id,
        advance: { mode: "auto", afterS: typed },
      };
}

/** Which axis of the offset (north, up, east) a field types. */
const AXIS: Readonly<Record<string, 0 | 1 | 2>> = {
  north: 0,
  height: 1,
  east: 2,
};

/** A model's own field (`note-title:2`) as its edit, or null for a
 *  field that is none of them. */
function modelFieldEdit(
  item: Extract<TourBlock, { kind: "model" }>,
  field: string,
  value: string,
): InspectorEdit | null {
  if (field === "anim-name") {
    return {
      kind: "model",
      id: item.id,
      edit: {
        kind: "animation",
        name: value,
        autoplay: item.animation?.autoplay ?? true,
      },
    };
  }
  const match = /^(note-title|note-text|section-name):(\d+)$/.exec(field);
  if (match === null) return null;
  const index = Number(match[2]);
  const edit: ModelEdit =
    match[1] === "section-name"
      ? { kind: "section-name", index, value }
      : {
          kind: "note-text",
          index,
          field: match[1] === "note-title" ? "title" : "text",
          value,
        };
  return { kind: "model", id: item.id, edit };
}

/** The prefix of a picture's or a video's viewpoint fields (`vp-north`,
 *  ...). */
const VIEWPOINT_FIELD = "vp-";

/** A picture's or a video's viewpoint field typed: its viewpoint with
 *  it, nothing for the value it holds, nowhere for one it has not. */
function viewpointEdit(
  item: Extract<TourBlock, { kind: "picture" | "video" }>,
  field: string,
  value: string,
): InspectorEdit {
  const vp = item.viewpoint;
  if (vp === undefined) return NOWHERE;
  const typed = typedNumber(value);
  if (typed === null) return { kind: "invalid", reason: NOT_A_NUMBER };
  const next = viewpointWithField(vp, field, typed);
  if (next === null) return NOWHERE;
  if (sameJson(next, vp)) return NONE;
  return { kind: "viewpoint", id: item.id, viewpoint: next };
}

/** A field typed for the posed block `entry` of `station`: its texts,
 *  its size, and its offset and heading in its station's frame. */
function itemEdit(
  entry: PosedBlock,
  station: TourStation,
  field: string,
  value: string,
): InspectorEdit {
  const item = entry.block;
  const pose = entry.place.inStation ?? item.pose;
  if (item.kind === "model") {
    const edit = modelFieldEdit(item, field, value);
    if (edit !== null) return edit;
  }
  if (
    (item.kind === "picture" || item.kind === "video") &&
    field.startsWith(VIEWPOINT_FIELD)
  ) {
    return viewpointEdit(item, field, value);
  }
  if (field === "title" && item.kind === "shortText") {
    return { kind: "text", id: item.id, text: value };
  }
  if (blockFields(item).some((f) => f.name === field)) {
    return { kind: "block", id: item.id, field, value };
  }
  const axis = AXIS[field];
  const extent = field === "size" ? entry.place.extent : null;
  const sized = extent !== null && extent.kind === "size";
  // A heading only where turning it shows (its placement row's `turns`).
  const turned = field === "heading" && entry.place.turns;
  const known = axis !== undefined || turned || sized;
  if (!known) return NOWHERE;
  const typed = typedNumber(value);
  if (typed === null) return { kind: "invalid", reason: NOT_A_NUMBER };
  if (sized) {
    const now: unknown = (item as unknown as Record<string, unknown>)[
      extent.field
    ];
    return typeof now === "number" && Math.abs(typed - now) < SAME
      ? NONE
      : {
          kind: "scene",
          edit: {
            kind: "extent",
            ref: { kind: "block", id: item.id },
            value: typed,
          },
        };
  }
  if (turned) {
    return turnTo(item.id, headingOfRotation(pose.rotation), typed);
  }
  if (axis === undefined) return NOWHERE;
  if (Math.abs(pose.position[axis] - typed) < SAME) return NONE;
  const position: [number, number, number] = [...pose.position];
  position[axis] = typed;
  const geo = itemGeoPose({ ...pose, position }, station.geo);
  if (field === "height") return { kind: "height", id: item.id, alt: geo.alt };
  return {
    kind: "scene",
    edit: { kind: "pose", ref: entry.place.ref, geo },
  };
}

/** A field typed for the plain folder `place` of `station`: its scale,
 *  and its origin's offset (height too) and heading in its station's
 *  frame, each written as the folder's own pose or scale. */
function folderEdit(
  place: Placeable,
  station: TourStation,
  field: string,
  value: string,
): InspectorEdit {
  const axis = AXIS[field];
  const known = axis !== undefined || field === "heading" || field === "scale";
  const pose = place.inStation;
  if (!known || pose === null) return NOWHERE;
  const typed = typedNumber(value);
  if (typed === null) return { kind: "invalid", reason: NOT_A_NUMBER };
  if (field === "scale") {
    return place.extent !== null && Math.abs(typed - place.extent.value) < SAME
      ? NONE
      : {
          kind: "scene",
          edit: { kind: "extent", ref: place.ref, value: typed },
        };
  }
  if (field === "heading") {
    return turnTo(place.selection, headingOfRotation(pose.rotation), typed);
  }
  if (axis === undefined) return NOWHERE;
  if (Math.abs(pose.position[axis] - typed) < SAME) return NONE;
  const position: [number, number, number] = [...pose.position];
  position[axis] = typed;
  return {
    kind: "scene",
    edit: {
      kind: "pose",
      ref: place.ref,
      geo: itemGeoPose({ ...pose, position }, station.geo),
    },
  };
}

/**
 * The edit `value` typed into `field` writes for `selected` (the page's
 * selection: `station:<id>`, `folder:<id>`, `story:<id>` or an item's id), its metres
 * measured from
 * `origin` (the 3D view's; null: a station's place is not typed). Fields:
 * `title`, `description`, `radius`, `east`, `north`, `height`, `heading`,
 * `size`, `scale`. The value the tour has writes nothing (`none`). A
 * selection the tour lacks, a code, and a field the selection has not have
 * nowhere to write it (`nowhere`).
 */
export function inspectorEdit(input: {
  readonly selected: string;
  readonly stations: readonly TourStation[];
  readonly origin: { readonly lat: number; readonly lng: number } | null;
  readonly field: string;
  readonly value: string;
}): InspectorEdit {
  const { selected, stations, field } = input;
  // Typed text becomes NFC here, the editor's text input;
  // a number is unchanged by it.
  const value = inputText(input.value);
  if (selected.startsWith(STATION_PREFIX)) {
    const id = selected.slice(STATION_PREFIX.length);
    const station = stations.find((s) => s.id === id);
    return station === undefined
      ? NOWHERE
      : stationEdit(station, field, value, input.origin);
  }
  if (selected.startsWith(FOLDER_PREFIX)) {
    const place = placeableOf({ stations }, selected);
    const station = stations.find((s) => s.id === place?.stationId);
    return place === null || station === undefined
      ? NOWHERE
      : folderEdit(place, station, field, value);
  }
  if (selected.startsWith(STORY_PREFIX)) {
    const id = selected.slice(STORY_PREFIX.length);
    const known = stations.some((s) =>
      tourStories(s).some((story) => story.id === id),
    );
    return known && field === "story-title"
      ? { kind: "story-title", id, title: value }
      : NOWHERE;
  }
  const place = tourChildPlace({ stations }, selected);
  const step = place?.story?.children[place.index];
  if (field.startsWith(STEP_FIELD) && step !== undefined) {
    if (step.kind !== "choice" && step.kind !== "quiz") return NOWHERE;
    const edited = stepFieldEdit(step, field, value);
    if (edited === null) return NONE;
    if (edited === "nowhere") return NOWHERE;
    return "invalid" in edited
      ? { kind: "invalid", reason: edited.invalid }
      : { kind: "story-step", step: edited };
  }
  if (place?.story !== undefined) {
    return storyEntryEdit(place.station, selected, field, value, input.origin);
  }
  for (const station of stations) {
    const item = posedEntryOf(station, selected);
    if (item !== null) return itemEdit(item, station, field, value);
    const free = tourFreeBlocks(station).find((b) => b.id === selected);
    if (free !== undefined) {
      return blockFields(free).some((f) => f.name === field)
        ? { kind: "block", id: selected, field, value }
        : NOWHERE;
    }
  }
  return NOWHERE;
}

/** What "Put on the ground" writes: items' heights in one edit, or a
 *  station's anchor (its pose, so the lock holds it). */
export type GroundEdit =
  | { readonly kind: "none" }
  | {
      readonly kind: "ground-items";
      readonly items: readonly { readonly id: string; readonly alt: number }[];
    }
  | { readonly kind: "scene"; readonly edit: PlaceEdit };

const NO_GROUND: GroundEdit = { kind: "none" };

/** The ground's ellipsoidal height at a place; null where none has loaded. */
type GroundAt = (place: {
  readonly lat: number;
  readonly lon: number;
}) => number | null;

/** `items` with the ground under each, where each stands in the world
 *  (through its folders), and whether it `stands` on it: one pushed into
 *  the ground does not, wherever its pose is; null while the ground under any of them has
 *  not loaded. */
function groundedItems(
  items: readonly PosedBlock[],
  groundAt: GroundAt,
): { id: string; alt: number; stands: boolean }[] | null {
  const out: { id: string; alt: number; stands: boolean }[] = [];
  for (const { block, place } of items) {
    const { geo } = place;
    const ground = groundAt({ lat: geo.lat, lon: geo.lon });
    if (ground === null || !Number.isFinite(ground)) return null;
    const stands =
      Math.abs(geo.alt - ground) <= ON_GROUND_M && block.groundM === undefined;
    out.push({ id: block.id, alt: ground, stands });
  }
  return out;
}

/**
 * What "Put on the ground" (`which` "ground": the selected station's
 * anchor, or the selected item) or "Put items on the ground"
 * (`ground-items`: the selected station's items) writes, by the ground
 * `groundAt` has loaded: each at the ground's height under its own place,
 * those already standing on it (within `ON_GROUND_M`, pushed into none)
 * left out. Null while the
 * ground under any of them has not loaded (the shell waits); none for a
 * selection the tour lacks, or with nothing off the ground.
 */
export function groundEdit(input: {
  readonly selected: string;
  readonly stations: readonly TourStation[];
  readonly which: "ground" | "ground-items";
  readonly groundAt: GroundAt;
}): GroundEdit | null {
  const { selected, stations, which, groundAt } = input;
  if (selected.startsWith(STATION_PREFIX)) {
    const id = selected.slice(STATION_PREFIX.length);
    const station = stations.find((s) => s.id === id);
    if (station === undefined) return NO_GROUND;
    if (which === "ground-items") {
      const items = groundedItems(posedEntries(station), groundAt);
      if (items === null) return null;
      const off = items.filter((i) => !i.stands);
      return off.length === 0
        ? NO_GROUND
        : {
            kind: "ground-items",
            items: off.map(({ id: itemId, alt }) => ({ id: itemId, alt })),
          };
    }
    const ground = groundAt({ lat: station.geo.lat, lon: station.geo.lon });
    if (ground === null || !Number.isFinite(ground)) return null;
    if (Math.abs(station.geo.alt - ground) <= ON_GROUND_M) return NO_GROUND;
    return {
      kind: "scene",
      edit: {
        kind: "pose",
        ref: { kind: "station", id },
        geo: { ...station.geo, alt: ground },
      },
    };
  }
  if (which !== "ground") return NO_GROUND;
  for (const station of stations) {
    const item = posedEntryOf(station, selected);
    if (item === null) continue;
    const [grounded] = groundedItems([item], groundAt) ?? [];
    if (grounded === undefined) return null;
    return grounded.stands
      ? NO_GROUND
      : {
          kind: "ground-items",
          items: [{ id: item.block.id, alt: grounded.alt }],
        };
  }
  return NO_GROUND;
}
