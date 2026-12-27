// The play of this page as plain data. The King's lines are the ones that the
// prompter page has a recorded voice for: `voice` is the number of its file.
import { FIGURES } from "../theater-prompter/play.js";

export { FIGURES };

/** Who is acted now. The King is recorded already, the Squirrel comes later. */
export const ACTED = "jester";
export const RECORDED = "king";
export const LATER = "squirrel";

const PLAY = [
  ["jester", "Good morning, my King. Your head looks cold today."],
  ["king", "Who has taken my crown? It was on this cushion last night.", 0],
  ["jester", "Perhaps it went for a walk, my King. It never gets out."],
  ["squirrel", "Crowns have no legs. I checked."],
  ["king", "I looked under the throne. (pause) There was only a nut.", 3],
  ["squirrel", "That nut is mine. Please put it back."],
  ["jester", "Then let us look up in the tree."],
  ["king", "In the tree? Why would a crown sit in a tree?", 7],
  ["jester", "For the view. I would sit there too, if I were gold."],
  ["king", "You put my crown in the tree, and you sleep in it?", 11],
  ["squirrel", "It is very round, and it keeps the wind out."],
  ["jester", "A king without a crown, and a squirrel with a throne!"],
  ["king", "Keep it until spring. Then we shall see who rules.", 14],
  ["jester", "Hold on to your slippers, my King."],
];

/** A play from rows of `[who, text, voice?]`. */
export const linesOf = (rows) =>
  Object.freeze(rows.map(([who, text, voice], index) => Object.freeze({ index, who, text, voice })));

export const LINES = linesOf(PLAY);
