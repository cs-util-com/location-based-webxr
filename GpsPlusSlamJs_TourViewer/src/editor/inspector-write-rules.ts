/**
 * The inspector's write rules (pure): what one typed edit of a station or
 * an item makes of the tour as it stands, what the undo calls it, or why
 * not in the creator's words. The desktop editor's session and the AR
 * page's commands both ask here and then dispatch what they are told, so
 * an edit means the same and is refused with the same words on both.
 *
 * The rules of one field live where they did (`pinTextChange` and
 * `stationEditChange` in `tour-document.ts`, `blockFieldEdit`,
 * `applyModelEdit`); this module chooses among them and names the step.
 *
 * @see inspector-write-rules.ts.md
 */
import {
  TOUR_FREE_BLOCK_VIEWS,
  tourSeenFromViewpoint,
} from "gps-plus-slam-app-framework/ar/tour-blocks";
import {
  TOUR_DESCRIPTION_MAX_CHARS,
  TOUR_TITLE_MAX_CHARS,
} from "gps-plus-slam-app-framework/ar/tour-details";
import { TOUR_ITEM_MAX_OFFSET_M } from "gps-plus-slam-app-framework/ar/tour-items";
import type {
  TourManifest,
  TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import { tourStationStoryBlocks } from "gps-plus-slam-app-framework/ar/tour-story";

import { kindWithArticle } from "../kinds/edit-kinds.js";
import { objectOwnText, objectTitle } from "../object-describe.js";
import {
  itemScale,
  onItsGround,
  resizedInGround,
  seenOverGround,
} from "../placement/item-ground.js";
import { posedEntryOf } from "../placement/placeables.js";
import {
  blockPlacement,
  writesBlockNumber,
  type ExtentSpec,
} from "../placement/placement-rows.js";
import {
  STATION_RADIUS_MAX_M,
  STATION_RADIUS_MIN_M,
} from "../station-geometry.js";
import {
  documentObjects,
  manifestNow,
  manifestToWrite,
  pinTextChange,
  stationEditChange,
  type StationEdit,
  type StationEditChange,
  type TourDocumentState,
} from "../tour-document.js";
import { truncated } from "../truncated.js";
import {
  blockFieldEdit,
  blockFields,
  storyBlockFields,
} from "./block-fields.js";
import { applyModelEdit, type ModelEdit } from "./model-edits.js";
import { mintViewpoint } from "./picture-viewpoint.js";

/** An edit that writes nothing: `reason` is said to the creator. */
interface RefusedWrite {
  readonly kind: "refused";
  readonly reason: string;
}

/** An edit that would change nothing. */
interface UnchangedWrite {
  readonly kind: "unchanged";
}

/** The item `before` becomes `after`, as one step the undo calls `what`. */
interface ItemWrite {
  readonly kind: "item";
  readonly before: TourObject;
  readonly after: TourObject;
  readonly what: string;
}

/** `edit` of the station `stationId`, as one step the undo calls `what`. */
interface StationWrite {
  readonly kind: "station";
  readonly stationId: string;
  readonly edit: StationEdit;
  readonly what: string;
}

/** What one edit of the inspector comes to. */
export type InspectorWrite =
  ItemWrite | StationWrite | UnchangedWrite | RefusedWrite;

/** What an edit of an item comes to. */
type ItemDecision = ItemWrite | UnchangedWrite | RefusedWrite;

/** An item's size: the number `value` in its field `field`, and the item
 *  that makes. */
type ExtentDecision =
  | (ItemWrite & { readonly field: string; readonly value: number })
  | UnchangedWrite
  | RefusedWrite;

/** Said for an id the tour no longer carries (a restore or a save took
 *  it away while its card was open). */
export const NOT_IN_TOUR = "That note is no longer in this tour.";

/** Said for a station the tour does not carry. */
export const NO_SUCH_STATION = "That station is no longer in this tour.";

/** Said when an edit could not be applied (the tour changed under it). */
export const NOT_APPLIED =
  "That change could not be made to the tour as it is now.";

/** Said for a station's edit the format refuses, by the field. */
export const STATION_REFUSALS: Readonly<
  Record<Extract<StationEditChange, { kind: "refused" }>["reason"], string>
> = {
  storyPose: `It cannot go that far: a story's entry must stay within ${String(TOUR_ITEM_MAX_OFFSET_M / 1000)} km of its station.`,
  storyFile:
    "That file cannot stand in for that block's own: it is no file of its kind in this tour.",
  title: `A station's name can be at most ${String(TOUR_TITLE_MAX_CHARS)} characters long.`,
  radius: `A station's radius must be from ${String(STATION_RADIUS_MIN_M)} m to ${String(STATION_RADIUS_MAX_M)} m.`,
  description: `A station's description can be at most ${String(TOUR_DESCRIPTION_MAX_CHARS)} characters long.`,
  image:
    "A station's picture must be a photo of that station or an image of this tour.",
  character:
    "A character of the station's story takes one of a character's views, moves on by a tap or when his line ends, and faces a heading in degrees.",
  storyText:
    "That text of a block of the station's story is not one the tour can carry.",
  storyAdvance:
    "A block of a story moves on by a tap, or by itself after a number of seconds above 0.",
  storyStep:
    "A choice needs a question and at least two answers with words, each leading to a step of its story or to its end; a quiz needs a question, points of 0 or more and a right answer of its own.",
};

/** Said for a size given to a block whose row has none. */
const NO_EXTENT = "This item has no size to set.";
/** Said for a model's edit asked of another kind. */
const NOT_A_MODEL_EDIT = "Only a 3D model has notes, sections and views.";
/** Said for a view a block's kind does not have. */
const NOT_ITS_VIEW = "This block cannot be shown that way.";
/** Said when a model's view is asked of the block path. */
const MODEL_VIEW_ELSEWHERE = "A 3D model's view is set in its own fields.";
/** Said when a tag is asked of a block that is no picture. */
const ONLY_A_PICTURE_TAG = "Only a picture has a tag.";

/** Said for a size out of its row's bounds. */
function extentRange(spec: ExtentSpec): string {
  return `Its ${spec.label.toLowerCase()} must be from ${String(spec.min)} m to ${String(spec.max)} m.`;
}

function refused(reason: string): RefusedWrite {
  return { kind: "refused", reason };
}

/** An object as the undo's words name it: its text, shortened, or what
 *  it is. */
export function objectName(object: TourObject): string {
  const label = (objectOwnText(object) ?? "").trim();
  if (label === "") {
    return kindWithArticle(object.kind);
  }
  return `"${truncated(label, 40)}"`;
}

/** A station as the undo's words name it. */
export function stationName(frame: { readonly title?: string }): string {
  return frame.title === undefined ? "a station" : `"${frame.title}"`;
}

/** Where the item `id` stands in its station's frame (its folders
 *  composed in); the station's anchor for one the stations lack.
 *  `manifest`: of a document, its `manifestToWrite` - `manifestNow` still
 *  has an item that was moved where the file has it. */
export function stationPoseOf(
  manifest: Pick<TourManifest, "stations"> | null,
  id: string,
): {
  readonly position: readonly number[];
  readonly rotation: readonly number[];
} {
  for (const station of manifest?.stations ?? []) {
    const place = posedEntryOf(station, id)?.place.inStation;
    if (place !== undefined && place !== null) return place;
  }
  return { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
}

function find(
  state: TourDocumentState | null,
  id: string,
): TourObject | undefined {
  if (state === null) return undefined;
  return documentObjects(state).find((o) => o.object.id === id)?.object;
}

/** A free pin's text (`pinTextChange`). `state` null: no tour is open
 *  any more, for every rule here. */
export function pinTextWrite(
  state: TourDocumentState | null,
  id: string,
  text: string,
): ItemDecision {
  const before = find(state, id);
  if (state === null || before === undefined) return refused(NOT_IN_TOUR);
  const edit = pinTextChange(state, id, text);
  if (edit.kind === "missing") return refused(NOT_IN_TOUR);
  if (edit.kind !== "edited") return edit;
  return {
    kind: "item",
    before,
    after: edit.after,
    what: `the text of ${objectName(edit.after)}`,
  };
}

/** The field `field` of the block `id`: of a free one, or of a block a
 *  station's story shows, which is an edit of that station. */
export function blockFieldWrite(
  state: TourDocumentState | null,
  id: string,
  field: string,
  value: string,
): InspectorWrite {
  const before = find(state, id);
  if (before === undefined) return storyTextWrite(state, id, field, value);
  // A free pin's caption is its text: one rule and one undo wording,
  // whichever field asks for it.
  if (before.kind === "shortText" && field === "caption") {
    return pinTextWrite(state, id, value);
  }
  const edit = blockFieldEdit(before, field, value);
  if (edit.kind !== "edited") return edit;
  const label =
    blockFields(before).find((f) => f.name === field)?.label ?? field;
  return {
    kind: "item",
    before,
    after: edit.after,
    what: `the ${label.toLowerCase()} of ${objectName(edit.after)}`,
  };
}

/** A text of the story block `id`: checked by the same rule as a free
 *  block's, for its words, then an edit of the station whose story shows
 *  it. */
function storyTextWrite(
  state: TourDocumentState | null,
  id: string,
  field: string,
  value: string,
): InspectorWrite {
  if (state === null) return refused(NOT_IN_TOUR);
  const station = manifestNow(state)?.stations.find((s) =>
    tourStationStoryBlocks(s).some((b) => b.id === id),
  );
  const block =
    station === undefined
      ? undefined
      : tourStationStoryBlocks(station).find((b) => b.id === id);
  if (station === undefined || block === undefined) return refused(NOT_IN_TOUR);
  const spec = storyBlockFields(block).find((f) => f.name === field);
  if (spec === undefined) return { kind: "unchanged" };
  const check = blockFieldEdit(block, field, value);
  if (check.kind !== "edited") return check;
  const edit: StationEdit = { storyText: { block: id, field, value } };
  const change = stationEditChange(state, station.id, edit);
  if (change.kind === "refused") {
    return refused(STATION_REFUSALS[change.reason]);
  }
  if (change.kind !== "edited") return { kind: "unchanged" };
  return {
    kind: "station",
    stationId: station.id,
    edit,
    what: `the ${spec.label.toLowerCase()} of "${objectTitle(block)}"`,
  };
}

/** The view of the free block `id`. A picture or a video switched to a
 *  view seen from a viewpoint gets its first one, standing in front of it,
 *  so the view shows at once. An item in the ground switched to a view that
 *  lies on it comes out onto it (`onItsGround`), and switched to a lower one
 *  as far as it takes to be seen (`seenOverGround`). */
export function blockViewWrite(
  state: TourDocumentState | null,
  id: string,
  view: string,
): ItemDecision {
  const before = find(state, id);
  if (state === null || before === undefined) return refused(NOT_IN_TOUR);
  if (before.kind === "model") return refused(MODEL_VIEW_ELSEWHERE);
  const views: readonly string[] = TOUR_FREE_BLOCK_VIEWS[before.kind];
  if (!views.includes(view)) return refused(NOT_ITS_VIEW);
  if (before.view === view) return { kind: "unchanged" };
  const minted =
    (before.kind === "picture" || before.kind === "video") &&
    tourSeenFromViewpoint(before.kind, view) &&
    before.viewpoint === undefined
      ? { viewpoint: mintViewpoint(stationPoseOf(manifestToWrite(state), id)) }
      : {};
  const row = blockPlacement(before.kind, view);
  const scale = itemScale(manifestToWrite(state)?.stations ?? [], before);
  return {
    kind: "item",
    before,
    after: {
      ...(row?.onGround === true
        ? onItsGround(before, scale)
        : seenOverGround(before, row?.leastTopM ?? Infinity, scale)),
      ...{ view, ...minted },
    } as typeof before,
    what: `the view of ${objectName(before)}`,
  };
}

/** The tag of the picture `id` shown or hidden; shown is the field's
 *  absence. */
export function pictureTagWrite(
  state: TourDocumentState | null,
  id: string,
  shown: boolean,
): ItemDecision {
  const before = find(state, id);
  if (before === undefined) return refused(NOT_IN_TOUR);
  if (before.kind !== "picture") return refused(ONLY_A_PICTURE_TAG);
  if ((before.showTag !== false) === shown) return { kind: "unchanged" };
  const { showTag: _was, ...rest } = before;
  return {
    kind: "item",
    before,
    after: shown ? rest : { ...rest, showTag: false },
    what: `the tag of ${objectName(before)}`,
  };
}

/** One edit of the model `id`. `explicitView`: its view is the creator's
 *  choice, so no first or last note switches it (`applyModelEdit`). */
export function modelWrite(
  state: TourDocumentState | null,
  id: string,
  edit: ModelEdit,
  explicitView: boolean,
): ItemDecision {
  const before = find(state, id);
  if (before === undefined) return refused(NOT_IN_TOUR);
  if (before.kind !== "model") return refused(NOT_A_MODEL_EDIT);
  const outcome = applyModelEdit(before, edit, explicitView);
  if (outcome.kind !== "edited") return outcome;
  return {
    kind: "item",
    before,
    after: outcome.after,
    what: `${outcome.what} of ${objectName(before)}`,
  };
}

/** Which models' views are still nobody's choice (`createDefaultViews`). */
interface DefaultViews {
  /** `object` was placed: a model's view is nobody's choice yet. */
  placed(object: TourObject): void;
  /** Whether the view of the model `id` counts as the creator's. */
  explicitView(id: string): boolean;
  /** `edit` of the model `id` came to `decision`. */
  edited(id: string, edit: ModelEdit, decision: ItemDecision): void;
}

/**
 * The models the default view rule may still switch: those placed in this
 * session whose view the creator has not touched. Every model read from
 * the file, restored from a draft or copied counts as the creator's
 * choice, so a reopen never hands a saved view back to the rule. A view
 * chosen - the chip already pressed too - takes a model out for good; a
 * refused one is no choice, and an undo does not put a model back.
 */
export function createDefaultViews(): DefaultViews {
  const ids = new Set<string>();
  return {
    placed(object) {
      if (object.kind === "model") ids.add(object.id);
    },
    explicitView: (id) => !ids.has(id),
    edited(id, edit, decision) {
      if (edit.kind === "view" && decision.kind !== "refused") ids.delete(id);
    },
  };
}

/** The size of the block `id`: the field its view's placement row names,
 *  within the row's bounds. `groundStays`: as `PlaceEdit` has it. */
export function extentWrite(
  state: TourDocumentState | null,
  id: string,
  value: number,
  groundStays = false,
): ExtentDecision {
  const before = find(state, id);
  if (before === undefined) return refused(NOT_IN_TOUR);
  const spec = blockPlacement(before.kind, before.view)?.extent;
  if (spec === undefined || !writesBlockNumber(spec)) {
    return refused(NO_EXTENT);
  }
  if (!(value >= spec.min && value <= spec.max)) {
    return refused(extentRange(spec));
  }
  const { field } = spec;
  const held = (before as unknown as Record<string, unknown>)[field];
  if (held === value) return { kind: "unchanged" };
  const sized = { ...before, [field]: value };
  const by = typeof held === "number" ? value / held : 1;
  return {
    kind: "item",
    before,
    after: groundStays ? sized : resizedInGround(sized, by),
    what: `the ${spec.label.toLowerCase()} of ${objectName(before)}`,
    field,
    value,
  };
}

/** `edit` of the station `stationId` (`stationEditChange`). */
export function stationWrite(
  state: TourDocumentState | null,
  stationId: string,
  edit: StationEdit,
): StationWrite | UnchangedWrite | RefusedWrite {
  if (state === null) return refused(NOT_IN_TOUR);
  const change = stationEditChange(state, stationId, edit);
  if (change.kind === "missing") return refused(NO_SUCH_STATION);
  if (change.kind === "refused") {
    return refused(STATION_REFUSALS[change.reason]);
  }
  if (change.kind === "unchanged") return change;
  const frame = manifestNow(state)?.stations.find((s) => s.id === stationId);
  return {
    kind: "station",
    stationId,
    edit,
    what: `the change of ${stationName(frame ?? {})}`,
  };
}
