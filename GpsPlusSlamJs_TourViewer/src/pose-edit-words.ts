/**
 * What the creator reads when an item's pose is edited in AR: one row of
 * sentences per way to edit it, for the one flow that writes them all
 * (`object-editing.ts`).
 *
 * @see pose-edit-words.ts.md
 */

/** How an item's pose is edited: the list's "Move to the ring", or a
 *  finger's move, turn or lift. */
export type PoseEditKind = "ring" | "move" | "turn" | "lift";

/** The words of one kind. `name` is what the outcomes call the item: "the
 *  photo", or a short text's own text in quotes. A sentence that starts
 *  with it is raised by the caller; none carries its full stop. */
interface PoseEditWords {
  /** What needs the AR setup running: `<this> needs the AR setup ...`. */
  readonly doing: string;
  /** The row's label while the draft is written. */
  readonly busy: string;
  /** The edit as a thing: its step's name, and what a late failed backup
   *  is about. */
  readonly step: (name: string) => string;
  readonly done: (name: string) => string;
  /** The same where it is only half the sentence. */
  readonly doneBut: (name: string) => string;
  readonly notDone: (name: string) => string;
  /** What the strip's Undo names: `Undo: <this>`. */
  readonly undo: (name: string) => string;
  readonly undoing: (name: string) => string;
  readonly undone: (name: string) => string;
}

const MOVE: PoseEditWords = {
  doing: "Moving",
  busy: "Moving…",
  step: (name) => `the move of ${name}`,
  done: (name) => `Moved ${name}`,
  doneBut: (name) => `Moved ${name}`,
  notDone: (name) => `${name} was not moved`,
  undo: (name) => `move ${name}`,
  undoing: (name) => `Moving ${name} back…`,
  undone: (name) => `${name} is back where it stood`,
};

export const POSE_EDIT_WORDS: Readonly<Record<PoseEditKind, PoseEditWords>> = {
  ring: { ...MOVE, done: (name) => `Moved ${name} to the ring` },
  move: MOVE,
  turn: {
    doing: "Turning",
    busy: "Turning…",
    step: (name) => `the turn of ${name}`,
    done: (name) => `Turned ${name}`,
    doneBut: (name) => `Turned ${name}`,
    notDone: (name) => `${name} was not turned`,
    undo: (name) => `turn ${name}`,
    undoing: (name) => `Turning ${name} back…`,
    undone: (name) => `${name} faces as it did before`,
  },
  lift: {
    doing: "Changing the height",
    busy: "Changing the height…",
    step: (name) => `the new height of ${name}`,
    done: (name) => `Changed the height of ${name}`,
    doneBut: (name) => `Changed the height of ${name}`,
    notDone: (name) => `the height of ${name} was not changed`,
    undo: (name) => `change the height of ${name}`,
    undoing: (name) => `Putting ${name} back at its old height…`,
    undone: (name) => `${name} is back at its old height`,
  },
};
