/**
 * Somebody new in the play that is open, drawn by a picture of its own.
 *
 * Sidecar: `add-actor.ts.md`.
 */

import {
  cleanActorName,
  fullOf,
  MOST_ACTORS,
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
import { mayCast, type TheaterState } from "./theater-session-slice";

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

export const FULL = {
  actors: `A play can have ${MOST_ACTORS} characters.`,
  figures: `A play can have ${MOST_FIGURES} figures of its own.`,
} as const;

/** Why nobody drawn by a figure of the play's own can be added now, in words to
 *  show; `null` when somebody can. With `insteadOf` this actor is to get such a
 *  figure. */
export function whyNoFigure(
  s: TheaterState,
  insteadOf: string | null = null,
): string | null {
  if (s.session.isPurging) {
    return "Takes are being deleted. Try again in a moment.";
  }
  if (!mayCast(s)) {
    const what =
      insteadOf === null
        ? "Nobody can be added"
        : "The picture cannot be changed";
    return `${what} now. Finish what you do in AR first.`;
  }
  const full = fullOf(s.document, insteadOf);
  return full === null ? null : FULL[full];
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
  const clean = cleanActorName(name);
  if (clean === null) throw new Error("A name needs at least one letter.");
  const here = scene();
  const { file, look, sure } = await make(source);
  // One id for both: neither is known to the play yet.
  const actorId = newLibraryId(now(), random);
  const figure = figureIn({ figureId: actorId, heightM: PERSON_M, ...look });
  if (figure === null) throw new Error("There is nobody in this picture.");
  const mustBePossible = (): void => {
    // Another play does not have the picture.
    const isHere = scene() === here;
    const why = isHere
      ? whyNoFigure(state().theater)
      : "Another scene was opened meanwhile.";
    if (why !== null) throw new Error(why);
  };
  // A picture that nobody has takes room until the scene is opened anew.
  mustBePossible();
  await here.savePicture(actorId, file);
  // Writing takes a while.
  mustBePossible();
  dispatch(theaterDocumentActions.actorAdded({ actorId, name: clean, figure }));
  changed();
  return { actorId, sure };
}
