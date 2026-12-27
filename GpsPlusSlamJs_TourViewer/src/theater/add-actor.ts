/**
 * Somebody new in the play that is open, drawn by a picture of its own.
 *
 * Sidecar: `add-actor.ts.md`.
 */

import {
  cleanName,
  hasActor,
  theaterDocumentActions,
} from "../theater-document";
import { newLibraryId } from "../characters/character-record";
import { PERSON_M } from "./library-sheet";
import type { HeldScene } from "./scene-store";
import { figureIn, MOST_FIGURES } from "./own-figure";
import {
  makePicture,
  type FigureSource,
  type MadePicture,
} from "./own-picture";
import type { PageRootState } from "./page-slice";

interface AddOptions {
  readonly state: () => PageRootState;
  readonly dispatch: (
    action: ReturnType<typeof theaterDocumentActions.actorAdded>,
  ) => unknown;
  /** The scene that is open; throws when none is. */
  readonly scene: () => Pick<HeldScene, "savePicture">;
  /** The play was changed: it has to be written. */
  readonly changed: () => void;
  readonly make?: typeof makePicture;
  readonly now?: () => number;
  readonly random?: () => number;
}

interface AddedActor {
  readonly actorId: string;
  /** How its neck was found. Where that is a guess somebody should look. */
  readonly sure: MadePicture["sure"];
}

/** Adds an actor called `name`, as tall as a person. Rejects with words to
 *  show when that is not possible, and as the disk does when it does not take
 *  the picture; the play is as it was then. */
export async function addActor(
  {
    state,
    dispatch,
    scene,
    changed,
    make = makePicture,
    now = Date.now,
    random = Math.random,
  }: AddOptions,
  { name, ...source }: { readonly name: string } & FigureSource,
): Promise<AddedActor> {
  const clean = cleanName(name);
  if (clean === null) throw new Error("A name needs at least one letter.");
  const here = scene();
  const { file, look, sure } = await make(source);
  // One id for both: neither is known to the play yet.
  const actorId = newLibraryId(now(), random);
  const figure = figureIn({ figureId: actorId, heightM: PERSON_M, ...look });
  if (figure === null) throw new Error("There is nobody in this picture.");
  await here.savePicture(actorId, file);
  // Another play may be open by now, that does not have the picture.
  if (scene() !== here) throw new Error("Another scene was opened meanwhile.");
  dispatch(theaterDocumentActions.actorAdded({ actorId, name: clean, figure }));
  if (!hasActor(state().theater.document.scene, actorId)) {
    throw new Error(`A play can have ${MOST_FIGURES} figures of its own.`);
  }
  changed();
  return { actorId, sure };
}
