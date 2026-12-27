/**
 * The writes an inspector's page gives it, as types: each one undo step,
 * and what became of it. The desktop's page has them all (`edit-main.ts`);
 * the page in AR has some (`ar-edit-commands.ts`).
 *
 * @see shell-edit-commands.ts.md
 */
import type { TourPictureViewpoint } from "gps-plus-slam-app-framework/ar/tour-blocks";

import type { AddKind } from "../../kinds/edit-kinds.js";
import type { PlaceEdit } from "../../placement/place-edits.js";
import type { StationEdit } from "../../tour-document.js";
import type { NarrationChange, NarrationFacts } from "../editor-session.js";
import type { ModelEdit } from "../model-edits.js";
import type { StepKind, StoryStep } from "../story-step-edits.js";
import type { EntryAdvance } from "./inspector-edits.js";

/** What became of a typed edit: written, or refused (a text over the
 *  format's cap, said by the page), which keeps its text in the field. */
export type TypedEditOutcome = "written" | "refused";

/** The page's edits the inspector gives: each one undo step, a refusal
 *  said by the page. */
export interface ShellEditCommands {
  /** A station's name, description, found radius or card picture. */
  station(stationId: string, edit: StationEdit): TypedEditOutcome;
  /** A pin's text. */
  text(itemId: string, text: string): TypedEditOutcome;
  /** One of a free block's other text fields (`block-fields.ts`). */
  block(itemId: string, field: string, value: string): TypedEditOutcome;
  /** A free block's view (`TOUR_BLOCK_VIEWS`): a long text's sign. */
  view(itemId: string, view: string): TypedEditOutcome;
  /** A picture's tag shown or hidden (a cut-out's); absent: the page
   *  has no such edit and the switch is not drawn. */
  pictureTag?(itemId: string, shown: boolean): TypedEditOutcome;
  /** A picture's viewpoint set (null: a fresh one in front of it);
   *  absent: the page has no such edit and its fields are not drawn. */
  pictureViewpoint?(
    itemId: string,
    viewpoint: TourPictureViewpoint | null,
  ): TypedEditOutcome;
  /** One of a model's own edits (`model-edits.ts`): its view, a note,
   *  a section, its clip. */
  model(itemId: string, edit: ModelEdit): TypedEditOutcome;
  /** A pose or a size, as the 3D view's gestures write them. */
  scene(edit: PlaceEdit): TypedEditOutcome;
  /** Items' heights (the ground under each, or a typed height), as one
   *  step; their places and turns kept. */
  groundItems(
    items: readonly { readonly id: string; readonly alt: number }[],
  ): TypedEditOutcome;
  /** A new item of `kind` in the station, at a free spot near its
   *  anchor. */
  addItem(stationId: string, kind: AddKind): void;
  /** A new story in the station, selected, one undo step. */
  addStory(stationId: string): void;
  /** A new entry of `kind` in the story, at its end or before its child
   *  at `at` (0-based), selected, one undo step. */
  addToStory(storyId: string, kind: AddKind, at?: number): void;
  /** A new choice or quiz at the end of the story, or before its child
   *  at `at`, selected, one undo step. */
  addStepToStory(storyId: string, kind: StepKind, at?: number): void;
  /** The add menu's Character: the character maker opens on a new
   *  character, which is then added to the station (standing free) or to
   *  the end of the story. */
  addCharacter(to: {
    readonly kind: "station" | "story";
    readonly id: string;
  }): void;
  /** A story's title, typed in its inspector. */
  storyTitle(storyId: string, title: string): TypedEditOutcome;
  /** How a story's block moves on. */
  storyAdvance(id: string, advance: EntryAdvance): TypedEditOutcome;
  /** A story's choice or quiz written whole: its question, its answers,
   *  where each leads, the right one, its points. */
  storyStep(step: StoryStep): TypedEditOutcome;
  /** A long text's narration as it stands (`EditorSession.narration`). */
  narration(
    itemId: string,
  ): Promise<
    NarrationFacts | { readonly kind: "refused"; readonly reason: string }
  >;
  /** One change of it: one undo step, a refusal said by the page. */
  editNarration(
    itemId: string,
    change: NarrationChange,
  ): Promise<TypedEditOutcome>;
  /** Another file for the item `itemId` (its inspector's "Replace..."):
   *  picked and given by the page, one undo step; none: no such row's
   *  button does anything. */
  replaceFile?(itemId: string): void;
  /** The largest voice file a long text takes (the page's autosave cap;
   *  none: the default cap). */
  readonly voiceMaxBytes?: number;
  /** Makes `image` (a frame the inspector's video preview took) the free
   *  video `itemId`'s poster: one step, a refusal said by the page; none:
   *  the preview has no "Use current frame". */
  poster?(itemId: string, image: Blob): Promise<TypedEditOutcome>;
}
